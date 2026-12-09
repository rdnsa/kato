//! Composition root: reads configuration, wires adapters into the application, runs migrations,
//! starts the job workers and serves HTTP until SIGTERM/Ctrl-C.

use std::{sync::Arc, time::Duration};

use anyhow::Context;
use axum::http::HeaderName;
use kato_api::{
    config::{Config, LogFormat},
    router,
    state::AppState,
};
use kato_application::{App, AppConfig};
use kato_infrastructure::{
    SystemClock,
    gemini::{self, GeminiAnalyzer, GeminiConfig},
    images::ImageNormalizer,
    job_runner,
    openwa::{OpenWaConfig, OpenWaGateway},
    postgres::PgStore,
    redis_store::RedisStore,
    resend::{self, ResendConfig, ResendMailer},
    security::{Argon2Hasher, HmacCrypto},
    storage::LocalPhotoStorage,
    xlsx::XlsxRenderer,
};
use tokio::{
    net::TcpListener,
    sync::{broadcast, watch},
};
use tracing::info;
use tracing_subscriber::{EnvFilter, fmt};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    // A missing .env is normal in containers, where variables come from the environment.
    if let Err(error) = dotenvy::dotenv()
        && !error.not_found()
    {
        return Err(error).context("parsing .env");
    }
    let config = Config::from_env().context("reading configuration from the environment")?;
    init_tracing(config.log_format);

    let db = PgStore::connect(&config.database_url, config.database_max_connections)
        .await
        .context("connecting to Postgres")?;
    db.migrate().await.context("running database migrations")?;
    let redis = RedisStore::connect(&config.redis_url)
        .await
        .context("connecting to Redis")?;

    let whatsapp = Arc::new(OpenWaGateway::new(OpenWaConfig {
        base_url: config.openwa_url.clone(),
        api_key: config.openwa_api_key.clone(),
        session_name: config.openwa_session.clone(),
        webhook_url: config.openwa_webhook_url.clone(),
        webhook_secret: config.openwa_webhook_secret.clone(),
    })?);

    let app = Arc::new(App {
        config: AppConfig {
            public_base_url: config.public_base_url.clone(),
            supervisor_signup_code: config.supervisor_signup_code.clone(),
        },
        tickets: Arc::new(db.clone()),
        ticket_queries: Arc::new(db.clone()),
        toilets: Arc::new(db.clone()),
        staff: Arc::new(db.clone()),
        supervisors: Arc::new(db.clone()),
        settings: Arc::new(db.clone()),
        photos: Arc::new(db.clone()),
        photo_storage: Arc::new(LocalPhotoStorage::new(&config.photo_dir)),
        images: Arc::new(ImageNormalizer::default()),
        prompts: Arc::new(db.clone()),
        jobs: Arc::new(db.clone()),
        analyzer: Arc::new(GeminiAnalyzer::new(GeminiConfig {
            api_keys: config.gemini_api_keys.clone(),
            model: config.gemini_model.clone(),
            base_url: gemini::DEFAULT_BASE_URL.to_owned(),
        })?),
        whatsapp: whatsapp.clone(),
        mailer: Arc::new(ResendMailer::new(ResendConfig {
            api_key: config.resend_api_key.clone(),
            from: config.mail_from.clone(),
            base_url: resend::DEFAULT_BASE_URL.to_owned(),
        })?),
        passwords: Arc::new(Argon2Hasher),
        sessions: Arc::new(redis.clone()),
        rate_limiter: Arc::new(redis.clone()),
        crypto: Arc::new(HmacCrypto::new(config.app_secret.clone())?),
        cache: Arc::new(redis.clone()),
        events: Arc::new(redis.clone()),
        clock: Arc::new(SystemClock),
        spreadsheets: Arc::new(XlsxRenderer),
    });

    let (updates, _) = broadcast::channel(256);
    redis.spawn_update_relay(updates.clone());
    let (stop, shutdown) = watch::channel(false);
    let workers = job_runner::spawn(db.clone(), app.clone(), config.job_workers, shutdown.clone());

    let state = AppState {
        app,
        whatsapp,
        db,
        redis,
        updates,
        shutdown,
        cookie_secure: config.cookie_secure,
        client_ip_header: HeaderName::try_from(config.client_ip_header.as_str()).context("CLIENT_IP_HEADER")?,
    };

    let listener = TcpListener::bind(&config.bind_addr)
        .await
        .with_context(|| format!("binding {}", config.bind_addr))?;
    info!(addr = %config.bind_addr, "KATO API listening");
    axum::serve(listener, router(state))
        .with_graceful_shutdown(async move {
            shutdown_signal().await;
            info!("shutting down");
            let _ = stop.send(true);
        })
        .await?;

    // Give in-flight jobs time to finish; anything cut off is retried after its lease expires.
    let drain = futures::future::join_all(workers);
    if tokio::time::timeout(Duration::from_secs(25), drain).await.is_err() {
        info!("job workers did not stop in time; unfinished jobs will be retried");
    }
    Ok(())
}

fn init_tracing(format: LogFormat) {
    let filter = EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info,tower_http=info,sqlx=warn"));
    let builder = fmt().with_env_filter(filter);
    match format {
        LogFormat::Json => builder.json().with_current_span(false).init(),
        LogFormat::Pretty => builder.init(),
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut signal) => {
                signal.recv().await;
            }
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        () = ctrl_c => {}
        () = terminate => {}
    }
}

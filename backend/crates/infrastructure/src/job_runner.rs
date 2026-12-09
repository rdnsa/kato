//! Background workers draining the Postgres job queue, plus a minute ticker for scheduled work.

use std::{sync::Arc, time::Duration};

use kato_application::{App, jobs::JobAttempt};
use tokio::{sync::watch, task::JoinHandle};
use tracing::{Instrument, error, info, info_span, warn};

use crate::postgres::{ClaimedJob, PgStore};

const IDLE_POLL: Duration = Duration::from_secs(1);
const ERROR_PAUSE: Duration = Duration::from_secs(5);
const TICK: Duration = Duration::from_secs(60);

/// Starts `workers` queue consumers and one scheduler. All stop when `shutdown` turns true;
/// a job in progress finishes first, and an interrupted one is retried after its lease expires.
pub fn spawn(store: PgStore, app: Arc<App>, workers: usize, shutdown: watch::Receiver<bool>) -> Vec<JoinHandle<()>> {
    let mut handles: Vec<_> = (0..workers)
        .map(|n| {
            tokio::spawn(worker(store.clone(), app.clone(), shutdown.clone()).instrument(info_span!("job_worker", n)))
        })
        .collect();
    handles.push(tokio::spawn(scheduler(store, app, shutdown)));
    handles
}

async fn pause(duration: Duration, shutdown: &mut watch::Receiver<bool>) {
    tokio::select! {
        () = tokio::time::sleep(duration) => {}
        _ = shutdown.changed() => {}
    }
}

async fn worker(store: PgStore, app: Arc<App>, mut shutdown: watch::Receiver<bool>) {
    while !*shutdown.borrow() {
        match store.claim_job().await {
            Ok(Some(claimed)) => run(&store, &app, claimed).await,
            Ok(None) => pause(IDLE_POLL, &mut shutdown).await,
            Err(error) => {
                warn!(%error, "claiming a job failed");
                pause(ERROR_PAUSE, &mut shutdown).await;
            }
        }
    }
}

async fn run(store: &PgStore, app: &App, claimed: ClaimedJob) {
    let ClaimedJob { id, job, attempt } = claimed;
    let outcome = match job {
        Ok(job) => {
            let kind = job.kind();
            let result = app
                .run_job(job, attempt)
                .instrument(info_span!("job", id, kind, attempt = attempt.number))
                .await;
            match result {
                Ok(()) => store.complete_job(id).await,
                Err(err) => {
                    if attempt.is_last() {
                        error!(id, kind, error = %err, "job failed permanently");
                    } else {
                        warn!(id, kind, attempt = attempt.number, error = %err, "job failed, will retry");
                    }
                    store.fail_job(id, attempt, &err.to_string()).await
                }
            }
        }
        Err(decode_error) => {
            error!(id, %decode_error, "job payload no longer matches any job kind");
            store
                .fail_job(
                    id,
                    JobAttempt {
                        number: attempt.max,
                        max: attempt.max,
                    },
                    &decode_error,
                )
                .await
        }
    };
    if let Err(error) = outcome {
        warn!(id, %error, "recording the job outcome failed; it will rerun when its lease expires");
    }
}

async fn scheduler(store: PgStore, app: Arc<App>, mut shutdown: watch::Receiver<bool>) {
    let mut ticks: u64 = 0;
    while !*shutdown.borrow() {
        if let Err(error) = app.schedule_due_reports().await {
            warn!(%error, "scheduling the monthly report failed");
        }
        if ticks.is_multiple_of(60) {
            match store.prune_jobs().await {
                Ok(0) => {}
                Ok(removed) => info!(removed, "pruned finished jobs"),
                Err(error) => warn!(%error, "pruning jobs failed"),
            }
        }
        ticks += 1;
        pause(TICK, &mut shutdown).await;
    }
}

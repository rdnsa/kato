//! Adapters for KATO's application ports.
//!
//! | Port                                   | Adapter                         |
//! |----------------------------------------|---------------------------------|
//! | repositories, queries, job queue       | [`postgres::PgStore`]           |
//! | cache, sessions, rate limit, realtime  | [`redis_store::RedisStore`]     |
//! | `ReportAnalyzer`                       | [`gemini::GeminiAnalyzer`]      |
//! | `WhatsAppGateway`                      | [`openwa::OpenWaGateway`]       |
//! | `Mailer`                               | [`resend::ResendMailer`]        |
//! | `PhotoStorage`                         | [`storage::LocalPhotoStorage`]  |
//! | `ImageProcessor`                       | [`images::ImageNormalizer`]     |
//! | `PasswordHasher`, `Crypto`             | [`security`]                    |
//! | `SpreadsheetRenderer`                  | [`xlsx::XlsxRenderer`]          |

pub mod gemini;
pub mod images;
pub mod job_runner;
pub mod openwa;
pub mod postgres;
pub mod redis_store;
pub mod resend;
pub mod security;
pub mod storage;
pub mod xlsx;

use kato_application::ports::Clock;
use time::OffsetDateTime;

pub struct SystemClock;

impl Clock for SystemClock {
    fn now(&self) -> OffsetDateTime {
        OffsetDateTime::now_utc()
    }
}

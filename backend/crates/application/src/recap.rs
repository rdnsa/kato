//! Daily/weekly recaps on the dashboard (FR-14, BR-27), Excel export, and the automatic monthly
//! e-mail to supervisors (FR-12, BR-28).

use std::time::Duration;

use time::{Date, Month, OffsetDateTime, PrimitiveDateTime, Time};
use tracing::{info, warn};

use crate::{
    App, AppResult, WIB,
    jobs::{Job, ScheduledJob},
    ports::{EmailAttachment, OutgoingEmail},
    queries::{Recap, RecapPeriod},
};

impl App {
    pub async fn recap(&self, period: RecapPeriod, date: Date) -> AppResult<Recap> {
        let (from, to) = period_range(period, date);
        let settings = self.current_settings().await?;
        let threshold = settings.problem_toilet_threshold;
        self.cached(
            &format!("recap:{}:{}:{}", period_key(period), from.unix_timestamp(), threshold),
            Duration::from_secs(300),
            async {
                let mut data = self.ticket_queries.recap(from, to).await?;
                for row in &mut data.by_toilet {
                    row.flagged = row.reports >= i64::from(threshold);
                }
                Ok(Recap {
                    period,
                    from,
                    to,
                    totals: data.totals,
                    avg_response_minutes: data.avg_response_minutes,
                    avg_resolution_minutes: data.avg_resolution_minutes,
                    by_building: data.by_building,
                    by_category: data.by_category,
                    by_toilet: data.by_toilet,
                    by_staff: data.by_staff,
                    daily: data.daily,
                    problem_toilet_threshold: threshold,
                })
            },
        )
        .await
    }

    pub async fn recap_workbook(&self, period: RecapPeriod, date: Date) -> AppResult<(String, Vec<u8>)> {
        let recap = self.recap(period, date).await?;
        let bytes = self.spreadsheets.recap_workbook(&recap)?;
        let filename = format!("rekap-kato-{}-{}.xlsx", period_key(period), date);
        Ok((filename, bytes))
    }

    /// Called periodically by the scheduler. Enqueues last month's report once the configured day
    /// and hour (WIB) have passed; the dedupe key makes repeated calls and restarts harmless.
    pub async fn schedule_due_reports(&self) -> AppResult<()> {
        let settings = self.current_settings().await?;
        let now = self.now().to_offset(WIB);
        let send_day = Date::from_calendar_date(now.year(), now.month(), settings.monthly_report_day)
            .map_err(anyhow::Error::from)?;
        let send_at = PrimitiveDateTime::new(
            send_day,
            Time::from_hms(settings.monthly_report_hour, 0, 0).map_err(anyhow::Error::from)?,
        )
        .assume_offset(WIB);
        if now < send_at {
            return Ok(());
        }
        let previous = now.date().replace_day(1).map_err(anyhow::Error::from)? - time::Duration::days(1);
        let (year, month) = (previous.year(), u8::from(previous.month()));
        let job = ScheduledJob {
            max_attempts: 12,
            ..ScheduledJob::now(Job::SendMonthlyReport { year, month }, self.now())
        }
        .dedupe(format!("monthly-report:{year}-{month:02}"));
        self.jobs.enqueue(job).await
    }

    pub(crate) async fn send_monthly_report(&self, year: i32, month: u8) -> AppResult<()> {
        let month_enum = Month::try_from(month).map_err(anyhow::Error::from)?;
        let first = Date::from_calendar_date(year, month_enum, 1).map_err(anyhow::Error::from)?;
        let recipients: Vec<_> = self.supervisors.list().await?.into_iter().map(|s| s.email).collect();
        if recipients.is_empty() {
            warn!(year, month, "monthly report skipped: no supervisor registered");
            return Ok(());
        }
        let recap = self.recap(RecapPeriod::Month, first).await?;
        let workbook = self.spreadsheets.recap_workbook(&recap)?;
        let title = format!("Rekap Bulanan KATO {} {year}", month_name_id(month_enum));
        self.mailer
            .send(OutgoingEmail {
                to: recipients,
                subject: title.clone(),
                html: monthly_email_html(&title, &recap, &self.link("/admin/recap")),
                attachments: vec![EmailAttachment {
                    filename: format!("rekap-kato-{year}-{month:02}.xlsx"),
                    content: workbook,
                }],
                idempotency_key: format!("monthly-report-{year}-{month:02}"),
            })
            .await?;
        info!(year, month, "monthly report e-mailed");
        Ok(())
    }
}

/// `[from, to)` in WIB. Weeks start on Monday.
pub fn period_range(period: RecapPeriod, date: Date) -> (OffsetDateTime, OffsetDateTime) {
    let start_of = |d: Date| PrimitiveDateTime::new(d, Time::MIDNIGHT).assume_offset(WIB);
    match period {
        RecapPeriod::Day => (start_of(date), start_of(date.next_day().unwrap_or(date))),
        RecapPeriod::Week => {
            let monday = date - time::Duration::days(date.weekday().number_days_from_monday().into());
            (start_of(monday), start_of(monday + time::Duration::days(7)))
        }
        RecapPeriod::Month => {
            let first = date.replace_day(1).unwrap_or(date);
            let next = if first.month() == Month::December {
                Date::from_calendar_date(first.year() + 1, Month::January, 1)
            } else {
                Date::from_calendar_date(first.year(), first.month().next(), 1)
            }
            .unwrap_or(first);
            (start_of(first), start_of(next))
        }
    }
}

fn period_key(period: RecapPeriod) -> &'static str {
    match period {
        RecapPeriod::Day => "harian",
        RecapPeriod::Week => "mingguan",
        RecapPeriod::Month => "bulanan",
    }
}

fn month_name_id(month: Month) -> &'static str {
    [
        "Januari",
        "Februari",
        "Maret",
        "April",
        "Mei",
        "Juni",
        "Juli",
        "Agustus",
        "September",
        "Oktober",
        "November",
        "Desember",
    ][usize::from(u8::from(month)) - 1]
}

fn minutes(value: Option<f64>) -> String {
    value.map_or("-".into(), |m| format!("{m:.0} menit"))
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;")
}

fn monthly_email_html(title: &str, recap: &Recap, dashboard_url: &str) -> String {
    let t = &recap.totals;
    let rows = [
        ("Laporan masuk", t.received.to_string()),
        ("Selesai ditangani", t.resolved.to_string()),
        ("Masih terbuka", t.still_open.to_string()),
        ("Ditolak AI", t.rejected.to_string()),
        ("Duplikat", t.duplicate.to_string()),
        ("Eskalasi ke supervisor", t.escalations.to_string()),
        ("Respons terlambat", t.late_responses.to_string()),
        ("Rata-rata waktu respons", minutes(recap.avg_response_minutes)),
        ("Rata-rata waktu penyelesaian", minutes(recap.avg_resolution_minutes)),
    ]
    .iter()
    .map(|(label, value)| {
        format!(
            "<tr><td style=\"padding:6px 12px;border-bottom:1px solid #e5e7eb\">{label}</td>\
             <td style=\"padding:6px 12px;border-bottom:1px solid #e5e7eb;text-align:right;font-weight:600\">{value}</td></tr>"
        )
    })
    .collect::<String>();
    let flagged = recap
        .by_toilet
        .iter()
        .filter(|row| row.flagged)
        .map(|row| format!("<li>{} ({} laporan)</li>", escape(&row.location), row.reports))
        .collect::<String>();
    let flagged_block = if flagged.is_empty() {
        String::new()
    } else {
        format!("<h3 style=\"font-size:15px;margin:24px 0 8px\">Toilet yang sering dilaporkan</h3><ul>{flagged}</ul>")
    };
    format!(
        "<!doctype html><html><body style=\"font-family:system-ui,sans-serif;color:#1f2937;max-width:560px;margin:0 auto;padding:24px\">\
         <h2 style=\"color:#2f7d5b;font-size:20px\">{title}</h2>\
         <p>Ringkasan laporan kebersihan toilet bulan lalu. Rincian lengkap ada pada lampiran Excel.</p>\
         <table style=\"width:100%;border-collapse:collapse;font-size:14px\">{rows}</table>\
         {flagged_block}\
         <p style=\"margin-top:24px\"><a href=\"{dashboard_url}\" style=\"color:#2f7d5b\">Buka dashboard KATO</a></p>\
         </body></html>"
    )
}

#[cfg(test)]
mod tests {
    use time::{
        Weekday,
        macros::{date, datetime},
    };

    use super::*;

    #[test]
    fn ranges_use_wib_boundaries() {
        let (from, to) = period_range(RecapPeriod::Day, date!(2026 - 12 - 09));
        assert_eq!(from, datetime!(2026-12-09 00:00 +7));
        assert_eq!(to, datetime!(2026-12-10 00:00 +7));
    }

    #[test]
    fn weeks_start_on_monday() {
        let (from, to) = period_range(RecapPeriod::Week, date!(2026 - 12 - 09));
        assert_eq!(from.date().weekday(), Weekday::Monday);
        assert_eq!(from, datetime!(2026-12-07 00:00 +7));
        assert_eq!(to, datetime!(2026-12-14 00:00 +7));
    }

    #[test]
    fn december_rolls_into_next_year() {
        let (from, to) = period_range(RecapPeriod::Month, date!(2026 - 12 - 20));
        assert_eq!(from, datetime!(2026-12-01 00:00 +7));
        assert_eq!(to, datetime!(2027-01-01 00:00 +7));
    }
}

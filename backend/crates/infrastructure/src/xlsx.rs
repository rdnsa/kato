//! Recap export as an Excel workbook (BR-27), one sheet per breakdown.

use kato_application::{AppError, AppResult, WIB, ports::SpreadsheetRenderer, queries::Recap};
use rust_xlsxwriter::{Format, Workbook, Worksheet, XlsxError};
use time::{Duration, macros::format_description};

pub struct XlsxRenderer;

enum Cell {
    Text(String),
    Number(f64),
    Empty,
}

impl From<&str> for Cell {
    fn from(value: &str) -> Self {
        Self::Text(value.to_owned())
    }
}

impl From<String> for Cell {
    fn from(value: String) -> Self {
        Self::Text(value)
    }
}

impl From<i64> for Cell {
    #[allow(clippy::cast_precision_loss)]
    fn from(value: i64) -> Self {
        Self::Number(value as f64)
    }
}

impl From<Option<f64>> for Cell {
    fn from(value: Option<f64>) -> Self {
        value.map_or(Self::Empty, |v| Self::Number((v * 10.0).round() / 10.0))
    }
}

fn table(sheet: &mut Worksheet, headers: &[&str], rows: Vec<Vec<Cell>>) -> Result<(), XlsxError> {
    let bold = Format::new().set_bold();
    for (col, title) in (0u16..).zip(headers) {
        sheet.write_string_with_format(0, col, *title, &bold)?;
    }
    for (row, cells) in (1u32..).zip(rows) {
        for (col, cell) in (0u16..).zip(cells) {
            match cell {
                Cell::Text(text) => sheet.write_string(row, col, text)?,
                Cell::Number(number) => sheet.write_number(row, col, number)?,
                Cell::Empty => sheet,
            };
        }
    }
    sheet.set_freeze_panes(1, 0)?;
    sheet.autofit();
    Ok(())
}

fn workbook(recap: &Recap) -> Result<Vec<u8>, XlsxError> {
    let date = format_description!("[day]/[month]/[year]");
    let from = recap.from.to_offset(WIB).date();
    let last_day = (recap.to - Duration::nanoseconds(1)).to_offset(WIB).date();
    let period = format!(
        "{} – {}",
        from.format(&date).unwrap_or_default(),
        last_day.format(&date).unwrap_or_default()
    );
    let t = &recap.totals;

    let mut book = Workbook::new();
    table(
        book.add_worksheet().set_name("Ringkasan")?,
        &["Keterangan", "Nilai"],
        vec![
            vec!["Periode".into(), period.into()],
            vec!["Laporan masuk".into(), t.received.into()],
            vec!["Ditolak".into(), t.rejected.into()],
            vec!["Duplikat".into(), t.duplicate.into()],
            vec!["Selesai".into(), t.resolved.into()],
            vec!["Masih terbuka".into(), t.still_open.into()],
            vec!["Eskalasi".into(), t.escalations.into()],
            vec!["Respons terlambat".into(), t.late_responses.into()],
            vec![
                "Rata-rata waktu respons (menit)".into(),
                recap.avg_response_minutes.into(),
            ],
            vec![
                "Rata-rata waktu penyelesaian (menit)".into(),
                recap.avg_resolution_minutes.into(),
            ],
            vec![
                "Ambang toilet bermasalah (laporan)".into(),
                i64::from(recap.problem_toilet_threshold).into(),
            ],
        ],
    )?;
    table(
        book.add_worksheet().set_name("Per Toilet")?,
        &["Lokasi", "Laporan", "Selesai", "Bermasalah"],
        recap
            .by_toilet
            .iter()
            .map(|r| {
                vec![
                    r.location.clone().into(),
                    r.reports.into(),
                    r.resolved.into(),
                    (if r.flagged { "Ya" } else { "Tidak" }).into(),
                ]
            })
            .collect(),
    )?;
    table(
        book.add_worksheet().set_name("Per Petugas")?,
        &[
            "Petugas",
            "Ditugaskan",
            "Diterima",
            "Selesai",
            "Tidak direspons",
            "Menolak",
            "Rata-rata respons (menit)",
        ],
        recap
            .by_staff
            .iter()
            .map(|r| {
                vec![
                    r.name.clone().into(),
                    r.assigned.into(),
                    r.accepted.into(),
                    r.completed.into(),
                    r.expired.into(),
                    r.declined.into(),
                    r.avg_response_minutes.into(),
                ]
            })
            .collect(),
    )?;
    table(
        book.add_worksheet().set_name("Per Gedung")?,
        &["Gedung", "Laporan"],
        recap
            .by_building
            .iter()
            .map(|r| vec![r.name.clone().into(), r.count.into()])
            .collect(),
    )?;
    table(
        book.add_worksheet().set_name("Per Kategori")?,
        &["Kategori", "Jumlah"],
        recap
            .by_category
            .iter()
            .map(|r| vec![r.category.label_id().into(), r.count.into()])
            .collect(),
    )?;
    table(
        book.add_worksheet().set_name("Harian")?,
        &["Tanggal", "Masuk", "Selesai"],
        recap
            .daily
            .iter()
            .map(|r| {
                vec![
                    r.date.format(&date).unwrap_or_default().into(),
                    r.received.into(),
                    r.resolved.into(),
                ]
            })
            .collect(),
    )?;
    book.save_to_buffer()
}

impl SpreadsheetRenderer for XlsxRenderer {
    fn recap_workbook(&self, recap: &Recap) -> AppResult<Vec<u8>> {
        workbook(recap).map_err(|e| AppError::Internal(e.into()))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kato_application::queries::{DailyRow, RecapPeriod, RecapTotals, ToiletRecapRow};
    use kato_domain::ToiletId;
    use time::macros::{date, datetime};

    #[test]
    fn renders_a_valid_workbook() {
        let recap = Recap {
            period: RecapPeriod::Day,
            from: datetime!(2026-12-08 17:00 UTC),
            to: datetime!(2026-12-09 17:00 UTC),
            totals: RecapTotals {
                received: 3,
                resolved: 2,
                ..Default::default()
            },
            avg_response_minutes: Some(4.26),
            avg_resolution_minutes: None,
            by_building: Vec::new(),
            by_category: Vec::new(),
            by_toilet: vec![ToiletRecapRow {
                toilet_id: ToiletId::new(),
                location: "Gedung A · Lt 1 · Toilet Pria".to_owned(),
                reports: 3,
                resolved: 2,
                flagged: false,
            }],
            by_staff: Vec::new(),
            daily: vec![DailyRow {
                date: date!(2026 - 12 - 09),
                received: 3,
                resolved: 2,
            }],
            problem_toilet_threshold: 5,
        };
        let bytes = XlsxRenderer.recap_workbook(&recap).unwrap();
        assert_eq!(&bytes[..2], b"PK");
    }
}

//! Text building for WhatsApp messages and polls.

use kato_domain::IssueCategory;

pub const ACCEPT_OPTION: &str = "✅ Saya Kerjakan";
pub const DECLINE_OPTION: &str = "❌ Tidak Bisa";
/// WhatsApp polls accept 2 to 12 options of at most 100 characters.
pub const MAX_POLL_OPTIONS: usize = 12;
const MAX_OPTION_CHARS: usize = 100;

/// Replaces `{name}` placeholders; unknown placeholders are left as-is so typos stay visible.
pub fn render(template: &str, values: &[(&str, &str)]) -> String {
    values.iter().fold(template.to_owned(), |text, (name, value)| {
        text.replace(&format!("{{{name}}}"), value)
    })
}

pub fn issues_label(categories: &[IssueCategory]) -> String {
    if categories.is_empty() {
        return "-".into();
    }
    categories.iter().map(|c| c.label_id()).collect::<Vec<_>>().join(", ")
}

/// Poll option text for a staff member, disambiguated by phone suffix when names repeat.
pub fn staff_option(name: &str, phone: &str, name_is_unique: bool) -> String {
    let label = if name_is_unique {
        name.to_owned()
    } else {
        let suffix = &phone[phone.len().saturating_sub(4)..];
        format!("{name} (…{suffix})")
    };
    label.chars().take(MAX_OPTION_CHARS).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renders_known_placeholders_only() {
        let text = render(
            "Tiket {ticket} di {location} {unknown}",
            &[("ticket", "KTO-1"), ("location", "Lt 2")],
        );
        assert_eq!(text, "Tiket KTO-1 di Lt 2 {unknown}");
    }

    #[test]
    fn duplicate_names_get_phone_suffix() {
        assert_eq!(staff_option("Sri", "6281234567890", true), "Sri");
        assert_eq!(staff_option("Sri", "6281234567890", false), "Sri (…7890)");
    }
}

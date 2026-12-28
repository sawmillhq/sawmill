//! Small Markdown helpers that links and the import share.

/// Tracks fenced code blocks while going through a page line by line.
#[derive(Default)]
pub(crate) struct Fences(Option<(u8, usize)>);

impl Fences {
    /// Whether `line` (the next line of the page) is part of a fenced code
    /// block, its fences included.
    pub(crate) fn code(&mut self, line: &str) -> bool {
        let trimmed = line.trim_start_matches(' ');
        let indented = line.len() - trimmed.len() >= 4;
        let marker = trimmed.bytes().next().filter(|b| *b == b'`' || *b == b'~');
        let run = marker.map_or(0, |m| trimmed.bytes().take_while(|b| *b == m).count());
        if let Some((m, n)) = self.0 {
            if !indented && marker == Some(m) && run >= n && trimmed[run..].trim().is_empty() {
                self.0 = None;
            }
            return true;
        }
        if !indented && run >= 3 {
            self.0 = Some((marker.unwrap_or(b'`'), run));
            return true;
        }
        false
    }
}

/// "https:", "mailto:", …: an address somewhere else, not a file here.
pub(crate) fn has_scheme(address: &str) -> bool {
    let Some(colon) = address.find(':') else {
        return false;
    };
    let scheme = &address[..colon];
    scheme.starts_with(|c: char| c.is_ascii_alphabetic())
        && scheme
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
}

/// Text as link text: what Markdown would read otherwise escaped.
pub(crate) fn escape(text: &str) -> String {
    let mut out = String::new();
    for c in text.chars() {
        if matches!(c, '\\' | '[' | ']' | '*' | '_' | '`' | '<' | '>') {
            out.push('\\');
        }
        out.push(c);
    }
    out
}

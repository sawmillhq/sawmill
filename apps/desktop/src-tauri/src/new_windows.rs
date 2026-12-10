//! Windows a page asks for, such as an embedded video's "Watch on YouTube"
//! or a link in an embedded document. The app opens no windows of its own:
//! a web address goes to the default browser, and anything else is refused.

use tauri::webview::NewWindowResponse;
use tauri::{AppHandle, Runtime, Url};
use tauri_plugin_opener::OpenerExt;

use crate::devlog;

/// Whether a window asked for at `url` opens in the browser.
fn opens_in_browser(url: &Url) -> bool {
    matches!(url.scheme(), "https" | "http")
}

/// Answers the main window's request for a new window at `url`.
pub fn handle<R: Runtime>(app: &AppHandle<R>, url: Url) -> NewWindowResponse<R> {
    if !opens_in_browser(&url) {
        devlog::warn(
            "app",
            format!("Refused to open a window at a {}: address", url.scheme()),
        );
    } else if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
        devlog::warn("app", format!("Couldn't open {url} in the browser: {e}"));
    }
    NewWindowResponse::Deny
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_addresses_open_in_the_browser() {
        let opens = |url: &str| opens_in_browser(&Url::parse(url).unwrap());
        assert!(opens("https://www.youtube.com/watch?v=aqz-KE-bpKQ"));
        assert!(opens("http://example.com/"));
        for refused in [
            "file:///etc/passwd",
            "javascript:alert(1)",
            "about:blank",
            "tauri://localhost/",
            "data:text/html,hi",
            "mailto:a@example.com",
        ] {
            assert!(!opens(refused), "{refused}");
        }
    }
}

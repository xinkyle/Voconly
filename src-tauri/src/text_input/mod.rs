//! Delivery status describes what is known about the target, not just SendInput's return code.
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum InputStatus {
    Confirmed,
    Submitted,
    NotSubmitted,
    Uncertain,
}

/// How recognized text is delivered to the target window.
///
/// `Unicode` uses SendInput with KEYEVENTF_UNICODE and never touches the system
/// clipboard. `Clipboard` keeps the legacy copy-then-paste path (with a
/// best-effort restore of the previous text).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InputMethod {
    Unicode,
    Clipboard,
}

impl InputMethod {
    /// Unknown/legacy values fall back to Unicode (the non-destructive path).
    pub fn parse(value: &str) -> Self {
        if value.eq_ignore_ascii_case("clipboard") {
            InputMethod::Clipboard
        } else {
            InputMethod::Unicode
        }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct InputOutcome {
    pub status: InputStatus,
    pub method: &'static str,
    pub reason: Option<String>,
    pub clipboard_available: bool,
}

impl InputOutcome {
    pub fn new(
        status: InputStatus,
        method: &'static str,
        reason: Option<String>,
        clipboard_available: bool,
    ) -> Self {
        Self {
            status,
            method,
            reason,
            clipboard_available,
        }
    }
}

#[cfg(windows)]
pub mod windows;

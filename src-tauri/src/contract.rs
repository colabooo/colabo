//! Values the Rust side shares with the webview, read from src/shared/contract.json (TS imports the same file).
use std::sync::LazyLock;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Contract {
    /// Images an import reads (src/editor/images.ts).
    pub image_extensions: Vec<String>,
    /// Formats the export tool writes (src/ai/exportTool.ts).
    pub export_formats: Vec<String>,
    /// Largest bridge request body; the pointer tool keeps typed text 64 bytes under it (src/ai/pointer.ts).
    pub max_request_bytes: u64,
    /// How long the bridge waits for the editor to answer a call. Playback spends at most half of it on
    /// cursor animation (src/ai/player.ts), and `colabo mcp` waits a little longer, so the app's own
    /// app_timeout answer arrives before the HTTP request gives up.
    pub bridge_timeout_secs: u64,
}

pub static CONTRACT: LazyLock<Contract> =
    LazyLock::new(|| serde_json::from_str(include_str!("../../src/shared/contract.json")).expect("src/shared/contract.json"));

#[cfg(test)]
mod tests {
    #[test]
    fn contract_parses() {
        assert_eq!(super::CONTRACT.max_request_bytes, 8 * 1024 * 1024);
    }
}

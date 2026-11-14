// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod bridge;
mod files;
mod mcp;

fn main() {
    if std::env::args().nth(1).as_deref() == Some("mcp") {
        return mcp::run();
    }
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| bridge::start(app.handle().clone()))
        .invoke_handler(tauri::generate_handler![
            files::read_file,
            files::write_file,
            bridge::ai_ready,
            bridge::ai_not_ready,
            bridge::ai_respond
        ])
        .run(tauri::generate_context!())
        .expect("error while running colabo");
}

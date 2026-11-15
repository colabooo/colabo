// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;

mod bridge;
mod console;
mod files;
mod install;
mod mcp;
mod recovery;
#[cfg(target_os = "macos")]
mod menu;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    match args.get(1).map(String::as_str) {
        Some("mcp") => return mcp::run(),
        Some(cmd @ ("install" | "uninstall")) => {
            console::attach_for_cli();
            std::process::exit(install::run(cmd == "install", &args[2..]));
        }
        Some("--help" | "-h") => {
            console::attach_for_cli();
            println!("Usage: colabo [--help|-h]\n       colabo install|uninstall [options]\n       colabo mcp\n\nRun install --help or uninstall --help for agent setup options.\nRun without arguments to open the app.");
            return;
        }
        _ => {}
    }
    let builder = tauri::Builder::default();
    // Windows / Linux have no menu bar by default; their shortcuts arrive as keydown in the page.
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::on_event);
    builder
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            app.manage(recovery::RecoveryStore::open(app.path().app_data_dir()?)?);
            bridge::start(app.handle().clone())
        })
        .invoke_handler(tauri::generate_handler![
            files::read_file,
            files::write_file,
            files::path_exists,
            recovery::recovery_read,
            recovery::recovery_write,
            recovery::recovery_clear,
            bridge::ai_ready,
            bridge::ai_not_ready,
            bridge::ai_respond
        ])
        .run(tauri::generate_context!())
        .expect("error while running colabo");
}

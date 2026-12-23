// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::Manager;

mod bridge;
mod components;
mod console;
mod contract;
mod files;
mod install;
mod mcp;
mod recovery;
mod lifecycle;
mod video;
#[cfg(target_os = "macos")]
mod menu;
#[cfg(target_os = "macos")]
mod macos_quit;

// The page's language for the native menu; only macOS has one.
#[tauri::command]
fn set_menu_lang<R: tauri::Runtime>(app: tauri::AppHandle<R>, lang: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    return menu::set_lang(&app, lang).map_err(|e| e.to_string());
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (app, lang);
        Ok(())
    }
}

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
    let builder = builder.menu(menu::build).on_menu_event(menu::on_event)
        // wry's own handler only reloads the page; the bridge first fails the call in flight (else it waits 120 s).
        .on_web_content_process_terminate(|webview| {
            if let Some(bridge) = webview.try_state::<bridge::Bridge>() {
                bridge.terminated();
            }
            if let Err(e) = webview.reload() {
                eprintln!("colabo: could not reload the page after its web process ended: {e}");
            }
        });
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(lifecycle::CloseState::default())
        .on_window_event(lifecycle::on_window_event)
        .setup(|app| {
            #[cfg(target_os = "macos")]
            macos_quit::install(app.handle())?;
            // A setup error aborts through the native event loop, so a store failure exits plainly instead.
            let store = recovery::RecoveryStore::open(app.path().app_data_dir()?).unwrap_or_else(|e| {
                let running = e.kind() == std::io::ErrorKind::WouldBlock;
                eprintln!("colabo: {}", if running { "Colabo is already running".into() } else { e.to_string() });
                std::process::exit(if running { 0 } else { 1 })
            });
            app.manage(store);
            video::clean_temp();
            // Without it the library commands fail and the editor says so; decks still work.
            match components::ComponentStore::open(app.path().app_data_dir()?) {
                Ok(components) => _ = app.manage(components),
                Err(e) => eprintln!("colabo: component library unavailable: {e}"),
            }
            bridge::start(app.handle().clone())
        })
        .invoke_handler(tauri::generate_handler![
            files::read_file,
            files::write_file,
            files::path_exists,
            files::file_stamp,
            files::same_file,
            files::save_font_files,
            files::check_writable,
            video::ffmpeg_available,
            video::ffmpeg_mp4,
            recovery::recovery_read,
            recovery::recovery_write,
            recovery::recovery_clear,
            recovery::recovery_set_aside,
            components::component_list,
            components::component_read,
            components::component_write,
            components::component_delete,
            components::component_reveal,
            lifecycle::close_ack,
            lifecycle::finish_close,
            bridge::ai_ready,
            bridge::ai_not_ready,
            bridge::ai_waiting,
            bridge::ai_start,
            bridge::ai_respond,
            bridge::ai_recycle,
            bridge::ai_resume,
            bridge::web_footprint,
            bridge::web_restart,
            set_menu_lang
        ])
        .build(tauri::generate_context!())
        .expect("error while building colabo")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                bridge::remove_session();
                video::stop();
            }
            lifecycle::on_event(app, event)
        });
}

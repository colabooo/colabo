// macOS app menu: Tauri's default, except Undo / Redo / Select All are our own items. The predefined ones
// send undo: / selectAll: to the webview, which swallows Cmd+Z / Cmd+A before the page sees them.
// Each of ours emits `menu` with its id; the page applies it to the deck or to the focused text field.
// Cut / Copy / Paste stay predefined: they fire DOM copy / cut / paste events the page handles.
// Save As is ours too (File menu). Every title comes from `label`, in the page's language once it calls
// `set_menu_lang`: predefined items keep their actions but get our text, since Muda's fallback is English.
use tauri::menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Emitter, Runtime};

const EMIT_IDS: [&str; 4] = ["undo", "redo", "selectAll", "saveAs"];
#[cfg(test)]
const LABEL_IDS: [&str; 21] = [
    "file", "edit", "view", "window", "help", "undo", "redo", "selectAll", "saveAs", "about", "services", "hide", "hideOthers", "quit",
    "closeWindow", "cut", "copy", "paste", "fullscreen", "minimize", "zoom",
];

fn label(lang: &str, id: &str) -> &'static str {
    let ko = lang == "ko";
    match id {
        "file" => if ko { "파일" } else { "File" },
        "edit" => if ko { "편집" } else { "Edit" },
        "view" => if ko { "보기" } else { "View" },
        "window" => if ko { "윈도우" } else { "Window" },
        "help" => if ko { "도움말" } else { "Help" },
        "undo" => if ko { "실행 취소" } else { "Undo" },
        "redo" => if ko { "다시 실행" } else { "Redo" },
        "selectAll" => if ko { "모두 선택" } else { "Select All" },
        "saveAs" => if ko { "다른 이름으로 저장…" } else { "Save As…" },
        // `{name}` is the app name.
        "about" => if ko { "{name}에 관하여" } else { "About {name}" },
        "services" => if ko { "서비스" } else { "Services" },
        "hide" => if ko { "{name} 가리기" } else { "Hide {name}" },
        "hideOthers" => if ko { "기타 가리기" } else { "Hide Others" },
        "quit" => if ko { "{name} 종료" } else { "Quit {name}" },
        "closeWindow" => if ko { "윈도우 닫기" } else { "Close Window" },
        "cut" => if ko { "오려두기" } else { "Cut" },
        "copy" => if ko { "복사하기" } else { "Copy" },
        "paste" => if ko { "붙여넣기" } else { "Paste" },
        "fullscreen" => if ko { "전체 화면 시작" } else { "Enter Full Screen" },
        "minimize" => if ko { "최소화" } else { "Minimize" },
        "zoom" => if ko { "확대/축소" } else { "Zoom" },
        _ => "",
    }
}

pub fn build<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<Menu<R>> {
    build_in(app, "en")
}

// Rebuilds the menu in the page's language (`ko`, otherwise English). Menus live on the main thread.
pub fn set_lang<R: Runtime>(app: &AppHandle<R>, lang: String) -> tauri::Result<()> {
    let handle = app.clone();
    app.run_on_main_thread(move || {
        if let Err(e) = build_in(&handle, &lang).and_then(|m| handle.set_menu(m).map(|_| ())) {
            eprintln!("colabo: menu: {e}");
        }
    })
}

fn build_in<R: Runtime>(app: &AppHandle<R>, lang: &str) -> tauri::Result<Menu<R>> {
    let name = app.package_info().name.clone();
    let l = |id: &str| label(lang, id).replace("{name}", &name);
    let about = AboutMetadata { name: Some(name.clone()), version: Some(app.package_info().version.to_string()), ..Default::default() };
    let sep = || PredefinedMenuItem::separator(app);
    let item = |id: &str, accel: &str| MenuItem::with_id(app, id, l(id), true, Some(accel));
    let t = |id: &str| Some(l(id));
    Menu::with_items(
        app,
        &[
            &Submenu::with_items(
                app,
                &name,
                true,
                &[
                    &PredefinedMenuItem::about(app, t("about").as_deref(), Some(about))?,
                    &sep()?,
                    &PredefinedMenuItem::services(app, t("services").as_deref())?,
                    &sep()?,
                    &PredefinedMenuItem::hide(app, t("hide").as_deref())?,
                    &PredefinedMenuItem::hide_others(app, t("hideOthers").as_deref())?,
                    &sep()?,
                    &PredefinedMenuItem::quit(app, t("quit").as_deref())?,
                ],
            )?,
            &Submenu::with_items(app, l("file"), true, &[&item("saveAs", "CmdOrCtrl+Shift+S")?, &sep()?, &PredefinedMenuItem::close_window(app, t("closeWindow").as_deref())?])?,
            &Submenu::with_items(
                app,
                l("edit"),
                true,
                &[
                    &item("undo", "CmdOrCtrl+Z")?,
                    &item("redo", "CmdOrCtrl+Shift+Z")?,
                    &sep()?,
                    &PredefinedMenuItem::cut(app, t("cut").as_deref())?,
                    &PredefinedMenuItem::copy(app, t("copy").as_deref())?,
                    &PredefinedMenuItem::paste(app, t("paste").as_deref())?,
                    &item("selectAll", "CmdOrCtrl+A")?,
                ],
            )?,
            &Submenu::with_items(app, l("view"), true, &[&PredefinedMenuItem::fullscreen(app, t("fullscreen").as_deref())?])?,
            &Submenu::with_id_and_items(
                app,
                WINDOW_SUBMENU_ID,
                l("window"),
                true,
                &[&PredefinedMenuItem::minimize(app, t("minimize").as_deref())?, &PredefinedMenuItem::maximize(app, t("zoom").as_deref())?, &sep()?, &PredefinedMenuItem::close_window(app, t("closeWindow").as_deref())?],
            )?,
            &Submenu::with_id_and_items(app, HELP_SUBMENU_ID, l("help"), true, &[])?,
        ],
    )
}

pub fn on_event<R: Runtime>(app: &AppHandle<R>, e: MenuEvent) {
    let id = e.id().as_ref();
    if EMIT_IDS.contains(&id) {
        let _ = app.emit("menu", id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn every_label_exists_in_both_languages() {
        for id in LABEL_IDS {
            assert!(!label("en", id).is_empty() && !label("ko", id).is_empty(), "{id}");
        }
        assert_eq!(label("ko", "undo"), "실행 취소");
        assert_eq!(label("en", "undo"), "Undo");
        assert_eq!(label("ko", "saveAs"), "다른 이름으로 저장…");
        assert_eq!(label("fr", "file"), "File");
        assert_eq!(label("ko", "about"), "{name}에 관하여");
        assert_eq!(label("ko", "cut"), "오려두기");
    }
}

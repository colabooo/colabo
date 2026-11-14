use tauri::ipc::Response;

#[tauri::command]
pub fn read_file(path: String) -> Result<Response, String> {
    std::fs::read(&path)
        .map(Response::new)
        .map_err(|e| format!("{path}: {e}"))
}

#[tauri::command]
pub fn path_exists(path: String) -> bool {
    std::path::Path::new(&path).exists()
}

#[tauri::command]
pub fn write_file(path: String, data: Vec<u8>) -> Result<(), String> {
    let tmp = format!("{path}.tmp");
    std::fs::write(&tmp, data)
        .and_then(|_| std::fs::rename(&tmp, &path))
        .map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("{path}: {e}")
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn path_exists_reports_files_and_dirs() {
        let dir = std::env::temp_dir().join(format!("colabo-exists-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("a.pdf");
        assert!(!path_exists(f.display().to_string()));
        std::fs::write(&f, b"x").unwrap();
        assert!(path_exists(f.display().to_string()));
        assert!(path_exists(dir.display().to_string()));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn failed_rename_removes_the_tmp_file() {
        // The target is a non-empty directory, so the write succeeds and the rename fails.
        let dir = std::env::temp_dir().join(format!("colabo-write-{}", std::process::id()));
        let target = dir.join("out.pdf");
        std::fs::create_dir_all(target.join("child")).unwrap();
        let path = target.display().to_string();
        assert!(write_file(path.clone(), vec![1, 2, 3]).is_err());
        assert!(!std::path::Path::new(&format!("{path}.tmp")).exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

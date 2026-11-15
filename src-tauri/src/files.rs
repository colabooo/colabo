use std::io::Write;
use tauri::ipc::{InvokeBody, Request, Response};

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
pub fn write_file(request: Request<'_>) -> Result<(), String> {
    let path: String = serde_json::from_str(
        request
            .headers()
            .get("x-colabo-path")
            .and_then(|value| value.to_str().ok())
            .ok_or("missing x-colabo-path header")?,
    )
    .map_err(|e| format!("invalid path: {e}"))?;
    let InvokeBody::Raw(data) = request.body() else {
        return Err("expected raw file bytes".into());
    };
    write_bytes(&path, data)
}

fn write_bytes(path: &str, data: &[u8]) -> Result<(), String> {
    let tmp = format!("{path}.tmp");
    let result = (|| -> std::io::Result<()> {
        let mut file = std::fs::File::create(&tmp)?;
        file.write_all(data)?;
        file.sync_all()?;
        drop(file);
        std::fs::rename(&tmp, path)?;
        // Persist the rename before the frontend is allowed to delete recovery.
        #[cfg(unix)]
        {
            let parent = std::path::Path::new(path)
                .parent()
                .filter(|p| !p.as_os_str().is_empty())
                .unwrap_or(std::path::Path::new("."));
            std::fs::File::open(parent)?.sync_all()?;
        }
        Ok(())
    })();
    result.map_err(|e| {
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
    fn saves_and_replaces_exact_bytes_at_a_unicode_path() {
        let dir = std::env::temp_dir().join(format!("colabo-save-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("한글 😀.colabo").display().to_string();
        write_bytes(&path, &[0, 255, 42]).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [0, 255, 42]);
        write_bytes(&path, &[1]).unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), [1]);
        assert!(!std::path::Path::new(&format!("{path}.tmp")).exists());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn failed_rename_removes_the_tmp_file() {
        // The target is a non-empty directory, so the write succeeds and the rename fails.
        let dir = std::env::temp_dir().join(format!("colabo-write-{}", std::process::id()));
        let target = dir.join("out.pdf");
        std::fs::create_dir_all(target.join("child")).unwrap();
        let path = target.display().to_string();
        assert!(write_bytes(&path, &[1, 2, 3]).is_err());
        assert!(!std::path::Path::new(&format!("{path}.tmp")).exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

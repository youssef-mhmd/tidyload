//! Download-completion readiness checks (PRD §7.2).
//! Hard rule: never move or lock a file that is still being written.

use crate::rules::extract_extension;
use std::fs;
use std::path::Path;
use std::time::SystemTime;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct FileSnapshot {
    pub size: u64,
    pub mtime: SystemTime,
}

pub fn is_temp_extension(path: &Path, temp_extensions: &[String]) -> bool {
    let ext = extract_extension(path);
    if ext.is_empty() {
        return false;
    }
    temp_extensions.iter().any(|t| t == &ext)
}

pub fn is_ignored_file(path: &Path) -> bool {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return true;
    };
    let lower = name.to_ascii_lowercase();
    if lower == "desktop.ini" || lower == "thumbs.db" || name.starts_with("~$") {
        return true;
    }

    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Storage::FileSystem::{
            GetFileAttributesW, FILE_ATTRIBUTE_HIDDEN, FILE_ATTRIBUTE_SYSTEM, INVALID_FILE_ATTRIBUTES,
        };
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let attrs = unsafe { GetFileAttributesW(wide.as_ptr()) };
        if attrs != INVALID_FILE_ATTRIBUTES
            && (attrs & (FILE_ATTRIBUTE_HIDDEN | FILE_ATTRIBUTE_SYSTEM)) != 0
        {
            return true;
        }
    }

    false
}

/// Firefox creates an empty `foo.pdf` alongside a growing `foo.pdf.part`.
pub fn has_part_sibling(path: &Path) -> bool {
    let mut part = path.as_os_str().to_os_string();
    part.push(".part");
    Path::new(&part).exists()
}

pub fn snapshot(path: &Path) -> Option<FileSnapshot> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let mtime = meta.modified().ok()?;
    Some(FileSnapshot {
        size: meta.len(),
        mtime,
    })
}

/// Verify no other process holds the file open by opening it with exclusive share mode (0) on Windows.
pub fn is_exclusively_accessible(path: &Path) -> bool {
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::{CloseHandle, GENERIC_READ, GENERIC_WRITE, INVALID_HANDLE_VALUE};
        use windows_sys::Win32::Storage::FileSystem::{
            CreateFileW, FILE_ATTRIBUTE_NORMAL, OPEN_EXISTING,
        };
        let wide: Vec<u16> = path.as_os_str().encode_wide().chain(std::iter::once(0)).collect();
        let handle = unsafe {
            CreateFileW(
                wide.as_ptr(),
                GENERIC_READ | GENERIC_WRITE,
                0, // dwShareMode = 0 (exclusive)
                std::ptr::null(),
                OPEN_EXISTING,
                FILE_ATTRIBUTE_NORMAL,
                std::ptr::null_mut(),
            )
        };
        if handle == INVALID_HANDLE_VALUE {
            return false;
        }
        unsafe { CloseHandle(handle) };
        true
    }

    #[cfg(not(windows))]
    {
        fs::OpenOptions::new().read(true).write(true).open(path).is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::default_temp_extensions;
    use tempfile::tempdir;

    #[test]
    fn temp_and_ignored_checks() {
        let temps = default_temp_extensions();
        assert!(is_temp_extension(Path::new("movie.mp4.crdownload"), &temps));
        assert!(is_temp_extension(Path::new("file.part"), &temps));
        assert!(!is_temp_extension(Path::new("report.pdf"), &temps));
        assert!(is_ignored_file(Path::new("desktop.ini")));
        assert!(is_ignored_file(Path::new("~$budget.xlsx")));
    }

    #[test]
    fn exclusive_lock_detected() {
        let dir = tempdir().unwrap();
        let p = dir.path().join("locked.pdf");
        fs::write(&p, b"data").unwrap();
        assert!(is_exclusively_accessible(&p));

        #[cfg(windows)]
        {
            use std::os::windows::fs::OpenOptionsExt;
            let _guard = fs::OpenOptions::new()
                .read(true)
                .write(true)
                .share_mode(0)
                .open(&p)
                .unwrap();
            assert!(!is_exclusively_accessible(&p));
        }
    }
}

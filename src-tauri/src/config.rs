//! Configuration load/save/validation, defaults, and Windows Known Folder resolution (PRD §7.8).

use crate::rules::{default_groups, normalize_extension, Group};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const BAD_FOLDER_CHARS: &[char] = &['<', '>', ':', '"', '/', '\\', '|', '?', '*'];

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Config {
    pub watched_folder: String,
    #[serde(default)]
    pub watched_folders: Vec<String>,
    pub groups: Vec<Group>,
    pub temp_extensions: Vec<String>,
    pub debounce_ms: u64,
    pub toasts_enabled: bool,
    pub start_with_windows: bool,
    #[serde(default = "default_true")]
    pub start_minimized: bool,
    pub sort_existing_on_startup: bool,
    #[serde(default)]
    pub auto_clean_new_folders: bool,
    #[serde(default)]
    pub onboarding_completed: bool,
    pub other_enabled: bool,
    pub other_folder: String,
}

pub fn default_temp_extensions() -> Vec<String> {
    vec![
        "crdownload",
        "part",
        "partial",
        "download",
        "tmp",
        "opdownload",
        "!ut",
        "!qb",
    ]
    .into_iter()
    .map(String::from)
    .collect()
}

/// Resolve the user's real Downloads folder via SHGetKnownFolderPath(FOLDERID_Downloads) on Windows.
pub fn default_downloads_dir() -> PathBuf {
    #[cfg(windows)]
    {
        use std::ffi::OsString;
        use std::os::windows::ffi::OsStringExt;
        use windows_sys::Win32::System::Com::CoTaskMemFree;
        use windows_sys::Win32::UI::Shell::{FOLDERID_Downloads, SHGetKnownFolderPath};

        unsafe {
            let mut raw_path: *mut u16 = std::ptr::null_mut();
            let hr = SHGetKnownFolderPath(&FOLDERID_Downloads, 0, std::ptr::null_mut(), &mut raw_path);
            if hr == 0 && !raw_path.is_null() {
                let mut len = 0usize;
                while *raw_path.add(len) != 0 {
                    len += 1;
                }
                let slice = std::slice::from_raw_parts(raw_path, len);
                let path = PathBuf::from(OsString::from_wide(slice));
                CoTaskMemFree(raw_path as *const _);
                if !path.as_os_str().is_empty() {
                    return path;
                }
            }
        }
    }

    if let Some(dirs) = directories::UserDirs::new() {
        if let Some(dl) = dirs.download_dir() {
            return dl.to_path_buf();
        }
        return dirs.home_dir().join("Downloads");
    }
    PathBuf::from("Downloads")
}

/// Default app data directory: `%APPDATA%\DownloadSorter`.
pub fn default_app_dir() -> PathBuf {
    if let Ok(appdata) = std::env::var("APPDATA") {
        return PathBuf::from(appdata).join("DownloadSorter");
    }
    if let Some(base) = directories::BaseDirs::new() {
        return base.config_dir().join("DownloadSorter");
    }
    PathBuf::from(".download-sorter")
}

impl Default for Config {
    fn default() -> Self {
        let primary = default_downloads_dir().to_string_lossy().into_owned();
        Self {
            watched_folder: primary.clone(),
            watched_folders: vec![primary],
            groups: default_groups(),
            temp_extensions: default_temp_extensions(),
            debounce_ms: 250,
            toasts_enabled: true,
            start_with_windows: true,
            start_minimized: true,
            sort_existing_on_startup: false,
            auto_clean_new_folders: false,
            onboarding_completed: false,
            other_enabled: true,
            other_folder: "Other".to_string(),
        }
    }
}

pub fn validate_folder_name(name: &str, label: &str) -> Result<String, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} cannot be empty."));
    }
    if trimmed == "." || trimmed == ".." || trimmed.contains("..") {
        return Err(format!("{label} cannot contain '..'."));
    }
    if trimmed.chars().any(|c| BAD_FOLDER_CHARS.contains(&c)) {
        return Err(format!("{label} contains invalid Windows filename characters."));
    }
    Ok(trimmed.to_string())
}

impl Config {
    /// Return all active watched folders, deduplicated case-insensitively.
    pub fn all_watched_folders(&self) -> Vec<String> {
        let mut out = Vec::new();
        let mut seen = HashSet::new();
        let candidates = if self.watched_folders.is_empty() {
            vec![self.watched_folder.clone()]
        } else {
            self.watched_folders.clone()
        };
        for raw in candidates {
            let trimmed = raw.trim().trim_end_matches(['\\', '/']).to_string();
            // Keep drive root like "C:\" intact if someone trimmed it to "C:"
            let normalized = if trimmed.len() == 2 && trimmed.ends_with(':') {
                format!("{trimmed}\\")
            } else {
                trimmed
            };
            if normalized.is_empty() {
                continue;
            }
            if seen.insert(normalized.to_ascii_lowercase()) {
                out.push(normalized);
            }
        }
        out
    }

    pub fn validate_and_normalize(mut self) -> Result<Self, String> {
        let folders = self.all_watched_folders();
        if folders.is_empty() {
            return Err("At least one watched folder is required.".into());
        }
        self.watched_folder = folders[0].clone();
        self.watched_folders = folders;
        if self.debounce_ms > 60_000 {
            return Err("Stability wait time must be between 0 and 60,000 ms.".into());
        }
        self.other_folder = validate_folder_name(&self.other_folder, "Other folder name")?;

        let mut seen_names = HashSet::new();
        for g in &mut self.groups {
            g.name = validate_folder_name(&g.name, "Group name")?;
            g.folder = validate_folder_name(&g.folder, "Destination folder")?;
            let key = g.name.to_ascii_lowercase();
            if !seen_names.insert(key) {
                return Err(format!("Two groups share the name '{}'.", g.name));
            }
            let mut seen_ext = HashSet::new();
            let mut cleaned = Vec::with_capacity(g.extensions.len());
            for ext in &g.extensions {
                let n = normalize_extension(ext);
                if !n.is_empty() && seen_ext.insert(n.clone()) {
                    cleaned.push(n);
                }
            }
            g.extensions = cleaned;
        }

        self.temp_extensions = self
            .temp_extensions
            .iter()
            .map(|e| normalize_extension(e))
            .filter(|e| !e.is_empty())
            .collect();

        Ok(self)
    }
}

/// Load config from disk; if corrupt, back it up as `config.bad.json` and return defaults.
pub fn load_config(path: &Path) -> Config {
    if !path.exists() {
        return Config::default();
    }
    let raw = match fs::read_to_string(path) {
        Ok(s) => s,
        Err(e) => {
            log::warn!("failed to read config {}: {e}", path.display());
            return Config::default();
        }
    };
    match serde_json::from_str::<serde_json::Value>(&raw) {
        Ok(mut val) => {
            // Existing configs written before onboarding existed should not re-trigger first-run setup.
            if let Some(obj) = val.as_object_mut() {
                if !obj.contains_key("onboarding_completed") {
                    obj.insert("onboarding_completed".into(), serde_json::Value::Bool(true));
                }
            }
            match serde_json::from_value::<Config>(val).and_then(|c| {
                c.validate_and_normalize().map_err(|msg| {
                    serde_json::Error::io(std::io::Error::new(std::io::ErrorKind::InvalidData, msg))
                })
            }) {
                Ok(cfg) => cfg,
                Err(e) => {
                    log::error!("corrupt config at {}: {e}; backing up to config.bad.json", path.display());
                    let backup = path.with_file_name("config.bad.json");
                    let _ = fs::copy(path, backup);
                    Config::default()
                }
            }
        }
        Err(e) => {
            log::error!("corrupt config at {}: {e}; backing up to config.bad.json", path.display());
            let backup = path.with_file_name("config.bad.json");
            let _ = fs::copy(path, backup);
            Config::default()
        }
    }
}

pub fn save_config(cfg: &Config, path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed to create config dir: {e}"))?;
    }
    let json = serde_json::to_string_pretty(cfg).map_err(|e| format!("Failed to serialize config: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, json).map_err(|e| format!("Failed to write temp config: {e}"))?;
    fs::rename(&tmp, path).or_else(|_| {
        let _ = fs::remove_file(path);
        fs::rename(&tmp, path)
    }).map_err(|e| format!("Failed to save config: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn round_trip_and_corrupt_backup() {
        let dir = tempdir().unwrap();
        let cfg_path = dir.path().join("config.json");
        let mut cfg = Config::default();
        cfg.debounce_ms = 350;
        save_config(&cfg, &cfg_path).unwrap();
        let loaded = load_config(&cfg_path);
        assert_eq!(loaded.debounce_ms, 350);

        fs::write(&cfg_path, "{ not valid json").unwrap();
        let fallback = load_config(&cfg_path);
        assert_eq!(fallback.debounce_ms, 250);
        assert!(dir.path().join("config.bad.json").exists());
    }
}

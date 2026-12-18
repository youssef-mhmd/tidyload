//! Pure extension-to-group sorting rules (PRD §7.3).

use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Group {
    pub name: String,
    pub folder: String,
    pub extensions: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

const COMPOUND_ARCHIVES: &[&str] = &["tar.gz", "tar.bz2", "tar.xz"];

/// Normalize a user-provided extension (lowercase, strip whitespace and leading dots).
pub fn normalize_extension(ext: &str) -> String {
    ext.trim().trim_start_matches('.').to_ascii_lowercase()
}

/// Extract the effective extension from a file path, handling compound archive suffixes.
pub fn extract_extension(path: &Path) -> String {
    let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
        return String::new();
    };
    let lower = name.to_ascii_lowercase();
    for &compound in COMPOUND_ARCHIVES {
        let suffix = format!(".{compound}");
        if lower.ends_with(&suffix) && lower.len() > suffix.len() {
            return compound.to_string();
        }
    }
    match path.extension().and_then(|e| e.to_str()) {
        Some(ext) if !ext.is_empty() => ext.to_ascii_lowercase(),
        _ => String::new(),
    }
}

/// Match a file path to its destination folder name, or `None` if it should be left in place.
/// Returns `(group_name, folder_name)`.
pub fn match_group(
    path: &Path,
    groups: &[Group],
    other_enabled: bool,
    other_folder: &str,
) -> Option<(String, String)> {
    let ext = extract_extension(path);
    if !ext.is_empty() {
        for g in groups {
            if g.extensions.iter().any(|e| e == &ext) {
                return Some((g.name.clone(), g.folder.clone()));
            }
        }
    }
    if other_enabled {
        let folder = if other_folder.trim().is_empty() {
            "Other".to_string()
        } else {
            other_folder.trim().to_string()
        };
        Some((folder.clone(), folder))
    } else {
        None
    }
}

pub fn default_groups() -> Vec<Group> {
    let specs: &[(&str, &[&str])] = &[
        ("Images", &["jpg", "jpeg", "png", "gif", "webp", "svg", "heic", "bmp", "tiff", "ico", "avif"]),
        ("Documents", &["pdf", "doc", "docx", "txt", "rtf", "odt", "xls", "xlsx", "csv", "ppt", "pptx", "md", "epub"]),
        ("Videos", &["mp4", "mkv", "mov", "avi", "webm", "wmv", "flv", "m4v"]),
        ("Audio", &["mp3", "wav", "flac", "m4a", "aac", "ogg", "wma", "opus"]),
        ("Archives", &["zip", "rar", "7z", "tar", "gz", "bz2", "xz", "tar.gz", "tar.bz2", "tar.xz", "iso"]),
        ("Installers", &["exe", "msi", "msix", "appx", "appinstaller"]),
        (
            "Code",
            &[
                "py", "js", "ts", "html", "css", "json", "xml", "yml", "yaml", "sh", "ps1", "bat",
                "java", "c", "cpp", "cs", "go", "rs", "ipynb",
            ],
        ),
        ("Torrents", &["torrent"]),
    ];

    specs
        .iter()
        .map(|(name, exts)| Group {
            name: (*name).to_string(),
            folder: (*name).to_string(),
            extensions: exts.iter().map(|e| (*e).to_string()).collect(),
            icon: None,
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_extensions_all_match() {
        let groups = default_groups();
        for g in &groups {
            for ext in &g.extensions {
                let p = Path::new("downloads").join(format!("sample.{ext}"));
                let matched = match_group(&p, &groups, true, "Other");
                assert_eq!(matched, Some((g.name.clone(), g.folder.clone())), "ext={ext}");
            }
        }
    }

    #[test]
    fn compound_archives_and_case_insensitivity() {
        let groups = default_groups();
        assert_eq!(
            match_group(Path::new("backup.TAR.GZ"), &groups, true, "Other"),
            Some(("Archives".into(), "Archives".into()))
        );
        assert_eq!(
            match_group(Path::new("src.tar.xz"), &groups, true, "Other"),
            Some(("Archives".into(), "Archives".into()))
        );
        assert_eq!(
            match_group(Path::new("REPORT.PDF"), &groups, true, "Other"),
            Some(("Documents".into(), "Documents".into()))
        );
    }

    #[test]
    fn no_extension_and_other_toggle() {
        let groups = default_groups();
        assert_eq!(
            match_group(Path::new("README"), &groups, true, "Other"),
            Some(("Other".into(), "Other".into()))
        );
        assert_eq!(match_group(Path::new("README"), &groups, false, "Other"), None);
        assert_eq!(
            match_group(Path::new("file.unknownext"), &groups, false, "Other"),
            None
        );
    }
}

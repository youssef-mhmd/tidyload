//! Self-updater backed by GitHub Releases (`youssef-mhmd/tidyload`).

use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Read;
use std::path::PathBuf;
use std::process::Command;

const REPO_API_LATEST: &str = "https://api.github.com/repos/youssef-mhmd/tidyload/releases/latest";
pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UpdateInfo {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub release_url: String,
    pub download_url: Option<String>,
    pub asset_name: Option<String>,
    pub notes: String,
}

#[derive(Deserialize)]
struct GhRelease {
    tag_name: String,
    html_url: String,
    #[serde(default)]
    body: String,
    #[serde(default)]
    assets: Vec<GhAsset>,
}

#[derive(Deserialize)]
struct GhAsset {
    name: String,
    browser_download_url: String,
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let core = clean.split(['-', '+']).next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(l), Some(c)) => l > c,
        _ => false,
    }
}

pub fn check_latest() -> Result<UpdateInfo, String> {
    let mut resp = ureq::get(REPO_API_LATEST)
        .header("User-Agent", &format!("TidyLoad/{CURRENT_VERSION}"))
        .header("Accept", "application/vnd.github+json")
        .call()
        .map_err(|e| format!("Could not reach GitHub: {e}"))?;

    let release: GhRelease = resp
        .body_mut()
        .read_json()
        .map_err(|e| format!("Could not read release info: {e}"))?;

    let latest_clean = release.tag_name.trim_start_matches(['v', 'V']).to_string();
    let has_update = is_newer(&latest_clean, CURRENT_VERSION);

    // Prefer Windows NSIS setup installer, falling back to any .exe asset
    let asset = release
        .assets
        .iter()
        .find(|a| {
            let n = a.name.to_ascii_lowercase();
            n.ends_with(".exe") && n.contains("setup")
        })
        .or_else(|| {
            release
                .assets
                .iter()
                .find(|a| a.name.to_ascii_lowercase().ends_with(".exe"))
        });

    Ok(UpdateInfo {
        current_version: CURRENT_VERSION.to_string(),
        latest_version: latest_clean,
        has_update,
        release_url: release.html_url,
        download_url: asset.map(|a| a.browser_download_url.clone()),
        asset_name: asset.map(|a| a.name.clone()),
        notes: release.body,
    })
}

/// Download the release asset and replace the running executable (or launch installer), then exit.
pub fn download_and_stage(download_url: &str, asset_name: &str) -> Result<PathBuf, String> {
    let mut resp = ureq::get(download_url)
        .header("User-Agent", &format!("TidyLoad/{CURRENT_VERSION}"))
        .call()
        .map_err(|e| format!("Download failed: {e}"))?;

    let mut bytes = Vec::new();
    resp.body_mut()
        .as_reader()
        .read_to_end(&mut bytes)
        .map_err(|e| format!("Failed reading update binary: {e}"))?;

    if bytes.len() < 100_000 {
        return Err("Downloaded file looks incomplete; aborting update.".into());
    }

    let tmp_path = std::env::temp_dir().join(format!("tidyload-update-{asset_name}"));
    fs::write(&tmp_path, &bytes).map_err(|e| format!("Failed writing update file: {e}"))?;
    Ok(tmp_path)
}

/// Spawn a detached updater helper that waits for this process to exit, swaps the exe, and relaunches.
pub fn launch_staged_update(staged_path: &PathBuf) -> Result<(), String> {
    let name_lower = staged_path
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();

    if name_lower.contains("setup") {
        Command::new(staged_path)
            .spawn()
            .map_err(|e| format!("Failed to launch installer: {e}"))?;
        return Ok(());
    }

    let current_exe = std::env::current_exe()
        .map_err(|e| format!("Could not resolve current executable path: {e}"))?;
    let pid = std::process::id();

    let script = format!(
        "Start-Sleep -Milliseconds 600; \
         for ($i=0; $i -lt 30; $i++) {{ if (-not (Get-Process -Id {pid} -ErrorAction SilentlyContinue)) {{ break }}; Start-Sleep -Milliseconds 250 }}; \
         Copy-Item -LiteralPath '{}' -Destination '{}' -Force; \
         Remove-Item -LiteralPath '{}' -Force -ErrorAction SilentlyContinue; \
         Start-Process -FilePath '{}'",
        staged_path.display().to_string().replace('\'', "''"),
        current_exe.display().to_string().replace('\'', "''"),
        staged_path.display().to_string().replace('\'', "''"),
        current_exe.display().to_string().replace('\'', "''"),
    );

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        Command::new("powershell")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Failed to start updater helper: {e}"))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison() {
        assert!(is_newer("0.2.0", "0.1.0"));
        assert!(is_newer("v1.0.0", "0.9.9"));
        assert!(is_newer("0.1.1", "0.1.0"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("0.0.9", "0.1.0"));
    }
}

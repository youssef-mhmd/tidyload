//! Windows "Start with Windows" HKCU Run registry key management (PRD §7.7).

#[cfg(windows)]
const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(windows)]
const VALUE_NAME: &str = "DownloadSorter";

pub fn apply(enable: bool, start_minimized: bool) -> Result<(), String> {
    #[cfg(windows)]
    {
        use winreg::enums::*;
        use winreg::RegKey;

        let hkcu = RegKey::predef(HKEY_CURRENT_USER);
        let (key, _) = hkcu
            .create_subkey(RUN_SUBKEY)
            .map_err(|e| format!("Failed to open Run registry key: {e}"))?;

        if enable {
            let exe = std::env::current_exe()
                .map_err(|e| format!("Failed to resolve executable path: {e}"))?;
            let cmd = if start_minimized {
                format!("\"{}\" --background", exe.display())
            } else {
                format!("\"{}\"", exe.display())
            };
            key.set_value(VALUE_NAME, &cmd)
                .map_err(|e| format!("Failed to write startup entry: {e}"))?;
        } else {
            let _ = key.delete_value(VALUE_NAME);
        }
        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (enable, start_minimized);
        Ok(())
    }
}

//! Windows toast notifications with 2-second batching (>3 files -> "N files sorted") (PRD §7.4).

use parking_lot::Mutex;
use std::path::Path;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

const BATCH_WINDOW: Duration = Duration::from_secs(2);
const BATCH_THRESHOLD: usize = 3;

struct PendingToast {
    file_name: String,
    group: String,
}

pub struct Notifier {
    enabled_fn: Arc<dyn Fn() -> bool + Send + Sync>,
    queue: Arc<Mutex<(Vec<PendingToast>, Option<Instant>)>>,
}

impl Notifier {
    pub fn new(enabled_fn: Arc<dyn Fn() -> bool + Send + Sync>) -> Self {
        Self {
            enabled_fn,
            queue: Arc::new(Mutex::new((Vec::new(), None))),
        }
    }

    pub fn file_sorted(&self, dst: &Path, group: &str) {
        if !(self.enabled_fn)() {
            return;
        }
        let file_name = dst
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("File")
            .to_string();

        let should_spawn_flusher = {
            let mut guard = self.queue.lock();
            guard.0.push(PendingToast {
                file_name,
                group: group.to_string(),
            });
            if guard.1.is_none() {
                guard.1 = Some(Instant::now());
                true
            } else {
                false
            }
        };

        if should_spawn_flusher {
            let queue = Arc::clone(&self.queue);
            thread::spawn(move || {
                thread::sleep(BATCH_WINDOW);
                let items = {
                    let mut guard = queue.lock();
                    guard.1 = None;
                    std::mem::take(&mut guard.0)
                };
                if items.is_empty() {
                    return;
                }
                if items.len() > BATCH_THRESHOLD {
                    send_toast("TidyLoad", &format!("{} files sorted", items.len()));
                } else {
                    for item in items {
                        send_toast("TidyLoad", &format!("{} → {}", item.file_name, item.group));
                    }
                }
            });
        }
    }

    pub fn message(&self, title: &str, body: &str) {
        if !(self.enabled_fn)() {
            return;
        }
        send_toast(title, body);
    }
}

fn send_toast(title: &str, body: &str) {
    #[cfg(windows)]
    {
        use tauri_winrt_notification::{Duration as ToastDuration, Toast};
        let _ = Toast::new(Toast::POWERSHELL_APP_ID)
            .title(title)
            .text1(body)
            .duration(ToastDuration::Short)
            .show();
    }
    #[cfg(not(windows))]
    {
        log::info!("Toast: {title} — {body}");
    }
}

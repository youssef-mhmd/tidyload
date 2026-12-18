//! Core application wiring: config, move log, worker, watcher, notifier, and state listeners.

use crate::cleanup::{apply_plan, make_plan, make_plan_for_folders, CleanupResult, Plan};
use crate::config::{default_app_dir, load_config, save_config, Config};
use crate::mover::{MoveLog, UndoResult};
use crate::notify_toast::Notifier;
use crate::watcher::Watcher;
use crate::worker::Worker;
use parking_lot::{Mutex, RwLock};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread;

pub struct AppCore {
    pub data_dir: PathBuf,
    config_path: PathBuf,
    config: Arc<RwLock<Config>>,
    saved_folders: Mutex<Vec<String>>,
    folder_override: Mutex<Option<String>>,
    pub move_log: Arc<MoveLog>,
    pub worker: Arc<Worker>,
    pub watcher: Watcher,
    pub notifier: Arc<Notifier>,
    state_listeners: Mutex<Vec<Arc<dyn Fn() + Send + Sync>>>,
}

impl AppCore {
    pub fn new(data_dir: Option<PathBuf>, folder_override: Option<String>) -> Arc<Self> {
        let data_dir = data_dir.unwrap_or_else(default_app_dir);
        let config_path = data_dir.join("config.json");
        let first_run = !config_path.exists();
        let mut cfg = load_config(&config_path);
        if first_run {
            let _ = save_config(&cfg, &config_path);
        }
        let saved_folders = cfg.all_watched_folders();
        if let Some(ref ov) = folder_override {
            cfg.watched_folder = ov.clone();
            cfg.watched_folders = vec![ov.clone()];
        }

        let watched_initial: Vec<PathBuf> = cfg
            .all_watched_folders()
            .into_iter()
            .map(PathBuf::from)
            .collect();
        let config = Arc::new(RwLock::new(cfg));
        let move_log = Arc::new(MoveLog::open(data_dir.join("moves.jsonl")));

        let cfg_for_notifier = Arc::clone(&config);
        let notifier = Arc::new(Notifier::new(Arc::new(move || {
            cfg_for_notifier.read().toasts_enabled
        })));

        let cfg_for_worker = Arc::clone(&config);
        let notifier_for_worker = Arc::clone(&notifier);
        let worker = Arc::new(Worker::new(
            Arc::new(move || cfg_for_worker.read().clone()),
            Arc::clone(&move_log),
            Arc::new(move |entry, group| {
                notifier_for_worker.file_sorted(Path::new(&entry.dst), group);
            }),
        ));

        let worker_for_watcher = Arc::clone(&worker);
        let watcher = Watcher::new(
            watched_initial,
            Arc::new(move |p| worker_for_watcher.add(p)),
        );

        Arc::new(Self {
            data_dir,
            config_path,
            config,
            saved_folders: Mutex::new(saved_folders),
            folder_override: Mutex::new(folder_override),
            move_log,
            worker,
            watcher,
            notifier,
            state_listeners: Mutex::new(Vec::new()),
        })
    }

    pub fn subscribe_state(&self, cb: Arc<dyn Fn() + Send + Sync>) {
        self.state_listeners.lock().push(cb);
    }

    fn emit_state_changed(&self) {
        let listeners = self.state_listeners.lock().clone();
        for cb in listeners {
            cb();
        }
    }

    pub fn get_config(&self) -> Config {
        self.config.read().clone()
    }

    pub fn update_config(&self, raw: Config) -> Result<Config, String> {
        let cfg = raw.validate_and_normalize()?;
        let new_folders = cfg.all_watched_folders();
        let old_folders = {
            let mut guard = self.config.write();
            let old = guard.all_watched_folders();
            *guard = cfg.clone();
            old
        };

        // Preserve --folder override semantics: never persist a CLI override to config.json
        let mut to_save = cfg.clone();
        {
            let mut ov = self.folder_override.lock();
            if let Some(ref ov_path) = *ov {
                if new_folders.len() == 1 && new_folders[0] == *ov_path {
                    let saved = self.saved_folders.lock().clone();
                    if let Some(first) = saved.first() {
                        to_save.watched_folder = first.clone();
                    }
                    to_save.watched_folders = saved;
                } else {
                    *ov = None;
                }
            }
        }
        save_config(&to_save, &self.config_path)?;

        if new_folders != old_folders {
            let old_lower: std::collections::HashSet<String> =
                old_folders.iter().map(|s| s.to_ascii_lowercase()).collect();
            let added: Vec<String> = new_folders
                .iter()
                .filter(|f| !old_lower.contains(&f.to_ascii_lowercase()))
                .cloned()
                .collect();

            let was_paused = self.worker.is_paused();
            self.worker.pause();
            self.watcher
                .set_folders(new_folders.into_iter().map(PathBuf::from).collect());
            if !was_paused {
                self.worker.resume();
            }

            if cfg.auto_clean_new_folders && !added.is_empty() {
                let cfg_clone = cfg.clone();
                let log_clone = Arc::clone(&self.move_log);
                thread::spawn(move || {
                    let plan = make_plan_for_folders(&cfg_clone, &added);
                    if !plan.items.is_empty() {
                        let _ = apply_plan(&plan, &log_clone);
                    }
                });
            }
        }

        self.emit_state_changed();
        Ok(cfg)
    }

    pub fn is_paused(&self) -> bool {
        self.worker.is_paused()
    }

    pub fn set_paused(&self, paused: bool) {
        if paused {
            self.worker.pause();
        } else {
            self.worker.resume();
        }
        self.emit_state_changed();
    }

    pub fn cleanup_plan(&self) -> Plan {
        let cfg = self.get_config();
        make_plan(&cfg)
    }

    pub fn cleanup_apply(&self, plan: &Plan) -> CleanupResult {
        apply_plan(plan, &self.move_log)
    }

    pub fn undo_entry(&self, entry_id: &str) -> UndoResult {
        let w = Arc::clone(&self.worker);
        self.move_log.undo_entry(entry_id, move |p| w.suppress(p))
    }

    pub fn undo_last(&self) -> UndoResult {
        let w = Arc::clone(&self.worker);
        self.move_log.undo_last(move |p| w.suppress(p))
    }

    pub fn start(self: &Arc<Self>) {
        self.worker.start();
        self.watcher.start();
        if self.get_config().sort_existing_on_startup {
            let app = Arc::clone(self);
            thread::spawn(move || {
                let plan = app.cleanup_plan();
                let _ = app.cleanup_apply(&plan);
            });
        }
    }

    pub fn stop(&self) {
        self.watcher.stop();
        self.worker.stop();
    }
}

#[cfg(test)]
mod integration_tests {
    use super::*;
    use std::fs;
    use std::time::{Duration, Instant};
    use tempfile::tempdir;

    fn wait_for(timeout: Duration, mut pred: impl FnMut() -> bool) -> bool {
        let start = Instant::now();
        while start.elapsed() < timeout {
            if pred() {
                return true;
            }
            thread::sleep(Duration::from_millis(25));
        }
        false
    }

    #[test]
    fn chrome_download_pattern_sorted_after_rename() {
        let dir = tempdir().unwrap();
        let dl = dir.path().join("dl");
        let data = dir.path().join("data");
        fs::create_dir_all(&dl).unwrap();

        let app = AppCore::new(Some(data), Some(dl.to_string_lossy().into_owned()));
        let mut cfg = app.get_config();
        cfg.toasts_enabled = false;
        cfg.debounce_ms = 120;
        app.update_config(cfg).unwrap();
        app.start();
        thread::sleep(Duration::from_millis(150));

        // Chrome writes .crdownload in chunks, then renames to .pdf
        let part = dl.join("invoice.pdf.crdownload");
        fs::write(&part, b"chunk1").unwrap();
        thread::sleep(Duration::from_millis(200));
        assert!(part.exists(), ".crdownload must not be touched");

        let final_src = dl.join("invoice.pdf");
        let rename_at = Instant::now();
        fs::rename(&part, &final_src).unwrap();

        let expected = dl.join("Documents").join("invoice.pdf");
        assert!(
            wait_for(Duration::from_secs(2), || expected.exists()),
            "file was not moved within 2s"
        );
        let elapsed = rename_at.elapsed();
        assert!(elapsed < Duration::from_secs(1), "latency {:?} >= 1s", elapsed);
        assert_eq!(fs::read(&expected).unwrap(), b"chunk1");

        app.stop();
    }

    #[test]
    fn firefox_zero_byte_placeholder_waits_for_part_completion() {
        let dir = tempdir().unwrap();
        let dl = dir.path().join("dl");
        let data = dir.path().join("data");
        fs::create_dir_all(&dl).unwrap();

        let app = AppCore::new(Some(data), Some(dl.to_string_lossy().into_owned()));
        let mut cfg = app.get_config();
        cfg.toasts_enabled = false;
        cfg.debounce_ms = 120;
        app.update_config(cfg).unwrap();
        app.start();
        thread::sleep(Duration::from_millis(150));

        // Firefox creates empty target + growing .part
        let target = dl.join("photo.png");
        let part = dl.join("photo.png.part");
        fs::write(&target, b"").unwrap();
        fs::write(&part, b"png-bytes-12345").unwrap();
        thread::sleep(Duration::from_millis(250));
        assert!(target.exists(), "0-byte placeholder must not be moved while .part exists");

        // Finish download by replacing target with .part
        fs::remove_file(&target).unwrap();
        fs::rename(&part, &target).unwrap();

        let expected = dl.join("Images").join("photo.png");
        assert!(wait_for(Duration::from_secs(2), || expected.exists()));
        assert_eq!(fs::read(&expected).unwrap(), b"png-bytes-12345");

        app.stop();
    }

    #[test]
    fn watches_multiple_folders_simultaneously() {
        let dir = tempdir().unwrap();
        let dl1 = dir.path().join("dl_work");
        let dl2 = dir.path().join("dl_personal");
        let data = dir.path().join("data");
        fs::create_dir_all(&dl1).unwrap();
        fs::create_dir_all(&dl2).unwrap();

        let app = AppCore::new(Some(data), None);
        let mut cfg = app.get_config();
        cfg.toasts_enabled = false;
        cfg.debounce_ms = 100;
        cfg.watched_folder = dl1.to_string_lossy().into_owned();
        cfg.watched_folders = vec![
            dl1.to_string_lossy().into_owned(),
            dl2.to_string_lossy().into_owned(),
        ];
        app.update_config(cfg).unwrap();
        app.start();
        thread::sleep(Duration::from_millis(150));

        fs::write(dl1.join("contract.pdf"), b"pdf-data").unwrap();
        fs::write(dl2.join("holiday.jpg"), b"jpg-data").unwrap();

        let exp1 = dl1.join("Documents").join("contract.pdf");
        let exp2 = dl2.join("Images").join("holiday.jpg");
        assert!(
            wait_for(Duration::from_secs(2), || exp1.exists() && exp2.exists()),
            "expected files in both watched folders to be sorted"
        );
        assert_eq!(fs::read(&exp1).unwrap(), b"pdf-data");
        assert_eq!(fs::read(&exp2).unwrap(), b"jpg-data");

        app.stop();
    }

    #[test]
    fn auto_cleans_newly_added_folder_when_enabled() {
        let dir = tempdir().unwrap();
        let dl1 = dir.path().join("dl1");
        let dl2 = dir.path().join("dl2");
        let data = dir.path().join("data");
        fs::create_dir_all(&dl1).unwrap();
        fs::create_dir_all(&dl2).unwrap();

        // Pre-existing file sitting in dl2 before dl2 is added
        fs::write(dl2.join("existing.pdf"), b"existing-data").unwrap();

        let app = AppCore::new(Some(data), None);
        let mut cfg = app.get_config();
        cfg.toasts_enabled = false;
        cfg.watched_folder = dl1.to_string_lossy().into_owned();
        cfg.watched_folders = vec![dl1.to_string_lossy().into_owned()];
        app.update_config(cfg).unwrap();

        // Now add dl2 with auto_clean_new_folders = true
        let mut cfg2 = app.get_config();
        cfg2.auto_clean_new_folders = true;
        cfg2.watched_folders.push(dl2.to_string_lossy().into_owned());
        app.update_config(cfg2).unwrap();

        let expected = dl2.join("Documents").join("existing.pdf");
        assert!(
            wait_for(Duration::from_secs(2), || expected.exists()),
            "newly added folder was not auto-cleaned"
        );
        assert_eq!(fs::read(&expected).unwrap(), b"existing-data");
    }
}

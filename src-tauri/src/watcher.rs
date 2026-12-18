//! Event-driven non-recursive filesystem watcher using ReadDirectoryChangesW (`notify` crate).
//! Supports watching multiple folders simultaneously and retries unavailable folders every 10 s.

use notify::{
    Config as NotifyConfig, Event, EventKind, RecommendedWatcher, RecursiveMode,
    Watcher as NotifyWatcher,
};
use parking_lot::Mutex;
use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub struct Watcher {
    folders: Arc<Mutex<Vec<PathBuf>>>,
    on_path: Arc<dyn Fn(PathBuf) + Send + Sync>,
    running: Arc<AtomicBool>,
    reload_flag: Arc<AtomicBool>,
    handle: Mutex<Option<JoinHandle<()>>>,
}

impl Watcher {
    pub fn new(folders: Vec<PathBuf>, on_path: Arc<dyn Fn(PathBuf) + Send + Sync>) -> Self {
        Self {
            folders: Arc::new(Mutex::new(folders)),
            on_path,
            running: Arc::new(AtomicBool::new(false)),
            reload_flag: Arc::new(AtomicBool::new(false)),
            handle: Mutex::new(None),
        }
    }

    pub fn set_folders(&self, new_folders: Vec<PathBuf>) {
        *self.folders.lock() = new_folders;
        self.reload_flag.store(true, Ordering::SeqCst);
    }

    pub fn start(&self) {
        if self.running.swap(true, Ordering::SeqCst) {
            return;
        }
        let folders = Arc::clone(&self.folders);
        let on_path = Arc::clone(&self.on_path);
        let running = Arc::clone(&self.running);
        let reload_flag = Arc::clone(&self.reload_flag);

        let handle = thread::Builder::new()
            .name("tidyload-watcher".into())
            .spawn(move || {
                Self::watch_loop(folders, on_path, running, reload_flag);
            })
            .expect("failed to spawn watcher thread");
        *self.handle.lock() = Some(handle);
    }

    pub fn stop(&self) {
        self.running.store(false, Ordering::SeqCst);
        if let Some(h) = self.handle.lock().take() {
            let _ = h.join();
        }
    }

    fn watch_loop(
        folders: Arc<Mutex<Vec<PathBuf>>>,
        on_path: Arc<dyn Fn(PathBuf) + Send + Sync>,
        running: Arc<AtomicBool>,
        reload_flag: Arc<AtomicBool>,
    ) {
        while running.load(Ordering::SeqCst) {
            reload_flag.store(false, Ordering::SeqCst);
            let targets = folders.lock().clone();

            let cb = Arc::clone(&on_path);
            let watcher_res = RecommendedWatcher::new(
                move |res: notify::Result<Event>| {
                    if let Ok(event) = res {
                        match event.kind {
                            EventKind::Create(_) | EventKind::Modify(_) => {
                                for p in event.paths {
                                    cb(p);
                                }
                            }
                            _ => {}
                        }
                    }
                },
                NotifyConfig::default(),
            );

            let mut watcher = match watcher_res {
                Ok(w) => w,
                Err(e) => {
                    log::error!("failed to initialize watcher: {e}");
                    thread::sleep(Duration::from_secs(10));
                    continue;
                }
            };

            let mut active = HashSet::<PathBuf>::new();
            for target in &targets {
                if target.is_dir() {
                    match watcher.watch(target, RecursiveMode::NonRecursive) {
                        Ok(()) => {
                            log::info!("watching {}", target.display());
                            active.insert(target.clone());
                        }
                        Err(e) => {
                            log::warn!("failed to watch {}: {e}", target.display());
                        }
                    }
                } else {
                    log::warn!("watched folder unavailable: {}; will retry", target.display());
                }
            }

            let mut last_retry = Instant::now();
            while running.load(Ordering::SeqCst) && !reload_flag.load(Ordering::SeqCst) {
                // Detect any active folder disappearing
                let mut lost = false;
                for dir in &active {
                    if !dir.is_dir() {
                        log::warn!("watched folder disappeared: {}", dir.display());
                        lost = true;
                        break;
                    }
                }
                if lost {
                    break;
                }

                // Every 10 s, try mounting any folders that weren't available initially
                if active.len() < targets.len() && last_retry.elapsed() >= Duration::from_secs(10) {
                    last_retry = Instant::now();
                    for target in &targets {
                        if !active.contains(target) && target.is_dir() {
                            if watcher.watch(target, RecursiveMode::NonRecursive).is_ok() {
                                log::info!("reconnected watcher for {}", target.display());
                                active.insert(target.clone());
                            }
                        }
                    }
                }

                thread::sleep(Duration::from_millis(250));
            }
        }
    }
}

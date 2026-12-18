//! Event-driven worker thread: pending set, debounce, zero-byte handling, backoff retries, undo suppression.
//! Sleeps on a Condvar when nothing is pending (~0% idle CPU).

use crate::config::Config;
use crate::mover::{safe_move, MoveEntry, MoveLog};
use crate::readiness::{
    has_part_sibling, is_exclusively_accessible, is_ignored_file, is_temp_extension, snapshot,
    FileSnapshot,
};
use crate::rules::match_group;
use parking_lot::{Condvar, Mutex};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

const ZERO_BYTE_GRACE: Duration = Duration::from_secs(10);
const MAX_RETRY_DURATION: Duration = Duration::from_secs(10 * 60);
const BACKOFF_MS: &[u64] = &[250, 500, 1_000, 2_000, 5_000];

struct PendingItem {
    first_seen: Instant,
    next_check: Instant,
    last_snap: Option<FileSnapshot>,
    lock_attempts: usize,
    zero_since: Option<Instant>,
}

struct WorkerState {
    pending: HashMap<PathBuf, PendingItem>,
    suppressed: HashMap<PathBuf, FileSnapshot>,
    paused: bool,
    stopped: bool,
}

pub struct Worker {
    state: Arc<(Mutex<WorkerState>, Condvar)>,
    config_fn: Arc<dyn Fn() -> Config + Send + Sync>,
    move_log: Arc<MoveLog>,
    on_moved: Arc<dyn Fn(&MoveEntry, &str) + Send + Sync>,
    handle: Mutex<Option<JoinHandle<()>>>,
}

impl Worker {
    pub fn new(
        config_fn: Arc<dyn Fn() -> Config + Send + Sync>,
        move_log: Arc<MoveLog>,
        on_moved: Arc<dyn Fn(&MoveEntry, &str) + Send + Sync>,
    ) -> Self {
        Self {
            state: Arc::new((
                Mutex::new(WorkerState {
                    pending: HashMap::new(),
                    suppressed: HashMap::new(),
                    paused: false,
                    stopped: false,
                }),
                Condvar::new(),
            )),
            config_fn,
            move_log,
            on_moved,
            handle: Mutex::new(None),
        }
    }

    pub fn start(&self) {
        let mut h = self.handle.lock();
        if h.is_some() {
            return;
        }
        let state = Arc::clone(&self.state);
        let config_fn = Arc::clone(&self.config_fn);
        let move_log = Arc::clone(&self.move_log);
        let on_moved = Arc::clone(&self.on_moved);

        *h = Some(
            thread::Builder::new()
                .name("tidyload-worker".into())
                .spawn(move || Self::run_loop(state, config_fn, move_log, on_moved))
                .expect("failed to spawn worker thread"),
        );
    }

    pub fn stop(&self) {
        {
            let (lock, cvar) = &*self.state;
            let mut st = lock.lock();
            st.stopped = true;
            cvar.notify_all();
        }
        if let Some(handle) = self.handle.lock().take() {
            let _ = handle.join();
        }
    }

    pub fn is_paused(&self) -> bool {
        self.state.0.lock().paused
    }

    pub fn pause(&self) {
        let (lock, cvar) = &*self.state;
        let mut st = lock.lock();
        st.paused = true;
        st.pending.clear();
        cvar.notify_all();
    }

    pub fn resume(&self) {
        let (lock, cvar) = &*self.state;
        let mut st = lock.lock();
        st.paused = false;
        cvar.notify_all();
    }

    /// Record a restored file so the watcher doesn't immediately re-sort it.
    pub fn suppress(&self, path: &Path) {
        if let Some(snap) = snapshot(path) {
            let mut st = self.state.0.lock();
            st.suppressed.insert(path.to_path_buf(), snap);
            st.pending.remove(path);
        }
    }

    /// Enqueue a path from the filesystem watcher (non-blocking, deduplicated).
    pub fn add(&self, path: PathBuf) {
        let (lock, cvar) = &*self.state;
        let mut st = lock.lock();
        if st.paused || st.stopped {
            return;
        }
        let now = Instant::now();
        let entry = st.pending.entry(path).or_insert_with(|| PendingItem {
            first_seen: now,
            next_check: now,
            last_snap: None,
            lock_attempts: 0,
            zero_since: None,
        });
        // Re-check soon if a new FS event arrived (e.g. Firefox finished writing).
        if entry.next_check > now + Duration::from_millis(50) {
            entry.next_check = now;
        }
        cvar.notify_one();
    }

    fn run_loop(
        state: Arc<(Mutex<WorkerState>, Condvar)>,
        config_fn: Arc<dyn Fn() -> Config + Send + Sync>,
        move_log: Arc<MoveLog>,
        on_moved: Arc<dyn Fn(&MoveEntry, &str) + Send + Sync>,
    ) {
        let (lock, cvar) = &*state;
        loop {
            let due_paths: Vec<PathBuf> = {
                let mut st = lock.lock();
                loop {
                    if st.stopped {
                        return;
                    }
                    if st.paused || st.pending.is_empty() {
                        cvar.wait(&mut st);
                        continue;
                    }
                    let now = Instant::now();
                    let next_time = st.pending.values().map(|p| p.next_check).min().unwrap();
                    if next_time > now {
                        cvar.wait_for(&mut st, next_time - now);
                        continue;
                    }
                    break st
                        .pending
                        .iter()
                        .filter(|(_, item)| item.next_check <= now)
                        .map(|(p, _)| p.clone())
                        .collect();
                }
            };

            let cfg = config_fn();
            let debounce = Duration::from_millis(cfg.debounce_ms);
            let watched_dirs: Vec<PathBuf> = cfg
                .all_watched_folders()
                .into_iter()
                .map(PathBuf::from)
                .collect();

            for path in due_paths {
                Self::process_one(&state, &cfg, &watched_dirs, debounce, &move_log, &on_moved, path);
            }
        }
    }

    fn process_one(
        state: &Arc<(Mutex<WorkerState>, Condvar)>,
        cfg: &Config,
        watched_dirs: &[PathBuf],
        debounce: Duration,
        move_log: &Arc<MoveLog>,
        on_moved: &Arc<dyn Fn(&MoveEntry, &str) + Send + Sync>,
        path: PathBuf,
    ) {
        // Non-recursive hard rule: file must sit directly inside one of the watched folders.
        let Some(watched_dir) = path.parent().and_then(|parent| {
            let p_lower = parent.to_string_lossy().to_ascii_lowercase();
            watched_dirs
                .iter()
                .find(|w| w.to_string_lossy().to_ascii_lowercase() == p_lower)
        }) else {
            state.0.lock().pending.remove(&path);
            return;
        };
        if is_temp_extension(&path, &cfg.temp_extensions) || is_ignored_file(&path) {
            state.0.lock().pending.remove(&path);
            return;
        }

        let Some(curr_snap) = snapshot(&path) else {
            state.0.lock().pending.remove(&path);
            return;
        };

        // Check undo suppression
        {
            let mut st = state.0.lock();
            if let Some(sup) = st.suppressed.get(&path) {
                if *sup == curr_snap {
                    st.pending.remove(&path);
                    return;
                }
                st.suppressed.remove(&path);
            }
        }

        let now = Instant::now();

        // Zero-byte handling (Firefox creates empty placeholder alongside .part)
        if curr_snap.size == 0 {
            let mut st = state.0.lock();
            if let Some(item) = st.pending.get_mut(&path) {
                if has_part_sibling(&path) {
                    item.zero_since = None;
                    item.next_check = now + Duration::from_millis(500);
                    return;
                }
                let zero_since = *item.zero_since.get_or_insert(now);
                if now.duration_since(zero_since) < ZERO_BYTE_GRACE {
                    let remaining = ZERO_BYTE_GRACE - now.duration_since(zero_since);
                    item.next_check = now + remaining.min(Duration::from_secs(1));
                    return;
                }
            } else {
                return;
            }
        }

        // Stability check across debounce_ms
        {
            let mut st = state.0.lock();
            let Some(item) = st.pending.get_mut(&path) else {
                return;
            };
            if item.last_snap != Some(curr_snap) {
                item.last_snap = Some(curr_snap);
                item.next_check = now + debounce;
                return;
            }
        }

        // Exclusive lock check
        if !is_exclusively_accessible(&path) {
            let mut st = state.0.lock();
            if let Some(item) = st.pending.get_mut(&path) {
                if now.duration_since(item.first_seen) >= MAX_RETRY_DURATION {
                    log::warn!("giving up on locked file after 10 min: {}", path.display());
                    st.pending.remove(&path);
                    return;
                }
                let backoff = BACKOFF_MS[item.lock_attempts.min(BACKOFF_MS.len() - 1)];
                item.lock_attempts += 1;
                item.next_check = now + Duration::from_millis(backoff);
            }
            return;
        }

        // Match sorting rule
        let Some((group, folder)) =
            match_group(&path, &cfg.groups, cfg.other_enabled, &cfg.other_folder)
        else {
            state.0.lock().pending.remove(&path);
            return;
        };

        // Remove from pending before moving
        state.0.lock().pending.remove(&path);

        let dest_dir = watched_dir.join(&folder);
        match safe_move(&path, &dest_dir) {
            Ok(dst) => {
                let entry = move_log.record_move(&path, &dst, &group, None);
                on_moved(&entry, &group);
            }
            Err(e) => {
                log::warn!("move failed for {}: {e}", path.display());
            }
        }
    }
}

//! Collision-safe file mover, JSONL move log, batching, and Undo (PRD §7.4 & §7.6).

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

const MAX_LOG_LINES: usize = 5_000;
const MAX_UNDO_BATCHES: usize = 20;
const AUTO_BATCH_WINDOW_SECS: f64 = 2.0;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoveEntry {
    pub id: String,
    pub batch_id: String,
    pub src: String,
    pub dst: String,
    pub group: String,
    pub time: f64,
    #[serde(default)]
    pub undone: bool,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UndoResult {
    pub restored: usize,
    pub skipped: usize,
    pub failed: usize,
}

pub fn now_unix_secs() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs_f64())
        .unwrap_or(0.0)
}

/// Compute `name (1).ext`, `name (2).ext`, ... without ever overwriting an existing file.
pub fn unique_dest(dest_dir: &Path, file_name: &str, start_index: u32) -> PathBuf {
    let candidate = dest_dir.join(file_name);
    if start_index == 0 && !candidate.exists() {
        return candidate;
    }

    let path = Path::new(file_name);
    let stem = path
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(file_name);
    let ext = path.extension().and_then(|e| e.to_str());

    let mut i = start_index.max(1);
    loop {
        let numbered = match ext {
            Some(e) if !e.is_empty() => format!("{stem} ({i}).{e}"),
            _ => format!("{stem} ({i})"),
        };
        let p = dest_dir.join(numbered);
        if !p.exists() {
            return p;
        }
        i += 1;
    }
}

/// Move `src` into `dest_dir` safely without overwriting any existing file.
pub fn safe_move(src: &Path, dest_dir: &Path) -> Result<PathBuf, std::io::Error> {
    fs::create_dir_all(dest_dir)?;
    let file_name = src
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::InvalidInput, "invalid file name"))?;

    for attempt in 0..200u32 {
        let dst = unique_dest(dest_dir, file_name, attempt);
        if dst.exists() {
            continue;
        }
        match fs::rename(src, &dst) {
            Ok(()) => return Ok(dst),
            Err(e) if dst.exists() => {
                // Lost a race with another file claiming the name; retry next number.
                let _ = e;
                continue;
            }
            Err(e) => {
                // Cross-volume fallback: copy to unique dst then remove src.
                if e.kind() == std::io::ErrorKind::CrossesDevices {
                    fs::copy(src, &dst)?;
                    fs::remove_file(src)?;
                    return Ok(dst);
                }
                return Err(e);
            }
        }
    }
    Err(std::io::Error::new(
        std::io::ErrorKind::AlreadyExists,
        "could not find a free destination filename",
    ))
}

struct LogInner {
    path: PathBuf,
    entries: Vec<MoveEntry>,
    last_auto_batch: Option<(String, f64)>,
    listeners: Vec<Arc<dyn Fn() + Send + Sync>>,
}

pub struct MoveLog {
    inner: Mutex<LogInner>,
}

impl MoveLog {
    pub fn open(path: PathBuf) -> Self {
        let mut entries = Vec::new();
        if let Ok(file) = fs::File::open(&path) {
            for line in BufReader::new(file).lines().map_while(Result::ok) {
                if let Ok(entry) = serde_json::from_str::<MoveEntry>(&line) {
                    entries.push(entry);
                }
            }
        }
        Self {
            inner: Mutex::new(LogInner {
                path,
                entries,
                last_auto_batch: None,
                listeners: Vec::new(),
            }),
        }
    }

    pub fn subscribe(&self, cb: Arc<dyn Fn() + Send + Sync>) {
        self.inner.lock().listeners.push(cb);
    }

    fn notify(&self) {
        let listeners = self.inner.lock().listeners.clone();
        for cb in listeners {
            cb();
        }
    }

    pub fn entries(&self) -> Vec<MoveEntry> {
        self.inner.lock().entries.clone()
    }

    pub fn record_move(
        &self,
        src: &Path,
        dst: &Path,
        group: &str,
        explicit_batch_id: Option<&str>,
    ) -> MoveEntry {
        let now = now_unix_secs();
        let entry = {
            let mut guard = self.inner.lock();
            let batch_id = if let Some(b) = explicit_batch_id {
                b.to_string()
            } else {
                match &guard.last_auto_batch {
                    Some((bid, ts)) if (now - *ts) <= AUTO_BATCH_WINDOW_SECS => {
                        let bid = bid.clone();
                        guard.last_auto_batch = Some((bid.clone(), now));
                        bid
                    }
                    _ => {
                        let bid = Uuid::new_v4().to_string();
                        guard.last_auto_batch = Some((bid.clone(), now));
                        bid
                    }
                }
            };

            let entry = MoveEntry {
                id: Uuid::new_v4().to_string(),
                batch_id,
                src: src.to_string_lossy().into_owned(),
                dst: dst.to_string_lossy().into_owned(),
                group: group.to_string(),
                time: now,
                undone: false,
            };

            guard.entries.push(entry.clone());
            if guard.entries.len() > MAX_LOG_LINES {
                let excess = guard.entries.len() - MAX_LOG_LINES;
                guard.entries.drain(0..excess);
                Self::rewrite_locked(&guard);
            } else {
                Self::append_locked(&guard, &entry);
            }
            entry
        };
        self.notify();
        entry
    }

    pub fn undoable_batches(&self) -> Vec<String> {
        let guard = self.inner.lock();
        let mut seen = HashSet::new();
        let mut batches = Vec::new();
        for e in guard.entries.iter().rev() {
            if !e.undone && seen.insert(e.batch_id.clone()) {
                batches.push(e.batch_id.clone());
                if batches.len() >= MAX_UNDO_BATCHES {
                    break;
                }
            }
        }
        batches
    }

    pub fn undo_entry<F>(&self, entry_id: &str, on_restored: F) -> UndoResult
    where
        F: Fn(&Path),
    {
        let targets: Vec<(usize, MoveEntry)> = {
            let guard = self.inner.lock();
            guard
                .entries
                .iter()
                .enumerate()
                .filter(|(_, e)| e.id == entry_id && !e.undone)
                .map(|(i, e)| (i, e.clone()))
                .collect()
        };
        self.execute_undo(targets, on_restored)
    }

    pub fn undo_last<F>(&self, on_restored: F) -> UndoResult
    where
        F: Fn(&Path),
    {
        let Some(last_batch) = self.undoable_batches().into_iter().next() else {
            return UndoResult::default();
        };
        let targets: Vec<(usize, MoveEntry)> = {
            let guard = self.inner.lock();
            guard
                .entries
                .iter()
                .enumerate()
                .filter(|(_, e)| e.batch_id == last_batch && !e.undone)
                .map(|(i, e)| (i, e.clone()))
                .collect()
        };
        self.execute_undo(targets, on_restored)
    }

    fn execute_undo<F>(&self, targets: Vec<(usize, MoveEntry)>, on_restored: F) -> UndoResult
    where
        F: Fn(&Path),
    {
        if targets.is_empty() {
            return UndoResult::default();
        }
        let mut result = UndoResult::default();
        let mut undone_ids = HashMap::<String, bool>::new();

        for (_, entry) in targets.into_iter().rev() {
            let dst_path = PathBuf::from(&entry.dst);
            let orig_src = PathBuf::from(&entry.src);
            if !dst_path.exists() {
                result.skipped += 1;
                undone_ids.insert(entry.id, true);
                continue;
            }
            let Some(orig_dir) = orig_src.parent() else {
                result.failed += 1;
                continue;
            };
            match safe_move(&dst_path, orig_dir) {
                Ok(restored_path) => {
                    on_restored(&restored_path);
                    result.restored += 1;
                    undone_ids.insert(entry.id, true);
                }
                Err(e) => {
                    log::warn!("undo failed for {}: {e}", dst_path.display());
                    result.failed += 1;
                }
            }
        }

        if !undone_ids.is_empty() {
            let mut guard = self.inner.lock();
            for e in &mut guard.entries {
                if undone_ids.contains_key(&e.id) {
                    e.undone = true;
                }
            }
            Self::rewrite_locked(&guard);
        }
        self.notify();
        result
    }

    fn append_locked(guard: &LogInner, entry: &MoveEntry) {
        if let Some(parent) = guard.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        if let Ok(mut file) = OpenOptions::new().create(true).append(true).open(&guard.path) {
            if let Ok(line) = serde_json::to_string(entry) {
                let _ = writeln!(file, "{line}");
            }
        }
    }

    fn rewrite_locked(guard: &LogInner) {
        if let Some(parent) = guard.path.parent() {
            let _ = fs::create_dir_all(parent);
        }
        let tmp = guard.path.with_extension("jsonl.tmp");
        if let Ok(mut file) = fs::File::create(&tmp) {
            for e in &guard.entries {
                if let Ok(line) = serde_json::to_string(e) {
                    let _ = writeln!(file, "{line}");
                }
            }
            let _ = file.flush();
            let _ = fs::rename(&tmp, &guard.path).or_else(|_| {
                let _ = fs::remove_file(&guard.path);
                fs::rename(&tmp, &guard.path)
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn collision_naming_never_overwrites() {
        let dir = tempdir().unwrap();
        let src_dir = dir.path().join("dl");
        let dst_dir = src_dir.join("Documents");
        fs::create_dir_all(&src_dir).unwrap();

        let f1 = src_dir.join("report.pdf");
        fs::write(&f1, b"first").unwrap();
        let d1 = safe_move(&f1, &dst_dir).unwrap();
        assert_eq!(d1.file_name().unwrap(), "report.pdf");

        let f2 = src_dir.join("report.pdf");
        fs::write(&f2, b"second").unwrap();
        let d2 = safe_move(&f2, &dst_dir).unwrap();
        assert_eq!(d2.file_name().unwrap(), "report (1).pdf");
        assert_eq!(fs::read(&d1).unwrap(), b"first");
        assert_eq!(fs::read(&d2).unwrap(), b"second");
    }

    #[test]
    fn undo_restores_and_reports_skipped() {
        let dir = tempdir().unwrap();
        let dl = dir.path().join("dl");
        fs::create_dir_all(&dl).unwrap();
        let log = MoveLog::open(dir.path().join("moves.jsonl"));

        let f1 = dl.join("a.pdf");
        let f2 = dl.join("b.pdf");
        fs::write(&f1, b"aaa").unwrap();
        fs::write(&f2, b"bbb").unwrap();

        let d1 = safe_move(&f1, &dl.join("Documents")).unwrap();
        let d2 = safe_move(&f2, &dl.join("Documents")).unwrap();
        log.record_move(&f1, &d1, "Documents", Some("batch1"));
        log.record_move(&f2, &d2, "Documents", Some("batch1"));

        // Delete d2 externally so undo must skip it cleanly
        fs::remove_file(&d2).unwrap();

        let res = log.undo_last(|_| {});
        assert_eq!(res.restored, 1);
        assert_eq!(res.skipped, 1);
        assert_eq!(res.failed, 0);
        assert!(f1.exists());
    }
}

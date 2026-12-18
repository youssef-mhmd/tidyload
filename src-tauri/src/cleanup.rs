//! One-off Cleanup: preview existing files across all watched folders and organize them in one batch.

use crate::config::Config;
use crate::mover::{safe_move, MoveLog};
use crate::readiness::{is_exclusively_accessible, is_ignored_file, is_temp_extension};
use crate::rules::match_group;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanItem {
    pub path: String,
    pub file_name: String,
    pub group: String,
    pub folder: String,
    pub source_folder: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct Plan {
    pub items: Vec<PlanItem>,
    pub counts: BTreeMap<String, usize>,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct CleanupResult {
    pub moved: usize,
    pub skipped: usize,
    pub failed: usize,
}

pub fn make_plan(cfg: &Config) -> Plan {
    let folders = cfg.all_watched_folders();
    make_plan_for_folders(cfg, &folders)
}

pub fn make_plan_for_folders(cfg: &Config, folders: &[String]) -> Plan {
    let mut items = Vec::new();
    let mut counts = BTreeMap::new();

    for watched in folders {
        let dir = Path::new(&watched);
        let Ok(read_dir) = fs::read_dir(dir) else {
            continue;
        };

        for entry in read_dir.flatten() {
            let path = entry.path();
            let Ok(meta) = entry.metadata() else { continue };
            if !meta.is_file() || meta.len() == 0 {
                continue;
            }
            if is_temp_extension(&path, &cfg.temp_extensions) || is_ignored_file(&path) {
                continue;
            }
            if !is_exclusively_accessible(&path) {
                continue;
            }
            let Some((group, folder)) =
                match_group(&path, &cfg.groups, cfg.other_enabled, &cfg.other_folder)
            else {
                continue;
            };
            let file_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or_default()
                .to_string();
            *counts.entry(group.clone()).or_insert(0) += 1;
            items.push(PlanItem {
                path: path.to_string_lossy().into_owned(),
                file_name,
                group,
                folder,
                source_folder: watched.clone(),
            });
        }
    }

    items.sort_by(|a, b| a.file_name.to_lowercase().cmp(&b.file_name.to_lowercase()));
    Plan { items, counts }
}

pub fn apply_plan(plan: &Plan, move_log: &MoveLog) -> CleanupResult {
    let batch_id = Uuid::new_v4().to_string();
    let mut result = CleanupResult::default();

    for item in &plan.items {
        let src = PathBuf::from(&item.path);
        if !src.exists() {
            result.skipped += 1;
            continue;
        }
        if !is_exclusively_accessible(&src) {
            result.failed += 1;
            continue;
        }
        let dest_dir = Path::new(&item.source_folder).join(&item.folder);
        match safe_move(&src, &dest_dir) {
            Ok(dst) => {
                move_log.record_move(&src, &dst, &item.group, Some(&batch_id));
                result.moved += 1;
            }
            Err(e) => {
                log::warn!("cleanup move failed for {}: {e}", src.display());
                result.failed += 1;
            }
        }
    }

    result
}

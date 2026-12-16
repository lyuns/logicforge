use std::collections::HashMap;
use std::path::Path;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use chrono::Utc;
use logicforge_core::{validate_idea_id, IdeaStore, LastModifiedBy};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const IDEA_FILE_CHANGED_EVENT: &str = "idea-file-changed";

#[derive(Debug, Clone, Serialize)]
pub struct IdeaFileEventPayload {
    #[serde(rename = "eventType")]
    pub event_type: String, // "changed" | "deleted"
    #[serde(rename = "ideaId")]
    pub idea_id: String,
    #[serde(rename = "lastModifiedBy", skip_serializing_if = "Option::is_none")]
    pub last_modified_by: Option<LastModifiedBy>,
    #[serde(rename = "updatedAt", skip_serializing_if = "Option::is_none")]
    pub updated_at: Option<String>,
    pub timestamp: String,
}

/// Spawns a background `notify` watcher on `./ideas/` that coalesces burst OS writes
/// and pushes millisecond-latency Tauri events to the React canvas whenever Claude MCP
/// or any external tool edits a state-machine file.
pub fn start_ideas_watcher(app: AppHandle, store: IdeaStore) {
    let ideas_dir = store.ideas_dir().to_path_buf();

    thread::spawn(move || {
        let (tx, rx) = mpsc::channel::<notify::Result<Event>>();
        let mut watcher: RecommendedWatcher = match notify::recommended_watcher(move |res| {
            let _ = tx.send(res);
        }) {
            Ok(w) => w,
            Err(err) => {
                eprintln!("[watcher] failed to create notify watcher: {err}");
                return;
            }
        };

        if let Err(err) = watcher.watch(&ideas_dir, RecursiveMode::NonRecursive) {
            eprintln!(
                "[watcher] failed to watch {}: {err}",
                ideas_dir.display()
            );
            return;
        }

        eprintln!("[watcher] listening for local changes in {}", ideas_dir.display());

        let debounce = Duration::from_millis(80);
        let mut pending: HashMap<String, Instant> = HashMap::new();

        loop {
            match rx.recv_timeout(Duration::from_millis(40)) {
                Ok(Ok(event)) => {
                    for path in event.paths {
                        if let Some(idea_id) = extract_valid_idea_id(&path) {
                            pending.insert(idea_id, Instant::now());
                        }
                    }
                }
                Ok(Err(err)) => {
                    eprintln!("[watcher] notify error: {err}");
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }

            if pending.is_empty() {
                continue;
            }

            let now = Instant::now();
            let ready_ids: Vec<String> = pending
                .iter()
                .filter(|(_, ts)| now.duration_since(**ts) >= debounce)
                .map(|(id, _)| id.clone())
                .collect();

            for idea_id in ready_ids {
                pending.remove(&idea_id);
                emit_idea_event(&app, &store, &idea_id);
            }
        }
    });
}

fn extract_valid_idea_id(path: &Path) -> Option<String> {
    let name = path.file_name()?.to_str()?;
    // Ignore hidden atomic temp files (.atomic-*.tmp) and .snapshots directory
    if name.starts_with('.') || !name.ends_with(".json") {
        return None;
    }
    let stem = &name[..name.len() - 5];
    if validate_idea_id(stem).is_ok() {
        Some(stem.to_string())
    } else {
        None
    }
}

fn emit_idea_event(app: &AppHandle, store: &IdeaStore, idea_id: &str) {
    let file_path = store.ideas_dir().join(format!("{idea_id}.json"));
    let timestamp = Utc::now().to_rfc3339();

    let payload = if !file_path.exists() {
        IdeaFileEventPayload {
            event_type: "deleted".to_string(),
            idea_id: idea_id.to_string(),
            last_modified_by: None,
            updated_at: None,
            timestamp,
        }
    } else {
        match store.get_idea(idea_id) {
            Ok(doc) => IdeaFileEventPayload {
                event_type: "changed".to_string(),
                idea_id: doc.id,
                last_modified_by: Some(doc.last_modified_by),
                updated_at: Some(doc.updated_at),
                timestamp,
            },
            Err(_) => {
                // Skip transient malformed edits from external editors until JSON is valid
                return;
            }
        }
    };

    if let Err(err) = app.emit(IDEA_FILE_CHANGED_EVENT, payload) {
        eprintln!("[watcher] failed to emit Tauri event: {err}");
    }
}

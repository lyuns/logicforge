use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

use chrono::Utc;
use fs2::FileExt;

use crate::analyzer::{analyze_machine_health, summarize_health};
use crate::error::{CoreError, CoreResult};
use crate::model::{
    validate_idea_id, CreateIdeaInput, IdeaDocument, IdeaSnapshot, IdeaSnapshotMeta, IdeaSummary,
    IdeaWithHealth, LastModifiedBy, NodeAiQuestion, NodeQuestionStatus, PendingQuestionEntry,
    StateMachineConfig, StateMeta, UpdateIdeaInput,
};

static ATOMIC_SEQ: AtomicU64 = AtomicU64::new(0);

/// Resolves the default LogicForge local data directory:
/// 1. `LOGICFORGE_DATA_DIR` environment variable (if non-empty)
/// 2. `~/.logicforge/ideas` (or `%USERPROFILE%\.logicforge\ideas` on Windows)
/// 3. Fallback `./.logicforge/ideas` when no home directory env var is present
pub fn resolve_default_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("LOGICFORGE_DATA_DIR") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join(".logicforge").join("ideas");
        }
    }
    PathBuf::from(".logicforge").join("ideas")
}

/// RAII guard holding an OS-level `fs2` advisory file lock on `./ideas/.ideas.lock`
/// so concurrent access between the Tauri desktop app and standalone `idea-studio-mcp`
/// processes is strictly serialized without data races or lost updates.
struct FileLockGuard {
    file: File,
}

impl FileLockGuard {
    fn acquire_shared(lock_path: &Path) -> CoreResult<Self> {
        if let Some(parent) = lock_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let file = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .open(lock_path)?;
        file.lock_shared()?;
        Ok(Self { file })
    }

    fn acquire_exclusive(lock_path: &Path) -> CoreResult<Self> {
        if let Some(parent) = lock_path.parent() {
            fs::create_dir_all(parent)?;
        }
        let file = OpenOptions::new()
            .create(true)
            .read(true)
            .write(true)
            .open(lock_path)?;
        file.lock_exclusive()?;
        Ok(Self { file })
    }
}

impl Drop for FileLockGuard {
    fn drop(&mut self) {
        let _ = self.file.unlock();
    }
}

/// Thread-safe & cross-process-safe Local-First JSON file store for `./ideas/*.json`
/// and unlimited local version snapshots (`./ideas/.snapshots/<id>/<snapshotId>.json`).
#[derive(Debug, Clone)]
pub struct IdeaStore {
    ideas_dir: PathBuf,
    snapshots_dir: PathBuf,
    lock_file_path: PathBuf,
    lock: Arc<RwLock<()>>,
}

impl IdeaStore {
    /// Creates a store rooted at `ideas_dir` and ensures the directory exists.
    pub fn new(ideas_dir: impl AsRef<Path>) -> CoreResult<Self> {
        let raw = ideas_dir.as_ref();
        fs::create_dir_all(raw)?;
        let abs = fs::canonicalize(raw).unwrap_or_else(|_| raw.to_path_buf());
        let snapshots_dir = abs.join(".snapshots");
        let lock_file_path = abs.join(".ideas.lock");
        Ok(Self {
            ideas_dir: abs,
            snapshots_dir,
            lock_file_path,
            lock: Arc::new(RwLock::new(())),
        })
    }

    pub fn ideas_dir(&self) -> &Path {
        &self.ideas_dir
    }

    pub fn snapshots_dir(&self) -> &Path {
        &self.snapshots_dir
    }

    fn resolve_idea_path(&self, id: &str) -> CoreResult<PathBuf> {
        validate_idea_id(id)?;
        let path = self.ideas_dir.join(format!("{id}.json"));
        if path.parent() != Some(self.ideas_dir.as_path()) {
            return Err(CoreError::InvalidId {
                id: id.to_string(),
                reason: "resolved path escapes ideas directory".to_string(),
            });
        }
        Ok(path)
    }

    fn resolve_snapshot_dir(&self, idea_id: &str) -> CoreResult<PathBuf> {
        validate_idea_id(idea_id)?;
        Ok(self.snapshots_dir.join(idea_id))
    }

    fn resolve_snapshot_path(&self, idea_id: &str, snapshot_id: &str) -> CoreResult<PathBuf> {
        validate_idea_id(idea_id)?;
        validate_idea_id(snapshot_id)?;
        Ok(self
            .snapshots_dir
            .join(idea_id)
            .join(format!("{snapshot_id}.json")))
    }

    /// Writes serialized JSON to a hidden temp file in the target directory, fsyncs, and renames.
    /// Guarantees `notify` watchers and concurrent readers never observe partial JSON writes.
    fn write_json_atomic<T: serde::Serialize>(
        dir: &Path,
        target: &Path,
        value: &T,
    ) -> CoreResult<()> {
        fs::create_dir_all(dir)?;
        let mut payload = serde_json::to_vec_pretty(value)?;
        payload.push(b'\n');

        let seq = ATOMIC_SEQ.fetch_add(1, Ordering::Relaxed);
        let pid = std::process::id();
        let tmp_name = format!(".atomic-{pid}-{seq}.tmp");
        let tmp_path = dir.join(tmp_name);

        let write_result = (|| -> CoreResult<()> {
            let mut file = File::create(&tmp_path)?;
            file.write_all(&payload)?;
            file.sync_all()?;
            Ok(())
        })();

        if let Err(err) = write_result {
            let _ = fs::remove_file(&tmp_path);
            return Err(err);
        }

        if let Err(err) = fs::rename(&tmp_path, target) {
            let _ = fs::remove_file(&tmp_path);
            return Err(CoreError::Io(err));
        }

        Ok(())
    }

    fn read_doc_unlocked(&self, id: &str) -> CoreResult<IdeaDocument> {
        let path = self.resolve_idea_path(id)?;
        let raw = match fs::read_to_string(&path) {
            Ok(s) => s,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Err(CoreError::NotFound(id.to_string()));
            }
            Err(err) => return Err(CoreError::Io(err)),
        };
        let doc: IdeaDocument = serde_json::from_str(&raw)?;
        doc.validate()?;
        Ok(doc)
    }

    fn generate_next_id_unlocked(&self) -> CoreResult<String> {
        let mut max_num = 0u64;
        if let Ok(entries) = fs::read_dir(&self.ideas_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let Some(name_str) = name.to_str() else {
                    continue;
                };
                if let Some(stem) = name_str
                    .strip_prefix("idea-")
                    .and_then(|s| s.strip_suffix(".json"))
                {
                    if let Ok(num) = stem.parse::<u64>() {
                        if num > max_num {
                            max_num = num;
                        }
                    }
                }
            }
        }
        Ok(format!("idea-{:03}", max_num + 1))
    }

    fn capture_snapshot_unlocked(
        &self,
        doc: &IdeaDocument,
        reason: &str,
    ) -> CoreResult<IdeaSnapshotMeta> {
        let snap_dir = self.resolve_snapshot_dir(&doc.id)?;
        let seq = ATOMIC_SEQ.fetch_add(1, Ordering::Relaxed);
        let now = Utc::now();
        let snapshot_id = format!("snap-{}-{seq:04}", now.format("%Y%m%dT%H%M%S%3fZ"));
        let report = analyze_machine_health(&doc.machine);

        let meta = IdeaSnapshotMeta {
            snapshot_id: snapshot_id.clone(),
            idea_id: doc.id.clone(),
            captured_at: now.to_rfc3339(),
            last_modified_by: doc.last_modified_by,
            reason: reason.to_string(),
            state_count: doc.machine.states.len(),
            health_score: report.score,
        };

        let snapshot = IdeaSnapshot {
            meta: meta.clone(),
            document: doc.clone(),
        };
        let target = self.resolve_snapshot_path(&doc.id, &snapshot_id)?;
        Self::write_json_atomic(&snap_dir, &target, &snapshot)?;
        Ok(meta)
    }

    /// Lists all valid local ideas sorted by `updatedAt` descending.
    pub fn list_ideas(&self) -> CoreResult<Vec<IdeaSummary>> {
        let _mem_guard = self.lock.read().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_shared(&self.lock_file_path)?;
        fs::create_dir_all(&self.ideas_dir)?;

        let mut summaries = Vec::new();
        for entry in fs::read_dir(&self.ideas_dir)? {
            let entry = entry?;
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(file_name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if file_name.starts_with('.') || !file_name.ends_with(".json") {
                continue;
            }
            let id = &file_name[..file_name.len() - 5];
            let Ok(doc) = self.read_doc_unlocked(id) else {
                continue;
            };

            let report = analyze_machine_health(&doc.machine);
            summaries.push(IdeaSummary {
                id: doc.id,
                title: doc.title,
                updated_at: doc.updated_at,
                last_modified_by: doc.last_modified_by,
                excerpt: make_excerpt(&doc.raw_idea, 120),
                state_count: doc.machine.total_state_count(),
                health_summary: summarize_health(&report),
            });
        }

        summaries.sort_by(|a, b| {
            b.updated_at
                .cmp(&a.updated_at)
                .then_with(|| a.id.cmp(&b.id))
        });

        Ok(summaries)
    }

    /// Loads a single idea document by ID.
    pub fn get_idea(&self, id: &str) -> CoreResult<IdeaDocument> {
        let _mem_guard = self.lock.read().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_shared(&self.lock_file_path)?;
        self.read_doc_unlocked(id)
    }

    /// Loads an idea document together with its freshly computed static health report.
    pub fn get_idea_with_health(&self, id: &str) -> CoreResult<IdeaWithHealth> {
        let idea = self.get_idea(id)?;
        let health = analyze_machine_health(&idea.machine);
        Ok(IdeaWithHealth { idea, health })
    }

    /// Creates a new `./ideas/<id>.json` file atomically under an exclusive cross-process lock.
    pub fn create_idea(&self, input: CreateIdeaInput) -> CoreResult<IdeaDocument> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;
        fs::create_dir_all(&self.ideas_dir)?;

        let id = match input.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            Some(custom) => custom.to_string(),
            None => self.generate_next_id_unlocked()?,
        };
        let path = self.resolve_idea_path(&id)?;
        if path.exists() {
            return Err(CoreError::AlreadyExists(id));
        }

        let doc = IdeaDocument {
            id,
            title: input.title.trim().to_string(),
            raw_idea: input.raw_idea,
            updated_at: Utc::now().to_rfc3339(),
            last_modified_by: input.last_modified_by,
            machine: input.machine,
        };
        doc.validate()?;

        Self::write_json_atomic(&self.ideas_dir, &path, &doc)?;
        Ok(doc)
    }

    /// Updates an existing idea file atomically, automatically snapshotting the previous version first.
    pub fn update_idea(&self, id: &str, input: UpdateIdeaInput) -> CoreResult<IdeaDocument> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;
        let existing = self.read_doc_unlocked(id)?;

        let reason = input
            .snapshot_reason
            .as_deref()
            .unwrap_or("auto-before-update");
        let _ = self.capture_snapshot_unlocked(&existing, reason);

        let updated = IdeaDocument {
            id: existing.id,
            title: input
                .title
                .map(|t| t.trim().to_string())
                .unwrap_or(existing.title),
            raw_idea: input.raw_idea.unwrap_or(existing.raw_idea),
            updated_at: Utc::now().to_rfc3339(),
            last_modified_by: input.last_modified_by,
            machine: input.machine.unwrap_or(existing.machine),
        };
        updated.validate()?;

        let path = self.resolve_idea_path(id)?;
        Self::write_json_atomic(&self.ideas_dir, &path, &updated)?;
        Ok(updated)
    }

    /// Replaces only the `machine` field of an existing idea (used by MCP `update_idea_machine`).
    pub fn update_idea_machine(
        &self,
        id: &str,
        machine: StateMachineConfig,
        modified_by: LastModifiedBy,
    ) -> CoreResult<IdeaDocument> {
        let reason = match modified_by {
            LastModifiedBy::ClaudeMcp => "auto-before-claude-mcp-update",
            LastModifiedBy::User => "auto-before-user-machine-update",
        };
        self.update_idea(
            id,
            UpdateIdeaInput {
                machine: Some(machine),
                last_modified_by: modified_by,
                snapshot_reason: Some(reason.to_string()),
                ..Default::default()
            },
        )
    }

    /// Lists all pending node AI questions across all ideas (or a single `idea_id`).
    pub fn list_pending_questions(
        &self,
        idea_id: Option<&str>,
    ) -> CoreResult<Vec<PendingQuestionEntry>> {
        let _mem_guard = self.lock.read().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_shared(&self.lock_file_path)?;

        let docs: Vec<IdeaDocument> = if let Some(id) = idea_id {
            vec![self.read_doc_unlocked(id)?]
        } else {
            let mut out = Vec::new();
            for entry in fs::read_dir(&self.ideas_dir)? {
                let entry = entry?;
                let path = entry.path();
                let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                    continue;
                };
                if name.starts_with('.') || !name.ends_with(".json") || !path.is_file() {
                    continue;
                }
                if let Ok(raw) = fs::read_to_string(&path) {
                    if let Ok(doc) = serde_json::from_str::<IdeaDocument>(&raw) {
                        out.push(doc);
                    }
                }
            }
            out.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
            out
        };

        let mut pending = Vec::new();
        fn collect_pending(
            idea_id: &str,
            idea_title: &str,
            prefix: Option<&str>,
            states: &std::collections::BTreeMap<String, crate::model::StateNodeConfig>,
            out: &mut Vec<PendingQuestionEntry>,
        ) {
            for (key, state) in states {
                let path = match prefix {
                    Some(p) => format!("{p}.{key}"),
                    None => key.clone(),
                };
                if let Some(meta) = &state.meta {
                    for q in &meta.ai_questions {
                        if q.status == NodeQuestionStatus::Pending {
                            out.push(PendingQuestionEntry {
                                idea_id: idea_id.to_string(),
                                idea_title: idea_title.to_string(),
                                state_id: path.clone(),
                                state_description: state.description.clone(),
                                state_ai_prompt: meta.ai_prompt.clone(),
                                question: q.clone(),
                            });
                        }
                    }
                }
                if !state.states.is_empty() {
                    collect_pending(idea_id, idea_title, Some(&path), &state.states, out);
                }
            }
        }
        for doc in docs {
            collect_pending(&doc.id, &doc.title, None, &doc.machine.states, &mut pending);
        }
        Ok(pending)
    }

    /// Writes an AI answer directly back to a state node's `meta.aiQuestions` (and optionally
    /// updates the node's description or `meta.aiPrompt`), triggering live desktop hot-reload.
    pub fn answer_node_question(
        &self,
        idea_id: &str,
        state_id: &str,
        question_id: Option<&str>,
        answer: String,
        updated_description: Option<String>,
        updated_ai_prompt: Option<String>,
    ) -> CoreResult<IdeaDocument> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;

        let mut doc = self.read_doc_unlocked(idea_id)?;
        let _ = self.capture_snapshot_unlocked(&doc, "auto-before-mcp-answer-question");

        let state = doc
            .machine
            .find_state_mut(state_id)
            .ok_or_else(|| CoreError::Validation(format!("state '{state_id}' does not exist")))?;

        let now = Utc::now().to_rfc3339();
        let meta = state.meta.get_or_insert_with(StateMeta::default);

        let target_question = if let Some(qid) = question_id {
            meta.ai_questions.iter_mut().find(|q| q.id == qid)
        } else {
            meta.ai_questions
                .iter_mut()
                .rev()
                .find(|q| q.status == NodeQuestionStatus::Pending)
        };

        if let Some(q) = target_question {
            q.answer = Some(answer);
            q.status = NodeQuestionStatus::Answered;
            q.answered_at = Some(now.clone());
            q.answered_by = Some("claude-mcp".to_string());
        } else {
            let seq = ATOMIC_SEQ.fetch_add(1, Ordering::Relaxed);
            meta.ai_questions.push(NodeAiQuestion {
                id: format!("q-mcp-{seq}"),
                question: "AI architecture note".to_string(),
                answer: Some(answer),
                status: NodeQuestionStatus::Answered,
                created_at: now.clone(),
                answered_at: Some(now.clone()),
                answered_by: Some("claude-mcp".to_string()),
            });
        }

        if let Some(desc) = updated_description {
            if !desc.trim().is_empty() {
                state.description = Some(desc);
            }
        }
        if let Some(prompt) = updated_ai_prompt {
            let trimmed = prompt.trim();
            if trimmed.is_empty() {
                meta.ai_prompt = None;
            } else {
                meta.ai_prompt = Some(trimmed.to_string());
            }
        }

        doc.updated_at = now;
        doc.last_modified_by = LastModifiedBy::ClaudeMcp;
        doc.validate()?;

        let path = self.resolve_idea_path(idea_id)?;
        Self::write_json_atomic(&self.ideas_dir, &path, &doc)?;
        Ok(doc)
    }

    /// Deletes an idea JSON file from `./ideas/`.
    pub fn delete_idea(&self, id: &str) -> CoreResult<()> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;
        let path = self.resolve_idea_path(id)?;
        match fs::remove_file(&path) {
            Ok(()) => Ok(()),
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                Err(CoreError::NotFound(id.to_string()))
            }
            Err(err) => Err(CoreError::Io(err)),
        }
    }

    // -----------------------------------------------------------------------
    // Local Version Snapshot Management (Unlimited & Built-In)
    // -----------------------------------------------------------------------

    pub fn create_snapshot(&self, id: &str, reason: &str) -> CoreResult<IdeaSnapshotMeta> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;
        let doc = self.read_doc_unlocked(id)?;
        self.capture_snapshot_unlocked(&doc, reason)
    }

    pub fn list_snapshots(&self, id: &str) -> CoreResult<Vec<IdeaSnapshotMeta>> {
        let _mem_guard = self.lock.read().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_shared(&self.lock_file_path)?;
        let snap_dir = self.resolve_snapshot_dir(id)?;
        if !snap_dir.exists() {
            return Ok(Vec::new());
        }

        let mut list = Vec::new();
        for entry in fs::read_dir(&snap_dir)? {
            let entry = entry?;
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if name.starts_with('.') || !name.ends_with(".json") {
                continue;
            }
            let Ok(raw) = fs::read_to_string(&path) else {
                continue;
            };
            let Ok(snapshot) = serde_json::from_str::<IdeaSnapshot>(&raw) else {
                continue;
            };
            list.push(snapshot.meta);
        }

        list.sort_by(|a, b| {
            b.captured_at
                .cmp(&a.captured_at)
                .then_with(|| b.snapshot_id.cmp(&a.snapshot_id))
        });
        Ok(list)
    }

    pub fn get_snapshot(&self, idea_id: &str, snapshot_id: &str) -> CoreResult<IdeaSnapshot> {
        let _mem_guard = self.lock.read().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_shared(&self.lock_file_path)?;
        let path = self.resolve_snapshot_path(idea_id, snapshot_id)?;
        let raw = match fs::read_to_string(&path) {
            Ok(s) => s,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Err(CoreError::SnapshotNotFound {
                    idea_id: idea_id.to_string(),
                    snapshot_id: snapshot_id.to_string(),
                });
            }
            Err(err) => return Err(CoreError::Io(err)),
        };
        let snapshot: IdeaSnapshot = serde_json::from_str(&raw)?;
        Ok(snapshot)
    }

    pub fn restore_snapshot(
        &self,
        idea_id: &str,
        snapshot_id: &str,
        modified_by: LastModifiedBy,
    ) -> CoreResult<IdeaDocument> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;
        let snap_path = self.resolve_snapshot_path(idea_id, snapshot_id)?;
        let raw = match fs::read_to_string(&snap_path) {
            Ok(s) => s,
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
                return Err(CoreError::SnapshotNotFound {
                    idea_id: idea_id.to_string(),
                    snapshot_id: snapshot_id.to_string(),
                });
            }
            Err(err) => return Err(CoreError::Io(err)),
        };
        let snapshot: IdeaSnapshot = serde_json::from_str(&raw)?;

        if let Ok(current) = self.read_doc_unlocked(idea_id) {
            let _ = self.capture_snapshot_unlocked(&current, "auto-before-restore");
        }

        let mut restored = snapshot.document;
        restored.id = idea_id.to_string();
        restored.updated_at = Utc::now().to_rfc3339();
        restored.last_modified_by = modified_by;
        restored.validate()?;

        let idea_path = self.resolve_idea_path(idea_id)?;
        Self::write_json_atomic(&self.ideas_dir, &idea_path, &restored)?;
        Ok(restored)
    }

    pub fn prune_snapshots(&self, idea_id: &str, keep_latest: usize) -> CoreResult<usize> {
        let _mem_guard = self.lock.write().expect("idea store rwlock poisoned");
        let _file_guard = FileLockGuard::acquire_exclusive(&self.lock_file_path)?;
        let snap_dir = self.resolve_snapshot_dir(idea_id)?;
        if !snap_dir.exists() {
            return Ok(0);
        }

        let mut entries: Vec<(String, PathBuf)> = Vec::new();
        for entry in fs::read_dir(&snap_dir)? {
            let entry = entry?;
            let path = entry.path();
            let Some(name) = path.file_name().and_then(|n| n.to_str()) else {
                continue;
            };
            if !name.starts_with('.') && name.ends_with(".json") {
                entries.push((name.to_string(), path));
            }
        }
        entries.sort_by(|a, b| b.0.cmp(&a.0));

        let mut removed = 0usize;
        for (_, path) in entries.into_iter().skip(keep_latest) {
            if fs::remove_file(path).is_ok() {
                removed += 1;
            }
        }
        Ok(removed)
    }
}

fn make_excerpt(raw: &str, max_chars: usize) -> String {
    let collapsed = raw.split_whitespace().collect::<Vec<_>>().join(" ");
    let char_count = collapsed.chars().count();
    if char_count <= max_chars {
        return collapsed;
    }
    let truncated: String = collapsed.chars().take(max_chars.saturating_sub(3)).collect();
    format!("{truncated}...")
}

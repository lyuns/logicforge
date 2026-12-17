//! `logicforge-core` — Core engine for LogicForge.
//!
//! Shared across both the standalone `logicforge` MCP CLI and the Tauri 2.0 desktop application:
//! - [`model`]: Unified XState v5 compatible idea & state-machine data schema
//! - [`storage`]: Thread-safe & `fs2` cross-process file-locked local store (`~/.logicforge/ideas`) + snapshots
//! - [`analyzer`]: Deterministic static graph topology health analyzer (BFS + Tarjan SCC)

pub mod analyzer;
pub mod error;
pub mod model;
pub mod storage;

pub use analyzer::{analyze_machine_health, summarize_health};
pub use error::{CoreError, CoreResult};
pub use model::{
    validate_idea_id, ActionList, CapacityLimit, CreateIdeaInput, HealthIssue, HealthIssueCode,
    HealthMetrics, HealthReport, HealthSeverity, HealthStatus, IdeaDocument, IdeaHealthSummary,
    IdeaSnapshot, IdeaSnapshotMeta, IdeaSummary, IdeaWithHealth, LastModifiedBy, NodeAiQuestion,
    NodePosition, NodeQuestionStatus, PendingQuestionEntry, StateMachineConfig, StateMeta,
    StateNodeConfig, StateNodeType, TransitionDef, TransitionTarget, UpdateIdeaInput,
};
pub use storage::{resolve_default_data_dir, IdeaStore};

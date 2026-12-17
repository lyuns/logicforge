use std::collections::BTreeMap;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

use crate::error::{CoreError, CoreResult};

/// Validates an idea or snapshot identifier against path traversal and unsafe filesystem characters.
/// Allowed pattern: `^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`.
pub fn validate_idea_id(id: &str) -> CoreResult<()> {
    if id.is_empty() || id.len() > 64 {
        return Err(CoreError::InvalidId {
            id: id.to_string(),
            reason: "length must be between 1 and 64 characters".to_string(),
        });
    }
    let bytes = id.as_bytes();
    if !bytes[0].is_ascii_alphanumeric() {
        return Err(CoreError::InvalidId {
            id: id.to_string(),
            reason: "must start with an ASCII letter or digit".to_string(),
        });
    }
    if !bytes
        .iter()
        .all(|b| b.is_ascii_alphanumeric() || *b == b'-' || *b == b'_')
    {
        return Err(CoreError::InvalidId {
            id: id.to_string(),
            reason: "must contain only ASCII letters, digits, '-' or '_'".to_string(),
        });
    }
    Ok(())
}

/// Identifies whether the last change came from the user desktop UI or Claude via MCP.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum LastModifiedBy {
    #[serde(rename = "user")]
    User,
    #[serde(rename = "claude-mcp")]
    ClaudeMcp,
}

impl Default for LastModifiedBy {
    fn default() -> Self {
        Self::User
    }
}

/// Supports XState v5 action/entry/exit references as either `"logStart"` or `["logStart", "track"]`.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ActionList(pub Vec<String>);

impl ActionList {
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl Serialize for ActionList {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.0.len() {
            0 => serializer.serialize_none(),
            1 => serializer.serialize_str(&self.0[0]),
            _ => self.0.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for ActionList {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum Raw {
            Single(String),
            Multiple(Vec<String>),
        }

        let opt = Option::<Raw>::deserialize(deserializer)?;
        let list = match opt {
            None => Vec::new(),
            Some(Raw::Single(s)) => vec![s],
            Some(Raw::Multiple(v)) => v,
        };
        Ok(ActionList(list))
    }
}

/// A single transition branch inside `state.on[EVENT]` or `state.after[DELAY]`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct TransitionTarget {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub guard: Option<String>,
    #[serde(default, skip_serializing_if = "ActionList::is_empty")]
    pub actions: ActionList,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// XState v5 compatible transition definition supporting:
/// - target shorthand string: `"PAYING"`
/// - transition object: `{ "target": "PAYING", "guard": "hasBalance", "actions": "logStart" }`
/// - guarded branch array: `[{ "target": "RETRY", "guard": "canRetry" }, { "target": "FAILED" }]`
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct TransitionDef(pub Vec<TransitionTarget>);

impl TransitionDef {
    pub fn targets(&self) -> &[TransitionTarget] {
        &self.0
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl Serialize for TransitionDef {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        match self.0.len() {
            0 => serializer.serialize_none(),
            1 => self.0[0].serialize(serializer),
            _ => self.0.serialize(serializer),
        }
    }
}

impl<'de> Deserialize<'de> for TransitionDef {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        #[derive(Deserialize)]
        #[serde(untagged)]
        enum ItemRaw {
            Shorthand(String),
            Object(TransitionTarget),
        }

        #[derive(Deserialize)]
        #[serde(untagged)]
        enum DefRaw {
            Single(ItemRaw),
            Multiple(Vec<ItemRaw>),
        }

        let convert = |item: ItemRaw| match item {
            ItemRaw::Shorthand(target) => TransitionTarget {
                target: Some(target),
                ..Default::default()
            },
            ItemRaw::Object(obj) => obj,
        };

        let parsed = Option::<DefRaw>::deserialize(deserializer)?;
        let items = match parsed {
            None => Vec::new(),
            Some(DefRaw::Single(item)) => vec![convert(item)],
            Some(DefRaw::Multiple(list)) => list.into_iter().map(convert).collect(),
        };
        Ok(TransitionDef(items))
    }
}

/// Optional persisted React Flow canvas coordinates for manual layout overrides.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct NodePosition {
    pub x: f64,
    pub y: f64,
}

/// Resolution status for an AI question attached to a specific state node.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NodeQuestionStatus {
    Pending,
    Answered,
}

impl Default for NodeQuestionStatus {
    fn default() -> Self {
        Self::Pending
    }
}

/// Interactive Q&A item attached to a state node so users can ask Codex / Claude
/// questions directly on a state and receive structured answers back via MCP.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct NodeAiQuestion {
    pub id: String,
    pub question: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub answer: Option<String>,
    #[serde(default)]
    pub status: NodeQuestionStatus,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(default, rename = "answeredAt", skip_serializing_if = "Option::is_none")]
    pub answered_at: Option<String>,
    #[serde(default, rename = "answeredBy", skip_serializing_if = "Option::is_none")]
    pub answered_by: Option<String>,
}

/// Flattened pending question item returned by MCP `list_pending_questions`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PendingQuestionEntry {
    #[serde(rename = "ideaId")]
    pub idea_id: String,
    #[serde(rename = "ideaTitle")]
    pub idea_title: String,
    #[serde(rename = "stateId")]
    pub state_id: String,
    #[serde(default, rename = "stateDescription", skip_serializing_if = "Option::is_none")]
    pub state_description: Option<String>,
    #[serde(default, rename = "stateAiPrompt", skip_serializing_if = "Option::is_none")]
    pub state_ai_prompt: Option<String>,
    pub question: NodeAiQuestion,
}

/// Optional concurrency capacity limit on a parallel state or region (e.g. `4` or `"max 4 workers"`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CapacityLimit {
    Count(u64),
    Label(String),
}

/// Domain metadata attached to a state node (used by static analyzer, AI prompts & canvas badges).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct StateMeta {
    #[serde(default, rename = "isAsync")]
    pub is_async: bool,
    #[serde(default, rename = "timeoutMs", skip_serializing_if = "Option::is_none")]
    pub timeout_ms: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capacity: Option<CapacityLimit>,
    #[serde(default, rename = "aiPrompt", skip_serializing_if = "Option::is_none")]
    pub ai_prompt: Option<String>,
    #[serde(default, rename = "aiQuestions", skip_serializing_if = "Vec::is_empty")]
    pub ai_questions: Vec<NodeAiQuestion>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub position: Option<NodePosition>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
    /// Preserves arbitrary custom metadata fields losslessly across round-trips.
    #[serde(flatten)]
    pub extra: BTreeMap<String, serde_json::Value>,
}

/// State node type in XState v5.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StateNodeType {
    Atomic,
    Final,
    Compound,
    Parallel,
}

impl Default for StateNodeType {
    fn default() -> Self {
        Self::Atomic
    }
}

/// Single state node definition inside `machine.states` (supports recursive nested & parallel statecharts).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct StateNodeConfig {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, rename = "type")]
    pub node_type: StateNodeType,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub initial: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub meta: Option<StateMeta>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub states: BTreeMap<String, StateNodeConfig>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub on: BTreeMap<String, TransitionDef>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub after: BTreeMap<String, TransitionDef>,
    #[serde(default, rename = "onDone", skip_serializing_if = "TransitionDef::is_empty")]
    pub on_done: TransitionDef,
    #[serde(default, skip_serializing_if = "ActionList::is_empty")]
    pub entry: ActionList,
    #[serde(default, skip_serializing_if = "ActionList::is_empty")]
    pub exit: ActionList,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub tags: Vec<String>,
}

impl StateNodeConfig {
    /// Returns the effective XState v5 node type:
    /// if `states` is non-empty and `node_type` was omitted (defaulting to `Atomic`),
    /// it behaves as a `Compound` state (matching XState v5 semantics).
    pub fn effective_type(&self) -> StateNodeType {
        match self.node_type {
            StateNodeType::Parallel => StateNodeType::Parallel,
            StateNodeType::Final => StateNodeType::Final,
            StateNodeType::Compound => StateNodeType::Compound,
            StateNodeType::Atomic if !self.states.is_empty() => StateNodeType::Compound,
            StateNodeType::Atomic => StateNodeType::Atomic,
        }
    }

    pub fn count_recursive(&self) -> usize {
        1 + self
            .states
            .values()
            .map(StateNodeConfig::count_recursive)
            .sum::<usize>()
    }
}

/// XState v5 compatible state machine configuration (flat, nested compound, and parallel statecharts).
/// Uses `BTreeMap` so serialized JSON key ordering is deterministic and Git-diff friendly.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StateMachineConfig {
    pub id: String,
    #[serde(default, rename = "type", skip_serializing_if = "Option::is_none")]
    pub machine_type: Option<StateNodeType>,
    #[serde(default)]
    pub initial: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub context: Option<BTreeMap<String, serde_json::Value>>,
    pub states: BTreeMap<String, StateNodeConfig>,
}

impl StateMachineConfig {
    pub fn validate(&self) -> CoreResult<()> {
        if self.id.trim().is_empty() {
            return Err(CoreError::Validation("machine.id is required".to_string()));
        }
        let is_root_parallel = self.machine_type == Some(StateNodeType::Parallel);
        if !is_root_parallel && self.initial.trim().is_empty() {
            return Err(CoreError::Validation(
                "machine.initial is required".to_string(),
            ));
        }
        Ok(())
    }

    /// Total state count across all nesting levels.
    pub fn total_state_count(&self) -> usize {
        self.states
            .values()
            .map(StateNodeConfig::count_recursive)
            .sum()
    }

    /// Finds a state node by dot-delimited canonical path (e.g. `"Releasing.Build.Compiling"` or `"IDLE"`).
    pub fn find_state_mut(&mut self, path: &str) -> Option<&mut StateNodeConfig> {
        let mut parts = path.split('.');
        let first = parts.next()?;
        let mut curr = self.states.get_mut(first)?;
        for seg in parts {
            curr = curr.states.get_mut(seg)?;
        }
        Some(curr)
    }
}

/// Unified local-first idea document stored at `./ideas/<id>.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IdeaDocument {
    pub id: String,
    pub title: String,
    #[serde(rename = "rawIdea")]
    pub raw_idea: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "lastModifiedBy")]
    pub last_modified_by: LastModifiedBy,
    pub machine: StateMachineConfig,
}

impl IdeaDocument {
    pub fn validate(&self) -> CoreResult<()> {
        validate_idea_id(&self.id)?;
        if self.title.trim().is_empty() {
            return Err(CoreError::Validation("title is required".to_string()));
        }
        self.machine.validate()
    }
}

/// Payload for creating a new idea file.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateIdeaInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub title: String,
    #[serde(default, rename = "rawIdea")]
    pub raw_idea: String,
    #[serde(default, rename = "lastModifiedBy")]
    pub last_modified_by: LastModifiedBy,
    pub machine: StateMachineConfig,
}

/// Payload for partially or fully updating an existing idea file.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
pub struct UpdateIdeaInput {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, rename = "rawIdea", skip_serializing_if = "Option::is_none")]
    pub raw_idea: Option<String>,
    #[serde(default, rename = "lastModifiedBy")]
    pub last_modified_by: LastModifiedBy,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub machine: Option<StateMachineConfig>,
    /// Optional reason tag stored on the automatic pre-update history snapshot.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub snapshot_reason: Option<String>,
}

// ---------------------------------------------------------------------------
// Static Topology Health Report Models
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HealthSeverity {
    Error,
    Warning,
    Info,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HealthIssueCode {
    EmptyStates,
    InvalidInitialState,
    InvalidCompoundInitial,
    EmptyContainerState,
    ParallelRegionMissingFinal,
    CompoundMissingFinalForOnDone,
    BrokenTransitionTarget,
    UnreachableState,
    DeadEndState,
    AsyncMissingErrorHandler,
    AsyncMissingTimeout,
    PotentialInfiniteLoop,
    UnguardedCycle,
    FinalStateHasTransitions,
    NoFinalState,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HealthIssue {
    pub code: HealthIssueCode,
    pub severity: HealthSeverity,
    pub message: String,
    pub suggestion: String,
    #[serde(default, rename = "stateId", skip_serializing_if = "Option::is_none")]
    pub state_id: Option<String>,
    #[serde(
        default,
        rename = "relatedStates",
        skip_serializing_if = "Vec::is_empty"
    )]
    pub related_states: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub event: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HealthStatus {
    Healthy,
    Warning,
    Critical,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HealthMetrics {
    #[serde(rename = "totalStates")]
    pub total_states: usize,
    #[serde(rename = "reachableStates")]
    pub reachable_states: usize,
    #[serde(rename = "unreachableStates")]
    pub unreachable_states: usize,
    #[serde(rename = "finalStates")]
    pub final_states: usize,
    #[serde(rename = "asyncStates")]
    pub async_states: usize,
    #[serde(rename = "totalTransitions")]
    pub total_transitions: usize,
    #[serde(rename = "cycleCount")]
    pub cycle_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HealthReport {
    #[serde(rename = "machineId")]
    pub machine_id: String,
    pub status: HealthStatus,
    pub score: u8,
    #[serde(rename = "analyzedAt")]
    pub analyzed_at: String,
    pub issues: Vec<HealthIssue>,
    /// Grouped by `stateId` so React Flow can highlight problematic nodes directly.
    #[serde(rename = "nodeIssues")]
    pub node_issues: BTreeMap<String, Vec<HealthIssue>>,
    pub metrics: HealthMetrics,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IdeaHealthSummary {
    pub status: HealthStatus,
    pub score: u8,
    #[serde(rename = "errorCount")]
    pub error_count: usize,
    #[serde(rename = "warningCount")]
    pub warning_count: usize,
    #[serde(rename = "infoCount")]
    pub info_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IdeaSummary {
    pub id: String,
    pub title: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
    #[serde(rename = "lastModifiedBy")]
    pub last_modified_by: LastModifiedBy,
    pub excerpt: String,
    #[serde(rename = "stateCount")]
    pub state_count: usize,
    #[serde(rename = "healthSummary")]
    pub health_summary: IdeaHealthSummary,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IdeaWithHealth {
    pub idea: IdeaDocument,
    pub health: HealthReport,
}

// ---------------------------------------------------------------------------
// Local Version Snapshot Models (Pro Local History Timeline Foundation)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct IdeaSnapshotMeta {
    #[serde(rename = "snapshotId")]
    pub snapshot_id: String,
    #[serde(rename = "ideaId")]
    pub idea_id: String,
    #[serde(rename = "capturedAt")]
    pub captured_at: String,
    #[serde(rename = "lastModifiedBy")]
    pub last_modified_by: LastModifiedBy,
    pub reason: String,
    #[serde(rename = "stateCount")]
    pub state_count: usize,
    #[serde(rename = "healthScore")]
    pub health_score: u8,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IdeaSnapshot {
    pub meta: IdeaSnapshotMeta,
    pub document: IdeaDocument,
}

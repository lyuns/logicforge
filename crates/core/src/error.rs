use thiserror::Error;

/// Unified error type returned by `idea-studio-core` across MCP Server and Tauri Commands.
#[derive(Debug, Error)]
pub enum CoreError {
    #[error("invalid idea id '{id}': {reason}")]
    InvalidId { id: String, reason: String },

    #[error("idea '{0}' not found")]
    NotFound(String),

    #[error("snapshot '{snapshot_id}' for idea '{idea_id}' not found")]
    SnapshotNotFound {
        idea_id: String,
        snapshot_id: String,
    },

    #[error("idea '{0}' already exists")]
    AlreadyExists(String),

    #[error("validation error: {0}")]
    Validation(String),

    #[error("json serialization/deserialization error: {0}")]
    Json(#[from] serde_json::Error),

    #[error("filesystem i/o error: {0}")]
    Io(#[from] std::io::Error),
}

pub type CoreResult<T> = Result<T, CoreError>;

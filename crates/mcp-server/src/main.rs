use std::path::PathBuf;
use std::sync::Arc;

use logicforge_core::{
    analyze_machine_health, resolve_default_data_dir, CreateIdeaInput, IdeaStore, LastModifiedBy,
    StateMachineConfig,
};
use rmcp::{
    handler::server::{router::tool::ToolRouter, wrapper::Parameters},
    model::{CallToolResult, ContentBlock, ErrorData as McpError, ServerCapabilities, ServerConfig},
    tool, tool_handler, tool_router,
    transport::stdio,
    ServerHandler, ServiceExt,
};
use schemars::JsonSchema;
use serde::Deserialize;
use serde_json::{json, Value};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct IdeaIdArgs {
    #[schemars(description = "Unique identifier of the idea (e.g. 'idea-001')")]
    pub id: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct CreateIdeaArgs {
    #[schemars(
        description = "Optional custom idea ID (alphanumeric, hyphens, underscores). Auto-generated (e.g. 'idea-002') if omitted."
    )]
    #[serde(default)]
    pub id: Option<String>,
    #[schemars(description = "Short descriptive title of the idea")]
    pub title: String,
    #[schemars(description = "Original Markdown/text description of the idea and requirements")]
    #[serde(default, rename = "rawIdea")]
    pub raw_idea: String,
    #[schemars(
        description = "XState v5 compatible statechart JSON object with fields: id, initial, states. Supports flat states as well as nested compound states (type: 'compound', initial, states), parallel states (type: 'parallel', states with concurrent regions), onDone join transitions, XState target syntax ('#id', '.child', 'Parent.Child', sibling), and optional meta.capacity (e.g. 'max 4 workers')."
    )]
    pub machine: Value,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct UpdateIdeaMachineArgs {
    #[schemars(description = "Unique identifier of the idea to update (e.g. 'idea-001')")]
    pub id: String,
    #[schemars(
        description = "Updated XState v5 compatible statechart JSON object (id, initial, states; supports nested compound states, parallel regions, onDone joins, '#id'/'.child'/'Parent.Child' targets, and meta.capacity)"
    )]
    pub machine: Value,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ListPendingQuestionsArgs {
    #[schemars(
        description = "Optional idea ID to filter pending node questions. Omit to inspect all ideas."
    )]
    #[serde(default, rename = "ideaId")]
    pub idea_id: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct AnswerNodeQuestionArgs {
    #[schemars(description = "Idea ID containing the target state node (e.g. 'idea-001')")]
    #[serde(rename = "ideaId")]
    pub idea_id: String,
    #[schemars(description = "Target state node ID inside machine.states (e.g. 'PAYING')")]
    #[serde(rename = "stateId")]
    pub state_id: String,
    #[schemars(
        description = "Optional question ID from list_pending_questions. If omitted, answers the latest pending question on that node."
    )]
    #[serde(default, rename = "questionId")]
    pub question_id: Option<String>,
    #[schemars(description = "Detailed answer to write back into the node's Q&A thread")]
    pub answer: String,
    #[schemars(
        description = "Optional updated business description to write directly onto the state node"
    )]
    #[serde(default, rename = "updatedDescription")]
    pub updated_description: Option<String>,
    #[schemars(
        description = "Optional updated meta.aiPrompt note to write onto the state node"
    )]
    #[serde(default, rename = "updatedAiPrompt")]
    pub updated_ai_prompt: Option<String>,
}

#[derive(Clone)]
pub struct LogicForgeMcpServer {
    store: Arc<IdeaStore>,
    #[allow(dead_code)]
    tool_router: ToolRouter<Self>,
}

#[tool_router]
impl LogicForgeMcpServer {
    pub fn new(store: IdeaStore) -> Self {
        Self {
            store: Arc::new(store),
            tool_router: Self::tool_router(),
        }
    }

    #[tool(
        name = "list_ideas",
        description = "List all local state-machine ideas stored in LogicForge's data directory (~/.logicforge/ideas) with IDs, titles, last update timestamps, excerpts, state counts, and static health summaries."
    )]
    async fn list_ideas(&self) -> Result<CallToolResult, McpError> {
        let ideas = self
            .store
            .list_ideas()
            .map_err(|e| McpError::internal_error(e.to_string(), None))?;
        let payload = serde_json::to_string_pretty(&json!({
            "dataDir": self.store.ideas_dir().display().to_string(),
            "count": ideas.len(),
            "ideas": ideas,
        }))
        .map_err(|e| McpError::internal_error(e.to_string(), None))?;
        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }

    #[tool(
        name = "get_idea",
        description = "Read the complete idea document by ID, including rawIdea notes, full XState v5 machine JSON, and an automatically computed static topology health report."
    )]
    async fn get_idea(
        &self,
        Parameters(args): Parameters<IdeaIdArgs>,
    ) -> Result<CallToolResult, McpError> {
        let with_health = self
            .store
            .get_idea_with_health(&args.id)
            .map_err(|e| McpError::invalid_params(e.to_string(), None))?;
        let payload = serde_json::to_string_pretty(&with_health)
            .map_err(|e| McpError::internal_error(e.to_string(), None))?;
        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }

    #[tool(
        name = "create_idea",
        description = "Create a new local statechart idea file in LogicForge with title, rawIdea description, and XState v5 compatible machine JSON (supports flat states, nested compound states, parallel regions, onDone joins, '#id'/'.child'/'Parent.Child' targets, and meta.capacity). Automatically triggers live hot-reload in LogicForge Desktop."
    )]
    async fn create_idea(
        &self,
        Parameters(args): Parameters<CreateIdeaArgs>,
    ) -> Result<CallToolResult, McpError> {
        let machine: StateMachineConfig = serde_json::from_value(args.machine)
            .map_err(|e| McpError::invalid_params(format!("invalid machine JSON: {e}"), None))?;

        let doc = self
            .store
            .create_idea(CreateIdeaInput {
                id: args.id,
                title: args.title,
                raw_idea: args.raw_idea,
                last_modified_by: LastModifiedBy::ClaudeMcp,
                machine,
            })
            .map_err(|e| McpError::invalid_params(e.to_string(), None))?;

        let health = analyze_machine_health(&doc.machine);
        let payload = serde_json::to_string_pretty(&json!({
            "created": true,
            "idea": doc,
            "health": health,
        }))
        .map_err(|e| McpError::internal_error(e.to_string(), None))?;

        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }

    #[tool(
        name = "update_idea_machine",
        description = "Update the statechart configuration of an existing idea by ID (preserves nested compound/parallel states, onDone, target syntax, and meta.capacity losslessly). Archives a local history snapshot before saving and triggers live hot-reload in the LogicForge desktop canvas."
    )]
    async fn update_idea_machine(
        &self,
        Parameters(args): Parameters<UpdateIdeaMachineArgs>,
    ) -> Result<CallToolResult, McpError> {
        let machine: StateMachineConfig = serde_json::from_value(args.machine)
            .map_err(|e| McpError::invalid_params(format!("invalid machine JSON: {e}"), None))?;

        let updated = self
            .store
            .update_idea_machine(&args.id, machine, LastModifiedBy::ClaudeMcp)
            .map_err(|e| McpError::invalid_params(e.to_string(), None))?;

        let health = analyze_machine_health(&updated.machine);
        let payload = serde_json::to_string_pretty(&json!({
            "updated": true,
            "idea": updated,
            "health": health,
        }))
        .map_err(|e| McpError::internal_error(e.to_string(), None))?;

        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }

    #[tool(
        name = "analyze_machine_health",
        description = "Run static graph topology analysis on an existing idea's statechart (flat, nested compound, or parallel) to detect dead-ends, unreachable states inside regions, invalid compound initial states, parallel regions missing final states for onDone, async states missing ERROR/TIMEOUT fallbacks, broken targets, trap infinite loops, and unguarded retry cycles."
    )]
    async fn analyze_machine_health(
        &self,
        Parameters(args): Parameters<IdeaIdArgs>,
    ) -> Result<CallToolResult, McpError> {
        let doc = self
            .store
            .get_idea(&args.id)
            .map_err(|e| McpError::invalid_params(e.to_string(), None))?;
        let report = analyze_machine_health(&doc.machine);
        let payload = serde_json::to_string_pretty(&json!({
            "id": doc.id,
            "title": doc.title,
            "health": report,
        }))
        .map_err(|e| McpError::internal_error(e.to_string(), None))?;

        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }

    #[tool(
        name = "list_pending_questions",
        description = "List all pending user questions attached to state nodes (meta.aiQuestions) across local ideas or for a specific ideaId, so you can answer them directly into the state machine with answer_node_question."
    )]
    async fn list_pending_questions(
        &self,
        Parameters(args): Parameters<ListPendingQuestionsArgs>,
    ) -> Result<CallToolResult, McpError> {
        let items = self
            .store
            .list_pending_questions(args.idea_id.as_deref())
            .map_err(|e| McpError::invalid_params(e.to_string(), None))?;
        let payload = serde_json::to_string_pretty(&json!({
            "count": items.len(),
            "pendingQuestions": items,
        }))
        .map_err(|e| McpError::internal_error(e.to_string(), None))?;
        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }

    #[tool(
        name = "answer_node_question",
        description = "Write a structured AI answer back to a state node's meta.aiQuestions thread (and optionally update the node's description or meta.aiPrompt). Immediately triggers hot-reload in LogicForge Desktop."
    )]
    async fn answer_node_question(
        &self,
        Parameters(args): Parameters<AnswerNodeQuestionArgs>,
    ) -> Result<CallToolResult, McpError> {
        let updated = self
            .store
            .answer_node_question(
                &args.idea_id,
                &args.state_id,
                args.question_id.as_deref(),
                args.answer,
                args.updated_description,
                args.updated_ai_prompt,
            )
            .map_err(|e| McpError::invalid_params(e.to_string(), None))?;
        let health = analyze_machine_health(&updated.machine);
        let payload = serde_json::to_string_pretty(&json!({
            "answered": true,
            "ideaId": updated.id,
            "stateId": args.state_id,
            "health": health,
        }))
        .map_err(|e| McpError::internal_error(e.to_string(), None))?;
        Ok(CallToolResult::success(vec![ContentBlock::text(payload)]))
    }
}

#[tool_handler]
impl ServerHandler for LogicForgeMcpServer {
    fn get_info(&self) -> ServerConfig {
        ServerConfig::new(ServerCapabilities::builder().enable_tools().build()).with_instructions(
            "LogicForge local MCP Server — Forge AI-generated ideas into deterministic XState v5 statecharts (supporting flat, nested compound, and parallel states with onDone joins, '#id'/'.child'/'Parent.Child' targets, and meta.capacity). Use these tools to inspect, create, optimize, answer node questions, and statically analyze local ideas.",
        )
    }
}

fn parse_data_dir_flag(args: &[String]) -> PathBuf {
    let mut i = 0;
    while i < args.len() {
        let arg = &args[i];
        if (arg == "--data-dir" || arg == "--ideas-dir") && i + 1 < args.len() {
            return PathBuf::from(&args[i + 1]);
        }
        if let Some(val) = arg
            .strip_prefix("--data-dir=")
            .or_else(|| arg.strip_prefix("--ideas-dir="))
        {
            return PathBuf::from(val);
        }
        i += 1;
    }
    resolve_default_data_dir()
}

fn print_usage() {
    eprintln!(
        r#"LogicForge — Forge AI-generated ideas into deterministic state machines.

Usage:
  logicforge mcp [--data-dir <path>]
      Start the built-in MCP Server over stdio (for Claude Desktop / Claude Code).

  logicforge analyze [--data-dir <path>] [idea-id]
      Run static graph topology analysis against local idea files.

Environment:
  LOGICFORGE_DATA_DIR   Override default local storage directory (~/.logicforge/ideas)"#
    );
}

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let raw_args: Vec<String> = std::env::args().skip(1).collect();
    let subcmd = raw_args.first().map(String::as_str);

    match subcmd {
        Some("-h" | "--help" | "help") => {
            print_usage();
            Ok(())
        }
        Some("analyze") => {
            let rest = &raw_args[1..];
            let data_dir = parse_data_dir_flag(rest);
            let store = IdeaStore::new(&data_dir)?;
            let target_id = rest.iter().enumerate().find_map(|(pos, a)| {
                if a.starts_with("--") {
                    return None;
                }
                if pos > 0 && (rest[pos - 1] == "--data-dir" || rest[pos - 1] == "--ideas-dir") {
                    return None;
                }
                Some(a)
            });

            if let Some(id) = target_id {
                let res = store.get_idea_with_health(id)?;
                println!("{}", serde_json::to_string_pretty(&res.health)?);
            } else {
                let ideas = store.list_ideas()?;
                println!(
                    "LogicForge data dir: {} ({} idea(s))",
                    store.ideas_dir().display(),
                    ideas.len()
                );
                for item in ideas {
                    println!(
                        "  - [{}] {} | {} states | health={}/100 ({:?})",
                        item.id,
                        item.title,
                        item.state_count,
                        item.health_summary.score,
                        item.health_summary.status
                    );
                }
            }
            Ok(())
        }
        // `logicforge mcp` (primary documented invocation) or direct stdio fallback
        Some("mcp") | None | Some(_) => {
            let flag_args = if subcmd == Some("mcp") {
                &raw_args[1..]
            } else {
                &raw_args[..]
            };
            let data_dir = parse_data_dir_flag(flag_args);
            let store = IdeaStore::new(&data_dir)?;
            eprintln!(
                "[logicforge mcp] serving stdio MCP on data_dir={}",
                store.ideas_dir().display()
            );
            let service = LogicForgeMcpServer::new(store).serve(stdio()).await?;
            service.waiting().await?;
            Ok(())
        }
    }
}

<div align="center">

# LogicForge

**Forge AI-generated ideas into deterministic state machines.**

[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![Live Web Studio](https://img.shields.io/badge/Web_Studio-Live_Demo-06b6d4?logo=githubpages&logoColor=white)](https://lyuns.github.io/logicforge/)
[![GitHub Release](https://img.shields.io/github/v/release/lyuns/logicforge?color=10b981&label=Download)](https://github.com/lyuns/logicforge/releases/latest)
[![Tauri 2.0](https://img.shields.io/badge/Tauri-2.0-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![Rust MCP](https://img.shields.io/badge/MCP-Rust_Native-f97316?logo=rust&logoColor=white)](#connect-to-ai-coding-agents-mcp)
[![XState v5](https://img.shields.io/badge/Simulator-XState_v5-1e293b)](https://github.com/statelyai/xstate)

**English** | [简体中文](README.zh-CN.md) | [廣東話 (粵語)](README.yue.md)

[Try Live in Browser (No Install)](https://lyuns.github.io/logicforge/) · [Download Desktop App & CLI](https://github.com/lyuns/logicforge/releases/latest) · [MCP Setup](#connect-to-ai-coding-agents-mcp)

</div>

---

## Why LogicForge?

AI coding agents (**Codex CLI, Claude Code, Claude Desktop, Cursor, Windsurf**) are great at brainstorming architectures, but complex workflows — payment retries, refund sagas, AI agent reflection loops, WebSocket reconnection state machines — often hide subtle bugs: **unreachable island states, dead ends, missing async `ERROR`/`TIMEOUT` fallbacks, or unbounded retry loops**.

**LogicForge** is a **100% open-source, Local-First visual state machine studio & native Rust MCP Server** that bridges human visual design and AI agent reasoning:

- **Zero-install Web Studio** on GitHub Pages with 3 production-grade interactive templates.
- **Native Tauri 2.0 Desktop App** storing plain, Git-friendly JSON in `~/.logicforge/ideas` (`LOGICFORGE_DATA_DIR` override) with OS-level `fs2` cross-process file locking.
- **Real-time MCP Collaboration**: Connect `logicforge mcp` to Codex, Claude, Cursor, or VS Code — when your AI creates or refines a state machine, the visual canvas hot-reloads in milliseconds.

---

## Key Features

- **Visual Editing Without Hand-Writing JSON** — Add states, safely cascade-rename states, drag-to-connect transitions, edit guards/actions in visual panels, and stay 100% bidirectionally synced with the Monaco JSON editor.
- **Collision-Free Graph Canvas** — Powered by **React Flow** + **ELKjs orthogonal edge routing** + a deterministic label de-overlap solver, parallel edge bundling, 60fps hover focus isolation, `Full / Compact / Focus` label modes, and `Vertical / Horizontal` layout toggle.
- **Static Graph Topology Health Engine (Rust + TS)** — Runs BFS reachability and **Tarjan's Strongly Connected Components (SCC)** to catch unreachable islands, dead ends, broken targets, missing async `ERROR`/`TIMEOUT` handlers, trap infinite loops, and unguarded retry cycles.
- **Interactive XState v5 Sandbox Simulator** — Built on MIT-licensed **XState v5** actors with an on-canvas **Simulation HUD**, one-click **Auto-Play Happy Path**, clickable active edges, live Guard boolean switches, and action execution logs.
- **Local History Snapshots, Diff & Multi-Lang Codegen** — Automatic pre-save snapshots, one-click restore, structured **Sync to AI (Diff + JSON)** copy button, HD vector SVG export, and instant **TypeScript (XState v5) / Rust / Go** FSM skeleton generation.
- **Trilingual UI (`English` / `简体中文` / `廣東話 粵語`)** — Instant language switching with automatic first-visit persistence, plus Dark & Light themes.

---

## Connect to AI Coding Agents (MCP)

Download the standalone `logicforge` binary from [GitHub Releases](https://github.com/lyuns/logicforge/releases/latest) (or build locally with `npm run mcp:build`).

### OpenAI Codex CLI
```bash
codex mcp add logicforge -- logicforge mcp
```
Or add to `~/.codex/config.toml`:
```toml
[mcp_servers.logicforge]
command = "logicforge"
args = ["mcp"]

[mcp_servers.logicforge.env]
LOGICFORGE_DATA_DIR = "~/.logicforge/ideas"
```

### Claude Code CLI
```bash
claude mcp add logicforge -- logicforge mcp
```

### Claude Desktop / Cursor / Windsurf
Add to `claude_desktop_config.json`, `~/.cursor/mcp.json`, or `~/.codeium/windsurf/mcp_config.json`:
```json
{
  "mcpServers": {
    "logicforge": {
      "command": "/path/to/logicforge",
      "args": ["mcp"],
      "env": {
        "LOGICFORGE_DATA_DIR": "~/.logicforge/ideas"
      }
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)
```json
{
  "servers": {
    "logicforge": {
      "type": "stdio",
      "command": "/path/to/logicforge",
      "args": ["mcp"],
      "env": {
        "LOGICFORGE_DATA_DIR": "~/.logicforge/ideas"
      }
    }
  }
}
```

### Exposed MCP Tools
| Tool | Description |
| :--- | :--- |
| `list_ideas` | List all local ideas with state counts, timestamps, and static health scores |
| `get_idea` | Read raw Markdown notes, XState v5 machine JSON, and live static health report |
| `create_idea` | Create a new state-machine file and hot-reload the desktop canvas |
| `update_idea_machine` | Archive a snapshot, update the machine atomically, and live-sync the UI |
| `analyze_machine_health` | Run BFS + Tarjan SCC graph health checks and return actionable diagnostics |

---

## Architecture

```text
├── crates/core        # Rust core: XState v5 schema, fs2-locked JSON store & snapshots, BFS + Tarjan SCC analyzer
├── crates/mcp-server  # Standalone `logicforge` CLI & stdio MCP Server (rmcp + Tokio)
├── src-tauri          # Tauri 2.0 desktop app: notify file watcher, system tray, global shortcut
└── src                # React 19 + TypeScript + React Flow + ELKjs + Monaco + XState v5 (Desktop & Web dual-mode)
```

## Local Development

```bash
npm install
npm run dev          # Browser Web Studio (http://localhost:5173)
npm run tauri:dev    # Tauri 2.0 Native Desktop App
npm run mcp:build    # Build standalone `logicforge` CLI & MCP binary
cargo test --workspace
```

---

## Open Source & Acknowledgments

- Licensed under the [Apache-2.0 License](LICENSE).
- Simulation engine built on MIT-licensed [XState v5](https://github.com/statelyai/xstate).
- If LogicForge helps you design cleaner workflows or catch state-machine edge cases earlier, please consider **starring the repository** or sharing it with fellow engineers!

<sub>Keywords: state machine studio, visual FSM editor, XState v5 simulator, MCP server for Codex CLI, Claude Code MCP, Cursor MCP, local-first Tauri 2.0 app, Rust rmcp, AI agent workflow modeling, Tarjan SCC cycle detection, ELKjs React Flow diagram.</sub>

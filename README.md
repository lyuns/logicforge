# LogicForge

> **Forge AI-generated ideas into deterministic state machines.**

Local-First visual state machine studio & native Rust MCP Server for **OpenAI Codex CLI, Claude Code, Claude Desktop, Cursor, VS Code, and Windsurf**.

- **Web Studio (GitHub Pages)**: https://lyuns.github.io/logicforge/
- **Desktop App & CLI Releases**: https://github.com/lyuns/logicforge/releases/latest
- **License**: Apache-2.0 (core simulation powered by MIT-licensed [XState v5](https://github.com/statelyai/xstate))

## Highlights

- **Dual-Mode Runtime**: Runs natively as a **Tauri 2.0** desktop app (`~/.logicforge/ideas`, customizable via `LOGICFORGE_DATA_DIR`) or directly in the browser on GitHub Pages with 3 built-in complex engineering templates.
- **Native Rust MCP Server (`logicforge mcp`)**: Exposes `list_ideas`, `get_idea`, `create_idea`, `update_idea_machine`, and `analyze_machine_health` over `stdio`. Edits by any MCP agent hot-reload the desktop canvas in milliseconds via `notify` + `fs2` cross-process file locking.
- **Zero-Overlap Interactive Canvas**: ELK orthogonal edge routing + post-ELK label de-overlap solver + parallel edge bundling + 60fps hover focus isolation + `完整 / 精简 / 聚焦` label density modes + `纵向 / 横向` toggle.
- **Static Graph Topology Analyzer**: BFS unreachable-island detection, dead-end detection, async `ERROR`/`TIMEOUT` resilience checks, and Tarjan SCC infinite-loop / unguarded-retry-cycle detection.
- **XState v5 Sandbox Simulator**: Interactive Guard toggles, delayed `after` triggers, live active-state pulse, and action execution logs.
- **Local History Snapshots, Diff & Codegen**: Automatic pre-update snapshots, visual Diff + one-click AI Markdown feedback copy, HD SVG export, and TypeScript / Rust / Go code skeleton generation.

## Connect to AI Tools (MCP)

Install the standalone `logicforge` CLI binary from [Releases](https://github.com/lyuns/logicforge/releases/latest) (or build with `npm run mcp:build`), then connect it to your favorite AI tool:

### 1. OpenAI Codex CLI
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

### 2. Claude Code CLI
```bash
claude mcp add logicforge -- logicforge mcp
```

### 3. Claude Desktop (`claude_desktop_config.json`) / Cursor (`~/.cursor/mcp.json`) / Windsurf (`~/.codeium/windsurf/mcp_config.json`)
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

### 4. VS Code (`.vscode/mcp.json`)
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

## Local Development

```bash
npm install
npm run dev          # Browser Web Studio (:5173)
npm run tauri:dev    # Tauri 2.0 Native Desktop App
npm run mcp:build    # Standalone `logicforge` CLI & MCP Server
```

# LogicForge

> **Forge AI-generated ideas into deterministic state machines.**

Local-First visual state machine studio & native Rust MCP Server for Claude Desktop / Claude Code.

- **Web Studio (GitHub Pages)**: https://lyuns.github.io/logicforge/
- **Desktop App & CLI Releases**: https://github.com/lyuns/logicforge/releases/latest
- **License**: Apache-2.0 (core simulation powered by MIT-licensed [XState v5](https://github.com/statelyai/xstate))

## Highlights

- **Dual-Mode Runtime**: Runs natively as a **Tauri 2.0** desktop app (`~/.logicforge/ideas`, customizable via `LOGICFORGE_DATA_DIR`) or directly in the browser on GitHub Pages with 3 built-in complex engineering templates.
- **Native Rust MCP Server (`logicforge mcp`)**: Exposes `list_ideas`, `get_idea`, `create_idea`, `update_idea_machine`, and `analyze_machine_health` over `stdio`. Edits by Claude hot-reload the desktop canvas in milliseconds via `notify` + `fs2` cross-process file locking.
- **Static Graph Topology Analyzer**: BFS unreachable-island detection, dead-end detection, async `ERROR`/`TIMEOUT` resilience checks, and Tarjan SCC infinite-loop / unguarded-retry-cycle detection.
- **XState v5 Sandbox Simulator**: Interactive Guard toggles, delayed `after` triggers, live active-state pulse, and action execution logs.
- **Local History Snapshots, Diff & Codegen**: Automatic pre-update snapshots, visual Diff + one-click Claude Markdown feedback copy, HD SVG export, and TypeScript / Rust / Go code skeleton generation.

## Quick Start

```bash
# Install frontend dependencies
npm install

# Run Web Studio in browser
npm run dev

# Run Tauri 2.0 Desktop App (with local ~/.logicforge/ideas & live MCP watcher)
npm run tauri:dev

# Build standalone `logicforge` CLI & MCP Server
npm run mcp:build
```

## Connect to Claude Desktop / Claude Code

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "logicforge": {
      "command": "/path/to/logicforge",
      "args": ["mcp"]
    }
  }
}
```

Or with Claude Code CLI:

```bash
claude mcp add logicforge -- /path/to/logicforge mcp
```

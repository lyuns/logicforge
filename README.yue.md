<div align="center">

# LogicForge

**將 AI 生成嘅模糊架構諗法，鍛造成可以體檢、可以仿真嘅確定性狀態機。**

[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![線上即玩](https://img.shields.io/badge/網頁工作枱-即刻免費試用-06b6d4?logo=githubpages&logoColor=white)](https://lyuns.github.io/logicforge/)
[![GitHub Release](https://img.shields.io/github/v/release/lyuns/logicforge?color=10b981&label=下載桌面版同CLI)](https://github.com/lyuns/logicforge/releases/latest)
[![Tauri 2.0](https://img.shields.io/badge/Tauri-2.0-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![Rust MCP](https://img.shields.io/badge/MCP-Rust_原生服務端-f97316?logo=rust&logoColor=white)](#掛載落常用-ai-工具mcp)

[English](README.md) | [简体中文](README.zh-CN.md) | **廣東話 (粵語)**

[唔使安裝即刻試用（GitHub Pages）](https://lyuns.github.io/logicforge/) · [下載桌面版同 CLI](https://github.com/lyuns/logicforge/releases/latest) · [MCP 多工具掛載](#掛載落常用-ai-工具mcp)

</div>

---

## 點解要用 LogicForge？

平時用 **Codex CLI、Claude Code、Claude Desktop、Cursor、Windsurf** 幫手度複雜系統架構（例如支付重試、退款 Saga、AI Agent 反思閉環、WebSocket 斷線重連），最容易漏咗啲隱蔽邊界 Bug：**孤島狀態、死胡同、非同步漏咗 `ERROR`/`TIMEOUT` 兜底，或者冇守衛條件嘅無限重試死循環**。

**LogicForge** 係一套 **100% 免費開源、Local-First（本機優先）嘅可視化狀態機工作枱 + 原生 Rust MCP Server**：

- **網頁版零安裝即刻玩**：打開 GitHub Pages 就有齊 3 個實戰工程範本，即刻拖節點、做體檢、跑仿真。
- **Tauri 2.0 原生桌面版**：純 JSON 放喺 `~/.logicforge/ideas`（可以用 `LOGICFORGE_DATA_DIR` 自訂），天生啱晒 Git 管理，底層用 `fs2` 跨進程檔案鎖加原子寫入確保唔會炒檔。
- **同本機 AI 即時雙向協作**：一條 `logicforge mcp` 指令駁落 Codex / Claude / Cursor / Windsurf；AI 改完檔案桌面畫布毫秒級自動更新，你手改完亦可以一鍵複製結構化 Diff 貼返畀 AI。

---

## 主要亮點

- **唔使手寫 JSON 都可以輕鬆改圖** — 支援一鍵加狀態、安全級聯改名（自動更新晒入邊 target 同 initial）、拉線連接、節點/連線可視化編輯面板，同右邊 Monaco JSON 編輯器即時雙向同步。
- **零重疊清晰畫布** — 用 **React Flow + ELKjs 正交避障佈線 + 後置標籤防碰撞求解器**，同向多分支邊自動合併、60fps 指住聚焦隔離、支援 `完整 / 精簡 / 聚焦` 三檔標籤密度同 `直向 / 橫向` 一鍵切換。
- **靜態圖拓撲體檢引擎** — 用 BFS 可達性同 **Tarjan 強連通分量（SCC）算法**，自動捉出孤島狀態、死胡同、懸空目標、非同步漏 `ERROR`/`TIMEOUT` 兜底、陷阱死循環同冇守衛重試環。
- **XState v5 真實沙盒仿真** — 基於 MIT 協議嘅 **XState v5** 引擎，畫布底提供互動引導 HUD，支援 **一鍵示範主流程（Auto-Play）**、直接撳高亮連線觸發、即時撥動 Guard 守衛開關同睇 Action 日誌。
- **無限本機快照 & 多語言骨架匯出** — 每次儲存同 AI 修改自動留底快照，隨時對比 Diff 同還原；一鍵複製「同步畀 AI（Diff + JSON）」、匯出高清 SVG 同 **TypeScript / Rust / Go** 狀態機代碼骨架。
- **三語介面（简体中文 / 廣東話 粵語 / English）** — 頂部一鍵切換仲會記住你首次揀嘅語言，支援深色同淺色主題。

---

## 掛載落常用 AI 工具（MCP）

去 [GitHub Releases](https://github.com/lyuns/logicforge/releases/latest) 下載對應平台嘅 `logicforge` 執行檔（或者本機跑 `npm run mcp:build`）：

### OpenAI Codex CLI
```bash
codex mcp add logicforge -- logicforge mcp
```
或者寫落 `~/.codex/config.toml`：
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
寫入 `claude_desktop_config.json`、`~/.cursor/mcp.json` 或 `~/.codeium/windsurf/mcp_config.json`：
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

---

## 開源協議同鳴謝

- 採用 [Apache-2.0 協議](LICENSE) 永久免費開源。
- 核心狀態機仿真引擎基於 MIT 協議嘅 [XState v5](https://github.com/statelyai/xstate) 構建。
- 如果 LogicForge 幫到你更輕鬆設計狀態機或者提早搵到邊界 Bug，歡迎畀粒 **Star ⭐** 支持下！

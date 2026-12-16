<div align="center">

# LogicForge

**将 AI 生成的模糊架构想法，锻造为可体检、可仿真的确定性状态机。**

[![License](https://img.shields.io/badge/License-Apache--2.0-blue.svg)](LICENSE)
[![在线体验](https://img.shields.io/badge/Web_工作台-立即在线体验-06b6d4?logo=githubpages&logoColor=white)](https://lyuns.github.io/logicforge/)
[![GitHub Release](https://img.shields.io/github/v/release/lyuns/logicforge?color=10b981&label=桌面端与CLI下载)](https://github.com/lyuns/logicforge/releases/latest)
[![Tauri 2.0](https://img.shields.io/badge/Tauri-2.0-24C8DB?logo=tauri&logoColor=white)](https://v2.tauri.app/)
[![Rust MCP](https://img.shields.io/badge/MCP-Rust_原生服务端-f97316?logo=rust&logoColor=white)](#挂载到常用-ai-工具mcp)

[English](README.md) | **简体中文** | [廣東話 (粵語)](README.yue.md)

[零安装在线体验（GitHub Pages）](https://lyuns.github.io/logicforge/) · [下载桌面端与 CLI](https://github.com/lyuns/logicforge/releases/latest) · [MCP 多工具配置](#挂载到常用-ai-工具mcp)

</div>

---

## 为什么做 LogicForge？

使用 **Codex CLI、Claude Code、Claude Desktop、Cursor、Windsurf** 等 AI 编程助手设计复杂系统时，支付重试、退款 Saga、AI Agent 反思闭环、WebSocket 断线重连等核心流程往往藏着致命边界隐患：**孤岛状态、死胡同状态、异步调用缺少 `ERROR`/`TIMEOUT` 兜底、或者缺少守卫条件的无限重试死循环**。

**LogicForge** 是一款 **100% 开源、Local-First（本地优先）的可视化状态机工作台与原生 Rust MCP Server**：

- **零安装满血网页版**：打开 GitHub Pages 即可体验，内置 3 个复杂工程状态机模板（AI Agent 多步反思、高并发支付退款、WebSocket 指数退避重连）。
- **Tauri 2.0 原生桌面版**：纯 JSON 保存在 `~/.logicforge/ideas`（支持 `LOGICFORGE_DATA_DIR` 自定义），天然 Git 友好，底层通过 `fs2` 跨进程文件锁 + 原子写入保障并发安全。
- **与本机 AI 实时双向协作**：通过一条 `logicforge mcp` 命令接入 Codex / Claude / Cursor / Windsurf；AI 修改状态机后桌面画布毫秒级热更新，你手动调整后也可一键复制结构化 Diff 同步回 AI。

---

## 核心特性

- **零手写 JSON 的全可视化编辑** — 支持一键添加状态、安全级联改名（自动同步所有入边 target 与 initial）、拖拽连线、节点/连线属性可视化编辑，并与右侧 Monaco JSON 编辑器实时双向同步。
- **零重叠高可读画布** — 基于 **React Flow + ELKjs 正交避障路由 + 后置标签防碰撞求解器**，支持同向多分支边自动合并、60fps 悬停聚焦隔离、`完整 / 精简 / 聚焦` 三档标签密度及 `纵向 / 横向` 一键切换。
- **静态图拓扑体检引擎（Rust + TS 双端一致）** — 内置 BFS 可达性分析与 **Tarjan 强连通分量（SCC）算法**，自动检测不可达孤岛、死胡同、悬空目标、异步缺 `ERROR`/`TIMEOUT` 兜底、死循环陷阱及无守卫重试环。
- **XState v5 真实沙盒仿真推演** — 基于 MIT 协议的 **XState v5** 引擎，画布底部提供交互式引导 HUD，支持 **一键演示主流程（Auto-Play）**、点击高亮连线直接触发、动态拨动 Guard 开关与实时 Action 执行日志。
- **无限本地历史快照 & 多语言骨架导出** — 每次保存与 AI 更新自动归档快照、支持可视化 Diff 对比与一键回滚、顶部一键「同步给 AI（Diff + JSON）」、高清 SVG 导出以及 **TypeScript (XState v5) / Rust / Go** 状态机代码骨架一键生成。
- **三语原生支持（简体中文 / 廣東話 粵語 / English）** — 顶部一键切换并自动记忆偏好，内置暗黑/浅色双主题。

---

## 挂载到常用 AI 工具（MCP）

从 [GitHub Releases](https://github.com/lyuns/logicforge/releases/latest) 下载对应平台的 `logicforge` 二进制文件（或本地执行 `npm run mcp:build` 编译），即可接入所有主流 MCP 客户端：

### 1. OpenAI Codex CLI
```bash
codex mcp add logicforge -- logicforge mcp
```
或写入 `~/.codex/config.toml`：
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

### 3. Claude Desktop / Cursor / Windsurf
写入 `claude_desktop_config.json`、`~/.cursor/mcp.json` 或 `~/.codeium/windsurf/mcp_config.json`：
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

---

## 本地开发

```bash
npm install
npm run dev          # 启动浏览器工作台 (http://localhost:5173)
npm run tauri:dev    # 启动 Tauri 2.0 原生桌面端
npm run mcp:build    # 编译独立 `logicforge` CLI 与 MCP Server
cargo test --workspace
```

---

## 开源协议与致谢

- 本项目遵循 [Apache-2.0 协议](LICENSE) 完全开源，零付费墙。
- 核心状态机沙盒仿真引擎基于 MIT 协议的 [XState v5](https://github.com/statelyai/xstate) 构建。
- 如果 LogicForge 帮你理顺了复杂业务闭环或提前避开了线上状态机 Bug，欢迎点个 **Star ⭐** 支持，也欢迎分享给身边的工程师朋友或提交 PR！

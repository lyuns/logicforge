import {
  ArrowRight,
  Bot,
  Cpu,
  Download,
  ExternalLink,
  GitBranch,
  History,
  Layers,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { BRAND } from '../lib/brand';
import { PRESET_TEMPLATES, type PresetTemplate } from '../lib/templates';
import type { RuntimeMode } from '../lib/environment';

interface OverviewViewProps {
  mode: RuntimeMode;
  onEnterStudio: () => void;
  onLaunchTemplate: (tpl: PresetTemplate) => void;
  onOpenMcpSetup: () => void;
}

export function OverviewView({
  mode,
  onEnterStudio,
  onLaunchTemplate,
  onOpenMcpSetup,
}: OverviewViewProps) {
  const features = [
    {
      icon: <Bot className="h-4.5 w-4.5 text-cyan-500" />,
      title: '原生 Rust MCP Server 多工具联动',
      desc: '一条 `logicforge mcp` 命令直连 Codex CLI、Claude Code、Claude Desktop、Cursor 与 Windsurf；AI 修改本地状态机后，桌面端毫秒级热更新。',
    },
    {
      icon: <ShieldCheck className="h-4.5 w-4.5 text-emerald-500" />,
      title: '图拓扑静态体检引擎',
      desc: '基于 BFS 可达性与 Tarjan 强连通分量，自动揪出孤岛状态、死胡同、异步缺 ERROR/TIMEOUT 兜底及无守卫重试死循环。',
    },
    {
      icon: <Play className="h-4.5 w-4.5 text-indigo-500" />,
      title: 'XState v5 真实沙盒仿真',
      desc: '基于 MIT 协议的 XState v5 Actor 实时运行状态机，支持动态拨动 Guard 守卫开关、手动快进延迟超时与追踪 Action 日志。',
    },
    {
      icon: <History className="h-4.5 w-4.5 text-amber-500" />,
      title: '无限本地快照 & Diff 反馈',
      desc: '每次保存与 Claude 修改自动归档快照，支持可视化 Diff 对比、一键回滚，以及一键复制修改 Diff 与最终 JSON 反馈给 Claude。',
    },
    {
      icon: <Layers className="h-4.5 w-4.5 text-violet-500" />,
      title: 'ELK 自动排版 + 多语言骨架导出',
      desc: '精细处理多分支并行边与自循环弧线，内置高清矢量 SVG 导出及 TypeScript / Rust / Go 状态机代码骨架一键生成。',
    },
    {
      icon: <Cpu className="h-4.5 w-4.5 text-rose-500" />,
      title: 'Local-First + fs2 跨进程文件锁',
      desc: '零外部数据库，纯 JSON 存放在 ~/.logicforge/ideas（支持 LOGICFORGE_DATA_DIR 自定义），fs2 文件锁保障并发零损坏。',
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 px-6 py-10 dark:bg-slate-950">
      <div className="mx-auto max-w-5xl">
        {/* Hero */}
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/60">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
            <GitBranch className="h-3.5 w-3.5" />
            Apache-2.0 Open Source · Tauri 2.0 + Rust MCP + XState v5
          </div>

          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            {BRAND.name}
          </h1>
          <p className="mt-2 font-mono text-sm font-medium text-cyan-600 dark:text-cyan-400">
            {BRAND.tagline}
          </p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            把 AI 生成的模糊架构想法锻造为可体检、可仿真、可与本机 Codex / Claude / Cursor 等 MCP Agent 实时协作的确定性状态机闭环。
            当前运行在{' '}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
              {mode === 'tauri' ? 'Tauri 2.0 原生桌面模式' : 'GitHub Pages 浏览器满血体验模式'}
            </span>
            ，全量功能永久免费开源。
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onEnterStudio}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
            >
              进入可视化工作台
              <ArrowRight className="h-4 w-4" />
            </button>

            <a
              href={BRAND.githubReleasesUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-cyan-500 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-cyan-500 dark:hover:text-cyan-300"
            >
              <Download className="h-4 w-4 text-cyan-500" />
              Download Desktop App (for Local MCP)
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>

            <button
              type="button"
              onClick={onOpenMcpSetup}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Terminal className="h-4 w-4" />
              AI 工具 MCP 挂载配置（Codex / Claude / Cursor）
            </button>

            <a
              href={BRAND.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              GitHub Repo
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>
          </div>
        </div>

        {/* Interactive Preset Engineering Templates */}
        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              开箱即用的 3 个复杂工程状态机模板（点击立即在画布仿真）
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {PRESET_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onLaunchTemplate(tpl)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-cyan-500/60 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-cyan-500/50"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-cyan-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                      {tpl.badge}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {Object.keys(tpl.machine.states).length} states
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-semibold text-slate-900 group-hover:text-cyan-600 dark:text-white dark:group-hover:text-cyan-400">
                    {tpl.title}
                  </h3>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {tpl.machine.description}
                  </p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400">
                  打开并仿真推演
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Core Architecture Highlights */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div
              key={f.title}
              className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-slate-900/50"
            >
              <div className="mb-2.5 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/90">
                {f.icon}
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {f.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {f.desc}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

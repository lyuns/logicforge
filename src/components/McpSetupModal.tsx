import { useState } from 'react';
import { Check, Copy, Terminal, X } from 'lucide-react';
import { BRAND } from '../lib/brand';
import type { WorkspaceInfo } from '../types';

interface McpSetupModalProps {
  open: boolean;
  onClose: () => void;
  workspaceInfo: WorkspaceInfo | null;
}

export function McpSetupModal({ open, onClose, workspaceInfo }: McpSetupModalProps) {
  const [copiedDesktop, setCopiedDesktop] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);

  if (!open) return null;

  const binPath = workspaceInfo?.mcpBinaryHint ?? 'logicforge';
  const isBrowserPlaceholder =
    !workspaceInfo?.ideasDir || workspaceInfo.ideasDir.includes('浏览器');
  const dataDir = isBrowserPlaceholder ? BRAND.defaultDataDir : workspaceInfo.ideasDir;

  const claudeDesktopJson = JSON.stringify(
    {
      mcpServers: {
        logicforge: {
          command: binPath,
          args: ['mcp'],
          env: {
            LOGICFORGE_DATA_DIR: dataDir,
          },
        },
      },
    },
    null,
    2,
  );

  const claudeCodeCmd = `claude mcp add logicforge -- ${binPath} mcp`;

  const copyText = async (text: string, which: 'desktop' | 'code') => {
    await navigator.clipboard.writeText(text);
    if (which === 'desktop') {
      setCopiedDesktop(true);
      setTimeout(() => setCopiedDesktop(false), 1800);
    } else {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-600 dark:text-cyan-400">
              <Terminal className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                LogicForge MCP 本地挂载指南
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                默认共享数据目录 <code className="font-mono">{BRAND.defaultDataDir}</code>（可通过{' '}
                <code className="font-mono">{BRAND.envDataDirVar}</code> 覆盖），Claude 修改后桌面画布毫秒级热更新
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Claude Desktop */}
        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              1. Claude Desktop (<code className="font-mono">claude_desktop_config.json</code>)
            </span>
            <button
              type="button"
              onClick={() => void copyText(claudeDesktopJson, 'desktop')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {copiedDesktop ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              {copiedDesktop ? '已复制' : '复制 JSON'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11.5px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-cyan-300">
            <code>{claudeDesktopJson}</code>
          </pre>
        </div>

        {/* Claude Code CLI */}
        <div className="mt-4">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              2. Claude Code CLI 一键挂载命令
            </span>
            <button
              type="button"
              onClick={() => void copyText(claudeCodeCmd, 'code')}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {copiedCode ? <Check className="h-3 w-3 text-emerald-500" /> : <Copy className="h-3 w-3" />}
              {copiedCode ? '已复制' : '复制命令'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11.5px] text-slate-800 dark:border-slate-800 dark:bg-slate-950 dark:text-emerald-300">
            <code>{claudeCodeCmd}</code>
          </pre>
        </div>

        <div className="mt-4 rounded-xl bg-slate-100/80 px-3.5 py-2.5 text-[11px] text-slate-600 dark:bg-slate-950/70 dark:text-slate-400">
          内置暴露 5 个标准 MCP Tools：
          <span className="ml-1 font-mono text-slate-800 dark:text-slate-200">
            list_ideas · get_idea · create_idea · update_idea_machine · analyze_machine_health
          </span>
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Check, Copy, Terminal, X } from 'lucide-react';
import { BRAND } from '../lib/brand';
import { useI18n } from '../lib/i18n';
import type { WorkspaceInfo } from '../types';

type McpClientTab = 'codex' | 'claude-code' | 'claude-desktop' | 'cursor' | 'vscode';

interface McpSetupModalProps {
  open: boolean;
  onClose: () => void;
  workspaceInfo: WorkspaceInfo | null;
}

export function McpSetupModal({ open, onClose, workspaceInfo }: McpSetupModalProps) {
  const { t } = useI18n();
  const [activeClient, setActiveClient] = useState<McpClientTab>('codex');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  if (!open) return null;

  const binPath = workspaceInfo?.mcpBinaryHint ?? 'logicforge';
  const isBrowserPlaceholder =
    !workspaceInfo?.ideasDir || workspaceInfo.ideasDir.includes('浏览器');
  const dataDir = isBrowserPlaceholder ? BRAND.defaultDataDir : workspaceInfo.ideasDir;

  const copyText = async (key: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((curr) => (curr === key ? null : curr)), 1800);
  };

  // 1. OpenAI Codex CLI
  const codexCliCmd = `codex mcp add logicforge -- ${binPath} mcp`;
  const codexToml = `[mcp_servers.logicforge]
command = "${binPath}"
args = ["mcp"]

[mcp_servers.logicforge.env]
LOGICFORGE_DATA_DIR = "${dataDir}"`;

  // 2. Claude Code CLI
  const claudeCodeCmd = `claude mcp add logicforge -- ${binPath} mcp`;
  const claudeCodeWithEnv = `claude mcp add logicforge -e LOGICFORGE_DATA_DIR="${dataDir}" -- ${binPath} mcp`;

  // 3. Claude Desktop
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

  // 4. Cursor (.cursor/mcp.json or ~/.cursor/mcp.json)
  const cursorJson = JSON.stringify(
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

  // 5. VS Code (.vscode/mcp.json) & Windsurf
  const vscodeJson = JSON.stringify(
    {
      servers: {
        logicforge: {
          type: 'stdio',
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

  const clientTabs: Array<{ id: McpClientTab; label: string }> = [
    { id: 'codex', label: 'Codex CLI' },
    { id: 'claude-code', label: 'Claude Code' },
    { id: 'claude-desktop', label: 'Claude Desktop' },
    { id: 'cursor', label: 'Cursor' },
    { id: 'vscode', label: 'VS Code / Windsurf' },
  ];

  const renderBlock = (
    key: string,
    title: string,
    subtitle: string,
    code: string,
    accentClass: string,
  ) => (
    <div className="mt-4">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <div>
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">{title}</span>
          {subtitle && (
            <span className="ml-2 font-mono text-[10.5px] text-slate-400">{subtitle}</span>
          )}
        </div>
        <button
          type="button"
          onClick={() => void copyText(key, code)}
          className="inline-flex shrink-0 items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
        >
          {copiedKey === key ? (
            <Check className="h-3 w-3 text-emerald-500" />
          ) : (
            <Copy className="h-3 w-3" />
          )}
          {copiedKey === key ? t.copiedBtn : t.copyBtn}
        </button>
      </div>
      <pre
        className={`overflow-x-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11.5px] dark:border-slate-800 dark:bg-slate-950 ${accentClass}`}
      >
        <code>{code}</code>
      </pre>
    </div>
  );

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
                {t.mcpModalTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.mcpModalSubtitle}{' '}
                <code className="font-mono">{BRAND.defaultDataDir}</code>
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

        {/* Client Selector Tabs */}
        <div className="mt-4 flex flex-wrap gap-1.5 rounded-xl border border-slate-200 bg-slate-100/80 p-1 dark:border-slate-800 dark:bg-slate-950">
          {clientTabs.map((tab) => {
            const active = activeClient === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveClient(tab.id)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {/* Tab Contents */}
        {activeClient === 'codex' && (
          <>
            {renderBlock(
              'codex-cli',
              t.mcpCodexCliTitle,
              t.mcpCodexCliSub,
              codexCliCmd,
              'text-emerald-700 dark:text-emerald-300',
            )}
            {renderBlock(
              'codex-toml',
              t.mcpCodexTomlTitle,
              '~/.codex/config.toml',
              codexToml,
              'text-slate-800 dark:text-cyan-300',
            )}
          </>
        )}

        {activeClient === 'claude-code' && (
          <>
            {renderBlock(
              'cc-default',
              t.mcpCcDefaultTitle,
              t.mcpCcDefaultSub,
              claudeCodeCmd,
              'text-emerald-700 dark:text-emerald-300',
            )}
            {renderBlock(
              'cc-custom',
              t.mcpCcCustomTitle,
              t.mcpCcCustomSub,
              claudeCodeWithEnv,
              'text-slate-800 dark:text-cyan-300',
            )}
          </>
        )}

        {activeClient === 'claude-desktop' &&
          renderBlock(
            'cd-json',
            t.mcpClaudeDesktopTitle,
            'claude_desktop_config.json',
            claudeDesktopJson,
            'text-slate-800 dark:text-cyan-300',
          )}

        {activeClient === 'cursor' &&
          renderBlock(
            'cursor-json',
            t.mcpCursorTitle,
            t.mcpCursorSub,
            cursorJson,
            'text-slate-800 dark:text-cyan-300',
          )}

        {activeClient === 'vscode' && (
          <>
            {renderBlock(
              'vscode-json',
              t.mcpVscodeTitle,
              '.vscode/mcp.json',
              vscodeJson,
              'text-slate-800 dark:text-cyan-300',
            )}
            {renderBlock(
              'windsurf-json',
              t.mcpWindsurfTitle,
              '~/.codeium/windsurf/mcp_config.json',
              cursorJson,
              'text-slate-800 dark:text-indigo-300',
            )}
          </>
        )}

        <div className="mt-4 rounded-xl bg-slate-100/80 px-3.5 py-2.5 text-[11px] leading-relaxed text-slate-600 dark:bg-slate-950/70 dark:text-slate-400">
          <div>
            {t.mcpToolsSummaryLabel}
            <span className="ml-1 font-mono text-slate-800 dark:text-slate-200">
              list_ideas · get_idea · create_idea · update_idea_machine · analyze_machine_health · list_pending_questions · answer_node_question
            </span>
          </div>
          <div className="mt-1 text-[10.5px] text-slate-500">{t.mcpPathTip}</div>
        </div>
      </div>
    </div>
  );
}

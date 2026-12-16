import { useState } from 'react';
import { BookOpen, Check, Copy, Sparkles, Terminal, X } from 'lucide-react';
import type { WorkspaceInfo } from '../types';
import { useI18n } from '../lib/i18n';

interface PromptGuideModalProps {
  open: boolean;
  onClose: () => void;
  onOpenMcpSetup: () => void;
  workspaceInfo: WorkspaceInfo | null;
}

export function PromptGuideModal({
  open,
  onClose,
  onOpenMcpSetup,
  workspaceInfo,
}: PromptGuideModalProps) {
  const { t } = useI18n();
  const [copiedId, setCopiedId] = useState<string | null>(null);

  if (!open) return null;

  const dataDir = workspaceInfo?.ideasDir ?? '~/.logicforge/ideas';

  const copyPrompt = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => {
      setCopiedId((curr) => (curr === id ? null : curr));
    }, 2200);
  };

  const quickConnectPrompt = t.guideQuickConnectPrompt(dataDir);
  const scenarioPrompts = t.guideScenarioPrompts(dataDir);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Modal Header */}
        <div className="flex items-start justify-between border-b border-slate-200/80 px-6 py-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 text-cyan-600 dark:text-cyan-400">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                {t.guideModalTitle}
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {t.guideModalSubtitle}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Supported AI Tools Ribbon */}
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="font-medium text-slate-500 dark:text-slate-400">
              {t.guideSupportedToolsLabel}
            </span>
            {['Codex CLI', 'Claude Code', 'Claude Desktop', 'Cursor', 'VS Code', 'Windsurf'].map(
              (tool) => (
                <span
                  key={tool}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 font-mono text-[10.5px] font-medium text-slate-700 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-200"
                >
                  {tool}
                </span>
              ),
            )}
          </div>

          {/* Primary Featured Card: 1-Click Auto-Connect Prompt */}
          <div className="rounded-xl border border-cyan-500/40 bg-gradient-to-br from-cyan-500/[0.08] via-indigo-500/[0.04] to-transparent p-4 dark:border-cyan-500/35 dark:from-cyan-500/12 dark:via-indigo-500/8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-cyan-700 dark:text-cyan-300">
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>{t.guideQuickConnectTitle}</span>
                </div>
                <p className="mt-0.5 text-[11.5px] text-slate-600 dark:text-slate-300">
                  {t.guideQuickConnectDesc}
                </p>
              </div>

              <button
                type="button"
                onClick={() => void copyPrompt('quick-connect', quickConnectPrompt)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white shadow-xs transition hover:bg-cyan-500"
              >
                {copiedId === 'quick-connect' ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedId === 'quick-connect' ? t.guideCopiedBtn : t.guideCopyPrimaryBtn}
              </button>
            </div>

            <pre className="mt-3 max-h-44 overflow-y-auto whitespace-pre-wrap break-words rounded-lg border border-slate-200/90 bg-white/95 p-3 font-mono text-[11.5px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-950/90 dark:text-slate-200">
              {quickConnectPrompt}
            </pre>
          </div>

          {/* Everyday Scenario Prompts */}
          <div>
            <h3 className="mb-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
              {t.guideScenariosHeading}
            </h3>
            <div className="grid grid-cols-1 gap-2.5">
              {scenarioPrompts.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 transition hover:border-slate-300 dark:border-slate-800 dark:bg-slate-950/60 dark:hover:border-slate-700"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        {item.title}
                      </div>
                      <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                        MCP: {item.tools}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyPrompt(item.id, item.prompt)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      {copiedId === item.id ? (
                        <Check className="h-3 w-3 text-emerald-500" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      {copiedId === item.id ? t.copiedBtn : t.copyBtn}
                    </button>
                  </div>
                  <p className="mt-2 whitespace-pre-wrap rounded-lg border border-slate-200/70 bg-white px-2.5 py-2 font-mono text-[11px] leading-relaxed text-slate-700 dark:border-slate-800/80 dark:bg-slate-900/90 dark:text-slate-300">
                    {item.prompt}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/80 bg-slate-50/70 px-6 py-3 dark:border-slate-800 dark:bg-slate-950/70">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenMcpSetup();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 dark:hover:text-white"
          >
            <Terminal className="h-3.5 w-3.5 text-cyan-500" />
            {t.guideOpenManualConfigBtn}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
          >
            {t.guideStartUsingBtn}
          </button>
        </div>
      </div>
    </div>
  );
}

import { useEffect, useMemo, useState } from 'react';
import Editor from '@monaco-editor/react';
import {
  Check,
  Clock,
  Code2,
  Copy,
  Download,
  FileCode,
  GitCompare,
  History,
  PanelRightClose,
  PanelRightOpen,
  Play,
  RotateCcw,
  Save,
  Shield,
  Terminal,
  Undo2,
} from 'lucide-react';
import type {
  IdeaDocument,
  IdeaSnapshotMeta,
  StateMachineConfig,
  ThemeMode,
} from '../types';
import { computeMachineDiff, formatClaudeFeedbackMarkdown } from '../lib/diff';
import { generateCodeSkeleton, type CodegenLanguage } from '../lib/codegen';
import { useI18n } from '../lib/i18n';
import { extractGuardNames, type AvailableEvent, type SimLogEntry } from '../lib/simulator';

export type RightTab = 'json' | 'simulate' | 'history' | 'codegen';

interface RightPanelProps {
  theme: ThemeMode;
  collapsed: boolean;
  onToggleCollapse: () => void;
  activeTab: RightTab;
  onChangeTab: (tab: RightTab) => void;
  idea: IdeaDocument;
  baselineMachine: StateMachineConfig;
  machine: StateMachineConfig;
  onChangeMachine: (next: StateMachineConfig) => void;
  // XState v5 Simulator props
  simState: string;
  simDone: boolean;
  simError: string | null;
  simEvents: AvailableEvent[];
  simGuardValues: Record<string, boolean>;
  simLogs: SimLogEntry[];
  simCanStepBack: boolean;
  onSimToggleGuard: (guard: string, val: boolean) => void;
  onSimSendEvent: (rawEvent: string, displayLabel?: string) => void;
  onSimStepBack: () => void;
  onSimReset: () => void;
  // Snapshots props
  snapshots: IdeaSnapshotMeta[];
  onCreateSnapshot: (reason: string) => Promise<void>;
  onCompareSnapshot: (snapshotId: string) => Promise<StateMachineConfig | null>;
  onRestoreSnapshot: (snapshotId: string) => Promise<void>;
}

export function RightPanel({
  theme,
  collapsed,
  onToggleCollapse,
  activeTab,
  onChangeTab,
  idea,
  baselineMachine,
  machine,
  onChangeMachine,
  simState,
  simDone,
  simError,
  simEvents,
  simGuardValues,
  simLogs,
  simCanStepBack,
  onSimToggleGuard,
  onSimSendEvent,
  onSimStepBack,
  onSimReset,
  snapshots,
  onCreateSnapshot,
  onCompareSnapshot,
  onRestoreSnapshot,
}: RightPanelProps) {
  const { t } = useI18n();
  const [jsonDraft, setJsonDraft] = useState(() => JSON.stringify(machine, null, 2));
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [copiedDiff, setCopiedDiff] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [codegenLang, setCodegenLang] = useState<CodegenLanguage>('typescript-xstate');
  const [snapReason, setSnapReason] = useState('');
  const [comparingSnapId, setComparingSnapId] = useState<string | null>(null);
  const [compareBaseline, setCompareBaseline] = useState<StateMachineConfig | null>(null);

  // Sync Monaco editor whenever machine changes from Canvas / Undo / MCP hot-reload
  const serializedMachine = useMemo(() => JSON.stringify(machine, null, 2), [machine]);
  useEffect(() => {
    setJsonDraft((prev) => (prev === serializedMachine ? prev : serializedMachine));
    setJsonError(null);
  }, [serializedMachine]);

  const handleMonacoChange = (value: string | undefined) => {
    const text = value ?? '';
    setJsonDraft(text);
    try {
      const parsed = JSON.parse(text) as StateMachineConfig;
      if (!parsed || typeof parsed !== 'object' || !parsed.id || !parsed.initial || !parsed.states) {
        setJsonError(t.jsonSchemaError);
        return;
      }
      setJsonError(null);
      if (JSON.stringify(parsed, null, 2) !== serializedMachine) {
        onChangeMachine(parsed);
      }
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : t.jsonSyntaxError);
    }
  };

  const effectiveBaseline = compareBaseline ?? baselineMachine;
  const diffs = useMemo(
    () => computeMachineDiff(effectiveBaseline, machine),
    [effectiveBaseline, machine],
  );
  const guardNames = useMemo(() => extractGuardNames(machine), [machine]);
  const generatedCode = useMemo(
    () => generateCodeSkeleton(machine, codegenLang),
    [machine, codegenLang],
  );

  const handleCopyClaudeDiff = async () => {
    const md = formatClaudeFeedbackMarkdown(idea, effectiveBaseline, machine, {
      header: t.diffMdHeader,
      sectionDiff: t.diffMdSectionDiff,
      sectionAiPrompts: t.diffMdSectionAiPrompts,
      sectionJson: t.diffMdSectionJson,
      noChanges: t.diffMdNoChanges,
    });
    await navigator.clipboard.writeText(md);
    setCopiedDiff(true);
    setTimeout(() => setCopiedDiff(false), 2000);
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(generatedCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  const handleDownloadCode = () => {
    const ext =
      codegenLang === 'typescript-xstate' ? 'ts' : codegenLang === 'rust-enum' ? 'rs' : 'go';
    const blob = new Blob([generatedCode], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${machine.id || 'machine'}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSelectCompareSnapshot = async (snapshotId: string) => {
    if (comparingSnapId === snapshotId) {
      setComparingSnapId(null);
      setCompareBaseline(null);
      return;
    }
    const snapMachine = await onCompareSnapshot(snapshotId);
    if (snapMachine) {
      setComparingSnapId(snapshotId);
      setCompareBaseline(snapMachine);
    }
  };

  const tabs: Array<{ id: RightTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'json', label: t.tabJson, icon: <FileCode className="h-3.5 w-3.5" /> },
    { id: 'simulate', label: t.tabSimulate, icon: <Play className="h-3.5 w-3.5" /> },
    {
      id: 'history',
      label: t.tabHistory,
      icon: <History className="h-3.5 w-3.5" />,
      badge: diffs.length > 0 ? diffs.length : undefined,
    },
    { id: 'codegen', label: t.tabCodegen, icon: <Code2 className="h-3.5 w-3.5" /> },
  ];

  if (collapsed) {
    return (
      <aside className="flex h-full w-11 shrink-0 flex-col items-center gap-1.5 border-l border-slate-200 bg-white py-2.5 transition-all dark:border-slate-800/80 dark:bg-slate-950">
        <button
          type="button"
          onClick={onToggleCollapse}
          title={`${t.toggleRightPanelExpand} (Cmd/Ctrl+J)`}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <PanelRightOpen className="h-4 w-4" />
        </button>

        <div className="my-1 h-px w-5 bg-slate-200 dark:bg-slate-800" />

        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                onChangeTab(tab.id);
                onToggleCollapse();
              }}
              title={tab.label}
              className={`relative flex h-8 w-8 items-center justify-center rounded-lg transition ${
                active
                  ? 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400'
                  : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white'
              }`}
            >
              {tab.icon}
              {tab.badge !== undefined && (
                <span className="absolute -right-0.5 -top-0.5 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-cyan-500 px-0.5 font-mono text-[9px] font-bold text-slate-950">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-[368px] shrink-0 flex-col border-l border-slate-200 bg-white transition-all dark:border-slate-800/80 dark:bg-slate-950">
      {/* Tab bar + Claude Desktop style collapse button */}
      <div className="flex items-center justify-between border-b border-slate-200 px-2 pt-1.5 dark:border-slate-800/80">
        <div className="flex items-center">
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`relative flex items-center gap-1.5 rounded-t-lg px-2.5 py-2 text-xs font-medium transition ${
                  active
                    ? 'text-cyan-600 dark:text-cyan-400'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span className="rounded-full bg-cyan-500/15 px-1.5 py-0.2 font-mono text-[10px] text-cyan-600 dark:text-cyan-400">
                    {tab.badge}
                  </span>
                )}
                {active && (
                  <span className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-cyan-500" />
                )}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleCollapse}
          title={`${t.toggleRightPanelCollapse} (Cmd/Ctrl+J)`}
          className="mb-1 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-800 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <PanelRightClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Tab 1: Monaco Live Bidirectional JSON Editor */}
      {activeTab === 'json' && (
        <div className="flex flex-1 flex-col overflow-hidden">
          {jsonError && (
            <div className="border-b border-rose-500/30 bg-rose-500/10 px-3 py-1.5 font-mono text-[11px] text-rose-600 dark:text-rose-300">
              {jsonError}
            </div>
          )}
          <div className="flex-1">
            <Editor
              height="100%"
              defaultLanguage="json"
              theme={theme === 'dark' ? 'vs-dark' : 'light'}
              value={jsonDraft}
              onChange={handleMonacoChange}
              options={{
                minimap: { enabled: false },
                fontSize: 12,
                lineHeight: 20,
                tabSize: 2,
                wordWrap: 'on',
                scrollBeyondLastLine: false,
                smoothScrolling: true,
                formatOnPaste: true,
                padding: { top: 10 },
              }}
            />
          </div>
        </div>
      )}

      {/* Tab 2: Real XState v5 Sandbox Simulator */}
      {activeTab === 'simulate' && (
        <div className="flex flex-1 flex-col overflow-y-auto p-3.5">
          <div className="mb-3 rounded-lg border border-slate-200/80 bg-slate-50/90 px-2.5 py-2 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
            {t.simRightPanelBoundaryHint}
          </div>

          <div className="flex items-start justify-between gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/8 p-3">
            <div className="min-w-0 flex-1">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {t.simLiveStateHeading}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-2 font-mono text-base font-bold text-slate-900 dark:text-white">
                <span className="break-all">{simState}</span>
                {simDone && (
                  <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    FINAL
                  </span>
                )}
              </div>
              {machine.states[simState]?.description && (
                <p className="mt-1.5 whitespace-pre-wrap break-words text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                  {machine.states[simState]?.description}
                </p>
              )}
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={!simCanStepBack}
                onClick={onSimStepBack}
                title={t.simStepBackTooltip}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onSimReset}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                {t.simReset}
              </button>
            </div>
          </div>

          {simError && (
            <div className="mt-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-600 dark:text-rose-300">
              {simError}
            </div>
          )}

          {/* Guard Toggles */}
          {guardNames.length > 0 && (
            <div className="mt-4">
              <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                <Shield className="h-3.5 w-3.5 text-amber-500" />
                {t.simGuardsHeading}
              </div>
              <div className="grid grid-cols-1 gap-1.5">
                {guardNames.map((g) => {
                  const enabled = simGuardValues[g] ?? true;
                  return (
                    <label
                      key={g}
                      className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      <span className="font-mono text-slate-700 dark:text-slate-200">{g}</span>
                      <button
                        type="button"
                        onClick={() => onSimToggleGuard(g, !enabled)}
                        className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                          enabled
                            ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                            : 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                        }`}
                      >
                        {enabled ? 'true' : 'false'}
                      </button>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          {/* Triggerable Events */}
          <div className="mt-4">
            <div className="mb-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              {t.simTriggerEventsHeading}
            </div>
            {simEvents.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 p-3 text-center text-xs text-slate-400 dark:border-slate-800">
                {simDone ? t.simNoEventsDone : t.simNoEventsIdle}
              </div>
            ) : (
              <div className="space-y-1.5">
                {simEvents.map((ev) => {
                  const activeBranch = ev.targets.find((t) => t.guardSatisfied);
                  const blocked = !activeBranch;
                  const rawTrigger =
                    ev.kind === 'after' ? `__AFTER_${ev.event}` : ev.event;
                  const display = ev.kind === 'after' ? `⏱ after ${ev.event}ms` : ev.event;

                  return (
                    <button
                      key={`${ev.kind}-${ev.event}`}
                      type="button"
                      disabled={blocked}
                      onClick={() => onSimSendEvent(rawTrigger, display)}
                      className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left transition ${
                        blocked
                          ? 'cursor-not-allowed border-slate-200 bg-slate-100 opacity-50 dark:border-slate-800 dark:bg-slate-900/40'
                          : 'border-slate-200 bg-white hover:border-cyan-500 hover:bg-cyan-50/40 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-cyan-500/60 dark:hover:bg-slate-800/80'
                      }`}
                    >
                      <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {display}
                      </span>
                      <span className="font-mono text-[11px] text-cyan-600 dark:text-cyan-400">
                        {activeBranch ? `→ ${activeBranch.target}` : t.simGuardBlocked}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transition & Action Execution Log */}
          <div className="mt-5 flex-1">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <Terminal className="h-3.5 w-3.5 text-cyan-500" />
              {t.simLogsHeading(simLogs.length)}
            </div>
            {simLogs.length === 0 ? (
              <p className="text-xs text-slate-400">{t.simLogsEmpty}</p>
            ) : (
              <div className="space-y-1.5 font-mono text-[11px]">
                {simLogs.map((log) => (
                  <div
                    key={log.step}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="flex items-center justify-between text-slate-500">
                      <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                        #{log.step} {log.event}
                      </span>
                      <span className="text-[10px]">{log.timestamp}</span>
                    </div>
                    <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                      {log.from} → {log.to}
                    </div>
                    {log.actions.length > 0 && (
                      <div className="mt-1 text-[10px] text-indigo-600 dark:text-indigo-400">
                        actions: {log.actions.join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 3: Local History Timeline & Visual Diff + Claude Export */}
      {activeTab === 'history' && (
        <div className="flex flex-1 flex-col overflow-y-auto p-3.5">
          {/* Copy Diff & JSON to Claude */}
          <div className="rounded-xl border border-cyan-500/30 bg-cyan-500/8 p-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
                <GitCompare className="h-3.5 w-3.5 text-cyan-500" />
                {comparingSnapId ? t.diffCompareSnapshot : t.diffCompareBaseline}
              </div>
              {comparingSnapId && (
                <button
                  type="button"
                  onClick={() => {
                    setComparingSnapId(null);
                    setCompareBaseline(null);
                  }}
                  className="text-[11px] text-cyan-600 hover:underline dark:text-cyan-400"
                >
                  {t.diffBackToBaseline}
                </button>
              )}
            </div>

            <div className="mt-2 max-h-40 space-y-1 overflow-y-auto text-[11px]">
              {diffs.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400">{t.diffNone}</p>
              ) : (
                diffs.map((d, idx) => (
                  <div
                    key={`${d.path}-${idx}`}
                    className={`rounded px-2 py-1 font-mono ${
                      d.kind === 'added'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : d.kind === 'removed'
                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <span className="mr-1 font-bold">
                      {d.kind === 'added' ? '+' : d.kind === 'removed' ? '-' : '~'}
                    </span>
                    {d.detail}
                  </div>
                ))
              )}
            </div>

            <button
              type="button"
              onClick={() => void handleCopyClaudeDiff()}
              className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg bg-slate-900 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
            >
              {copiedDiff ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  {t.diffCopiedBtn}
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  {t.diffCopyBtn}
                </>
              )}
            </button>
          </div>

          {/* Manual snapshot creation */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void onCreateSnapshot(snapReason.trim() || 'manual-checkpoint').then(() =>
                setSnapReason(''),
              );
            }}
            className="mt-4 flex gap-1.5"
          >
            <input
              type="text"
              value={snapReason}
              onChange={(e) => setSnapReason(e.target.value)}
              placeholder={t.snapPlaceholder}
              className="min-w-0 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs outline-none focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-900"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Save className="h-3.5 w-3.5 text-cyan-500" />
              {t.snapCreateBtn}
            </button>
          </form>

          {/* Snapshot timeline */}
          <div className="mt-4">
            <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-indigo-500" />
                {t.snapTimelineHeading(snapshots.length)}
              </span>
            </div>
            {snapshots.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-xs text-slate-400 dark:border-slate-800">
                {t.snapEmpty}
              </p>
            ) : (
              <div className="space-y-2">
                {snapshots.map((snap) => {
                  const isComparing = comparingSnapId === snap.snapshotId;
                  return (
                    <div
                      key={snap.snapshotId}
                      className={`rounded-lg border p-2.5 text-xs transition ${
                        isComparing
                          ? 'border-cyan-500 bg-cyan-50/50 dark:bg-cyan-950/30'
                          : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/60'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                          {snap.reason}
                        </span>
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] text-emerald-700 dark:text-emerald-300">
                          {snap.healthScore}/100
                        </span>
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[10px] text-slate-500">
                        <span>{new Date(snap.capturedAt).toLocaleString()}</span>
                        <span className="font-mono">
                          {snap.stateCount} {t.sidebarStatesUnit} · {snap.lastModifiedBy}
                        </span>
                      </div>
                      <div className="mt-2 flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleSelectCompareSnapshot(snap.snapshotId)}
                          className="flex-1 rounded-md border border-slate-200 bg-white py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200 dark:hover:bg-slate-800"
                        >
                          {isComparing ? t.snapCancelCompareBtn : t.snapCompareBtn}
                        </button>
                        <button
                          type="button"
                          onClick={() => void onRestoreSnapshot(snap.snapshotId)}
                          className="flex-1 rounded-md bg-indigo-600 py-1 text-[11px] font-medium text-white hover:bg-indigo-500"
                        >
                          {t.snapRestoreBtn}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Tab 4: Multi-Language Code Skeleton Export (100% Built-in & Free) */}
      {activeTab === 'codegen' && (
        <div className="flex flex-1 flex-col overflow-hidden p-3.5">
          <div className="flex items-center justify-between gap-2">
            <select
              value={codegenLang}
              onChange={(e) => setCodegenLang(e.target.value as CodegenLanguage)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="typescript-xstate">TypeScript (XState v5)</option>
              <option value="rust-enum">Rust (Enum FSM)</option>
              <option value="go-fsm">Golang (Switch FSM)</option>
            </select>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleCopyCode()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                {copiedCode ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedCode ? t.copiedBtn : t.copyBtn}
              </button>
              <button
                type="button"
                onClick={handleDownloadCode}
                className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
              >
                <Download className="h-3.5 w-3.5" />
                {t.downloadBtn}
              </button>
            </div>
          </div>

          <pre className="mt-3 flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-[11.5px] leading-relaxed text-slate-800 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-200">
            <code>{generatedCode}</code>
          </pre>
        </div>
      )}
    </aside>
  );
}

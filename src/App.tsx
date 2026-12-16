import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Check,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  GitBranch,
  Info,
  LayoutDashboard,
  Moon,
  PanelLeft,
  PanelRight,
  Play,
  Redo2,
  Save,
  Sparkles,
  Sun,
  Terminal,
  Undo2,
  Wrench,
} from 'lucide-react';
import type {
  HealthReport,
  IdeaDocument,
  IdeaSnapshotMeta,
  IdeaSummary,
  StateMachineConfig,
  ThemeMode,
  WorkspaceInfo,
} from './types';
import { envAdapter } from './lib/environment';
import { computeMachineDiff, formatClaudeFeedbackMarkdown } from './lib/diff';
import { XStateSandbox, type AvailableEvent, type SimLogEntry } from './lib/simulator';
import type { PresetTemplate } from './lib/templates';
import { Sidebar } from './components/Sidebar';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { RightPanel, type RightTab } from './components/RightPanel';
import { BRAND } from './lib/brand';
import { LOCALE_OPTIONS, useI18n } from './lib/i18n';
import { OverviewView } from './components/OverviewView';
import { SupportModal } from './components/SupportModal';
import { McpSetupModal } from './components/McpSetupModal';
import { AboutModal } from './components/AboutModal';

const THEME_STORAGE_KEY = 'logicforge:theme';

function loadInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage read error
  }
  return 'dark';
}

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'mcp' | 'success' | 'error';
}

export function App() {
  const { locale, setLocale, t } = useI18n();
  const [theme, setTheme] = useState<ThemeMode>(loadInitialTheme);
  const [view, setView] = useState<'studio' | 'overview'>('studio');
  const [rightTab, setRightTab] = useState<RightTab>('json');
  const [workspaceInfo, setWorkspaceInfo] = useState<WorkspaceInfo | null>(null);

  const [ideas, setIdeas] = useState<IdeaSummary[]>([]);
  const [activeDoc, setActiveDoc] = useState<IdeaDocument | null>(null);
  const [baselineMachine, setBaselineMachine] = useState<StateMachineConfig | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [draftRawIdea, setDraftRawIdea] = useState('');
  const [draftMachine, setDraftMachine] = useState<StateMachineConfig | null>(null);
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [snapshots, setSnapshots] = useState<IdeaSnapshotMeta[]>([]);
  const [dirty, setDirty] = useState(false);

  // Undo / Redo history stacks for the active machine
  const [undoStack, setUndoStack] = useState<StateMachineConfig[]>([]);
  const [redoStack, setRedoStack] = useState<StateMachineConfig[]>([]);

  // Live XState v5 Sandbox state
  const sandboxRef = useRef<XStateSandbox | null>(null);
  const [simState, setSimState] = useState('');
  const [simDone, setSimDone] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simEvents, setSimEvents] = useState<AvailableEvent[]>([]);
  const [simGuardValues, setSimGuardValues] = useState<Record<string, boolean>>({});
  const [simVisited, setSimVisited] = useState<Set<string>>(new Set());
  const [simLogs, setSimLogs] = useState<SimLogEntry[]>([]);

  // Modals & Toast notifications
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [supportOpen, setSupportOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [mcpPulse, setMcpPulse] = useState(false);
  const [copiedAiSync, setCopiedAiSync] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeDoc?.id ?? null;

  const showToast = useCallback((text: string, tone: ToastMessage['tone'] = 'info') => {
    const id = Date.now();
    setToast({ id, text, tone });
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr));
    }, 3400);
  }, []);

  // Apply Dark/Light theme class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage error
    }
  }, [theme]);

  // Sync XState v5 Sandbox from current draftMachine
  const syncSandboxUI = useCallback((sb: XStateSandbox) => {
    setSimState(sb.currentState);
    setSimDone(sb.isDone);
    setSimError(sb.error);
    setSimEvents(sb.getAvailableEvents());
    setSimGuardValues(sb.getGuardValues());
    setSimVisited(new Set(sb.visitedStates));
    setSimLogs([...sb.logs]);
  }, []);

  const rebuildSandbox = useCallback(
    (machine: StateMachineConfig, preserveGuards?: Record<string, boolean>) => {
      sandboxRef.current?.stop();
      const sb = new XStateSandbox(machine, preserveGuards);
      sandboxRef.current = sb;
      syncSandboxUI(sb);
    },
    [syncSandboxUI],
  );

  useEffect(() => {
    if (draftMachine) {
      rebuildSandbox(draftMachine, sandboxRef.current?.getGuardValues());
    }
    return () => {
      sandboxRef.current?.stop();
    };
  }, [draftMachine, rebuildSandbox]);

  const loadIdeaById = useCallback(async (id: string) => {
    const res = await envAdapter.getIdea(id);
    setActiveDoc(res.idea);
    setBaselineMachine(structuredClone(res.idea.machine));
    setDraftTitle(res.idea.title);
    setDraftRawIdea(res.idea.rawIdea);
    setDraftMachine(structuredClone(res.idea.machine));
    setHealth(res.health);
    setUndoStack([]);
    setRedoStack([]);
    setDirty(false);
    const snaps = await envAdapter.listSnapshots(id).catch(() => []);
    setSnapshots(snaps);
  }, []);

  const refreshList = useCallback(
    async (selectId?: string) => {
      const list = await envAdapter.listIdeas();
      setIdeas(list);
      const targetId = selectId ?? activeIdRef.current ?? list[0]?.id ?? null;
      if (targetId && list.some((i) => i.id === targetId)) {
        await loadIdeaById(targetId);
      } else if (list[0]) {
        await loadIdeaById(list[0].id);
      } else {
        setActiveDoc(null);
        setDraftMachine(null);
        setHealth(null);
      }
    },
    [loadIdeaById],
  );

  // Initial bootstrap + subscribe to Rust `notify` / cross-tab storage file changes
  useEffect(() => {
    void envAdapter.getWorkspaceInfo().then(setWorkspaceInfo).catch(() => undefined);
    void refreshList();

    let unlisten: (() => void) | undefined;
    void envAdapter
      .subscribeFileChanges((payload) => {
        if (payload.lastModifiedBy === 'claude-mcp') {
          setMcpPulse(true);
          setTimeout(() => setMcpPulse(false), 2600);
          showToast(t.toastMcpUpdated(payload.ideaId), 'mcp');
        }
        void envAdapter.listIdeas().then((list) => {
          setIdeas(list);
          if (payload.eventType === 'changed' && payload.ideaId) {
            // Auto-select newly created Claude idea or refresh active idea
            const isNewOrActive =
              payload.ideaId === activeIdRef.current ||
              payload.lastModifiedBy === 'claude-mcp';
            if (isNewOrActive) {
              void loadIdeaById(payload.ideaId);
            }
          } else if (
            payload.eventType === 'deleted' &&
            payload.ideaId === activeIdRef.current
          ) {
            if (list[0]) void loadIdeaById(list[0].id);
            else {
              setActiveDoc(null);
              setDraftMachine(null);
            }
          }
        });
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      unlisten?.();
    };
  }, [refreshList, loadIdeaById, showToast]);

  // Live static topology health analysis whenever draftMachine changes
  useEffect(() => {
    if (!draftMachine) return;
    let cancelled = false;
    void envAdapter.analyzeMachine(draftMachine).then((report) => {
      if (!cancelled) setHealth(report);
    });
    return () => {
      cancelled = true;
    };
  }, [draftMachine]);

  const handleMachineEdit = useCallback((next: StateMachineConfig) => {
    setDraftMachine((prev) => {
      if (prev) {
        setUndoStack((stack) => [...stack.slice(-39), structuredClone(prev)]);
        setRedoStack([]);
      }
      return next;
    });
    setDirty(true);
  }, []);

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0 || !draftMachine) return stack;
      const previous = stack[stack.length - 1]!;
      setRedoStack((r) => [...r, structuredClone(draftMachine)]);
      setDraftMachine(previous);
      setDirty(true);
      return stack.slice(0, -1);
    });
  }, [draftMachine]);

  const handleRedo = useCallback(() => {
    setRedoStack((stack) => {
      if (stack.length === 0 || !draftMachine) return stack;
      const next = stack[stack.length - 1]!;
      setUndoStack((u) => [...u, structuredClone(draftMachine)]);
      setDraftMachine(next);
      setDirty(true);
      return stack.slice(0, -1);
    });
  }, [draftMachine]);

  const handleSave = useCallback(async () => {
    if (!activeDoc || !draftMachine) return;
    try {
      const saved = await envAdapter.updateIdea(activeDoc.id, {
        title: draftTitle,
        rawIdea: draftRawIdea,
        machine: draftMachine,
        lastModifiedBy: 'user',
      });
      setActiveDoc(saved.idea);
      setBaselineMachine(structuredClone(saved.idea.machine));
      setHealth(saved.health);
      setDirty(false);
      const [list, snaps] = await Promise.all([
        envAdapter.listIdeas(),
        envAdapter.listSnapshots(saved.idea.id).catch(() => []),
      ]);
      setIdeas(list);
      setSnapshots(snaps);
      showToast(t.toastSaved(saved.idea.id), 'success');
    } catch (err) {
      showToast(t.toastSaveFailed(err instanceof Error ? err.message : String(err)), 'error');
    }
  }, [activeDoc, draftMachine, draftTitle, draftRawIdea, showToast, t]);

  // Global keyboard shortcuts: Cmd/Ctrl+S save, Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z redo, Cmd/Ctrl+Shift+M mode switch
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;

      const key = e.key.toLowerCase();
      if (key === 's') {
        e.preventDefault();
        void handleSave();
      } else if (key === 'z' && !e.shiftKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        e.preventDefault();
        handleRedo();
      } else if (key === 'm' && e.shiftKey) {
        e.preventDefault();
        setRightTab((prev) => (prev === 'simulate' ? 'json' : 'simulate'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSave, handleUndo, handleRedo]);

  const handleCreateBlank = async (title: string) => {
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'new_machine';
    const created = await envAdapter.createIdea({
      title,
      rawIdea: `# ${title}\n\n在这里记录你的初始思路、业务异常边界与核心约束…`,
      lastModifiedBy: 'user',
      machine: {
        id: slug,
        initial: 'IDLE',
        description: title,
        states: {
          IDLE: {
            type: 'atomic',
            description: '初始等待状态',
            meta: { isAsync: false },
            on: {
              START: { target: 'PROCESSING' },
            },
          },
          PROCESSING: {
            type: 'atomic',
            description: '异步执行核心逻辑',
            meta: { isAsync: true, timeoutMs: 5000 },
            on: {
              SUCCESS: { target: 'DONE' },
              ERROR: { target: 'FAILED' },
              TIMEOUT: { target: 'FAILED' },
            },
          },
          DONE: { type: 'final', description: '成功终态', meta: { isAsync: false } },
          FAILED: { type: 'final', description: '失败终态', meta: { isAsync: false } },
        },
      },
    });
    await refreshList(created.idea.id);
    setView('studio');
    showToast(t.toastCreated(created.idea.id), 'success');
  };

  const handleCreateFromTemplate = async (tpl: PresetTemplate) => {
    const existing = ideas.find((i) => i.id === tpl.id);
    if (existing) {
      await loadIdeaById(existing.id);
      setView('studio');
      return;
    }
    const created = await envAdapter.createIdea({
      title: tpl.title,
      rawIdea: tpl.rawIdea,
      lastModifiedBy: 'user',
      machine: structuredClone(tpl.machine),
    });
    await refreshList(created.idea.id);
    setView('studio');
    showToast(t.toastTemplateImported(tpl.title), 'success');
  };

  const handleDeleteIdea = async (id: string) => {
    await envAdapter.deleteIdea(id);
    await refreshList();
    showToast(t.toastDeleted(id), 'info');
  };

  const handleResetDemos = async () => {
    if (!envAdapter.resetDemoTemplates) return;
    await envAdapter.resetDemoTemplates();
    await refreshList();
    showToast(t.toastDemosReset, 'success');
  };

  // XState v5 Sandbox handlers
  const handleSimToggleGuard = (guard: string, val: boolean) => {
    const sb = sandboxRef.current;
    if (!sb) return;
    sb.setGuardValue(guard, val);
    syncSandboxUI(sb);
  };

  const handleSimSendEvent = (rawEvent: string, displayLabel?: string) => {
    const sb = sandboxRef.current;
    if (!sb) return;
    sb.send(rawEvent, displayLabel);
    syncSandboxUI(sb);
  };

  const handleSimReset = () => {
    if (!draftMachine) return;
    rebuildSandbox(draftMachine, sandboxRef.current?.getGuardValues());
  };

  const isSimulateMode = rightTab === 'simulate';

  const liveDiffCount = useMemo(() => {
    if (!baselineMachine || !draftMachine) return 0;
    return computeMachineDiff(baselineMachine, draftMachine).length;
  }, [baselineMachine, draftMachine]);

  const handleCopyDiffForAI = useCallback(async () => {
    if (!activeDoc || !baselineMachine || !draftMachine) return;
    const md = formatClaudeFeedbackMarkdown(activeDoc, baselineMachine, draftMachine, {
      header: t.diffMdHeader,
      sectionDiff: t.diffMdSectionDiff,
      sectionJson: t.diffMdSectionJson,
      noChanges: t.diffMdNoChanges,
    });
    await navigator.clipboard.writeText(md);
    setCopiedAiSync(true);
    setTimeout(() => setCopiedAiSync(false), 2000);
    showToast(
      envAdapter.mode === 'tauri' ? t.toastCopiedDiffDesktop : t.toastCopiedDiffWeb,
      'success',
    );
  }, [activeDoc, baselineMachine, draftMachine, showToast, t]);

  return (
    <div className="flex h-full w-full flex-col bg-white text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Top Navigation & Command Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-slate-200 bg-white/95 px-3.5 dark:border-slate-800/80 dark:bg-slate-950/95">
        {/* Left: Brand + View Switch */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            title={`${BRAND.name} — ${BRAND.tagline}`}
            className="flex items-center gap-2 rounded-lg text-left transition hover:opacity-85"
          >
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-cyan-500 to-indigo-600 text-white shadow-sm">
              <GitBranch className="h-4 w-4" />
            </div>
            <div className="hidden sm:block">
              <div className="text-xs font-bold tracking-tight text-slate-900 dark:text-white">
                {BRAND.name}
              </div>
              <div className="font-mono text-[9.5px] text-slate-400">
                {envAdapter.mode === 'tauri' ? t.desktopSubtitle : t.webSubtitle}
              </div>
            </div>
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />

          {view === 'studio' && (
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => setLeftPanelOpen((v) => !v)}
                title={leftPanelOpen ? t.toggleLeftPanelCollapse : t.toggleLeftPanelExpand}
                className={`rounded-md p-1.5 transition ${
                  leftPanelOpen
                    ? 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <PanelLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setRightPanelOpen((v) => !v)}
                title={rightPanelOpen ? t.toggleRightPanelCollapse : t.toggleRightPanelExpand}
                className={`rounded-md p-1.5 transition ${
                  rightPanelOpen
                    ? 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-100'
                    : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <PanelRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Studio / Overview Switcher */}
          <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setView('studio')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                view === 'studio'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <LayoutDashboard className="h-3 w-3" />
              {t.navStudio}
            </button>
            <button
              type="button"
              onClick={() => setView('overview')}
              className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                view === 'overview'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              <Sparkles className="h-3 w-3" />
              {t.navOverview}
            </button>
          </div>
        </div>

        {/* Center: Mode Toggle (Design / Simulate) + Undo/Redo + Save */}
        {view === 'studio' && activeDoc && (
          <div className="flex items-center gap-2">
            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setRightTab('json')}
                className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  !isSimulateMode
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-white'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
                }`}
              >
                <Wrench className="h-3 w-3" />
                {t.modeDesign}
              </button>
              <button
                type="button"
                onClick={() => setRightTab('simulate')}
                title={t.modeSimulateTooltip}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                  isSimulateMode
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-emerald-700 hover:bg-emerald-500/12 dark:text-emerald-400 dark:hover:bg-emerald-500/15'
                }`}
              >
                <Play className="h-3 w-3 fill-current" />
                {t.modeSimulate}
              </button>
            </div>

            <div className="hidden items-center gap-0.5 md:flex">
              <button
                type="button"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title={t.undoTooltip}
                className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title={t.redoTooltip}
                className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleSave()}
              title={t.saveTooltip}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                dirty
                  ? 'bg-cyan-600 text-white hover:bg-cyan-500'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              <Save className="h-3.5 w-3.5" />
              {t.save}
              {dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />}
            </button>

            <button
              type="button"
              onClick={() => void handleCopyDiffForAI()}
              title={t.syncToAiTooltip}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                liveDiffCount > 0
                  ? 'border-violet-500/45 bg-violet-500/12 text-violet-700 hover:bg-violet-500/20 dark:text-violet-300'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
              }`}
            >
              {copiedAiSync ? (
                <Check className="h-3.5 w-3.5 text-emerald-500" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-violet-500" />
              )}
              <span className="hidden md:inline">{t.syncToAi}</span>
              {liveDiffCount > 0 && (
                <span className="rounded-full bg-violet-500/20 px-1.5 font-mono text-[10px] font-semibold">
                  {liveDiffCount}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Right: MCP Sync Indicator + Download Desktop App + Language Switcher + Theme + Support */}
        <div className="flex items-center gap-1.5">
          {/* MCP Live Sync Status Indicator */}
          <button
            type="button"
            onClick={() => setMcpOpen(true)}
            title={t.mcpTooltip}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
              mcpPulse
                ? 'border-violet-500 bg-violet-500/15 text-violet-600 dark:text-violet-300'
                : envAdapter.mode === 'tauri'
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300'
                  : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                mcpPulse
                  ? 'animate-ping bg-violet-500'
                  : envAdapter.mode === 'tauri'
                    ? 'bg-emerald-500'
                    : 'bg-slate-400'
              }`}
            />
            {envAdapter.mode === 'tauri' ? (
              <>
                <Bot className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t.mcpLiveLabel}</span>
              </>
            ) : (
              <>
                <Terminal className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">{t.mcpConfigLabel}</span>
              </>
            )}
          </button>

          {/* Prominent Download Desktop App CTA */}
          {envAdapter.mode === 'web' && (
            <a
              href={BRAND.githubReleasesUrl}
              target="_blank"
              rel="noreferrer"
              className="hidden items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400 2xl:inline-flex"
            >
              <Download className="h-3.5 w-3.5" />
              {t.downloadDesktopCta}
            </a>
          )}

          {/* Trilingual Language Switcher (简 / 粵 / EN) — persisted in localStorage */}
          <div
            title={t.languageTooltip}
            className="flex items-center rounded-lg border border-slate-200 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900"
          >
            {LOCALE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setLocale(opt.id)}
                title={opt.nativeLabel}
                className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold transition ${
                  locale === opt.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-800 dark:text-cyan-300'
                    : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                {opt.shortLabel}
              </button>
            ))}
          </div>

          {/* GitHub Repo link */}
          <a
            href={BRAND.githubRepoUrl}
            target="_blank"
            rel="noreferrer"
            title="GitHub Repository"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 xl:inline-flex"
          >
            GitHub
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>

          {/* About LogicForge */}
          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            title={t.aboutTooltip}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Info className="h-3.5 w-3.5" />
          </button>

          {/* Theme toggle */}
          <button
            type="button"
            onClick={() => setTheme((cur) => (cur === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? t.themeToLight : t.themeToDark}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

          {/* Restrained Support button */}
          <button
            type="button"
            onClick={() => setSupportOpen(true)}
            title={t.supportTooltip}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 transition hover:border-amber-500/50 hover:bg-amber-500/10 hover:text-amber-700 dark:border-slate-800 dark:text-slate-300 dark:hover:text-amber-300"
          >
            <Coffee className="h-3.5 w-3.5 text-amber-500" />
            <span className="hidden sm:inline">{t.supportLabel}</span>
          </button>
        </div>
      </header>

      {/* Main Content Area: Overview OR 3-Column Interactive Studio */}
      {view === 'overview' ? (
        <OverviewView
          mode={envAdapter.mode}
          onEnterStudio={() => setView('studio')}
          onLaunchTemplate={(tpl) => void handleCreateFromTemplate(tpl)}
          onOpenMcpSetup={() => setMcpOpen(true)}
        />
      ) : (
        <div className="flex min-h-0 flex-1 overflow-hidden">
          {leftPanelOpen && (
            <Sidebar
              mode={envAdapter.mode}
              ideas={ideas}
              activeId={activeDoc?.id ?? null}
              title={draftTitle}
              rawIdea={draftRawIdea}
              onSelect={(id) => void loadIdeaById(id)}
              onCreateBlank={(t) => void handleCreateBlank(t)}
              onCreateFromTemplate={(tpl) => void handleCreateFromTemplate(tpl)}
              onDelete={(id) => void handleDeleteIdea(id)}
              onChangeTitle={(t) => {
                setDraftTitle(t);
                setDirty(true);
              }}
              onChangeRawIdea={(r) => {
                setDraftRawIdea(r);
                setDirty(true);
              }}
              onResetDemos={envAdapter.mode === 'web' ? () => void handleResetDemos() : undefined}
            />
          )}

          {activeDoc && draftMachine && baselineMachine ? (
            <>
              <CanvasWorkspace
                theme={theme}
                machine={draftMachine}
                health={health}
                isSimulateMode={isSimulateMode}
                simActiveState={isSimulateMode ? simState : null}
                simDone={simDone}
                simVisitedStates={isSimulateMode ? simVisited : new Set()}
                simEvents={simEvents}
                simLogs={simLogs}
                onSimSendEvent={handleSimSendEvent}
                onSimReset={handleSimReset}
                onChangeMachine={handleMachineEdit}
              />

              {rightPanelOpen && (
                <RightPanel
                  theme={theme}
                  activeTab={rightTab}
                  onChangeTab={setRightTab}
                  idea={activeDoc}
                  baselineMachine={baselineMachine}
                  machine={draftMachine}
                  onChangeMachine={handleMachineEdit}
                  simState={simState}
                  simDone={simDone}
                  simError={simError}
                  simEvents={simEvents}
                  simGuardValues={simGuardValues}
                  simLogs={simLogs}
                  onSimToggleGuard={handleSimToggleGuard}
                  onSimSendEvent={handleSimSendEvent}
                  onSimReset={handleSimReset}
                  snapshots={snapshots}
                  onCreateSnapshot={async (reason) => {
                    await envAdapter.createSnapshot(activeDoc.id, reason);
                    const snaps = await envAdapter.listSnapshots(activeDoc.id);
                    setSnapshots(snaps);
                    showToast(t.toastSnapshotCreated, 'success');
                  }}
                  onCompareSnapshot={async (snapshotId) => {
                    const snap = await envAdapter.getSnapshot(activeDoc.id, snapshotId);
                    return snap.document.machine;
                  }}
                  onRestoreSnapshot={async (snapshotId) => {
                    const restored = await envAdapter.restoreSnapshot(activeDoc.id, snapshotId);
                    setActiveDoc(restored.idea);
                    setBaselineMachine(structuredClone(restored.idea.machine));
                    setDraftTitle(restored.idea.title);
                    setDraftRawIdea(restored.idea.rawIdea);
                    setDraftMachine(structuredClone(restored.idea.machine));
                    setHealth(restored.health);
                    setDirty(false);
                    const snaps = await envAdapter.listSnapshots(activeDoc.id);
                    setSnapshots(snaps);
                    showToast(t.toastSnapshotRestored, 'success');
                  }}
                />
              )}
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-slate-400">
              <p className="text-sm">{t.emptyWorkspacePrompt}</p>
              <button
                type="button"
                onClick={() => void handleCreateBlank(t.defaultFirstMachineTitle)}
                className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                {t.emptyWorkspaceBtn}
              </button>
            </div>
          )}
        </div>
      )}

      {/* Floating Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur ${
            toast.tone === 'mcp'
              ? 'border-violet-500/40 bg-violet-950/90 text-violet-100'
              : toast.tone === 'error'
                ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
                : toast.tone === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                  : 'border-slate-700 bg-slate-900/90 text-slate-100'
          }`}
        >
          {toast.tone === 'mcp' && <Bot className="h-4 w-4 text-violet-400" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Modals */}
      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
      <McpSetupModal
        open={mcpOpen}
        onClose={() => setMcpOpen(false)}
        workspaceInfo={workspaceInfo}
      />
      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        workspaceInfo={workspaceInfo}
      />
    </div>
  );
}

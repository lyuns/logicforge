import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpCircle,
  BookOpen,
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
import {
  XStateSandbox,
  type AvailableEvent,
  type SimLogEntry,
  type SimOnDoneEvent,
} from './lib/simulator';
import type { PresetTemplate } from './lib/templates';
import { Sidebar } from './components/Sidebar';
import { CanvasWorkspace } from './components/CanvasWorkspace';
import { RightPanel, type RightTab } from './components/RightPanel';
import { BRAND } from './lib/brand';
import { LOCALE_OPTIONS, useI18n } from './lib/i18n';
import { OverviewView } from './components/OverviewView';
import { SupportModal } from './components/SupportModal';
import { McpSetupModal } from './components/McpSetupModal';
import { PromptGuideModal } from './components/PromptGuideModal';
import { AboutModal } from './components/AboutModal';
import { UpdateModal } from './components/UpdateModal';
import {
  checkForUpdates,
  installAndRestartUpdate,
  loadInitialSessionSnapshot,
  saveContinuousSession,
  savePendingUpdateSession,
  type PendingSessionSnapshot,
  type UpdateInfo,
} from './lib/updater';

const THEME_STORAGE_KEY = 'logicforge:theme';
const ONBOARDING_SEEN_KEY = 'logicforge:onboarding-seen';
const BUILTIN_STARTER_IDS = new Set([
  'idea-001',
  'idea-agent-reflection',
  'idea-payment-refund',
  'idea-ws-reconnect',
  'idea-ci-release-pipeline',
]);
const EMPTY_VISITED_SET = new Set<string>();
const EMPTY_STRING_ARRAY: string[] = [];
const MAX_HISTORY_STEPS = 60;

function loadInitialTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage read error
  }
  return 'dark';
}

interface EditorSnapshot {
  title: string;
  rawIdea: string;
  machine: StateMachineConfig;
}

interface HistoryState {
  past: EditorSnapshot[];
  present: EditorSnapshot | null;
  future: EditorSnapshot[];
}

type HistoryAction =
  | { type: 'RESET'; snapshot: EditorSnapshot | null }
  | { type: 'RESTORE_STATE'; state: HistoryState }
  | { type: 'COMMIT'; snapshot: EditorSnapshot }
  | { type: 'UNDO' }
  | { type: 'REDO' };

function historyReducer(state: HistoryState, action: HistoryAction): HistoryState {
  switch (action.type) {
    case 'RESET':
      return {
        past: [],
        present: action.snapshot ? structuredClone(action.snapshot) : null,
        future: [],
      };
    case 'RESTORE_STATE':
      return action.state;
    case 'COMMIT': {
      if (!state.present) {
        return {
          past: [],
          present: structuredClone(action.snapshot),
          future: [],
        };
      }
      return {
        past: [...state.past.slice(-(MAX_HISTORY_STEPS - 1)), structuredClone(state.present)],
        present: structuredClone(action.snapshot),
        future: [],
      };
    }
    case 'UNDO': {
      if (state.past.length === 0 || !state.present) return state;
      const previous = state.past[state.past.length - 1]!;
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [structuredClone(state.present), ...state.future.slice(0, MAX_HISTORY_STEPS - 1)],
      };
    }
    case 'REDO': {
      if (state.future.length === 0 || !state.present) return state;
      const next = state.future[0]!;
      return {
        past: [...state.past.slice(-(MAX_HISTORY_STEPS - 1)), structuredClone(state.present)],
        present: next,
        future: state.future.slice(1),
      };
    }
  }
}

interface ToastMessage {
  id: number;
  text: string;
  tone: 'info' | 'mcp' | 'success' | 'error';
  actionLabel?: string;
  onAction?: () => void;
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
  const [health, setHealth] = useState<HealthReport | null>(null);
  const [snapshots, setSnapshots] = useState<IdeaSnapshotMeta[]>([]);
  const [dirty, setDirty] = useState(false);

  // StrictMode-safe atomic Undo/Redo history for active idea (title + rawIdea + machine)
  const [history, dispatchHistory] = useReducer(historyReducer, {
    past: [],
    present: null,
    future: [],
  });

  const draftTitle = history.present?.title ?? '';
  const draftRawIdea = history.present?.rawIdea ?? '';
  const draftMachine = history.present?.machine ?? null;

  // Deleted ideas trash stack so accidental sidebar deletion is 100% recoverable with Cmd/Ctrl+Z
  const [deletedIdeas, setDeletedIdeas] = useState<IdeaDocument[]>([]);
  const deletedIdeasRef = useRef<IdeaDocument[]>([]);
  deletedIdeasRef.current = deletedIdeas;

  // Idea navigation Back / Forward stacks (Alt+Left/Right or Cmd+[/])
  const [navBack, setNavBack] = useState<string[]>([]);
  const [navForward, setNavForward] = useState<string[]>([]);

  // Per-idea isolated XState v5 Sandbox instances, mode tabs, and unsaved edit histories
  // Switching between ideas NEVER wipes another idea's simulation progress, guards, logs, mode, or drafts!
  const sandboxesByIdeaRef = useRef<Map<string, XStateSandbox>>(new Map());
  const sandboxConfigByIdeaRef = useRef<Map<string, StateMachineConfig>>(new Map());
  const rightTabByIdeaRef = useRef<Map<string, RightTab>>(new Map());
  const draftStateByIdeaRef = useRef<
    Map<string, { history: HistoryState; dirty: boolean }>
  >(new Map());
  const sandboxRef = useRef<XStateSandbox | null>(null);
  const rightTabRef = useRef<RightTab>(rightTab);
  rightTabRef.current = rightTab;
  const dirtyRef = useRef<boolean>(dirty);
  dirtyRef.current = dirty;
  const [simState, setSimState] = useState('');
  const [simActivePaths, setSimActivePaths] = useState<Set<string>>(new Set());
  const [simActiveLeafPaths, setSimActiveLeafPaths] = useState<string[]>([]);
  const [simLastOnDone, setSimLastOnDone] = useState<SimOnDoneEvent | null>(null);
  const [simDone, setSimDone] = useState(false);
  const [simError, setSimError] = useState<string | null>(null);
  const [simEvents, setSimEvents] = useState<AvailableEvent[]>([]);
  const [simGuardValues, setSimGuardValues] = useState<Record<string, boolean>>({});
  const [simVisited, setSimVisited] = useState<Set<string>>(new Set());
  const [simLogs, setSimLogs] = useState<SimLogEntry[]>([]);
  const [simCanStepBack, setSimCanStepBack] = useState(false);
  const [simCanStepForward, setSimCanStepForward] = useState(false);

  // Intra-canvas Back/Forward bridge registered by CanvasWorkspace (so top-bar ←/→ and Alt+←/→ work across nodes/regions too!)
  const canvasNavRef = useRef<{
    canBack: () => boolean;
    canForward: () => boolean;
    back: () => boolean;
    forward: () => boolean;
  } | null>(null);
  const [canvasCanBack, setCanvasCanBack] = useState(false);
  const [canvasCanForward, setCanvasCanForward] = useState(false);

  // Modals & Toast notifications
  const [leftPanelOpen, setLeftPanelOpen] = useState(true);
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [supportOpen, setSupportOpen] = useState(false);
  const [mcpOpen, setMcpOpen] = useState(false);
  const [promptGuideOpen, setPromptGuideOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<UpdateInfo | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [upToDateChecked, setUpToDateChecked] = useState(false);
  const onboardingCheckedRef = useRef(false);
  const sessionRestoredRef = useRef(false);
  const [mcpPulse, setMcpPulse] = useState(false);
  const [copiedAiSync, setCopiedAiSync] = useState(false);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const activeIdRef = useRef<string | null>(null);
  activeIdRef.current = activeDoc?.id ?? null;

  const historyRef = useRef(history);
  historyRef.current = history;

  const showToast = useCallback(
    (
      text: string,
      tone: ToastMessage['tone'] = 'info',
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number },
    ) => {
      const id = Date.now() + Math.random();
      setToast({
        id,
        text,
        tone,
        actionLabel: options?.actionLabel,
        onAction: options?.onAction,
      });
      setTimeout(() => {
        setToast((curr) => (curr?.id === id ? null : curr));
      }, options?.durationMs ?? 3600);
    },
    [],
  );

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
    setSimActivePaths(new Set(sb.activeStatePaths));
    setSimActiveLeafPaths([...sb.activeLeafPaths]);
    setSimLastOnDone(sb.lastOnDone);
    setSimDone(sb.isDone);
    setSimError(sb.error);
    setSimEvents(sb.getAvailableEvents());
    setSimGuardValues(sb.getGuardValues());
    setSimVisited(new Set(sb.visitedStates));
    setSimLogs([...sb.logs]);
    setSimCanStepBack(sb.canStepBack);
    setSimCanStepForward(sb.canStepForward);
  }, []);

  const rebuildSandboxForIdea = useCallback(
    (ideaId: string, machine: StateMachineConfig, preserveGuards?: Record<string, boolean>) => {
      const prev = sandboxesByIdeaRef.current.get(ideaId);
      prev?.stop();
      const sb = new XStateSandbox(machine, preserveGuards);
      sandboxesByIdeaRef.current.set(ideaId, sb);
      sandboxConfigByIdeaRef.current.set(ideaId, machine);
      if (activeIdRef.current === ideaId || !activeIdRef.current) {
        sandboxRef.current = sb;
        syncSandboxUI(sb);
      }
      return sb;
    },
    [syncSandboxUI],
  );

  // Keep per-idea rightTab map in sync whenever user switches Design/Simulate/JSON/History/Codegen
  useEffect(() => {
    const currId = activeDoc?.id;
    if (currId) {
      rightTabByIdeaRef.current.set(currId, rightTab);
    }
  }, [activeDoc?.id, rightTab]);

  useEffect(() => {
    const ideaId = activeDoc?.id;
    if (!ideaId || !draftMachine) return;

    const existing = sandboxesByIdeaRef.current.get(ideaId);
    const lastSyncedConfig = sandboxConfigByIdeaRef.current.get(ideaId);

    if (!existing) {
      rebuildSandboxForIdea(ideaId, draftMachine);
      return;
    }

    sandboxRef.current = existing;

    // Only touch the sandbox if this idea's machine config actually changed
    if (lastSyncedConfig !== draftMachine) {
      sandboxConfigByIdeaRef.current.set(ideaId, draftMachine);
      if (rightTab === 'simulate' || existing.logs.length > 0) {
        existing.syncMachineConfig(draftMachine);
        syncSandboxUI(existing);
      } else {
        rebuildSandboxForIdea(ideaId, draftMachine, existing.getGuardValues());
      }
    } else {
      syncSandboxUI(existing);
    }
  }, [activeDoc?.id, draftMachine, rightTab, rebuildSandboxForIdea, syncSandboxUI]);

  useEffect(() => {
    return () => {
      for (const sb of sandboxesByIdeaRef.current.values()) {
        sb.stop();
      }
      sandboxesByIdeaRef.current.clear();
    };
  }, []);

  const loadIdeaById = useCallback(
    async (id: string, recordNav = false, forceDiscardDraft = false) => {
      const prevId = activeIdRef.current;
      if (prevId && prevId !== id) {
        // Persist outgoing idea's mode & immutable undo stack reference (zero 60x structuredClone lag!)
        rightTabByIdeaRef.current.set(prevId, rightTabRef.current);
        if (historyRef.current.present) {
          draftStateByIdeaRef.current.set(prevId, {
            history: historyRef.current,
            dirty: dirtyRef.current,
          });
        }
        if (recordNav) {
          setNavBack((b) => [...b.slice(-29), prevId]);
          setNavForward([]);
        }
      }

      if (forceDiscardDraft) {
        draftStateByIdeaRef.current.delete(id);
      }

      // Fetch idea & snapshots in parallel so React commits everything in ONE single render pass!
      const [res, snaps] = await Promise.all([
        envAdapter.getIdea(id),
        envAdapter.listSnapshots(id).catch(() => []),
      ]);
      activeIdRef.current = res.idea.id;
      setActiveDoc(res.idea);
      setBaselineMachine(structuredClone(res.idea.machine));

      // Restore target idea's independent mode tab (defaults to 'json' on first visit)
      const savedTab = rightTabByIdeaRef.current.get(id);
      if (savedTab && savedTab !== rightTabRef.current) {
        setRightTab(savedTab);
      } else if (!savedTab && prevId && prevId !== id) {
        setRightTab('json');
      }

      // Restore target idea's independent unsaved draft / undo history if present (unless external MCP reload)
      const cachedDraft = !forceDiscardDraft ? draftStateByIdeaRef.current.get(id) : undefined;
      if (cachedDraft && cachedDraft.history.present) {
        dispatchHistory({ type: 'RESTORE_STATE', state: cachedDraft.history });
        setDirty(cachedDraft.dirty);
      } else {
        dispatchHistory({
          type: 'RESET',
          snapshot: {
            title: res.idea.title,
            rawIdea: res.idea.rawIdea,
            machine: res.idea.machine,
          },
        });
        setDirty(false);
      }

      // Immediately bind target idea's isolated sandbox (preserving its simulation progress, guards & logs!)
      const existingSb = sandboxesByIdeaRef.current.get(id);
      if (existingSb) {
        sandboxRef.current = existingSb;
        syncSandboxUI(existingSb);
      }

      setHealth(res.health);
      setSnapshots(snaps);
    },
    [syncSandboxUI],
  );

  const refreshList = useCallback(
    async (selectId?: string) => {
      const list = await envAdapter.listIdeas();
      setIdeas(list);

      // Restore previous session (open idea, unsaved draft, mode, panels) on very first startup
      let restoredSession: ReturnType<typeof loadInitialSessionSnapshot> = null;
      if (!sessionRestoredRef.current) {
        sessionRestoredRef.current = true;
        restoredSession = loadInitialSessionSnapshot();
      }

      if (!onboardingCheckedRef.current) {
        onboardingCheckedRef.current = true;
        let seen = false;
        try {
          seen = localStorage.getItem(ONBOARDING_SEEN_KEY) === '1';
        } catch {
          seen = false;
        }
        const hasOwnProject = list.some((item) => !BUILTIN_STARTER_IDS.has(item.id));
        if (!seen && !hasOwnProject && !restoredSession?.isFromUpdateRestart) {
          setPromptGuideOpen(true);
        }
      }

      const preferredId =
        selectId ??
        restoredSession?.snapshot.activeIdeaId ??
        activeIdRef.current ??
        list[0]?.id ??
        null;

      if (preferredId && list.some((i) => i.id === preferredId)) {
        await loadIdeaById(preferredId, false);
      } else if (list[0]) {
        await loadIdeaById(list[0].id, false);
      } else {
        setActiveDoc(null);
        setBaselineMachine(null);
        dispatchHistory({ type: 'RESET', snapshot: null });
        setHealth(null);
      }

      if (restoredSession) {
        const snap = restoredSession.snapshot;
        setView(snap.view);
        setRightTab(snap.rightTab);
        setLeftPanelOpen(snap.leftPanelOpen);
        setRightPanelOpen(snap.rightPanelOpen);
        if (snap.dirtyDraft && snap.dirtyDraft.id === preferredId) {
          dispatchHistory({
            type: 'COMMIT',
            snapshot: {
              title: snap.dirtyDraft.title,
              rawIdea: snap.dirtyDraft.rawIdea,
              machine: snap.dirtyDraft.machine,
            },
          });
          setDirty(true);
        }
        if (restoredSession.isFromUpdateRestart || snap.dirtyDraft) {
          showToast(t.toastSessionRestored, 'success');
        }
      }
    },
    [loadIdeaById, showToast, t],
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
            const isNewOrActive =
              payload.ideaId === activeIdRef.current ||
              payload.lastModifiedBy === 'claude-mcp';
            if (isNewOrActive) {
              void loadIdeaById(payload.ideaId, false, true);
            }
          } else if (
            payload.eventType === 'deleted' &&
            payload.ideaId === activeIdRef.current
          ) {
            if (list[0]) void loadIdeaById(list[0].id, false);
            else {
              setActiveDoc(null);
              dispatchHistory({ type: 'RESET', snapshot: null });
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
  }, [refreshList, loadIdeaById, showToast, t]);

  // Build snapshot of current workspace session (open idea, unsaved draft, mode, panels)
  const buildCurrentSessionSnapshot = useCallback((): PendingSessionSnapshot => {
    const present = historyRef.current.present;
    const currentId = activeIdRef.current;
    return {
      savedAt: new Date().toISOString(),
      fromVersion: BRAND.version,
      activeIdeaId: currentId,
      view,
      rightTab,
      leftPanelOpen,
      rightPanelOpen,
      dirtyDraft:
        dirty && currentId && present
          ? {
              id: currentId,
              title: present.title,
              rawIdea: present.rawIdea,
              machine: present.machine,
            }
          : undefined,
    };
  }, [view, rightTab, leftPanelOpen, rightPanelOpen, dirty]);

  // Continuously persist workspace session (debounced 900ms) so fast stepping/editing never blocks main thread
  useEffect(() => {
    if (!sessionRestoredRef.current) return;
    const timer = setTimeout(() => {
      saveContinuousSession(buildCurrentSessionSnapshot());
    }, 900);
    return () => clearTimeout(timer);
  }, [buildCurrentSessionSnapshot, activeDoc?.id, draftTitle, draftRawIdea, draftMachine]);

  // Background check for newer GitHub Releases (non-blocking, gentle startup delay + 4h interval)
  useEffect(() => {
    let cancelled = false;
    const runCheck = async () => {
      const info = await checkForUpdates(BRAND.version);
      if (!cancelled && info?.hasUpdate) {
        setAvailableUpdate(info);
      }
    };
    const startupTimer = setTimeout(() => {
      void runCheck();
    }, 2200);
    const periodic = setInterval(() => {
      void runCheck();
    }, 4 * 60 * 60 * 1000);
    return () => {
      cancelled = true;
      clearTimeout(startupTimer);
      clearInterval(periodic);
    };
  }, []);

  const handleManualCheckUpdates = useCallback(async () => {
    setCheckingUpdate(true);
    setUpToDateChecked(false);
    const info = await checkForUpdates(BRAND.version);
    setCheckingUpdate(false);
    if (!info) {
      showToast(t.toastUpdateCheckFailed, 'error');
      return;
    }
    if (info.hasUpdate) {
      setAvailableUpdate(info);
      setAboutOpen(false);
      setUpdateModalOpen(true);
    } else {
      setAvailableUpdate(null);
      setUpToDateChecked(true);
    }
  }, [showToast, t]);

  const handleInstallUpdateAndRestart = useCallback(
    async (info: UpdateInfo) => {
      // Persist current open idea, unsaved draft, mode & layout right before updating/restarting
      savePendingUpdateSession(buildCurrentSessionSnapshot());
      return installAndRestartUpdate(info, envAdapter.mode);
    },
    [buildCurrentSessionSnapshot],
  );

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
    const curr = historyRef.current.present;
    if (!curr) return;
    dispatchHistory({
      type: 'COMMIT',
      snapshot: {
        title: curr.title,
        rawIdea: curr.rawIdea,
        machine: next,
      },
    });
    setDirty(true);
  }, []);

  const handleTitleEdit = useCallback((nextTitle: string) => {
    const curr = historyRef.current.present;
    if (!curr) return;
    dispatchHistory({
      type: 'COMMIT',
      snapshot: {
        title: nextTitle,
        rawIdea: curr.rawIdea,
        machine: curr.machine,
      },
    });
    setDirty(true);
  }, []);

  const handleRawIdeaEdit = useCallback((nextRawIdea: string) => {
    const curr = historyRef.current.present;
    if (!curr) return;
    dispatchHistory({
      type: 'COMMIT',
      snapshot: {
        title: curr.title,
        rawIdea: nextRawIdea,
        machine: curr.machine,
      },
    });
    setDirty(true);
  }, []);

  const handleRestoreLastDeletedIdea = useCallback(async () => {
    const stack = deletedIdeasRef.current;
    if (stack.length === 0) return;
    const last = stack[stack.length - 1]!;
    setDeletedIdeas((prev) => prev.slice(0, -1));
    try {
      const recreated = await envAdapter.createIdea({
        id: last.id,
        title: last.title,
        rawIdea: last.rawIdea,
        lastModifiedBy: last.lastModifiedBy,
        machine: last.machine,
      });
      await refreshList(recreated.idea.id);
      showToast(t.toastIdeaRestored(recreated.idea.id), 'success');
    } catch {
      // If ID collided, recreate with auto-assigned ID
      const recreated = await envAdapter.createIdea({
        title: last.title,
        rawIdea: last.rawIdea,
        lastModifiedBy: last.lastModifiedBy,
        machine: last.machine,
      });
      await refreshList(recreated.idea.id);
      showToast(t.toastIdeaRestored(recreated.idea.id), 'success');
    }
  }, [refreshList, showToast, t]);

  const handleUndo = useCallback(() => {
    if (historyRef.current.past.length > 0) {
      dispatchHistory({ type: 'UNDO' });
      setDirty(true);
      showToast(t.toastUndone, 'info', { durationMs: 1800 });
      return;
    }
    // If edit stack is empty and user recently deleted an idea, Cmd/Ctrl+Z brings it right back!
    if (deletedIdeasRef.current.length > 0) {
      void handleRestoreLastDeletedIdea();
    }
  }, [handleRestoreLastDeletedIdea, showToast, t]);

  const handleRedo = useCallback(() => {
    if (historyRef.current.future.length === 0) return;
    dispatchHistory({ type: 'REDO' });
    setDirty(true);
    showToast(t.toastRedone, 'info', { durationMs: 1800 });
  }, [showToast, t]);

  const handleNavBack = useCallback(async () => {
    // 1. Step back through intra-canvas selected state/region history
    if (canvasNavRef.current?.back()) {
      return;
    }
    // 2. Step back to previous idea document
    if (navBack.length === 0) return;
    const prevId = navBack[navBack.length - 1]!;
    const currId = activeIdRef.current;
    setNavBack((b) => b.slice(0, -1));
    if (currId) {
      setNavForward((f) => [currId, ...f.slice(0, 29)]);
    }
    try {
      await loadIdeaById(prevId, false);
    } catch {
      // Skip if previously visited idea was deleted
    }
  }, [navBack, loadIdeaById]);

  const handleNavForward = useCallback(async () => {
    // 1. Step forward through intra-canvas selected state/region history
    if (canvasNavRef.current?.forward()) {
      return;
    }
    // 2. Step forward to next idea document
    if (navForward.length === 0) return;
    const nextId = navForward[0]!;
    const currId = activeIdRef.current;
    setNavForward((f) => f.slice(1));
    if (currId) {
      setNavBack((b) => [...b.slice(-29), currId]);
    }
    try {
      await loadIdeaById(nextId, false);
    } catch {
      // Skip if target idea was deleted
    }
  }, [navForward, loadIdeaById]);

  const handleSimStepBack = useCallback(() => {
    const sb = sandboxRef.current;
    if (!sb) return;
    if (sb.stepBack()) {
      syncSandboxUI(sb);
    }
  }, [syncSandboxUI]);

  const handleSimStepForward = useCallback(() => {
    const sb = sandboxRef.current;
    if (!sb) return;
    if (sb.stepForward()) {
      syncSandboxUI(sb);
    }
  }, [syncSandboxUI]);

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
      draftStateByIdeaRef.current.delete(saved.idea.id);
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

  // Capture-phase global keyboard shortcuts:
  // - Canvas/Document Edit Undo & Redo (nodes, edges, regions, deletions, drags, JSON, etc.):
  //   Cmd/Ctrl+Z (Undo) | Cmd/Ctrl+Shift+Z / Ctrl+Y (Redo)
  //   Alt+Left / Cmd+[ (Edit Undo if edit history exists, else Idea/Node Back)
  //   Alt+Right / Cmd+] (Edit Redo if edit history exists, else Idea/Node Forward)
  // - Dedicated Simulation Timeline Stepping (NEVER collides with edit Undo/Redo!):
  //   Shift+Left / Shift+[ (Sim Step Back) | Shift+Right / Shift+] (Sim Step Forward)
  // - Cmd/Ctrl+S Save | Cmd/Ctrl+Shift+M Design/Simulate | Cmd/Ctrl+B Left | Cmd/Ctrl+J Right
  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (target.isContentEditable) return true;
      if (target.closest('.monaco-editor')) return true;
      return false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();

      // Dedicated Simulation Step Back / Step Forward (Shift+ArrowLeft / Shift+ArrowRight)
      if (
        rightTab === 'simulate' &&
        e.shiftKey &&
        !mod &&
        !e.altKey &&
        (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === '{' || e.key === '}')
      ) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        if (e.key === 'ArrowLeft' || e.key === '{') {
          handleSimStepBack();
        } else {
          handleSimStepForward();
        }
        return;
      }

      // Edit Back / Forward (Alt+Left/Right or Cmd+[/]) — prioritizes canvas content Undo/Redo!
      if ((e.altKey && !e.shiftKey && e.key === 'ArrowLeft') || (mod && !e.shiftKey && e.key === '[')) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        if (historyRef.current.past.length > 0 || deletedIdeasRef.current.length > 0) {
          handleUndo();
        } else {
          void handleNavBack();
        }
        return;
      }
      if ((e.altKey && !e.shiftKey && e.key === 'ArrowRight') || (mod && !e.shiftKey && e.key === ']')) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        if (historyRef.current.future.length > 0) {
          handleRedo();
        } else {
          void handleNavForward();
        }
        return;
      }

      if (!mod) return;

      if (key === 's') {
        e.preventDefault();
        void handleSave();
      } else if (key === 'z' && !e.shiftKey) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        handleRedo();
      } else if (key === 'm' && e.shiftKey) {
        e.preventDefault();
        setRightTab((prev) => (prev === 'simulate' ? 'json' : 'simulate'));
      } else if (key === 'b' && !e.shiftKey) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        setLeftPanelOpen((v) => !v);
      } else if (key === 'j' && !e.shiftKey) {
        if (isEditableTarget(e.target)) return;
        e.preventDefault();
        setRightPanelOpen((v) => !v);
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        void handleNavBack();
      } else if (e.button === 4) {
        e.preventDefault();
        void handleNavForward();
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [
    rightTab,
    handleSave,
    handleUndo,
    handleRedo,
    handleSimStepBack,
    handleSimStepForward,
    handleNavBack,
    handleNavForward,
  ]);

  const handleCreateBlank = async (title: string) => {
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') || 'new_machine';
    const created = await envAdapter.createIdea({
      title,
      rawIdea: `# ${title}\n\n${t.sidebarRawNotesPlaceholder}`,
      lastModifiedBy: 'user',
      machine: {
        id: slug,
        initial: 'IDLE',
        description: title,
        states: {
          IDLE: {
            type: 'atomic',
            description: 'Initial state',
            meta: { isAsync: false },
            on: {
              START: { target: 'PROCESSING' },
            },
          },
          PROCESSING: {
            type: 'atomic',
            description: 'Async processing',
            meta: { isAsync: true, timeoutMs: 5000 },
            on: {
              SUCCESS: { target: 'DONE' },
              ERROR: { target: 'FAILED' },
              TIMEOUT: { target: 'FAILED' },
            },
          },
          DONE: { type: 'final', description: 'Success terminal state', meta: { isAsync: false } },
          FAILED: { type: 'final', description: 'Failure terminal state', meta: { isAsync: false } },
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
      await loadIdeaById(existing.id, true);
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
    // Capture full snapshot before deleting so accidental deletion can ALWAYS be undone!
    let backup: IdeaDocument | null = null;
    try {
      const full = await envAdapter.getIdea(id);
      backup = full.idea;
    } catch {
      // Ignore if already absent
    }
    await envAdapter.deleteIdea(id);
    sandboxesByIdeaRef.current.get(id)?.stop();
    sandboxesByIdeaRef.current.delete(id);
    sandboxConfigByIdeaRef.current.delete(id);
    rightTabByIdeaRef.current.delete(id);
    draftStateByIdeaRef.current.delete(id);
    if (backup) {
      setDeletedIdeas((prev) => [...prev.slice(-19), backup!]);
    }
    await refreshList();
    showToast(t.toastDeleted(id), 'info', {
      actionLabel: backup ? t.undoBtnAction : undefined,
      onAction: backup ? () => void handleRestoreLastDeletedIdea() : undefined,
      durationMs: 7500,
    });
  };

  const handleResetDemos = async () => {
    if (!envAdapter.resetDemoTemplates) return;
    await envAdapter.resetDemoTemplates();
    for (const sb of sandboxesByIdeaRef.current.values()) {
      sb.stop();
    }
    sandboxesByIdeaRef.current.clear();
    sandboxConfigByIdeaRef.current.clear();
    rightTabByIdeaRef.current.clear();
    draftStateByIdeaRef.current.clear();
    await refreshList();
    showToast(t.toastDemosReset, 'success');
  };

  // Stable XState v5 Sandbox handlers (preserves memoization on CanvasWorkspace & RightPanel)
  const handleSimToggleGuard = useCallback(
    (guard: string, val: boolean) => {
      const sb = sandboxRef.current;
      if (!sb) return;
      sb.setGuardValue(guard, val);
      syncSandboxUI(sb);
    },
    [syncSandboxUI],
  );

  const handleSimSendEvent = useCallback(
    (rawEvent: string, displayLabel?: string) => {
      const sb = sandboxRef.current;
      if (!sb) return;
      sb.send(rawEvent, displayLabel);
      syncSandboxUI(sb);
    },
    [syncSandboxUI],
  );

  const handleSimStartFrom = useCallback(
    (stateId: string) => {
      const sb = sandboxRef.current;
      if (!sb) return;
      sb.startFrom(stateId);
      syncSandboxUI(sb);
    },
    [syncSandboxUI],
  );

  const handleRegisterCanvasNav = useCallback(
    (nav: {
      canBack: () => boolean;
      canForward: () => boolean;
      back: () => boolean;
      forward: () => boolean;
      hasBack: boolean;
      hasForward: boolean;
    }) => {
      canvasNavRef.current = nav;
      setCanvasCanBack(nav.hasBack);
      setCanvasCanForward(nav.hasForward);
    },
    [],
  );

  const handleSimReset = useCallback(() => {
    const currId = activeIdRef.current;
    const currMachine = historyRef.current.present?.machine;
    if (!currId || !currMachine) return;
    rebuildSandboxForIdea(currId, currMachine, sandboxRef.current?.getGuardValues());
  }, [rebuildSandboxForIdea]);

  const handleToggleLeftPanel = useCallback(() => setLeftPanelOpen((v) => !v), []);
  const handleToggleRightPanel = useCallback(() => setRightPanelOpen((v) => !v), []);
  const handleEnterSimulateMode = useCallback(() => setRightTab('simulate'), []);
  const handleSelectIdeaFromSidebar = useCallback(
    (id: string) => {
      void loadIdeaById(id, true);
    },
    [loadIdeaById],
  );

  const handleCreateBlankRef = useRef(handleCreateBlank);
  handleCreateBlankRef.current = handleCreateBlank;
  const handleCreateTemplateRef = useRef(handleCreateFromTemplate);
  handleCreateTemplateRef.current = handleCreateFromTemplate;
  const handleDeleteIdeaRef = useRef(handleDeleteIdea);
  handleDeleteIdeaRef.current = handleDeleteIdea;
  const handleResetDemosRef = useRef(handleResetDemos);
  handleResetDemosRef.current = handleResetDemos;

  const onSidebarCreateBlank = useCallback((titleVal: string) => {
    void handleCreateBlankRef.current(titleVal);
  }, []);
  const onSidebarCreateFromTemplate = useCallback((tpl: PresetTemplate) => {
    void handleCreateTemplateRef.current(tpl);
  }, []);
  const onSidebarDelete = useCallback((id: string) => {
    void handleDeleteIdeaRef.current(id);
  }, []);
  const onSidebarResetDemos = useCallback(() => {
    void handleResetDemosRef.current();
  }, []);

  const handleCreateSnapshot = useCallback(
    async (reason: string) => {
      const currId = activeIdRef.current;
      if (!currId) return;
      await envAdapter.createSnapshot(currId, reason);
      const snaps = await envAdapter.listSnapshots(currId);
      setSnapshots(snaps);
      showToast(t.toastSnapshotCreated, 'success');
    },
    [showToast, t],
  );

  const handleCompareSnapshot = useCallback(async (snapshotId: string) => {
    const currId = activeIdRef.current;
    if (!currId) return null;
    const snap = await envAdapter.getSnapshot(currId, snapshotId);
    return snap.document.machine;
  }, []);

  const handleRestoreSnapshot = useCallback(
    async (snapshotId: string) => {
      const currId = activeIdRef.current;
      if (!currId) return;
      const restored = await envAdapter.restoreSnapshot(currId, snapshotId);
      draftStateByIdeaRef.current.delete(currId);
      setActiveDoc(restored.idea);
      setBaselineMachine(structuredClone(restored.idea.machine));
      dispatchHistory({
        type: 'RESET',
        snapshot: {
          title: restored.idea.title,
          rawIdea: restored.idea.rawIdea,
          machine: restored.idea.machine,
        },
      });
      setHealth(restored.health);
      setDirty(false);
      const snaps = await envAdapter.listSnapshots(currId);
      setSnapshots(snaps);
      showToast(t.toastSnapshotRestored, 'success');
    },
    [showToast, t],
  );

  const isSimulateMode = rightTab === 'simulate';
  const canUnifiedBack = canvasCanBack || navBack.length > 0;
  const canUnifiedForward = canvasCanForward || navForward.length > 0;
  const canUndo = history.past.length > 0 || deletedIdeas.length > 0;
  const canRedo = history.future.length > 0;

  const liveDiffCount = useMemo(() => {
    if (!baselineMachine || !draftMachine) return 0;
    return computeMachineDiff(baselineMachine, draftMachine).length;
  }, [baselineMachine, draftMachine]);

  const handleCopyDiffForAI = useCallback(async () => {
    if (!activeDoc || !baselineMachine || !draftMachine) return;
    const md = formatClaudeFeedbackMarkdown(activeDoc, baselineMachine, draftMachine, {
      header: t.diffMdHeader,
      sectionDiff: t.diffMdSectionDiff,
      sectionAiPrompts: t.diffMdSectionAiPrompts,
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
        {/* Left: Brand + Panel Toggles + Back/Forward + View Switch */}
        <div className="flex items-center gap-2.5">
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
              <div className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-800" />
              <button
                type="button"
                disabled={!canUnifiedBack}
                onClick={() => void handleNavBack()}
                title={t.navBackTooltip}
                className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canUnifiedForward}
                onClick={() => void handleNavForward()}
                title={t.navForwardTooltip}
                className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-800"
              >
                <ArrowRight className="h-3.5 w-3.5" />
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

        {/* Center: Mode Toggle (Design / Simulate) + Always-Visible Undo/Redo + Save + Sync to AI */}
        {view === 'studio' && activeDoc && (
          <div className="flex items-center gap-1.5">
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

            {/* Always-visible Canvas Edit Undo / Redo controls (nodes, edges, regions, deletions — never hijacked by simulation!) */}
            <div className="flex items-center gap-0.5 rounded-lg border border-slate-200/80 bg-slate-50/70 p-0.5 dark:border-slate-800 dark:bg-slate-900/70">
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title={t.undoTooltip}
                className="rounded-md p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title={t.redoTooltip}
                className="rounded-md p-1.5 text-slate-600 transition hover:bg-white hover:text-slate-900 disabled:opacity-30 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <Redo2 className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleSave()}
              title={t.saveTooltip}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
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
              <span className="hidden lg:inline">{t.syncToAi}</span>
              {liveDiffCount > 0 && (
                <span className="rounded-full bg-violet-500/20 px-1.5 font-mono text-[10px] font-semibold">
                  {liveDiffCount}
                </span>
              )}
            </button>
          </div>
        )}

        {/* Right: Update Reminder + AI Onboarding Guide + MCP Sync + Download Desktop App + Language Switcher + Theme + Support */}
        <div className="flex items-center gap-1.5">
          {availableUpdate?.hasUpdate && (
            <button
              type="button"
              data-testid="update-available-btn"
              onClick={() => setUpdateModalOpen(true)}
              title={t.updateBadgeTooltip(availableUpdate.latestVersion)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 shadow-xs transition hover:bg-emerald-500/25 dark:border-emerald-400/45 dark:bg-emerald-500/20 dark:text-emerald-200 dark:hover:bg-emerald-500/30"
            >
              <ArrowUpCircle className="h-3.5 w-3.5 animate-pulse text-emerald-600 dark:text-emerald-300" />
              <span>{t.updateBadgeLabel(availableUpdate.latestVersion)}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setPromptGuideOpen(true)}
            title={t.guideBtnTooltip}
            className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1 text-[11px] font-semibold text-cyan-700 transition hover:bg-cyan-500/20 dark:border-cyan-500/35 dark:bg-cyan-500/15 dark:text-cyan-300 dark:hover:bg-cyan-500/25"
          >
            <BookOpen className="h-3.5 w-3.5" />
            <span className="hidden md:inline">{t.guideBtnLabel}</span>
          </button>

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
                <span className="hidden xl:inline">{t.mcpLiveLabel}</span>
              </>
            ) : (
              <>
                <Terminal className="h-3.5 w-3.5" />
                <span className="hidden xl:inline">{t.mcpConfigLabel}</span>
              </>
            )}
          </button>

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

          {/* Trilingual Language Switcher (简 / 粵 / EN) */}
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

          <a
            href={BRAND.githubRepoUrl}
            target="_blank"
            rel="noreferrer"
            title="GitHub Repository"
            className="hidden items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 2xl:inline-flex"
          >
            GitHub
            <ExternalLink className="h-3 w-3 opacity-60" />
          </a>

          <button
            type="button"
            onClick={() => setAboutOpen(true)}
            title={t.aboutTooltip}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            <Info className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => setTheme((cur) => (cur === 'dark' ? 'light' : 'dark'))}
            title={theme === 'dark' ? t.themeToLight : t.themeToDark}
            className="rounded-lg border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
          </button>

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
          <Sidebar
            mode={envAdapter.mode}
            collapsed={!leftPanelOpen}
            onToggleCollapse={handleToggleLeftPanel}
            ideas={ideas}
            activeId={activeDoc?.id ?? null}
            title={draftTitle}
            rawIdea={draftRawIdea}
            onSelect={handleSelectIdeaFromSidebar}
            onCreateBlank={onSidebarCreateBlank}
            onCreateFromTemplate={onSidebarCreateFromTemplate}
            onDelete={onSidebarDelete}
            onChangeTitle={handleTitleEdit}
            onChangeRawIdea={handleRawIdeaEdit}
            onResetDemos={envAdapter.mode === 'web' ? onSidebarResetDemos : undefined}
          />

          {activeDoc && draftMachine && baselineMachine ? (
            <>
              <CanvasWorkspace
                theme={theme}
                ideaId={activeDoc.id}
                machine={draftMachine}
                health={health}
                isSimulateMode={isSimulateMode}
                simActiveState={isSimulateMode ? simState : null}
                simActivePaths={isSimulateMode ? simActivePaths : EMPTY_VISITED_SET}
                simActiveLeafPaths={isSimulateMode ? simActiveLeafPaths : EMPTY_STRING_ARRAY}
                simLastOnDone={isSimulateMode ? simLastOnDone : null}
                simDone={simDone}
                simVisitedStates={isSimulateMode ? simVisited : EMPTY_VISITED_SET}
                simEvents={simEvents}
                simGuardValues={simGuardValues}
                simLogs={simLogs}
                simCanStepBack={simCanStepBack}
                simCanStepForward={simCanStepForward}
                onSimToggleGuard={handleSimToggleGuard}
                onSimSendEvent={handleSimSendEvent}
                onSimStartFrom={handleSimStartFrom}
                onEnterSimulateMode={handleEnterSimulateMode}
                onSimStepBack={handleSimStepBack}
                onSimStepForward={handleSimStepForward}
                onSimReset={handleSimReset}
                onRegisterCanvasNav={handleRegisterCanvasNav}
                onChangeMachine={handleMachineEdit}
              />

              <RightPanel
                theme={theme}
                collapsed={!rightPanelOpen}
                onToggleCollapse={handleToggleRightPanel}
                activeTab={rightTab}
                onChangeTab={setRightTab}
                idea={activeDoc}
                baselineMachine={baselineMachine}
                machine={draftMachine}
                onChangeMachine={handleMachineEdit}
                simError={simError}
                simGuardValues={simGuardValues}
                simLogs={simLogs}
                onSimToggleGuard={handleSimToggleGuard}
                snapshots={snapshots}
                onCreateSnapshot={handleCreateSnapshot}
                onCompareSnapshot={handleCompareSnapshot}
                onRestoreSnapshot={handleRestoreSnapshot}
              />
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 text-slate-400">
              <p className="text-sm">{t.emptyWorkspacePrompt}</p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setPromptGuideOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/12 px-4 py-2 text-xs font-semibold text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300 dark:hover:bg-cyan-500/25"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  {t.guideBtnLabel}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCreateBlank(t.defaultFirstMachineTitle)}
                  className="rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  {t.emptyWorkspaceBtn}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Floating Toast Notification with Optional Inline Undo Action */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 flex items-center gap-2.5 rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur ${
            toast.tone === 'mcp'
              ? 'border-violet-500/40 bg-violet-950/90 text-violet-100'
              : toast.tone === 'error'
                ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
                : toast.tone === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                  : 'border-slate-700 bg-slate-900/95 text-slate-100'
          }`}
        >
          {toast.tone === 'mcp' && <Bot className="h-4 w-4 text-violet-400" />}
          <span>{toast.text}</span>
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                toast.onAction?.();
                setToast(null);
              }}
              className="rounded-md bg-cyan-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}

      {/* Modals */}
      <SupportModal open={supportOpen} onClose={() => setSupportOpen(false)} />
      <PromptGuideModal
        open={promptGuideOpen}
        onClose={() => {
          setPromptGuideOpen(false);
          try {
            localStorage.setItem(ONBOARDING_SEEN_KEY, '1');
          } catch {
            // Ignore storage error
          }
        }}
        onOpenMcpSetup={() => setMcpOpen(true)}
        workspaceInfo={workspaceInfo}
      />
      <McpSetupModal
        open={mcpOpen}
        onClose={() => setMcpOpen(false)}
        workspaceInfo={workspaceInfo}
      />
      <AboutModal
        open={aboutOpen}
        onClose={() => setAboutOpen(false)}
        workspaceInfo={workspaceInfo}
        availableUpdate={availableUpdate}
        checkingUpdate={checkingUpdate}
        upToDateChecked={upToDateChecked}
        onCheckForUpdates={() => void handleManualCheckUpdates()}
        onOpenUpdateModal={() => setUpdateModalOpen(true)}
      />
      <UpdateModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        update={availableUpdate}
        mode={envAdapter.mode}
        onInstallAndRestart={handleInstallUpdateAndRestart}
      />
    </div>
  );
}

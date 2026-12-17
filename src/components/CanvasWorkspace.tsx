import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type EdgeChange,
  type EdgeMarker,
  type EdgeMouseHandler,
  type NodeChange,
  type NodeMouseHandler,
  type OnNodeDrag,
} from '@xyflow/react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownUp,
  ArrowLeftRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  Eye,
  Gauge,
  GitBranch,
  Info,
  LayoutGrid,
  LocateFixed,
  Map as MapIcon,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
  Redo2,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  Trash2,
  Undo2,
  X,
  Zap,
} from 'lucide-react';
import type {
  HealthReport,
  NodeAiQuestion,
  StateMachineConfig,
  StateNodeConfig,
  StateNodeType,
  ThemeMode,
  TransitionTarget,
} from '../types';
import { normalizeActions, normalizeTransitionList } from '../types';
import {
  buildLayoutedGraph,
  buildRoundedOrthogonalPath,
  NODE_HEIGHT,
  NODE_WIDTH,
  type BundledTransitionItem,
  type LabelDensity,
  type LayoutDirection,
  type StudioEdge,
  type StudioNode,
} from '../lib/layout';
import type { AvailableEvent, SimLogEntry, SimOnDoneEvent } from '../lib/simulator';
import {
  collectStateIndex,
  formatCapacity,
  getParentEntryByPath,
  getStateByPath,
  hasNestedStates,
  resolveTargetPath,
  shortStateName,
} from '../lib/stateTree';
import { useI18n } from '../lib/i18n';
import { ContainerNode } from './ContainerNode';
import { StateNode } from './StateNode';
import { TransitionEdge } from './TransitionEdge';

const nodeTypes = { stateNode: StateNode, containerNode: ContainerNode };
const edgeTypes = { transitionEdge: TransitionEdge };
const EMPTY_ISSUES: NonNullable<HealthReport['nodeIssues'][string]> = [];

const arrowMarkerCache = new Map<string, EdgeMarker>();
function getCachedArrowMarker(color: string): EdgeMarker {
  let cached = arrowMarkerCache.get(color);
  if (!cached) {
    cached = {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color,
    };
    arrowMarkerCache.set(color, cached);
  }
  return cached;
}

const REGION_DOT_COLORS = [
  'bg-sky-500',
  'bg-violet-500',
  'bg-amber-500',
  'bg-teal-500',
  'bg-rose-500',
  'bg-indigo-500',
];

const DOCK_HEIGHT_STORAGE_KEY = 'logicforge:dock-height-v3';
const DOCK_FULL_HEIGHT = 316;
const MIN_DOCK_HEIGHT = 128;
const HOVER_DIM_DELAY_MS = 240;
const READABLE_OVERVIEW_MIN_ZOOM = 0.62;
const MIN_KEEP_ZOOM = 0.55;

function loadInitialDockHeight(): number {
  try {
    const raw = Number(localStorage.getItem(DOCK_HEIGHT_STORAGE_KEY));
    if (Number.isFinite(raw) && raw >= MIN_DOCK_HEIGHT && raw <= DOCK_FULL_HEIGHT) {
      return Math.round(raw);
    }
  } catch {
    // Ignore storage read errors
  }
  return DOCK_FULL_HEIGHT;
}

function getNodeAbsPos(n: StudioNode): { x: number; y: number } {
  return n.data.absPosition ?? n.position;
}

function getNodeDims(n: StudioNode): { width: number; height: number } {
  if (n.type === 'containerNode') {
    return { width: n.data.width, height: n.data.height };
  }
  return { width: NODE_WIDTH, height: NODE_HEIGHT };
}

interface CanvasWorkspaceProps {
  theme: ThemeMode;
  ideaId: string;
  machine: StateMachineConfig;
  health: HealthReport | null;
  isSimulateMode: boolean;
  simActiveState: string | null;
  simActivePaths: Set<string>;
  simActiveLeafPaths: string[];
  simLastOnDone: SimOnDoneEvent | null;
  simDone: boolean;
  simVisitedStates: Set<string>;
  simEvents: AvailableEvent[];
  simGuardValues: Record<string, boolean>;
  simLogs: SimLogEntry[];
  simCanStepBack: boolean;
  simCanStepForward: boolean;
  onSimToggleGuard: (guard: string, val: boolean) => void;
  onSimSendEvent: (rawEvent: string, displayLabel?: string) => void;
  onSimStartFrom: (stateId: string) => void;
  onEnterSimulateMode?: () => void;
  onSimStepBack: () => void;
  onSimStepForward: () => void;
  onSimReset: () => void;
  onRegisterCanvasNav?: (nav: {
    canBack: () => boolean;
    canForward: () => boolean;
    back: () => boolean;
    forward: () => boolean;
    hasBack: boolean;
    hasForward: boolean;
  }) => void;
  onChangeMachine: (next: StateMachineConfig) => void;
}

type DockTab = 'simulate' | 'inspect' | 'health';
type EditTarget = { kind: 'node'; id: string } | { kind: 'edge'; id: string } | null;

interface PendingConnection {
  source: string;
  target: string;
}

function classifyEventTone(event: string, kind: 'event' | 'after'): 'normal' | 'error' | 'timeout' {
  if (/(ERROR|ERR|FAIL|REJECT|ABORT|CANCEL)/i.test(event)) return 'error';
  if (kind === 'after' || /(TIMEOUT|EXPIRE|DEADLINE)/i.test(event)) return 'timeout';
  return 'normal';
}

function CanvasInner({
  theme,
  ideaId,
  machine,
  health,
  isSimulateMode,
  simActiveState,
  simActivePaths,
  simActiveLeafPaths,
  simLastOnDone,
  simDone,
  simVisitedStates,
  simEvents,
  simGuardValues,
  simLogs,
  simCanStepBack,
  simCanStepForward,
  onSimToggleGuard,
  onSimSendEvent,
  onSimStartFrom,
  onEnterSimulateMode,
  onSimStepBack,
  onSimStepForward,
  onSimReset,
  onRegisterCanvasNav,
  onChangeMachine,
}: CanvasWorkspaceProps) {
  const { t } = useI18n();
  const [nodes, setNodes, onNodesChange] = useNodesState<StudioNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<StudioEdge>([]);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('DOWN');
  const [labelDensity, setLabelDensity] = useState<LabelDensity>('compact');
  const [collapsedContainers, setCollapsedContainers] = useState<Set<string>>(() => new Set());
  const [hoveredStateId, setHoveredStateId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<StudioEdge | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget>(null);
  const [dockTab, setDockTab] = useState<DockTab>(() => (isSimulateMode ? 'simulate' : 'health'));
  const [dockOpen, setDockOpen] = useState<boolean>(() => isSimulateMode);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [dockHeight, setDockHeight] = useState<number>(loadInitialDockHeight);
  const [isResizingDock, setIsResizingDock] = useState(false);
  const [activeSimRegionPath, setActiveSimRegionPath] = useState<string | null>(null);
  const [pendingConn, setPendingConn] = useState<PendingConnection | null>(null);
  const [newEventName, setNewEventName] = useState('');
  const [newEventGuard, setNewEventGuard] = useState('');
  const [newEventActions, setNewEventActions] = useState('');
  const [showAddState, setShowAddState] = useState(false);
  const [newStateName, setNewStateName] = useState('');
  const [newStateAsync, setNewStateAsync] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);

  // Node rename + inline transition add state (no-JSON editing!)
  const [renameDraft, setRenameDraft] = useState('');
  const [inlineEvent, setInlineEvent] = useState('');
  const [inlineTarget, setInlineTarget] = useState('');
  const [inlineGuard, setInlineGuard] = useState('');

  // Auto-play happy path in Simulation Mode
  const [autoPlaying, setAutoPlaying] = useState(false);

  // Hovering a Next-Step event button isolates animation to that single branch & dims all others
  const [hoveredSimPreview, setHoveredSimPreview] = useState<{
    source: string;
    target: string;
  } | null>(null);

  // Per-node Ask AI (MCP Q&A) input, copy feedback & floating Q&A popover toggle
  const [askAiDraft, setAskAiDraft] = useState('');
  const [copiedQuestionId, setCopiedQuestionId] = useState<string | null>(null);
  const [aiQaPopoverOpen, setAiQaPopoverOpen] = useState(false);

  const { fitBounds, setViewport, getViewport } = useReactFlow();
  const canvasContainerRef = useRef<HTMLDivElement | null>(null);
  const nodesRef = useRef<StudioNode[]>(nodes);
  nodesRef.current = nodes;
  const isSimulateModeRef = useRef(isSimulateMode);
  isSimulateModeRef.current = isSimulateMode;
  const simActiveStateRef = useRef(simActiveState);
  simActiveStateRef.current = simActiveState;
  const onChangeMachineRef = useRef(onChangeMachine);
  onChangeMachineRef.current = onChangeMachine;
  const layoutSeqRef = useRef(0);
  const needsFitRef = useRef(true);
  const prevIdeaIdRef = useRef<string>(ideaId);
  const prevModeIdeaIdRef = useRef<string>(ideaId);
  const prevAutoFollowIdeaRef = useRef<string>(ideaId);
  const prevMachineKeyRef = useRef<string>('');
  const prevSimulateModeRef = useRef(isSimulateMode);
  const pendingRestoreViewportRef = useRef<{ x: number; y: number; zoom: number } | null>(null);
  const ideaUiStateRef = useRef<
    Map<
      string,
      {
        activeRegionPath: string | null;
        selectedStateId: string | null;
        dockTab: DockTab;
        dockOpen: boolean;
        dockCollapsed: boolean;
        collapsedContainers: Set<string>;
        layoutDirection: LayoutDirection;
        viewport: { x: number; y: number; zoom: number } | null;
      }
    >
  >(new Map());
  const dockTabRef = useRef(dockTab);
  dockTabRef.current = dockTab;
  const dockOpenRef = useRef(dockOpen);
  dockOpenRef.current = dockOpen;
  const dockCollapsedRef = useRef(dockCollapsed);
  dockCollapsedRef.current = dockCollapsed;
  const collapsedContainersRef = useRef(collapsedContainers);
  collapsedContainersRef.current = collapsedContainers;
  const layoutDirectionRef = useRef(layoutDirection);
  layoutDirectionRef.current = layoutDirection;
  const skipCameraForStateRef = useRef<string | null>(null);
  const lastFollowedSimStateRef = useRef<string | null>(null);
  const prevSimLeafPathsRef = useRef<string[]>([]);
  const pendingStartFocusNodeRef = useRef<string | null>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSimRegionPathRef = useRef<string | null>(activeSimRegionPath);
  activeSimRegionPathRef.current = activeSimRegionPath;

  const clearHoverFocusImmediate = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoveredStateId(null);
    setHoveredEdgeId(null);
  }, []);

  const scheduleHoverState = useCallback((stateId: string) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      setHoveredEdgeId(null);
      setHoveredStateId(stateId);
    }, HOVER_DIM_DELAY_MS);
  }, []);

  const scheduleHoverEdge = useCallback((edgeId: string) => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      setHoveredStateId(null);
      setHoveredEdgeId(edgeId);
    }, HOVER_DIM_DELAY_MS);
  }, []);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) {
        clearTimeout(hoverTimerRef.current);
      }
    };
  }, []);

  // Chrome DevTools-style draggable resize handle for the Bottom Dock
  // Default height = exact full component height (zero outer scrollbar);
  // Dragging down shrinks viewport and enables outer scrolling without squishing components;
  // Dragging up is strictly capped at DOCK_FULL_HEIGHT (never taller than overall content!).
  const handleDockResizeMouseDown = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      e.preventDefault();
      const startY = e.clientY;
      const startHeight = dockHeight;
      const maxHeight = DOCK_FULL_HEIGHT;
      setIsResizingDock(true);

      const prevCursor = document.body.style.cursor;
      const prevUserSelect = document.body.style.userSelect;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';

      let latestHeight = startHeight;
      const onMouseMove = (ev: MouseEvent) => {
        const delta = startY - ev.clientY;
        latestHeight = Math.min(maxHeight, Math.max(MIN_DOCK_HEIGHT, Math.round(startHeight + delta)));
        setDockHeight(latestHeight);
      };
      const onMouseUp = () => {
        setIsResizingDock(false);
        document.body.style.cursor = prevCursor;
        document.body.style.userSelect = prevUserSelect;
        window.removeEventListener('mousemove', onMouseMove);
        window.removeEventListener('mouseup', onMouseUp);
        try {
          localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(latestHeight));
        } catch {
          // Ignore storage write errors
        }
      };

      window.addEventListener('mousemove', onMouseMove);
      window.addEventListener('mouseup', onMouseUp);
    },
    [dockHeight],
  );

  const handleDockResizeDoubleClick = useCallback(() => {
    setDockHeight(DOCK_FULL_HEIGHT);
    try {
      localStorage.setItem(DOCK_HEIGHT_STORAGE_KEY, String(DOCK_FULL_HEIGHT));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const stateIndex = useMemo(() => collectStateIndex(machine), [machine]);
  const allStateIds = stateIndex.paths;
  const isHierarchicalMachine = useMemo(() => hasNestedStates(machine), [machine]);

  // Intra-canvas state/region navigation history so ← / → (Alt+← / Alt+→ / Cmd+[ / Cmd+] / mouse side buttons)
  // always work seamlessly while inspecting states inside a single machine!
  const [navHistoryBack, setNavHistoryBack] = useState<string[]>([]);
  const [navHistoryForward, setNavHistoryForward] = useState<string[]>([]);
  const navBackRef = useRef<string[]>(navHistoryBack);
  navBackRef.current = navHistoryBack;
  const navForwardRef = useRef<string[]>(navHistoryForward);
  navForwardRef.current = navHistoryForward;
  const selectedStateIdRef = useRef<string | null>(selectedStateId);
  selectedStateIdRef.current = selectedStateId;

  const handleToggleContainerCollapse = useCallback((statePath: string) => {
    setCollapsedContainers((prev) => {
      const next = new Set(prev);
      if (next.has(statePath)) next.delete(statePath);
      else next.add(statePath);
      return next;
    });
  }, []);

  // Primary focus path for simulation camera:
  // - single active leaf -> that leaf path
  // - multiple active leaves (parallel) -> deepest common ancestor container (or null if root machine itself is parallel)
  const primarySimFocusPath = useMemo(() => {
    if (!isSimulateMode || simActiveLeafPaths.length === 0) return null;
    if (simActiveLeafPaths.length === 1) return simActiveLeafPaths[0]!;
    const splitPaths = simActiveLeafPaths.map((p) => p.split('.'));
    const first = splitPaths[0]!;
    const common: string[] = [];
    for (let i = 0; i < first.length; i++) {
      const seg = first[i]!;
      if (splitPaths.every((sp) => sp[i] === seg)) {
        common.push(seg);
      } else {
        break;
      }
    }
    return common.length > 0 ? common.join('.') : null;
  }, [isSimulateMode, simActiveLeafPaths]);

  const isMultiRegionActive = isSimulateMode && simActiveLeafPaths.length > 1;
  const simCameraKey = useMemo(() => {
    if (!isSimulateMode || simActiveLeafPaths.length === 0) return null;
    if (simActiveLeafPaths.length > 1) {
      return primarySimFocusPath ? `parallel:${primarySimFocusPath}` : 'parallel:__root__';
    }
    return simActiveLeafPaths[0]!;
  }, [isSimulateMode, simActiveLeafPaths, primarySimFocusPath]);

  const isPathInsideParallel = useCallback(
    (path: string | null): boolean => {
      if (!path) return machine.type === 'parallel';
      if (machine.type === 'parallel') return true;
      let curr: string | null = path;
      while (curr) {
        const info = stateIndex.nodes.get(curr);
        if (info?.effType === 'parallel') return true;
        curr = info?.parent ?? null;
      }
      return false;
    },
    [machine.type, stateIndex],
  );

  // Resolve the enclosing parallel region path for any state or region container itself
  const findRegionPathForState = useCallback(
    (statePath: string | null): string | null => {
      if (!statePath) return null;
      let curr: string | null = statePath;
      while (curr) {
        const info = stateIndex.nodes.get(curr);
        if (info?.isRegion) return info.path;
        curr = info?.parent ?? null;
      }
      return null;
    },
    [stateIndex],
  );

  const primarySimFocusPathRef = useRef(primarySimFocusPath);
  primarySimFocusPathRef.current = primarySimFocusPath;
  const simCameraKeyRef = useRef(simCameraKey);
  simCameraKeyRef.current = simCameraKey;
  const simActiveLeafPathsRef = useRef(simActiveLeafPaths);
  simActiveLeafPathsRef.current = simActiveLeafPaths;
  const simActivePathsRef = useRef(simActivePaths);
  simActivePathsRef.current = simActivePaths;

  // Clear stale hover/preview/selection whenever simulation steps or mode toggles so jumping
  // from an upstream node to a downstream node NEVER leaves the newly centered canvas dimmed!
  useEffect(() => {
    setHoveredSimPreview(null);
    clearHoverFocusImmediate();
  }, [simActiveState, isSimulateMode, clearHoverFocusImmediate]);

  // Sync rename input whenever editing node changes
  const editingNodeId = editTarget?.kind === 'node' ? editTarget.id : null;
  useEffect(() => {
    setRenameDraft(editingNodeId ? shortStateName(editingNodeId) : '');
    setInlineEvent('');
    setInlineGuard('');
    const otherStates = allStateIds.filter((id) => id !== editingNodeId);
    setInlineTarget(otherStates[0] ?? editingNodeId ?? '');
  }, [editingNodeId, allStateIds]);

  // Escape closes on-demand edit drawer or popovers cleanly
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (editTarget) {
        setEditTarget(null);
      } else if (pendingConn) {
        setPendingConn(null);
      } else if (showAddState) {
        setShowAddState(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editTarget, pendingConn, showAddState]);

  // Clear editTarget if the edited node/edge was deleted
  useEffect(() => {
    if (editTarget?.kind === 'node' && !getStateByPath(machine, editTarget.id)) {
      setEditTarget(null);
    }
  }, [editTarget, machine]);

  // Stop auto-play if exiting simulate mode or reaching final state
  useEffect(() => {
    if (!isSimulateMode || simDone) {
      setAutoPlaying(false);
    }
  }, [isSimulateMode, simDone]);

  // Auto-play driver: steps smoothly along the primary non-error happy path every 950ms
  useEffect(() => {
    if (!autoPlaying || !isSimulateMode || simDone) return;

    const timer = setTimeout(() => {
      const enabled = simEvents.filter((ev) => ev.targets.some((t) => t.guardSatisfied));
      if (enabled.length === 0) {
        setAutoPlaying(false);
        return;
      }

      // Prefer normal (non-error, non-timeout) event leading to an unvisited state
      const scoreEvent = (ev: AvailableEvent): number => {
        const tone = classifyEventTone(ev.event, ev.kind);
        const branch = ev.targets.find((t) => t.guardSatisfied);
        const targetPath = branch?.resolvedTargetPath ?? '';
        const isSelf = targetPath === ev.sourcePath;
        const unvisited = targetPath && !simVisitedStates.has(targetPath);
        let score = 0;
        if (tone === 'normal') score += 100;
        else if (tone === 'timeout') score += 20;
        if (unvisited) score += 50;
        if (!isSelf) score += 30;
        if (getStateByPath(machine, targetPath)?.type === 'final' && tone === 'normal') score += 10;
        return score;
      };

      const best = [...enabled].sort((a, b) => scoreEvent(b) - scoreEvent(a))[0];
      if (!best) {
        setAutoPlaying(false);
        return;
      }

      const rawTrigger = best.kind === 'after' ? `__AFTER_${best.event}` : best.event;
      const display = best.kind === 'after' ? `⏱ after ${best.event}ms` : best.event;
      onSimSendEvent(rawTrigger, display);
    }, 950);

    return () => clearTimeout(timer);
  }, [
    autoPlaying,
    isSimulateMode,
    simDone,
    simEvents,
    simActiveState,
    simVisitedStates,
    machine.states,
    onSimSendEvent,
  ]);

  const fitFullGraph = useCallback(
    (graphNodes: StudioNode[], graphEdges: StudioEdge[], duration = 280) => {
      if (graphNodes.length === 0) return;
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      for (const n of graphNodes) {
        const abs = getNodeAbsPos(n);
        const dims = getNodeDims(n);
        minX = Math.min(minX, abs.x);
        minY = Math.min(minY, abs.y);
        maxX = Math.max(maxX, abs.x + dims.width);
        maxY = Math.max(maxY, abs.y + dims.height);
      }

      for (const e of graphEdges) {
        for (const pt of e.data?.elkPoints ?? []) {
          minX = Math.min(minX, pt.x - 20);
          minY = Math.min(minY, pt.y - 20);
          maxX = Math.max(maxX, pt.x + 20);
          maxY = Math.max(maxY, pt.y + 20);
        }
        if (e.data?.elkLabelPos) {
          const halfW = labelDensity === 'compact' ? 76 : 104;
          minX = Math.min(minX, e.data.elkLabelPos.x - halfW);
          maxX = Math.max(maxX, e.data.elkLabelPos.x + halfW);
          minY = Math.min(minY, e.data.elkLabelPos.y - 18);
          maxY = Math.max(maxY, e.data.elkLabelPos.y + 18);
        }
        if (e.data?.isSelfLoop) {
          const src = graphNodes.find((n) => n.id === e.source);
          if (src) {
            const srcAbs = getNodeAbsPos(src);
            const srcDims = getNodeDims(src);
            maxX = Math.max(maxX, srcAbs.x + srcDims.width + 120);
          }
        }
      }

      const padX = 24;
      const padTop = 22;
      const padBottom = 24;
      void fitBounds(
        {
          x: minX - padX,
          y: minY - padTop,
          width: Math.max(260, maxX - minX + padX * 2),
          height: Math.max(200, maxY - minY + padTop + padBottom),
        },
        { padding: 0.04, duration },
      );
    },
    [fitBounds, labelDensity],
  );

  const fitFullGraphRef = useRef(fitFullGraph);
  fitFullGraphRef.current = fitFullGraph;

  /**
   * Smoothly positions `stateId` at the horizontal center and upper 1/3 of the visible canvas pane
   * with a crisp, readable zoom level so both incoming context and outgoing branches remain clear.
   * Uses `nodesRef` so this callback NEVER invalidates when ReactFlow measures node dimensions.
   */
  const focusNodeUpperThird = useCallback(
    (stateId: string, graphNodes?: StudioNode[], duration = 340) => {
      const list = graphNodes ?? nodesRef.current;
      // If a child inside a collapsed container is requested, fall back to its visible ancestor
      let target = list.find((n) => n.id === stateId);
      if (!target && stateId.includes('.')) {
        const parts = stateId.split('.');
        for (let i = parts.length - 1; i >= 1; i--) {
          const ancestor = parts.slice(0, i).join('.');
          target = list.find((n) => n.id === ancestor);
          if (target) break;
        }
      }
      const container = canvasContainerRef.current;
      if (!target || !container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      const abs = getNodeAbsPos(target);
      const dims = getNodeDims(target);

      if (target.type === 'containerNode' && !target.data.isCollapsed) {
        // Fit the entire container comfortably (even wide 5+ region parallel containers!) so all regions remain visible side-by-side
        const fitZoom = Math.min((w - 56) / dims.width, (h - 64) / dims.height);
        const zoom = Math.min(0.98, Math.max(0.1, fitZoom));
        const gx = abs.x + dims.width / 2;
        const gy = abs.y + dims.height / 2;
        const x = w * 0.5 - gx * zoom;
        const y = h * 0.48 - gy * zoom;
        void setViewport({ x, y, zoom }, { duration });
        return;
      }

      const zoom = Math.min(1.06, Math.max(0.84, Math.min(w / 760, h / 460)));
      const gx = abs.x + dims.width / 2;
      const gy = abs.y + dims.height / 2;
      const x = w * 0.5 - gx * zoom;
      const y = h * (1 / 3) - gy * zoom;
      void setViewport({ x, y, zoom }, { duration });
    },
    [setViewport],
  );

  /**
   * Smoothly pans `stateId` to horizontal center and upper 1/3 of the visible canvas pane.
   * - If current zoom is already readable (>= MIN_KEEP_ZOOM), PRESERVES exact zoom (zero zoom jump!).
   * - If currently zoomed way out (e.g. after clicking "All Regions" overview), lifts to crisp readable zoom.
   */
  const panNodeToUpperThirdKeepingZoom = useCallback(
    (stateId: string, graphNodes?: StudioNode[], duration = 340) => {
      const list = graphNodes ?? nodesRef.current;
      let target = list.find((n) => n.id === stateId);
      if (!target && stateId.includes('.')) {
        const parts = stateId.split('.');
        for (let i = parts.length - 1; i >= 1; i--) {
          const ancestor = parts.slice(0, i).join('.');
          target = list.find((n) => n.id === ancestor);
          if (target) break;
        }
      }
      const container = canvasContainerRef.current;
      if (!target || !container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      const abs = getNodeAbsPos(target);
      const dims = getNodeDims(target);
      const { zoom: currentZoom } = getViewport();
      const readableZoom = Math.min(1.0, Math.max(0.84, Math.min(w / 760, h / 460)));
      const zoom = currentZoom >= MIN_KEEP_ZOOM ? currentZoom : readableZoom;
      const gx = abs.x + dims.width / 2;
      const gy = abs.y + dims.height / 2;
      const x = w * 0.5 - gx * zoom;
      const y = h * (1 / 3) - gy * zoom;
      void setViewport({ x, y, zoom }, { duration });
    },
    [getViewport, setViewport],
  );

  // Explicit "Simulate from Selected Node" handler (available in both Design & Simulate inspect bars)
  const handleStartSimFromNode = useCallback(
    (stateId: string) => {
      if (!getStateByPath(machine, stateId)) return;
      setAutoPlaying(false);
      setHoveredSimPreview(null);
      setEditTarget(null);
      setDockOpen(true);
      setDockCollapsed(false);
      setDockTab('simulate');

      // If starting inside a parallel region, switch the bottom region selector to that region right away
      const regionPath = findRegionPathForState(stateId);
      if (regionPath) {
        activeSimRegionPathRef.current = regionPath;
        setActiveSimRegionPath(regionPath);
      }

      const targetNode = nodesRef.current.find((n) => n.id === stateId);
      pendingStartFocusNodeRef.current =
        targetNode?.type === 'containerNode' ? null : stateId;
      skipCameraForStateRef.current = null;
      lastFollowedSimStateRef.current = null;

      onSimStartFrom(stateId);
      if (!isSimulateModeRef.current) {
        onEnterSimulateMode?.();
      } else if (targetNode?.type === 'containerNode') {
        setTimeout(() => focusNodeUpperThird(stateId, nodesRef.current, 340), 90);
      } else {
        setTimeout(() => panNodeToUpperThirdKeepingZoom(stateId, nodesRef.current, 340), 90);
      }
    },
    [
      machine,
      findRegionPathForState,
      onSimStartFrom,
      onEnterSimulateMode,
      focusNodeUpperThird,
      panNodeToUpperThirdKeepingZoom,
    ],
  );

  /**
   * Explicitly zooms out to show ALL active parallel regions side-by-side (invoked by the "All Regions" button).
   */
  const focusAllRegionsOverview = useCallback(
    (graphNodes?: StudioNode[], duration = 340) => {
      const list = graphNodes ?? nodesRef.current;
      const focusPath = primarySimFocusPathRef.current;
      const activeLeaves = simActiveLeafPathsRef.current;
      const activeSet = simActivePathsRef.current;

      if (focusPath) {
        focusNodeUpperThird(focusPath, list, duration);
        return;
      }

      if (activeLeaves.length > 1 && list.length > 0) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;

        for (const n of list) {
          if (!activeSet.has(n.id)) continue;
          const abs = getNodeAbsPos(n);
          const dims = getNodeDims(n);
          minX = Math.min(minX, abs.x);
          minY = Math.min(minY, abs.y);
          maxX = Math.max(maxX, abs.x + dims.width);
          maxY = Math.max(maxY, abs.y + dims.height);
        }

        if (Number.isFinite(minX)) {
          const pad = 28;
          void fitBounds(
            {
              x: minX - pad,
              y: minY - pad,
              width: Math.max(260, maxX - minX + pad * 2),
              height: Math.max(200, maxY - minY + pad * 2),
            },
            { padding: 0.05, duration },
          );
          return;
        }
      }

      if (activeLeaves[0]) {
        focusNodeUpperThird(activeLeaves[0], list, duration);
      }
    },
    [focusNodeUpperThird, fitBounds],
  );

  /**
   * Smart readable focus on entering / resetting simulation:
   * - For single active states: focuses that node at crisp readable zoom (upper 1/3).
   * - For parallel states (`activeLeaves.length > 1`):
   *   - Checks if fitting all active regions stays legible (`fitZoom >= READABLE_OVERVIEW_MIN_ZOOM`).
   *   - If YES (compact 2-region machine on wide canvas), fits the container comfortably.
   *   - If NO (wide 3–5+ region machine where fitting would shrink to tiny unreadable smudges),
   *     focuses the currently selected region's active leaf (or first active region's initial leaf)
   *     at crisp readable zoom (~0.84–1.0x, upper 1/3) so the user immediately sees where they are!
   */
  const focusActiveSimulationView = useCallback(
    (graphNodes?: StudioNode[], duration = 340) => {
      const list = graphNodes ?? nodesRef.current;
      const focusPath = primarySimFocusPathRef.current;
      const activeLeaves = simActiveLeafPathsRef.current;
      const activeSet = simActivePathsRef.current;

      if (activeLeaves.length > 1) {
        // Resolve the preferred leaf for the currently focused region (or first active leaf)
        const preferredRegion =
          activeSimRegionPathRef.current ??
          findRegionPathForState(selectedStateIdRef.current);
        const preferredLeaf =
          (preferredRegion
            ? activeLeaves.find(
                (leaf) => leaf === preferredRegion || leaf.startsWith(`${preferredRegion}.`),
              )
            : null) ?? activeLeaves[0];

        const container = canvasContainerRef.current;
        const w = container?.clientWidth ?? 0;
        const h = container?.clientHeight ?? 0;

        let overviewWidth = 0;
        let overviewHeight = 0;
        if (focusPath) {
          const targetContainer = list.find((n) => n.id === focusPath);
          if (targetContainer && targetContainer.type === 'containerNode' && !targetContainer.data.isCollapsed) {
            const dims = getNodeDims(targetContainer);
            overviewWidth = dims.width;
            overviewHeight = dims.height;
          }
        } else {
          let minX = Infinity;
          let minY = Infinity;
          let maxX = -Infinity;
          let maxY = -Infinity;
          for (const n of list) {
            if (!activeSet.has(n.id)) continue;
            const abs = getNodeAbsPos(n);
            const dims = getNodeDims(n);
            minX = Math.min(minX, abs.x);
            minY = Math.min(minY, abs.y);
            maxX = Math.max(maxX, abs.x + dims.width);
            maxY = Math.max(maxY, abs.y + dims.height);
          }
          if (Number.isFinite(minX)) {
            overviewWidth = maxX - minX + 56;
            overviewHeight = maxY - minY + 56;
          }
        }

        const fitZoom =
          w > 0 && h > 0 && overviewWidth > 0 && overviewHeight > 0
            ? Math.min((w - 56) / overviewWidth, (h - 64) / overviewHeight)
            : 0;

        if (fitZoom >= READABLE_OVERVIEW_MIN_ZOOM) {
          focusAllRegionsOverview(list, duration);
          return;
        }

        // Too wide to fit legibly: focus the active region's leaf at crisp readable zoom!
        if (preferredLeaf) {
          focusNodeUpperThird(preferredLeaf, list, duration);
          return;
        }
      }

      if (focusPath) {
        focusNodeUpperThird(focusPath, list, duration);
        return;
      }

      if (activeLeaves[0]) {
        focusNodeUpperThird(activeLeaves[0], list, duration);
      }
    },
    [findRegionPathForState, focusAllRegionsOverview, focusNodeUpperThird],
  );

  const runLayout = useCallback(
    async (
      direction: LayoutDirection,
      forceElk: boolean,
      shouldFit: boolean,
      clearPersistedPositions = false,
    ) => {
      const seq = ++layoutSeqRef.current;
      const result = await buildLayoutedGraph(machine, {
        health: null,
        simActiveState: null,
        simVisitedStates: undefined,
        collapsedContainers,
        layoutDirection: direction,
        labelDensity,
        forceElkLayout: forceElk,
      });
      if (seq !== layoutSeqRef.current) return;

      // Preserve React Flow 12 `measured` dimensions on existing nodes so nodes NEVER flash visibility:hidden
      setNodes((prev) => {
        const prevById = new Map(prev.map((n) => [n.id, n]));
        return result.nodes.map((nextNode) => {
          const existing = prevById.get(nextNode.id);
          // For containers whose dimensions changed (collapse/expand), let ReactFlow re-measure cleanly
          if (
            existing?.measured &&
            existing.type === nextNode.type &&
            existing.initialWidth === nextNode.initialWidth &&
            existing.initialHeight === nextNode.initialHeight
          ) {
            return { ...nextNode, measured: existing.measured };
          }
          return nextNode;
        });
      });
      setEdges(result.edges);

      if (clearPersistedPositions) {
        const next = structuredClone(machine);
        for (const st of Object.values(next.states)) {
          if (st.meta && 'position' in st.meta) {
            delete st.meta.position;
          }
        }
        onChangeMachineRef.current(next);
      }

      if (pendingRestoreViewportRef.current) {
        const savedVp = pendingRestoreViewportRef.current;
        pendingRestoreViewportRef.current = null;
        needsFitRef.current = false;
        requestAnimationFrame(() => {
          void setViewport(savedVp, { duration: 180 });
        });
      } else if (shouldFit || needsFitRef.current) {
        needsFitRef.current = false;
        requestAnimationFrame(() => {
          if (isSimulateModeRef.current && simActiveLeafPathsRef.current.length > 0) {
            focusActiveSimulationView(result.nodes, 300);
          } else {
            fitFullGraphRef.current(result.nodes, result.edges, 260);
          }
        });
      }
    },
    [machine, collapsedContainers, labelDensity, setNodes, setEdges, setViewport, focusActiveSimulationView],
  );

  // Per-idea isolated canvas state (region selection, selected node, dock state, collapsed containers, direction, viewport)
  useEffect(() => {
    const prevIdea = prevIdeaIdRef.current;
    if (prevIdea !== ideaId) {
      // Save outgoing idea's complete canvas UI state & viewport
      ideaUiStateRef.current.set(prevIdea, {
        activeRegionPath: activeSimRegionPathRef.current,
        selectedStateId: selectedStateIdRef.current,
        dockTab: dockTabRef.current,
        dockOpen: dockOpenRef.current,
        dockCollapsed: dockCollapsedRef.current,
        collapsedContainers: new Set(collapsedContainersRef.current),
        layoutDirection: layoutDirectionRef.current,
        viewport: getViewport(),
      });
      prevIdeaIdRef.current = ideaId;
      prevModeIdeaIdRef.current = ideaId;
      prevSimulateModeRef.current = isSimulateModeRef.current;

      const restored = ideaUiStateRef.current.get(ideaId);
      setSelectedEdge(null);
      setEditTarget(null);
      setNavHistoryBack([]);
      setNavHistoryForward([]);
      setAutoPlaying(false);
      setHoveredSimPreview(null);
      clearHoverFocusImmediate();
      skipCameraForStateRef.current = null;
      lastFollowedSimStateRef.current = isSimulateModeRef.current ? simCameraKeyRef.current : null;

      if (restored) {
        activeSimRegionPathRef.current = restored.activeRegionPath;
        setActiveSimRegionPath(restored.activeRegionPath);
        setSelectedStateId(restored.selectedStateId);
        setDockTab(restored.dockTab);
        setDockOpen(restored.dockOpen);
        setDockCollapsed(restored.dockCollapsed);
        setCollapsedContainers(new Set(restored.collapsedContainers));
        setLayoutDirection(restored.layoutDirection);
        pendingRestoreViewportRef.current = restored.viewport;
        needsFitRef.current = false;
      } else {
        activeSimRegionPathRef.current = null;
        setActiveSimRegionPath(null);
        setSelectedStateId(null);
        setDockTab(isSimulateModeRef.current ? 'simulate' : 'health');
        setDockOpen(isSimulateModeRef.current);
        setDockCollapsed(false);
        setCollapsedContainers(new Set());
        pendingRestoreViewportRef.current = null;
        needsFitRef.current = true;
      }
      prevMachineKeyRef.current = `${ideaId}::${machine.id}::${restored?.layoutDirection ?? layoutDirectionRef.current}`;
    } else {
      const key = `${ideaId}::${machine.id}::${layoutDirection}`;
      if (prevMachineKeyRef.current !== key) {
        prevMachineKeyRef.current = key;
        needsFitRef.current = true;
      }
    }
    void runLayout(layoutDirection, false, false);
  }, [ideaId, runLayout, layoutDirection, machine.id, getViewport, clearHoverFocusImmediate]);

  // Manage mode boundary & viewport preservation cleanly when toggling Design <-> Simulate Mode (within the SAME idea!)
  useEffect(() => {
    if (prevModeIdeaIdRef.current !== ideaId) {
      prevModeIdeaIdRef.current = ideaId;
      prevSimulateModeRef.current = isSimulateMode;
      return;
    }
    const prev = prevSimulateModeRef.current;
    prevSimulateModeRef.current = isSimulateMode;
    if (isSimulateMode && !prev) {
      // Design -> Simulate:
      setEditTarget(null);
      setDockOpen(true);
      setDockCollapsed(false);
      setDockTab('simulate');

      if (selectedStateId && getStateByPath(machine, selectedStateId)) {
        const startsInParallel = isPathInsideParallel(selectedStateId);
        if (startsInParallel) {
          const regionPath = findRegionPathForState(selectedStateId);
          if (regionPath) {
            activeSimRegionPathRef.current = regionPath;
            setActiveSimRegionPath(regionPath);
          }
          // Parallel statechart: smoothly focus at readable zoom on the selected region's active node (or overview if compact)
          skipCameraForStateRef.current = null;
          lastFollowedSimStateRef.current = null;
        } else {
          // Flat / single-leaf state: preserve Design viewport pan/zoom while starting from the selected node
          skipCameraForStateRef.current = selectedStateId;
          lastFollowedSimStateRef.current = selectedStateId;
        }
        if (!simActivePaths.has(selectedStateId)) {
          onSimStartFrom(selectedStateId);
        }
      } else if (
        !isMultiRegionActive &&
        (simLogs.length > 0 || (simActiveState && !simActivePaths.has(machine.initial)))
      ) {
        // Flat machine already mid-simulation: preserve viewport pan/zoom
        skipCameraForStateRef.current = primarySimFocusPath ?? simActiveState ?? machine.initial;
        lastFollowedSimStateRef.current = primarySimFocusPath ?? simActiveState;
      } else {
        // Fresh entry OR parallel machine: fit all active regions / glide to initial start node
        skipCameraForStateRef.current = null;
        lastFollowedSimStateRef.current = null;
      }
    } else if (!isSimulateMode && prev) {
      // Simulate -> Design: preserve exact viewport position & zoom (no forced refit!)
      skipCameraForStateRef.current = null;
      lastFollowedSimStateRef.current = null;
      if (dockTab === 'simulate') {
        if (selectedStateId || selectedEdge) {
          setDockTab('inspect');
        } else {
          setDockOpen(false);
        }
      }
    }
  }, [isSimulateMode]);

  const hasLayoutNodes = nodes.length > 0;

  // Auto-follow simulation transitions:
  // - Entering a parallel container -> fit ALL active regions cleanly
  // - Stepping INSIDE a parallel region (a leaf state changed while staying in the same parallel container) ->
  //   preserve exact current zoom ratio and glide the newly reached node to upper-1/3 horizontal center!
  // - Stepping flat/single-leaf states -> center at upper-1/3
  useEffect(() => {
    const prevLeaves = prevSimLeafPathsRef.current;
    prevSimLeafPathsRef.current = simActiveLeafPaths;

    // Never treat switching between ideas as an intra-idea simulation transition!
    if (prevAutoFollowIdeaRef.current !== ideaId) {
      prevAutoFollowIdeaRef.current = ideaId;
      return;
    }

    if (!isSimulateMode || !simCameraKey || !hasLayoutNodes) return;

    // Explicit "Simulate from Selected Node" target takes precedence once
    if (pendingStartFocusNodeRef.current) {
      const explicitTarget = pendingStartFocusNodeRef.current;
      if (simActivePaths.has(explicitTarget)) {
        pendingStartFocusNodeRef.current = null;
        lastFollowedSimStateRef.current = simCameraKey;
        const timer = setTimeout(() => {
          panNodeToUpperThirdKeepingZoom(explicitTarget, nodesRef.current, 340);
        }, 90);
        return () => clearTimeout(timer);
      }
    }

    // Detect if a region stepped to a new leaf while staying inside the same parallel container!
    if (isMultiRegionActive && lastFollowedSimStateRef.current === simCameraKey) {
      const prevSet = new Set(prevLeaves);
      const newlyEnteredLeaves = simActiveLeafPaths.filter((p) => !prevSet.has(p));
      if (newlyEnteredLeaves.length > 0) {
        const targetLeaf = newlyEnteredLeaves[0]!;
        // Auto-sync the Bottom Dock region selector to the region that just transitioned
        const steppedRegion = findRegionPathForState(targetLeaf);
        if (steppedRegion) {
          activeSimRegionPathRef.current = steppedRegion;
          setActiveSimRegionPath(steppedRegion);
        }
        const timer = setTimeout(() => {
          panNodeToUpperThirdKeepingZoom(targetLeaf, nodesRef.current, 340);
        }, 80);
        return () => clearTimeout(timer);
      }
      return;
    }

    // For parallel states (>1 active leaf), NEVER skip initial camera fitting — ensure every active region is visible!
    if (isMultiRegionActive) {
      skipCameraForStateRef.current = null;
    } else if (skipCameraForStateRef.current !== null) {
      if (
        primarySimFocusPath === skipCameraForStateRef.current ||
        simActivePaths.has(skipCameraForStateRef.current)
      ) {
        skipCameraForStateRef.current = null;
        lastFollowedSimStateRef.current = simCameraKey;
      }
      // Preserve current viewport pan & zoom while settling on preserved/selected flat state
      return;
    }

    if (lastFollowedSimStateRef.current === simCameraKey) return;

    const timer = setTimeout(() => {
      lastFollowedSimStateRef.current = simCameraKey;
      focusActiveSimulationView(nodesRef.current, 360);
    }, 90);
    return () => clearTimeout(timer);
  }, [
    ideaId,
    isSimulateMode,
    simCameraKey,
    isMultiRegionActive,
    primarySimFocusPath,
    simActiveLeafPaths,
    simActivePaths,
    findRegionPathForState,
    hasLayoutNodes,
    focusActiveSimulationView,
    panNodeToUpperThirdKeepingZoom,
  ]);

  const toggleDirection = () => {
    const nextDir: LayoutDirection = layoutDirection === 'DOWN' ? 'RIGHT' : 'DOWN';
    setLayoutDirection(nextDir);
    void runLayout(nextDir, true, true, true);
  };

  const handleNodeDragStop: OnNodeDrag<StudioNode> = useCallback(
    (_event, draggedNode) => {
      // Hierarchical statecharts stay ELK-aligned (nodes are non-draggable so dragging anywhere pans cleanly!)
      if (hasNestedStates(machine)) return;
      const next = structuredClone(machine);
      // Persist ALL nodes' current positions together so a single drag stays put AND Cmd/Ctrl+Z cleanly restores it!
      for (const n of nodesRef.current) {
        const st = getStateByPath(next, n.id);
        if (!st) continue;
        const pos = n.id === draggedNode.id ? draggedNode.position : n.position;
        st.meta = {
          ...(st.meta ?? {}),
          position: {
            x: Math.round(pos.x),
            y: Math.round(pos.y),
          },
        };
      }
      onChangeMachine(next);
    },
    [machine, onChangeMachine],
  );

  const handleConnect = useCallback((conn: Connection) => {
    if (!conn.source || !conn.target) return;
    setPendingConn({ source: conn.source, target: conn.target });
    setNewEventName('');
    setNewEventGuard('');
    setNewEventActions('');
  }, []);

  const commitConnection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingConn) return;
    const eventKey = newEventName
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_');
    if (!eventKey) return;

    const next = structuredClone(machine);
    const src = getStateByPath(next, pendingConn.source);
    if (!src) return;
    src.on = src.on ?? {};

    // Use short sibling key if source and target share the same parent; otherwise use full path
    const srcParent = stateIndex.nodes.get(pendingConn.source)?.parent ?? null;
    const tgtParent = stateIndex.nodes.get(pendingConn.target)?.parent ?? null;
    const targetValue =
      srcParent === tgtParent ? shortStateName(pendingConn.target) : pendingConn.target;

    const newTargetObj: TransitionTarget = {
      target: targetValue,
    };
    if (newEventGuard.trim()) newTargetObj.guard = newEventGuard.trim();
    const acts = newEventActions
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (acts.length === 1) newTargetObj.actions = acts[0];
    else if (acts.length > 1) newTargetObj.actions = acts;

    const existing = src.on[eventKey];
    if (!existing) {
      src.on[eventKey] = newTargetObj;
    } else {
      const list = normalizeTransitionList(existing);
      src.on[eventKey] = [...list, newTargetObj];
    }

    onChangeMachine(next);
    setPendingConn(null);
  };

  const handleAddState = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanId = newStateName
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_');
    if (!cleanId || machine.states[cleanId]) return;

    const next = structuredClone(machine);
    next.states[cleanId] = {
      type: 'atomic',
      description: newStateAsync ? '异步处理状态' : '新建业务状态',
      meta: { isAsync: newStateAsync },
      on: {},
    };
    for (const st of Object.values(next.states)) {
      if (st.meta && 'position' in st.meta) delete st.meta.position;
    }
    needsFitRef.current = true;
    onChangeMachine(next);
    setNewStateName('');
    setNewStateAsync(false);
    setShowAddState(false);
    setSelectedStateId(cleanId);
    setSelectedEdge(null);
    setDockOpen(true);
    setDockCollapsed(false);
    setDockTab('inspect');
    setEditTarget({ kind: 'node', id: cleanId });
  };

  const updateEditingNode = (updater: (node: StateNodeConfig) => void) => {
    if (!editingNodeId) return;
    const next = structuredClone(machine);
    const st = getStateByPath(next, editingNodeId);
    if (!st) return;
    updater(st);
    onChangeMachine(next);
  };

  // Safe cascade rename of a state node (flat OR nested! Updates parent.initial & incoming targets)
  const handleRenameEditingState = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNodeId) return;
    const oldKey = shortStateName(editingNodeId);
    const clean = renameDraft
      .trim()
      .replace(/[^A-Za-z0-9_]+/g, '_');
    if (!clean || clean === oldKey) return;

    const next = structuredClone(machine);
    const parentEntry = getParentEntryByPath(next, editingNodeId);
    if (!parentEntry || parentEntry.parentStates[clean]) return;

    const parentPath = editingNodeId.includes('.')
      ? editingNodeId.slice(0, editingNodeId.lastIndexOf('.'))
      : null;
    const newPath = parentPath ? `${parentPath}.${clean}` : clean;

    // Rebuild parent's states map preserving insertion order
    const rebuilt: Record<string, StateNodeConfig> = {};
    for (const [k, v] of Object.entries(parentEntry.parentStates)) {
      rebuilt[k === oldKey ? clean : k] = v;
    }
    if (parentEntry.parentNode) {
      parentEntry.parentNode.states = rebuilt;
      if (parentEntry.parentNode.initial === oldKey) {
        parentEntry.parentNode.initial = clean;
      }
    } else {
      next.states = rebuilt;
      if (next.initial === oldKey) {
        next.initial = clean;
      }
    }

    // Recursively remap transition targets pointing to the old key/path
    const remapTransitionsInTree = (
      statesMap: Record<string, StateNodeConfig> | undefined,
      scopePath: string | null,
    ) => {
      if (!statesMap) return;
      for (const [k, v] of Object.entries(statesMap)) {
        const curPath = scopePath ? `${scopePath}.${k}` : k;
        const remapDef = (def: StateNodeConfig['onDone']) => {
          if (!def) return def;
          const list = normalizeTransitionList(def).map((tr) => {
            let nextTarget = tr.target;
            if (scopePath === parentPath && tr.target === oldKey) {
              nextTarget = clean;
            } else if (tr.target === editingNodeId) {
              nextTarget = newPath;
            }
            return { ...tr, target: nextTarget };
          });
          return list.length === 1 ? list[0]! : list;
        };
        if (v.on) {
          for (const [ev, def] of Object.entries(v.on)) {
            v.on[ev] = remapDef(def)!;
          }
        }
        if (v.after) {
          for (const [ev, def] of Object.entries(v.after)) {
            v.after[ev] = remapDef(def)!;
          }
        }
        if (v.onDone) {
          v.onDone = remapDef(v.onDone);
        }
        if (v.states) {
          remapTransitionsInTree(v.states, curPath);
        }
      }
    };
    remapTransitionsInTree(next.states, null);

    onChangeMachine(next);
    setSelectedStateId(newPath);
    setEditTarget({ kind: 'node', id: newPath });
  };

  // Inline add outgoing transition directly inside Node Edit Drawer (no JSON needed!)
  const handleInlineAddTransition = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNodeId) return;
    const evKey = inlineEvent
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_');
    if (!evKey || !inlineTarget) return;

    const next = structuredClone(machine);
    const st = getStateByPath(next, editingNodeId);
    if (!st) return;
    st.on = st.on ?? {};

    const srcParent = stateIndex.nodes.get(editingNodeId)?.parent ?? null;
    const tgtParent = stateIndex.nodes.get(inlineTarget)?.parent ?? null;
    const targetVal = srcParent === tgtParent ? shortStateName(inlineTarget) : inlineTarget;

    const branch: TransitionTarget = { target: targetVal };
    if (inlineGuard.trim()) branch.guard = inlineGuard.trim();

    if (!st.on[evKey]) {
      st.on[evKey] = branch;
    } else {
      st.on[evKey] = [...normalizeTransitionList(st.on[evKey]), branch];
    }
    onChangeMachine(next);
    setInlineEvent('');
    setInlineGuard('');
  };

  // Visual edit of any transition branch inside Edge Inspector (supports `on`, `after`, `onDone`!)
  const updateTransitionItem = (
    sourceState: string,
    item: BundledTransitionItem,
    patch: { target?: string; guard?: string; actionsText?: string },
  ) => {
    const next = structuredClone(machine);
    const src = getStateByPath(next, sourceState);
    if (!src) return;

    const applyPatchToBranch = (targetBranch: TransitionTarget) => {
      if (patch.target !== undefined) {
        const srcParent = stateIndex.nodes.get(sourceState)?.parent ?? null;
        const tgtParent = stateIndex.nodes.get(patch.target)?.parent ?? null;
        targetBranch.target =
          srcParent === tgtParent ? shortStateName(patch.target) : patch.target;
      }
      if (patch.guard !== undefined) {
        if (patch.guard.trim()) targetBranch.guard = patch.guard.trim();
        else delete targetBranch.guard;
      }
      if (patch.actionsText !== undefined) {
        const acts = patch.actionsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        if (acts.length === 0) delete targetBranch.actions;
        else if (acts.length === 1) targetBranch.actions = acts[0];
        else targetBranch.actions = acts;
      }
    };

    if (item.kind === 'onDone') {
      if (!src.onDone) return;
      const list = normalizeTransitionList(src.onDone);
      const targetBranch = list[item.branchIndex];
      if (!targetBranch) return;
      applyPatchToBranch(targetBranch);
      src.onDone = list.length === 1 ? list[0]! : list;
      onChangeMachine(next);
      return;
    }

    const map = item.kind === 'after' ? src.after : src.on;
    if (!map || !map[item.event]) return;

    const list = normalizeTransitionList(map[item.event]);
    const targetBranch = list[item.branchIndex];
    if (!targetBranch) return;
    applyPatchToBranch(targetBranch);

    map[item.event] = list.length === 1 ? list[0]! : list;
    onChangeMachine(next);
  };

  const deleteStateByPath = useCallback(
    (targetPath: string) => {
      const next = structuredClone(machine);
      const parentEntry = getParentEntryByPath(next, targetPath);
      if (!parentEntry) return;
      delete parentEntry.parentStates[parentEntry.key];

      if (parentEntry.parentNode) {
        if (parentEntry.parentNode.initial === parentEntry.key) {
          parentEntry.parentNode.initial = Object.keys(parentEntry.parentStates)[0] ?? '';
        }
      } else if (next.initial === parentEntry.key) {
        next.initial = Object.keys(next.states)[0] ?? '';
      }

      const matchesDeleted = (target?: string) => {
        if (!target) return false;
        const clean = target.startsWith('.') ? target.slice(1) : target;
        return (
          clean === targetPath ||
          clean.startsWith(`${targetPath}.`) ||
          clean === parentEntry.key
        );
      };

      // Clean dangling transitions (on / after / onDone) referencing deleted state or any descendant inside a deleted region/container
      const cleanTree = (statesMap: Record<string, StateNodeConfig> | undefined) => {
        if (!statesMap) return;
        for (const node of Object.values(statesMap)) {
          if (node.on) {
            for (const [ev, def] of Object.entries(node.on)) {
              const remaining = normalizeTransitionList(def).filter(
                (tr) => !matchesDeleted(tr.target),
              );
              if (remaining.length === 0) delete node.on[ev];
              else if (remaining.length === 1) node.on[ev] = remaining[0]!;
              else node.on[ev] = remaining;
            }
          }
          if (node.after) {
            for (const [delay, def] of Object.entries(node.after)) {
              const remaining = normalizeTransitionList(def).filter(
                (tr) => !matchesDeleted(tr.target),
              );
              if (remaining.length === 0) delete node.after[delay];
              else if (remaining.length === 1) node.after[delay] = remaining[0]!;
              else node.after[delay] = remaining;
            }
          }
          if (node.onDone) {
            const remaining = normalizeTransitionList(node.onDone).filter(
              (tr) => !matchesDeleted(tr.target),
            );
            if (remaining.length === 0) delete node.onDone;
            else if (remaining.length === 1) node.onDone = remaining[0]!;
            else node.onDone = remaining;
          }
          if (node.states) cleanTree(node.states);
        }
      };
      cleanTree(next.states);

      onChangeMachine(next);
      setEditTarget(null);
      if (
        selectedStateIdRef.current === targetPath ||
        selectedStateIdRef.current?.startsWith(`${targetPath}.`)
      ) {
        setSelectedStateId(null);
      }
    },
    [machine, onChangeMachine],
  );

  const deleteEditingState = () => {
    if (!editingNodeId) return;
    deleteStateByPath(editingNodeId);
  };

  const deleteEdgeAllTransitions = useCallback(
    (edge: StudioEdge) => {
      if (!edge.data) return;
      const next = structuredClone(machine);
      const src = getStateByPath(next, edge.data.sourceState);
      if (!src) return;

      // Remove items in descending branchIndex order so array indices stay valid
      const sortedItems = [...edge.data.items].sort((a, b) => b.branchIndex - a.branchIndex);
      for (const item of sortedItems) {
        if (item.kind === 'onDone') {
          if (!src.onDone) continue;
          const list = normalizeTransitionList(src.onDone);
          list.splice(item.branchIndex, 1);
          if (list.length === 0) delete src.onDone;
          else if (list.length === 1) src.onDone = list[0]!;
          else src.onDone = list;
          continue;
        }
        const map = item.kind === 'after' ? src.after : src.on;
        if (!map || !map[item.event]) continue;
        const list = normalizeTransitionList(map[item.event]);
        list.splice(item.branchIndex, 1);
        if (list.length === 0) delete map[item.event];
        else if (list.length === 1) map[item.event] = list[0]!;
        else map[item.event] = list;
      }

      onChangeMachine(next);
      setSelectedEdge(null);
      setEditTarget(null);
    },
    [machine, onChangeMachine],
  );

  const deleteTransitionItem = (sourceState: string, item: BundledTransitionItem) => {
    const next = structuredClone(machine);
    const src = getStateByPath(next, sourceState);
    if (!src) return;

    if (item.kind === 'onDone') {
      if (!src.onDone) return;
      const list = normalizeTransitionList(src.onDone);
      list.splice(item.branchIndex, 1);
      if (list.length === 0) delete src.onDone;
      else if (list.length === 1) src.onDone = list[0]!;
      else src.onDone = list;
      onChangeMachine(next);
      setSelectedEdge(null);
      setEditTarget(null);
      return;
    }

    const map = item.kind === 'after' ? src.after : src.on;
    if (!map || !map[item.event]) return;

    const list = normalizeTransitionList(map[item.event]);
    list.splice(item.branchIndex, 1);
    if (list.length === 0) {
      delete map[item.event];
    } else if (list.length === 1) {
      map[item.event] = list[0]!;
    } else {
      map[item.event] = list;
    }
    onChangeMachine(next);
    setSelectedEdge(null);
    setEditTarget(null);
  };

  // Select a node while ALWAYS preserving the user's current Bottom Dock tab (only opens to `inspect` if dock was closed).
  // Also auto-syncs the Parallel Region Dropdown whenever a region container or any child node inside a region is clicked!
  const selectNodePreservingTab = useCallback(
    (stateId: string, recordNavHistory = true) => {
      if (!getStateByPath(machine, stateId)) return;
      const prevId = selectedStateIdRef.current;
      if (recordNavHistory && prevId && prevId !== stateId) {
        setNavHistoryBack((b) => [...b.slice(-39), prevId]);
        setNavHistoryForward([]);
      }
      setSelectedStateId(stateId);
      setSelectedEdge(null);
      setEditTarget(null);

      // Auto-sync Bottom Dock Region selector when clicking a parallel region or any state inside it
      const clickedRegion = findRegionPathForState(stateId);
      if (clickedRegion) {
        activeSimRegionPathRef.current = clickedRegion;
        setActiveSimRegionPath(clickedRegion);
      }

      if (!isSimulateMode && !dockOpen) {
        setDockOpen(true);
        setDockCollapsed(false);
        setDockTab('inspect');
      } else {
        setDockCollapsed(false);
      }
    },
    [machine, findRegionPathForState, isSimulateMode, dockOpen],
  );

  const focusNode = useCallback(
    (stateId: string, recordNavHistory = true) => {
      if (!getStateByPath(machine, stateId)) return;
      selectNodePreservingTab(stateId, recordNavHistory);
      focusNodeUpperThird(stateId, nodesRef.current, 340);
    },
    [machine, selectNodePreservingTab, focusNodeUpperThird],
  );

  // Register intra-canvas Back/Forward callbacks with parent top-bar ←/→ and global keyboard/mouse shortcuts
  useEffect(() => {
    if (!onRegisterCanvasNav) return;
    onRegisterCanvasNav({
      canBack: () => navBackRef.current.length > 0,
      canForward: () => navForwardRef.current.length > 0,
      back: () => {
        const stack = navBackRef.current;
        if (stack.length === 0) return false;
        const target = stack[stack.length - 1]!;
        const curr = selectedStateIdRef.current;
        setNavHistoryBack((b) => b.slice(0, -1));
        if (curr) {
          setNavHistoryForward((f) => [curr, ...f.slice(0, 39)]);
        }
        focusNode(target, false);
        return true;
      },
      forward: () => {
        const stack = navForwardRef.current;
        if (stack.length === 0) return false;
        const target = stack[0]!;
        const curr = selectedStateIdRef.current;
        setNavHistoryForward((f) => f.slice(1));
        if (curr) {
          setNavHistoryBack((b) => [...b.slice(-39), curr]);
        }
        focusNode(target, false);
        return true;
      },
      hasBack: navHistoryBack.length > 0,
      hasForward: navHistoryForward.length > 0,
    });
  }, [onRegisterCanvasNav, navHistoryBack.length, navHistoryForward.length, focusNode]);

  // Built-in HD SVG vector export preserving hierarchical containers & ELK orthogonal edge routes
  const handleExportSvg = () => {
    if (nodes.length === 0) return;
    const pad = 90;
    const minX = Math.min(...nodes.map((n) => getNodeAbsPos(n).x)) - pad;
    const minY = Math.min(...nodes.map((n) => getNodeAbsPos(n).y)) - pad;
    const maxX = Math.max(...nodes.map((n) => getNodeAbsPos(n).x + getNodeDims(n).width)) + pad + 140;
    const maxY = Math.max(...nodes.map((n) => getNodeAbsPos(n).y + getNodeDims(n).height)) + pad;
    const width = Math.max(700, maxX - minX);
    const height = Math.max(500, maxY - minY);

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const bg = theme === 'dark' ? '#030712' : '#f8fafc';
    const cardBg = theme === 'dark' ? '#0f172a' : '#ffffff';
    const cardStroke = theme === 'dark' ? '#334155' : '#cbd5e1';
    const textPrimary = theme === 'dark' ? '#f8fafc' : '#0f172a';
    const textMuted = theme === 'dark' ? '#94a3b8' : '#475569';

    const containerSvg = nodes
      .filter((n) => n.type === 'containerNode')
      .map((n) => {
        const abs = getNodeAbsPos(n);
        const dims = getNodeDims(n);
        const dash = n.data.containerKind === 'region' ? 'stroke-dasharray="6 4"' : '';
        const fill =
          n.data.containerKind === 'parallel'
            ? theme === 'dark'
              ? 'rgba(79,70,229,0.12)'
              : 'rgba(224,231,255,0.45)'
            : theme === 'dark'
              ? 'rgba(15,23,42,0.55)'
              : 'rgba(241,245,249,0.7)';
        return `<g transform="translate(${abs.x}, ${abs.y})">
          <rect width="${dims.width}" height="${dims.height}" rx="16" fill="${fill}" stroke="${cardStroke}" stroke-width="1.5" ${dash} />
          <text x="14" y="24" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="12.5" font-weight="700">${n.data.label}</text>
        </g>`;
      })
      .join('\n');

    const edgeSvg = edges
      .map((e) => {
        const s = nodeMap.get(e.source);
        const tgt = nodeMap.get(e.target);
        if (!s || !tgt) return '';
        const stroke = e.data?.stroke ?? '#38bdf8';
        const dash = e.data?.isOnDone ? 'stroke-dasharray="6 4"' : '';
        const labelText = (e.data?.items ?? [])
          .map((i) => i.label)
          .join(' · ')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;');

        if (e.data?.elkPoints && e.data.elkPoints.length >= 2) {
          const d = buildRoundedOrthogonalPath(e.data.elkPoints, 12);
          const lp = e.data.elkLabelPos ?? e.data.elkPoints[Math.floor(e.data.elkPoints.length / 2)]!;
          return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.8" ${dash} marker-end="url(#arrow)" />
          <text x="${lp.x}" y="${lp.y}" text-anchor="middle" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="10.5">${labelText}</text>`;
        }

        const sAbs = getNodeAbsPos(s);
        const sDims = getNodeDims(s);
        const tAbs = getNodeAbsPos(tgt);
        const tDims = getNodeDims(tgt);
        const x1 = sAbs.x + sDims.width / 2;
        const y1 = sAbs.y + sDims.height;
        const x2 = tAbs.x + tDims.width / 2;
        const y2 = tAbs.y;
        return `<path d="M ${x1} ${y1} L ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="1.8" ${dash} marker-end="url(#arrow)" />
        <text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2}" text-anchor="middle" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="10.5">${labelText}</text>`;
      })
      .join('\n');

    const nodeSvg = nodes
      .filter((n) => n.type === 'stateNode')
      .map((n) => {
        const abs = getNodeAbsPos(n);
        const desc = (n.data.config.description ?? '').slice(0, 28).replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const badge = n.data.config.type === 'final' ? 'FINAL' : n.data.config.meta?.isAsync ? 'ASYNC' : '';
        return `<g transform="translate(${abs.x}, ${abs.y})">
          <rect width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="12" fill="${cardBg}" stroke="${cardStroke}" stroke-width="1.5" />
          <text x="14" y="28" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="13" font-weight="600">${n.data.label ?? n.id}</text>
          ${badge ? `<text x="${NODE_WIDTH - 14}" y="27" text-anchor="end" fill="#38bdf8" font-family="ui-monospace,monospace" font-size="10" font-weight="600">${badge}</text>` : ''}
          <text x="14" y="54" fill="${textMuted}" font-family="system-ui,sans-serif" font-size="11">${desc}</text>
        </g>`;
      })
      .join('\n');

    const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${minX} ${minY} ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="#38bdf8" />
    </marker>
  </defs>
  <rect x="${minX}" y="${minY}" width="${width}" height="${height}" fill="${bg}" />
  ${containerSvg}
  ${edgeSvg}
  ${nodeSvg}
</svg>`;

    const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${machine.id || 'logicforge-machine'}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedNodeConfig = selectedStateId ? getStateByPath(machine, selectedStateId) : null;
  const editingNodeConfig = editingNodeId ? getStateByPath(machine, editingNodeId) : null;

  // Keep selectedEdge & editingEdge synced with live machine data so inline edits immediately reflect
  const liveSelectedEdge = useMemo(() => {
    if (!selectedEdge) return null;
    return edges.find((e) => e.id === selectedEdge.id) ?? null;
  }, [edges, selectedEdge]);

  const liveEditingEdge = useMemo(() => {
    if (editTarget?.kind !== 'edge') return null;
    return edges.find((e) => e.id === editTarget.id) ?? null;
  }, [edges, editTarget]);

  // Design-Mode keyboard deletion (Delete / Backspace) for selected state, region, or edge:
  // Always goes through `onChangeMachine` so it is 100% Undoable / Redoable!
  useEffect(() => {
    if (isSimulateMode) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        if (target.isContentEditable) return;
        if (target.closest('.monaco-editor')) return;
      }
      if (selectedStateId && getStateByPath(machine, selectedStateId)) {
        e.preventDefault();
        deleteStateByPath(selectedStateId);
      } else if (liveSelectedEdge) {
        e.preventDefault();
        deleteEdgeAllTransitions(liveSelectedEdge);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isSimulateMode,
    machine,
    selectedStateId,
    liveSelectedEdge,
    deleteStateByPath,
    deleteEdgeAllTransitions,
  ]);

  const issueCounts = useMemo(() => {
    const list = health?.issues ?? [];
    return {
      errors: list.filter((i) => i.severity === 'error').length,
      warnings: list.filter((i) => i.severity === 'warning').length,
      infos: list.filter((i) => i.severity === 'info').length,
    };
  }, [health]);

  const cycleLabelDensity = () => {
    setLabelDensity((curr) =>
      curr === 'full' ? 'compact' : curr === 'compact' ? 'focus' : 'full',
    );
  };

  // On-demand edit trigger handlers (anchored on node / edge / dock)
  const handleRequestEditNode = useCallback((stateId: string) => {
    setSelectedStateId(stateId);
    setSelectedEdge(null);
    setEditTarget({ kind: 'node', id: stateId });
    setDockOpen(true);
    setDockCollapsed(false);
    setDockTab('inspect');
  }, []);

  const handleRequestEditEdge = useCallback(
    (edgeId: string) => {
      const targetEdge = edges.find((e) => e.id === edgeId);
      if (targetEdge) {
        setSelectedEdge(targetEdge);
        setSelectedStateId(null);
      }
      setEditTarget({ kind: 'edge', id: edgeId });
      setDockOpen(true);
      setDockCollapsed(false);
      setDockTab('inspect');
    },
    [edges],
  );

  // Set of currently selectable (guard-satisfied) outgoing edge keys across ALL active regions
  const selectableSimEdgeKeys = useMemo(() => {
    const set = new Set<string>();
    if (!isSimulateMode || simActivePaths.size === 0) return set;
    for (const ev of simEvents) {
      const branch = ev.targets.find((tr) => tr.guardSatisfied);
      if (branch?.resolvedTargetPath) {
        set.add(`${ev.sourcePath}->${branch.resolvedTargetPath}`);
      }
    }
    return set;
  }, [isSimulateMode, simActivePaths, simEvents]);

  // Instant 60fps hover / selection focus isolation + live simulation animation overlay
  // In Simulate Mode, do NOT dim the whole graph due to a stale `selectedStateId` from an earlier node!
  const focusStateId = isSimulateMode ? hoveredStateId : (hoveredStateId ?? selectedStateId);
  const focusEdgeId = isSimulateMode
    ? hoveredEdgeId
    : (hoveredEdgeId ?? liveSelectedEdge?.id ?? null);

  const displayEdges = useMemo(() => {
    const hasSimPreview = Boolean(isSimulateMode && hoveredSimPreview);
    const hasFocus = !hasSimPreview && Boolean(focusStateId || focusEdgeId);

    return edges.map((e) => {
      const edgeKey = `${e.source}->${e.target}`;
      const isSelectableSimEdge =
        Boolean(isSimulateMode && simActivePaths.has(e.source)) &&
        selectableSimEdgeKeys.has(edgeKey);

      const isPreviewMatch =
        hasSimPreview &&
        e.source === hoveredSimPreview!.source &&
        e.target === hoveredSimPreview!.target;

      // Only OTHER selectable outgoing branches turn gray/dimmed on option hover;
      // upstream edges & unrelated edges stay untouched!
      const isOtherOutgoingBranch =
        hasSimPreview &&
        !isPreviewMatch &&
        (e.source === hoveredSimPreview!.source || isSelectableSimEdge);

      const isConnected = focusEdgeId
        ? e.id === focusEdgeId
        : focusStateId
          ? e.source === focusStateId ||
            e.target === focusStateId ||
            e.source.startsWith(`${focusStateId}.`) ||
            e.target.startsWith(`${focusStateId}.`)
          : false;

      // When hovering an option button in Simulate Mode:
      // - ONLY that single target route animates & highlights in emerald
      // - Other selectable outgoing branches stop animating & turn gray/dimmed
      // - Upstream edges & nodes remain completely unchanged!
      const animated = hasSimPreview ? isPreviewMatch : isSelectableSimEdge;
      const isHighlighted = hasSimPreview ? isPreviewMatch : hasFocus && isConnected;
      const isDimmed = hasSimPreview ? isOtherOutgoingBranch : hasFocus && !isConnected;
      const isSimActiveSource = hasSimPreview ? isPreviewMatch : isSelectableSimEdge;

      const baseStroke = e.data?.baseStroke ?? e.data?.stroke ?? '#38bdf8';
      const stroke = isPreviewMatch
        ? '#10b981'
        : isOtherOutgoingBranch
          ? '#64748b'
          : hasSimPreview
            ? baseStroke
            : isSelectableSimEdge
              ? '#10b981'
              : baseStroke;

      return {
        ...e,
        animated,
        markerEnd: getCachedArrowMarker(stroke),
        data: {
          ...e.data!,
          stroke,
          isSimActiveSource,
          labelDensity,
          isHighlighted,
          isDimmed,
          isSimulateMode,
          onRequestEditEdge: handleRequestEditEdge,
        },
      };
    });
  }, [
    edges,
    focusStateId,
    focusEdgeId,
    labelDensity,
    isSimulateMode,
    simActivePaths,
    selectableSimEdgeKeys,
    hoveredSimPreview,
    handleRequestEditEdge,
  ]);

  const handleUpdateNodeAiPrompt = useCallback(
    (stateId: string, aiPrompt: string) => {
      const next = structuredClone(machine);
      const st = getStateByPath(next, stateId);
      if (!st) return;
      const trimmed = aiPrompt.trim();
      st.meta = { ...(st.meta ?? {}) };
      if (trimmed) {
        st.meta.aiPrompt = trimmed;
      } else {
        delete st.meta.aiPrompt;
      }
      onChangeMachine(next);
    },
    [machine, onChangeMachine],
  );

  const handleAddNodeQuestion = useCallback(
    (stateId: string, rawQuestion: string) => {
      const qText = rawQuestion.trim();
      if (!qText) return;
      const next = structuredClone(machine);
      const st = getStateByPath(next, stateId);
      if (!st) return;
      const newItem: NodeAiQuestion = {
        id: `q-${Date.now().toString(36)}`,
        question: qText,
        status: 'pending',
        createdAt: new Date().toISOString(),
      };
      st.meta = {
        ...(st.meta ?? {}),
        aiQuestions: [...(st.meta?.aiQuestions ?? []), newItem],
      };
      onChangeMachine(next);
      setAskAiDraft('');
      setAiQaPopoverOpen(true);
    },
    [machine, onChangeMachine],
  );

  const handleDeleteNodeQuestion = useCallback(
    (stateId: string, questionId: string) => {
      const next = structuredClone(machine);
      const st = getStateByPath(next, stateId);
      if (!st?.meta?.aiQuestions) return;
      const remaining = st.meta.aiQuestions.filter((q) => q.id !== questionId);
      if (remaining.length > 0) {
        st.meta.aiQuestions = remaining;
      } else {
        delete st.meta.aiQuestions;
      }
      onChangeMachine(next);
    },
    [machine, onChangeMachine],
  );

  const handleApplyAnswerToDesc = useCallback(
    (stateId: string, answerText: string) => {
      const next = structuredClone(machine);
      const st = getStateByPath(next, stateId);
      if (!st) return;
      const existing = st.description?.trim() ?? '';
      st.description = existing ? `${existing}\n\n${answerText.trim()}` : answerText.trim();
      onChangeMachine(next);
    },
    [machine, onChangeMachine],
  );

  const handleCopyAskPrompt = useCallback(
    async (stateId: string, q: NodeAiQuestion) => {
      const prompt = t.aiAskPromptTemplate(ideaId, stateId, q.question);
      await navigator.clipboard.writeText(prompt);
      setCopiedQuestionId(q.id);
      setTimeout(() => {
        setCopiedQuestionId((curr) => (curr === q.id ? null : curr));
      }, 2200);
    },
    [ideaId, t],
  );

  const renderNodeAiSection = (stateId: string, node: StateNodeConfig) => {
    const questions = node.meta?.aiQuestions ?? [];
    return (
      <div className="relative mt-2 shrink-0 border-t border-slate-200/80 pt-2 dark:border-slate-800/80">
        {/* Upward-anchored Q&A Popover (never steals height from description or Next-Step Action buttons!) */}
        {questions.length > 0 && aiQaPopoverOpen && (
          <div className="absolute bottom-full right-0 z-30 mb-1.5 flex max-h-[220px] w-full max-w-[560px] flex-col overflow-hidden rounded-xl border border-violet-500/35 bg-white/98 shadow-2xl backdrop-blur dark:border-violet-500/35 dark:bg-slate-900/98">
            <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-violet-500/[0.06] px-3 py-1.5 dark:border-slate-800 dark:bg-violet-950/40">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-violet-700 dark:text-violet-300">
                <MessageSquare className="h-3.5 w-3.5" />
                <span>{t.aiAskHeading}</span>
                <span className="rounded bg-violet-500/15 px-1.5 py-0.2 font-mono text-[10px]">
                  {stateId} · {questions.length}
                </span>
              </span>
              <button
                type="button"
                onClick={() => setAiQaPopoverOpen(false)}
                className="rounded p-0.5 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-2.5">
              {questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-lg border border-slate-200/90 bg-slate-50/90 p-2 text-xs dark:border-slate-800 dark:bg-slate-950/75"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded px-1.5 py-0.2 text-[10px] font-semibold ${
                            q.status === 'answered'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {q.status === 'answered' ? t.aiAskAnsweredBadge : t.aiAskPendingBadge}
                        </span>
                        <span className="break-words font-medium text-slate-800 dark:text-slate-100">
                          {q.question}
                        </span>
                      </div>
                      {q.answer && (
                        <div className="mt-1.5 whitespace-pre-wrap break-words rounded border border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1.5 text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-200">
                          {q.answer}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {q.status === 'pending' && (
                        <button
                          type="button"
                          onClick={() => void handleCopyAskPrompt(stateId, q)}
                          className="inline-flex items-center gap-1 rounded border border-violet-500/35 bg-violet-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-violet-700 transition hover:bg-violet-500/20 dark:text-violet-300 dark:hover:bg-violet-500/25"
                        >
                          {copiedQuestionId === q.id ? (
                            <Check className="h-3 w-3 text-emerald-500" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          {copiedQuestionId === q.id
                            ? t.aiAskCopiedMcpPrompt
                            : t.aiAskCopyMcpPrompt}
                        </button>
                      )}
                      {q.status === 'answered' && q.answer && !isSimulateMode && (
                        <button
                          type="button"
                          onClick={() => handleApplyAnswerToDesc(stateId, q.answer!)}
                          className="rounded border border-cyan-500/35 bg-cyan-500/10 px-1.5 py-0.5 text-[10.5px] font-medium text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300 dark:hover:bg-cyan-500/25"
                        >
                          {t.aiAskApplyToDesc}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteNodeQuestion(stateId, q.id)}
                        title={t.aiAskDeleteTitle}
                        className="rounded p-1 text-slate-400 transition hover:bg-rose-500/15 hover:text-rose-500"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Fixed Single-Row AI Collaboration Bar: Target Node Badge + AI Prompt Note + Ask AI (MCP) + Q&A Pill */}
        <div className="flex flex-nowrap items-center gap-2">
          <span
            title={`${t.aiTargetNodeLabel}：${stateId}`}
            className="inline-flex max-w-[200px] shrink-0 items-center gap-1 truncate rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-violet-700 dark:text-violet-300"
          >
            <Sparkles className="h-3 w-3 shrink-0" />
            <span className="truncate">{stateId}</span>
          </span>

          <div className="grid min-w-0 flex-1 grid-cols-2 gap-2">
            <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/[0.04] px-2 py-1 dark:border-violet-500/30 dark:bg-violet-950/25">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-500" />
              <input
                type="text"
                value={node.meta?.aiPrompt ?? ''}
                onChange={(e) => handleUpdateNodeAiPrompt(stateId, e.target.value)}
                placeholder={t.nodeInlinePromptPlaceholder}
                title={t.nodeAiPromptLabel}
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 placeholder-slate-400 outline-none dark:text-violet-100 dark:placeholder-slate-500"
              />
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleAddNodeQuestion(stateId, askAiDraft);
              }}
              className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1 dark:border-slate-700/80 dark:bg-slate-900/80"
            >
              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-cyan-500" />
              <input
                type="text"
                value={askAiDraft}
                onChange={(e) => setAskAiDraft(e.target.value)}
                placeholder={t.aiAskPlaceholder}
                className="min-w-0 flex-1 bg-transparent text-xs text-slate-800 placeholder-slate-400 outline-none dark:text-slate-100 dark:placeholder-slate-500"
              />
              <button
                type="submit"
                disabled={!askAiDraft.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-md bg-violet-600 px-2 py-0.5 text-[11px] font-semibold text-white transition hover:bg-violet-500 disabled:opacity-40"
              >
                <Send className="h-3 w-3" />
                {t.aiAskSubmit}
              </button>
            </form>
          </div>

          {questions.length > 0 && (
            <button
              type="button"
              onClick={() => setAiQaPopoverOpen((v) => !v)}
              className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition ${
                aiQaPopoverOpen
                  ? 'border-violet-500 bg-violet-600 text-white'
                  : 'border-violet-500/35 bg-violet-500/10 text-violet-700 hover:bg-violet-500/20 dark:text-violet-300'
              }`}
            >
              <MessageSquare className="h-3 w-3" />
              <span>{t.aiQaCountBtn(questions.length)}</span>
            </button>
          )}
        </div>
      </div>
    );
  };

  // Compute which parallel regions have reached a `final` state + build grouped swimlane data for parallel Simulate Dock
  const parallelSimView = useMemo(() => {
    const doneRegionPaths = new Set<string>();
    const lanes: Array<{
      regionPath: string;
      regionName: string;
      accentIndex: number;
      leafPath: string;
      leafName: string;
      leafNode: StateNodeConfig | null;
      regionNode: StateNodeConfig | null;
      isFinal: boolean;
      events: AvailableEvent[];
    }> = [];

    if (!isSimulateMode || simActiveLeafPaths.length <= 1) {
      return { doneRegionPaths, lanes, globalEvents: [] as AvailableEvent[], onDoneTarget: undefined as string | undefined };
    }

    // Build regionPath -> accentIndex map matching ContainerNode order
    const regionAccentMap = new Map<string, number>();
    for (const n of nodes) {
      if (n.type === 'containerNode' && n.data.containerKind === 'region') {
        regionAccentMap.set(n.id, n.data.regionAccentIndex ?? 0);
      }
    }

    const eventsByRegion = new Map<string, AvailableEvent[]>();
    const globalEvents: AvailableEvent[] = [];
    for (const ev of simEvents) {
      if (ev.regionPath) {
        const arr = eventsByRegion.get(ev.regionPath) ?? [];
        arr.push(ev);
        eventsByRegion.set(ev.regionPath, arr);
      } else {
        globalEvents.push(ev);
      }
    }

    simActiveLeafPaths.forEach((leafPath, idx) => {
      // Find the nearest ancestor region path for this active leaf
      let regionPath: string | null = null;
      let curr: string | null = leafPath;
      while (curr) {
        const info = stateIndex.nodes.get(curr);
        if (info?.isRegion) {
          regionPath = info.path;
          break;
        }
        curr = info?.parent ?? null;
      }

      const resolvedRegionPath =
        regionPath ??
        (leafPath.includes('.') ? leafPath.slice(0, leafPath.lastIndexOf('.')) : leafPath);
      const regionName = shortStateName(resolvedRegionPath);
      const leafName = shortStateName(leafPath);
      const leafNode = getStateByPath(machine, leafPath);
      const regionNode = getStateByPath(machine, resolvedRegionPath);
      const isFinal = leafNode?.type === 'final';
      if (isFinal) {
        doneRegionPaths.add(resolvedRegionPath);
      }

      lanes.push({
        regionPath: resolvedRegionPath,
        regionName,
        accentIndex: regionAccentMap.get(resolvedRegionPath) ?? idx,
        leafPath,
        leafName,
        leafNode,
        regionNode,
        isFinal,
        events: eventsByRegion.get(resolvedRegionPath) ?? [],
      });
    });

    let onDoneTarget: string | undefined;
    if (primarySimFocusPath) {
      const containerCfg = getStateByPath(machine, primarySimFocusPath);
      const firstOnDone = normalizeTransitionList(containerCfg?.onDone)[0];
      if (firstOnDone?.target) {
        onDoneTarget = shortStateName(firstOnDone.target);
      }
    }

    return { doneRegionPaths, lanes, globalEvents, onDoneTarget };
  }, [isSimulateMode, simActiveLeafPaths, simEvents, nodes, stateIndex, machine, primarySimFocusPath]);

  const displayNodes = useMemo((): StudioNode[] => {
    // Do NOT dim upstream/other nodes when hovering a simulation option button (only non-hovered outgoing edges dim)
    const hasFocus = !(isSimulateMode && hoveredSimPreview) && Boolean(focusStateId || focusEdgeId);
    const activeSet = new Set<string>();
    const addWithAncestors = (id: string) => {
      activeSet.add(id);
      const parts = id.split('.');
      for (let i = 1; i < parts.length; i++) {
        activeSet.add(parts.slice(0, i).join('.'));
      }
    };
    if (hasFocus) {
      if (focusStateId) {
        addWithAncestors(focusStateId);
        // If focusing a container, keep its descendants un-dimmed too
        for (const n of nodes) {
          if (n.id.startsWith(`${focusStateId}.`)) activeSet.add(n.id);
        }
        for (const e of edges) {
          if (e.source === focusStateId) addWithAncestors(e.target);
          if (e.target === focusStateId) addWithAncestors(e.source);
        }
      }
      if (focusEdgeId) {
        const edge = edges.find((e) => e.id === focusEdgeId);
        if (edge) {
          addWithAncestors(edge.source);
          addWithAncestors(edge.target);
        }
      }
    }
    return nodes.map((n) => {
      const isSimActive = isSimulateMode && simActivePaths.has(n.id);
      const isSimVisited = isSimulateMode && simVisitedStates.has(n.id);
      const issues = health?.nodeIssues[n.id] ?? EMPTY_ISSUES;
      const isDimmed = hasFocus ? !activeSet.has(n.id) : false;

      if (n.type === 'containerNode') {
        return {
          ...n,
          selected: selectedStateId === n.id,
          draggable: false,
          data: {
            ...n.data,
            isSimActive,
            isSimVisited,
            isRegionDone: isSimulateMode && parallelSimView.doneRegionPaths.has(n.id),
            issues,
            isDimmed,
            isSimulateMode,
            onToggleCollapse: handleToggleContainerCollapse,
            onRequestEdit: handleRequestEditNode,
            onStartSimFrom: handleStartSimFromNode,
          },
        };
      }
      return {
        ...n,
        selected: selectedStateId === n.id,
        draggable: !isSimulateMode && !isHierarchicalMachine,
        data: {
          ...n.data,
          isSimActive,
          isSimVisited,
          issues,
          isDimmed,
          isSimulateMode,
          onUpdateAiPrompt: handleUpdateNodeAiPrompt,
          onRequestEdit: handleRequestEditNode,
          onStartSimFrom: handleStartSimFromNode,
          onSelectNode: selectNodePreservingTab,
        },
      };
    });
  }, [
    nodes,
    edges,
    selectedStateId,
    focusStateId,
    focusEdgeId,
    isSimulateMode,
    isHierarchicalMachine,
    simActivePaths,
    simVisitedStates,
    parallelSimView.doneRegionPaths,
    health,
    hoveredSimPreview,
    handleToggleContainerCollapse,
    handleUpdateNodeAiPrompt,
    handleRequestEditNode,
    handleStartSimFromNode,
    selectNodePreservingTab,
  ]);

  const handleEdgeClick: EdgeMouseHandler<StudioEdge> = (_e, edge) => {
    // In Simulation Mode, clicking an outgoing edge from ANY active state/region directly fires that transition!
    if (isSimulateMode && simActivePaths.has(edge.source) && edge.data) {
      const firstItem = edge.data.items.find((i) => i.kind !== 'onDone');
      if (firstItem) {
        const rawTrigger =
          firstItem.kind === 'after' ? `__AFTER_${firstItem.event}` : firstItem.event;
        const display =
          firstItem.kind === 'after' ? `⏱ after ${firstItem.event}ms` : firstItem.event;
        setSelectedStateId(null);
        onSimSendEvent(rawTrigger, display);
        return;
      }
    }
    setSelectedEdge(edge);
    setSelectedStateId(null);
    setEditTarget(null);
    if (!isSimulateMode && !dockOpen) {
      setDockOpen(true);
      setDockCollapsed(false);
      setDockTab('inspect');
    } else {
      setDockCollapsed(false);
    }
  };

  // Simulation breadcrumb trail (oldest -> current)
  const simTrail = useMemo(() => {
    const ordered = [...simLogs].reverse();
    const firstState = ordered[0]?.from ?? simActiveState ?? machine.initial;
    const trail = [firstState];
    for (const log of ordered) {
      if (trail[trail.length - 1] !== log.to) {
        trail.push(log.to);
      }
    }
    return trail.slice(-8);
  }, [simLogs, simActiveState, machine.initial]);

  const activeSimNode = primarySimFocusPath ? getStateByPath(machine, primarySimFocusPath) : null;
  const activeSimNodeDesc = activeSimNode?.description;

  // Unique guards referenced by outgoing transitions of the active simulation states
  const activeSimGuardNames = useMemo(() => {
    const set = new Set<string>();
    for (const ev of simEvents) {
      for (const tr of ev.targets) {
        if (tr.guard) set.add(tr.guard);
      }
    }
    return Array.from(set);
  }, [simEvents]);

  // Incoming & outgoing summary for selected node read-only analysis in Bottom Dock (recursive across nested states & onDone)
  const selectedNodeTopology = useMemo(() => {
    if (!selectedStateId) return { incoming: [], outgoing: [] };
    const incoming: Array<{
      from: string;
      event: string;
      kind: 'event' | 'after' | 'onDone';
      guard?: string;
    }> = [];
    const outgoing: Array<{
      to: string;
      event: string;
      kind: 'event' | 'after' | 'onDone';
      guard?: string;
    }> = [];

    for (const srcPath of stateIndex.paths) {
      const info = stateIndex.nodes.get(srcPath)!;
      const st = info.node;

      const record = (
        ev: string,
        kind: 'event' | 'after' | 'onDone',
        def: StateNodeConfig['onDone'],
      ) => {
        for (const tr of normalizeTransitionList(def)) {
          const target =
            resolveTargetPath(
              machine.id,
              srcPath,
              info.parent,
              tr.target,
              stateIndex.pathSet,
              stateIndex.idMap,
            ) ?? srcPath;
          if (target === selectedStateId) {
            incoming.push({ from: srcPath, event: ev, kind, guard: tr.guard });
          }
          if (srcPath === selectedStateId) {
            outgoing.push({ to: target, event: ev, kind, guard: tr.guard });
          }
        }
      };

      for (const [ev, def] of Object.entries(st.on ?? {})) {
        record(ev, 'event', def);
      }
      for (const [delay, def] of Object.entries(st.after ?? {})) {
        record(delay, 'after', def);
      }
      if (st.onDone) {
        record('onDone', 'onDone', st.onDone);
      }
    }
    return { incoming, outgoing };
  }, [selectedStateId, stateIndex, machine.id]);

  const selectedNodeIssues = useMemo(() => {
    if (!selectedStateId || !health) return [];
    return health.issues.filter((i) => i.stateId === selectedStateId);
  }, [selectedStateId, health]);

  // Resolve the currently focused parallel region (auto-defaults to first unfinished or first lane)
  const activeSimLane = useMemo(() => {
    const lanes = parallelSimView.lanes;
    if (lanes.length === 0) return null;
    if (activeSimRegionPath) {
      const found = lanes.find((l) => l.regionPath === activeSimRegionPath);
      if (found) return found;
    }
    return lanes.find((l) => !l.isFinal) ?? lanes[0]!;
  }, [parallelSimView.lanes, activeSimRegionPath]);

  // Static list of ALL parallel regions in this machine (always available in Design Mode, Simulate Mode, Inspect & Health tabs!)
  const allRegions = useMemo(() => {
    const list: Array<{
      regionPath: string;
      regionName: string;
      accentIndex: number;
      initialLeafPath: string | null;
      initialLeafName: string | null;
    }> = [];
    const perParentCount = new Map<string, number>();
    for (const path of stateIndex.paths) {
      const info = stateIndex.nodes.get(path);
      if (!info?.isRegion) continue;
      const parentKey = info.parent ?? '__root__';
      const idx = perParentCount.get(parentKey) ?? 0;
      perParentCount.set(parentKey, idx + 1);

      let initPath: string | null = info.path;
      let currNode: StateNodeConfig | null = info.node;
      let depth = 0;
      while (currNode?.initial && currNode.states?.[currNode.initial] && depth < 16) {
        initPath = `${initPath}.${currNode.initial}`;
        currNode = currNode.states[currNode.initial] ?? null;
        depth += 1;
      }

      list.push({
        regionPath: info.path,
        regionName: info.key,
        accentIndex: idx,
        initialLeafPath: initPath !== info.path ? initPath : null,
        initialLeafName: initPath !== info.path ? shortStateName(initPath) : null,
      });
    }
    return list;
  }, [stateIndex]);

  const activeViewedRegion = useMemo(() => {
    if (allRegions.length === 0) return null;
    if (activeSimRegionPath) {
      const match = allRegions.find((r) => r.regionPath === activeSimRegionPath);
      if (match) return match;
    }
    if (activeSimLane) {
      const match = allRegions.find((r) => r.regionPath === activeSimLane.regionPath);
      if (match) return match;
    }
    return allRegions[0]!;
  }, [allRegions, activeSimRegionPath, activeSimLane]);

  const handleSelectPersistentRegion = useCallback(
    (nextRegionPath: string) => {
      activeSimRegionPathRef.current = nextRegionPath;
      setActiveSimRegionPath(nextRegionPath);

      // In Simulate Mode, jump straight to that region's active leaf; in Design Mode, jump to its initial state (or region container)
      const simLane = parallelSimView.lanes.find((l) => l.regionPath === nextRegionPath);
      if (isSimulateMode && simLane) {
        panNodeToUpperThirdKeepingZoom(simLane.leafPath, nodesRef.current, 320);
        return;
      }
      const reg = allRegions.find((r) => r.regionPath === nextRegionPath);
      const focusTarget = reg?.initialLeafPath ?? nextRegionPath;
      panNodeToUpperThirdKeepingZoom(focusTarget, nodesRef.current, 320);
    },
    [parallelSimView.lanes, isSimulateMode, allRegions, panNodeToUpperThirdKeepingZoom],
  );

  // Determine whether Bottom Dock is visible, which tab is active, and which node the persistent AI bar targets
  const hasInspectSelection = Boolean((selectedStateId && selectedNodeConfig) || liveSelectedEdge?.data);
  const showBottomDock = isSimulateMode || dockOpen;
  const aiTargetStateId =
    (selectedStateId && getStateByPath(machine, selectedStateId) ? selectedStateId : null) ??
    (isSimulateMode && activeSimLane && getStateByPath(machine, activeSimLane.leafPath)
      ? activeSimLane.leafPath
      : null) ??
    (isSimulateMode && primarySimFocusPath && getStateByPath(machine, primarySimFocusPath)
      ? primarySimFocusPath
      : null);
  const aiTargetNode = aiTargetStateId ? getStateByPath(machine, aiTargetStateId) : null;
  const effectiveDockTab: DockTab =
    dockTab === 'simulate' && !isSimulateMode
      ? hasInspectSelection
        ? 'inspect'
        : 'health'
      : dockTab === 'inspect' && !hasInspectSelection
        ? isSimulateMode
          ? 'simulate'
          : 'health'
        : dockTab;

  const isHealthTabActive = showBottomDock && !dockCollapsed && effectiveDockTab === 'health';

  const handleToggleHealthDock = () => {
    if (isHealthTabActive) {
      if (isSimulateMode) {
        setDockTab('simulate');
      } else if (hasInspectSelection) {
        setDockTab('inspect');
      } else {
        setDockOpen(false);
      }
    } else {
      setDockOpen(true);
      setDockCollapsed(false);
      setDockTab('health');
    }
  };

  const handleSafeNodesChange = useCallback(
    (changes: NodeChange<StudioNode>[]) => {
      const safe = changes.filter((c) => c.type !== 'remove');
      if (safe.length > 0) onNodesChange(safe);
    },
    [onNodesChange],
  );

  const handleSafeEdgesChange = useCallback(
    (changes: EdgeChange<StudioEdge>[]) => {
      const safe = changes.filter((c) => c.type !== 'remove');
      if (safe.length > 0) onEdgesChange(safe);
    },
    [onEdgesChange],
  );

  const handleNodeMouseEnter: NodeMouseHandler<StudioNode> = useCallback(
    (_e, node) => {
      if (node.type !== 'containerNode') {
        scheduleHoverState(node.id);
      }
    },
    [scheduleHoverState],
  );

  const handleEdgeMouseEnter: EdgeMouseHandler<StudioEdge> = useCallback(
    (_e, edge) => {
      scheduleHoverEdge(edge.id);
    },
    [scheduleHoverEdge],
  );

  const handleNodeClick: NodeMouseHandler<StudioNode> = useCallback(
    (_e, node) => {
      selectNodePreservingTab(node.id);
    },
    [selectNodePreservingTab],
  );

  const handlePaneClick = useCallback(() => {
    setSelectedStateId(null);
    setSelectedEdge(null);
    setEditTarget(null);
    if (isSimulateModeRef.current) {
      setDockTab('simulate');
    } else if (dockTabRef.current === 'inspect') {
      setDockOpen(false);
    }
  }, []);

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Docked canvas toolbar (opaque surface avoids WebKit backdrop-blur repaint overhead during pan/zoom!) */}
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white px-3 py-1.5 dark:border-slate-800/80 dark:bg-slate-950">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setShowAddState((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5 text-cyan-500" />
            {t.addState}
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />

          <button
            type="button"
            onClick={() => void runLayout(layoutDirection, true, true, true)}
            title={t.elkRelayoutTooltip}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-indigo-500" />
            {t.elkRelayout}
          </button>

          <button
            type="button"
            onClick={toggleDirection}
            title={t.dirTooltip}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {layoutDirection === 'DOWN' ? (
              <>
                <ArrowDownUp className="h-3.5 w-3.5 text-cyan-500" />
                {t.dirVertical}
              </>
            ) : (
              <>
                <ArrowLeftRight className="h-3.5 w-3.5 text-cyan-500" />
                {t.dirHorizontal}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={cycleLabelDensity}
            title={t.densityTooltip}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5 text-violet-500" />
            {labelDensity === 'full' ? t.densityFull : labelDensity === 'compact' ? t.densityCompact : t.densityFocus}
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            title={t.exportSvgTooltip}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            SVG
          </button>

          <button
            type="button"
            onClick={() => setShowMinimap((v) => !v)}
            title={showMinimap ? t.minimapHide : t.minimapShow}
            className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium transition ${
              showMinimap
                ? 'bg-slate-100 text-cyan-600 dark:bg-slate-800 dark:text-cyan-400'
                : 'text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
            }`}
          >
            <MapIcon className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Right Group of Canvas Toolbar: Always-Visible Region Switcher (whenever machine has regions!) + Health Pill */}
        <div className="flex flex-wrap items-center gap-2">
          {allRegions.length > 0 && activeViewedRegion && (() => {
            const viewedLane = parallelSimView.lanes.find(
              (l) => l.regionPath === activeViewedRegion.regionPath,
            );
            const activeIdx = Math.max(
              0,
              allRegions.findIndex((r) => r.regionPath === activeViewedRegion.regionPath),
            );
            const dotCls =
              REGION_DOT_COLORS[activeViewedRegion.accentIndex % REGION_DOT_COLORS.length]!;
            const locateTarget =
              (isSimulateMode && viewedLane ? viewedLane.leafPath : null) ??
              activeViewedRegion.initialLeafPath ??
              activeViewedRegion.regionPath;

            return (
              <div
                data-testid="persistent-region-bar"
                className="flex flex-nowrap items-center gap-1.5 rounded-lg border border-slate-200/90 bg-slate-50/90 px-2 py-0.5 dark:border-slate-700/80 dark:bg-slate-900/90"
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${dotCls}`} aria-hidden="true" />
                <label
                  htmlFor="sim-region-select"
                  className="hidden shrink-0 whitespace-nowrap text-[11px] font-medium text-slate-500 dark:text-slate-400 xl:inline"
                >
                  {t.simRegionSelectLabel}
                </label>
                <div className="relative flex min-w-0 items-center">
                  <select
                    id="sim-region-select"
                    data-testid="sim-region-select"
                    aria-label={t.simRegionSelectLabel}
                    value={activeViewedRegion.regionPath}
                    onChange={(e) => handleSelectPersistentRegion(e.target.value)}
                    className={`max-w-[220px] cursor-pointer appearance-none truncate rounded-md border py-0.5 pl-2 pr-6 font-mono text-[11.5px] font-semibold outline-none transition ${
                      viewedLane?.isFinal
                        ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-800 focus:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-200'
                        : 'border-cyan-500/35 bg-white text-slate-900 focus:border-cyan-500 dark:bg-slate-950 dark:text-white'
                    }`}
                  >
                    {allRegions.map((reg) => {
                      const lane = parallelSimView.lanes.find((l) => l.regionPath === reg.regionPath);
                      let text = reg.regionName;
                      if (isSimulateMode && lane) {
                        const isAtInit = !lane.isFinal && lane.regionNode?.initial === lane.leafName;
                        const prefix = lane.isFinal ? '✓ ' : isAtInit ? '▶ ' : '● ';
                        text = `${prefix}${reg.regionName} · ${lane.leafName}`;
                      } else if (reg.initialLeafName) {
                        text = `${reg.regionName} · ▶ ${reg.initialLeafName}`;
                      }
                      return (
                        <option
                          key={reg.regionPath}
                          value={reg.regionPath}
                          className="bg-white text-slate-900 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {text}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-slate-500 dark:text-slate-400" />
                </div>
                <span className="shrink-0 whitespace-nowrap rounded bg-slate-200/70 px-1 py-0.2 font-mono text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  {activeIdx + 1}/{allRegions.length}
                </span>
                <button
                  type="button"
                  onClick={() => focusNodeUpperThird(locateTarget, nodes, 320)}
                  title={t.dockFocusThisRegionTooltip}
                  className="inline-flex shrink-0 items-center rounded p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                >
                  <LocateFixed className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })()}

          {/* Health Score Pill */}
          {health && (
            <button
              type="button"
              onClick={handleToggleHealthDock}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                health.status === 'critical'
                  ? 'border-rose-500/40 bg-rose-50/95 text-rose-700 hover:bg-rose-100 dark:bg-rose-950/90 dark:text-rose-300 dark:hover:bg-rose-900/80'
                  : health.status === 'warning'
                    ? 'border-amber-500/40 bg-amber-50/95 text-amber-800 hover:bg-amber-100 dark:bg-amber-950/90 dark:text-amber-300 dark:hover:bg-amber-900/80'
                    : 'border-emerald-500/40 bg-emerald-50/95 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/90 dark:text-emerald-300 dark:hover:bg-emerald-900/80'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span className="font-mono font-semibold">{t.healthPill(health.score)}</span>
              {issueCounts.errors > 0 && <span>{t.healthErrors(issueCounts.errors)}</span>}
              {issueCounts.warnings > 0 && <span>{t.healthWarnings(issueCounts.warnings)}</span>}
              {isHealthTabActive ? (
                <ChevronDown className="h-3.5 w-3.5 opacity-70" />
              ) : (
                <ChevronUp className="h-3.5 w-3.5 opacity-70" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* Add State Popover */}
      {showAddState && (
        <form
          onSubmit={handleAddState}
          className="absolute left-3.5 top-14 z-30 w-72 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {t.addStateHeading}
            </span>
            <button
              type="button"
              onClick={() => setShowAddState(false)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={newStateName}
            onChange={(e) => setNewStateName(e.target.value)}
            placeholder={t.addStatePlaceholder}
            autoFocus
            className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <label className="mt-2.5 flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={newStateAsync}
              onChange={(e) => setNewStateAsync(e.target.checked)}
              className="rounded border-slate-300 text-cyan-600"
            />
            {t.addStateAsyncLabel}
          </label>
          <button
            type="submit"
            className="mt-3 w-full rounded-lg bg-cyan-600 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            {t.addStateSubmit}
          </button>
        </form>
      )}

      {/* Drag-to-connect Event Modal */}
      {pendingConn && (
        <form
          onSubmit={commitConnection}
          className="absolute left-1/2 top-16 z-30 w-80 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <GitBranch className="h-3.5 w-3.5 text-cyan-500" />
              {t.connectHeading}
            </span>
            <button
              type="button"
              onClick={() => setPendingConn(null)}
              className="rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="mb-3 rounded-md bg-slate-100 px-2.5 py-1.5 font-mono text-[11px] text-slate-700 dark:bg-slate-950 dark:text-cyan-300">
            {pendingConn.source} → {pendingConn.target}
          </p>
          <div className="space-y-2">
            <input
              type="text"
              value={newEventName}
              onChange={(e) => setNewEventName(e.target.value)}
              placeholder={t.connectEventPlaceholder}
              autoFocus
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={newEventGuard}
              onChange={(e) => setNewEventGuard(e.target.value)}
              placeholder={t.connectGuardPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={newEventActions}
              onChange={(e) => setNewEventActions(e.target.value)}
              placeholder={t.connectActionsPlaceholder}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingConn(null)}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              {t.confirmConnect}
            </button>
          </div>
        </form>
      )}

      {/* React Flow Interactive Graph Container (flex-1 so Bottom Dock never overlaps canvas or Controls!) */}
      <div ref={canvasContainerRef} className="relative flex-1 overflow-hidden">
        <ReactFlow
          nodes={displayNodes}
          edges={displayEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          nodesDraggable={!isSimulateMode && !isHierarchicalMachine}
          deleteKeyCode={null}
          onNodesChange={handleSafeNodesChange}
          onEdgesChange={handleSafeEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onConnect={handleConnect}
          onNodeMouseEnter={handleNodeMouseEnter}
          onNodeMouseLeave={clearHoverFocusImmediate}
          onEdgeMouseEnter={handleEdgeMouseEnter}
          onEdgeMouseLeave={clearHoverFocusImmediate}
          onNodeClick={handleNodeClick}
          onEdgeClick={handleEdgeClick}
          onPaneClick={handlePaneClick}
          minZoom={0.1}
          maxZoom={1.75}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1.2}
            color={theme === 'dark' ? '#1e293b' : '#cbd5e1'}
          />
          <Controls position="bottom-left" />
          {showMinimap && (
            <MiniMap
              position="bottom-right"
              style={{ width: 148, height: 100 }}
              nodeColor={(n) => {
                const d = n.data as StudioNode['data'] | undefined;
                if (d?.isSimActive) return '#10b981';
                if (d?.issues?.some((i) => i.severity === 'error')) return '#f43f5e';
                if (d?.issues?.some((i) => i.severity === 'warning')) return '#f59e0b';
                return theme === 'dark' ? '#334155' : '#94a3b8';
              }}
              maskColor={theme === 'dark' ? 'rgba(2, 6, 23, 0.72)' : 'rgba(241, 245, 249, 0.72)'}
            />
          )}
        </ReactFlow>

        {/* On-Demand Visual Node Edit Drawer (ONLY opens when clicking Pencil icon or Edit button, bounded above Bottom Dock) */}
        {!isSimulateMode && editingNodeId && editingNodeConfig && (
          <div className="absolute right-3 top-3 z-30 max-h-[calc(100%-24px)] w-[348px] overflow-y-auto rounded-xl border border-cyan-500/35 bg-white/98 p-4 shadow-2xl backdrop-blur dark:border-cyan-500/30 dark:bg-slate-900/98">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                <Pencil className="h-3 w-3" />
                {t.nodeInspectorHeading}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={deleteEditingState}
                  title={t.nodeDeleteTitle}
                  className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setEditTarget(null)}
                  className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  {t.dockDoneBtn}
                </button>
              </div>
            </div>

            {/* Safe Cascade Rename */}
            <form onSubmit={handleRenameEditingState} className="mt-2.5 flex gap-1.5">
              <input
                type="text"
                value={renameDraft}
                onChange={(e) => setRenameDraft(e.target.value)}
                className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs font-semibold text-cyan-700 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-cyan-400"
              />
              <button
                type="submit"
                disabled={!renameDraft.trim() || renameDraft.trim() === shortStateName(editingNodeId)}
                className="rounded-md bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-white disabled:opacity-35 dark:bg-cyan-500 dark:text-slate-950"
              >
                {t.nodeRenameBtn}
              </button>
            </form>

            <div className="mt-3 space-y-2.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t.nodeTypeLabel}</span>
                <select
                  value={editingNodeConfig.type ?? 'atomic'}
                  onChange={(e) =>
                    updateEditingNode((n) => {
                      n.type = e.target.value as StateNodeType;
                    })
                  }
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
                >
                  <option value="atomic">{t.nodeTypeAtomic}</option>
                  <option value="final">{t.nodeTypeFinal}</option>
                  <option value="compound">compound</option>
                  <option value="parallel">parallel</option>
                </select>
              </div>

              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t.nodeAsyncLabel}</span>
                <input
                  type="checkbox"
                  checked={Boolean(editingNodeConfig.meta?.isAsync)}
                  onChange={(e) =>
                    updateEditingNode((n) => {
                      n.meta = { ...(n.meta ?? {}), isAsync: e.target.checked };
                    })
                  }
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t.nodeInitialLabel}</span>
                <input
                  type="checkbox"
                  checked={(() => {
                    const entry = getParentEntryByPath(machine, editingNodeId);
                    if (!entry) return false;
                    return entry.parentNode
                      ? entry.parentNode.initial === entry.key
                      : machine.initial === entry.key;
                  })()}
                  onChange={(e) => {
                    if (!e.target.checked) return;
                    const next = structuredClone(machine);
                    const entry = getParentEntryByPath(next, editingNodeId);
                    if (!entry) return;
                    if (entry.parentNode) {
                      entry.parentNode.initial = entry.key;
                    } else {
                      next.initial = entry.key;
                    }
                    onChangeMachine(next);
                  }}
                />
              </label>

              <div>
                <span className="mb-1 flex items-center gap-1 text-slate-500 dark:text-slate-400">
                  <Gauge className="h-3 w-3 text-amber-500" />
                  {t.nodeCapacityLabel}
                </span>
                <input
                  type="text"
                  value={
                    editingNodeConfig.meta?.capacity !== undefined
                      ? String(editingNodeConfig.meta.capacity)
                      : ''
                  }
                  onChange={(e) =>
                    updateEditingNode((n) => {
                      const raw = e.target.value.trim();
                      n.meta = { ...(n.meta ?? {}) };
                      if (!raw) {
                        delete n.meta.capacity;
                      } else if (/^\d+$/.test(raw)) {
                        n.meta.capacity = Number(raw);
                      } else {
                        n.meta.capacity = raw;
                      }
                    })
                  }
                  placeholder={t.nodeCapacityPlaceholder}
                  className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <span className="mb-1 block text-slate-500 dark:text-slate-400">{t.nodeDescLabel}</span>
                <textarea
                  rows={4}
                  value={editingNodeConfig.description ?? ''}
                  onChange={(e) =>
                    updateEditingNode((n) => {
                      n.description = e.target.value;
                    })
                  }
                  className="min-h-[96px] w-full resize-y rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs leading-relaxed outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950"
                />
              </div>

              <div>
                <span className="mb-1 flex items-center gap-1 text-violet-600 dark:text-violet-400">
                  <Sparkles className="h-3 w-3" />
                  {t.nodeAiPromptLabel}
                </span>
                <textarea
                  rows={3}
                  value={editingNodeConfig.meta?.aiPrompt ?? ''}
                  onChange={(e) =>
                    updateEditingNode((n) => {
                      const val = e.target.value;
                      n.meta = { ...(n.meta ?? {}) };
                      if (val.trim().length > 0) {
                        n.meta.aiPrompt = val;
                      } else {
                        delete n.meta.aiPrompt;
                      }
                    })
                  }
                  placeholder={t.nodeAiPromptPlaceholder}
                  className="min-h-[74px] w-full resize-y rounded-lg border border-violet-500/30 bg-violet-500/5 p-2.5 text-xs leading-relaxed outline-none focus:border-violet-500 dark:border-violet-500/30 dark:bg-violet-950/30 dark:text-violet-100"
                />
              </div>

              {/* Inline Quick-Add Outgoing Transition */}
              {editingNodeConfig.type !== 'final' && (
                <div className="border-t border-slate-200 pt-2.5 dark:border-slate-800">
                  <div className="mb-1.5 font-semibold text-slate-700 dark:text-slate-200">
                    {t.nodeAddTransitionHeading}
                  </div>
                  <form onSubmit={handleInlineAddTransition} className="space-y-1.5">
                    <input
                      type="text"
                      value={inlineEvent}
                      onChange={(e) => setInlineEvent(e.target.value)}
                      placeholder={t.nodeInlineEventPlaceholder}
                      className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950"
                    />
                    <div className="flex gap-1.5">
                      <select
                        value={inlineTarget}
                        onChange={(e) => setInlineTarget(e.target.value)}
                        className="min-w-0 flex-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-950"
                      >
                        {allStateIds.map((sid) => (
                          <option key={sid} value={sid}>
                            → {sid}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={inlineGuard}
                        onChange={(e) => setInlineGuard(e.target.value)}
                        placeholder={t.nodeInlineGuardPlaceholder}
                        className="w-24 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950"
                      />
                    </div>
                    <button
                      type="submit"
                      className="w-full rounded-md bg-cyan-600 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
                    >
                      {t.nodeInlineAddBtn}
                    </button>
                  </form>
                </div>
              )}
            </div>
          </div>
        )}

        {/* On-Demand Visual Edge Edit Drawer (ONLY opens when clicking Pencil icon or Edit button) */}
        {!isSimulateMode && liveEditingEdge?.data && (
          <div className="absolute right-3 top-3 z-30 max-h-[calc(100%-24px)] w-80 overflow-y-auto rounded-xl border border-cyan-500/35 bg-white/98 p-3.5 shadow-2xl backdrop-blur dark:border-cyan-500/30 dark:bg-slate-900/98">
            <div className="flex items-center justify-between">
              <div>
                <div className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                  <Pencil className="h-2.5 w-2.5" />
                  {t.edgeInspectorHeading}
                </div>
                <div className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">
                  {liveEditingEdge.data.sourceState} → {liveEditingEdge.data.targetState}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {t.dockDoneBtn}
              </button>
            </div>
            <div className="mt-3 space-y-2.5">
              {liveEditingEdge.data.items.map((item, idx) => (
                <div
                  key={`${item.kind}-${item.event}-${item.branchIndex}-${idx}`}
                  className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-950"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100">
                      {item.kind === 'onDone'
                        ? '⚡ onDone'
                        : item.kind === 'after'
                          ? `⏱ after ${item.event}ms`
                          : item.event}
                    </span>
                    <button
                      type="button"
                      onClick={() => deleteTransitionItem(liveEditingEdge.data!.sourceState, item)}
                      title={t.edgeDeleteBranchTitle}
                      className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="w-12 shrink-0 text-[10.5px] text-slate-400">{t.edgeTargetLabel}</span>
                    <select
                      value={liveEditingEdge.data!.targetState}
                      onChange={(e) =>
                        updateTransitionItem(liveEditingEdge.data!.sourceState, item, {
                          target: e.target.value,
                        })
                      }
                      className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] dark:border-slate-700 dark:bg-slate-900"
                    >
                      {allStateIds.map((sid) => (
                        <option key={sid} value={sid}>
                          {sid}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="w-12 shrink-0 text-[10.5px] text-slate-400">Guard</span>
                    <input
                      type="text"
                      value={item.guard ?? ''}
                      onChange={(e) =>
                        updateTransitionItem(liveEditingEdge.data!.sourceState, item, {
                          guard: e.target.value,
                        })
                      }
                      placeholder={t.edgeGuardPlaceholder}
                      className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="w-12 shrink-0 text-[10.5px] text-slate-400">Actions</span>
                    <input
                      type="text"
                      value={item.actions.join(', ')}
                      onChange={(e) =>
                        updateTransitionItem(liveEditingEdge.data!.sourceState, item, {
                          actionsText: e.target.value,
                        })
                      }
                      placeholder={t.edgeActionsPlaceholder}
                      className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px] outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Unified Non-Overlapping Bottom Context Dock (Chrome DevTools-Style Resizable!) */}
      {showBottomDock && (
        <div
          className={`relative z-20 shrink-0 border-t bg-white/98 shadow-[0_-6px_24px_rgba(15,23,42,0.06)] dark:bg-slate-950/98 dark:shadow-[0_-8px_28px_rgba(0,0,0,0.4)] ${
            effectiveDockTab === 'simulate'
              ? 'border-emerald-500/40'
              : effectiveDockTab === 'inspect'
                ? 'border-cyan-500/35'
                : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          {/* Draggable Top Resize Handle (Chrome DevTools style) */}
          {!dockCollapsed && (
            <div
              role="separator"
              aria-orientation="horizontal"
              title={t.dockResizeTooltip}
              onMouseDown={handleDockResizeMouseDown}
              onDoubleClick={handleDockResizeDoubleClick}
              className={`group absolute -top-[4px] left-0 right-0 z-30 flex h-[8px] cursor-row-resize items-center justify-center transition-colors ${
                isResizingDock ? 'bg-cyan-500/25' : 'hover:bg-cyan-500/15'
              }`}
            >
              <span
                className={`h-[3px] w-12 rounded-full transition-colors ${
                  isResizingDock
                    ? 'bg-cyan-500'
                    : 'bg-slate-300/80 group-hover:bg-cyan-500/80 dark:bg-slate-700/90'
                }`}
              />
            </div>
          )}

          {/* Unified Dock Header Bar (single-line, zero duplication) */}
          <div className="flex flex-nowrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-1.5 dark:border-slate-800/80 dark:bg-slate-900/75">
            {/* Left: Contextual Tab Pills */}
            <div className="flex min-w-0 items-center gap-1 overflow-hidden">
              {isSimulateMode && simActiveState && (
                <button
                  type="button"
                  onClick={() => {
                    setDockTab('simulate');
                    setDockCollapsed(false);
                  }}
                  className={`inline-flex max-w-[440px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveDockTab === 'simulate' && !dockCollapsed
                      ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/35 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-emerald-500" />
                  <span className="shrink-0">{t.dockTabSimulate}</span>
                  {simActiveLeafPaths.length > 1 && (
                    <span className="shrink-0 rounded-full bg-indigo-500/20 px-1.5 py-0.2 font-mono text-[10px] font-bold text-indigo-700 dark:text-indigo-300">
                      {parallelSimView.doneRegionPaths.size}/{parallelSimView.lanes.length}
                    </span>
                  )}
                  <span className="truncate font-mono text-[11px] opacity-85">
                    ·{' '}
                    {simActiveLeafPaths.length > 1 && primarySimFocusPath
                      ? shortStateName(primarySimFocusPath)
                      : simActiveState}
                  </span>
                </button>
              )}

              {hasInspectSelection && (
                <button
                  type="button"
                  onClick={() => {
                    setDockTab('inspect');
                    setDockCollapsed(false);
                  }}
                  className={`inline-flex max-w-[260px] items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveDockTab === 'inspect' && !dockCollapsed
                      ? 'bg-cyan-500/15 text-cyan-700 ring-1 ring-cyan-500/35 dark:bg-cyan-500/20 dark:text-cyan-300'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <Eye className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate font-mono">
                    {selectedStateId
                      ? t.dockTabInspectNode(selectedStateId)
                      : liveSelectedEdge?.data
                        ? t.dockTabInspectEdge(
                            liveSelectedEdge.data.sourceState,
                            liveSelectedEdge.data.targetState,
                          )
                        : ''}
                  </span>
                </button>
              )}

              {health && (
                <button
                  type="button"
                  onClick={() => {
                    setDockTab('health');
                    setDockCollapsed(false);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition ${
                    effectiveDockTab === 'health' && !dockCollapsed
                      ? 'bg-slate-200/90 text-slate-900 dark:bg-slate-800 dark:text-white'
                      : 'text-slate-500 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100'
                  }`}
                >
                  <Activity className="h-3.5 w-3.5" />
                  <span>{t.dockTabHealth}</span>
                  <span className="font-mono text-[10.5px] opacity-80">{health.score}/100</span>
                  {issueCounts.errors + issueCounts.warnings > 0 && (
                    <span
                      className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] font-semibold ${
                        issueCounts.errors > 0
                          ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-500/20 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {issueCounts.errors + issueCounts.warnings}
                    </span>
                  )}
                </button>
              )}

              {/* Compact summary preview when collapsed in Simulate Mode */}
              {dockCollapsed && isSimulateMode && activeSimNodeDesc && (
                <span className="ml-2 hidden max-w-md truncate text-xs text-slate-500 dark:text-slate-400 md:inline">
                  {activeSimNodeDesc}
                </span>
              )}
            </div>

            {/* Right: Context Action Buttons + Collapse/Close */}
            <div className="flex shrink-0 items-center gap-1">
              {/* Always surface "Simulate Here" whenever a node is selected (works across Simulate / Health / Inspect tabs!) */}
              {selectedStateId &&
                effectiveDockTab !== 'inspect' &&
                (!isSimulateMode || !simActivePaths.has(selectedStateId)) && (
                  <button
                    type="button"
                    data-testid="dock-sim-here-btn"
                    onClick={() => handleStartSimFromNode(selectedStateId)}
                    title={`${t.simFromSelectedTooltip}: ${selectedStateId}`}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-emerald-500"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>{t.simFromSelectedBtn}</span>
                  </button>
                )}

              {effectiveDockTab === 'simulate' && isSimulateMode && simActiveState && (
                <>
                  {/* Replaced redundant All Regions / Fit All buttons with compact step counter (+ locate for flat mode) */}
                  <span className="shrink-0 whitespace-nowrap rounded bg-slate-200/70 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {t.dockStepCount(simLogs.length)}
                  </span>
                  {!isMultiRegionActive && (
                    <button
                      type="button"
                      onClick={() => focusActiveSimulationView(nodes, 340)}
                      title={t.dockFocusNodeBtn}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <LocateFixed className="h-3 w-3" />
                      <span className="hidden sm:inline">{t.dockFocusNodeBtn}</span>
                    </button>
                  )}

                  <div className="mx-0.5 h-3.5 w-px bg-slate-200 dark:bg-slate-800" />

                  {!simDone && (
                    <button
                      type="button"
                      onClick={() => setAutoPlaying((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                        autoPlaying
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {autoPlaying ? (
                        <>
                          <Pause className="h-3 w-3" />
                          {t.simPausePlay}
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3 w-3" />
                          {t.simAutoPlay}
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!simCanStepBack}
                    onClick={() => {
                      setAutoPlaying(false);
                      setSelectedStateId(null);
                      clearHoverFocusImmediate();
                      onSimStepBack();
                    }}
                    title={t.simStepBackTooltip}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <Undo2 className="h-3 w-3" />
                    {t.simStepBack}
                  </button>

                  <button
                    type="button"
                    disabled={!simCanStepForward}
                    onClick={() => {
                      setAutoPlaying(false);
                      setSelectedStateId(null);
                      clearHoverFocusImmediate();
                      onSimStepForward();
                    }}
                    title={t.simStepForwardTooltip}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <Redo2 className="h-3 w-3" />
                    {t.simStepForward}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      setSelectedStateId(null);
                      clearHoverFocusImmediate();
                      skipCameraForStateRef.current = null;
                      lastFollowedSimStateRef.current = null;
                      onSimReset();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    {t.simReset}
                  </button>
                </>
              )}

              {effectiveDockTab === 'inspect' && hasInspectSelection && (
                <>
                  {selectedStateId && (
                    <>
                      <button
                        type="button"
                        data-testid="dock-sim-here-btn"
                        onClick={() => handleStartSimFromNode(selectedStateId)}
                        title={t.simFromSelectedTooltip}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
                      >
                        <Play className="h-3 w-3 fill-current" />
                        {t.simFromSelectedBtn}
                      </button>
                      <button
                        type="button"
                        onClick={() => focusNodeUpperThird(selectedStateId, nodes, 340)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                      >
                        <LocateFixed className="h-3 w-3" />
                        {t.dockFocusNodeBtn}
                      </button>
                    </>
                  )}

                  {!isSimulateMode && (
                    <button
                      type="button"
                      onClick={() => {
                        if (selectedStateId) {
                          setEditTarget({ kind: 'node', id: selectedStateId });
                        } else if (liveSelectedEdge) {
                          setEditTarget({ kind: 'edge', id: liveSelectedEdge.id });
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-cyan-600 px-2.5 py-1 text-xs font-semibold text-white transition hover:bg-cyan-500"
                    >
                      <Pencil className="h-3 w-3" />
                      {selectedStateId ? t.dockEditNodeBtn : t.dockEditEdgeBtn}
                    </button>
                  )}
                </>
              )}

              <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-800" />

              <button
                type="button"
                onClick={() => setDockCollapsed((v) => !v)}
                title={dockCollapsed ? t.dockExpand : t.collapse}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                {dockCollapsed ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    <span>{t.dockExpand}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    <span>{t.collapse}</span>
                  </>
                )}
              </button>

              {!isSimulateMode && (
                <button
                  type="button"
                  onClick={() => {
                    setDockOpen(false);
                    setEditTarget(null);
                  }}
                  title={t.dockClose}
                  className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-200/70 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-100"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Unified Dock Body: Default = exact full height (zero outer scrollbar); dragging shorter enables outer scroll; inner components have fixed slots with internal scrollbars */}
          {!dockCollapsed && (
            <div
              data-testid="bottom-dock-viewport"
              style={{ height: dockHeight }}
              className={dockHeight < DOCK_FULL_HEIGHT ? 'overflow-y-auto' : 'overflow-y-hidden'}
            >
              <div
                data-testid="bottom-dock-inner"
                style={{ height: DOCK_FULL_HEIGHT }}
                className="flex flex-col px-4 py-2.5"
              >
                <div className="flex min-h-0 flex-1 flex-col">
              {/* TAB 1: SIMULATION CONTROL & FULL STATE DESCRIPTION */}
              {effectiveDockTab === 'simulate' && isSimulateMode && simActiveState && (
                isMultiRegionActive && !simDone && activeSimLane ? (
                  /* PARALLEL MULTI-REGION CONSOLE (Region switcher is permanently docked in top canvas toolbar — full body height goes to Description + Next-Step Actions!) */
                  <div className="flex min-h-0 flex-1 flex-col gap-2">
                    {/* ALWAYS 2-Column Side-by-Side Decision Stage (Fixed-Header Cards, never stacks or clips downstream buttons!) */}
                    {(() => {
                      const lane = activeSimLane;
                      const cap = formatCapacity(lane.regionNode?.meta?.capacity);
                      const isAtRegionInitial =
                        !lane.isFinal && lane.regionNode?.initial === lane.leafName;
                      const nextUnfinished = parallelSimView.lanes.find(
                        (l) => !l.isFinal && l.regionPath !== lane.regionPath,
                      );
                      // Only show guards relevant to THIS region (and container-level global events) so guards from other regions never crowd out actions!
                      const scopedGuards = Array.from(
                        new Set(
                          [...lane.events, ...parallelSimView.globalEvents].flatMap((ev) =>
                            ev.targets.map((tr) => tr.guard).filter((g): g is string => Boolean(g)),
                          ),
                        ),
                      );

                      return (
                        <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
                          {/* Left Card: Active Region's Current State (Fixed Header) + Scrollable Description */}
                          <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/75">
                            <div
                              data-testid="sim-desc-header"
                              className="flex h-[34px] shrink-0 items-center justify-between gap-1.5 border-b border-slate-200/80 bg-slate-100/80 px-3 dark:border-slate-800 dark:bg-slate-900/95"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span className="inline-flex min-w-0 items-center gap-1 truncate rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11.5px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                                  {lane.isFinal ? (
                                    <CheckCircle2 className="h-3 w-3 shrink-0" />
                                  ) : isAtRegionInitial ? (
                                    <Play className="h-2.5 w-2.5 shrink-0 fill-current" />
                                  ) : (
                                    <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                                  )}
                                  <span className="truncate">
                                    {lane.regionName}.{lane.leafName}
                                  </span>
                                </span>
                                {isAtRegionInitial && (
                                  <span className="shrink-0 rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                                    {t.nodeStartBadge}
                                  </span>
                                )}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                {cap && (
                                  <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                    <Gauge className="h-2.5 w-2.5" />
                                    {cap}
                                  </span>
                                )}
                                <button
                                  type="button"
                                  onClick={() => focusNodeUpperThird(lane.leafPath, nodes, 320)}
                                  title={t.dockFocusThisRegionTooltip}
                                  className="inline-flex shrink-0 items-center rounded p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
                                >
                                  <LocateFixed className="h-3 w-3" />
                                </button>
                              </div>
                            </div>

                            <div
                              data-testid="sim-desc-body"
                              className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-slate-100"
                            >
                              {lane.leafNode?.description || t.dockNoDesc}
                            </div>
                          </div>

                          {/* Right Card: Next-Step Decision Actions (Fixed Header + Generous Scrollable Body + Fixed-Label Compact Footers) */}
                          <div className="col-span-7 flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-500/25 bg-white/90 dark:border-emerald-500/20 dark:bg-slate-900/75">
                            <div
                              data-testid="sim-actions-header"
                              className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-emerald-500/[0.06] px-3 dark:border-slate-800 dark:bg-emerald-950/35"
                            >
                              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-800 dark:text-emerald-200">
                                <Play className="h-3 w-3 fill-current text-emerald-500" />
                                <span>{t.simNextActionsTitle}</span>
                              </span>
                              <div className="flex shrink-0 items-center gap-2">
                                {parallelSimView.onDoneTarget && (
                                  <span
                                    title={t.simJoinProgress(
                                      parallelSimView.doneRegionPaths.size,
                                      parallelSimView.lanes.length,
                                      parallelSimView.onDoneTarget,
                                    )}
                                    className="hidden font-mono text-[10px] text-violet-600 dark:text-violet-300 md:inline"
                                  >
                                    onDone → {parallelSimView.onDoneTarget}
                                  </span>
                                )}
                                <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                                  {t.simBranchesCount(lane.events.length)}
                                </span>
                              </div>
                            </div>

                            <div
                              data-testid="sim-actions-body"
                              className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5"
                            >
                              {lane.isFinal ? (
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                  <span className="inline-flex items-center gap-1.5">
                                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                                    {t.simRegionDoneWaiting}
                                  </span>
                                  {nextUnfinished && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        activeSimRegionPathRef.current = nextUnfinished.regionPath;
                                        setActiveSimRegionPath(nextUnfinished.regionPath);
                                        panNodeToUpperThirdKeepingZoom(
                                          nextUnfinished.leafPath,
                                          nodesRef.current,
                                          320,
                                        );
                                      }}
                                      className="inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-emerald-500"
                                    >
                                      {t.simNextUnfinishedRegion}: {nextUnfinished.regionName}
                                      <ChevronRight className="h-3 w-3" />
                                    </button>
                                  )}
                                </div>
                              ) : lane.events.length === 0 ? (
                                <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-400 dark:border-slate-700">
                                  {t.simNoEventsIdle}
                                </div>
                              ) : (
                                <div className="flex flex-wrap gap-2">
                                  {lane.events.map((ev) => {
                                    const activeBranch = ev.targets.find((tr) => tr.guardSatisfied);
                                    const firstBranch = ev.targets[0];
                                    const blocked = !activeBranch;
                                    const tone = classifyEventTone(ev.event, ev.kind);
                                    const rawTrigger =
                                      ev.kind === 'after' ? `__AFTER_${ev.event}` : ev.event;
                                    const display =
                                      ev.kind === 'after' ? `⏱ ${ev.event}ms` : ev.event;

                                    const btnTone = blocked
                                      ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500'
                                      : tone === 'error'
                                        ? 'border-rose-500/40 bg-rose-500/12 text-rose-700 hover:bg-rose-500/22 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/28'
                                        : tone === 'timeout'
                                          ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 hover:bg-amber-500/22 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/28'
                                          : 'border-emerald-500/60 bg-emerald-600 text-white shadow-xs hover:bg-emerald-500';

                                    return (
                                      <button
                                        key={`${ev.sourcePath}-${ev.kind}-${ev.event}`}
                                        type="button"
                                        disabled={blocked}
                                        onMouseEnter={() => {
                                          if (!blocked && activeBranch?.resolvedTargetPath) {
                                            setHoveredSimPreview({
                                              source: ev.sourcePath,
                                              target: activeBranch.resolvedTargetPath,
                                            });
                                          }
                                        }}
                                        onMouseLeave={() => setHoveredSimPreview(null)}
                                        onClick={() => {
                                          setAutoPlaying(false);
                                          setHoveredSimPreview(null);
                                          setSelectedStateId(null);
                                          clearHoverFocusImmediate();
                                          onSimSendEvent(rawTrigger, `[${lane.regionName}] ${display}`);
                                        }}
                                        className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${btnTone}`}
                                      >
                                        <Play className="h-3 w-3 fill-current opacity-85" />
                                        <span>{display}</span>
                                        <span className="text-[11px] font-normal opacity-90">
                                          {activeBranch
                                            ? `→ ${activeBranch.target}`
                                            : `${firstBranch?.guard ? `[${firstBranch.guard}] ` : ''}${t.simGuardBlocked}`}
                                        </span>
                                        {blocked && <Shield className="h-3 w-3" />}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Compact Fixed-Label Footer: Container-Level Global Events */}
                            {parallelSimView.globalEvents.length > 0 && (
                              <div className="flex shrink-0 items-center gap-2 border-t border-slate-200/80 bg-slate-50/75 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950/45">
                                <span className="shrink-0 whitespace-nowrap text-[10.5px] font-semibold text-violet-600 dark:text-violet-300">
                                  {t.simGlobalEventsShortLabel}
                                </span>
                                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                                  {parallelSimView.globalEvents.map((ev) => {
                                    const activeBranch = ev.targets.find((tr) => tr.guardSatisfied);
                                    const blocked = !activeBranch;
                                    const rawTrigger =
                                      ev.kind === 'after' ? `__AFTER_${ev.event}` : ev.event;
                                    const display =
                                      ev.kind === 'after' ? `⏱ ${ev.event}ms` : ev.event;
                                    return (
                                      <button
                                        key={`global-${ev.sourcePath}-${ev.event}`}
                                        type="button"
                                        disabled={blocked}
                                        onMouseEnter={() => {
                                          if (!blocked && activeBranch?.resolvedTargetPath) {
                                            setHoveredSimPreview({
                                              source: ev.sourcePath,
                                              target: activeBranch.resolvedTargetPath,
                                            });
                                          }
                                        }}
                                        onMouseLeave={() => setHoveredSimPreview(null)}
                                        onClick={() => {
                                          setAutoPlaying(false);
                                          setHoveredSimPreview(null);
                                          clearHoverFocusImmediate();
                                          onSimSendEvent(rawTrigger, display);
                                        }}
                                        className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-violet-500/40 bg-violet-500/12 px-2 py-0.5 font-mono text-[10.5px] font-semibold text-violet-700 transition hover:bg-violet-500/20 disabled:opacity-40 dark:text-violet-300"
                                      >
                                        <Play className="h-2.5 w-2.5 fill-current" />
                                        <span>{display}</span>
                                        {activeBranch && (
                                          <span className="text-[10px] font-normal opacity-85">
                                            → {activeBranch.target}
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}

                            {/* Compact Fixed-Label Footer: Active-Region Guards ONLY */}
                            {scopedGuards.length > 0 && (
                              <div className="flex shrink-0 items-center gap-2 border-t border-slate-200/80 bg-slate-50/75 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950/45">
                                <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                                  <Shield className="h-3 w-3 text-amber-500" />
                                  {t.simGuardsShortLabel}
                                </span>
                                <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                                  {scopedGuards.map((g) => {
                                    const enabled = simGuardValues[g] ?? true;
                                    return (
                                      <button
                                        key={g}
                                        type="button"
                                        onClick={() => onSimToggleGuard(g, !enabled)}
                                        className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium transition ${
                                          enabled
                                            ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/22 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
                                            : 'border-rose-500/40 bg-rose-500/12 text-rose-700 hover:bg-rose-500/22 dark:text-rose-300 dark:hover:bg-rose-500/25'
                                        }`}
                                      >
                                        <span>{g}</span>
                                        <span className="font-bold">{enabled ? 'true' : 'false'}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                ) : (
                <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
                  {/* Left Card: Current State Identity (Fixed Header) + Scrollable Description + Fixed Breadcrumb Footer */}
                  <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/75">
                    <div
                      data-testid="sim-desc-header"
                      className="flex h-[34px] shrink-0 items-center justify-between gap-1.5 border-b border-slate-200/80 bg-slate-100/80 px-3 dark:border-slate-800 dark:bg-slate-900/95"
                    >
                      <div className="flex min-w-0 items-center gap-1.5">
                        <span className="inline-flex min-w-0 items-center gap-1.5 truncate rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11.5px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                          <span className="truncate">
                            {t.simHudCurrent}：{simActiveState}
                          </span>
                        </span>
                        {activeSimNode?.meta?.isAsync && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                            <Zap className="h-2.5 w-2.5" />
                            ASYNC
                            {activeSimNode.meta.timeoutMs ? ` · ${activeSimNode.meta.timeoutMs}ms` : ''}
                          </span>
                        )}
                        {activeSimNode?.type === 'final' && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            FINAL
                          </span>
                        )}
                      </div>
                    </div>

                    {simLastOnDone && (
                      <div className="flex shrink-0 items-center gap-1.5 border-b border-violet-500/25 bg-violet-500/10 px-3 py-1 text-[11px] font-semibold text-violet-800 dark:bg-violet-950/45 dark:text-violet-200">
                        <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-500" />
                        <span className="truncate">
                          {t.simOnDoneBanner(
                            shortStateName(simLastOnDone.containerPath),
                            shortStateName(simLastOnDone.targetPath),
                          )}
                        </span>
                      </div>
                    )}

                    <div
                      data-testid="sim-desc-body"
                      className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-slate-100"
                    >
                      {activeSimNodeDesc || t.dockNoDesc}
                    </div>

                    {/* Fixed Non-Scrolling Footer: Clickable Breadcrumb Trail */}
                    <div className="flex shrink-0 items-center gap-1.5 border-t border-slate-200/80 bg-slate-100/60 px-3 py-1.5 text-[10.5px] text-slate-500 dark:border-slate-800 dark:bg-slate-950/45 dark:text-slate-400">
                      <span className="shrink-0 font-medium">{t.simTrailLabel}</span>
                      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto whitespace-nowrap">
                        {simTrail.map((st, idx) => (
                          <span key={`${st}-${idx}`} className="inline-flex shrink-0 items-center gap-1">
                            {idx > 0 && <ChevronRight className="h-3 w-3 opacity-45" />}
                            <button
                              type="button"
                              onClick={() => focusNode(st)}
                              className={`rounded px-1.5 py-0.5 font-mono transition ${
                                idx === simTrail.length - 1
                                  ? 'bg-emerald-500/18 font-semibold text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-200/70 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                              }`}
                            >
                              {st}
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right Card: Next-Step Decision Actions (Fixed Header + Generous Scrollable Body + Fixed-Label Guards Footer) */}
                  <div className="col-span-7 flex min-h-0 flex-col overflow-hidden rounded-xl border border-emerald-500/25 bg-white/90 dark:border-emerald-500/20 dark:bg-slate-900/75">
                    <div
                      data-testid="sim-actions-header"
                      className="flex h-[34px] shrink-0 items-center justify-between gap-2 border-b border-slate-200/80 bg-emerald-500/[0.06] px-3 dark:border-slate-800 dark:bg-emerald-950/35"
                    >
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-emerald-800 dark:text-emerald-200">
                        <Play className="h-3 w-3 fill-current text-emerald-500" />
                        <span>{t.simNextActionsTitle}</span>
                      </span>
                      {!simDone && (
                        <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {t.simBranchesCount(simEvents.length)}
                        </span>
                      )}
                    </div>

                    <div
                      data-testid="sim-actions-body"
                      className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5"
                    >
                      {simDone ? (
                        <div className="flex h-full flex-col justify-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300">
                          <div className="flex items-center gap-2 text-xs font-semibold">
                            <CheckCircle2 className="h-4 w-4 shrink-0" />
                            <span>{t.simDoneMessage(simActiveState)}</span>
                          </div>
                          <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                            {t.simDoneHint}
                          </p>
                        </div>
                      ) : simEvents.length === 0 ? (
                        <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-400 dark:border-slate-700">
                          {t.simNoEventsIdle}
                        </div>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          {simEvents.map((ev) => {
                            const activeBranch = ev.targets.find((tr) => tr.guardSatisfied);
                            const firstBranch = ev.targets[0];
                            const blocked = !activeBranch;
                            const tone = classifyEventTone(ev.event, ev.kind);
                            const rawTrigger =
                              ev.kind === 'after' ? `__AFTER_${ev.event}` : ev.event;
                            const display =
                              ev.kind === 'after' ? `⏱ after ${ev.event}ms` : ev.event;

                            const btnTone = blocked
                              ? 'cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-500'
                              : tone === 'error'
                                ? 'border-rose-500/40 bg-rose-500/12 text-rose-700 hover:bg-rose-500/22 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/28'
                                : tone === 'timeout'
                                  ? 'border-amber-500/40 bg-amber-500/12 text-amber-800 hover:bg-amber-500/22 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/28'
                                  : 'border-emerald-500/60 bg-emerald-600 text-white shadow-xs hover:bg-emerald-500';

                            return (
                              <button
                                key={`${ev.sourcePath}-${ev.kind}-${ev.event}`}
                                type="button"
                                disabled={blocked}
                                onMouseEnter={() => {
                                  if (!blocked && activeBranch?.resolvedTargetPath) {
                                    setHoveredSimPreview({
                                      source: ev.sourcePath,
                                      target: activeBranch.resolvedTargetPath,
                                    });
                                  }
                                }}
                                onMouseLeave={() => setHoveredSimPreview(null)}
                                onClick={() => {
                                  setAutoPlaying(false);
                                  setHoveredSimPreview(null);
                                  setSelectedStateId(null);
                                  clearHoverFocusImmediate();
                                  onSimSendEvent(
                                    rawTrigger,
                                    ev.regionLabel ? `[${ev.regionLabel}] ${display}` : display,
                                  );
                                }}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 font-mono text-xs font-semibold transition ${btnTone}`}
                              >
                                {ev.regionLabel && (
                                  <span className="rounded bg-black/15 px-1.5 py-0.2 text-[10px] font-bold tracking-tight dark:bg-white/15">
                                    {ev.regionLabel}
                                  </span>
                                )}
                                <Play className="h-3 w-3 fill-current opacity-85" />
                                <span>{display}</span>
                                <span className="text-[11px] font-normal opacity-90">
                                  {activeBranch
                                    ? `→ ${activeBranch.target}`
                                    : `${firstBranch?.guard ? `[${firstBranch.guard}] ` : ''}${t.simGuardBlocked}`}
                                </span>
                                {blocked && <Shield className="h-3 w-3" />}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Fixed-Label Compact Footer: Inline Guard Switches */}
                    {!simDone && activeSimGuardNames.length > 0 && (
                      <div className="flex shrink-0 items-center gap-2 border-t border-slate-200/80 bg-slate-50/75 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-950/45">
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                          <Shield className="h-3 w-3 text-amber-500" />
                          {t.simGuardsShortLabel}
                        </span>
                        <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto">
                          {activeSimGuardNames.map((g) => {
                            const enabled = simGuardValues[g] ?? true;
                            return (
                              <button
                                key={g}
                                type="button"
                                onClick={() => onSimToggleGuard(g, !enabled)}
                                className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium transition ${
                                  enabled
                                    ? 'border-emerald-500/40 bg-emerald-500/12 text-emerald-700 hover:bg-emerald-500/22 dark:text-emerald-300 dark:hover:bg-emerald-500/25'
                                    : 'border-rose-500/40 bg-rose-500/12 text-rose-700 hover:bg-rose-500/22 dark:text-rose-300 dark:hover:bg-rose-500/25'
                                }`}
                              >
                                <span>{g}</span>
                                <span className="font-bold">{enabled ? 'true' : 'false'}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                )
              )}

              {/* TAB 2: READ-ONLY NODE ANALYSIS PANEL (Fixed-Header Cards: Description + Separate Incoming/Outgoing Cards!) */}
              {effectiveDockTab === 'inspect' && selectedStateId && selectedNodeConfig && (
                <div className="grid min-h-0 flex-1 grid-cols-12 gap-3">
                  {/* Left Card: State Identity (Fixed Header) + Scrollable Description */}
                  <div className="col-span-5 flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-slate-50/75 dark:border-slate-800 dark:bg-slate-900/75">
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-200/80 bg-slate-100/80 px-3 py-1.5 dark:border-slate-800 dark:bg-slate-900/95">
                      <span className="truncate font-mono text-xs font-bold text-slate-900 dark:text-white">
                        {selectedStateId}
                      </span>
                      {machine.initial === selectedStateId && (
                        <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                          INITIAL
                        </span>
                      )}
                      {selectedNodeConfig.meta?.isAsync && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                          <Zap className="h-2.5 w-2.5" />
                          ASYNC
                          {selectedNodeConfig.meta.timeoutMs
                            ? ` · ${selectedNodeConfig.meta.timeoutMs}ms`
                            : ''}
                        </span>
                      )}
                      {selectedNodeConfig.type === 'final' && (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                          FINAL
                        </span>
                      )}
                      {formatCapacity(selectedNodeConfig.meta?.capacity) && (
                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 dark:text-amber-300">
                          <Gauge className="h-2.5 w-2.5" />
                          {formatCapacity(selectedNodeConfig.meta?.capacity)}
                        </span>
                      )}
                    </div>

                    <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:text-slate-100">
                      {selectedNodeConfig.description || t.dockNoDesc}
                    </div>
                  </div>

                  {/* Right Split: Two Independent Fixed-Header Cards for Incoming & Outgoing Transitions */}
                  <div className="col-span-7 grid min-h-0 grid-cols-2 gap-2.5">
                    {/* Sub-Card A: Incoming Transitions */}
                    <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white/85 dark:border-slate-800 dark:bg-slate-900/70">
                      <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-slate-100/75 px-3 py-1.5 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-300">
                        <span>{t.dockIncomingLabel}</span>
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] dark:bg-slate-800">
                          {selectedNodeTopology.incoming.length}
                        </span>
                      </div>
                      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                        {selectedNodeTopology.incoming.length === 0 ? (
                          <span className="text-xs text-slate-400">{t.dockNoTransitions}</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {selectedNodeTopology.incoming.map((inc, idx) => (
                              <button
                                key={`in-${inc.from}-${inc.event}-${idx}`}
                                type="button"
                                onClick={() => focusNode(inc.from)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700 transition hover:border-cyan-500/50 hover:bg-cyan-50/70 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-500/50 dark:hover:bg-slate-800"
                              >
                                <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                                  {inc.from}
                                </span>
                                <span className="opacity-50">via</span>
                                <span>
                                  {inc.kind === 'onDone'
                                    ? '⚡ onDone'
                                    : inc.kind === 'after'
                                      ? `⏱ ${inc.event}ms`
                                      : inc.event}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Sub-Card B: Outgoing Transitions + Node Health Issues */}
                    <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white/85 dark:border-slate-800 dark:bg-slate-900/70">
                      <div className="flex shrink-0 items-center justify-between border-b border-slate-200/80 bg-slate-100/75 px-3 py-1.5 text-[11px] font-semibold text-slate-600 dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-300">
                        <span>{t.dockOutgoingLabel}</span>
                        <span className="rounded bg-slate-200/80 px-1.5 py-0.2 font-mono text-[10px] dark:bg-slate-800">
                          {selectedNodeTopology.outgoing.length}
                        </span>
                      </div>
                      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-2.5">
                        {selectedNodeTopology.outgoing.length === 0 ? (
                          <span className="text-xs text-slate-400">{t.dockNoTransitions}</span>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {selectedNodeTopology.outgoing.map((out, idx) => (
                              <button
                                key={`out-${out.to}-${out.event}-${idx}`}
                                type="button"
                                onClick={() => focusNode(out.to)}
                                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-[11px] text-slate-700 transition hover:border-cyan-500/50 hover:bg-cyan-50/70 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-500/50 dark:hover:bg-slate-800"
                              >
                                <span className="font-semibold">
                                  {out.kind === 'onDone'
                                    ? '⚡ onDone'
                                    : out.kind === 'after'
                                      ? `⏱ ${out.event}ms`
                                      : out.event}
                                </span>
                                {out.guard && (
                                  <span className="rounded bg-amber-500/15 px-1 text-[10px] text-amber-700 dark:text-amber-300">
                                    {out.guard}
                                  </span>
                                )}
                                <span className="opacity-50">→</span>
                                <span className="font-semibold text-cyan-600 dark:text-cyan-400">
                                  {out.to}
                                </span>
                              </button>
                            ))}
                          </div>
                        )}

                        {selectedNodeIssues.length > 0 && (
                          <div className="space-y-1 border-t border-slate-200/70 pt-2 dark:border-slate-800/80">
                            {selectedNodeIssues.map((issue, idx) => (
                              <div
                                key={`ni-${issue.code}-${idx}`}
                                className={`flex items-start gap-1.5 rounded-lg border px-2 py-1 text-[11px] ${
                                  issue.severity === 'error'
                                    ? 'border-rose-500/30 bg-rose-500/8 text-rose-700 dark:text-rose-200'
                                    : 'border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-200'
                                }`}
                              >
                                {issue.severity === 'error' ? (
                                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                                ) : (
                                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                                )}
                                <div>
                                  <div className="font-medium">{issue.message}</div>
                                  <div className="opacity-80">{issue.suggestion}</div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 2B: READ-ONLY EDGE ANALYSIS PANEL (Fixed-Header Card) */}
              {effectiveDockTab === 'inspect' && !selectedStateId && liveSelectedEdge?.data && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white/85 dark:border-slate-800 dark:bg-slate-900/70">
                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200/80 bg-slate-100/75 px-3 py-1.5 text-xs dark:border-slate-800 dark:bg-slate-900/95">
                    <button
                      type="button"
                      onClick={() => focusNode(liveSelectedEdge.data!.sourceState)}
                      className="rounded-md bg-white px-2 py-0.5 font-mono font-semibold text-cyan-700 shadow-2xs hover:bg-slate-50 dark:bg-slate-800 dark:text-cyan-300 dark:hover:bg-slate-700"
                    >
                      {liveSelectedEdge.data.sourceState}
                    </button>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => focusNode(liveSelectedEdge.data!.targetState)}
                      className="rounded-md bg-white px-2 py-0.5 font-mono font-semibold text-cyan-700 shadow-2xs hover:bg-slate-50 dark:bg-slate-800 dark:text-cyan-300 dark:hover:bg-slate-700"
                    >
                      {liveSelectedEdge.data.targetState}
                    </button>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto p-3">
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      {liveSelectedEdge.data.items.map((item, idx) => (
                        <div
                          key={`ei-${item.kind}-${item.event}-${item.branchIndex}-${idx}`}
                          className="rounded-lg border border-slate-200 bg-slate-50/90 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/80"
                        >
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-100">
                            {item.kind === 'onDone'
                              ? '⚡ onDone'
                              : item.kind === 'after'
                                ? `⏱ after ${item.event}ms`
                                : item.event}
                          </div>
                          {item.guard && (
                            <div className="mt-1 font-mono text-[11px] text-amber-700 dark:text-amber-300">
                              Guard: {item.guard}
                            </div>
                          )}
                          {item.actions.length > 0 && (
                            <div className="mt-1 font-mono text-[11px] text-indigo-600 dark:text-indigo-400">
                              Actions: {item.actions.join(', ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* TAB 3: STATIC TOPOLOGY HEALTH REPORT (Fixed-Header Card) */}
              {effectiveDockTab === 'health' && health && (
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-slate-200/90 bg-white/85 dark:border-slate-800 dark:bg-slate-900/70">
                  <div className="flex shrink-0 flex-wrap items-center gap-3 border-b border-slate-200/80 bg-slate-100/75 px-3 py-1.5 font-mono text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-300">
                    <span>
                      {t.metricStates}: {health.metrics.totalStates}
                    </span>
                    <span>
                      {t.metricReachable}: {health.metrics.reachableStates}
                    </span>
                    <span>
                      {t.metricAsync}: {health.metrics.asyncStates}
                    </span>
                    <span>
                      {t.metricFinal}: {health.metrics.finalStates}
                    </span>
                    <span>
                      {t.metricCycles}: {health.metrics.cycleCount}
                    </span>
                  </div>

                  <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                    {health.issues.length === 0 ? (
                      <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="h-4 w-4 shrink-0" />
                        {t.healthAllGood}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        {health.issues.map((issue, idx) => (
                          <div
                            key={`${issue.code}-${issue.stateId ?? idx}-${idx}`}
                            onClick={() => issue.stateId && focusNode(issue.stateId)}
                            className={`flex items-start gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${
                              issue.stateId
                                ? 'cursor-pointer hover:brightness-95 dark:hover:brightness-110'
                                : ''
                            } ${
                              issue.severity === 'error'
                                ? 'border-rose-500/30 bg-rose-500/8 text-rose-800 dark:text-rose-200'
                                : issue.severity === 'warning'
                                  ? 'border-amber-500/30 bg-amber-500/8 text-amber-800 dark:text-amber-200'
                                  : 'border-sky-500/30 bg-sky-500/8 text-sky-800 dark:text-sky-200'
                            }`}
                          >
                            {issue.severity === 'error' ? (
                              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-500" />
                            ) : issue.severity === 'warning' ? (
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-500" />
                            ) : (
                              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-500" />
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="font-medium">
                                {issue.stateId && (
                                  <span className="mr-1.5 rounded bg-black/10 px-1 py-0.5 font-mono text-[10px] dark:bg-white/10">
                                    {issue.stateId}
                                  </span>
                                )}
                                {issue.message}
                              </div>
                              <div className="mt-0.5 text-[11px] opacity-80">{issue.suggestion}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

                </div>
                {/* Persistent Node AI Collaboration Strip: available across ALL bottom tabs for any clicked/active node */}
                {aiTargetStateId && aiTargetNode && renderNodeAiSection(aiTargetStateId, aiTargetNode)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export const CanvasWorkspace = memo(function CanvasWorkspace(props: CanvasWorkspaceProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
});

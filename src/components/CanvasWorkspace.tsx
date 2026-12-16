import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  type OnNodeDrag,
  type EdgeMouseHandler,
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
  GitBranch,
  Info,
  LayoutGrid,
  LocateFixed,
  Map as MapIcon,
  Maximize2,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  Plus,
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
import type { AvailableEvent, SimLogEntry } from '../lib/simulator';
import { useI18n } from '../lib/i18n';
import { StateNode } from './StateNode';
import { TransitionEdge } from './TransitionEdge';

const nodeTypes = { stateNode: StateNode };
const edgeTypes = { transitionEdge: TransitionEdge };

interface CanvasWorkspaceProps {
  theme: ThemeMode;
  ideaId: string;
  machine: StateMachineConfig;
  health: HealthReport | null;
  isSimulateMode: boolean;
  simActiveState: string | null;
  simDone: boolean;
  simVisitedStates: Set<string>;
  simEvents: AvailableEvent[];
  simGuardValues: Record<string, boolean>;
  simLogs: SimLogEntry[];
  simCanStepBack: boolean;
  onSimToggleGuard: (guard: string, val: boolean) => void;
  onSimSendEvent: (rawEvent: string, displayLabel?: string) => void;
  onSimStartFrom: (stateId: string) => void;
  onSimStepBack: () => void;
  onSimReset: () => void;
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
  simDone,
  simVisitedStates,
  simEvents,
  simGuardValues,
  simLogs,
  simCanStepBack,
  onSimToggleGuard,
  onSimSendEvent,
  onSimStartFrom,
  onSimStepBack,
  onSimReset,
  onChangeMachine,
}: CanvasWorkspaceProps) {
  const { t } = useI18n();
  const [nodes, setNodes, onNodesChange] = useNodesState<StudioNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<StudioEdge>([]);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('DOWN');
  const [labelDensity, setLabelDensity] = useState<LabelDensity>('compact');
  const [hoveredStateId, setHoveredStateId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<StudioEdge | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget>(null);
  const [dockTab, setDockTab] = useState<DockTab>('health');
  const [dockOpen, setDockOpen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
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

  // Per-node Ask AI (MCP Q&A) input & copy feedback
  const [askAiDraft, setAskAiDraft] = useState('');
  const [copiedQuestionId, setCopiedQuestionId] = useState<string | null>(null);

  const { fitBounds, setViewport } = useReactFlow();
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
  const prevMachineKeyRef = useRef<string>('');
  const prevSimulateModeRef = useRef(isSimulateMode);
  const skipCameraForStateRef = useRef<string | null>(null);
  const lastFollowedSimStateRef = useRef<string | null>(null);

  // Clear stale hover/preview/selection whenever simulation steps or mode toggles so jumping
  // from an upstream node to a downstream node NEVER leaves the newly centered canvas dimmed!
  useEffect(() => {
    setHoveredSimPreview(null);
    setHoveredStateId(null);
    setHoveredEdgeId(null);
  }, [simActiveState, isSimulateMode]);

  // Sync rename input whenever editing node changes
  const editingNodeId = editTarget?.kind === 'node' ? editTarget.id : null;
  useEffect(() => {
    setRenameDraft(editingNodeId ?? '');
    setInlineEvent('');
    setInlineGuard('');
    const otherStates = Object.keys(machine.states).filter((id) => id !== editingNodeId);
    setInlineTarget(otherStates[0] ?? editingNodeId ?? '');
  }, [editingNodeId, machine.states]);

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
    if (editTarget?.kind === 'node' && !machine.states[editTarget.id]) {
      setEditTarget(null);
    }
  }, [editTarget, machine.states]);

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
        const target = branch?.target ?? '';
        const isSelf = target === simActiveState;
        const unvisited = target && !simVisitedStates.has(target);
        let score = 0;
        if (tone === 'normal') score += 100;
        else if (tone === 'timeout') score += 20;
        if (unvisited) score += 50;
        if (!isSelf) score += 30;
        if (machine.states[target]?.type === 'final' && tone === 'normal') score += 10;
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
        minX = Math.min(minX, n.position.x);
        minY = Math.min(minY, n.position.y);
        maxX = Math.max(maxX, n.position.x + NODE_WIDTH);
        maxY = Math.max(maxY, n.position.y + NODE_HEIGHT);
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
            maxX = Math.max(maxX, src.position.x + NODE_WIDTH + 120);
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
      const target = list.find((n) => n.id === stateId);
      const container = canvasContainerRef.current;
      if (!target || !container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;

      const zoom = Math.min(1.06, Math.max(0.84, Math.min(w / 760, h / 460)));
      const gx = target.position.x + NODE_WIDTH / 2;
      const gy = target.position.y + NODE_HEIGHT / 2;
      const x = w * 0.5 - gx * zoom;
      const y = h * (1 / 3) - gy * zoom;
      void setViewport({ x, y, zoom }, { duration });
    },
    [setViewport],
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
          return existing?.measured ? { ...nextNode, measured: existing.measured } : nextNode;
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

      if (shouldFit || needsFitRef.current) {
        needsFitRef.current = false;
        requestAnimationFrame(() => {
          if (isSimulateModeRef.current && simActiveStateRef.current) {
            focusNodeUpperThird(simActiveStateRef.current, result.nodes, 300);
          } else {
            fitFullGraphRef.current(result.nodes, result.edges, 260);
          }
        });
      }
    },
    [machine, labelDensity, setNodes, setEdges, focusNodeUpperThird],
  );

  useEffect(() => {
    const key = `${machine.id}::${layoutDirection}`;
    if (prevMachineKeyRef.current !== key) {
      prevMachineKeyRef.current = key;
      needsFitRef.current = true;
      setSelectedStateId(null);
      setSelectedEdge(null);
      setEditTarget(null);
    }
    void runLayout(layoutDirection, false, false);
  }, [runLayout, layoutDirection, machine.id]);

  // Manage mode boundary & viewport preservation cleanly when toggling Design <-> Simulate Mode
  useEffect(() => {
    const prev = prevSimulateModeRef.current;
    prevSimulateModeRef.current = isSimulateMode;
    if (isSimulateMode && !prev) {
      // Design -> Simulate:
      setEditTarget(null);
      setDockOpen(true);
      setDockCollapsed(false);
      setDockTab('simulate');

      if (selectedStateId && machine.states[selectedStateId]) {
        // Selected node in Design Mode: start simulation from this node AND preserve viewport pan/zoom
        skipCameraForStateRef.current = selectedStateId;
        lastFollowedSimStateRef.current = selectedStateId;
        if (simActiveState !== selectedStateId) {
          onSimStartFrom(selectedStateId);
        }
      } else if (simLogs.length > 0 || (simActiveState && simActiveState !== machine.initial)) {
        // Already have an active simulation state in progress: preserve viewport pan/zoom
        skipCameraForStateRef.current = simActiveState ?? machine.initial;
        lastFollowedSimStateRef.current = simActiveState;
      } else {
        // Fresh entry with no selected/active node: glide to initial start node at upper 1/3 center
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

  // Auto-follow the active state node to upper 1/3 horizontal center whenever simulation steps
  useEffect(() => {
    if (!isSimulateMode || !simActiveState || !hasLayoutNodes) return;

    if (skipCameraForStateRef.current !== null) {
      if (simActiveState === skipCameraForStateRef.current) {
        skipCameraForStateRef.current = null;
        lastFollowedSimStateRef.current = simActiveState;
      }
      // Preserve current viewport pan & zoom while settling on preserved/selected state
      return;
    }

    if (lastFollowedSimStateRef.current === simActiveState) return;
    lastFollowedSimStateRef.current = simActiveState;

    const timer = setTimeout(() => {
      focusNodeUpperThird(simActiveState, nodesRef.current, 360);
    }, 90);
    return () => clearTimeout(timer);
  }, [isSimulateMode, simActiveState, hasLayoutNodes, focusNodeUpperThird]);

  const toggleDirection = () => {
    const nextDir: LayoutDirection = layoutDirection === 'DOWN' ? 'RIGHT' : 'DOWN';
    setLayoutDirection(nextDir);
    void runLayout(nextDir, true, true, true);
  };

  const handleNodeDragStop: OnNodeDrag<StudioNode> = useCallback(
    (_event, draggedNode) => {
      const next = structuredClone(machine);
      const st = next.states[draggedNode.id];
      if (!st) return;
      st.meta = {
        ...(st.meta ?? {}),
        position: {
          x: Math.round(draggedNode.position.x),
          y: Math.round(draggedNode.position.y),
        },
      };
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
    const src = next.states[pendingConn.source];
    if (!src) return;
    src.on = src.on ?? {};

    const newTargetObj: TransitionTarget = {
      target: pendingConn.target,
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
    const st = next.states[editingNodeId];
    if (!st) return;
    updater(st);
    onChangeMachine(next);
  };

  // Safe cascade rename of a state node (automatically updates initial + all incoming/outgoing targets!)
  const handleRenameEditingState = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingNodeId) return;
    const clean = renameDraft
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_]+/g, '_');
    if (!clean || clean === editingNodeId || machine.states[clean]) return;

    const next = structuredClone(machine);
    const rebuiltStates: Record<string, StateNodeConfig> = {};
    for (const [k, v] of Object.entries(next.states)) {
      const newKey = k === editingNodeId ? clean : k;
      const remapMap = (map: Record<string, StateNodeConfig['on'] extends Record<string, infer V> | undefined ? V : never> | undefined) => {
        if (!map) return;
        for (const [ev, def] of Object.entries(map)) {
          const list = normalizeTransitionList(def).map((tr) => ({
            ...tr,
            target: tr.target === editingNodeId ? clean : tr.target,
          }));
          map[ev] = list.length === 1 ? list[0]! : list;
        }
      };
      remapMap(v.on);
      remapMap(v.after);
      rebuiltStates[newKey] = v;
    }
    next.states = rebuiltStates;
    if (next.initial === editingNodeId) {
      next.initial = clean;
    }
    onChangeMachine(next);
    setSelectedStateId(clean);
    setEditTarget({ kind: 'node', id: clean });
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
    const st = next.states[editingNodeId];
    if (!st) return;
    st.on = st.on ?? {};
    const branch: TransitionTarget = { target: inlineTarget };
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

  // Visual edit of any transition branch inside Edge Inspector (no JSON needed!)
  const updateTransitionItem = (
    sourceState: string,
    item: BundledTransitionItem,
    patch: { target?: string; guard?: string; actionsText?: string },
  ) => {
    const next = structuredClone(machine);
    const src = next.states[sourceState];
    if (!src) return;
    const map = item.kind === 'after' ? src.after : src.on;
    if (!map || !map[item.event]) return;

    const list = normalizeTransitionList(map[item.event]);
    const targetBranch = list[item.branchIndex];
    if (!targetBranch) return;

    if (patch.target !== undefined) targetBranch.target = patch.target;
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

    map[item.event] = list.length === 1 ? list[0]! : list;
    onChangeMachine(next);
  };

  const deleteEditingState = () => {
    if (!editingNodeId) return;
    const next = structuredClone(machine);
    delete next.states[editingNodeId];
    for (const node of Object.values(next.states)) {
      if (!node.on) continue;
      for (const [ev, def] of Object.entries(node.on)) {
        const remaining = normalizeTransitionList(def).filter(
          (tr) => tr.target !== editingNodeId,
        );
        if (remaining.length === 0) {
          delete node.on[ev];
        } else if (remaining.length === 1) {
          node.on[ev] = remaining[0]!;
        } else {
          node.on[ev] = remaining;
        }
      }
    }
    if (next.initial === editingNodeId) {
      next.initial = Object.keys(next.states)[0] ?? '';
    }
    onChangeMachine(next);
    setEditTarget(null);
    if (selectedStateId === editingNodeId) {
      setSelectedStateId(null);
    }
  };

  const deleteTransitionItem = (sourceState: string, item: BundledTransitionItem) => {
    const next = structuredClone(machine);
    const src = next.states[sourceState];
    if (!src) return;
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

  // Select a node while ALWAYS preserving the user's current Bottom Dock tab (only opens to `inspect` if dock was closed)
  const selectNodePreservingTab = useCallback(
    (stateId: string) => {
      if (!machine.states[stateId]) return;
      setSelectedStateId(stateId);
      setSelectedEdge(null);
      setEditTarget(null);
      if (!isSimulateMode && !dockOpen) {
        setDockOpen(true);
        setDockCollapsed(false);
        setDockTab('inspect');
      } else {
        setDockCollapsed(false);
      }
    },
    [machine.states, isSimulateMode, dockOpen],
  );

  const focusNode = useCallback(
    (stateId: string) => {
      if (!machine.states[stateId]) return;
      selectNodePreservingTab(stateId);
      focusNodeUpperThird(stateId, nodesRef.current, 340);
    },
    [machine.states, selectNodePreservingTab, focusNodeUpperThird],
  );

  // Built-in HD SVG vector export preserving ELK orthogonal edge routes
  const handleExportSvg = () => {
    if (nodes.length === 0) return;
    const pad = 90;
    const minX = Math.min(...nodes.map((n) => n.position.x)) - pad;
    const minY = Math.min(...nodes.map((n) => n.position.y)) - pad;
    const maxX = Math.max(...nodes.map((n) => n.position.x + NODE_WIDTH)) + pad + 140;
    const maxY = Math.max(...nodes.map((n) => n.position.y + NODE_HEIGHT)) + pad;
    const width = Math.max(700, maxX - minX);
    const height = Math.max(500, maxY - minY);

    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const bg = theme === 'dark' ? '#030712' : '#f8fafc';
    const cardBg = theme === 'dark' ? '#0f172a' : '#ffffff';
    const cardStroke = theme === 'dark' ? '#334155' : '#cbd5e1';
    const textPrimary = theme === 'dark' ? '#f8fafc' : '#0f172a';
    const textMuted = theme === 'dark' ? '#94a3b8' : '#475569';

    const edgeSvg = edges
      .map((e) => {
        const s = nodeMap.get(e.source);
        const t = nodeMap.get(e.target);
        if (!s || !t) return '';
        const stroke = e.data?.stroke ?? '#38bdf8';
        const labelText = (e.data?.items ?? [])
          .map((i) => i.label)
          .join(' · ')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;');

        if (e.data?.elkPoints && e.data.elkPoints.length >= 2) {
          const d = buildRoundedOrthogonalPath(e.data.elkPoints, 12);
          const lp = e.data.elkLabelPos ?? e.data.elkPoints[Math.floor(e.data.elkPoints.length / 2)]!;
          return `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="1.8" marker-end="url(#arrow)" />
          <text x="${lp.x}" y="${lp.y}" text-anchor="middle" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="10.5">${labelText}</text>`;
        }

        const x1 = s.position.x + NODE_WIDTH / 2;
        const y1 = s.position.y + NODE_HEIGHT;
        const x2 = t.position.x + NODE_WIDTH / 2;
        const y2 = t.position.y;
        return `<path d="M ${x1} ${y1} L ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="1.8" marker-end="url(#arrow)" />
        <text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2}" text-anchor="middle" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="10.5">${labelText}</text>`;
      })
      .join('\n');

    const nodeSvg = nodes
      .map((n) => {
        const desc = (n.data.config.description ?? '').slice(0, 28).replace(/&/g, '&amp;').replace(/</g, '&lt;');
        const badge = n.data.config.type === 'final' ? 'FINAL' : n.data.config.meta?.isAsync ? 'ASYNC' : '';
        return `<g transform="translate(${n.position.x}, ${n.position.y})">
          <rect width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="12" fill="${cardBg}" stroke="${cardStroke}" stroke-width="1.5" />
          <text x="14" y="28" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="13" font-weight="600">${n.id}</text>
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

  const selectedNodeConfig = selectedStateId ? machine.states[selectedStateId] : null;
  const editingNodeConfig = editingNodeId ? machine.states[editingNodeId] : null;
  const allStateIds = useMemo(() => Object.keys(machine.states), [machine.states]);

  // Keep selectedEdge & editingEdge synced with live machine data so inline edits immediately reflect
  const liveSelectedEdge = useMemo(() => {
    if (!selectedEdge) return null;
    return edges.find((e) => e.id === selectedEdge.id) ?? null;
  }, [edges, selectedEdge]);

  const liveEditingEdge = useMemo(() => {
    if (editTarget?.kind !== 'edge') return null;
    return edges.find((e) => e.id === editTarget.id) ?? null;
  }, [edges, editTarget]);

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

  // Set of currently selectable (guard-satisfied) outgoing targets from simActiveState
  const selectableSimTargets = useMemo(() => {
    const set = new Set<string>();
    if (!isSimulateMode || !simActiveState) return set;
    for (const ev of simEvents) {
      const branch = ev.targets.find((tr) => tr.guardSatisfied);
      if (branch?.target) set.add(branch.target);
    }
    return set;
  }, [isSimulateMode, simActiveState, simEvents]);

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
      const isSelectableSimEdge =
        Boolean(isSimulateMode && simActiveState && e.source === simActiveState) &&
        selectableSimTargets.has(e.target);

      const isPreviewMatch =
        hasSimPreview &&
        e.source === hoveredSimPreview!.source &&
        e.target === hoveredSimPreview!.target;

      // Only OTHER outgoing branches from the active state turn gray/dimmed on option hover;
      // upstream edges & unrelated edges stay untouched!
      const isOtherOutgoingBranch =
        hasSimPreview &&
        e.source === hoveredSimPreview!.source &&
        e.target !== hoveredSimPreview!.target;

      const isConnected = focusEdgeId
        ? e.id === focusEdgeId
        : focusStateId
          ? e.source === focusStateId || e.target === focusStateId
          : false;

      // When hovering an option button in Simulate Mode:
      // - ONLY that single target route animates & highlights in emerald
      // - Other outgoing branches from the active state stop animating & turn gray/dimmed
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
        markerEnd: {
          type: MarkerType.ArrowClosed,
          width: 16,
          height: 16,
          color: stroke,
        },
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
    simActiveState,
    selectableSimTargets,
    hoveredSimPreview,
    handleRequestEditEdge,
  ]);

  const handleUpdateNodeAiPrompt = useCallback(
    (stateId: string, aiPrompt: string) => {
      const next = structuredClone(machine);
      const st = next.states[stateId];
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
      const st = next.states[stateId];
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
    },
    [machine, onChangeMachine],
  );

  const handleDeleteNodeQuestion = useCallback(
    (stateId: string, questionId: string) => {
      const next = structuredClone(machine);
      const st = next.states[stateId];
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
      const st = next.states[stateId];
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
      <div className="mt-3 border-t border-slate-200/80 pt-2.5 dark:border-slate-800/80">
        {/* Compact Horizontal AI Collaboration Bar: Target Node Badge + AI Prompt Note + Ask AI (MCP) */}
        <div className="flex flex-col gap-2 md:flex-row md:items-center">
          <div className="flex shrink-0 items-center gap-1.5">
            <span className="inline-flex items-center gap-1 rounded-md border border-violet-500/30 bg-violet-500/10 px-2 py-1 font-mono text-[11px] font-semibold text-violet-700 dark:text-violet-300">
              <Sparkles className="h-3 w-3" />
              <span>{t.aiTargetNodeLabel}：</span>
              <span>{stateId}</span>
            </span>
          </div>

          <div className="grid min-w-0 flex-1 grid-cols-1 gap-2 md:grid-cols-2">
            <div className="flex items-center gap-1.5 rounded-lg border border-violet-500/25 bg-violet-500/[0.04] px-2 py-1 dark:border-violet-500/30 dark:bg-violet-950/25">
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
              className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1 dark:border-slate-700/80 dark:bg-slate-900/80"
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
        </div>

        {/* Q&A Thread (only rendered when questions exist for this node) */}
        {questions.length > 0 && (
          <div className="mt-2 space-y-1.5">
            {questions.map((q) => (
              <div
                key={q.id}
                className="rounded-lg border border-slate-200/90 bg-slate-50/90 p-2 text-xs dark:border-slate-800 dark:bg-slate-900/85"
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
        )}
      </div>
    );
  };

  const displayNodes = useMemo(() => {
    // Do NOT dim upstream/other nodes when hovering a simulation option button (only non-hovered outgoing edges dim)
    const hasFocus = !(isSimulateMode && hoveredSimPreview) && Boolean(focusStateId || focusEdgeId);
    const activeSet = new Set<string>();
    if (hasFocus) {
      if (focusStateId) {
        activeSet.add(focusStateId);
        for (const e of edges) {
          if (e.source === focusStateId) activeSet.add(e.target);
          if (e.target === focusStateId) activeSet.add(e.source);
        }
      }
      if (focusEdgeId) {
        const edge = edges.find((e) => e.id === focusEdgeId);
        if (edge) {
          activeSet.add(edge.source);
          activeSet.add(edge.target);
        }
      }
    }
    return nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        isSimActive: isSimulateMode && simActiveState === n.id,
        isSimVisited: isSimulateMode && simVisitedStates.has(n.id),
        issues: health?.nodeIssues[n.id] ?? [],
        isDimmed: hasFocus ? !activeSet.has(n.id) : false,
        isSimulateMode,
        onUpdateAiPrompt: handleUpdateNodeAiPrompt,
        onRequestEdit: handleRequestEditNode,
        onSelectNode: selectNodePreservingTab,
      },
    }));
  }, [
    nodes,
    edges,
    focusStateId,
    focusEdgeId,
    isSimulateMode,
    simActiveState,
    simVisitedStates,
    health,
    hoveredSimPreview,
    handleUpdateNodeAiPrompt,
    handleRequestEditNode,
    selectNodePreservingTab,
  ]);

  const handleEdgeClick: EdgeMouseHandler<StudioEdge> = (_e, edge) => {
    // In Simulation Mode, clicking an outgoing edge from the active state directly fires that transition!
    if (isSimulateMode && simActiveState && edge.source === simActiveState && edge.data) {
      const firstItem = edge.data.items[0];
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

  const activeSimNode = simActiveState ? machine.states[simActiveState] : null;
  const activeSimNodeDesc = activeSimNode?.description;

  // Unique guards referenced by outgoing transitions of the active simulation state
  const activeSimGuardNames = useMemo(() => {
    const set = new Set<string>();
    for (const ev of simEvents) {
      for (const tr of ev.targets) {
        if (tr.guard) set.add(tr.guard);
      }
    }
    return Array.from(set);
  }, [simEvents]);

  // Incoming & outgoing summary for selected node read-only analysis in Bottom Dock
  const selectedNodeTopology = useMemo(() => {
    if (!selectedStateId) return { incoming: [], outgoing: [] };
    const incoming: Array<{ from: string; event: string; kind: 'event' | 'after'; guard?: string }> = [];
    const outgoing: Array<{ to: string; event: string; kind: 'event' | 'after'; guard?: string }> = [];

    for (const [srcId, st] of Object.entries(machine.states)) {
      for (const [ev, def] of Object.entries(st.on ?? {})) {
        for (const tr of normalizeTransitionList(def)) {
          const target = tr.target ?? srcId;
          if (target === selectedStateId) {
            incoming.push({ from: srcId, event: ev, kind: 'event', guard: tr.guard });
          }
          if (srcId === selectedStateId) {
            outgoing.push({ to: target, event: ev, kind: 'event', guard: tr.guard });
          }
        }
      }
      for (const [delay, def] of Object.entries(st.after ?? {})) {
        for (const tr of normalizeTransitionList(def)) {
          const target = tr.target ?? srcId;
          if (target === selectedStateId) {
            incoming.push({ from: srcId, event: delay, kind: 'after', guard: tr.guard });
          }
          if (srcId === selectedStateId) {
            outgoing.push({ to: target, event: delay, kind: 'after', guard: tr.guard });
          }
        }
      }
    }
    return { incoming, outgoing };
  }, [selectedStateId, machine.states]);

  const selectedNodeIssues = useMemo(() => {
    if (!selectedStateId || !health) return [];
    return health.issues.filter((i) => i.stateId === selectedStateId);
  }, [selectedStateId, health]);

  // Determine whether Bottom Dock is visible, which tab is active, and which node the persistent AI bar targets
  const hasInspectSelection = Boolean((selectedStateId && selectedNodeConfig) || liveSelectedEdge?.data);
  const showBottomDock = isSimulateMode || dockOpen;
  const aiTargetStateId =
    (selectedStateId && machine.states[selectedStateId] ? selectedStateId : null) ??
    (isSimulateMode && simActiveState && machine.states[simActiveState] ? simActiveState : null);
  const aiTargetNode = aiTargetStateId ? machine.states[aiTargetStateId] : null;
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

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Docked canvas toolbar (never overlaps top nodes) */}
      <div className="z-20 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-white/95 px-3 py-1.5 backdrop-blur dark:border-slate-800/80 dark:bg-slate-950/95">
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
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onConnect={handleConnect}
          onNodeMouseEnter={(_e, node) => setHoveredStateId(node.id)}
          onNodeMouseLeave={() => setHoveredStateId(null)}
          onEdgeMouseEnter={(_e, edge) => setHoveredEdgeId(edge.id)}
          onEdgeMouseLeave={() => setHoveredEdgeId(null)}
          onNodeClick={(_e, node) => {
            selectNodePreservingTab(node.id);
          }}
          onEdgeClick={handleEdgeClick}
          onPaneClick={() => {
            setSelectedStateId(null);
            setSelectedEdge(null);
            setEditTarget(null);
            if (isSimulateMode) {
              setDockTab('simulate');
            } else if (dockTab === 'inspect') {
              setDockOpen(false);
            }
          }}
          minZoom={0.28}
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
                disabled={!renameDraft.trim() || renameDraft.trim().toUpperCase() === editingNodeId}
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
                  checked={machine.initial === editingNodeId}
                  onChange={(e) => {
                    if (!e.target.checked) return;
                    const next = structuredClone(machine);
                    next.initial = editingNodeId;
                    onChangeMachine(next);
                  }}
                />
              </label>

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
                      {item.kind === 'after' ? `⏱ after ${item.event}ms` : item.event}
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

      {/* Unified Non-Overlapping Bottom Context Dock (Simulate | Read-Only Inspect | Health Report) */}
      {showBottomDock && (
        <div
          className={`z-20 shrink-0 border-t bg-white/98 shadow-[0_-6px_24px_rgba(15,23,42,0.06)] transition-all dark:bg-slate-950/98 dark:shadow-[0_-8px_28px_rgba(0,0,0,0.4)] ${
            effectiveDockTab === 'simulate'
              ? 'border-emerald-500/40'
              : effectiveDockTab === 'inspect'
                ? 'border-cyan-500/35'
                : 'border-slate-200 dark:border-slate-800'
          }`}
        >
          {/* Unified Dock Header Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-slate-50/70 px-3.5 py-1.5 dark:border-slate-800/80 dark:bg-slate-900/75">
            {/* Left: Contextual Tab Pills */}
            <div className="flex min-w-0 flex-wrap items-center gap-1">
              {isSimulateMode && simActiveState && (
                <button
                  type="button"
                  onClick={() => {
                    setDockTab('simulate');
                    setDockCollapsed(false);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                    effectiveDockTab === 'simulate' && !dockCollapsed
                      ? 'bg-emerald-500/15 text-emerald-700 ring-1 ring-emerald-500/35 dark:bg-emerald-500/20 dark:text-emerald-300'
                      : 'text-slate-600 hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'
                  }`}
                >
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  <span>{t.dockTabSimulate}</span>
                  <span className="font-mono text-[11px] opacity-85">· {simActiveState}</span>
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
            <div className="flex shrink-0 items-center gap-1.5">
              {effectiveDockTab === 'simulate' && isSimulateMode && simActiveState && (
                <>
                  <button
                    type="button"
                    onClick={() => focusNodeUpperThird(simActiveState, nodes, 340)}
                    title={t.dockFocusNodeBtn}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <LocateFixed className="h-3 w-3" />
                    <span className="hidden sm:inline">{t.dockFocusNodeBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fitFullGraph(nodes, edges, 300)}
                    title={t.dockFitAllBtn}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <Maximize2 className="h-3 w-3" />
                    <span className="hidden sm:inline">{t.dockFitAllBtn}</span>
                  </button>

                  <div className="mx-0.5 h-4 w-px bg-slate-200 dark:bg-slate-800" />

                  {!simDone && (
                    <button
                      type="button"
                      onClick={() => setAutoPlaying((v) => !v)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                        autoPlaying
                          ? 'bg-amber-500 text-slate-950 hover:bg-amber-400'
                          : 'bg-emerald-600 text-white hover:bg-emerald-500'
                      }`}
                    >
                      {autoPlaying ? (
                        <>
                          <Pause className="h-3.5 w-3.5" />
                          {t.simPausePlay}
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-3.5 w-3.5" />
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
                      setHoveredStateId(null);
                      setHoveredEdgeId(null);
                      onSimStepBack();
                    }}
                    title={t.simStepBackTooltip}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                    {t.simStepBack}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setAutoPlaying(false);
                      setSelectedStateId(null);
                      setHoveredStateId(null);
                      setHoveredEdgeId(null);
                      skipCameraForStateRef.current = null;
                      lastFollowedSimStateRef.current = null;
                      onSimReset();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-950 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 dark:hover:text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {t.simReset}
                  </button>
                </>
              )}

              {effectiveDockTab === 'inspect' && hasInspectSelection && (
                <>
                  {selectedStateId && (
                    <button
                      type="button"
                      onClick={() => focusNodeUpperThird(selectedStateId, nodes, 340)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/80 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-700 dark:hover:text-white"
                    >
                      <LocateFixed className="h-3 w-3" />
                      {t.dockFocusNodeBtn}
                    </button>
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

          {/* Unified Dock Body */}
          {!dockCollapsed && (
            <div className="max-h-[340px] overflow-y-auto px-4 py-3">
              {/* TAB 1: SIMULATION CONTROL & FULL STATE DESCRIPTION */}
              {effectiveDockTab === 'simulate' && isSimulateMode && simActiveState && activeSimNode && (
                <div>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    {/* Left: Current State Identity + Full Untruncated Description + Clickable Trail */}
                    <div className="flex flex-col gap-2 lg:col-span-5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-emerald-500/15 px-2.5 py-0.5 font-mono text-xs font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                          <span className="h-2 w-2 rounded-full bg-emerald-500" />
                          {t.simHudCurrent}：{simActiveState}
                        </span>

                        {activeSimNode.meta?.isAsync && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-violet-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-violet-700 dark:text-violet-300">
                            <Zap className="h-2.5 w-2.5" />
                            ASYNC
                            {activeSimNode.meta.timeoutMs ? ` · ${activeSimNode.meta.timeoutMs}ms` : ''}
                          </span>
                        )}
                        {activeSimNode.type === 'final' && (
                          <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            FINAL
                          </span>
                        )}
                        <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                          {t.dockStepCount(simLogs.length)}
                        </span>
                      </div>

                      {/* Full, Untruncated Business Description */}
                      <div className="rounded-lg border border-slate-200/90 bg-slate-50/90 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:border-slate-800 dark:bg-slate-900/85 dark:text-slate-100">
                        {activeSimNodeDesc || t.dockNoDesc}
                      </div>

                      {/* Clickable Breadcrumb Trail */}
                      <div className="flex flex-wrap items-center gap-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                        <span className="mr-0.5 font-medium">{t.simTrailLabel}</span>
                        {simTrail.map((st, idx) => (
                          <span key={`${st}-${idx}`} className="inline-flex items-center gap-1">
                            {idx > 0 && <ChevronRight className="h-3 w-3 opacity-45" />}
                            <button
                              type="button"
                              onClick={() => focusNode(st)}
                              className={`rounded px-1.5 py-0.5 font-mono transition ${
                                idx === simTrail.length - 1
                                  ? 'bg-emerald-500/18 font-semibold text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                              }`}
                            >
                              {st}
                            </button>
                          </span>
                        ))}
                      </div>
                    </div>

                    {/* Right: Actionable Event Buttons + Inline Contextual Guards */}
                    <div className="flex flex-col justify-between gap-2.5 border-t border-slate-200/80 pt-3 lg:col-span-7 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0 dark:border-slate-800/80">
                    {simDone ? (
                      <div className="flex h-full flex-col justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/8 px-4 py-3 text-emerald-700 dark:bg-emerald-950/35 dark:text-emerald-300">
                        <div className="flex items-center gap-2 text-xs font-semibold">
                          <CheckCircle2 className="h-4 w-4 shrink-0" />
                          <span>{t.simDoneMessage(simActiveState)}</span>
                        </div>
                        <p className="text-[11.5px] text-slate-600 dark:text-slate-300">
                          {t.simDoneHint}
                        </p>
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {t.simNextEventsHint}
                        </div>

                        {simEvents.length === 0 ? (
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
                                  key={`${ev.kind}-${ev.event}`}
                                  type="button"
                                  disabled={blocked}
                                  onMouseEnter={() => {
                                    if (!blocked && activeBranch?.target && simActiveState) {
                                      setHoveredSimPreview({
                                        source: simActiveState,
                                        target: activeBranch.target,
                                      });
                                    }
                                  }}
                                  onMouseLeave={() => setHoveredSimPreview(null)}
                                  onClick={() => {
                                    setAutoPlaying(false);
                                    setHoveredSimPreview(null);
                                    setSelectedStateId(null);
                                    setHoveredStateId(null);
                                    setHoveredEdgeId(null);
                                    onSimSendEvent(rawTrigger, display);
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

                        {/* Inline Guard Switches for Current State */}
                        {activeSimGuardNames.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-200/70 pt-2 dark:border-slate-800/80">
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                              <Shield className="h-3 w-3 text-amber-500" />
                              {t.dockSimGuardsInline}
                            </span>
                            {activeSimGuardNames.map((g) => {
                              const enabled = simGuardValues[g] ?? true;
                              return (
                                <button
                                  key={g}
                                  type="button"
                                  onClick={() => onSimToggleGuard(g, !enabled)}
                                  className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[11px] font-medium transition ${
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
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </div>
              )}

              {/* TAB 2: READ-ONLY NODE / EDGE ANALYSIS PANEL (Zero Canvas Obstruction!) */}
              {effectiveDockTab === 'inspect' && selectedStateId && selectedNodeConfig && (
                <div>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                    {/* Left: State Identity + Complete Description */}
                    <div className="flex flex-col gap-2 lg:col-span-6">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-mono text-sm font-bold text-slate-900 dark:text-white">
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
                        {isSimulateMode && (
                          <span className="text-[11px] text-slate-400">· {t.dockSimModeHint}</span>
                        )}
                      </div>

                      <div className="rounded-lg border border-slate-200/90 bg-slate-50/90 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap break-words text-slate-800 dark:border-slate-800 dark:bg-slate-900/85 dark:text-slate-100">
                        {selectedNodeConfig.description || t.dockNoDesc}
                      </div>
                    </div>

                    {/* Right: Clickable Incoming / Outgoing Transitions & Node Health Issues */}
                    <div className="flex flex-col gap-2.5 border-t border-slate-200/80 pt-3 lg:col-span-6 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0 dark:border-slate-800/80">
                    <div>
                      <div className="mb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {t.dockIncomingLabel} ({selectedNodeTopology.incoming.length})
                      </div>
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
                              <span>{inc.kind === 'after' ? `⏱ ${inc.event}ms` : inc.event}</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <div className="mb-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                        {t.dockOutgoingLabel} ({selectedNodeTopology.outgoing.length})
                      </div>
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
                                {out.kind === 'after' ? `⏱ ${out.event}ms` : out.event}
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
                    </div>

                    {selectedNodeIssues.length > 0 && (
                      <div className="space-y-1">
                        {selectedNodeIssues.map((issue, idx) => (
                          <div
                            key={`ni-${issue.code}-${idx}`}
                            className={`flex items-start gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] ${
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
              )}

              {/* TAB 2B: READ-ONLY EDGE ANALYSIS PANEL */}
              {effectiveDockTab === 'inspect' && !selectedStateId && liveSelectedEdge?.data && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => focusNode(liveSelectedEdge.data!.sourceState)}
                      className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-cyan-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-cyan-300 dark:hover:bg-slate-700"
                    >
                      {liveSelectedEdge.data.sourceState}
                    </button>
                    <ChevronRight className="h-3.5 w-3.5 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => focusNode(liveSelectedEdge.data!.targetState)}
                      className="rounded-md bg-slate-100 px-2 py-0.5 font-mono font-semibold text-cyan-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-cyan-300 dark:hover:bg-slate-700"
                    >
                      {liveSelectedEdge.data.targetState}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {liveSelectedEdge.data.items.map((item, idx) => (
                      <div
                        key={`ei-${item.kind}-${item.event}-${item.branchIndex}-${idx}`}
                        className="rounded-lg border border-slate-200 bg-slate-50/90 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/80"
                      >
                        <div className="font-mono font-bold text-slate-800 dark:text-slate-100">
                          {item.kind === 'after' ? `⏱ after ${item.event}ms` : item.event}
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
              )}

              {/* TAB 3: STATIC TOPOLOGY HEALTH REPORT */}
              {effectiveDockTab === 'health' && health && (
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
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
              )}

              {/* Persistent Node AI Collaboration Strip: available across ALL bottom tabs for any clicked/active node */}
              {aiTargetStateId && aiTargetNode && renderNodeAiSection(aiTargetStateId, aiTargetNode)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function CanvasWorkspace(props: CanvasWorkspaceProps) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  );
}

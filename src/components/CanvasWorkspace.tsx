import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  BackgroundVariant,
  Controls,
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
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  GitBranch,
  Info,
  LayoutGrid,
  Map as MapIcon,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import type {
  HealthReport,
  StateMachineConfig,
  StateNodeConfig,
  StateNodeType,
  ThemeMode,
} from '../types';
import { normalizeTransitionList } from '../types';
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
import { StateNode } from './StateNode';
import { TransitionEdge } from './TransitionEdge';

const nodeTypes = { stateNode: StateNode };
const edgeTypes = { transitionEdge: TransitionEdge };

interface CanvasWorkspaceProps {
  theme: ThemeMode;
  machine: StateMachineConfig;
  health: HealthReport | null;
  simActiveState: string | null;
  simVisitedStates: Set<string>;
  onChangeMachine: (next: StateMachineConfig) => void;
}

interface PendingConnection {
  source: string;
  target: string;
}

function CanvasInner({
  theme,
  machine,
  health,
  simActiveState,
  simVisitedStates,
  onChangeMachine,
}: CanvasWorkspaceProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<StudioNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<StudioEdge>([]);
  const [layoutDirection, setLayoutDirection] = useState<LayoutDirection>('DOWN');
  const [labelDensity, setLabelDensity] = useState<LabelDensity>('full');
  const [hoveredStateId, setHoveredStateId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<StudioEdge | null>(null);
  const [pendingConn, setPendingConn] = useState<PendingConnection | null>(null);
  const [newEventName, setNewEventName] = useState('');
  const [newEventGuard, setNewEventGuard] = useState('');
  const [showAddState, setShowAddState] = useState(false);
  const [newStateName, setNewStateName] = useState('');
  const [newStateAsync, setNewStateAsync] = useState(false);
  const [healthDrawerOpen, setHealthDrawerOpen] = useState(false);
  const [showMinimap, setShowMinimap] = useState(false);
  const { fitBounds, setCenter } = useReactFlow();
  const layoutSeqRef = useRef(0);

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
          minX = Math.min(minX, e.data.elkLabelPos.x - 115);
          maxX = Math.max(maxX, e.data.elkLabelPos.x + 115);
          minY = Math.min(minY, e.data.elkLabelPos.y - 24);
          maxY = Math.max(maxY, e.data.elkLabelPos.y + 24);
        }
        if (e.data?.isSelfLoop) {
          const src = graphNodes.find((n) => n.id === e.source);
          if (src) {
            maxX = Math.max(maxX, src.position.x + NODE_WIDTH + 150);
          }
        }
      }

      const padX = 44;
      const padTop = 76; // Leave clear breathing room under floating toolbar
      const padBottom = 40;
      void fitBounds(
        {
          x: minX - padX,
          y: minY - padTop,
          width: Math.max(300, maxX - minX + padX * 2),
          height: Math.max(240, maxY - minY + padTop + padBottom),
        },
        { padding: 0.04, duration },
      );
    },
    [fitBounds],
  );

  // Auto-open health drawer when errors or warnings appear; keep canvas spacious when 100% healthy
  useEffect(() => {
    if (health && health.issues.length > 0) {
      setHealthDrawerOpen(true);
    }
  }, [health?.issues.length]);

  const runLayout = useCallback(
    async (
      direction: LayoutDirection,
      forceElk: boolean,
      shouldFit: boolean,
      clearPersistedPositions = false,
    ) => {
      const seq = ++layoutSeqRef.current;
      const result = await buildLayoutedGraph(machine, {
        health,
        simActiveState,
        simVisitedStates,
        layoutDirection: direction,
        labelDensity,
        forceElkLayout: forceElk,
      });
      if (seq !== layoutSeqRef.current) return;
      setNodes(result.nodes);
      setEdges(result.edges);

      if (clearPersistedPositions) {
        const next = structuredClone(machine);
        for (const st of Object.values(next.states)) {
          if (st.meta && 'position' in st.meta) {
            delete st.meta.position;
          }
        }
        onChangeMachine(next);
      }

      if (shouldFit) {
        requestAnimationFrame(() => {
          fitFullGraph(result.nodes, result.edges, 280);
        });
      }
    },
    [machine, health, simActiveState, simVisitedStates, labelDensity, setNodes, setEdges, onChangeMachine, fitFullGraph],
  );

  const prevMachineKeyRef = useRef<string>('');
  useEffect(() => {
    const key = `${machine.id}::${layoutDirection}`;
    const switched = prevMachineKeyRef.current !== key;
    prevMachineKeyRef.current = key;
    if (switched) {
      setSelectedStateId(null);
      setSelectedEdge(null);
    }
    void runLayout(layoutDirection, false, switched);
  }, [runLayout, layoutDirection, machine.id]);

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

    const newTargetObj: { target: string; guard?: string } = {
      target: pendingConn.target,
    };
    if (newEventGuard.trim()) {
      newTargetObj.guard = newEventGuard.trim();
    }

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
    // Clear manual positions so ELK lays out the new node collision-free
    for (const st of Object.values(next.states)) {
      if (st.meta && 'position' in st.meta) delete st.meta.position;
    }
    onChangeMachine(next);
    setNewStateName('');
    setNewStateAsync(false);
    setShowAddState(false);
    setSelectedStateId(cleanId);
  };

  const updateSelectedNode = (updater: (node: StateNodeConfig) => void) => {
    if (!selectedStateId) return;
    const next = structuredClone(machine);
    const st = next.states[selectedStateId];
    if (!st) return;
    updater(st);
    onChangeMachine(next);
  };

  const deleteSelectedState = () => {
    if (!selectedStateId) return;
    const next = structuredClone(machine);
    delete next.states[selectedStateId];
    for (const node of Object.values(next.states)) {
      if (!node.on) continue;
      for (const [ev, def] of Object.entries(node.on)) {
        const remaining = normalizeTransitionList(def).filter(
          (tr) => tr.target !== selectedStateId,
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
    if (next.initial === selectedStateId) {
      next.initial = Object.keys(next.states)[0] ?? '';
    }
    onChangeMachine(next);
    setSelectedStateId(null);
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
  };

  const focusNode = useCallback(
    (stateId: string) => {
      const target = nodes.find((n) => n.id === stateId);
      if (!target) return;
      setSelectedStateId(stateId);
      setSelectedEdge(null);
      void setCenter(
        target.position.x + NODE_WIDTH / 2,
        target.position.y + NODE_HEIGHT / 2,
        { zoom: 1.05, duration: 320 },
      );
    },
    [nodes, setCenter],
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
          <text x="14" y="28" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="12.5" font-weight="600">${n.id}</text>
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

  // Instant 60fps hover / selection focus isolation (dims unrelated nodes & edges when inspecting)
  const focusStateId = hoveredStateId ?? selectedStateId;
  const focusEdgeId = hoveredEdgeId ?? selectedEdge?.id ?? null;

  const displayEdges = useMemo(() => {
    const hasFocus = Boolean(focusStateId || focusEdgeId);
    return edges.map((e) => {
      const isConnected = focusEdgeId
        ? e.id === focusEdgeId
        : focusStateId
          ? e.source === focusStateId || e.target === focusStateId
          : false;
      return {
        ...e,
        data: {
          ...e.data!,
          labelDensity,
          isHighlighted: hasFocus && isConnected,
          isDimmed: hasFocus && !isConnected,
        },
      };
    });
  }, [edges, focusStateId, focusEdgeId, labelDensity]);

  const displayNodes = useMemo(() => {
    const hasFocus = Boolean(focusStateId || focusEdgeId);
    if (!hasFocus) return nodes;
    const activeSet = new Set<string>();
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
    return nodes.map((n) => ({
      ...n,
      data: {
        ...n.data,
        isDimmed: !activeSet.has(n.id),
      },
    }));
  }, [nodes, edges, focusStateId, focusEdgeId]);

  const handleEdgeClick: EdgeMouseHandler<StudioEdge> = (_e, edge) => {
    setSelectedEdge(edge);
    setSelectedStateId(null);
  };

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Canvas floating toolbar */}
      <div className="pointer-events-none absolute left-3 right-3 top-3 z-20 flex flex-wrap items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-slate-200/90 bg-white/92 p-1 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
          <button
            type="button"
            onClick={() => setShowAddState((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5 text-cyan-500" />
            添加状态
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />

          <button
            type="button"
            onClick={() => void runLayout(layoutDirection, true, true, true)}
            title="使用 ELK 正交布线重新排版（消除交叉与重叠）"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-indigo-500" />
            ELK 重排
          </button>

          <button
            type="button"
            onClick={toggleDirection}
            title="切换画布排版方向（纵向 TB / 横向 LR）"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {layoutDirection === 'DOWN' ? (
              <>
                <ArrowDownUp className="h-3.5 w-3.5 text-cyan-500" />
                纵向
              </>
            ) : (
              <>
                <ArrowLeftRight className="h-3.5 w-3.5 text-cyan-500" />
                横向
              </>
            )}
          </button>

          <button
            type="button"
            onClick={cycleLabelDensity}
            title="切换连线标签密度：完整（含Guard）/ 精简（仅事件名）/ 聚焦（悬停展开）"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Eye className="h-3.5 w-3.5 text-violet-500" />
            {labelDensity === 'full' ? '完整标签' : labelDensity === 'compact' ? '精简标签' : '聚焦标签'}
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            title="导出高清矢量 SVG 图表"
            className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            SVG
          </button>

          <button
            type="button"
            onClick={() => setShowMinimap((v) => !v)}
            title={showMinimap ? '隐藏小地图' : '显示小地图'}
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
            onClick={() => setHealthDrawerOpen((v) => !v)}
            className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur transition ${
              health.status === 'critical'
                ? 'border-rose-500/40 bg-rose-50/95 text-rose-700 dark:bg-rose-950/90 dark:text-rose-300'
                : health.status === 'warning'
                  ? 'border-amber-500/40 bg-amber-50/95 text-amber-800 dark:bg-amber-950/90 dark:text-amber-300'
                  : 'border-emerald-500/40 bg-emerald-50/95 text-emerald-700 dark:bg-emerald-950/90 dark:text-emerald-300'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            <span className="font-mono font-semibold">体检 {health.score}/100</span>
            {issueCounts.errors > 0 && <span>· {issueCounts.errors} 隐患</span>}
            {issueCounts.warnings > 0 && <span>· {issueCounts.warnings} 警告</span>}
            {healthDrawerOpen ? (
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
          className="absolute left-3.5 top-16 z-30 w-72 rounded-xl border border-slate-200 bg-white p-3.5 shadow-xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              新增状态节点
            </span>
            <button
              type="button"
              onClick={() => setShowAddState(false)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <input
            type="text"
            value={newStateName}
            onChange={(e) => setNewStateName(e.target.value)}
            placeholder="例如：VERIFYING_TOKEN"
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
            标记为异步状态（meta.isAsync）
          </label>
          <button
            type="submit"
            className="mt-3 w-full rounded-lg bg-cyan-600 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            添加到画布
          </button>
        </form>
      )}

      {/* Drag-to-connect Event Modal */}
      {pendingConn && (
        <form
          onSubmit={commitConnection}
          className="absolute left-1/2 top-20 z-30 w-80 -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-4 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
        >
          <div className="mb-2 flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100">
              <GitBranch className="h-3.5 w-3.5 text-cyan-500" />
              新建状态转移连线
            </span>
            <button
              type="button"
              onClick={() => setPendingConn(null)}
              className="text-slate-400 hover:text-slate-600"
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
              placeholder="事件名称，如 PAY_SUCCESS / RETRY"
              autoFocus
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <input
              type="text"
              value={newEventGuard}
              onChange={(e) => setNewEventGuard(e.target.value)}
              placeholder="可选 Guard 守卫，如 canRetry"
              className="w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setPendingConn(null)}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
            >
              确认连线
            </button>
          </div>
        </form>
      )}

      {/* Selected Node Quick Inspector */}
      {selectedStateId && selectedNodeConfig && (
        <div className="absolute right-3.5 top-16 z-20 w-72 rounded-xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
              {selectedStateId}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={deleteSelectedState}
                title="删除此状态节点"
                className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedStateId(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="mt-2.5 space-y-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">节点类型</span>
              <select
                value={selectedNodeConfig.type ?? 'atomic'}
                onChange={(e) =>
                  updateSelectedNode((n) => {
                    n.type = e.target.value as StateNodeType;
                  })
                }
                className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs dark:border-slate-700 dark:bg-slate-950"
              >
                <option value="atomic">atomic</option>
                <option value="final">final</option>
                <option value="compound">compound</option>
                <option value="parallel">parallel</option>
              </select>
            </div>

            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">异步状态 (isAsync)</span>
              <input
                type="checkbox"
                checked={Boolean(selectedNodeConfig.meta?.isAsync)}
                onChange={(e) =>
                  updateSelectedNode((n) => {
                    n.meta = { ...(n.meta ?? {}), isAsync: e.target.checked };
                  })
                }
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">设为初始状态</span>
              <input
                type="checkbox"
                checked={machine.initial === selectedStateId}
                onChange={(e) => {
                  if (!e.target.checked) return;
                  const next = structuredClone(machine);
                  next.initial = selectedStateId;
                  onChangeMachine(next);
                }}
              />
            </label>

            <div>
              <span className="mb-1 block text-slate-500 dark:text-slate-400">状态描述</span>
              <textarea
                rows={2}
                value={selectedNodeConfig.description ?? ''}
                onChange={(e) =>
                  updateSelectedNode((n) => {
                    n.description = e.target.value;
                  })
                }
                className="w-full resize-none rounded-md border border-slate-200 bg-slate-50 p-2 text-xs outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950"
              />
            </div>
          </div>
        </div>
      )}

      {/* Selected Bundled Edge Inspector */}
      {selectedEdge?.data && (
        <div className="absolute right-3.5 top-16 z-20 w-80 rounded-xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
              {selectedEdge.data.sourceState} → {selectedEdge.data.targetState}
            </span>
            <button
              type="button"
              onClick={() => setSelectedEdge(null)}
              className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2.5 space-y-2">
            {selectedEdge.data.items.map((item, idx) => (
              <div
                key={`${item.kind}-${item.event}-${item.branchIndex}-${idx}`}
                className="flex items-start justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2 font-mono text-[11px] dark:border-slate-800 dark:bg-slate-950"
              >
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">
                    {item.kind === 'after' ? `⏱ after ${item.event}ms` : item.event}
                  </div>
                  {item.guard && (
                    <div className="mt-0.5 text-[10px] text-amber-600 dark:text-amber-400">
                      guard: {item.guard}
                    </div>
                  )}
                  {item.actions.length > 0 && (
                    <div className="mt-0.5 text-[10px] text-indigo-600 dark:text-indigo-400">
                      actions: {item.actions.join(', ')}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => deleteTransitionItem(selectedEdge.data!.sourceState, item)}
                  title="删除此转移分支"
                  className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* React Flow Interactive Graph */}
      <div className="flex-1">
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
            setSelectedStateId(node.id);
            setSelectedEdge(null);
          }}
          onEdgeClick={handleEdgeClick}
          onPaneClick={() => {
            setSelectedStateId(null);
            setSelectedEdge(null);
          }}
          fitView
          fitViewOptions={{ padding: 0.14 }}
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
      </div>

      {/* Collapsible Bottom Static Topology Health Drawer */}
      {health && healthDrawerOpen && (
        <div className="max-h-40 shrink-0 overflow-y-auto border-t border-slate-200 bg-white/95 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/95">
          <div className="mb-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <div className="flex items-center gap-3 font-mono">
              <span>状态: {health.metrics.totalStates}</span>
              <span>可达: {health.metrics.reachableStates}</span>
              <span>异步: {health.metrics.asyncStates}</span>
              <span>终态: {health.metrics.finalStates}</span>
              <span>环路: {health.metrics.cycleCount}</span>
            </div>
            <button
              type="button"
              onClick={() => setHealthDrawerOpen(false)}
              className="rounded px-1.5 py-0.5 text-[11px] hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              收起
            </button>
          </div>

          {health.issues.length === 0 ? (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-500/25 bg-emerald-500/8 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              静态图拓扑体检全部通过：无不可达孤岛、无死胡同、异步状态均已具备异常与超时兜底、环路收敛边界清晰。
            </div>
          ) : (
            <div className="space-y-1.5">
              {health.issues.map((issue, idx) => (
                <div
                  key={`${issue.code}-${issue.stateId ?? idx}-${idx}`}
                  onClick={() => issue.stateId && focusNode(issue.stateId)}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-1.5 text-xs transition ${
                    issue.stateId ? 'cursor-pointer hover:brightness-95 dark:hover:brightness-110' : ''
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

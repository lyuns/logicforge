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
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  GitBranch,
  Info,
  LayoutGrid,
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
  NODE_HEIGHT,
  NODE_WIDTH,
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
  const [selectedStateId, setSelectedStateId] = useState<string | null>(null);
  const [selectedEdge, setSelectedEdge] = useState<StudioEdge | null>(null);
  const [pendingConn, setPendingConn] = useState<PendingConnection | null>(null);
  const [newEventName, setNewEventName] = useState('');
  const [newEventGuard, setNewEventGuard] = useState('');
  const [showAddState, setShowAddState] = useState(false);
  const [newStateName, setNewStateName] = useState('');
  const [newStateAsync, setNewStateAsync] = useState(false);
  const [healthDrawerOpen, setHealthDrawerOpen] = useState(true);
  const { fitView, setCenter } = useReactFlow();
  const layoutSeqRef = useRef(0);

  const runLayout = useCallback(
    async (forceElk: boolean, shouldFit: boolean) => {
      const seq = ++layoutSeqRef.current;
      const result = await buildLayoutedGraph(machine, {
        health,
        simActiveState,
        simVisitedStates,
        forceElkLayout: forceElk,
      });
      if (seq !== layoutSeqRef.current) return;
      setNodes(result.nodes);
      setEdges(result.edges);

      if (forceElk) {
        const next = structuredClone(machine);
        for (const n of result.nodes) {
          const st = next.states[n.id];
          if (st) {
            st.meta = { ...(st.meta ?? {}), position: { x: n.position.x, y: n.position.y } };
          }
        }
        onChangeMachine(next);
      }
      if (shouldFit) {
        requestAnimationFrame(() => {
          void fitView({ padding: 0.18, duration: 280 });
        });
      }
    },
    [machine, health, simActiveState, simVisitedStates, setNodes, setEdges, onChangeMachine, fitView],
  );

  useEffect(() => {
    void runLayout(false, false);
  }, [runLayout]);

  // Fit view when switching to a different machine ID
  useEffect(() => {
    setSelectedStateId(null);
    setSelectedEdge(null);
    const timer = setTimeout(() => {
      void fitView({ padding: 0.18, duration: 300 });
    }, 80);
    return () => clearTimeout(timer);
  }, [machine.id, fitView]);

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
    const count = Object.keys(next.states).length;
    next.states[cleanId] = {
      type: 'atomic',
      description: newStateAsync ? '异步处理状态' : '新建业务状态',
      meta: {
        isAsync: newStateAsync,
        position: { x: 140 + (count % 3) * 280, y: 120 + Math.floor(count / 3) * 150 },
      },
      on: {},
    };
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
    // Clean up edges targeting deleted state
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

  const deleteSelectedEdge = () => {
    if (!selectedEdge?.data) return;
    const { sourceState, event, kind, branchIndex } = selectedEdge.data;
    const next = structuredClone(machine);
    const src = next.states[sourceState];
    if (!src) return;
    const map = kind === 'after' ? src.after : src.on;
    if (!map || !map[event]) return;

    const list = normalizeTransitionList(map[event]);
    list.splice(branchIndex, 1);
    if (list.length === 0) {
      delete map[event];
    } else if (list.length === 1) {
      map[event] = list[0]!;
    } else {
      map[event] = list;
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
        { zoom: 1.1, duration: 320 },
      );
    },
    [nodes, setCenter],
  );

  // Built-in HD SVG vector export (100% open-source)
  const handleExportSvg = () => {
    if (nodes.length === 0) return;
    const pad = 64;
    const minX = Math.min(...nodes.map((n) => n.position.x)) - pad;
    const minY = Math.min(...nodes.map((n) => n.position.y)) - pad - 40;
    const maxX = Math.max(...nodes.map((n) => n.position.x + NODE_WIDTH)) + pad;
    const maxY = Math.max(...nodes.map((n) => n.position.y + NODE_HEIGHT)) + pad;
    const width = Math.max(600, maxX - minX);
    const height = Math.max(400, maxY - minY);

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
        const x1 = s.position.x + NODE_WIDTH;
        const y1 = s.position.y + NODE_HEIGHT / 2;
        const x2 = t.position.x;
        const y2 = t.position.y + NODE_HEIGHT / 2;
        const stroke = e.data?.stroke ?? '#38bdf8';
        const label = (e.data?.label ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');

        if (e.source === e.target) {
          const topY = s.position.y - 52;
          const midX = s.position.x + NODE_WIDTH / 2;
          return `<path d="M ${x1 - 24} ${s.position.y} C ${x1} ${topY}, ${s.position.x} ${topY}, ${s.position.x + 24} ${s.position.y}" fill="none" stroke="${stroke}" stroke-width="2" marker-end="url(#arrow)" />
          <text x="${midX}" y="${topY + 12}" text-anchor="middle" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="11">${label}</text>`;
        }

        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2 - (e.data?.hasReverseEdge ? 26 : 0) + ((e.data?.parallelIndex ?? 0) * 20);
        return `<path d="M ${x1} ${y1} Q ${mx} ${my} ${x2} ${y2}" fill="none" stroke="${stroke}" stroke-width="2" marker-end="url(#arrow)" />
        <text x="${mx}" y="${my - 6}" text-anchor="middle" fill="${textPrimary}" font-family="ui-monospace,monospace" font-size="11">${label}</text>`;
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
    a.download = `${machine.id || 'state-machine'}.svg`;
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

  const handleEdgeClick: EdgeMouseHandler<StudioEdge> = (_e, edge) => {
    setSelectedEdge(edge);
    setSelectedStateId(null);
  };

  return (
    <div className="relative flex h-full flex-1 flex-col overflow-hidden bg-slate-50 dark:bg-slate-950">
      {/* Canvas floating toolbar */}
      <div className="pointer-events-none absolute left-3.5 right-3.5 top-3 z-20 flex items-center justify-between gap-2">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-xl border border-slate-200/90 bg-white/92 p-1 shadow-sm backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
          <button
            type="button"
            onClick={() => setShowAddState((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Plus className="h-3.5 w-3.5 text-cyan-500" />
            添加状态
          </button>

          <div className="h-4 w-px bg-slate-200 dark:bg-slate-800" />

          <button
            type="button"
            onClick={() => void runLayout(true, true)}
            title="使用 ELK 分层算法自动重排画布节点"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <LayoutGrid className="h-3.5 w-3.5 text-indigo-500" />
            ELK 自动排版
          </button>

          <button
            type="button"
            onClick={handleExportSvg}
            title="导出高清矢量 SVG 图表"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Download className="h-3.5 w-3.5 text-emerald-500" />
            导出 SVG
          </button>
        </div>

        {/* Health Score Pill */}
        {health && (
          <button
            type="button"
            onClick={() => setHealthDrawerOpen((v) => !v)}
            className={`pointer-events-auto inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-medium shadow-sm backdrop-blur transition ${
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

      {/* Selected Edge Quick Inspector */}
      {selectedEdge?.data && (
        <div className="absolute right-3.5 top-16 z-20 w-72 rounded-xl border border-slate-200 bg-white/95 p-3.5 shadow-xl backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center justify-between">
            <span className="font-mono text-xs font-semibold text-cyan-600 dark:text-cyan-400">
              {selectedEdge.data.event}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={deleteSelectedEdge}
                title="删除此转移连线"
                className="rounded p-1 text-rose-500 hover:bg-rose-500/15"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedEdge(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <div className="mt-2 space-y-1 font-mono text-[11px] text-slate-600 dark:text-slate-300">
            <div>
              {selectedEdge.data.sourceState} → {selectedEdge.data.targetState}
            </div>
            {selectedEdge.data.guard && (
              <div className="text-amber-600 dark:text-amber-400">
                guard: {selectedEdge.data.guard}
              </div>
            )}
            {selectedEdge.data.actions.length > 0 && (
              <div className="text-indigo-600 dark:text-indigo-400">
                actions: {selectedEdge.data.actions.join(', ')}
              </div>
            )}
          </div>
        </div>
      )}

      {/* React Flow Interactive Graph */}
      <div className="flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeDragStop={handleNodeDragStop}
          onConnect={handleConnect}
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
          minZoom={0.25}
          maxZoom={2}
          proOptions={{ hideAttribution: true }}
        >
          <Background
            variant={BackgroundVariant.Dots}
            gap={20}
            size={1.2}
            color={theme === 'dark' ? '#1e293b' : '#cbd5e1'}
          />
          <Controls position="bottom-left" />
          <MiniMap
            position="bottom-right"
            nodeColor={(n) => {
              const d = n.data as StudioNode['data'] | undefined;
              if (d?.isSimActive) return '#10b981';
              if (d?.issues?.some((i) => i.severity === 'error')) return '#f43f5e';
              if (d?.issues?.some((i) => i.severity === 'warning')) return '#f59e0b';
              return theme === 'dark' ? '#334155' : '#94a3b8';
            }}
            maskColor={theme === 'dark' ? 'rgba(2, 6, 23, 0.72)' : 'rgba(241, 245, 249, 0.72)'}
          />
        </ReactFlow>
      </div>

      {/* Collapsible Bottom Static Topology Health Drawer */}
      {health && healthDrawerOpen && (
        <div className="max-h-44 shrink-0 overflow-y-auto border-t border-slate-200 bg-white/95 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/95">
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

import ELK from 'elkjs/lib/elk.bundled.js';
import { MarkerType, type Edge, type Node } from '@xyflow/react';
import type {
  HealthIssue,
  HealthReport,
  StateMachineConfig,
  StateNodeConfig,
  TransitionDef,
} from '../types';
import { normalizeActions, normalizeTransitionList } from '../types';

const elk = new ELK();

export const NODE_WIDTH = 236;
export const NODE_HEIGHT = 100;

export interface StateNodeData extends Record<string, unknown> {
  stateId: string;
  config: StateNodeConfig;
  isInitial: boolean;
  isSimActive: boolean;
  isSimVisited: boolean;
  issues: HealthIssue[];
}

export interface TransitionEdgeData extends Record<string, unknown> {
  sourceState: string;
  targetState: string;
  event: string;
  kind: 'event' | 'after';
  branchIndex: number;
  guard?: string;
  actions: string[];
  label: string;
  stroke: string;
  isSelfLoop: boolean;
  /** Perpendicular offset index for cleanly separating parallel & bidirectional edges */
  parallelIndex: number;
  parallelCount: number;
  hasReverseEdge: boolean;
  isSimActiveSource: boolean;
}

export type StudioNode = Node<StateNodeData, 'stateNode'>;
export type StudioEdge = Edge<TransitionEdgeData, 'transitionEdge'>;

export interface BuildGraphOptions {
  health: HealthReport | null;
  simActiveState?: string | null;
  simVisitedStates?: Set<string>;
  forceElkLayout?: boolean;
}

interface RawEdgeItem {
  id: string;
  source: string;
  target: string;
  event: string;
  kind: 'event' | 'after';
  branchIndex: number;
  guard?: string;
  actions: string[];
  label: string;
  stroke: string;
}

/**
 * Converts a StateMachineConfig into React Flow nodes and custom TransitionEdges,
 * computing parallel/bidirectional curve offsets and self-loop geometry on top of ELK layered layout.
 */
export async function buildLayoutedGraph(
  machine: StateMachineConfig,
  options: BuildGraphOptions,
): Promise<{ nodes: StudioNode[]; edges: StudioEdge[] }> {
  const stateIds = Object.keys(machine.states ?? {});
  const stateSet = new Set(stateIds);

  const rawItems: RawEdgeItem[] = [];
  const elkEdges: Array<{ id: string; sources: string[]; targets: string[] }> = [];
  const directedPairs = new Set<string>();
  const pairGroups = new Map<string, RawEdgeItem[]>();

  for (const stateId of stateIds) {
    const node = machine.states[stateId]!;

    const collect = (
      map: Record<string, TransitionDef> | undefined,
      kind: 'event' | 'after',
    ) => {
      if (!map) return;
      for (const [event, def] of Object.entries(map)) {
        const list = normalizeTransitionList(def);
        list.forEach((tr, branchIndex) => {
          const target = tr.target && tr.target.length > 0 ? tr.target : stateId;
          if (!stateSet.has(target)) return;

          const edgeId = `${stateId}__${kind}__${event}__${branchIndex}__${target}`;
          const actions = normalizeActions(tr.actions);
          const prefix = kind === 'after' ? `⏱ ${event}ms` : event;
          const guardLabel = tr.guard ? ` [${tr.guard}]` : '';
          const label = `${prefix}${guardLabel}`;

          const isErrorEdge = /(ERROR|ERR|FAIL|REJECT|ABORT|CANCEL)/i.test(event);
          const isTimeoutEdge = kind === 'after' || /(TIMEOUT|EXPIRE|DEADLINE)/i.test(event);
          const stroke = isErrorEdge
            ? '#f43f5e'
            : isTimeoutEdge
              ? '#f59e0b'
              : '#38bdf8';

          const item: RawEdgeItem = {
            id: edgeId,
            source: stateId,
            target,
            event,
            kind,
            branchIndex,
            guard: tr.guard,
            actions,
            label,
            stroke,
          };

          rawItems.push(item);
          const dirKey = `${stateId}->${target}`;
          directedPairs.add(dirKey);
          const group = pairGroups.get(dirKey) ?? [];
          group.push(item);
          pairGroups.set(dirKey, group);

          if (stateId !== target) {
            elkEdges.push({ id: edgeId, sources: [stateId], targets: [target] });
          }
        });
      }
    };

    collect(node.on, 'event');
    collect(node.after, 'after');
  }

  const edges: StudioEdge[] = rawItems.map((item) => {
    const dirKey = `${item.source}->${item.target}`;
    const revKey = `${item.target}->${item.source}`;
    const group = pairGroups.get(dirKey) ?? [item];
    const parallelIndex = group.findIndex((g) => g.id === item.id);
    const isSelfLoop = item.source === item.target;
    const hasReverseEdge = !isSelfLoop && directedPairs.has(revKey);
    const isSimActiveSource = options.simActiveState === item.source;

    return {
      id: item.id,
      type: 'transitionEdge',
      source: item.source,
      target: item.target,
      animated: isSimActiveSource,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: isSimActiveSource ? '#10b981' : item.stroke,
      },
      data: {
        sourceState: item.source,
        targetState: item.target,
        event: item.event,
        kind: item.kind,
        branchIndex: item.branchIndex,
        guard: item.guard,
        actions: item.actions,
        label: item.label,
        stroke: isSimActiveSource ? '#10b981' : item.stroke,
        isSelfLoop,
        parallelIndex,
        parallelCount: group.length,
        hasReverseEdge,
        isSimActiveSource,
      },
    };
  });

  const allHavePositions =
    !options.forceElkLayout &&
    stateIds.length > 0 &&
    stateIds.every((id) => {
      const pos = machine.states[id]?.meta?.position;
      return pos && typeof pos.x === 'number' && typeof pos.y === 'number';
    });

  const positions = new Map<string, { x: number; y: number }>();

  if (allHavePositions) {
    for (const id of stateIds) {
      const pos = machine.states[id]!.meta!.position!;
      positions.set(id, { x: pos.x, y: pos.y });
    }
  } else if (stateIds.length > 0) {
    try {
      const elkGraph = await elk.layout({
        id: 'root',
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': 'RIGHT',
          'elk.spacing.nodeNode': '68',
          'elk.layered.spacing.nodeNodeBetweenLayers': '136',
          'elk.layered.spacing.edgeNodeBetweenLayers': '48',
          'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
          'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
        },
        children: stateIds.map((id) => ({
          id,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        })),
        edges: elkEdges,
      });

      for (const child of elkGraph.children ?? []) {
        positions.set(child.id, {
          x: Math.round(child.x ?? 0),
          y: Math.round(child.y ?? 0),
        });
      }
    } catch {
      stateIds.forEach((id, idx) => {
        positions.set(id, {
          x: (idx % 3) * (NODE_WIDTH + 110),
          y: Math.floor(idx / 3) * (NODE_HEIGHT + 84),
        });
      });
    }
  }

  const nodes: StudioNode[] = stateIds.map((stateId) => ({
    id: stateId,
    type: 'stateNode',
    position: positions.get(stateId) ?? { x: 0, y: 0 },
    data: {
      stateId,
      config: machine.states[stateId]!,
      isInitial: machine.initial === stateId,
      isSimActive: options.simActiveState === stateId,
      isSimVisited: options.simVisitedStates?.has(stateId) ?? false,
      issues: options.health?.nodeIssues[stateId] ?? [],
    },
  }));

  return { nodes, edges };
}

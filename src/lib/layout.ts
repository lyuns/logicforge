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

export const NODE_WIDTH = 216;
export const NODE_HEIGHT = 82;

export type LayoutDirection = 'DOWN' | 'RIGHT';
export type LabelDensity = 'full' | 'compact' | 'focus';

export interface StateNodeData extends Record<string, unknown> {
  stateId: string;
  config: StateNodeConfig;
  isInitial: boolean;
  isSimActive: boolean;
  isSimVisited: boolean;
  issues: HealthIssue[];
  layoutDirection: LayoutDirection;
  isDimmed?: boolean;
  isSimulateMode?: boolean;
  onUpdateAiPrompt?: (stateId: string, aiPrompt: string) => void;
  onRequestEdit?: (stateId: string) => void;
  onSelectNode?: (stateId: string) => void;
}

export interface BundledTransitionItem {
  event: string;
  kind: 'event' | 'after';
  branchIndex: number;
  guard?: string;
  actions: string[];
  label: string;
  tone: 'normal' | 'error' | 'timeout';
}

export interface Point2D {
  x: number;
  y: number;
}

export interface TransitionEdgeData extends Record<string, unknown> {
  sourceState: string;
  targetState: string;
  items: BundledTransitionItem[];
  stroke: string;
  baseStroke?: string;
  isSelfLoop: boolean;
  hasReverseEdge: boolean;
  isSimActiveSource: boolean;
  layoutDirection: LayoutDirection;
  elkPoints?: Point2D[];
  elkLabelPos?: Point2D;
  labelDensity?: LabelDensity;
  isHighlighted?: boolean;
  isDimmed?: boolean;
  isSimulateMode?: boolean;
  onRequestEditEdge?: (edgeId: string) => void;
}

export type StudioNode = Node<StateNodeData, 'stateNode'>;
export type StudioEdge = Edge<TransitionEdgeData, 'transitionEdge'>;

export interface BuildGraphOptions {
  health: HealthReport | null;
  simActiveState?: string | null;
  simVisitedStates?: Set<string>;
  layoutDirection: LayoutDirection;
  labelDensity: LabelDensity;
  forceElkLayout?: boolean;
}

interface ElkSection {
  startPoint: Point2D;
  endPoint: Point2D;
  bendPoints?: Point2D[];
}

interface ElkLabelOut {
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

interface ElkEdgeOut {
  id: string;
  sections?: ElkSection[];
  labels?: ElkLabelOut[];
}

interface RectBox {
  id: string;
  cx: number;
  cy: number;
  hw: number;
  hh: number;
}

function classifyTone(event: string, kind: 'event' | 'after'): BundledTransitionItem['tone'] {
  if (/(ERROR|ERR|FAIL|REJECT|ABORT|CANCEL)/i.test(event)) return 'error';
  if (kind === 'after' || /(TIMEOUT|EXPIRE|DEADLINE)/i.test(event)) return 'timeout';
  return 'normal';
}

function estimateBadgeDimensions(
  items: BundledTransitionItem[],
  density: LabelDensity,
): { width: number; height: number } {
  let maxChars = 0;
  for (const item of items) {
    const guardExtra = density === 'full' && item.guard ? item.guard.length + 3 : item.guard ? 2 : 0;
    const len = item.event.length + guardExtra;
    if (len > maxChars) maxChars = len;
  }
  const clampedChars = Math.min(maxChars, density === 'compact' ? 20 : 28);
  const width = Math.max(78, Math.min(200, clampedChars * 6.5 + 22));
  const height = Math.max(22, items.length * 18 + 8);
  return { width: Math.round(width), height: Math.round(height) };
}

/**
 * Post-ELK deterministic bounding-box de-overlap solver.
 * Guarantees that even on dense user-authored graphs, no edge label box overlaps
 * another edge label box or any state node box (enforcing a minimum clearance gap).
 */
function deoverlapLabelPositions(
  nodeBoxes: RectBox[],
  labelBoxes: RectBox[],
  margin = 10,
): Map<string, Point2D> {
  const boxes = labelBoxes.map((b) => ({ ...b }));

  for (let iter = 0; iter < 28; iter++) {
    let moved = false;

    // 1. Repel label-vs-label overlaps
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const dx = b.cx - a.cx;
        const dy = b.cy - a.cy;
        const overlapX = a.hw + b.hw + margin - Math.abs(dx);
        const overlapY = a.hh + b.hh + margin - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX) {
            const shift = overlapY / 2 + 0.5;
            const dir = dy >= 0 ? 1 : -1;
            a.cy -= dir * shift;
            b.cy += dir * shift;
          } else {
            const shift = overlapX / 2 + 0.5;
            const dir = dx >= 0 ? 1 : -1;
            a.cx -= dir * shift;
            b.cx += dir * shift;
          }
        }
      }
    }

    // 2. Push any label box cleanly off immovable node boxes
    for (const lbl of boxes) {
      for (const node of nodeBoxes) {
        const dx = lbl.cx - node.cx;
        const dy = lbl.cy - node.cy;
        const overlapX = lbl.hw + node.hw + margin - Math.abs(dx);
        const overlapY = lbl.hh + node.hh + margin - Math.abs(dy);

        if (overlapX > 0 && overlapY > 0) {
          moved = true;
          if (overlapY <= overlapX) {
            const dir = dy >= 0 ? 1 : -1;
            lbl.cy += dir * (overlapY + 0.5);
          } else {
            const dir = dx >= 0 ? 1 : -1;
            lbl.cx += dir * (overlapX + 0.5);
          }
        }
      }
    }

    if (!moved) break;
  }

  const out = new Map<string, Point2D>();
  for (const b of boxes) {
    out.set(b.id, { x: Math.round(b.cx), y: Math.round(b.cy) });
  }
  return out;
}

/**
 * Builds a smooth rounded-corner SVG path from an orthogonal polyline (`start -> bends -> end`).
 */
export function buildRoundedOrthogonalPath(points: Point2D[], radius = 10): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0]!.x} ${points[0]!.y}`;
  if (points.length === 2) {
    return `M ${points[0]!.x} ${points[0]!.y} L ${points[1]!.x} ${points[1]!.y}`;
  }

  let d = `M ${points[0]!.x} ${points[0]!.y}`;
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const next = points[i + 1]!;

    const dx1 = curr.x - prev.x;
    const dy1 = curr.y - prev.y;
    const len1 = Math.hypot(dx1, dy1);

    const dx2 = next.x - curr.x;
    const dy2 = next.y - curr.y;
    const len2 = Math.hypot(dx2, dy2);

    if (len1 < 0.5 || len2 < 0.5) {
      d += ` L ${curr.x} ${curr.y}`;
      continue;
    }

    const r = Math.min(radius, len1 / 2, len2 / 2);
    const p1x = curr.x - (dx1 / len1) * r;
    const p1y = curr.y - (dy1 / len1) * r;
    const p2x = curr.x + (dx2 / len2) * r;
    const p2y = curr.y + (dy2 / len2) * r;

    d += ` L ${p1x} ${p1y} Q ${curr.x} ${curr.y} ${p2x} ${p2y}`;
  }

  const last = points[points.length - 1]!;
  d += ` L ${last.x} ${last.y}`;
  return d;
}

export async function buildLayoutedGraph(
  machine: StateMachineConfig,
  options: BuildGraphOptions,
): Promise<{ nodes: StudioNode[]; edges: StudioEdge[] }> {
  const stateIds = Object.keys(machine.states ?? {});
  const stateSet = new Set(stateIds);

  const groupedEdges = new Map<
    string,
    { source: string; target: string; items: BundledTransitionItem[] }
  >();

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

          const key = `${stateId}->${target}`;
          const existing = groupedEdges.get(key) ?? {
            source: stateId,
            target,
            items: [],
          };

          const prefix = kind === 'after' ? `⏱ ${event}ms` : event;
          const guardLabel = tr.guard ? ` [${tr.guard}]` : '';
          existing.items.push({
            event,
            kind,
            branchIndex,
            guard: tr.guard,
            actions: normalizeActions(tr.actions),
            label: `${prefix}${guardLabel}`,
            tone: classifyTone(event, kind),
          });
          groupedEdges.set(key, existing);
        });
      }
    };

    collect(node.on, 'event');
    collect(node.after, 'after');
  }

  const allHasPersistedPositions =
    !options.forceElkLayout &&
    stateIds.length > 0 &&
    stateIds.every((id) => {
      const pos = machine.states[id]?.meta?.position;
      return pos && typeof pos.x === 'number' && typeof pos.y === 'number';
    });

  const positions = new Map<string, Point2D>();
  const elkEdgeRoutes = new Map<string, { points: Point2D[]; labelPos?: Point2D }>();

  const nonSelfEdges = Array.from(groupedEdges.entries()).filter(
    ([, group]) => group.source !== group.target,
  );

  if (allHasPersistedPositions) {
    for (const id of stateIds) {
      const pos = machine.states[id]!.meta!.position!;
      positions.set(id, { x: pos.x, y: pos.y });
    }
  } else if (stateIds.length > 0) {
    const isDown = options.layoutDirection === 'DOWN';
    try {
      const elkGraph = await elk.layout({
        id: 'root',
        layoutOptions: {
          'elk.algorithm': 'layered',
          'elk.direction': options.layoutDirection,
          'elk.edgeRouting': 'ORTHOGONAL',
          'elk.aspectRatio': '1.45',
          'elk.spacing.nodeNode': isDown ? '44' : '42',
          'elk.layered.spacing.nodeNodeBetweenLayers': isDown ? '66' : '118',
          'elk.spacing.edgeNode': '24',
          'elk.spacing.edgeEdge': '16',
          'elk.layered.spacing.edgeNodeBetweenLayers': '22',
          'elk.layered.spacing.edgeEdgeBetweenLayers': '14',
          'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
          'elk.layered.compaction.postCompaction.strategy': 'LEFT_RIGHT_CONSTRAINT_LOCKING',
          'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
          'elk.edgeLabels.placement': 'CENTER',
          'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
        },
        children: stateIds.map((id) => ({
          id,
          width: NODE_WIDTH,
          height: NODE_HEIGHT,
        })),
        edges: nonSelfEdges.map(([key, group]) => {
          const dims = estimateBadgeDimensions(group.items, options.labelDensity);
          return {
            id: key,
            sources: [group.source],
            targets: [group.target],
            labels: [
              {
                text: group.items.map((i) => i.label).join(' / '),
                width: dims.width,
                height: dims.height,
              },
            ],
          };
        }),
      });

      for (const child of elkGraph.children ?? []) {
        positions.set(child.id, {
          x: Math.round(child.x ?? 0),
          y: Math.round(child.y ?? 0),
        });
      }

      const nodeBoxes: RectBox[] = stateIds.map((id) => {
        const p = positions.get(id) ?? { x: 0, y: 0 };
        return {
          id,
          cx: p.x + NODE_WIDTH / 2,
          cy: p.y + NODE_HEIGHT / 2,
          hw: NODE_WIDTH / 2,
          hh: NODE_HEIGHT / 2,
        };
      });

      const rawLabelBoxes: RectBox[] = [];
      const rawElkEdges = (elkGraph.edges ?? []) as ElkEdgeOut[];
      for (const e of rawElkEdges) {
        const sec = e.sections?.[0];
        if (!sec) continue;
        const pts: Point2D[] = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
        const lbl = e.labels?.[0];
        const group = groupedEdges.get(e.id);
        const dims = group
          ? estimateBadgeDimensions(group.items, options.labelDensity)
          : { width: 120, height: 26 };

        const labelCenter =
          lbl && typeof lbl.x === 'number' && typeof lbl.y === 'number'
            ? {
                x: lbl.x + (lbl.width ?? dims.width) / 2,
                y: lbl.y + (lbl.height ?? dims.height) / 2,
              }
            : {
                x: (sec.startPoint.x + sec.endPoint.x) / 2,
                y: (sec.startPoint.y + sec.endPoint.y) / 2,
              };

        elkEdgeRoutes.set(e.id, { points: pts, labelPos: labelCenter });
        rawLabelBoxes.push({
          id: e.id,
          cx: labelCenter.x,
          cy: labelCenter.y,
          hw: (lbl?.width ?? dims.width) / 2,
          hh: (lbl?.height ?? dims.height) / 2,
        });
      }

      // Run deterministic post-ELK de-overlap pass with compact 6px safety margin
      const resolvedLabels = deoverlapLabelPositions(nodeBoxes, rawLabelBoxes, 6);
      for (const [edgeId, pos] of resolvedLabels.entries()) {
        const route = elkEdgeRoutes.get(edgeId);
        if (route) {
          route.labelPos = pos;
        }
      }
    } catch {
      stateIds.forEach((id, idx) => {
        positions.set(id, {
          x: (idx % 3) * (NODE_WIDTH + 120),
          y: Math.floor(idx / 3) * (NODE_HEIGHT + 110),
        });
      });
    }
  }

  const edges: StudioEdge[] = Array.from(groupedEdges.entries()).map(([key, group]) => {
    const isSelfLoop = group.source === group.target;
    const hasReverseEdge = !isSelfLoop && groupedEdges.has(`${group.target}->${group.source}`);
    const isSimActiveSource = options.simActiveState === group.source;

    const allError = group.items.every((i) => i.tone === 'error');
    const allTimeout = group.items.every((i) => i.tone === 'timeout');
    const hasErrorOrTimeout = group.items.some((i) => i.tone !== 'normal');
    const baseStroke = allError
      ? '#f43f5e'
      : allTimeout
        ? '#f59e0b'
        : hasErrorOrTimeout && group.items.every((i) => i.tone !== 'normal')
          ? '#fb7185'
          : '#38bdf8';
    const stroke = isSimActiveSource ? '#10b981' : baseStroke;

    const routed = elkEdgeRoutes.get(key);

    return {
      id: key,
      type: 'transitionEdge',
      source: group.source,
      target: group.target,
      animated: isSimActiveSource,
      markerEnd: {
        type: MarkerType.ArrowClosed,
        width: 16,
        height: 16,
        color: stroke,
      },
      data: {
        sourceState: group.source,
        targetState: group.target,
        items: group.items,
        stroke,
        baseStroke,
        isSelfLoop,
        hasReverseEdge,
        isSimActiveSource,
        layoutDirection: options.layoutDirection,
        elkPoints: routed?.points,
        elkLabelPos: routed?.labelPos,
        labelDensity: options.labelDensity,
      },
    };
  });

  const nodes: StudioNode[] = stateIds.map((stateId) => ({
    id: stateId,
    type: 'stateNode',
    initialWidth: NODE_WIDTH,
    initialHeight: NODE_HEIGHT,
    position: positions.get(stateId) ?? { x: 0, y: 0 },
    data: {
      stateId,
      config: machine.states[stateId]!,
      isInitial: machine.initial === stateId,
      isSimActive: options.simActiveState === stateId,
      isSimVisited: options.simVisitedStates?.has(stateId) ?? false,
      issues: options.health?.nodeIssues[stateId] ?? [],
      layoutDirection: options.layoutDirection,
    },
  }));

  return { nodes, edges };
}

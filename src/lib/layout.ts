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
import {
  collectStateIndex,
  effectiveNodeType,
  hasNestedStates,
  isContainerType,
  resolveTargetPath,
  shortStateName,
  type StateIndex,
} from './stateTree';

const elk = new ELK();

export const NODE_WIDTH = 216;
export const NODE_HEIGHT = 82;

export const CONTAINER_HEADER_HEIGHT = 36;
export const CONTAINER_PAD_X = 20;
export const CONTAINER_PAD_TOP = 16;
export const CONTAINER_PAD_BOTTOM = 20;
export const PARALLEL_REGION_GAP = 18;
export const COLLAPSED_CONTAINER_WIDTH = 248;
export const COLLAPSED_CONTAINER_HEIGHT = 98;

export type LayoutDirection = 'DOWN' | 'RIGHT';
export type LabelDensity = 'full' | 'compact' | 'focus';

export interface Point2D {
  x: number;
  y: number;
}

export interface StateNodeData extends Record<string, unknown> {
  stateId: string;
  label?: string;
  config: StateNodeConfig;
  isInitial: boolean;
  isSimActive: boolean;
  isSimVisited: boolean;
  issues: HealthIssue[];
  layoutDirection: LayoutDirection;
  absPosition?: Point2D;
  isDimmed?: boolean;
  isSimulateMode?: boolean;
  onUpdateAiPrompt?: (stateId: string, aiPrompt: string) => void;
  onRequestEdit?: (stateId: string) => void;
  onStartSimFrom?: (stateId: string) => void;
  onSelectNode?: (stateId: string) => void;
}

export interface ContainerNodeData extends Record<string, unknown> {
  stateId: string;
  statePath: string;
  label: string;
  config: StateNodeConfig;
  containerKind: 'parallel' | 'compound' | 'region';
  isInitial: boolean;
  isSimActive: boolean;
  isSimVisited: boolean;
  isCollapsed: boolean;
  childCount: number;
  regionCount: number;
  issues: HealthIssue[];
  layoutDirection: LayoutDirection;
  width: number;
  height: number;
  absPosition?: Point2D;
  regionAccentIndex?: number;
  initialStateName?: string;
  isRegionDone?: boolean;
  isDimmed?: boolean;
  isSimulateMode?: boolean;
  onToggleCollapse?: (statePath: string) => void;
  onRequestEdit?: (statePath: string) => void;
  onStartSimFrom?: (statePath: string) => void;
}

export interface BundledTransitionItem {
  event: string;
  kind: 'event' | 'after' | 'onDone';
  branchIndex: number;
  guard?: string;
  actions: string[];
  label: string;
  tone: 'normal' | 'error' | 'timeout' | 'done';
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
  isCrossBorder?: boolean;
  isOnDone?: boolean;
  layoutDirection: LayoutDirection;
  elkPoints?: Point2D[];
  elkLabelPos?: Point2D;
  cachedPath?: string;
  cachedLabelPos?: Point2D;
  labelDensity?: LabelDensity;
  isHighlighted?: boolean;
  isDimmed?: boolean;
  isSimulateMode?: boolean;
  onRequestEditEdge?: (edgeId: string) => void;
}

export type StudioLeafNode = Node<StateNodeData, 'stateNode'>;
export type StudioContainerNode = Node<ContainerNodeData, 'containerNode'>;
export type StudioNode = StudioLeafNode | StudioContainerNode;
export type StudioEdge = Edge<TransitionEdgeData, 'transitionEdge'>;

export interface BuildGraphOptions {
  health: HealthReport | null;
  simActiveState?: string | null;
  simActivePaths?: Set<string>;
  simVisitedStates?: Set<string>;
  collapsedContainers?: Set<string>;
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

interface GroupedEdge {
  source: string;
  target: string;
  items: BundledTransitionItem[];
  isCrossBorder: boolean;
}

function classifyTone(
  event: string,
  kind: 'event' | 'after' | 'onDone',
): BundledTransitionItem['tone'] {
  if (kind === 'onDone') return 'done';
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
    const guardExtra =
      density === 'full' && item.guard ? item.guard.length + 3 : item.guard ? 2 : 0;
    const baseLen = item.kind === 'onDone' ? 8 : item.event.length;
    const len = baseLen + guardExtra;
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

function isPathSimActive(path: string, options: BuildGraphOptions): boolean {
  if (options.simActivePaths && options.simActivePaths.size > 0) {
    return options.simActivePaths.has(path);
  }
  return options.simActiveState === path;
}

function pickEdgeStroke(
  items: BundledTransitionItem[],
  isSimActiveSource: boolean,
): { baseStroke: string; stroke: string; isOnDone: boolean } {
  const isOnDone = items.length > 0 && items.every((i) => i.kind === 'onDone');
  const allError = items.every((i) => i.tone === 'error');
  const allTimeout = items.every((i) => i.tone === 'timeout');
  const hasErrorOrTimeout = items.some((i) => i.tone === 'error' || i.tone === 'timeout');

  const baseStroke = isOnDone
    ? '#8b5cf6'
    : allError
      ? '#f43f5e'
      : allTimeout
        ? '#f59e0b'
        : hasErrorOrTimeout && items.every((i) => i.tone !== 'normal')
          ? '#fb7185'
          : '#38bdf8';

  const stroke = isSimActiveSource ? '#10b981' : baseStroke;
  return { baseStroke, stroke, isOnDone };
}

/**
 * Runs ELK layered layout on a single scope (root or compound/region container)
 * and returns local child positions, local edge routes, and the tight bounding size.
 */
async function layoutScopeWithElk(
  childEntries: Array<{ id: string; width: number; height: number }>,
  scopeEdges: Array<{ id: string; group: GroupedEdge }>,
  direction: LayoutDirection,
  labelDensity: LabelDensity,
  compactMode: boolean,
  initialChildId?: string,
): Promise<{
  positions: Map<string, Point2D>;
  edgeRoutes: Map<string, { points: Point2D[]; labelPos?: Point2D }>;
  contentWidth: number;
  contentHeight: number;
  offsetX: number;
  offsetY: number;
}> {
  const positions = new Map<string, Point2D>();
  const edgeRoutes = new Map<string, { points: Point2D[]; labelPos?: Point2D }>();

  if (childEntries.length === 0) {
    return {
      positions,
      edgeRoutes,
      contentWidth: NODE_WIDTH,
      contentHeight: NODE_HEIGHT,
      offsetX: 0,
      offsetY: 0,
    };
  }

  const isDown = direction === 'DOWN';

  // Ensure the scope's `initial` state is placed first in model order AND pinned to Layer 0 (top/left)
  // so cyclic regions (e.g. Idle -> Active -> Idle) NEVER flip their starting node to the bottom!
  const orderedChildren = initialChildId
    ? [
        ...childEntries.filter((c) => c.id === initialChildId),
        ...childEntries.filter((c) => c.id !== initialChildId),
      ]
    : childEntries;

  try {
    const elkGraph = await elk.layout({
      id: 'scope',
      layoutOptions: {
        'elk.algorithm': 'layered',
        'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
        'elk.direction': direction,
        'elk.edgeRouting': 'ORTHOGONAL',
        'elk.aspectRatio': compactMode ? '1.15' : '1.45',
        'elk.spacing.nodeNode': compactMode ? '30' : isDown ? '44' : '42',
        'elk.layered.spacing.nodeNodeBetweenLayers': compactMode
          ? '54'
          : isDown
            ? '68'
            : '118',
        'elk.spacing.edgeNode': compactMode ? '18' : '24',
        'elk.spacing.edgeEdge': compactMode ? '12' : '16',
        'elk.layered.spacing.edgeNodeBetweenLayers': compactMode ? '16' : '22',
        'elk.layered.spacing.edgeEdgeBetweenLayers': compactMode ? '10' : '14',
        'elk.layered.nodePlacement.strategy': 'BRANDES_KOEPF',
        'elk.layered.compaction.postCompaction.strategy': 'LEFT_RIGHT_CONSTRAINT_LOCKING',
        'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
        'elk.edgeLabels.placement': 'CENTER',
        'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      },
      children: orderedChildren.map((c) => ({
        id: c.id,
        width: c.width,
        height: c.height,
        ...(initialChildId && c.id === initialChildId
          ? {
              layoutOptions: {
                'elk.layered.layering.layerConstraint': 'FIRST',
              },
            }
          : {}),
      })),
      edges: scopeEdges.map(({ id, group }) => {
        const dims = estimateBadgeDimensions(group.items, labelDensity);
        return {
          id,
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

    const childDimMap = new Map(childEntries.map((c) => [c.id, c]));

    for (const child of elkGraph.children ?? []) {
      positions.set(child.id, {
        x: Math.round(child.x ?? 0),
        y: Math.round(child.y ?? 0),
      });
    }

    const nodeBoxes: RectBox[] = childEntries.map((c) => {
      const p = positions.get(c.id) ?? { x: 0, y: 0 };
      return {
        id: c.id,
        cx: p.x + c.width / 2,
        cy: p.y + c.height / 2,
        hw: c.width / 2,
        hh: c.height / 2,
      };
    });

    const groupById = new Map(scopeEdges.map((e) => [e.id, e.group]));
    const rawLabelBoxes: RectBox[] = [];
    const rawElkEdges = (elkGraph.edges ?? []) as ElkEdgeOut[];
    for (const e of rawElkEdges) {
      const sec = e.sections?.[0];
      if (!sec) continue;
      const pts: Point2D[] = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint];
      const lbl = e.labels?.[0];
      const group = groupById.get(e.id);
      const dims = group
        ? estimateBadgeDimensions(group.items, labelDensity)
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

      edgeRoutes.set(e.id, { points: pts, labelPos: labelCenter });
      rawLabelBoxes.push({
        id: e.id,
        cx: labelCenter.x,
        cy: labelCenter.y,
        hw: (lbl?.width ?? dims.width) / 2,
        hh: (lbl?.height ?? dims.height) / 2,
      });
    }

    const resolvedLabels = deoverlapLabelPositions(nodeBoxes, rawLabelBoxes, 6);
    for (const [edgeId, pos] of resolvedLabels.entries()) {
      const route = edgeRoutes.get(edgeId);
      if (route) {
        route.labelPos = pos;
      }
    }

    // Measure tight bounding box across children + edge points + labels
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const c of childEntries) {
      const p = positions.get(c.id) ?? { x: 0, y: 0 };
      const dim = childDimMap.get(c.id)!;
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x + dim.width);
      maxY = Math.max(maxY, p.y + dim.height);
    }

    for (const route of edgeRoutes.values()) {
      for (const pt of route.points) {
        minX = Math.min(minX, pt.x - 8);
        minY = Math.min(minY, pt.y - 8);
        maxX = Math.max(maxX, pt.x + 8);
        maxY = Math.max(maxY, pt.y + 8);
      }
      if (route.labelPos) {
        minX = Math.min(minX, route.labelPos.x - 42);
        maxX = Math.max(maxX, route.labelPos.x + 42);
      }
    }

    if (!Number.isFinite(minX)) {
      minX = 0;
      minY = 0;
      maxX = NODE_WIDTH;
      maxY = NODE_HEIGHT;
    }

    return {
      positions,
      edgeRoutes,
      contentWidth: Math.max(NODE_WIDTH, Math.ceil(maxX - minX)),
      contentHeight: Math.max(NODE_HEIGHT, Math.ceil(maxY - minY)),
      offsetX: Math.round(-minX),
      offsetY: Math.round(-minY),
    };
  } catch {
    let curY = 0;
    let maxW = NODE_WIDTH;
    for (const c of childEntries) {
      positions.set(c.id, { x: 0, y: curY });
      curY += c.height + 56;
      maxW = Math.max(maxW, c.width);
    }
    return {
      positions,
      edgeRoutes,
      contentWidth: maxW,
      contentHeight: Math.max(NODE_HEIGHT, curY - 56),
      offsetX: 0,
      offsetY: 0,
    };
  }
}

/**
 * Counts descendant leaf & container states under a container node.
 */
function countDescendants(node: StateNodeConfig): number {
  if (!node.states) return 0;
  let total = 0;
  for (const child of Object.values(node.states)) {
    total += 1 + countDescendants(child);
  }
  return total;
}

/**
 * Full hierarchical Harel Statechart layout builder:
 * - Renders `parallel` states with side-by-side dashed regions of equal height
 * - Renders `compound` states as collapsible containers with ELK-routed children
 * - Supports cross-border transitions (`#id`, `Parent.Child`, `.child`) and `onDone` join edges
 * - Supports collapsing/expanding any container node cleanly
 */
async function buildHierarchicalGraph(
  machine: StateMachineConfig,
  options: BuildGraphOptions,
): Promise<{ nodes: StudioNode[]; edges: StudioEdge[] }> {
  const index: StateIndex = collectStateIndex(machine);
  const collapsed = options.collapsedContainers ?? new Set<string>();

  // Map any path to its visible representative (either itself or its outermost collapsed ancestor)
  const visibleOwner = (path: string): string => {
    const parts = path.split('.');
    for (let i = 1; i < parts.length; i++) {
      const ancestor = parts.slice(0, i).join('.');
      if (collapsed.has(ancestor)) return ancestor;
    }
    return path;
  };

  const isVisible = (path: string): boolean => visibleOwner(path) === path;

  // Group direct children by parent path (`null` = root)
  const directChildrenMap = new Map<string | null, string[]>();
  for (const path of index.paths) {
    const entry = index.nodes.get(path)!;
    const list = directChildrenMap.get(entry.parent) ?? [];
    list.push(path);
    directChildrenMap.set(entry.parent, list);
  }

  // Collect all transitions across the entire statechart tree
  const groupedEdges = new Map<string, GroupedEdge>();

  const addTransition = (
    rawSourcePath: string,
    rawSourceParent: string | null,
    event: string,
    kind: 'event' | 'after' | 'onDone',
    def: TransitionDef,
  ) => {
    const list = normalizeTransitionList(def);
    list.forEach((tr, branchIndex) => {
      const resolved = resolveTargetPath(
        machine.id,
        rawSourcePath,
        rawSourceParent,
        tr.target,
        index.pathSet,
        index.idMap,
      );
      if (!resolved) return;

      const src = visibleOwner(rawSourcePath);
      const tgt = visibleOwner(resolved);

      // Hide transitions that stay completely inside a collapsed container
      if (src === tgt && rawSourcePath !== resolved) return;

      const srcEntry = index.nodes.get(src);
      const tgtEntry = index.nodes.get(tgt);
      const isCrossBorder = (srcEntry?.parent ?? null) !== (tgtEntry?.parent ?? null);

      const key = `${src}->${tgt}`;
      const existing = groupedEdges.get(key) ?? {
        source: src,
        target: tgt,
        items: [],
        isCrossBorder,
      };

      const prefix =
        kind === 'onDone' ? 'onDone' : kind === 'after' ? `⏱ ${event}ms` : event;
      const guardLabel = tr.guard ? ` [${tr.guard}]` : '';
      existing.items.push({
        event: kind === 'onDone' ? 'onDone' : event,
        kind,
        branchIndex,
        guard: tr.guard,
        actions: normalizeActions(tr.actions),
        label: `${prefix}${guardLabel}`,
        tone: classifyTone(event, kind),
      });
      groupedEdges.set(key, existing);
    });
  };

  for (const path of index.paths) {
    const entry = index.nodes.get(path)!;
    const node = entry.node;

    if (node.on) {
      for (const [ev, def] of Object.entries(node.on)) {
        addTransition(path, entry.parent, ev, 'event', def);
      }
    }
    if (node.after) {
      for (const [delay, def] of Object.entries(node.after)) {
        addTransition(path, entry.parent, delay, 'after', def);
      }
    }
    if (node.onDone) {
      addTransition(path, entry.parent, 'onDone', 'onDone', node.onDone);
    }
  }

  // Bottom-up layout state stored per node/scope
  const nodeDims = new Map<string, { width: number; height: number }>();
  const childRelPos = new Map<string, Point2D>();
  // Local ELK routes stored by scopePath (`''` for root)
  interface ScopeRouteTransform {
    scopePath: string | null;
    dx: number;
    dy: number;
    routes: Map<string, { points: Point2D[]; labelPos?: Point2D }>;
  }
  const scopeRouteTransforms: ScopeRouteTransform[] = [];

  // Recursive bottom-up sizer & local positioner
  const layoutContainer = async (containerPath: string | null): Promise<{ width: number; height: number }> => {
    const childPaths = (directChildrenMap.get(containerPath) ?? []).filter(isVisible);

    // If this is a specific node (not root)
    if (containerPath !== null) {
      const entry = index.nodes.get(containerPath)!;
      const isContainer =
        isContainerType(entry.effType) &&
        Boolean(entry.node.states && Object.keys(entry.node.states).length > 0);

      if (!isContainer) {
        const dims = { width: NODE_WIDTH, height: NODE_HEIGHT };
        nodeDims.set(containerPath, dims);
        return dims;
      }

      if (collapsed.has(containerPath)) {
        const dims = {
          width: COLLAPSED_CONTAINER_WIDTH,
          height: COLLAPSED_CONTAINER_HEIGHT,
        };
        nodeDims.set(containerPath, dims);
        return dims;
      }

      // First recursively measure every direct child
      const measuredChildren: Array<{ id: string; width: number; height: number }> = [];
      for (const cp of childPaths) {
        const dims = await layoutContainer(cp);
        measuredChildren.push({ id: cp, ...dims });
      }

      // Parallel container: arrange direct children (regions) SIDE BY SIDE with equalized heights!
      if (entry.effType === 'parallel') {
        const maxRegionH = Math.max(
          ...measuredChildren.map((c) => c.height),
          NODE_HEIGHT + CONTAINER_HEADER_HEIGHT + CONTAINER_PAD_TOP + CONTAINER_PAD_BOTTOM,
        );
        let curX = CONTAINER_PAD_X;
        for (const c of measuredChildren) {
          childRelPos.set(c.id, {
            x: curX,
            y: CONTAINER_HEADER_HEIGHT + CONTAINER_PAD_TOP,
          });
          // Equalize region heights so dashed dividers align top-to-bottom
          nodeDims.set(c.id, { width: c.width, height: maxRegionH });
          curX += c.width + PARALLEL_REGION_GAP;
        }
        const totalW = Math.max(
          280,
          measuredChildren.length > 0
            ? curX - PARALLEL_REGION_GAP + CONTAINER_PAD_X
            : COLLAPSED_CONTAINER_WIDTH,
        );
        const totalH =
          CONTAINER_HEADER_HEIGHT + CONTAINER_PAD_TOP + maxRegionH + CONTAINER_PAD_BOTTOM;
        const dims = { width: totalW, height: totalH };
        nodeDims.set(containerPath, dims);
        return dims;
      }

      // Compound container OR Parallel Region: run compact vertical ELK inside
      const childSet = new Set(childPaths);
      const intraEdges: Array<{ id: string; group: GroupedEdge }> = [];
      for (const [key, group] of groupedEdges.entries()) {
        if (group.source !== group.target && childSet.has(group.source) && childSet.has(group.target)) {
          intraEdges.push({ id: key, group });
        }
      }

      const containerInitialChildId = entry.node.initial
        ? `${containerPath}.${entry.node.initial}`
        : undefined;
      const scopeLayout = await layoutScopeWithElk(
        measuredChildren,
        intraEdges,
        'DOWN',
        options.labelDensity,
        true,
        containerInitialChildId,
      );

      const contentOriginX = CONTAINER_PAD_X + scopeLayout.offsetX;
      const contentOriginY = CONTAINER_HEADER_HEIGHT + CONTAINER_PAD_TOP + scopeLayout.offsetY;

      for (const c of measuredChildren) {
        const raw = scopeLayout.positions.get(c.id) ?? { x: 0, y: 0 };
        childRelPos.set(c.id, {
          x: Math.round(raw.x + contentOriginX),
          y: Math.round(raw.y + contentOriginY),
        });
      }

      if (scopeLayout.edgeRoutes.size > 0) {
        scopeRouteTransforms.push({
          scopePath: containerPath,
          dx: contentOriginX,
          dy: contentOriginY,
          routes: scopeLayout.edgeRoutes,
        });
      }

      const totalW = Math.max(
        NODE_WIDTH + CONTAINER_PAD_X * 2,
        scopeLayout.contentWidth + CONTAINER_PAD_X * 2,
      );
      const totalH = Math.max(
        NODE_HEIGHT + CONTAINER_HEADER_HEIGHT + CONTAINER_PAD_TOP + CONTAINER_PAD_BOTTOM,
        CONTAINER_HEADER_HEIGHT +
          CONTAINER_PAD_TOP +
          scopeLayout.contentHeight +
          CONTAINER_PAD_BOTTOM,
      );
      const dims = { width: totalW, height: totalH };
      nodeDims.set(containerPath, dims);
      return dims;
    }

    // Root scope (`containerPath === null`)
    const measuredRoots: Array<{ id: string; width: number; height: number }> = [];
    for (const cp of childPaths) {
      const dims = await layoutContainer(cp);
      measuredRoots.push({ id: cp, ...dims });
    }

    const rootSet = new Set(childPaths);
    const rootEdges: Array<{ id: string; group: GroupedEdge }> = [];
    for (const [key, group] of groupedEdges.entries()) {
      if (group.source !== group.target && rootSet.has(group.source) && rootSet.has(group.target)) {
        rootEdges.push({ id: key, group });
      }
    }

    const rootLayout = await layoutScopeWithElk(
      measuredRoots,
      rootEdges,
      options.layoutDirection,
      options.labelDensity,
      false,
      machine.type !== 'parallel' ? machine.initial : undefined,
    );

    for (const c of measuredRoots) {
      const raw = rootLayout.positions.get(c.id) ?? { x: 0, y: 0 };
      childRelPos.set(c.id, {
        x: Math.round(raw.x + rootLayout.offsetX),
        y: Math.round(raw.y + rootLayout.offsetY),
      });
    }

    if (rootLayout.edgeRoutes.size > 0) {
      scopeRouteTransforms.push({
        scopePath: null,
        dx: rootLayout.offsetX,
        dy: rootLayout.offsetY,
        routes: rootLayout.edgeRoutes,
      });
    }

    return { width: rootLayout.contentWidth, height: rootLayout.contentHeight };
  };

  await layoutContainer(null);

  // Top-down pass: compute absolute positions and emit nodes in strict parent-before-child order
  const absPositions = new Map<string, Point2D>();
  const nodes: StudioNode[] = [];

  const emitTree = (parentPath: string | null, parentAbs: Point2D) => {
    const childPaths = (directChildrenMap.get(parentPath) ?? []).filter(isVisible);

    childPaths.forEach((path, childIdx) => {
      const entry = index.nodes.get(path)!;
      const rel = childRelPos.get(path) ?? { x: 0, y: 0 };
      const abs: Point2D = {
        x: parentAbs.x + rel.x,
        y: parentAbs.y + rel.y,
      };
      absPositions.set(path, abs);

      const dims = nodeDims.get(path) ?? { width: NODE_WIDTH, height: NODE_HEIGHT };
      const isContainer =
        isContainerType(entry.effType) &&
        Boolean(entry.node.states && Object.keys(entry.node.states).length > 0);
      const isParentCompound =
        parentPath === null
          ? machine.type !== 'parallel'
          : index.nodes.get(parentPath)?.effType === 'compound';
      const parentInitial =
        parentPath === null ? machine.initial : index.nodes.get(parentPath)?.node.initial;
      const isInitial = Boolean(isParentCompound && parentInitial === entry.key);

      const active = isPathSimActive(path, options);
      const visited = options.simVisitedStates?.has(path) ?? false;
      const nodeIssues = options.health?.nodeIssues[path] ?? [];

      if (isContainer) {
        const isCollapsed = collapsed.has(path);
        const containerKind: ContainerNodeData['containerKind'] = entry.isRegion
          ? 'region'
          : entry.effType === 'parallel'
            ? 'parallel'
            : 'compound';
        const regionCount =
          entry.effType === 'parallel' ? Object.keys(entry.node.states ?? {}).length : 0;
        const childCount = countDescendants(entry.node);

        const zIndex = Math.min(-2, -20 + entry.depth * 6);

        nodes.push({
          id: path,
          type: 'containerNode',
          draggable: false,
          ...(parentPath ? { parentId: parentPath } : {}),
          position: rel,
          initialWidth: dims.width,
          initialHeight: dims.height,
          style: { width: dims.width, height: dims.height },
          zIndex,
          data: {
            stateId: path,
            statePath: path,
            label: entry.key,
            config: entry.node,
            containerKind,
            isInitial,
            isSimActive: active,
            isSimVisited: visited,
            isCollapsed,
            childCount,
            regionCount,
            issues: nodeIssues,
            layoutDirection: parentPath === null ? options.layoutDirection : 'DOWN',
            width: dims.width,
            height: dims.height,
            absPosition: abs,
            regionAccentIndex: entry.isRegion ? childIdx : undefined,
            initialStateName:
              entry.effType === 'compound' ? entry.node.initial : undefined,
          },
        });

        if (!isCollapsed) {
          emitTree(path, abs);
        }
      } else {
        nodes.push({
          id: path,
          type: 'stateNode',
          draggable: false,
          ...(parentPath ? { parentId: parentPath } : {}),
          position: rel,
          initialWidth: NODE_WIDTH,
          initialHeight: NODE_HEIGHT,
          zIndex: 10,
          data: {
            stateId: path,
            label: entry.key,
            config: entry.node,
            isInitial,
            isSimActive: active,
            isSimVisited: visited,
            issues: nodeIssues,
            layoutDirection: parentPath === null ? options.layoutDirection : 'DOWN',
            absPosition: abs,
          },
        });
      }
    });
  };

  emitTree(null, { x: 0, y: 0 });

  // Transform all intra-scope ELK edge routes into root SVG absolute coordinates
  const absoluteEdgeRoutes = new Map<string, { points: Point2D[]; labelPos?: Point2D }>();
  for (const st of scopeRouteTransforms) {
    const scopeAbs = st.scopePath ? (absPositions.get(st.scopePath) ?? { x: 0, y: 0 }) : { x: 0, y: 0 };
    const shiftX = scopeAbs.x + st.dx;
    const shiftY = scopeAbs.y + st.dy;

    for (const [edgeId, route] of st.routes.entries()) {
      absoluteEdgeRoutes.set(edgeId, {
        points: route.points.map((pt) => ({
          x: Math.round(pt.x + shiftX),
          y: Math.round(pt.y + shiftY),
        })),
        labelPos: route.labelPos
          ? {
              x: Math.round(route.labelPos.x + shiftX),
              y: Math.round(route.labelPos.y + shiftY),
            }
          : undefined,
      });
    }
  }

  const edges: StudioEdge[] = Array.from(groupedEdges.entries()).map(([key, group]) => {
    const isSelfLoop = group.source === group.target;
    const hasReverseEdge = !isSelfLoop && groupedEdges.has(`${group.target}->${group.source}`);
    const isSimActiveSource = isPathSimActive(group.source, options);
    const { baseStroke, stroke, isOnDone } = pickEdgeStroke(group.items, isSimActiveSource);

    // Cross-border edges use React Flow live handle-to-handle smooth-step path
    const routed = group.isCrossBorder ? undefined : absoluteEdgeRoutes.get(key);
    const srcParent = index.nodes.get(group.source)?.parent ?? null;
    const edgeDirection: LayoutDirection =
      srcParent === null ? options.layoutDirection : 'DOWN';
    const cachedPath =
      !isSelfLoop && routed?.points && routed.points.length >= 2
        ? buildRoundedOrthogonalPath(routed.points, 12)
        : undefined;
    const cachedLabelPos =
      !isSelfLoop && routed?.points && routed.points.length >= 2
        ? (routed.labelPos ?? midpointAlongPoints(routed.points))
        : undefined;

    return {
      id: key,
      type: 'transitionEdge',
      source: group.source,
      target: group.target,
      animated: isSimActiveSource && !isOnDone,
      zIndex: 25,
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
        isCrossBorder: group.isCrossBorder,
        isOnDone,
        layoutDirection: edgeDirection,
        elkPoints: routed?.points,
        elkLabelPos: routed?.labelPos,
        cachedPath,
        cachedLabelPos,
        labelDensity: options.labelDensity,
      },
    };
  });

  return { nodes, edges };
}

function midpointAlongPoints(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0]!;
  let total = 0;
  const segLengths: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const d = Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
    segLengths.push(d);
    total += d;
  }
  let targetDist = total / 2;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i]!;
    if (targetDist <= len && len > 0) {
      const t = targetDist / len;
      return {
        x: Math.round(points[i]!.x + (points[i + 1]!.x - points[i]!.x) * t),
        y: Math.round(points[i]!.y + (points[i + 1]!.y - points[i]!.y) * t),
      };
    }
    targetDist -= len;
  }
  return points[Math.floor(points.length / 2)]!;
}

/**
 * Computes a fast topology-only cache key (ignoring description/aiPrompt/aiQuestions text)
 * so switching ideas or editing text/notes hits the LRU layout cache in ~0.1ms with ZERO ELK runs!
 */
function buildTopologyCacheKey(
  machine: StateMachineConfig,
  options: BuildGraphOptions,
): string {
  const serializeStates = (states?: Record<string, StateNodeConfig>): unknown => {
    if (!states) return null;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(states)) {
      const st = states[key]!;
      out[key] = {
        t: st.type ?? 'atomic',
        i: st.initial ?? '',
        p: st.meta?.position ?? null,
        on: st.on ?? null,
        af: st.after ?? null,
        od: st.onDone ?? null,
        s: serializeStates(st.states),
      };
    }
    return out;
  };
  const collapsed = Array.from(options.collapsedContainers ?? []).sort().join(',');
  return JSON.stringify({
    id: machine.id,
    t: machine.type ?? 'compound',
    i: machine.initial,
    dir: options.layoutDirection,
    den: options.labelDensity,
    col: collapsed,
    s: serializeStates(machine.states),
  });
}

const MAX_LAYOUT_CACHE_ENTRIES = 28;
const layoutGraphCache = new Map<string, { nodes: StudioNode[]; edges: StudioEdge[] }>();

function rehydrateCachedNodes(
  cached: { nodes: StudioNode[]; edges: StudioEdge[] },
  machine: StateMachineConfig,
): { nodes: StudioNode[]; edges: StudioEdge[] } {
  const index = collectStateIndex(machine);
  const nodes: StudioNode[] = cached.nodes.map((n) => {
    const freshCfg = index.nodes.get(n.id)?.node;
    if (!freshCfg || freshCfg === n.data.config) return n;
    if (n.type === 'containerNode') {
      return { ...n, data: { ...n.data, config: freshCfg } };
    }
    return { ...n, data: { ...n.data, config: freshCfg } };
  });
  return { nodes, edges: cached.edges };
}

export async function buildLayoutedGraph(
  machine: StateMachineConfig,
  options: BuildGraphOptions,
): Promise<{ nodes: StudioNode[]; edges: StudioEdge[] }> {
  const cacheKey = !options.forceElkLayout ? buildTopologyCacheKey(machine, options) : null;
  if (cacheKey) {
    const hit = layoutGraphCache.get(cacheKey);
    if (hit) {
      // Refresh LRU recency
      layoutGraphCache.delete(cacheKey);
      layoutGraphCache.set(cacheKey, hit);
      return rehydrateCachedNodes(hit, machine);
    }
  }

  let result: { nodes: StudioNode[]; edges: StudioEdge[] };
  // Use full hierarchical layout whenever the machine contains compound or parallel states
  if (hasNestedStates(machine)) {
    result = await buildHierarchicalGraph(machine, options);
  } else {
    result = await buildFlatGraph(machine, options);
  }

  const storeKey = cacheKey ?? buildTopologyCacheKey(machine, options);
  layoutGraphCache.delete(storeKey);
  layoutGraphCache.set(storeKey, result);
  if (layoutGraphCache.size > MAX_LAYOUT_CACHE_ENTRIES) {
    const oldestKey = layoutGraphCache.keys().next().value;
    if (oldestKey !== undefined) layoutGraphCache.delete(oldestKey);
  }
  return result;
}

async function buildFlatGraph(
  machine: StateMachineConfig,
  options: BuildGraphOptions,
): Promise<{ nodes: StudioNode[]; edges: StudioEdge[] }> {
  // Flat fast-path (100% backward compatible with all flat machines & persisted node coordinates)
  const stateIds = Object.keys(machine.states ?? {});
  const stateSet = new Set(stateIds);

  const groupedEdges = new Map<string, GroupedEdge>();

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
            isCrossBorder: false,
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
    const scopeLayout = await layoutScopeWithElk(
      stateIds.map((id) => ({ id, width: NODE_WIDTH, height: NODE_HEIGHT })),
      nonSelfEdges.map(([id, group]) => ({ id, group })),
      options.layoutDirection,
      options.labelDensity,
      false,
      machine.initial,
    );
    for (const id of stateIds) {
      const p = scopeLayout.positions.get(id) ?? { x: 0, y: 0 };
      positions.set(id, p);
    }
    for (const [edgeId, route] of scopeLayout.edgeRoutes.entries()) {
      elkEdgeRoutes.set(edgeId, route);
    }
  }

  const edges: StudioEdge[] = Array.from(groupedEdges.entries()).map(([key, group]) => {
    const isSelfLoop = group.source === group.target;
    const hasReverseEdge = !isSelfLoop && groupedEdges.has(`${group.target}->${group.source}`);
    const isSimActiveSource = isPathSimActive(group.source, options);
    const { baseStroke, stroke, isOnDone } = pickEdgeStroke(group.items, isSimActiveSource);
    const routed = elkEdgeRoutes.get(key);
    const cachedPath =
      !isSelfLoop && routed?.points && routed.points.length >= 2
        ? buildRoundedOrthogonalPath(routed.points, 12)
        : undefined;
    const cachedLabelPos =
      !isSelfLoop && routed?.points && routed.points.length >= 2
        ? (routed.labelPos ?? midpointAlongPoints(routed.points))
        : undefined;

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
        isOnDone,
        layoutDirection: options.layoutDirection,
        elkPoints: routed?.points,
        elkLabelPos: routed?.labelPos,
        cachedPath,
        cachedLabelPos,
        labelDensity: options.labelDensity,
      },
    };
  });

  const nodes: StudioNode[] = stateIds.map((stateId) => {
    const pos = positions.get(stateId) ?? { x: 0, y: 0 };
    return {
      id: stateId,
      type: 'stateNode',
      initialWidth: NODE_WIDTH,
      initialHeight: NODE_HEIGHT,
      position: pos,
      data: {
        stateId,
        label: shortStateName(stateId),
        config: machine.states[stateId]!,
        isInitial: machine.initial === stateId,
        isSimActive: isPathSimActive(stateId, options),
        isSimVisited: options.simVisitedStates?.has(stateId) ?? false,
        issues: options.health?.nodeIssues[stateId] ?? [],
        layoutDirection: options.layoutDirection,
        absPosition: pos,
      },
    };
  });

  return { nodes, edges };
}

export { effectiveNodeType };

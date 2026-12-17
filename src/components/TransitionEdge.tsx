import { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getSmoothStepPath,
  type EdgeProps,
} from '@xyflow/react';
import { Pencil } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import {
  buildRoundedOrthogonalPath,
  NODE_HEIGHT,
  NODE_WIDTH,
  type Point2D,
  type StudioEdge,
} from '../lib/layout';

function midpointAlongPolyline(points: Point2D[]): Point2D {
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
        x: points[i]!.x + (points[i + 1]!.x - points[i]!.x) * t,
        y: points[i]!.y + (points[i + 1]!.y - points[i]!.y) * t,
      };
    }
    targetDist -= len;
  }
  return points[Math.floor(points.length / 2)]!;
}

/**
 * High-legibility custom edge renderer:
 * 1. Uses ELK's exact collision-free orthogonal `startPoint -> bendPoints -> endPoint` rounded path
 *    and ELK's collision-free `(labelX, labelY)` when available.
 * 2. Renders parallel transitions between the same (source -> target) as ONE cleanly stacked
 *    multi-row badge pill (zero label-on-label collisions).
 * 3. Renders self-loops cleanly outside the right side of the node.
 * 4. Smoothly falls back to React Flow smooth-step path when the user manually drags nodes.
 */
function areEdgePropsEqual(
  prev: Readonly<EdgeProps<StudioEdge>>,
  next: Readonly<EdgeProps<StudioEdge>>,
): boolean {
  if (
    prev.id !== next.id ||
    prev.selected !== next.selected ||
    prev.markerEnd !== next.markerEnd ||
    prev.sourceX !== next.sourceX ||
    prev.sourceY !== next.sourceY ||
    prev.targetX !== next.targetX ||
    prev.targetY !== next.targetY ||
    prev.sourcePosition !== next.sourcePosition ||
    prev.targetPosition !== next.targetPosition
  ) {
    return false;
  }
  const pd = prev.data;
  const nd = next.data;
  if (pd === nd) return true;
  if (!pd || !nd) return false;
  return (
    pd.stroke === nd.stroke &&
    pd.isSimActiveSource === nd.isSimActiveSource &&
    pd.isHighlighted === nd.isHighlighted &&
    pd.isDimmed === nd.isDimmed &&
    pd.isSimulateMode === nd.isSimulateMode &&
    pd.isOnDone === nd.isOnDone &&
    pd.isSelfLoop === nd.isSelfLoop &&
    pd.hasReverseEdge === nd.hasReverseEdge &&
    pd.layoutDirection === nd.layoutDirection &&
    pd.labelDensity === nd.labelDensity &&
    pd.cachedPath === nd.cachedPath &&
    pd.cachedLabelPos === nd.cachedLabelPos &&
    pd.elkPoints === nd.elkPoints &&
    pd.elkLabelPos === nd.elkLabelPos &&
    pd.items === nd.items
  );
}

export const TransitionEdge = memo(function TransitionEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  selected,
  data,
}: EdgeProps<StudioEdge>) {
  const { t } = useI18n();
  const stroke = data?.stroke ?? '#38bdf8';
  const items = data?.items ?? [];
  const isSelfLoop = Boolean(data?.isSelfLoop);
  const hasReverseEdge = Boolean(data?.hasReverseEdge);
  const isSimActiveSource = Boolean(data?.isSimActiveSource);
  const layoutDirection = data?.layoutDirection ?? 'DOWN';
  const elkPoints = data?.elkPoints;
  const elkLabelPos = data?.elkLabelPos;
  const labelDensity = data?.labelDensity ?? 'full';
  const isHighlighted = Boolean(data?.isHighlighted);
  const isDimmed = Boolean(data?.isDimmed);
  const isSimulateMode = Boolean(data?.isSimulateMode);
  const isOnDone = Boolean(data?.isOnDone);
  const onRequestEditEdge = data?.onRequestEditEdge;

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;

  if (isSelfLoop) {
    // Draw a compact side-loop right outside the node edge
    if (layoutDirection === 'DOWN') {
      const rightEdgeX = sourceX + NODE_WIDTH / 2;
      const topY = sourceY - NODE_HEIGHT + 16;
      const botY = sourceY - 16;
      const loopOutX = rightEdgeX + 44;
      edgePath = `M ${rightEdgeX} ${botY} C ${loopOutX} ${botY}, ${loopOutX} ${topY}, ${rightEdgeX} ${topY}`;
      labelX = loopOutX + 46;
      labelY = (topY + botY) / 2;
    } else {
      const topEdgeY = sourceY - NODE_HEIGHT / 2;
      const leftX = sourceX - NODE_WIDTH + 28;
      const rightX = sourceX - 28;
      const loopTopY = topEdgeY - 46;
      edgePath = `M ${rightX} ${topEdgeY} C ${rightX + 16} ${loopTopY}, ${leftX - 16} ${loopTopY}, ${leftX} ${topEdgeY}`;
      labelX = (leftX + rightX) / 2;
      labelY = loopTopY - 10;
    }
  } else if (data?.cachedPath) {
    edgePath = data.cachedPath;
    if (data.cachedLabelPos) {
      labelX = data.cachedLabelPos.x;
      labelY = data.cachedLabelPos.y;
    } else if (elkPoints && elkPoints.length >= 2) {
      const pos = elkLabelPos ?? midpointAlongPolyline(elkPoints);
      labelX = pos.x;
      labelY = pos.y;
    }
  } else if (elkPoints && elkPoints.length >= 2) {
    edgePath = buildRoundedOrthogonalPath(elkPoints, 12);
    const pos = elkLabelPos ?? midpointAlongPolyline(elkPoints);
    labelX = pos.x;
    labelY = pos.y;
  } else {
    // Manual-dragged fallback: clean smoothstep with offset when bidirectional
    const offset = hasReverseEdge ? 38 : 24;
    const [path, lx, ly] = getSmoothStepPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
      sourcePosition,
      targetPosition,
      borderRadius: 12,
      offset,
    });
    edgePath = path;
    if (hasReverseEdge) {
      const dx = targetX - sourceX;
      const dy = targetY - sourceY;
      const len = Math.hypot(dx, dy) || 1;
      labelX = lx + (-dy / len) * 20;
      labelY = ly + (dx / len) * 20;
    } else {
      labelX = lx;
      labelY = ly;
    }
  }

  const showLabel =
    items.length > 0 &&
    (labelDensity !== 'focus' || selected || isHighlighted || isSimActiveSource);

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: selected || isHighlighted ? 2.8 : isSimActiveSource ? 2.4 : isOnDone ? 2.1 : 1.75,
          strokeDasharray: isOnDone ? '6 4' : undefined,
          opacity: isDimmed ? 0.16 : selected || isHighlighted || isSimActiveSource ? 1 : 0.85,
          transition: 'opacity 150ms ease, stroke-width 150ms ease',
        }}
      />
      {showLabel && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${Math.round(labelX)}px, ${Math.round(labelY)}px)`,
              pointerEvents: 'all',
              opacity: isDimmed ? 0.14 : 1,
              transition: 'opacity 150ms ease',
            }}
            title={items.map((i) => i.label).join('\n')}
            className={`group nodrag nopan flex max-w-[236px] cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 shadow-sm transition-colors ${
              selected || isHighlighted
                ? 'z-40 border-cyan-500 bg-cyan-50 text-cyan-900 dark:bg-cyan-950 dark:text-cyan-100'
                : isSimActiveSource
                  ? 'z-20 border-emerald-500/60 bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100'
                  : 'z-10 border-slate-200 bg-white text-slate-700 hover:border-cyan-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-cyan-500/70'
            }`}
          >
            <div className="flex min-w-0 flex-col gap-0.5">
              {items.map((item, idx) => {
                const dotColor =
                  item.tone === 'done'
                    ? 'bg-violet-500'
                    : item.tone === 'error'
                      ? 'bg-rose-500'
                      : item.tone === 'timeout'
                        ? 'bg-amber-500'
                        : 'bg-sky-500';
                const showGuardText =
                  Boolean(item.guard) && (labelDensity === 'full' || selected || isHighlighted);
                return (
                  <div
                    key={`${item.kind}-${item.event}-${item.branchIndex}-${idx}`}
                    className="flex items-center gap-1.5 font-mono text-[11px] leading-snug"
                  >
                    <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                    <span className="truncate font-semibold">
                      {item.kind === 'onDone'
                        ? '⚡ onDone'
                        : item.kind === 'after'
                          ? `⏱ ${item.event}ms`
                          : item.event}
                    </span>
                    {showGuardText && (
                      <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.2 text-[9.5px] font-medium text-amber-700 dark:text-amber-300">
                        {item.guard}
                      </span>
                    )}
                    {!showGuardText && item.guard && (
                      <span
                        title={`guard: ${item.guard}`}
                        className="shrink-0 rounded bg-amber-500/15 px-1 text-[9.5px] font-semibold text-amber-600 dark:text-amber-400"
                      >
                        G
                      </span>
                    )}
                  </div>
                );
              })}
            </div>

            {!isSimulateMode && onRequestEditEdge && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onRequestEditEdge(id);
                }}
                onMouseDown={(e) => e.stopPropagation()}
                title={t.edgeEditBtnTooltip}
                className={`nodrag nopan flex h-5 w-5 shrink-0 items-center justify-center rounded border border-transparent text-slate-500 transition hover:border-cyan-500/40 hover:bg-cyan-500/15 hover:text-cyan-700 dark:text-slate-300 dark:hover:bg-cyan-500/20 dark:hover:text-cyan-300 ${
                  selected || isHighlighted ? 'opacity-100' : 'hidden group-hover:flex'
                }`}
              >
                <Pencil className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}, areEdgePropsEqual);

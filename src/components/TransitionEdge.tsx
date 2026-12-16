import { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
} from '@xyflow/react';
import type { StudioEdge } from '../lib/layout';

/**
 * Custom edge renderer that cleanly separates:
 * 1. Self-loops (`source === target`): smooth top-loop cubic bezier arc above the node
 * 2. Parallel & bidirectional edges: perpendicular quadratic bezier offset so arrows & labels never collide
 * 3. Standard single edges: crisp smooth bezier path with high-contrast label pill
 */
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
  const stroke = data?.stroke ?? '#38bdf8';
  const label = data?.label ?? '';
  const isSelfLoop = Boolean(data?.isSelfLoop);
  const parallelIndex = data?.parallelIndex ?? 0;
  const parallelCount = data?.parallelCount ?? 1;
  const hasReverseEdge = Boolean(data?.hasReverseEdge);
  const isSimActiveSource = Boolean(data?.isSimActiveSource);

  let edgePath = '';
  let labelX = (sourceX + targetX) / 2;
  let labelY = (sourceY + targetY) / 2;

  if (isSelfLoop) {
    // Arc cleanly over the top of the node so self-loop arrows & labels never overlap node content
    const loopLift = 72 + parallelIndex * 28;
    const spreadX = 36 + parallelIndex * 10;
    const x1 = sourceX;
    const y1 = sourceY - 10;
    const x2 = targetX;
    const y2 = targetY - 10;
    const midX = (x1 + x2) / 2;
    const topY = Math.min(y1, y2) - loopLift;

    edgePath = `M ${x1} ${y1} C ${x1 + spreadX} ${topY}, ${x2 - spreadX} ${topY}, ${x2} ${y2}`;
    labelX = midX;
    labelY = topY + 14;
  } else if (parallelCount > 1 || hasReverseEdge) {
    // Compute perpendicular offset vector so bidirectional (A->B / B->A) and parallel edges stay distinct
    const dx = targetX - sourceX;
    const dy = targetY - sourceY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;

    const centeredIdx = parallelIndex - (parallelCount - 1) / 2;
    const baseBias = hasReverseEdge ? 34 : 0;
    const offset = baseBias + centeredIdx * 36;

    const ctrlX = (sourceX + targetX) / 2 + nx * offset;
    const ctrlY = (sourceY + targetY) / 2 + ny * offset;

    edgePath = `M ${sourceX} ${sourceY} Q ${ctrlX} ${ctrlY} ${targetX} ${targetY}`;
    // Point on quadratic bezier at t = 0.5
    labelX = 0.25 * sourceX + 0.5 * ctrlX + 0.25 * targetX;
    labelY = 0.25 * sourceY + 0.5 * ctrlY + 0.25 * targetY;
  } else {
    const [path, lx, ly] = getBezierPath({
      sourceX,
      sourceY,
      sourcePosition,
      targetX,
      targetY,
      targetPosition,
      curvature: 0.28,
    });
    edgePath = path;
    labelX = lx;
    labelY = ly;
  }

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke,
          strokeWidth: selected ? 3 : isSimActiveSource ? 2.5 : 1.9,
          opacity: selected || isSimActiveSource ? 1 : 0.88,
        }}
      />
      {label && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: 'absolute',
              transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)`,
              pointerEvents: 'all',
            }}
            className={`nodrag nopan cursor-pointer rounded-md border px-2 py-0.5 font-mono text-[10.5px] font-medium shadow-sm transition-colors ${
              selected
                ? 'border-cyan-500 bg-cyan-50 text-cyan-800 dark:bg-cyan-950 dark:text-cyan-200'
                : isSimActiveSource
                  ? 'border-emerald-500/60 bg-emerald-50/95 text-emerald-800 dark:bg-emerald-950/95 dark:text-emerald-200'
                  : 'border-slate-200 bg-white/95 text-slate-700 hover:border-slate-300 dark:border-slate-700/80 dark:bg-slate-900/95 dark:text-slate-200 dark:hover:border-slate-600'
            }`}
          >
            {label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

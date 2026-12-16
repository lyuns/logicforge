import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AlertCircle, AlertTriangle, CheckCircle2, Play, Zap } from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { StudioNode } from '../lib/layout';

export const StateNode = memo(function StateNode({
  data,
  selected,
}: NodeProps<StudioNode>) {
  const { t } = useI18n();
  const {
    stateId,
    config,
    isInitial,
    isSimActive,
    isSimVisited,
    issues,
    layoutDirection,
    isDimmed,
  } = data;
  const isFinal = config.type === 'final';
  const isAsync = Boolean(config.meta?.isAsync);
  const isDown = layoutDirection === 'DOWN';

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = !hasError && issues.some((i) => i.severity === 'warning');

  const borderClass = isSimActive
    ? 'border-emerald-500 ring-2 ring-emerald-500/35 sim-active-node'
    : hasError
      ? 'border-rose-500 ring-2 ring-rose-500/25'
      : hasWarning
        ? 'border-amber-500 ring-2 ring-amber-500/20'
        : selected
          ? 'border-cyan-500 ring-2 ring-cyan-500/25'
          : isSimVisited
            ? 'border-emerald-500/50'
            : 'border-slate-200 dark:border-slate-700/90 hover:border-slate-300 dark:hover:border-slate-600';

  const bgClass = isSimActive
    ? 'bg-emerald-50/95 dark:bg-emerald-950/85'
    : hasError
      ? 'bg-rose-50/95 dark:bg-rose-950/60'
      : isFinal
        ? 'bg-slate-50/95 dark:bg-slate-900/95'
        : 'bg-white/95 dark:bg-slate-900/95';

  return (
    <div
      title={config.description || stateId}
      className={`relative flex h-[76px] w-[204px] flex-col justify-center overflow-hidden rounded-xl border px-3 py-2 shadow-sm transition-all duration-150 ${borderClass} ${bgClass} ${
        isDimmed ? 'opacity-30' : 'opacity-100'
      }`}
    >
      <Handle
        type="target"
        position={isDown ? Position.Top : Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-cyan-500"
      />

      {/* Top row: crisp bold state name + compact semantic badge */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {isInitial && (
            <span
              title="初始状态 (Initial)"
              className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-400"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
            </span>
          )}
          <span className="truncate font-mono text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {stateId}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isAsync && (
            <span
              title="异步状态 (meta.isAsync: true)"
              className="inline-flex items-center gap-0.5 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-300"
            >
              <Zap className="h-2.5 w-2.5" />
              async
            </span>
          )}
          {isFinal && (
            <span
              title="终态 (type: final)"
              className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
            >
              <CheckCircle2 className="h-2.5 w-2.5" />
              final
            </span>
          )}
        </div>
      </div>

      {/* Bottom row: health warning OR active sim badge OR crisp 1-line description */}
      {issues.length > 0 ? (
        <div
          className={`mt-1.5 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium ${
            hasError
              ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300'
              : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
          }`}
        >
          {hasError ? (
            <AlertCircle className="h-3 w-3 shrink-0" />
          ) : (
            <AlertTriangle className="h-3 w-3 shrink-0" />
          )}
          <span className="truncate">{issues[0]?.message}</span>
          {issues.length > 1 && (
            <span className="ml-auto shrink-0 rounded bg-black/10 px-1 dark:bg-white/10">
              +{issues.length - 1}
            </span>
          )}
        </div>
      ) : isSimActive ? (
        <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
          <span className="h-2 w-2 rounded-full bg-emerald-500" />
          {t.nodeSimActiveBadge}
        </div>
      ) : (
        <p className="mt-1 truncate text-[11.5px] text-slate-500 dark:text-slate-400">
          {config.description || (isFinal ? t.nodeFinalFallback : t.nodeAtomicFallback)}
        </p>
      )}

      <Handle
        type="source"
        position={isDown ? Position.Bottom : Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-indigo-500"
      />
    </div>
  );
});

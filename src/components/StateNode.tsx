import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Gauge,
  Pencil,
  Play,
  Sparkles,
  Zap,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { formatCapacity } from '../lib/stateTree';
import type { StudioLeafNode } from '../lib/layout';

function areStateNodePropsEqual(
  prev: Readonly<NodeProps<StudioLeafNode>>,
  next: Readonly<NodeProps<StudioLeafNode>>,
): boolean {
  if (prev.selected !== next.selected || prev.id !== next.id) return false;
  const pd = prev.data;
  const nd = next.data;
  if (pd === nd) return true;
  return (
    pd.stateId === nd.stateId &&
    pd.label === nd.label &&
    pd.config === nd.config &&
    pd.isInitial === nd.isInitial &&
    pd.isSimActive === nd.isSimActive &&
    pd.isSimVisited === nd.isSimVisited &&
    pd.layoutDirection === nd.layoutDirection &&
    pd.isDimmed === nd.isDimmed &&
    pd.isSimulateMode === nd.isSimulateMode &&
    pd.issues.length === nd.issues.length &&
    (pd.issues.length === 0 || pd.issues === nd.issues)
  );
}

export const StateNode = memo(function StateNode({
  data,
  selected,
}: NodeProps<StudioLeafNode>) {
  const { t } = useI18n();
  const {
    stateId,
    label,
    config,
    isInitial,
    isSimActive,
    isSimVisited,
    issues,
    layoutDirection,
    isDimmed,
    isSimulateMode,
    onRequestEdit,
    onStartSimFrom,
  } = data;

  const displayName = label || stateId;
  const capacityText = formatCapacity(config.meta?.capacity);

  const isFinal = config.type === 'final';
  const isAsync = Boolean(config.meta?.isAsync);
  const isDown = layoutDirection === 'DOWN';

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = !hasError && issues.some((i) => i.severity === 'warning');
  const hasPrompt = Boolean(config.meta?.aiPrompt?.trim());
  const qaCount = config.meta?.aiQuestions?.length ?? 0;
  const hasPendingQa = Boolean(config.meta?.aiQuestions?.some((q) => q.status === 'pending'));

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
      className={`group relative h-[82px] w-[216px] transition-opacity duration-150 ${
        isDimmed ? 'opacity-30' : 'opacity-100'
      }`}
    >
      {/* High-visibility Statechart Entry Marker (`▶ START / 起点`) so every flat machine & parallel region's starting node is unmistakable even when zoomed out */}
      {isInitial && (
        <div
          title={t.nodeStartBadge}
          className={`pointer-events-none absolute -top-3 left-2.5 z-10 inline-flex items-center gap-1 rounded-full border px-2 py-0.2 font-mono text-[9.5px] font-bold uppercase tracking-wide shadow-xs ${
            isSimActive
              ? 'border-emerald-400 bg-emerald-600 text-white dark:border-emerald-400/80 dark:bg-emerald-500 dark:text-slate-950'
              : 'border-cyan-400/70 bg-cyan-500 text-white dark:border-cyan-400/70 dark:bg-cyan-500 dark:text-slate-950'
          }`}
        >
          <Play className="h-2.5 w-2.5 fill-current" />
          <span>{t.nodeStartBadge}</span>
        </div>
      )}

      {/* Floating quick actions anchored to node top-right corner (Simulate Here works in BOTH Design & Simulate modes!) */}
      {(onStartSimFrom || (!isSimulateMode && onRequestEdit)) && (
        <div
          className={`nodrag nopan absolute -right-2 -top-2.5 z-20 flex items-center gap-1 transition-all ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {onStartSimFrom && (!isSimulateMode || !isSimActive) && (
            <button
              type="button"
              data-testid="node-sim-here-btn"
              onClick={(e) => {
                e.stopPropagation();
                onStartSimFrom(stateId);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title={t.simFromSelectedTooltip}
              className="flex h-6 items-center gap-0.5 rounded-full border border-emerald-500/70 bg-emerald-600 px-2 text-[10px] font-semibold text-white shadow-md transition hover:scale-105 hover:bg-emerald-500"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              <span>{t.simFromSelectedBtn}</span>
            </button>
          )}
          {!isSimulateMode && onRequestEdit && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRequestEdit(stateId);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title={t.nodeEditBtnTooltip}
              className="flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-md transition hover:scale-105 hover:border-cyan-500 hover:bg-cyan-50 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-cyan-400 dark:hover:bg-cyan-950 dark:hover:text-cyan-300"
            >
              <Pencil className="h-3 w-3" />
            </button>
          )}
        </div>
      )}

      <Handle
        type="target"
        position={isDown ? Position.Top : Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-cyan-500"
      />

      <div
        className={`flex h-full w-full flex-col justify-between overflow-hidden rounded-xl border shadow-sm transition-colors duration-150 ${borderClass} ${bgClass}`}
      >
        {/* Main state card body */}
        <div className="px-3 pt-2 pb-1">
        {/* Top row: crisp bold state name + compact semantic badge */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            {isInitial && (
              <span
                title="Initial State"
                className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-cyan-500/15 text-cyan-600 dark:text-cyan-400"
              >
                <Play className="h-2.5 w-2.5 fill-current" />
              </span>
            )}
            <span className="truncate font-mono text-[13.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
              {displayName}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {capacityText && (
              <span
                title={`Capacity limit: ${capacityText}`}
                className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1 py-0.5 font-mono text-[9.5px] font-semibold text-amber-800 dark:text-amber-300"
              >
                <Gauge className="h-2.5 w-2.5" />
                {capacityText}
              </span>
            )}
            {hasPrompt && (
              <span
                title={config.meta?.aiPrompt}
                className="inline-flex h-4 w-4 items-center justify-center rounded bg-violet-500/15 text-violet-600 dark:text-violet-300"
              >
                <Sparkles className="h-2.5 w-2.5" />
              </span>
            )}
            {qaCount > 0 && (
              <span
                title={`AI Q&A (${qaCount})`}
                className={`inline-flex items-center rounded px-1 py-0.5 font-mono text-[9.5px] font-bold ${
                  hasPendingQa
                    ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/18 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                Q{qaCount}
              </span>
            )}
            {isAsync && (
              <span
                title="Async State (meta.isAsync: true)"
                className="inline-flex items-center gap-0.5 rounded bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-600 dark:text-violet-300"
              >
                <Zap className="h-2.5 w-2.5" />
                async
              </span>
            )}
            {isFinal && (
              <span
                title="Final State (type: final)"
                className="inline-flex items-center gap-0.5 rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 className="h-2.5 w-2.5" />
                final
              </span>
            )}
          </div>
        </div>

        {/* Middle row: health warning OR crisp 2-line business description + key metadata (glowing emerald border already signals active state) */}
        {issues.length > 0 ? (
          <div
            className={`mt-1.5 flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-medium ${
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
        ) : (
          <p
            className={`mt-1 line-clamp-2 text-[11px] leading-snug ${
              isSimActive
                ? 'font-medium text-emerald-950 dark:text-emerald-100'
                : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            {config.description || (isFinal ? t.nodeFinalFallback : t.nodeAtomicFallback)}
          </p>
        )}
      </div>
      </div>

      <Handle
        type="source"
        position={isDown ? Position.Bottom : Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-indigo-500"
      />
    </div>
  );
}, areStateNodePropsEqual);

import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Columns2,
  Gauge,
  Layers,
  Pencil,
  Play,
  Sparkles,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import { formatCapacity } from '../lib/stateTree';
import type { StudioContainerNode } from '../lib/layout';

const REGION_DOT_COLORS = [
  'bg-sky-500',
  'bg-violet-500',
  'bg-amber-500',
  'bg-teal-500',
  'bg-rose-500',
  'bg-indigo-500',
];

function areContainerNodePropsEqual(
  prev: Readonly<NodeProps<StudioContainerNode>>,
  next: Readonly<NodeProps<StudioContainerNode>>,
): boolean {
  if (prev.selected !== next.selected || prev.id !== next.id) return false;
  const pd = prev.data;
  const nd = next.data;
  if (pd === nd) return true;
  return (
    pd.statePath === nd.statePath &&
    pd.label === nd.label &&
    pd.config === nd.config &&
    pd.containerKind === nd.containerKind &&
    pd.isInitial === nd.isInitial &&
    pd.isSimActive === nd.isSimActive &&
    pd.isSimVisited === nd.isSimVisited &&
    pd.isCollapsed === nd.isCollapsed &&
    pd.isRegionDone === nd.isRegionDone &&
    pd.childCount === nd.childCount &&
    pd.regionCount === nd.regionCount &&
    pd.width === nd.width &&
    pd.height === nd.height &&
    pd.layoutDirection === nd.layoutDirection &&
    pd.isDimmed === nd.isDimmed &&
    pd.isSimulateMode === nd.isSimulateMode &&
    pd.issues.length === nd.issues.length &&
    (pd.issues.length === 0 || pd.issues === nd.issues)
  );
}

export const ContainerNode = memo(function ContainerNode({
  data,
  selected,
}: NodeProps<StudioContainerNode>) {
  const { t } = useI18n();
  const {
    statePath,
    label,
    config,
    containerKind,
    isInitial,
    isSimActive,
    isSimVisited,
    isCollapsed,
    childCount,
    regionCount,
    issues,
    layoutDirection,
    width,
    height,
    regionAccentIndex,
    initialStateName,
    isRegionDone,
    isDimmed,
    isSimulateMode,
    onToggleCollapse,
    onRequestEdit,
    onStartSimFrom,
  } = data;

  const isDown = layoutDirection === 'DOWN';
  const isParallel = containerKind === 'parallel';
  const isRegion = containerKind === 'region';
  const capacityText = formatCapacity(config.meta?.capacity);
  const hasPrompt = Boolean(config.meta?.aiPrompt?.trim());
  const qaCount = config.meta?.aiQuestions?.length ?? 0;
  const hasPendingQa = Boolean(config.meta?.aiQuestions?.some((q) => q.status === 'pending'));
  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = !hasError && issues.some((i) => i.severity === 'warning');

  const borderStyle = isRegion ? 'border-dashed' : 'border-solid';

  const frameClass = isSimActive
    ? isRegion
      ? 'border-emerald-500/75 bg-emerald-500/[0.04] dark:bg-emerald-950/25'
      : 'border-emerald-500 ring-2 ring-emerald-500/25 bg-emerald-500/[0.04] dark:bg-emerald-950/20'
    : hasError
      ? 'border-rose-500/80 bg-rose-500/[0.04] dark:bg-rose-950/25'
      : hasWarning
        ? 'border-amber-500/75 bg-amber-500/[0.04] dark:bg-amber-950/20'
        : selected
          ? 'border-cyan-500 ring-2 ring-cyan-500/20 bg-cyan-500/[0.04] dark:bg-cyan-950/20'
          : isParallel
            ? 'border-indigo-400/70 bg-indigo-50/45 dark:border-indigo-500/45 dark:bg-indigo-950/20'
            : isRegion
              ? 'border-slate-300/90 bg-white/55 dark:border-slate-700/90 dark:bg-slate-900/45'
              : isSimVisited
                ? 'border-emerald-500/45 bg-slate-50/60 dark:bg-slate-900/45'
                : 'border-slate-300 bg-slate-100/55 dark:border-slate-700 dark:bg-slate-900/45';

  const headerBg = isSimActive
    ? 'border-emerald-500/30 bg-emerald-500/10 dark:bg-emerald-950/55'
    : isParallel
      ? 'border-indigo-300/60 bg-indigo-100/70 dark:border-indigo-500/30 dark:bg-indigo-950/55'
      : isRegion
        ? 'border-slate-200/80 bg-slate-100/80 dark:border-slate-800 dark:bg-slate-900/80'
        : 'border-slate-200/90 bg-slate-100/90 dark:border-slate-800 dark:bg-slate-900/85';

  const regionDotColor =
    REGION_DOT_COLORS[(regionAccentIndex ?? 0) % REGION_DOT_COLORS.length]!;

  return (
    <div
      style={{ width, height }}
      title={config.description || statePath}
      className={`group relative cursor-grab rounded-2xl border-[1.5px] active:cursor-grabbing ${borderStyle} transition-opacity duration-150 ${frameClass} ${
        isDimmed ? 'opacity-30' : 'opacity-100'
      }`}
    >
      {/* Floating quick actions anchored to container top-right corner */}
      {(onStartSimFrom || (!isSimulateMode && onRequestEdit)) && (
        <div
          className={`nodrag nopan absolute -right-2 -top-2.5 z-30 flex items-center gap-1 transition-all ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {onStartSimFrom && (!isSimulateMode || !isSimActive) && (
            <button
              type="button"
              data-testid="node-sim-here-btn"
              onClick={(e) => {
                e.stopPropagation();
                onStartSimFrom(statePath);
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
                onRequestEdit(statePath);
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

      {/* Container Header Bar */}
      <div
        className={`flex h-[36px] items-center justify-between gap-2 rounded-t-[14px] border-b px-3 ${
          isCollapsed ? 'rounded-b-none' : ''
        } ${headerBg}`}
      >
        <div className="flex min-w-0 items-center gap-1.5">
          {!isRegion && onToggleCollapse && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCollapse(statePath);
              }}
              onMouseDown={(e) => e.stopPropagation()}
              title={isCollapsed ? t.containerExpandTooltip : t.containerCollapseTooltip}
              className="nodrag nopan flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-500 transition hover:bg-black/10 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white"
            >
              {isCollapsed ? (
                <ChevronRight className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          )}

          {isInitial && !isRegion && (
            <span
              title={t.nodeStartBadge}
              className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-cyan-500 px-1.5 py-0.2 font-mono text-[9.5px] font-bold uppercase text-white dark:bg-cyan-500 dark:text-slate-950"
            >
              <Play className="h-2.5 w-2.5 fill-current" />
              {t.nodeStartBadge}
            </span>
          )}

          {isParallel ? (
            <Columns2 className="h-3.5 w-3.5 shrink-0 text-indigo-600 dark:text-indigo-400" />
          ) : isRegion ? (
            <span className={`h-2 w-2 shrink-0 rounded-full ${regionDotColor}`} />
          ) : (
            <Layers className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-400" />
          )}

          <span className="truncate font-mono text-[12.5px] font-bold tracking-tight text-slate-900 dark:text-slate-100">
            {label}
          </span>

          {isRegion && initialStateName && (
            <span
              title={`${t.nodeStartBadge}: ${initialStateName}`}
              className="inline-flex shrink-0 items-center gap-0.5 rounded bg-cyan-500/15 px-1.5 py-0.2 font-mono text-[9.5px] font-semibold text-cyan-700 dark:text-cyan-300"
            >
              <Play className="h-2 w-2 fill-current" />
              {initialStateName}
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {isRegion && isRegionDone && (
            <span className="inline-flex items-center gap-0.5 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="h-2.5 w-2.5" />
              DONE
            </span>
          )}
          {capacityText && (
            <span
              title={`Capacity limit: ${capacityText}`}
              className="inline-flex items-center gap-0.5 rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-amber-800 dark:text-amber-300"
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

          {isParallel && (
            <span className="rounded bg-indigo-500/18 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-indigo-700 dark:text-indigo-300">
              parallel
            </span>
          )}
          {!isParallel && !isRegion && (
            <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase text-cyan-700 dark:text-cyan-300">
              compound
            </span>
          )}
          {isRegion && (
            <span className="rounded bg-slate-200/90 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              region
            </span>
          )}
        </div>
      </div>

      {/* Collapsed compact summary OR container-level health alert */}
      {isCollapsed ? (
        <div className="flex flex-col justify-center gap-1 px-3 py-2">
          <div className="truncate text-[11px] text-slate-600 dark:text-slate-300">
            {config.description ||
              (isParallel
                ? t.containerParallelSummary(regionCount, childCount)
                : t.containerCompoundSummary(childCount))}
          </div>
          <div className="flex items-center justify-between text-[10px] text-slate-400">
            <span className="font-mono">
              {isParallel
                ? `${regionCount} regions · ${childCount} states`
                : `${childCount} states`}
            </span>
            {onToggleCollapse && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleCollapse(statePath);
                }}
                onMouseDown={(e) => e.stopPropagation()}
                className="nodrag nopan font-semibold text-cyan-600 hover:underline dark:text-cyan-400"
              >
                {t.dockExpand}
              </button>
            )}
          </div>
        </div>
      ) : (
        issues.length > 0 && (
          <div
            className={`mx-2.5 mt-1.5 flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium ${
              hasError
                ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
            }`}
          >
            {hasError ? (
              <AlertCircle className="h-3 w-3 shrink-0" />
            ) : (
              <AlertTriangle className="h-3 w-3 shrink-0" />
            )}
            <span className="truncate">{issues[0]?.message}</span>
          </div>
        )
      )}

      <Handle
        type="source"
        position={isDown ? Position.Bottom : Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-indigo-500"
      />
    </div>
  );
}, areContainerNodePropsEqual);

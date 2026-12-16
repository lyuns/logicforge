import { memo, useEffect, useState } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AlertCircle, AlertTriangle, CheckCircle2, Pencil, Play, Sparkles, Zap } from 'lucide-react';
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
    isSimulateMode,
    onUpdateAiPrompt,
    onRequestEdit,
  } = data;

  const savedPrompt = config.meta?.aiPrompt ?? '';
  const [promptDraft, setPromptDraft] = useState(savedPrompt);

  useEffect(() => {
    setPromptDraft(savedPrompt);
  }, [savedPrompt]);

  const commitPrompt = () => {
    const trimmed = promptDraft.trim();
    if (trimmed !== savedPrompt.trim()) {
      onUpdateAiPrompt?.(stateId, trimmed);
    }
  };

  const isFinal = config.type === 'final';
  const isAsync = Boolean(config.meta?.isAsync);
  const isDown = layoutDirection === 'DOWN';

  const hasError = issues.some((i) => i.severity === 'error');
  const hasWarning = !hasError && issues.some((i) => i.severity === 'warning');
  const hasPrompt = promptDraft.trim().length > 0;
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
      className={`group relative h-[104px] w-[216px] transition-opacity duration-150 ${
        isDimmed ? 'opacity-30' : 'opacity-100'
      }`}
    >
      {/* Subtle on-demand Edit trigger anchored to node corner (Design Mode only) */}
      {!isSimulateMode && onRequestEdit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onRequestEdit(stateId);
          }}
          onMouseDown={(e) => e.stopPropagation()}
          title={t.nodeEditBtnTooltip}
          className={`nodrag nopan absolute -right-2 -top-2 z-20 flex h-6 w-6 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-md transition-all hover:scale-105 hover:border-cyan-500 hover:bg-cyan-50 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-cyan-400 dark:hover:bg-cyan-950 dark:hover:text-cyan-300 ${
            selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          <Pencil className="h-3 w-3" />
        </button>
      )}

      <Handle
        type="target"
        position={isDown ? Position.Top : Position.Left}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-cyan-500"
      />

      <div
        className={`flex h-full w-full flex-col justify-between overflow-hidden rounded-xl border shadow-sm transition-all duration-150 ${borderClass} ${bgClass}`}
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
              {stateId}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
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

        {/* Middle row: health warning OR active sim badge OR crisp 1-line description */}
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
        ) : isSimActive ? (
          <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            {t.nodeSimActiveBadge}
          </div>
        ) : (
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {config.description || (isFinal ? t.nodeFinalFallback : t.nodeAtomicFallback)}
          </p>
        )}
      </div>

      {/* Bottom inline AI Prompt input bar (nodrag nopan so user can type directly on canvas) */}
      <div
        onClick={(e) => e.stopPropagation()}
        onMouseDown={(e) => e.stopPropagation()}
        className={`nodrag nopan flex h-[28px] items-center gap-1.5 border-t px-2.5 transition-colors ${
          hasPrompt
            ? 'border-violet-500/30 bg-violet-500/10 dark:border-violet-500/30 dark:bg-violet-950/50'
            : 'border-slate-200/80 bg-slate-50/80 dark:border-slate-800/90 dark:bg-slate-950/60'
        }`}
      >
        <Sparkles
          className={`h-3 w-3 shrink-0 ${
            hasPrompt ? 'text-violet-500 dark:text-violet-400' : 'text-slate-400 dark:text-slate-500'
          }`}
        />
        <input
          type="text"
          value={promptDraft}
          onChange={(e) => setPromptDraft(e.target.value)}
          onBlur={commitPrompt}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
          placeholder={t.nodeInlinePromptPlaceholder}
          title={hasPrompt ? promptDraft : t.nodeAiPromptLabel}
          className="nodrag nopan min-w-0 flex-1 bg-transparent text-[10.5px] text-slate-700 placeholder-slate-400 outline-none dark:text-violet-200 dark:placeholder-slate-500"
        />
      </div>
      </div>

      <Handle
        type="source"
        position={isDown ? Position.Bottom : Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white dark:!border-slate-950 !bg-indigo-500"
      />
    </div>
  );
});

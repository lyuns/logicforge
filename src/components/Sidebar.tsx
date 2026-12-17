import { memo, useMemo, useState } from 'react';
import {
  Bot,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  User,
} from 'lucide-react';
import type { IdeaSummary } from '../types';
import { PRESET_TEMPLATES, type PresetTemplate } from '../lib/templates';
import { useI18n } from '../lib/i18n';
import type { RuntimeMode } from '../lib/environment';

interface SidebarProps {
  mode: RuntimeMode;
  collapsed: boolean;
  onToggleCollapse: () => void;
  ideas: IdeaSummary[];
  activeId: string | null;
  rawIdea: string;
  title: string;
  onSelect: (id: string) => void;
  onCreateBlank: (title: string) => void;
  onCreateFromTemplate: (tpl: PresetTemplate) => void;
  onDelete: (id: string) => void;
  onChangeTitle: (title: string) => void;
  onChangeRawIdea: (rawIdea: string) => void;
  onResetDemos?: () => void;
}

export const Sidebar = memo(function Sidebar({
  mode,
  collapsed,
  onToggleCollapse,
  ideas,
  activeId,
  rawIdea,
  title,
  onSelect,
  onCreateBlank,
  onCreateFromTemplate,
  onDelete,
  onChangeTitle,
  onChangeRawIdea,
  onResetDemos,
}: SidebarProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [showNewMenu, setShowNewMenu] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return ideas;
    return ideas.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.id.toLowerCase().includes(q) ||
        i.excerpt.toLowerCase().includes(q),
    );
  }, [ideas, query]);

  const handleBlankSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const titleVal = newTitle.trim() || t.sidebarDefaultNewTitle;
    onCreateBlank(titleVal);
    setNewTitle('');
    setShowNewMenu(false);
  };

  if (collapsed) {
    return (
      <aside className="flex h-full w-11 shrink-0 flex-col items-center border-r border-slate-200 bg-slate-50/90 py-2.5 transition-all dark:border-slate-800/80 dark:bg-slate-950">
        <button
          type="button"
          onClick={onToggleCollapse}
          title={`${t.toggleLeftPanelExpand} (Cmd/Ctrl+B)`}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-600 transition hover:bg-slate-200/80 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
        >
          <PanelLeftOpen className="h-4 w-4" />
        </button>

        <div className="my-2 h-px w-5 bg-slate-200 dark:bg-slate-800" />

        <button
          type="button"
          onClick={onToggleCollapse}
          title={t.sidebarTitle}
          className="flex h-7 w-7 items-center justify-center rounded-md bg-slate-200/70 font-mono text-[10px] font-semibold text-slate-600 transition hover:bg-cyan-500/20 hover:text-cyan-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:text-cyan-300"
        >
          {ideas.length}
        </button>
      </aside>
    );
  }

  return (
    <aside className="flex h-full w-[264px] shrink-0 flex-col border-r border-slate-200 bg-slate-50/70 transition-all dark:border-slate-800/80 dark:bg-slate-950">
      {/* Top header: Library + New button + Claude Desktop style collapse toggle */}
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2.5 dark:border-slate-800/80">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleCollapse}
            title={`${t.toggleLeftPanelCollapse} (Cmd/Ctrl+B)`}
            className="rounded-md p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <PanelLeftClose className="h-3.5 w-3.5" />
          </button>
          <span className="text-xs font-semibold tracking-wide text-slate-700 dark:text-slate-300">
            {t.sidebarTitle}
          </span>
          <span className="rounded-full bg-slate-200/80 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-400">
            {ideas.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          {mode === 'web' && onResetDemos && (
            <button
              type="button"
              onClick={onResetDemos}
              title={t.sidebarResetDemosTitle}
              className="rounded-md p-1 text-slate-500 transition hover:bg-slate-200/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowNewMenu((v) => !v)}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-2 py-1 text-[11px] font-medium text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
          >
            <Plus className="h-3 w-3" />
            {t.sidebarNew}
          </button>
        </div>
      </div>

      {/* Inline New Idea / Template Drawer */}
      {showNewMenu && (
        <div className="border-b border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900/90">
          <form onSubmit={handleBlankSubmit} className="flex gap-1.5">
            <input
              type="text"
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder={t.sidebarBlankPlaceholder}
              autoFocus
              className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900 outline-none focus:border-cyan-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
            />
            <button
              type="submit"
              className="rounded-md bg-cyan-600 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
            >
              {t.sidebarCreate}
            </button>
          </form>

          <div className="mt-2.5">
            <div className="mb-1.5 flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              <Sparkles className="h-3 w-3 text-cyan-500" />
              {t.sidebarImportTemplate}
            </div>
            <div className="space-y-1">
              {PRESET_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => {
                    onCreateFromTemplate(tpl);
                    setShowNewMenu(false);
                  }}
                  className="flex w-full items-center justify-between rounded-md border border-slate-200 px-2 py-1.5 text-left text-[11px] text-slate-700 transition hover:border-cyan-500/50 hover:bg-cyan-50/50 dark:border-slate-800 dark:text-slate-300 dark:hover:border-cyan-500/40 dark:hover:bg-slate-800/70"
                >
                  <span className="truncate font-medium">{tpl.title}</span>
                  <span className="ml-1.5 shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-mono text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                    {tpl.badge}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Search input */}
      <div className="px-3 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.sidebarSearchPlaceholder}
            className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2.5 text-xs text-slate-800 placeholder-slate-400 outline-none transition focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200 dark:placeholder-slate-500"
          />
        </div>
      </div>

      {/* Idea cards list */}
      <div className="flex-1 space-y-1 overflow-y-auto px-2.5 pb-2">
        {filtered.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-slate-400">
            {t.sidebarEmpty}
          </div>
        ) : (
          filtered.map((item) => {
            const active = item.id === activeId;
            const healthColor =
              item.healthSummary.status === 'critical'
                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                : item.healthSummary.status === 'warning'
                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                  : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400';

            return (
              <div
                key={item.id}
                onClick={() => onSelect(item.id)}
                className={`group relative cursor-pointer rounded-lg border p-2.5 transition-all ${
                  active
                    ? 'border-cyan-500/60 bg-white shadow-sm dark:border-cyan-500/50 dark:bg-slate-900'
                    : 'border-transparent hover:border-slate-200 hover:bg-white/70 dark:hover:border-slate-800 dark:hover:bg-slate-900/50'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {item.title}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                      <span className="truncate">{item.id}</span>
                      <span>·</span>
                      <span>{item.stateCount} {t.sidebarStatesUnit}</span>
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ${healthColor}`}
                  >
                    {item.healthSummary.score}
                  </span>
                </div>

                {item.excerpt && (
                  <p className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {item.excerpt}
                  </p>
                )}

                <div className="mt-2 flex items-center justify-between text-[10px] text-slate-400">
                  <span className="inline-flex items-center gap-1">
                    {item.lastModifiedBy === 'claude-mcp' ? (
                      <>
                        <Bot className="h-3 w-3 text-violet-500" />
                        <span className="text-violet-600 dark:text-violet-400">claude-mcp</span>
                      </>
                    ) : (
                      <>
                        <User className="h-3 w-3" />
                        <span>user</span>
                      </>
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onDelete(item.id);
                    }}
                    title={t.sidebarDeleteTitle}
                    className="rounded p-1 text-slate-400 opacity-0 transition hover:bg-rose-500/15 hover:text-rose-500 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Bottom pane: Title + Raw Idea Markdown Editor */}
      {activeId && (
        <div className="flex h-[270px] shrink-0 flex-col border-t border-slate-200 bg-white/80 dark:border-slate-800/80 dark:bg-slate-900/40">
          <div className="flex items-center gap-1.5 border-b border-slate-200 px-3 py-2 dark:border-slate-800/80">
            <FileText className="h-3.5 w-3.5 text-cyan-500" />
            <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-300">
              {t.sidebarRawNotesTitle}
            </span>
          </div>
          <div className="px-3 pt-2">
            <input
              type="text"
              value={title}
              onChange={(e) => onChangeTitle(e.target.value)}
              placeholder={t.sidebarTitlePlaceholder}
              className="w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-xs font-medium text-slate-800 outline-none focus:border-cyan-500 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-100"
            />
          </div>
          <textarea
            value={rawIdea}
            onChange={(e) => onChangeRawIdea(e.target.value)}
            placeholder={t.sidebarRawNotesPlaceholder}
            className="flex-1 resize-none bg-transparent p-3 text-xs leading-relaxed text-slate-700 placeholder-slate-400 outline-none dark:text-slate-300 dark:placeholder-slate-600"
          />
        </div>
      )}
    </aside>
  );
});

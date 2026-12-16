import {
  ArrowRight,
  Bot,
  Cpu,
  Download,
  ExternalLink,
  GitBranch,
  History,
  Layers,
  Play,
  ShieldCheck,
  Terminal,
} from 'lucide-react';
import { BRAND } from '../lib/brand';
import { useI18n } from '../lib/i18n';
import { PRESET_TEMPLATES, type PresetTemplate } from '../lib/templates';
import type { RuntimeMode } from '../lib/environment';

interface OverviewViewProps {
  mode: RuntimeMode;
  onEnterStudio: () => void;
  onLaunchTemplate: (tpl: PresetTemplate) => void;
  onOpenMcpSetup: () => void;
}

export function OverviewView({
  mode,
  onEnterStudio,
  onLaunchTemplate,
  onOpenMcpSetup,
}: OverviewViewProps) {
  const { t } = useI18n();
  const icons = [
    <Bot className="h-4.5 w-4.5 text-cyan-500" />,
    <ShieldCheck className="h-4.5 w-4.5 text-emerald-500" />,
    <Play className="h-4.5 w-4.5 text-indigo-500" />,
    <History className="h-4.5 w-4.5 text-amber-500" />,
    <Layers className="h-4.5 w-4.5 text-violet-500" />,
    <Cpu className="h-4.5 w-4.5 text-rose-500" />,
  ];
  const features = t.overviewFeatures.map((f, idx) => ({
    icon: icons[idx],
    ...f,
  }));

  return (
    <div className="flex-1 overflow-y-auto bg-slate-50 px-6 py-10 dark:bg-slate-950">
      <div className="mx-auto max-w-5xl">
        {/* Hero */}
        <div className="rounded-2xl border border-slate-200 bg-white p-8 shadow-sm dark:border-slate-800/90 dark:bg-slate-900/60">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-500/30 bg-cyan-500/10 px-3 py-1 text-xs font-medium text-cyan-700 dark:text-cyan-300">
            <GitBranch className="h-3.5 w-3.5" />
            {t.overviewBadge}
          </div>

          <h1 className="mt-4 text-3xl font-bold tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            {BRAND.name}
          </h1>
          <p className="mt-2 font-mono text-sm font-medium text-cyan-600 dark:text-cyan-400">
            {BRAND.tagline}
          </p>
          <p className="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-300">
            {t.overviewIntroPrefix}
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
              {mode === 'tauri' ? t.overviewModeDesktop : t.overviewModeWeb}
            </span>
            {t.overviewIntroSuffix}
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onEnterStudio}
              className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
            >
              {t.overviewEnterStudio}
              <ArrowRight className="h-4 w-4" />
            </button>

            <a
              href={BRAND.githubReleasesUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 transition hover:border-cyan-500 hover:text-cyan-700 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:hover:border-cyan-500 dark:hover:text-cyan-300"
            >
              <Download className="h-4 w-4 text-cyan-500" />
              {t.downloadDesktopCta}
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>

            <button
              type="button"
              onClick={onOpenMcpSetup}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Terminal className="h-4 w-4" />
              {t.overviewMcpSetup}
            </button>

            <a
              href={BRAND.githubRepoUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              GitHub Repo
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>
          </div>
        </div>

        {/* Interactive Preset Engineering Templates */}
        <div className="mt-8">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-100">
              {t.overviewTemplatesHeading}
            </h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {PRESET_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => onLaunchTemplate(tpl)}
                className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:border-cyan-500/60 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-cyan-500/50"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="rounded-md bg-cyan-500/12 px-2 py-0.5 font-mono text-[10px] font-semibold text-cyan-700 dark:text-cyan-300">
                      {tpl.badge}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {Object.keys(tpl.machine.states).length} states
                    </span>
                  </div>
                  <h3 className="mt-2.5 text-sm font-semibold text-slate-900 group-hover:text-cyan-600 dark:text-white dark:group-hover:text-cyan-400">
                    {tpl.title}
                  </h3>
                  <p className="mt-1.5 line-clamp-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    {tpl.machine.description}
                  </p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-cyan-600 dark:text-cyan-400">
                  {t.overviewOpenAndSim}
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Core Architecture Highlights */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <div
              key={f.title}
              className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800/90 dark:bg-slate-900/50"
            >
              <div className="mb-2.5 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800/90">
                {f.icon}
              </div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {f.title}
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                {f.desc}
              </p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

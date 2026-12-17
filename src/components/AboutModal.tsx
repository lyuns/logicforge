import {
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  GitBranch,
  Info,
  Loader2,
  RefreshCw,
  Scale,
  X,
} from 'lucide-react';
import { BRAND } from '../lib/brand';
import { useI18n } from '../lib/i18n';
import type { UpdateInfo } from '../lib/updater';
import type { WorkspaceInfo } from '../types';

interface AboutModalProps {
  open: boolean;
  onClose: () => void;
  workspaceInfo: WorkspaceInfo | null;
  availableUpdate: UpdateInfo | null;
  checkingUpdate: boolean;
  upToDateChecked: boolean;
  onCheckForUpdates: () => void;
  onOpenUpdateModal: () => void;
}

export function AboutModal({
  open,
  onClose,
  workspaceInfo,
  availableUpdate,
  checkingUpdate,
  upToDateChecked,
  onCheckForUpdates,
  onOpenUpdateModal,
}: AboutModalProps) {
  const { t } = useI18n();
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-indigo-600 text-white shadow-sm">
              <GitBranch className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {BRAND.name}
                </h2>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                  v{BRAND.version}
                </span>
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {BRAND.tagline}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-950/70">
          <div className="flex items-start gap-2 text-slate-700 dark:text-slate-300">
            <Scale className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500" />
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {t.aboutLicenseHeading}
              </div>
              <p className="mt-0.5 leading-relaxed text-slate-500 dark:text-slate-400">
                {t.aboutLicenseBodyPrefix}
                <strong className="font-medium text-slate-700 dark:text-slate-200">
                  {t.aboutLicenseXstateHighlight}
                </strong>
                {t.aboutLicenseBodySuffix}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2 border-t border-slate-200 pt-2.5 text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-500" />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-slate-800 dark:text-slate-200">
                {t.aboutDataDirHeading}
              </div>
              <div className="mt-0.5 truncate font-mono text-[11px]">
                {workspaceInfo?.ideasDir ?? BRAND.defaultDataDir}
              </div>
              <div className="mt-0.5 text-[10.5px] text-slate-400">
                {t.aboutDataDirEnvHint}
              </div>
            </div>
          </div>

          {/* Software Update Check Row */}
          <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5 dark:border-slate-800">
            {availableUpdate?.hasUpdate ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenUpdateModal();
                }}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500"
              >
                <ArrowUpCircle className="h-3.5 w-3.5" />
                {t.aboutUpdateAvailableBtn(availableUpdate.latestVersion)}
              </button>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {checkingUpdate ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-500" />
                      {t.aboutCheckingUpdate}
                    </>
                  ) : upToDateChecked ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
                      {t.aboutUpToDate(BRAND.version)}
                    </>
                  ) : (
                    <span>v{BRAND.version}</span>
                  )}
                </span>
                <button
                  type="button"
                  disabled={checkingUpdate}
                  onClick={onCheckForUpdates}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                >
                  <RefreshCw className={`h-3 w-3 ${checkingUpdate ? 'animate-spin' : ''}`} />
                  {t.aboutCheckUpdateBtn}
                </button>
              </>
            )}
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          <a
            href={BRAND.githubRepoUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-slate-900 py-2 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-cyan-500 dark:text-slate-950 dark:hover:bg-cyan-400"
          >
            GitHub Repository
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <a
            href={BRAND.githubReleasesUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {t.aboutReleasesBtn}
            <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </div>
  );
}

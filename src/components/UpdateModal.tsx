import { useState } from 'react';
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  ExternalLink,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useI18n } from '../lib/i18n';
import type { RuntimeMode } from '../lib/environment';
import type { UpdateInfo } from '../lib/updater';

interface UpdateModalProps {
  open: boolean;
  onClose: () => void;
  update: UpdateInfo | null;
  mode: RuntimeMode;
  onInstallAndRestart: (update: UpdateInfo) => Promise<{
    status: string;
    message: string;
  }>;
}

export function UpdateModal({
  open,
  onClose,
  update,
  mode,
  onInstallAndRestart,
}: UpdateModalProps) {
  const { t } = useI18n();
  const [installing, setInstalling] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  if (!open || !update) return null;

  const handleInstall = async () => {
    setInstalling(true);
    setErrorMessage(null);
    setStatusMessage(
      mode === 'tauri' ? t.updateDownloadingHint : t.updateReloadingHint,
    );
    try {
      const res = await onInstallAndRestart(update);
      if (res.status === 'restarting' || res.status === 'reloading') {
        setStatusMessage(t.updateRestartingHint);
      } else if (res.status === 'opened_installer') {
        setStatusMessage(t.updateInstallerOpenedHint(res.message));
        setInstalling(false);
      } else {
        setStatusMessage(t.updateOpenedReleaseHint);
        setInstalling(false);
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : String(err));
      setStatusMessage(null);
      setInstalling(false);
    }
  };

  const publishedDate = update.publishedAt
    ? new Date(update.publishedAt).toLocaleDateString()
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      onClick={() => !installing && onClose()}
    >
      <div
        data-testid="update-modal"
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-emerald-500/35 bg-white shadow-2xl dark:border-emerald-500/30 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between border-b border-slate-200/80 bg-emerald-500/[0.06] px-5 py-4 dark:border-slate-800 dark:bg-emerald-950/30">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-sm">
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                {t.updateModalTitle}
              </h2>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px]">
                <span className="rounded bg-slate-200/80 px-1.5 py-0.5 text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                  v{update.currentVersion}
                </span>
                <span className="text-slate-400">→</span>
                <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-700 dark:text-emerald-300">
                  v{update.latestVersion}
                </span>
                {publishedDate && (
                  <span className="text-slate-400">· {publishedDate}</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={installing}
            onClick={onClose}
            className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="space-y-3.5 p-5">
          {/* Session Preservation Guarantee */}
          <div className="flex items-start gap-2 rounded-xl border border-cyan-500/25 bg-cyan-500/[0.06] px-3.5 py-2.5 text-xs text-cyan-800 dark:border-cyan-500/30 dark:bg-cyan-950/35 dark:text-cyan-200">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-cyan-500" />
            <span className="leading-relaxed">{t.updatePreserveSessionHint}</span>
          </div>

          {/* Release Notes */}
          {update.releaseNotes && (
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <div className="border-b border-slate-200/80 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-950/70 dark:text-slate-400">
                {t.updateNotesHeading}
              </div>
              <div className="max-h-44 overflow-y-auto bg-white/80 px-3 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-slate-700 dark:bg-slate-950/40 dark:text-slate-200">
                {update.releaseNotes}
              </div>
            </div>
          )}

          {/* Live Status / Error Feedback */}
          {statusMessage && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-medium text-emerald-700 dark:text-emerald-300">
              {installing ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              )}
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
              <div className="min-w-0 flex-1 break-words">{errorMessage}</div>
            </div>
          )}

          {/* Actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <a
              href={update.releaseUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            >
              <span>{t.updateViewReleaseBtn}</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={installing}
                onClick={onClose}
                className="rounded-xl px-3 py-2 text-xs font-medium text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              >
                {t.updateLaterBtn}
              </button>
              <button
                type="button"
                data-testid="update-install-btn"
                disabled={installing}
                onClick={() => void handleInstall()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
              >
                {installing ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                <span>
                  {mode === 'tauri'
                    ? update.canInPlaceRestart
                      ? t.updateNowRestartBtn
                      : t.updateDownloadOpenBtn
                    : t.updateWebReloadBtn}
                </span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

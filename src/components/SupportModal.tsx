import { Coffee, ExternalLink, Heart, QrCode, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

export function SupportModal({ open, onClose }: SupportModalProps) {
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
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <Coffee className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {t.supportTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {t.supportSubtitle}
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

        <p className="mt-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          {t.supportBody}
        </p>

        {/* Ko-fi Link */}
        <a
          href="https://ko-fi.com/yourhandle"
          target="_blank"
          rel="noreferrer"
          className="mt-4 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 py-2.5 text-xs font-semibold text-white transition hover:bg-slate-700 dark:bg-amber-500 dark:text-slate-950 dark:hover:bg-amber-400"
        >
          <Heart className="h-3.5 w-3.5 fill-current" />
          {t.supportKofiBtn}
          <ExternalLink className="h-3.5 w-3.5 opacity-75" />
        </a>

        {/* Local static QR code showcase slot */}
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 text-center dark:border-slate-700 dark:bg-slate-950/60">
          <div className="mx-auto flex h-36 w-36 flex-col items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-400 dark:border-slate-800 dark:bg-slate-900">
            <QrCode className="h-12 w-12 opacity-60" />
            <span className="mt-2 font-mono text-[10px]">public/sponsor-qr.png</span>
          </div>
          <p className="mt-2.5 text-[11px] text-slate-500 dark:text-slate-400">
            {t.supportQrHint}
          </p>
        </div>
      </div>
    </div>
  );
}

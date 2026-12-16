import { Coffee, Heart, X } from 'lucide-react';
import { useI18n } from '../lib/i18n';

interface SupportModalProps {
  open: boolean;
  onClose: () => void;
}

export function SupportModal({ open, onClose }: SupportModalProps) {
  const { t } = useI18n();
  if (!open) return null;

  const qrSrc = './alipay-qr.png';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900"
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

        {/* Alipay Sponsorship QR Card */}
        <div className="mt-4 rounded-2xl border border-sky-500/25 bg-gradient-to-b from-sky-500/[0.06] to-slate-50 p-5 text-center dark:border-sky-500/30 dark:from-sky-500/10 dark:to-slate-950/70">
          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-[#1677FF] px-3 py-1 text-[11px] font-semibold text-white shadow-xs">
            <Heart className="h-3 w-3 fill-current" />
            <span>{t.supportAlipayBadge}</span>
          </div>

          <div className="mx-auto w-52 overflow-hidden rounded-xl border border-slate-200/90 bg-white p-2 shadow-md dark:border-slate-700">
            <img
              src={qrSrc}
              alt={t.supportAlipayBadge}
              className="h-full w-full rounded-lg object-contain"
            />
          </div>

          <p className="mt-3 text-[11.5px] leading-relaxed text-slate-600 dark:text-slate-300">
            {t.supportQrHint}
          </p>
        </div>
      </div>
    </div>
  );
}

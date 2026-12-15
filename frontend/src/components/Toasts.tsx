import { AlertTriangle, CheckCircle2, Info, ShieldAlert, X } from 'lucide-react';
import { useNexusStore } from '../stores/useNexusStore';
import type { ToastKind } from '../types';

const STYLES: Record<ToastKind, { border: string; icon: string; Icon: typeof Info }> = {
  success: { border: 'border-accent/30', icon: 'text-accent', Icon: CheckCircle2 },
  info: { border: 'border-cyan/30', icon: 'text-cyan', Icon: Info },
  warning: { border: 'border-warn/35', icon: 'text-warn', Icon: AlertTriangle },
  critical: { border: 'border-crit/40', icon: 'text-crit', Icon: ShieldAlert },
  error: { border: 'border-crit/40', icon: 'text-crit', Icon: AlertTriangle },
};

export default function Toasts() {
  const toasts = useNexusStore((s) => s.toasts);
  const dismiss = useNexusStore((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed bottom-5 right-4 z-[100] flex w-[min(390px,calc(100vw-2rem))] flex-col gap-2.5 sm:right-5">
      {toasts.map((toast) => {
        const style = STYLES[toast.kind] || STYLES.info;
        const Icon = style.Icon;
        return (
          <div key={toast.id} className={`pointer-events-auto flex items-start gap-3 rounded-2xl border ${style.border} bg-[#0d1218]/95 px-4 py-3 shadow-panel backdrop-blur-xl animate-toast-in`}>
            <Icon size={17} className={`mt-0.5 shrink-0 ${style.icon}`} />
            <div className="min-w-0 flex-1">
              <div className="font-display text-[13px] font-medium text-ink">{toast.title}</div>
              {toast.message ? <div className="mt-0.5 break-words text-[12px] leading-relaxed text-dim">{toast.message}</div> : null}
            </div>
            <button type="button" onClick={() => dismiss(toast.id)} className="btn btn-ghost !min-h-6 !min-w-6 !p-1" aria-label="Dismiss notification">
              <X size={13} />
            </button>
          </div>
        );
      })}
    </div>
  );
}

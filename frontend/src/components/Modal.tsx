import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export default function Modal({
  open, onClose, title, eyebrow, children, footer, size = 'md', tone = 'default',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children?: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  tone?: 'default' | 'danger' | 'warn';
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;
  const widths = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' };
  const accent = tone === 'danger' ? 'bg-crit' : tone === 'warn' ? 'bg-warn' : 'bg-accent';
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-3 sm:p-6" role="dialog" aria-modal="true" aria-label={title}>
      <button
        type="button"
        aria-label="Close dialog"
        className="absolute inset-0 cursor-default bg-black/70 backdrop-blur-sm"
        onClick={onClose}
      />
      <div className={`panel relative z-10 flex max-h-[90vh] w-full ${widths[size]} flex-col overflow-hidden animate-fade-up !rounded-[20px]`}>
        <div className={`absolute left-0 right-0 top-0 h-[2px] ${accent} opacity-70`} />
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.06] px-5 py-4">
          <div>
            {eyebrow ? <div className="eyebrow mb-1">{eyebrow}</div> : null}
            <h3 className="font-display text-[18px] font-semibold text-ink">{title}</h3>
          </div>
          <button type="button" className="btn btn-ghost btn-icon !min-h-8 !min-w-8" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-white/[0.06] bg-black/20 px-5 py-3.5">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

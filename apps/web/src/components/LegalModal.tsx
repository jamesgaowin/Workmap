import type { ReactNode } from 'react';

type Props = {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
};

export function LegalModal({ open, title, onClose, children }: Props) {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-title"
    >
      <div className="flex max-h-[85vh] w-full max-w-[800px] flex-col rounded-lg bg-white shadow-card">
        <div className="flex items-center justify-between border-b border-neutral-200 px-5 py-4">
          <h2 id="legal-title" className="text-lg font-medium text-neutral-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-sm text-brand hover:underline"
          >
            Close
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4 text-sm leading-relaxed text-neutral-700">
          {children}
        </div>
      </div>
    </div>
  );
}

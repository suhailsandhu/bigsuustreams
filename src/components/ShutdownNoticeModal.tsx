import React from 'react';
import { X } from 'lucide-react';

interface ShutdownNoticeModalProps {
  isOpen: boolean;
  onClose: () => void;
}

/**
 * Displays a polite, brand-styled shutdown notice modal on the main hosted site.
 */
export const ShutdownNoticeModal: React.FC<ShutdownNoticeModalProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm select-none">
      <div className="relative w-full max-w-md bg-white dark:bg-[#141416] rounded-3xl shadow-2xl border border-gray-200 dark:border-white/[0.1] overflow-hidden">
        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute top-4 right-4 w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 dark:bg-white/[0.08] dark:hover:bg-white/[0.15] text-gray-600 dark:text-neutral-300 transition flex items-center justify-center cursor-pointer active:scale-95"
          aria-label="Close notice"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="px-6 pt-8 pb-7 flex flex-col items-center text-center">
          {/* Brand Logo */}
          <div className="w-20 h-20 rounded-2xl overflow-hidden shadow-lg border border-gray-200/80 dark:border-white/[0.12] bg-black mb-5 flex items-center justify-center">
            <img
              src="/app-brand-logo.png"
              alt="BigSuuStreams Logo"
              className="w-full h-full object-cover"
            />
          </div>

          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold uppercase tracking-wider bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200/70 dark:border-amber-800/40 mb-3">
            Important Notice
          </span>

          <h2 className="text-xl font-black text-gray-900 dark:text-white tracking-tight mb-2.5">
            Website Going Down Soon
          </h2>

          <p className="text-sm sm:text-base font-medium text-gray-700 dark:text-neutral-200 leading-relaxed mb-2">
            Thank you for watching this episode, we&apos;ll be shutting down soon.
          </p>

          <p className="text-xs text-gray-500 dark:text-neutral-400 leading-relaxed max-w-xs mb-6">
            We truly appreciate you tuning in with us. Enjoy the remaining streams while the site is still online.
          </p>

          <button
            onClick={onClose}
            className="w-full py-3 rounded-2xl bg-black hover:bg-neutral-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-neutral-900 text-sm font-bold transition active:scale-[0.99] cursor-pointer shadow-sm"
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};

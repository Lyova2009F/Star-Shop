import { ArrowLeft, ExternalLink, MessageCircle } from 'lucide-react';
import type { StoreSettings } from '../../shared/types.ts';
import { getTelegramLink } from '../lib/format.ts';

interface SupportViewProps {
  settings: StoreSettings;
  onBack: () => void;
  onGoBuy: () => void;
}

export function SupportView({ settings, onBack, onGoBuy }: SupportViewProps) {
  return (
    <div className="max-w-md w-full mx-auto h-full flex flex-col justify-center px-4 py-6 gap-5 animate-soft-fade-up">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Назад</span>
        </button>
        <h1 className="font-display text-lg font-bold text-white tracking-[-0.02em]">
          Поддержка
        </h1>
        <div className="w-16" aria-hidden="true" />
      </div>

      <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-6 sm:p-7 text-center space-y-5">
        <div className="w-13 h-13 mx-auto rounded-full bg-white/[0.07] border border-white/10 flex items-center justify-center text-amber-200">
          <MessageCircle className="w-6 h-6" />
        </div>

        <div className="space-y-1.5">
          <h2 className="font-display text-lg font-semibold text-white">
            Есть вопрос по заказу?
          </h2>
          <p className="text-sm text-slate-300">
            Напишите нам в Telegram и укажите номер заказа.
          </p>
        </div>

        <a
          href={getTelegramLink(settings.supportUsername)}
          target="_blank"
          rel="noreferrer"
          className="w-full h-12 px-5 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
        >
          <span>Написать в Telegram</span>
          <ExternalLink className="w-4 h-4" />
        </a>

        <button
          type="button"
          onClick={onGoBuy}
          className="text-xs text-slate-400 hover:text-white transition-colors cursor-pointer"
        >
          Вернуться к ценам
        </button>
      </div>
    </div>
  );
}

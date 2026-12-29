import { ArrowLeft, Clock, Hash, MessageCircle, Send, ShieldCheck } from 'lucide-react';
import type { StoreSettings } from '../../shared/types.ts';
import { getTelegramLink, openTelegramSupport } from '../lib/format.ts';

interface SupportViewProps {
  settings: StoreSettings;
  onBack: () => void;
  onGoBuy: () => void;
}

const SUPPORT_POINTS = [
  {
    icon: Clock,
    title: 'Быстрый ответ',
    text: 'Обычно отвечаем в течение 5–15 минут',
  },
  {
    icon: Hash,
    title: 'Номер заказа под рукой',
    text: 'Появляется сам в разделе «Мои заказы»',
  },
  {
    icon: ShieldCheck,
    title: 'Прямой диалог',
    text: 'Помогаем лично — без очередей и автоответов',
  },
];

export function SupportView({ settings, onBack, onGoBuy }: SupportViewProps) {
  const supportUrl = getTelegramLink(settings.supportUsername);

  const handleOpenSupport = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (openTelegramSupport(settings.supportUsername)) {
      e.preventDefault();
    }
  };

  return (
    <div className="max-w-md w-full mx-auto min-h-full flex flex-col justify-start sm:justify-center px-4 py-4 sm:py-6 gap-4 animate-soft-fade-up">
      <div className="flex items-center justify-between gap-4 shrink-0">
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

      <div className="rounded-2xl bg-[#1A2133]/80 backdrop-blur-xl border border-white/10 overflow-hidden shadow-[0_24px_60px_-28px_rgba(0,0,0,0.65)]">
        <div className="px-5 pt-5 pb-4 text-center space-y-2.5 bg-gradient-to-b from-amber-300/[0.06] to-transparent">
          <div className="relative w-12 h-12 mx-auto flex items-center justify-center">
            <div
              aria-hidden="true"
              className="absolute inset-0 rounded-full blur-lg bg-amber-300/25"
            />
            <div className="relative w-12 h-12 rounded-full bg-amber-300/12 border border-amber-200/30 flex items-center justify-center text-[#F5C451]">
              <MessageCircle className="w-5 h-5" />
            </div>
          </div>

          <div className="space-y-1">
            <h2 className="font-display text-lg font-bold text-white tracking-[-0.02em]">
              Всегда на связи
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Подскажем по оплате, проверим перевод и поможем с начислением звёзд.
            </p>
          </div>
        </div>

        <div className="px-4 pb-2 space-y-3">
          <a
            href={supportUrl}
            target="_blank"
            rel="noreferrer"
            onClick={handleOpenSupport}
            className="w-full h-12 px-5 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] active:scale-[0.99] text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap shadow-[0_10px_24px_-12px_rgba(229,185,76,0.65)] cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>Написать в Telegram</span>
          </a>
        </div>

        <div className="mx-4 mt-2 rounded-xl bg-black/20 border border-white/[0.07] divide-y divide-white/[0.06]">
          {SUPPORT_POINTS.map(({ icon: Icon, title, text }) => (
            <div key={title} className="px-3.5 py-2.5 flex items-center gap-3 text-left">
              <div className="w-7 h-7 rounded-lg bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-amber-200/90 shrink-0">
                <Icon className="w-3.5 h-3.5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs sm:text-sm font-semibold text-white leading-tight">{title}</div>
                <div className="text-[11px] sm:text-xs text-slate-400 mt-0.5 leading-snug">{text}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="py-3 text-center">
          <button
            type="button"
            onClick={onGoBuy}
            className="text-xs text-slate-400 hover:text-white transition-colors cursor-pointer py-1 px-3"
          >
            Вернуться к ценам
          </button>
        </div>
      </div>
    </div>
  );
}

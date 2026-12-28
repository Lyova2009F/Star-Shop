import { ArrowLeft, CheckCircle2, Clock, ShieldCheck, Star } from 'lucide-react';

interface InfoViewProps {
  onBack: () => void;
  onGoBuy: () => void;
}

const INFO_ROWS = [
  {
    icon: Clock,
    title: 'Время зачисления',
    text: 'Обычно 5–15 минут после нажатия «Оплатил».',
  },
  {
    icon: ShieldCheck,
    title: 'Без входа в аккаунт',
    text: 'Нужен только ваш публичный @username в Telegram.',
  },
  {
    icon: Star,
    title: 'Подарок другому человеку',
    text: 'Можно указать @username друга — звёзды придут ему напрямую.',
  },
  {
    icon: CheckCircle2,
    title: 'История заказов',
    text: 'Все покупки и их статусы сохраняются в «Мои заказы» за 30 дней.',
  },
];

export function InfoView({ onBack, onGoBuy }: InfoViewProps) {
  return (
    <div className="max-w-lg w-full mx-auto px-4 py-4 sm:py-6 space-y-5 animate-soft-fade-up">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Назад</span>
        </button>
        <h1 className="font-display text-lg font-bold text-white">Информация</h1>
        <div className="w-16" aria-hidden="true" />
      </div>

      <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 divide-y divide-white/[0.07]">
        {INFO_ROWS.map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.title} className="p-4 sm:p-5 flex items-start gap-3.5">
              <span className="w-9 h-9 rounded-full bg-white/[0.06] flex items-center justify-center text-amber-200 shrink-0 mt-0.5">
                <Icon className="w-4 h-4" />
              </span>
              <div className="space-y-0.5">
                <h2 className="text-sm font-semibold text-white">{item.title}</h2>
                <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{item.text}</p>
              </div>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        onClick={onGoBuy}
        className="w-full h-12 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 font-bold text-sm cursor-pointer transition-colors"
      >
        К ценам
      </button>
    </div>
  );
}

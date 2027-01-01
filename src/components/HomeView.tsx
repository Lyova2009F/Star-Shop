import { useState } from 'react';
import {
  ChevronRight,
  Clock,
  Info,
  MessageCircle,
  Star,
} from 'lucide-react';
import type { StoreSettings } from '../../shared/types.ts';
import { calculatePricePreview, formatNumber, formatRub } from '../lib/format.ts';
import { AnimatedStar } from './AnimatedStar.tsx';

export type AppView = 'home' | 'buy' | 'orders' | 'support' | 'reviews' | 'info' | 'admin';

interface HomeViewProps {
  settings: StoreSettings;
  ordersCount: number;
  onNavigate: (view: AppView) => void;
  onSelectStars: (stars: number) => void;
}

export function HomeView({
  settings,
  ordersCount,
  onNavigate,
  onSelectStars,
}: HomeViewProps) {
  const activePackages = settings.packages.filter((p) => p.active);
  const [customInput, setCustomInput] = useState('');

  const parsedCustom = Math.round(Number(customInput) || 0);
  const customValid =
    parsedCustom >= settings.minCustomStars &&
    parsedCustom <= settings.maxCustomStars;
  const customPrice = customValid
    ? calculatePricePreview(settings, parsedCustom).totalRub
    : 0;

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customValid) return;
    onSelectStars(parsedCustom);
  };

  return (
    <div className="h-full w-full max-w-xl mx-auto flex flex-col justify-between px-4 sm:px-6 pt-1 pb-4 sm:pb-6 gap-3">
      {/* Compact Brand Star + Title */}
      <div className="flex items-center justify-between gap-4 shrink-0 animate-soft-fade-up">
        <div className="space-y-0.5">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-white">
            Telegram Stars
          </h1>
          <p className="text-xs sm:text-sm text-slate-400">
            Выберите количество
          </p>
        </div>
        <AnimatedStar size="sm" />
      </div>

      {/* Practical Full-Width Price Sheet (NO cubes!) */}
      <div
        className="flex-1 min-h-0 flex flex-col justify-center animate-soft-fade-up"
        style={{ animationDelay: '0.06s' }}
      >
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 overflow-hidden flex flex-col max-h-full shadow-[0_18px_45px_-20px_rgba(0,0,0,0.55)]">
          <div className="overflow-y-auto dark-scroll divide-y divide-white/[0.07]">
            {activePackages.map((pkg) => {
              const total =
                typeof pkg.customPriceRub === 'number' && pkg.customPriceRub > 0
                  ? pkg.customPriceRub
                  : Math.ceil(pkg.stars * settings.pricePerStarRub);
              const perStar = total / pkg.stars;
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => onSelectStars(pkg.stars)}
                  className="group w-full h-11 sm:h-12 px-4 sm:px-5 flex items-center justify-between gap-3 text-left hover:bg-white/[0.06] active:bg-white/[0.1] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Star className="w-4 h-4 text-[#F5C451] fill-[#F5C451] shrink-0" />
                    <span className="font-mono text-sm sm:text-base font-bold text-white tabular-nums">
                      {formatNumber(pkg.stars)}
                    </span>
                    {pkg.popular && (
                      <span className="text-[11px] font-medium text-amber-200/90">
                        · хит
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="hidden sm:inline text-xs text-slate-400 tabular-nums">
                      {perStar.toFixed(2).replace('.', ',')} ₽ / шт
                    </span>
                    <span className="font-mono text-sm sm:text-base font-semibold text-amber-100 tabular-nums min-w-[68px] text-right">
                      {formatRub(total)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-500 group-hover:text-amber-200 group-hover:translate-x-0.5 transition-all" />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Inline Custom Amount Row */}
          <form
            onSubmit={handleCustomSubmit}
            className="shrink-0 p-2.5 sm:p-3 bg-black/20 border-t border-white/10 flex items-center gap-2"
          >
            <div className="relative flex-1 min-w-0">
              <Star className="w-3.5 h-3.5 text-[#F5C451] fill-[#F5C451] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="number"
                inputMode="numeric"
                min={settings.minCustomStars}
                max={settings.maxCustomStars}
                value={customInput}
                onChange={(e) => setCustomInput(e.target.value)}
                placeholder={`Своё кол-во (от ${settings.minCustomStars})`}
                className="w-full h-10 pl-8 pr-3 rounded-full bg-white/[0.06] border border-white/10 focus:border-amber-300/60 focus:outline-none text-xs sm:text-sm font-mono text-white tabular-nums"
              />
            </div>
            <button
              type="submit"
              disabled={!customValid}
              className="h-10 px-4 sm:px-5 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] disabled:bg-white/[0.08] disabled:text-slate-500 text-slate-950 font-semibold text-xs sm:text-sm whitespace-nowrap shrink-0 transition-colors cursor-pointer"
            >
              {customValid ? formatRub(customPrice) : 'Далее'}
            </button>
          </form>
        </div>
      </div>

      {/* Sleek Rounded Bottom Dock: Информация · Мои заказы · Поддержка · Отзывы */}
      <nav
        aria-label="Нижнее меню"
        className="shrink-0 rounded-full bg-[#1A2133]/85 backdrop-blur-xl border border-white/12 p-1.5 grid grid-cols-4 gap-1 shadow-[0_14px_34px_-14px_rgba(0,0,0,0.65)] animate-soft-fade-up"
        style={{ animationDelay: '0.12s' }}
      >
        <DockPillButton
          icon={<Info className="w-4 h-4 shrink-0" />}
          label="Инфо"
          fullLabel="Информация"
          onClick={() => onNavigate('info')}
        />
        <DockPillButton
          icon={<Clock className="w-4 h-4 shrink-0" />}
          label={ordersCount > 0 ? `Заказы (${ordersCount})` : 'Заказы'}
          fullLabel={ordersCount > 0 ? `Заказы (${ordersCount})` : 'Мои заказы'}
          onClick={() => onNavigate('orders')}
        />
        <DockPillButton
          icon={<MessageCircle className="w-4 h-4 shrink-0" />}
          label="Поддержка"
          onClick={() => onNavigate('support')}
        />
        <DockPillButton
          icon={<Star className="w-4 h-4 shrink-0" />}
          label="Отзывы"
          onClick={() => onNavigate('reviews')}
        />
      </nav>
    </div>
  );
}

function DockPillButton({
  icon,
  label,
  fullLabel,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  fullLabel?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-11 px-1 sm:px-2.5 rounded-full text-slate-200 hover:text-white hover:bg-white/[0.08] active:bg-white/[0.12] transition-colors cursor-pointer flex flex-col sm:flex-row items-center justify-center gap-0.5 sm:gap-1.5 min-w-0"
    >
      <span className="text-amber-200/90">{icon}</span>
      <span className="text-[10px] sm:text-xs font-medium whitespace-nowrap truncate">
        {fullLabel ? (
          <>
            <span className="sm:hidden">{label}</span>
            <span className="hidden sm:inline">{fullLabel}</span>
          </>
        ) : (
          label
        )}
      </span>
    </button>
  );
}

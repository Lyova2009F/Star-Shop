import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  MessageCircle,
  Phone,
  Star,
  User,
} from 'lucide-react';
import type { OrderRecord, StoreSettings } from '../../shared/types.ts';
import { ORDER_STATUS_META } from '../../shared/types.ts';
import {
  calculatePricePreview,
  copyToClipboard,
  formatCountdown,
  formatNumber,
  formatRub,
  getTelegramLink,
  isValidTelegramUsername,
  normalizeTelegramInput,
} from '../lib/format.ts';

interface BuyFlowViewProps {
  settings: StoreSettings;
  clientId: string;
  initialStars: number | null;
  resumeOrder: OrderRecord | null;
  onClearResume: () => void;
  onBack: () => void;
  onOrderCreatedOrUpdated: (order: OrderRecord) => void;
  onGoOrders: () => void;
  onGoSupport: () => void;
}

type CheckoutStep = 1 | 2 | 3 | 4;

const STEP_LABELS: { step: CheckoutStep; label: string }[] = [
  { step: 1, label: 'Звёзды' },
  { step: 2, label: 'Получатель' },
  { step: 3, label: 'Оплата' },
  { step: 4, label: 'Готово' },
];

export function BuyFlowView({
  settings,
  clientId,
  initialStars,
  resumeOrder,
  onClearResume,
  onBack,
  onOrderCreatedOrUpdated,
  onGoOrders,
  onGoSupport,
}: BuyFlowViewProps) {
  const activePackages = settings.packages.filter((p) => p.active);
  const defaultStars =
    initialStars ??
    activePackages.find((p) => p.popular)?.stars ??
    activePackages[0]?.stars ??
    500;

  const [step, setStep] = useState<CheckoutStep>(
    resumeOrder ? 3 : initialStars ? 2 : 1
  );
  const [selectedStars, setSelectedStars] = useState<number>(
    resumeOrder?.stars ?? defaultStars
  );
  const [customInput, setCustomInput] = useState<string>(
    String(resumeOrder?.stars ?? defaultStars)
  );
  const [usernameInput, setUsernameInput] = useState<string>(
    resumeOrder?.telegramUsername ?? ''
  );
  const [buyerComment, setBuyerComment] = useState<string>(
    resumeOrder?.buyerComment ?? ''
  );
  const [currentOrder, setCurrentOrder] = useState<OrderRecord | null>(resumeOrder);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [payMethodTab, setPayMethodTab] = useState<'card' | 'sbp'>('card');

  useEffect(() => {
    if (resumeOrder) {
      setCurrentOrder(resumeOrder);
      setSelectedStars(resumeOrder.stars);
      setUsernameInput(resumeOrder.telegramUsername);
      setBuyerComment(resumeOrder.buyerComment);
      setStep(resumeOrder.status === 'pending_payment' ? 3 : 4);
      setError(null);
    }
  }, [resumeOrder]);

  useEffect(() => {
    if (initialStars !== null && !resumeOrder) {
      setSelectedStars(initialStars);
      setCustomInput(String(initialStars));
      setStep(2);
      setError(null);
    }
  }, [initialStars, resumeOrder]);

  useEffect(() => {
    if (step !== 3 || !currentOrder) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [step, currentOrder]);

  const effectiveStars = selectedStars;
  const pricePreview = calculatePricePreview(settings, effectiveStars);
  const normalizedUsername = normalizeTelegramInput(usernameInput);
  const usernameValid =
    normalizedUsername.length > 0 && isValidTelegramUsername(normalizedUsername);

  const handleCopy = async (field: string, value: string) => {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedField(field);
      window.setTimeout(() => {
        setCopiedField((prev) => (prev === field ? null : prev));
      }, 1800);
    }
  };

  const handleCreateOrder = async () => {
    setError(null);
    if (!usernameValid) {
      setError('Укажите корректный @username (5–32 символа: латиница, цифры, _)');
      return;
    }
    setSubmitting(true);
    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          stars: effectiveStars,
          telegramUsername: normalizedUsername,
          buyerComment: buyerComment.trim(),
          clientId,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Не удалось создать заказ');
        return;
      }
      const order = data.order as OrderRecord;
      setCurrentOrder(order);
      onOrderCreatedOrUpdated(order);
      setStep(3);
    } catch {
      setError('Ошибка сети');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmPaid = async () => {
    if (!currentOrder) return;
    setError(null);
    setSubmitting(true);
    try {
      const response = await fetch(`/api/orders/${currentOrder.id}/mark-paid`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId,
          buyerComment: buyerComment.trim(),
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.error || 'Ошибка подтверждения');
        return;
      }
      const updated = data.order as OrderRecord;
      setCurrentOrder(updated);
      onOrderCreatedOrUpdated(updated);
      setStep(4);
    } catch {
      setError('Ошибка соединения');
    } finally {
      setSubmitting(false);
    }
  };

  const { paymentDetails } = settings;
  const orderIsExpired =
    currentOrder && new Date(currentOrder.expiresAt).getTime() <= nowMs;

  return (
    <div className="max-w-lg w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5 animate-soft-fade-up">
      {/* Header */}
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => {
            if (step === 2 && !initialStars) {
              setStep(1);
              setError(null);
            } else {
              onClearResume();
              onBack();
            }
          }}
          className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Назад</span>
        </button>

        <h1 className="font-display text-lg font-bold text-white truncate">
          {step === 3 ? 'Оплата' : step === 4 ? 'Заявка принята' : 'Оформление'}
        </h1>

        {step === 3 && currentOrder ? (
          <div className="h-9 px-3 rounded-full bg-white/[0.06] border border-white/10 text-amber-200 inline-flex items-center gap-1.5 text-xs font-mono tabular-nums shrink-0">
            <Clock className="w-3.5 h-3.5" />
            <span>{orderIsExpired ? '00:00' : formatCountdown(currentOrder.expiresAt, nowMs)}</span>
          </div>
        ) : (
          <div className="w-16 shrink-0" aria-hidden="true" />
        )}
      </div>

      {/* Minimal Stepper */}
      <div className="grid grid-cols-4 gap-2">
        {STEP_LABELS.map((item) => {
          const isActive = step === item.step;
          const isCompleted = step > item.step;
          return (
            <div key={item.step} className="space-y-1.5">
              <div
                className={`h-[2px] rounded-full transition-colors ${
                  isActive
                    ? 'bg-[#E5B94C]'
                    : isCompleted
                    ? 'bg-white/45'
                    : 'bg-white/12'
                }`}
              />
              <div
                className={`text-[11px] font-medium truncate ${
                  isActive ? 'text-amber-200' : isCompleted ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {item.label}
              </div>
            </div>
          );
        })}
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 px-4 py-3 rounded-xl bg-rose-500/12 border border-rose-400/25 text-rose-200 text-sm"
        >
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-300" />
          <span>{error}</span>
        </div>
      )}

      {/* Step 1: Compact Row Price Picker */}
      {step === 1 && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 overflow-hidden">
          <div className="divide-y divide-white/[0.07]">
            {activePackages.map((pkg) => {
              const total =
                typeof pkg.customPriceRub === 'number' && pkg.customPriceRub > 0
                  ? pkg.customPriceRub
                  : Math.ceil(pkg.stars * settings.pricePerStarRub);
              return (
                <button
                  key={pkg.id}
                  type="button"
                  onClick={() => {
                    setSelectedStars(pkg.stars);
                    setCustomInput(String(pkg.stars));
                    setStep(2);
                  }}
                  className="w-full h-12 px-4 sm:px-5 flex items-center justify-between hover:bg-white/[0.06] cursor-pointer transition-colors"
                >
                  <span className="inline-flex items-center gap-2 font-mono font-bold text-white tabular-nums">
                    <Star className="w-4 h-4 text-[#F5C451] fill-[#F5C451]" />
                    {formatNumber(pkg.stars)}
                  </span>
                  <span className="inline-flex items-center gap-2">
                    <span className="font-mono font-semibold text-amber-100 tabular-nums">
                      {formatRub(total)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-500" />
                  </span>
                </button>
              );
            })}
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const parsed = Math.round(Number(customInput) || 0);
              if (parsed >= settings.minCustomStars && parsed <= settings.maxCustomStars) {
                setSelectedStars(parsed);
                setStep(2);
              }
            }}
            className="p-3 bg-black/20 border-t border-white/10 flex gap-2"
          >
            <input
              type="number"
              inputMode="numeric"
              min={settings.minCustomStars}
              max={settings.maxCustomStars}
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder="Своё количество"
              className="flex-1 h-10 px-4 rounded-full bg-white/[0.06] border border-white/10 focus:border-amber-300/60 focus:outline-none text-sm font-mono text-white tabular-nums"
            />
            <button
              type="submit"
              className="h-10 px-5 rounded-full bg-[#E5B94C] text-slate-950 text-sm font-semibold cursor-pointer"
            >
              Далее
            </button>
          </form>
        </div>
      )}

      {/* Step 2: Recipient */}
      {step === 2 && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between pb-4 border-b border-white/10">
            <span className="inline-flex items-center gap-1.5 font-mono text-lg font-bold text-white tabular-nums">
              <Star className="w-4 h-4 text-[#F5C451] fill-[#F5C451]" />
              {formatNumber(effectiveStars)}
            </span>
            <span className="font-mono text-xl font-bold text-amber-100 tabular-nums">
              {formatRub(pricePreview.totalRub)}
            </span>
          </div>

          <div className="space-y-2">
            <label htmlFor="tg-username" className="text-sm font-medium text-slate-200">
              Telegram @username
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="tg-username"
                type="text"
                autoComplete="off"
                autoFocus
                value={usernameInput}
                onChange={(e) => {
                  setUsernameInput(e.target.value);
                  setError(null);
                }}
                placeholder="@username"
                className="w-full h-12 pl-10 pr-4 rounded-xl bg-black/30 border border-white/12 focus:border-amber-300/60 focus:outline-none text-base font-mono text-white"
              />
            </div>
            {usernameInput.trim().length > 0 && (
              <div className="text-xs min-h-[16px]">
                {usernameValid ? (
                  <span className="text-emerald-300 inline-flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    {normalizedUsername}
                  </span>
                ) : (
                  <span className="text-rose-300">5–32 символа: латиница, цифры, _</span>
                )}
              </div>
            )}
          </div>

          <div className="space-y-2">
            <label htmlFor="buyer-comment" className="text-sm font-medium text-slate-200">
              Комментарий <span className="text-slate-400 font-normal">(необязательно)</span>
            </label>
            <input
              id="buyer-comment"
              type="text"
              maxLength={240}
              value={buyerComment}
              onChange={(e) => setBuyerComment(e.target.value)}
              placeholder="Имя отправителя / банк"
              className="w-full h-11 px-4 rounded-xl bg-black/30 border border-white/12 focus:border-amber-300/60 focus:outline-none text-sm text-white"
            />
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={handleCreateOrder}
            className="w-full h-13 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] disabled:opacity-50 text-slate-950 font-bold text-base inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>{submitting ? 'Создаём…' : 'Перейти к оплате'}</span>
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>
      )}

      {/* Step 3: Payment Details */}
      {step === 3 && currentOrder && (
        <div className="rounded-2xl bg-[#1A2133]/80 backdrop-blur-xl border border-white/10 overflow-hidden">
          <div className="p-5 bg-white/[0.04] border-b border-white/10 flex items-center justify-between gap-4">
            <div className="space-y-0.5">
              <div className="text-xs font-mono text-slate-300">
                {currentOrder.orderCode} · {currentOrder.telegramUsername} ·{' '}
                {formatNumber(currentOrder.stars)} ★
              </div>
              <div className="font-mono text-2xl sm:text-3xl font-bold text-white tabular-nums">
                {formatRub(currentOrder.totalRub)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleCopy('amount', String(currentOrder.totalRub))}
              className="h-9 px-3.5 rounded-full bg-white/10 hover:bg-white/16 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              {copiedField === 'amount' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-300" />
                  <span>Ок</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Сумма</span>
                </>
              )}
            </button>
          </div>

          <div className="p-5 space-y-5">
            <div className="inline-flex p-1 rounded-full bg-black/30 border border-white/10">
              <button
                type="button"
                onClick={() => setPayMethodTab('card')}
                className={`h-8 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  payMethodTab === 'card'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <CreditCard className="w-3.5 h-3.5" />
                <span>Карта</span>
              </button>
              <button
                type="button"
                onClick={() => setPayMethodTab('sbp')}
                className={`h-8 px-4 rounded-full text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  payMethodTab === 'sbp'
                    ? 'bg-white/15 text-white'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>СБП</span>
              </button>
            </div>

            <div className="divide-y divide-white/[0.07]">
              <CopyRow
                icon={<Building2 className="w-4 h-4 text-slate-400" />}
                label="Банк"
                value={paymentDetails.bankName || '—'}
                copied={copiedField === 'bank'}
                onCopy={() => handleCopy('bank', paymentDetails.bankName)}
              />
              {payMethodTab === 'card' ? (
                <CopyRow
                  icon={<CreditCard className="w-4 h-4 text-slate-400" />}
                  label="Номер карты"
                  value={paymentDetails.cardNumber || '—'}
                  mono
                  copied={copiedField === 'card'}
                  onCopy={() =>
                    handleCopy('card', paymentDetails.cardNumber.replace(/\s+/g, ''))
                  }
                />
              ) : (
                <CopyRow
                  icon={<Phone className="w-4 h-4 text-slate-400" />}
                  label="СБП"
                  value={paymentDetails.sbpPhone || '—'}
                  mono
                  copied={copiedField === 'sbp'}
                  onCopy={() => handleCopy('sbp', paymentDetails.sbpPhone)}
                />
              )}
              <CopyRow
                icon={<User className="w-4 h-4 text-slate-400" />}
                label="Получатель"
                value={paymentDetails.recipientName || '—'}
                copied={copiedField === 'recipient'}
                onCopy={() => handleCopy('recipient', paymentDetails.recipientName)}
              />
              <CopyRow
                icon={<MessageCircle className="w-4 h-4 text-slate-400" />}
                label="Комментарий"
                value={currentOrder.orderCode}
                mono
                highlight
                copied={copiedField === 'code'}
                onCopy={() => handleCopy('code', currentOrder.orderCode)}
              />
            </div>

            {/* Huge "Оплатил" button + tiny understated "Помощь" link below */}
            <div className="space-y-3 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmPaid}
                className="w-full h-14 px-6 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] active:scale-[0.99] disabled:opacity-50 text-slate-950 font-display font-bold text-lg inline-flex items-center justify-center gap-2.5 transition-all cursor-pointer shadow-[0_10px_24px_-10px_rgba(229,185,76,0.55)]"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>{submitting ? 'Отправка…' : 'Оплатил'}</span>
              </button>

              <div className="flex justify-center">
                <button
                  type="button"
                  onClick={onGoSupport}
                  className="text-xs text-slate-400 hover:text-white underline underline-offset-4 transition-colors cursor-pointer px-3 py-1"
                >
                  Помощь
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Step 4: Confirmed */}
      {step === 4 && currentOrder && (
        <div className="rounded-2xl bg-[#1A2133]/80 backdrop-blur-xl border border-white/10 p-6 sm:p-8 text-center space-y-6">
          <div className="w-14 h-14 mx-auto rounded-full bg-emerald-400/12 border border-emerald-300/25 flex items-center justify-center text-emerald-300">
            <CheckCircle2 className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold text-white">
              {currentOrder.orderCode}
            </h2>
            <p className="text-sm text-slate-300">
              {ORDER_STATUS_META[currentOrder.status].label} ·{' '}
              <span className="font-mono">{currentOrder.telegramUsername}</span>
            </p>
          </div>

          <div className="flex items-center justify-center gap-6 py-3 border-y border-white/10 font-mono tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-lg font-bold text-white">
              <Star className="w-4 h-4 text-[#F5C451] fill-[#F5C451]" />
              {formatNumber(currentOrder.stars)}
            </span>
            <span className="text-lg font-bold text-amber-100">
              {formatRub(currentOrder.totalRub)}
            </span>
          </div>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={onGoOrders}
              className="w-full h-12 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-sm font-bold cursor-pointer"
            >
              Мои заказы
            </button>
            <div className="flex items-center justify-center gap-5 text-xs text-slate-400">
              <a
                href={getTelegramLink(settings.supportUsername)}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 hover:text-white transition-colors"
              >
                <span>Поддержка</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={onBack}
                className="hover:text-white transition-colors cursor-pointer"
              >
                К ценам
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CopyRow({
  icon,
  label,
  value,
  mono,
  highlight,
  copied,
  onCopy,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
  copied: boolean;
  onCopy: () => void;
}) {
  return (
    <div className="py-3 flex items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <span className="shrink-0">{icon}</span>
        <div className="min-w-0">
          <div className="text-[11px] text-slate-400">{label}</div>
          <div
            className={`text-sm sm:text-base truncate ${mono ? 'font-mono tabular-nums' : ''} ${
              highlight ? 'font-bold text-amber-200' : 'font-semibold text-white'
            }`}
          >
            {value}
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={onCopy}
        className="h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-xs text-slate-200 inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-emerald-300" />
        ) : (
          <Copy className="w-3.5 h-3.5 text-slate-400" />
        )}
        <span>{copied ? 'Ок' : 'Копировать'}</span>
      </button>
    </div>
  );
}

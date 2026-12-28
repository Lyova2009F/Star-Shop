import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  Star,
  XCircle,
} from 'lucide-react';
import type { OrderRecord, OrderStatus } from '../../shared/types.ts';
import { ORDER_STATUS_META } from '../../shared/types.ts';
import { formatDateTime, formatNumber, formatRub } from '../lib/format.ts';

interface OrdersViewProps {
  clientId: string;
  orders: OrderRecord[];
  onBack: () => void;
  onOrdersLoaded: (orders: OrderRecord[]) => void;
  onResumePayment: (order: OrderRecord) => void;
  onGoBuy: () => void;
}

function StatusIcon({ status }: { status: OrderStatus }) {
  if (status === 'completed') return <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />;
  if (status === 'cancelled') return <XCircle className="w-3.5 h-3.5 shrink-0" />;
  if (status === 'processing') return <RefreshCw className="w-3.5 h-3.5 shrink-0" />;
  return <Clock className="w-3.5 h-3.5 shrink-0" />;
}

export function OrdersView({
  clientId,
  orders,
  onBack,
  onOrdersLoaded,
  onResumePayment,
  onGoBuy,
}: OrdersViewProps) {
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [loading, setLoading] = useState(false);

  const fetchOrders = async (query: string, silent = false) => {
    if (!silent) setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) {
        params.set('query', query.trim());
      } else {
        params.set('clientId', clientId);
      }
      const res = await fetch(`/api/orders/mine?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.orders)) {
        onOrdersLoaded(data.orders);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    fetchOrders(activeQuery);
    const interval = window.setInterval(() => fetchOrders(activeQuery, true), 15000);
    return () => window.clearInterval(interval);
  }, [activeQuery, clientId]);

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    setActiveQuery(searchInput.trim());
  };

  return (
    <div className="max-w-2xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5 animate-soft-fade-up">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Назад</span>
        </button>

        <h1 className="font-display text-lg font-bold text-white">Мои заказы</h1>

        <button
          type="button"
          onClick={() => fetchOrders(activeQuery)}
          disabled={loading}
          aria-label="Обновить"
          className="h-9 w-9 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 inline-flex items-center justify-center cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="ST-123456 или @username"
            className="w-full h-11 pl-10 pr-4 rounded-full bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 focus:border-amber-300/60 focus:outline-none text-sm text-white"
          />
        </div>
        <button
          type="submit"
          className="h-11 px-5 rounded-full bg-white/10 hover:bg-white/16 border border-white/10 text-white text-sm font-medium cursor-pointer whitespace-nowrap"
        >
          Найти
        </button>
      </form>

      {orders.length === 0 ? (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-10 text-center space-y-4">
          <div className="w-12 h-12 mx-auto rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-slate-400">
            <Clock className="w-5 h-5" />
          </div>
          <p className="text-sm text-slate-300">
            {activeQuery ? 'Ничего не найдено' : 'Заказов за 30 дней нет'}
          </p>
          <button
            type="button"
            onClick={activeQuery ? () => { setSearchInput(''); setActiveQuery(''); } : onGoBuy}
            className="h-11 px-6 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <span>{activeQuery ? 'Мои заказы' : 'К ценам'}</span>
            {!activeQuery && <ArrowRight className="w-4 h-4" />}
          </button>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 divide-y divide-white/[0.07]">
          {orders.map((order) => {
            const meta = ORDER_STATUS_META[order.status];
            return (
              <div key={order.id} className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm">
                    <span className="font-mono font-bold text-white">{order.orderCode}</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="text-slate-400 tabular-nums">{formatDateTime(order.createdAt)}</span>
                    <span className="text-white/20" aria-hidden="true">·</span>
                    <span className="font-mono text-slate-200">{order.telegramUsername}</span>
                  </div>

                  <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.textClass}`}>
                    <StatusIcon status={order.status} />
                    {meta.label}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-4 font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1.5 text-white font-semibold">
                      <Star className="w-3.5 h-3.5 text-[#F5C451] fill-[#F5C451]" />
                      {formatNumber(order.stars)}
                    </span>
                    <span className="text-amber-100 font-semibold">
                      {formatRub(order.totalRub)}
                    </span>
                  </div>

                  {order.status === 'pending_payment' && (
                    <button
                      type="button"
                      onClick={() => onResumePayment(order)}
                      className="h-8 px-4 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                    >
                      <span>Оплатить</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {order.adminNote && (
                  <p className="text-xs text-slate-300">{order.adminNote}</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

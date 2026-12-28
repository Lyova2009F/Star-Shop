import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Check,
  CheckCircle2,
  Delete,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Send,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import type {
  AdminRole,
  AdminStatusResponse,
  OrderRecord,
  OrderStatus,
  StarPackage,
  StoreSettings,
} from '../../shared/types.ts';
import { ORDER_STATUS_META } from '../../shared/types.ts';
import { formatDateTime, formatNumber, formatRub } from '../lib/format.ts';

interface AdminViewProps {
  onBack: () => void;
  onSettingsUpdated: (settings: StoreSettings) => void;
}

type AdminTab = 'orders' | 'pricing' | 'payment' | 'telegram';

const ALL_STATUSES: OrderStatus[] = [
  'pending_payment',
  'paid_review',
  'processing',
  'completed',
  'cancelled',
];

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

export function AdminView({ onBack, onSettingsUpdated }: AdminViewProps) {
  const [token, setToken] = useState<string | null>(null);
  const [role, setRole] = useState<AdminRole>('admin');
  const [authStatus, setAuthStatus] = useState<AdminStatusResponse | null>(null);
  const [code, setCode] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('orders');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings | null>(null);
  const [telegramConfigured, setTelegramConfigured] = useState(false);

  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [testingTelegram, setTestingTelegram] = useState(false);
  const knownOrderIdsRef = useRef<Set<string> | null>(null);

  const fetchAuthStatus = async () => {
    try {
      const res = await fetch('/api/admin/status');
      if (res.ok) {
        const data = (await res.json()) as AdminStatusResponse;
        setAuthStatus(data);
        setTelegramConfigured(data.telegramConfigured);
      }
    } catch {
      setAuthError('Нет связи с сервером');
    }
  };

  useEffect(() => {
    fetchAuthStatus();
  }, []);

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3200);
  };

  const fetchAdminData = async (currentToken: string, silent = false) => {
    if (!silent) setLoadingData(true);
    try {
      const res = await fetch('/api/admin/orders', {
        headers: { Authorization: `Bearer ${currentToken}` },
      });
      if (res.status === 401) {
        setToken(null);
        setAuthError('Сессия истекла');
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      const fetchedOrders = (data.orders || []) as OrderRecord[];

      if (knownOrderIdsRef.current !== null) {
        const newOrders = fetchedOrders.filter(
          (o) => !knownOrderIdsRef.current!.has(o.id)
        );
        if (newOrders.length > 0) {
          showNotice(
            'success',
            `Новый заказ ${newOrders[0].orderCode} · ${formatNumber(newOrders[0].stars)} ★`
          );
        }
      }
      knownOrderIdsRef.current = new Set(fetchedOrders.map((o) => o.id));

      setOrders(fetchedOrders);
      if (data.role === 'superadmin' || data.role === 'admin') {
        setRole(data.role);
        if (data.role !== 'superadmin') {
          setTab((prev) => (prev === 'payment' || prev === 'telegram' ? 'orders' : prev));
        }
      }
      setTelegramConfigured(Boolean(data.telegramConfigured));
      if (data.settings) {
        setSettingsDraft((prev) =>
          !silent || !prev ? (data.settings as StoreSettings) : prev
        );
      }
    } finally {
      if (!silent) setLoadingData(false);
    }
  };

  useEffect(() => {
    if (!token) return;
    knownOrderIdsRef.current = null;
    fetchAdminData(token, false);
    const interval = window.setInterval(() => fetchAdminData(token, true), 10000);
    return () => window.clearInterval(interval);
  }, [token]);

  const submitPin = async (pinValue: string) => {
    if (pinValue.length < 4 || authLoading) return;
    setAuthError(null);
    setAuthLoading(true);
    const isBootstrap = authStatus && !authStatus.hasPassword && !authStatus.envLocked;
    try {
      const endpoint = isBootstrap ? '/api/admin/bootstrap' : '/api/admin/login';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: pinValue }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || 'Неверный код');
        setCode('');
        return;
      }
      setToken(data.token);
      if (data.role === 'superadmin' || data.role === 'admin') {
        setRole(data.role);
      }
      setTab('orders');
      setCode('');
    } catch {
      setAuthError('Ошибка соединения');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleKeypadDigit = (digit: string) => {
    if (code.length >= 4 || authLoading) return;
    setAuthError(null);
    const next = code + digit;
    setCode(next);
    if (next.length === 4) {
      void submitPin(next);
    }
  };

  const handleKeypadBackspace = () => {
    setCode((prev) => prev.slice(0, -1));
    setAuthError(null);
  };

  const handleLogout = async () => {
    if (token) {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      }).catch(() => {});
    }
    setToken(null);
    setRole('admin');
    setTab('orders');
    setOrders([]);
    knownOrderIdsRef.current = null;
    fetchAuthStatus();
  };

  const handleUpdateOrderStatus = async (orderId: string, status: OrderStatus) => {
    if (!token) return;
    const note = noteDrafts[orderId];
    const payload: { status: OrderStatus; adminNote?: string } = { status };
    if (note !== undefined) payload.adminNote = note;
    const res = await fetch(`/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showNotice('error', data.error || 'Ошибка обновления');
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === orderId ? (data.order as OrderRecord) : o)));
    showNotice('success', ORDER_STATUS_META[status].label);
  };

  const handleSaveNote = async (orderId: string) => {
    if (!token) return;
    const note = noteDrafts[orderId] ?? '';
    const res = await fetch(`/api/admin/orders/${orderId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ adminNote: note }),
    });
    const data = await res.json();
    if (!res.ok) {
      showNotice('error', data.error || 'Ошибка');
      return;
    }
    setOrders((prev) => prev.map((o) => (o.id === orderId ? (data.order as OrderRecord) : o)));
    showNotice('success', 'Сохранено');
  };

  const handleDeleteOrder = async (orderId: string) => {
    if (!token) return;
    const res = await fetch(`/api/admin/orders/${orderId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      showNotice('error', 'Ошибка удаления');
      return;
    }
    setOrders((prev) => prev.filter((o) => o.id !== orderId));
    showNotice('success', 'Удалено');
  };

  const handleSaveSettings = async () => {
    if (!token || !settingsDraft) return;
    setSavingSettings(true);
    const isSuper = role === 'superadmin';
    const payload = isSuper
      ? settingsDraft
      : {
          pricePerStarRub: settingsDraft.pricePerStarRub,
          minCustomStars: settingsDraft.minCustomStars,
          maxCustomStars: settingsDraft.maxCustomStars,
          packages: settingsDraft.packages,
        };
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        showNotice('error', data.error || 'Ошибка сохранения');
        return;
      }
      const saved = data.settings as StoreSettings;
      setSettingsDraft(saved);
      onSettingsUpdated(saved);
      showNotice('success', 'Сохранено');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleTestTelegram = async () => {
    if (!token) return;
    setTestingTelegram(true);
    try {
      const res = await fetch('/api/admin/test-telegram', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json();
      if (!res.ok) {
        showNotice('error', data.error || 'Не отправлено');
        return;
      }
      showNotice('success', 'Тест отправлен');
    } finally {
      setTestingTelegram(false);
    }
  };

  const updatePackage = (id: string, patch: Partial<StarPackage>) => {
    setSettingsDraft((prev) =>
      prev
        ? { ...prev, packages: prev.packages.map((p) => (p.id === id ? { ...p, ...patch } : p)) }
        : prev
    );
  };

  const addPackage = () => {
    setSettingsDraft((prev) =>
      prev
        ? {
            ...prev,
            packages: [
              ...prev.packages,
              {
                id: `pkg-${Date.now()}`,
                stars: 750,
                customPriceRub: null,
                label: '',
                popular: false,
                active: true,
              },
            ],
          }
        : prev
    );
  };

  const removePackage = (id: string) => {
    setSettingsDraft((prev) =>
      prev && prev.packages.length > 1
        ? { ...prev, packages: prev.packages.filter((p) => p.id !== id) }
        : prev
    );
  };

  // --- Secret 4-digit PIN Screen ---
  if (!token) {
    const isBootstrap = authStatus && !authStatus.hasPassword && !authStatus.envLocked;
    return (
      <div className="max-w-xs w-full mx-auto h-full flex flex-col justify-center px-4 py-6 animate-soft-fade-up">
        <div className="rounded-3xl bg-[#1A2133]/80 backdrop-blur-xl border border-white/10 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="w-9 h-9 rounded-full bg-white/[0.07] flex items-center justify-center text-amber-200">
              <Lock className="w-4 h-4" />
            </div>
            <button
              type="button"
              onClick={onBack}
              className="text-xs text-slate-400 hover:text-white cursor-pointer"
            >
              Закрыть
            </button>
          </div>

          <div className="text-center space-y-2">
            <h1 className="font-display text-lg font-bold text-white">
              {isBootstrap ? 'Задайте 4-значный код' : 'Код доступа'}
            </h1>

            {/* 4-dot PIN display */}
            <div className="flex items-center justify-center gap-3.5 py-2">
              {[0, 1, 2, 3].map((i) => (
                <span
                  key={i}
                  className={`w-3.5 h-3.5 rounded-full transition-all ${
                    i < code.length
                      ? 'bg-[#E5B94C] scale-110'
                      : 'bg-white/15 border border-white/15'
                  }`}
                />
              ))}
            </div>

            {/* Optional keyboard input for desktop */}
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={code}
              onChange={(e) => {
                const digits = e.target.value.replace(/\D/g, '').slice(0, 4);
                setCode(digits);
                setAuthError(null);
                if (digits.length === 4) {
                  void submitPin(digits);
                }
              }}
              aria-label="Четырёхзначный код"
              className="sr-only"
              autoFocus
            />
          </div>

          {authError && (
            <div className="flex items-center justify-center gap-1.5 text-rose-300 text-xs">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{authError}</span>
            </div>
          )}

          {/* Tactile numeric keypad */}
          <div className="grid grid-cols-3 gap-2.5">
            {KEYPAD.map((digit) => (
              <button
                key={digit}
                type="button"
                disabled={authLoading}
                onClick={() => handleKeypadDigit(digit)}
                className="h-12 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 text-white font-mono text-lg font-semibold transition-all cursor-pointer"
              >
                {digit}
              </button>
            ))}
            <div />
            <button
              type="button"
              disabled={authLoading}
              onClick={() => handleKeypadDigit('0')}
              className="h-12 rounded-full bg-white/[0.06] hover:bg-white/[0.12] active:scale-95 text-white font-mono text-lg font-semibold transition-all cursor-pointer"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleKeypadBackspace}
              aria-label="Стереть"
              className="h-12 rounded-full bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 flex items-center justify-center transition-colors cursor-pointer"
            >
              <Delete className="w-5 h-5" />
            </button>
          </div>
        </div>
      </div>
    );
  }

  const reviewCount = orders.filter((o) => o.status === 'paid_review').length;
  const pendingCount = orders.filter((o) => o.status === 'pending_payment').length;
  const completedOrders = orders.filter((o) => o.status === 'completed');
  const completedRevenue = completedOrders.reduce((sum, o) => sum + o.totalRub, 0);

  const filteredOrders = orders.filter((order) => {
    const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
    const q = searchQuery.trim().toLowerCase();
    const matchesQuery =
      !q ||
      order.orderCode.toLowerCase().includes(q) ||
      order.telegramUsername.toLowerCase().includes(q);
    return matchesStatus && matchesQuery;
  });

  return (
    <div className="max-w-5xl w-full mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-5 animate-soft-fade-up">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Витрина</span>
          </button>
          <h1 className="font-display text-lg sm:text-xl font-bold text-white">
            {role === 'superadmin' ? 'Главный админ' : 'Админ'}
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => fetchAdminData(token, false)}
            disabled={loadingData}
            aria-label="Обновить"
            className="h-9 w-9 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 inline-flex items-center justify-center cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="h-9 px-3.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Выйти</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-center gap-2 px-4 py-3 rounded-xl border text-sm ${
            notice.type === 'success'
              ? 'bg-emerald-500/12 border-emerald-400/25 text-emerald-200'
              : 'bg-rose-500/12 border-rose-400/25 text-rose-200'
          }`}
        >
          {notice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <AdminMetric label="На проверке" value={String(reviewCount)} highlight={reviewCount > 0} />
        <AdminMetric label="Ожидают" value={String(pendingCount)} />
        <AdminMetric label="Выполнено" value={String(completedOrders.length)} />
        <AdminMetric label="Выручка" value={formatRub(completedRevenue)} mono />
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 p-1 rounded-full bg-[#1A2133]/85 border border-white/10 w-fit max-w-full overflow-x-auto">
        <AdminTabBtn active={tab === 'orders'} onClick={() => setTab('orders')}>
          Заказы{reviewCount > 0 ? ` (${reviewCount})` : ''}
        </AdminTabBtn>
        <AdminTabBtn active={tab === 'pricing'} onClick={() => setTab('pricing')}>
          Цены
        </AdminTabBtn>
        {role === 'superadmin' && (
          <>
            <AdminTabBtn active={tab === 'payment'} onClick={() => setTab('payment')}>
              Реквизиты
            </AdminTabBtn>
            <AdminTabBtn active={tab === 'telegram'} onClick={() => setTab('telegram')}>
              Telegram
            </AdminTabBtn>
          </>
        )}
      </div>

      {/* ORDERS */}
      {tab === 'orders' && (
        <div className="space-y-3">
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Поиск ST- / @username"
              className="flex-1 h-10 px-4 rounded-full bg-[#1A2133]/75 border border-white/10 focus:border-amber-300/60 focus:outline-none text-sm text-white"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as OrderStatus | 'all')}
              className="h-10 px-4 rounded-full bg-[#1A2133] border border-white/10 focus:border-amber-300/60 focus:outline-none text-sm text-slate-100"
            >
              <option value="all">Все</option>
              {ALL_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {ORDER_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>

          {filteredOrders.length === 0 ? (
            <div className="rounded-2xl bg-[#1A2133]/75 border border-white/10 p-8 text-center text-sm text-slate-400">
              Заказов пока нет
            </div>
          ) : (
            <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 divide-y divide-white/[0.07]">
              {filteredOrders.map((order) => {
                const meta = ORDER_STATUS_META[order.status];
                const noteValue =
                  noteDrafts[order.id] !== undefined ? noteDrafts[order.id] : order.adminNote;
                return (
                  <div key={order.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1 text-sm">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-white">{order.orderCode}</span>
                          <span className="text-white/20">·</span>
                          <span className="text-slate-400 text-xs tabular-nums">
                            {formatDateTime(order.createdAt)}
                          </span>
                          <span className="text-white/20">·</span>
                          <span className="font-mono text-slate-200">{order.telegramUsername}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums">
                          <span className="inline-flex items-center gap-1 text-white font-semibold">
                            <Star className="w-3.5 h-3.5 text-[#F5C451] fill-[#F5C451]" />
                            {formatNumber(order.stars)}
                          </span>
                          <span className="text-amber-100 font-semibold">
                            {formatRub(order.totalRub)}
                          </span>
                          <span className={`font-sans text-xs font-medium ${meta.textClass}`}>
                            {meta.label}
                          </span>
                        </div>
                        {order.buyerComment && (
                          <div className="text-xs text-slate-400">{order.buyerComment}</div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(order.status === 'pending_payment' || order.status === 'paid_review') && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(order.id, 'processing')}
                            className="h-8 px-3.5 rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/30 text-sky-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Подтвердить
                          </button>
                        )}
                        {order.status !== 'completed' && order.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(order.id, 'completed')}
                            className="h-8 px-3.5 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-300/30 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Готово
                          </button>
                        )}
                        {order.status !== 'cancelled' && order.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(order.id, 'cancelled')}
                            className="h-8 px-2.5 rounded-full bg-rose-400/12 hover:bg-rose-400/22 border border-rose-300/25 text-rose-200 text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteOrder(order.id)}
                          aria-label="Удалить"
                          className="h-8 w-8 rounded-full bg-white/[0.06] hover:bg-rose-500/20 text-slate-400 hover:text-rose-200 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={noteValue}
                        onChange={(e) =>
                          setNoteDrafts((prev) => ({ ...prev, [order.id]: e.target.value }))
                        }
                        placeholder="Заметка клиенту"
                        className="flex-1 h-8 px-3.5 rounded-full bg-black/30 border border-white/10 focus:border-amber-300/50 focus:outline-none text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveNote(order.id)}
                        className="h-8 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs text-slate-200 cursor-pointer whitespace-nowrap"
                      >
                        Ок
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* PRICING */}
      {tab === 'pricing' && settingsDraft && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 sm:p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <DarkField label="Цена за 1 ★ (₽)">
              <input
                type="number"
                step="0.01"
                value={settingsDraft.pricePerStarRub}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, pricePerStarRub: Number(e.target.value) })
                }
                className="dark-input font-mono tabular-nums"
              />
            </DarkField>
            <DarkField label="Мин. звёзд">
              <input
                type="number"
                value={settingsDraft.minCustomStars}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    minCustomStars: Math.round(Number(e.target.value)),
                  })
                }
                className="dark-input font-mono tabular-nums"
              />
            </DarkField>
            <DarkField label="Макс. звёзд">
              <input
                type="number"
                value={settingsDraft.maxCustomStars}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    maxCustomStars: Math.round(Number(e.target.value)),
                  })
                }
                className="dark-input font-mono tabular-nums"
              />
            </DarkField>
          </div>

          <div className="space-y-2.5 border-t border-white/10 pt-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white">Пакеты</span>
              <button
                type="button"
                onClick={addPackage}
                className="h-8 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs text-white inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Добавить
              </button>
            </div>

            <div className="space-y-2">
              {settingsDraft.packages.map((pkg) => (
                <div
                  key={pkg.id}
                  className="p-3 rounded-xl bg-black/25 border border-white/[0.08] grid grid-cols-12 gap-2 items-center"
                >
                  <div className="col-span-4 sm:col-span-3">
                    <input
                      type="number"
                      value={pkg.stars}
                      onChange={(e) =>
                        updatePackage(pkg.id, { stars: Math.round(Number(e.target.value)) })
                      }
                      aria-label="Количество звёзд"
                      className="w-full h-9 px-2.5 rounded-lg bg-white/[0.05] border border-white/10 font-mono text-sm text-white tabular-nums"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-3">
                    <input
                      type="number"
                      value={pkg.customPriceRub ?? ''}
                      placeholder="Авто ₽"
                      onChange={(e) =>
                        updatePackage(pkg.id, {
                          customPriceRub: e.target.value ? Math.round(Number(e.target.value)) : null,
                        })
                      }
                      aria-label="Цена в рублях"
                      className="w-full h-9 px-2.5 rounded-lg bg-white/[0.05] border border-white/10 font-mono text-sm text-white tabular-nums"
                    />
                  </div>
                  <label className="col-span-2 sm:col-span-2 inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(pkg.popular)}
                      onChange={(e) => updatePackage(pkg.id, { popular: e.target.checked })}
                    />
                    Хит
                  </label>
                  <label className="col-span-2 sm:col-span-3 inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pkg.active}
                      onChange={(e) => updatePackage(pkg.id, { active: e.target.checked })}
                    />
                    <span className="hidden sm:inline">Вкл</span>
                  </label>
                  <div className="hidden sm:flex sm:col-span-1 justify-end">
                    <button
                      type="button"
                      onClick={() => removePackage(pkg.id)}
                      className="h-8 w-8 rounded-full text-slate-400 hover:text-rose-300 hover:bg-rose-500/15 inline-flex items-center justify-center cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="h-10 px-6 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingSettings ? '…' : 'Сохранить'}</span>
            </button>
          </div>
        </div>
      )}

      {/* PAYMENT (superadmin only) */}
      {role === 'superadmin' && tab === 'payment' && settingsDraft && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 sm:p-6 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <DarkField label="Название">
              <input
                type="text"
                value={settingsDraft.storeName}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, storeName: e.target.value })
                }
                className="dark-input"
              />
            </DarkField>
            <DarkField label="Поддержка (@username)">
              <input
                type="text"
                value={settingsDraft.supportUsername}
                onChange={(e) =>
                  setSettingsDraft({ ...settingsDraft, supportUsername: e.target.value })
                }
                className="dark-input font-mono"
              />
            </DarkField>
            <DarkField label="Банк">
              <input
                type="text"
                value={settingsDraft.paymentDetails.bankName}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    paymentDetails: { ...settingsDraft.paymentDetails, bankName: e.target.value },
                  })
                }
                className="dark-input"
              />
            </DarkField>
            <DarkField label="Получатель">
              <input
                type="text"
                value={settingsDraft.paymentDetails.recipientName}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    paymentDetails: {
                      ...settingsDraft.paymentDetails,
                      recipientName: e.target.value,
                    },
                  })
                }
                className="dark-input"
              />
            </DarkField>
            <DarkField label="Карта">
              <input
                type="text"
                value={settingsDraft.paymentDetails.cardNumber}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    paymentDetails: {
                      ...settingsDraft.paymentDetails,
                      cardNumber: e.target.value,
                    },
                  })
                }
                className="dark-input font-mono tabular-nums"
              />
            </DarkField>
            <DarkField label="СБП телефон">
              <input
                type="text"
                value={settingsDraft.paymentDetails.sbpPhone}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    paymentDetails: { ...settingsDraft.paymentDetails, sbpPhone: e.target.value },
                  })
                }
                className="dark-input font-mono tabular-nums"
              />
            </DarkField>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={savingSettings}
              onClick={handleSaveSettings}
              className="h-10 px-6 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>{savingSettings ? '…' : 'Сохранить'}</span>
            </button>
          </div>
        </div>
      )}

      {/* TELEGRAM (superadmin only) */}
      {role === 'superadmin' && tab === 'telegram' && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 sm:p-6 space-y-4 max-w-2xl">
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-white">
              <Bell className="w-5 h-5 text-amber-200" />
              <span className="font-semibold">
                {telegramConfigured ? 'Бот подключён' : 'Бот не подключён'}
              </span>
            </div>
            <button
              type="button"
              disabled={testingTelegram || !telegramConfigured}
              onClick={handleTestTelegram}
              className="h-9 px-4 rounded-full bg-[#E5B94C] disabled:bg-white/10 disabled:text-slate-400 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Тест</span>
            </button>
          </div>

          <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 font-mono text-xs text-slate-300 space-y-1">
            <div>TELEGRAM_BOT_TOKEN=...</div>
            <div>TELEGRAM_ADMIN_CHAT_ID=...</div>
          </div>
        </div>
      )}
    </div>
  );
}

function AdminMetric({
  label,
  value,
  mono,
  highlight,
}: {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-4 space-y-1">
      <div className="text-[11px] text-slate-400">{label}</div>
      <div
        className={`text-xl font-bold tabular-nums ${mono ? 'font-mono' : ''} ${
          highlight ? 'text-amber-200' : 'text-white'
        }`}
      >
        {value}
      </div>
    </div>
  );
}

function AdminTabBtn({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-8 px-4 rounded-full text-xs sm:text-sm font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
        active ? 'bg-[#E5B94C] text-slate-950 font-semibold' : 'text-slate-300 hover:text-white'
      }`}
    >
      {children}
    </button>
  );
}

function DarkField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-[11px] text-slate-400">{label}</span>
      {children}
    </label>
  );
}

import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Copy,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Star,
  Trash2,
  UserPlus,
  XCircle,
} from 'lucide-react';
import type {
  AdminRole,
  OrderRecord,
  OrderStatus,
  ReviewRecord,
  StarPackage,
  StoreSettings,
} from '../../shared/types.ts';
import { ORDER_STATUS_META } from '../../shared/types.ts';
import {
  copyToClipboard,
  formatDateTime,
  formatNumber,
  formatRub,
  getTelegramInitData,
} from '../lib/format.ts';
import {
  ADMIN_TELEGRAM_IDS,
  SUPERADMIN_TELEGRAM_ID,
  addTelegramAdmin,
  clearAdminSession,
  deleteAdminOrder,
  deleteAdminReview,
  fetchAdminOrders,
  fetchAdminReviews,
  fetchTelegramAdmins,
  getWorkerBaseUrl,
  loadPublicSettings,
  removeTelegramAdmin,
  requestTelegramAdminSession,
  saveReviewsUrl,
  saveStoreSettings,
  updateAdminOrder,
  verifyCurrentAdminSession,
  type AdminSession,
  type TelegramAdminRecord,
} from '../lib/firestoreStore.ts';
import {
  getNotificationPermission,
  isPushPrefEnabled,
  notifyAdminPaidOrder,
  playNotificationChime,
  registerNotificationServiceWorker,
  requestAdminNotificationPermission,
  sendTestBannerNotification,
  setPushPrefEnabled,
  type NotificationPermissionState,
} from '../lib/notifications.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';

interface AdminViewProps {
  initialSettings: StoreSettings;
  initialSettingsExist: boolean;
  onBack: () => void;
  onSettingsUpdated: (settings: StoreSettings) => void;
}

type AdminTab = 'orders' | 'reviews' | 'pricing' | 'payment' | 'telegram' | 'admins';

const ALL_STATUSES: OrderStatus[] = [
  'pending_payment',
  'paid_review',
  'processing',
  'completed',
  'cancelled',
];

export function AdminView({
  initialSettings,
  initialSettingsExist,
  onBack,
  onSettingsUpdated,
}: AdminViewProps) {
  const [authReady, setAuthReady] = useState(false);
  const [session, setSession] = useState<AdminSession | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [tab, setTab] = useState<AdminTab>('orders');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [reviews, setReviews] = useState<ReviewRecord[]>([]);
  const [reviewsUrlDraft, setReviewsUrlDraft] = useState<string>(initialSettings.reviewsUrl || '');
  const [savingReviewsUrl, setSavingReviewsUrl] = useState(false);
  const [copiedReviewId, setCopiedReviewId] = useState<string | null>(null);
  const [settingsDraft, setSettingsDraft] = useState<StoreSettings>(initialSettings);
  const [settingsExist, setSettingsExist] = useState<boolean>(initialSettingsExist);
  const [tgAdmins, setTgAdmins] = useState<TelegramAdminRecord[]>([]);
  const [newTgId, setNewTgId] = useState('');
  const [newTgLabel, setNewTgLabel] = useState('');
  const [savingTgAdmin, setSavingTgAdmin] = useState(false);

  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [loadingData, setLoadingData] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const knownPaidIdsRef = useRef<Set<string> | null>(null);
  const [pushPermission, setPushPermission] = useState<NotificationPermissionState>(() =>
    getNotificationPermission()
  );
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => isPushPrefEnabled());
  const pushEnabledRef = useRef(pushEnabled);

  useEffect(() => {
    pushEnabledRef.current = pushEnabled;
  }, [pushEnabled]);

  useEffect(() => {
    if (getNotificationPermission() === 'granted') {
      void registerNotificationServiceWorker();
    }
  }, []);

  const handleTogglePush = async () => {
    const currentPerm = getNotificationPermission();
    setPushPermission(currentPerm);
    if (currentPerm === 'unsupported') {
      const next = !pushEnabled;
      setPushEnabled(next);
      setPushPrefEnabled(next);
      if (next) playNotificationChime();
      showNotice(
        'success',
        next
          ? 'Звук включён. В Telegram пуши приходят от бота; для верхних пушей сайта откройте в Chrome/Safari.'
          : 'Звуковые уведомления выключены'
      );
      return;
    }
    if (currentPerm === 'denied') {
      showNotice('error', 'Уведомления заблокированы в настройках браузера.');
      return;
    }
    if (currentPerm !== 'granted') {
      const nextPerm = await requestAdminNotificationPermission();
      setPushPermission(nextPerm);
      if (nextPerm === 'granted') {
        setPushEnabled(true);
        const sent = await sendTestBannerNotification();
        showNotice(
          'success',
          sent ? 'Пуш-уведомления включены' : 'Разрешение получено (звук включён)'
        );
      } else {
        showNotice('error', 'Доступ к уведомлениям не выдан');
      }
      return;
    }
    const next = !pushEnabled;
    setPushEnabled(next);
    setPushPrefEnabled(next);
    if (next) {
      await registerNotificationServiceWorker();
      await sendTestBannerNotification();
      showNotice('success', 'Пуш-уведомления включены');
    } else {
      showNotice('success', 'Пуш-уведомления выключены');
    }
  };

  const workerUrl = getWorkerBaseUrl();

  const showNotice = (type: 'success' | 'error', text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev));
    }, 3400);
  };

  const autoTgAttemptedRef = useRef(false);
  const [deniedTgId, setDeniedTgId] = useState<string | null>(null);
  const initData = getTelegramInitData();

  const tryTelegramLogin = async () => {
    const rawInitData = getTelegramInitData();
    if (!rawInitData) return;
    setAuthLoading(true);
    setAuthError(null);
    setDeniedTgId(null);
    try {
      const result = await requestTelegramAdminSession(rawInitData);
      if (!result.ok) {
        if (result.status === 403) {
          setDeniedTgId(result.tgId || null);
          setAuthError('У этого Telegram-аккаунта нет доступа к админ-панели.');
        } else {
          setAuthError(result.error);
        }
        return;
      }
      setSession(result.data);
      if (result.data.role !== 'superadmin') {
        setTab((prev) => (prev === 'admins' ? 'orders' : prev));
      }
    } catch {
      setAuthError('Не удалось подтвердить вход через Telegram');
    } finally {
      setAuthLoading(false);
      setAuthReady(true);
    }
  };

  useEffect(() => {
    void (async () => {
      const existing = await verifyCurrentAdminSession();
      if (existing) {
        setSession(existing);
        if (existing.role !== 'superadmin') {
          setTab((prev) => (prev === 'admins' ? 'orders' : prev));
        }
        setAuthReady(true);
        return;
      }
      if (getTelegramInitData() && !autoTgAttemptedRef.current) {
        autoTgAttemptedRef.current = true;
        await tryTelegramLogin();
        return;
      }
      setAuthReady(true);
    })();
  }, []);

  const role = session?.role ?? null;

  const refreshAll = async (silent = false) => {
    if (!session) return;
    if (!silent) setLoadingData(true);
    try {
      const [settingsRes, fetchedOrders, fetchedReviews] = await Promise.all([
        loadPublicSettings(),
        fetchAdminOrders(),
        fetchAdminReviews(),
      ]);

      const paidNow = fetchedOrders.filter((o) => o.status === 'paid_review');
      if (knownPaidIdsRef.current !== null) {
        const freshPaid = paidNow.filter((o) => !knownPaidIdsRef.current!.has(o.id));
        if (freshPaid.length > 0) {
          showNotice(
            'success',
            `Оплата подтверждена: ${freshPaid[0].orderCode} · ${formatNumber(freshPaid[0].stars)} ★`
          );
          if (pushEnabledRef.current) {
            if (getNotificationPermission() === 'granted') {
              void notifyAdminPaidOrder(freshPaid[0]);
            } else {
              playNotificationChime();
            }
          }
        }
      }
      knownPaidIdsRef.current = new Set(paidNow.map((o) => o.id));
      setOrders(fetchedOrders);
      setReviews(fetchedReviews);

      if (!silent) {
        setSettingsDraft(settingsRes.settings);
        setReviewsUrlDraft(settingsRes.settings.reviewsUrl || '');
        setSettingsExist(settingsRes.exists);
      }

      if (session.role === 'superadmin') {
        const list = await fetchTelegramAdmins().catch(() => null);
        if (list) setTgAdmins(list);
      }
    } catch (err) {
      if (!silent) {
        showNotice('error', err instanceof Error ? err.message : 'Не удалось загрузить данные');
      }
    } finally {
      if (!silent) setLoadingData(false);
    }
  };

  useEffect(() => {
    if (!authReady || !session) return;
    knownPaidIdsRef.current = null;
    void refreshAll(false);

    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshAll(true);
      }
    }, 10000);

    return () => window.clearInterval(timer);
  }, [authReady, session?.tgId, session?.role]);

  const handleSaveReviewsUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!role) return;
    setSavingReviewsUrl(true);
    try {
      const cleanUrl = await saveReviewsUrl(
        reviewsUrlDraft,
        settingsDraft,
        settingsExist
      );
      setReviewsUrlDraft(cleanUrl);
      const nextSettings = { ...settingsDraft, reviewsUrl: cleanUrl };
      setSettingsDraft(nextSettings);
      setSettingsExist(true);
      onSettingsUpdated(nextSettings);
      showNotice('success', cleanUrl ? 'Ссылка на отзывы сохранена' : 'Ссылка удалена');
    } catch (err) {
      const msg =
        err instanceof Error && !err.message.startsWith('{')
          ? err.message
          : 'Ошибка сохранения ссылки';
      showNotice('error', msg);
    } finally {
      setSavingReviewsUrl(false);
    }
  };

  const handleCopyReview = async (review: ReviewRecord) => {
    const starsStr = '★'.repeat(review.rating);
    const formatted = [
      review.author ? `${review.author} · ${starsStr}` : starsStr,
      review.text,
    ].join('\n');
    if (await copyToClipboard(formatted)) {
      setCopiedReviewId(review.id);
      showNotice('success', 'Отзыв скопирован');
      window.setTimeout(() => {
        setCopiedReviewId((prev) => (prev === review.id ? null : prev));
      }, 1800);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    try {
      await deleteAdminReview(reviewId);
      setReviews((prev) => prev.filter((r) => r.id !== reviewId));
      showNotice('success', 'Отзыв удалён');
    } catch {
      showNotice('error', 'Ошибка удаления отзыва');
    }
  };

  const handleLogout = () => {
    clearAdminSession();
    setSession(null);
    setTab('orders');
    setOrders([]);
    setReviews([]);
    setTgAdmins([]);
    knownPaidIdsRef.current = null;
  };

  const handleUpdateOrderStatus = async (order: OrderRecord, status: OrderStatus) => {
    const note = noteDrafts[order.id];
    const patch: { status: OrderStatus; adminNote?: string } = { status };
    if (note !== undefined) patch.adminNote = note;
    try {
      await updateAdminOrder(order.clientId, order.id, patch);
      setOrders((prev) =>
        prev.map((o) =>
          o.id === order.id
            ? { ...o, status, ...(note !== undefined ? { adminNote: note } : {}) }
            : o
        )
      );
      showNotice('success', ORDER_STATUS_META[status].label);
    } catch {
      showNotice('error', 'Ошибка обновления');
    }
  };

  const handleSaveNote = async (order: OrderRecord) => {
    const note = noteDrafts[order.id] ?? '';
    try {
      await updateAdminOrder(order.clientId, order.id, { adminNote: note });
      setOrders((prev) =>
        prev.map((o) => (o.id === order.id ? { ...o, adminNote: note } : o))
      );
      showNotice('success', 'Сохранено');
    } catch {
      showNotice('error', 'Ошибка сохранения заметки');
    }
  };

  const handleDeleteOrder = async (order: OrderRecord) => {
    try {
      await deleteAdminOrder(order.clientId, order.id);
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      showNotice('success', 'Удалено');
    } catch {
      showNotice('error', 'Ошибка удаления');
    }
  };

  const handleSaveSettings = async () => {
    if (!role) return;
    setSavingSettings(true);
    try {
      const saved = await saveStoreSettings(settingsDraft, settingsExist);
      setSettingsDraft(saved);
      setSettingsExist(true);
      onSettingsUpdated(saved);
      showNotice('success', 'Сохранено в Cloudflare KV');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка сохранения';
      showNotice('error', msg);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAddTgAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (role !== 'superadmin') return;
    setSavingTgAdmin(true);
    try {
      const list = await addTelegramAdmin(newTgId, newTgLabel);
      setTgAdmins(list);
      setNewTgId('');
      setNewTgLabel('');
      showNotice('success', 'Админ добавлен');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Ошибка добавления админа';
      showNotice('error', msg);
    } finally {
      setSavingTgAdmin(false);
    }
  };

  const handleRemoveTgAdmin = async (tgId: string) => {
    if (role !== 'superadmin') return;
    try {
      const list = await removeTelegramAdmin(tgId);
      setTgAdmins(list);
      showNotice('success', 'Админ удалён');
    } catch {
      showNotice('error', 'Ошибка удаления админа');
    }
  };

  const updatePackage = (id: string, patch: Partial<StarPackage>) => {
    setSettingsDraft((prev) => ({
      ...prev,
      packages: prev.packages.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  };

  const addPackage = () => {
    setSettingsDraft((prev) => ({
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
    }));
  };

  const removePackage = (id: string) => {
    setSettingsDraft((prev) =>
      prev.packages.length > 1
        ? { ...prev, packages: prev.packages.filter((p) => p.id !== id) }
        : prev
    );
  };

  // --- Auth loading ---
  if (!authReady) {
    return (
      <div className="max-w-xs w-full mx-auto h-full flex items-center justify-center px-4 py-6">
        <div className="text-sm text-slate-400">Проверка доступа…</div>
      </div>
    );
  }

  // --- Telegram-ID Gate (zero Google, zero Firebase!) ---
  if (!session || !role) {
    const inTelegram = Boolean(initData);
    return (
      <div className="max-w-sm w-full mx-auto h-full flex flex-col justify-center px-4 py-6 animate-soft-fade-up">
        <div className="rounded-3xl bg-[#1A2133]/85 backdrop-blur-xl border border-white/10 p-6 space-y-5">
          <div className="flex items-center justify-between">
            <div className="w-10 h-10 rounded-full bg-amber-300/12 border border-amber-300/20 flex items-center justify-center text-amber-200">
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

          <div className="space-y-1.5">
            <h1 className="font-display text-lg font-bold text-white">Панель управления</h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              {inTelegram
                ? 'Вход проверяется автоматически по вашему Telegram ID — без паролей и почты.'
                : 'Откройте магазин через Telegram-бота — вход выполнится автоматически по вашему Telegram ID.'}
            </p>
          </div>

          {deniedTgId && (
            <div className="p-3 rounded-xl bg-black/30 border border-white/10 text-xs text-slate-300">
              Ваш Telegram ID: <code className="font-mono text-amber-100">{deniedTgId}</code>
            </div>
          )}

          {authError && (
            <div className="flex items-start gap-1.5 text-rose-300 text-xs leading-relaxed">
              <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              <span>{authError}</span>
            </div>
          )}

          {inTelegram ? (
            <button
              type="button"
              disabled={authLoading}
              onClick={() => void tryTelegramLogin()}
              className="w-full h-12 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] disabled:opacity-60 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <Shield className="w-4 h-4" />
              <span>{authLoading ? 'Проверка Telegram ID…' : 'Войти через Telegram'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onBack}
              className="w-full h-11 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-slate-200 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>На витрину</span>
            </button>
          )}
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
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="h-9 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/10 text-slate-200 text-sm font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Витрина</span>
          </button>
          <div className="min-w-0">
            <h1 className="font-display text-lg sm:text-xl font-bold text-white truncate">
              Админ-панель
            </h1>
            <div className="text-[11px] font-mono text-slate-400 truncate">
              ID {session.tgId}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleTogglePush()}
            aria-label="Уведомления"
            className={`h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap ${
              pushEnabled
                ? 'bg-emerald-500/18 border-emerald-400/35 text-emerald-200'
                : 'bg-amber-400/15 hover:bg-amber-400/25 border-amber-300/30 text-amber-100'
            }`}
          >
            {pushEnabled ? (
              <Bell className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <BellOff className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>{pushEnabled ? 'Пуши вкл' : 'Пуши'}</span>
          </button>
          <button
            type="button"
            onClick={() => void refreshAll(false)}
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

      {!settingsExist && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 rounded-xl bg-amber-400/12 border border-amber-300/25 text-amber-100 text-sm">
          <span>Настройки магазина ещё не сохранены в Cloudflare KV.</span>
          <button
            type="button"
            disabled={savingSettings}
            onClick={handleSaveSettings}
            className="h-8 px-4 rounded-full bg-[#E5B94C] text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{savingSettings ? '…' : 'Сохранить сейчас'}</span>
          </button>
        </div>
      )}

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
        <AdminTabBtn active={tab === 'reviews'} onClick={() => setTab('reviews')}>
          Отзывы{reviews.length > 0 ? ` (${reviews.length})` : ''}
        </AdminTabBtn>
        <AdminTabBtn active={tab === 'pricing'} onClick={() => setTab('pricing')}>
          Цены
        </AdminTabBtn>
        <AdminTabBtn active={tab === 'telegram'} onClick={() => setTab('telegram')}>
          Уведомления
        </AdminTabBtn>
        <AdminTabBtn active={tab === 'payment'} onClick={() => setTab('payment')}>
          Реквизиты
        </AdminTabBtn>
        {role === 'superadmin' && (
          <AdminTabBtn active={tab === 'admins'} onClick={() => setTab('admins')}>
            Админы
          </AdminTabBtn>
        )}
      </div>

      {/* REVIEWS */}
      {tab === 'reviews' && (
        <div className="space-y-4 max-w-3xl">
          <form
            onSubmit={handleSaveReviewsUrl}
            className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 space-y-3"
          >
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-white">Ссылка на отзывы</h2>
              <p className="text-xs text-slate-400">
                Покупатели попадут сюда при нажатии кнопки «Перейти к отзывам».
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={reviewsUrlDraft}
                onChange={(e) => setReviewsUrlDraft(e.target.value)}
                placeholder="https://t.me/ваш_канал_с_отзывами"
                className="flex-1 h-10 px-4 rounded-xl bg-black/30 border border-white/10 focus:border-amber-300/60 focus:outline-none text-xs sm:text-sm font-mono text-white"
              />
              <button
                type="submit"
                disabled={savingReviewsUrl}
                className="h-10 px-5 rounded-xl bg-[#E5B94C] hover:bg-[#ECC766] disabled:opacity-60 text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>{savingReviewsUrl ? '…' : 'Сохранить'}</span>
              </button>
            </div>
          </form>

          {reviews.length === 0 ? (
            <div className="rounded-2xl bg-[#1A2133]/75 border border-white/10 p-8 text-center text-sm text-slate-400">
              Новых отзывов пока нет
            </div>
          ) : (
            <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 divide-y divide-white/[0.07]">
              {reviews.map((rev) => (
                <div key={rev.id} className="p-4 sm:p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="inline-flex items-center gap-0.5 text-[#F5C451]">
                        {Array.from({ length: rev.rating }).map((_, idx) => (
                          <Star key={idx} className="w-3.5 h-3.5 fill-[#F5C451]" />
                        ))}
                      </span>
                      <span className="font-mono text-slate-200">
                        {rev.author || 'Без имени'}
                      </span>
                      <span className="text-white/20">·</span>
                      <span className="text-slate-400 tabular-nums">
                        {formatDateTime(rev.createdAt)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleCopyReview(rev)}
                        className="h-8 px-3 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-xs text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedReviewId === rev.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedReviewId === rev.id ? 'Скопировано' : 'Копировать'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteReview(rev.id)}
                        aria-label="Удалить отзыв"
                        className="h-8 w-8 rounded-full bg-white/[0.06] hover:bg-rose-500/20 text-slate-400 hover:text-rose-200 inline-flex items-center justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="text-sm text-slate-100 whitespace-pre-wrap leading-relaxed">
                    {rev.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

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
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {(order.status === 'pending_payment' || order.status === 'paid_review') && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrderStatus(order, 'processing')}
                            className="h-8 px-3.5 rounded-full bg-sky-400/20 hover:bg-sky-400/30 border border-sky-300/30 text-sky-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Подтвердить
                          </button>
                        )}
                        {order.status !== 'completed' && order.status !== 'cancelled' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrderStatus(order, 'completed')}
                            className="h-8 px-3.5 rounded-full bg-emerald-400/20 hover:bg-emerald-400/30 border border-emerald-300/30 text-emerald-200 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Готово
                          </button>
                        )}
                        {order.status !== 'cancelled' && order.status !== 'completed' && (
                          <button
                            type="button"
                            onClick={() => void handleUpdateOrderStatus(order, 'cancelled')}
                            className="h-8 px-2.5 rounded-full bg-rose-400/12 hover:bg-rose-400/22 border border-rose-300/25 text-rose-200 text-xs inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeleteOrder(order)}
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
                        onClick={() => void handleSaveNote(order)}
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
      {tab === 'pricing' && (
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

      {/* PAYMENT (full edit access for any signed-in admin — no recipient name) */}
      {tab === 'payment' && (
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
            <DarkField label="Банк (для СБП)">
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
            <DarkField label="Карта (Альфа-Банк)">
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
            <DarkField label="Таймер оплаты (мин)">
              <input
                type="number"
                min={5}
                max={180}
                value={settingsDraft.paymentDetails.orderTtlMinutes}
                onChange={(e) =>
                  setSettingsDraft({
                    ...settingsDraft,
                    paymentDetails: {
                      ...settingsDraft.paymentDetails,
                      orderTtlMinutes: Math.round(Number(e.target.value) || 30),
                    },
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

      {/* NOTIFICATIONS & TELEGRAM WORKER (push controls for all admins; Worker info for superadmin) */}
      {tab === 'telegram' && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 sm:p-6 space-y-4 max-w-2xl">
          <div className="p-4 rounded-xl bg-white/[0.04] border border-white/10 space-y-3">
            <div className="text-sm font-semibold text-white">Пуш-уведомления на телефон</div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Когда сайт открыт на телефоне (или добавлен на экран «Домой»), верхние уведомления
              приходят с вибрацией и звуком. Если браузер полностью закрыт или открыт внутри
              Telegram — пуш сверху мгновенно доставляет Telegram-бот.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => void handleTogglePush()}
                className={`h-9 px-4 rounded-full text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  pushEnabled
                    ? 'bg-emerald-400/20 border border-emerald-300/30 text-emerald-200'
                    : 'bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950'
                }`}
              >
                <Bell className="w-3.5 h-3.5" />
                <span>{pushEnabled ? 'Уведомления включены' : 'Включить пуш-уведомления'}</span>
              </button>
              <button
                type="button"
                onClick={() => void sendTestBannerNotification()}
                className="h-9 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/10 text-slate-200 text-xs font-medium cursor-pointer"
              >
                Тест уведомления
              </button>
              <PWAInstallButton />
            </div>
          </div>

          <div className="flex items-center gap-2.5 text-white pt-1">
            <Bell className="w-5 h-5 text-amber-200" />
            <span className="font-semibold">
              {workerUrl ? 'Cloudflare Worker подключён' : 'Cloudflare Worker не задан'}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 font-mono text-xs text-slate-300 space-y-1.5 break-all">
            <div className="text-slate-400">Публичный адрес Worker:</div>
            <div className="text-amber-100">{workerUrl}</div>
          </div>

          <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 font-mono text-[11px] text-slate-300 space-y-1">
            <div className="text-slate-400 mb-1">Разрешённые Telegram ID для админки (полный доступ):</div>
            <div>{[SUPERADMIN_TELEGRAM_ID, ...ADMIN_TELEGRAM_IDS].join(', ')}</div>
          </div>

          <div className="p-3.5 rounded-xl bg-black/30 border border-white/10 font-mono text-[11px] text-slate-300 space-y-1">
            <div className="text-slate-400 mb-1">Настройка в панели Cloudflare Worker:</div>
            <div>Binding (KV namespace): STORE_KV</div>
            <div>Secret: BOT_TOKEN=...</div>
            <div>Secret: WEBHOOK_SECRET=...</div>
            <div>Text: SITE_URL=https://lyova2009f.github.io/Star-Shop/</div>
            <div>Text: TELEGRAM_ADMIN_CHAT_ID=...</div>
          </div>
        </div>
      )}

      {/* ADMINS (main boss only) */}
      {role === 'superadmin' && tab === 'admins' && (
        <div className="rounded-2xl bg-[#1A2133]/75 backdrop-blur-xl border border-white/10 p-5 sm:p-6 space-y-5 max-w-2xl">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-white">Управление админами</h2>
            <p className="text-xs text-slate-400">
              Добавьте Telegram ID помощника — после входа он получит полный доступ к заказам,
              отзывам, ценам и реквизитам. Добавлять и удалять админов может только главный босс.
            </p>
          </div>

          <form onSubmit={handleAddTgAdmin} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              inputMode="numeric"
              required
              value={newTgId}
              onChange={(e) => setNewTgId(e.target.value.replace(/\D/g, '').slice(0, 20))}
              placeholder="Telegram ID (цифры)"
              className="sm:col-span-5 h-10 px-3.5 rounded-xl bg-black/30 border border-white/10 focus:border-amber-300/60 focus:outline-none text-xs font-mono text-white"
            />
            <input
              type="text"
              value={newTgLabel}
              onChange={(e) => setNewTgLabel(e.target.value)}
              placeholder="Имя или заметка"
              maxLength={48}
              className="sm:col-span-4 h-10 px-3.5 rounded-xl bg-black/30 border border-white/10 focus:border-amber-300/60 focus:outline-none text-xs text-white"
            />
            <button
              type="submit"
              disabled={savingTgAdmin}
              className="sm:col-span-3 h-10 px-3 rounded-xl bg-[#E5B94C] hover:bg-[#ECC766] disabled:opacity-60 text-slate-950 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{savingTgAdmin ? '…' : 'Добавить'}</span>
            </button>
          </form>

          <div className="divide-y divide-white/[0.07] border-t border-white/10">
            <div className="py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm text-white font-mono">{SUPERADMIN_TELEGRAM_ID}</div>
                <div className="text-[11px] text-amber-200/80">Главный босс (постоянный)</div>
              </div>
            </div>
            {ADMIN_TELEGRAM_IDS.map((baseId) => (
              <div key={baseId} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-white font-mono">{baseId}</div>
                  <div className="text-[11px] text-slate-400">Базовый админ (задан в Worker)</div>
                </div>
              </div>
            ))}
            {tgAdmins.map((item) => (
              <div key={item.tgId} className="py-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm text-white font-mono">{item.tgId}</div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {item.label || 'Добавленный админ'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleRemoveTgAdmin(item.tgId)}
                  aria-label="Удалить админа"
                  className="h-8 w-8 rounded-full bg-white/[0.06] hover:bg-rose-500/20 text-slate-400 hover:text-rose-200 inline-flex items-center justify-center cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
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

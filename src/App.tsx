import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrderRecord, PublicStoreConfig, StoreSettings } from '../shared/types.ts';
import { getBuyerAuthHeaders, getOrCreateClientId, notifyTelegramReady } from './lib/format.ts';
import { AdminView } from './components/AdminView.tsx';
import { BuyFlowView } from './components/BuyFlowView.tsx';
import { CosmicBackdrop } from './components/CosmicBackdrop.tsx';
import { HomeView, type AppView } from './components/HomeView.tsx';
import { InfoView } from './components/InfoView.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { StarMark } from './components/StarMark.tsx';
import { SupportView } from './components/SupportView.tsx';

const FALLBACK_SETTINGS: StoreSettings = {
  storeName: 'StarWish',
  supportUsername: '@devstar17',
  pricePerStarRub: 1.75,
  minCustomStars: 50,
  maxCustomStars: 25000,
  packages: [
    { id: 'pkg-50', stars: 50, customPriceRub: 95, label: 'Старт', active: true },
    { id: 'pkg-100', stars: 100, customPriceRub: 179, label: 'Базовый', active: true },
    { id: 'pkg-250', stars: 250, customPriceRub: 435, label: 'Удобный', active: true },
    { id: 'pkg-500', stars: 500, customPriceRub: 849, label: 'Популярный', popular: true, active: true },
    { id: 'pkg-1000', stars: 1000, customPriceRub: 1649, label: 'Выгодный', active: true },
    { id: 'pkg-2500', stars: 2500, customPriceRub: 3990, label: 'Крупный', active: true },
    { id: 'pkg-5000', stars: 5000, customPriceRub: 7750, label: 'Максимальный', active: true },
  ],
  paymentDetails: {
    bankName: 'Альфа-Банк / Т-Банк (Тинькофф)',
    cardNumber: '2200 1539 3227 3593',
    sbpPhone: '+7 917 432-92-82',
    recipientName: 'Динар Ш.',
    transferNoteHint: '',
    orderTtlMinutes: 30,
  },
};

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [view, setView] = useState<AppView>('home');
  const [clientId] = useState<string>(() => getOrCreateClientId());
  const [settings, setSettings] = useState<StoreSettings>(FALLBACK_SETTINGS);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [initialStars, setInitialStars] = useState<number | null>(null);
  const [resumeOrder, setResumeOrder] = useState<OrderRecord | null>(null);

  // Secret 3-tap trigger on top "StarWish" title to open admin panel
  const tapCountRef = useRef(0);
  const tapResetTimerRef = useRef<number | null>(null);

  const handleBrandTap = () => {
    tapCountRef.current += 1;
    if (tapResetTimerRef.current) {
      window.clearTimeout(tapResetTimerRef.current);
    }
    if (tapCountRef.current >= 3) {
      tapCountRef.current = 0;
      setView('admin');
      return;
    }
    tapResetTimerRef.current = window.setTimeout(() => {
      tapCountRef.current = 0;
      if (view !== 'home') {
        setView('home');
      }
    }, 650);
  };

  const handleSplashComplete = useCallback(() => {
    setShowSplash(false);
  }, []);

  const loadConfig = async () => {
    try {
      const res = await fetch('/api/config');
      if (res.ok) {
        const data = (await res.json()) as PublicStoreConfig;
        if (data.settings) {
          setSettings(data.settings);
        }
      }
    } catch {
      // keep fallback settings
    }
  };

  const loadMyOrders = async () => {
    try {
      const res = await fetch(`/api/orders/mine?clientId=${encodeURIComponent(clientId)}`, {
        headers: getBuyerAuthHeaders(),
      });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.orders)) {
          setOrders(data.orders);
        }
      }
    } catch {
      // ignore transient boot error
    }
  };

  useEffect(() => {
    notifyTelegramReady();
    loadConfig();
    loadMyOrders();
    return () => {
      if (tapResetTimerRef.current) {
        window.clearTimeout(tapResetTimerRef.current);
      }
    };
  }, [clientId]);

  const handleNavigate = (next: AppView) => {
    if (next === 'buy' || next === 'home') {
      setResumeOrder(null);
      setInitialStars(null);
    }
    setView(next);
  };

  const handleSelectStarsFromHome = (stars: number) => {
    setResumeOrder(null);
    setInitialStars(stars);
    setView('buy');
  };

  const handleResumePayment = (order: OrderRecord) => {
    setInitialStars(null);
    setResumeOrder(order);
    setView('buy');
  };

  const handleOrderCreatedOrUpdated = (order: OrderRecord) => {
    setOrders((prev) => {
      const exists = prev.some((o) => o.id === order.id);
      if (exists) {
        return prev.map((o) => (o.id === order.id ? order : o));
      }
      return [order, ...prev];
    });
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden flex flex-col text-slate-100">
      <CosmicBackdrop />

      {showSplash && <SplashScreen onComplete={handleSplashComplete} />}

      {/* Minimal Top Bar — NO Admin button; triple-tap "StarWish" to open Admin */}
      <header className="relative z-20 h-14 shrink-0 px-4 sm:px-6 flex items-center justify-center">
        <button
          type="button"
          onClick={handleBrandTap}
          className="inline-flex items-center gap-2 font-display text-lg font-bold tracking-[-0.02em] text-white whitespace-nowrap shrink-0 cursor-pointer select-none hover:opacity-90 transition-opacity"
        >
          <StarMark className="w-5 h-5 text-[#F5C451] shrink-0" />
          <span>{settings.storeName}</span>
        </button>
      </header>

      {/* Main Content */}
      <main
        className={`relative z-10 flex-1 min-h-0 w-full ${
          view === 'home' ? 'overflow-hidden' : 'overflow-y-auto dark-scroll'
        }`}
      >
        {view === 'home' ? (
          <HomeView
            settings={settings}
            ordersCount={orders.length}
            onNavigate={handleNavigate}
            onSelectStars={handleSelectStarsFromHome}
          />
        ) : view === 'buy' ? (
          <BuyFlowView
            settings={settings}
            clientId={clientId}
            initialStars={initialStars}
            resumeOrder={resumeOrder}
            onClearResume={() => setResumeOrder(null)}
            onBack={() => handleNavigate('home')}
            onOrderCreatedOrUpdated={handleOrderCreatedOrUpdated}
            onGoOrders={() => handleNavigate('orders')}
            onGoSupport={() => handleNavigate('support')}
          />
        ) : view === 'orders' ? (
          <OrdersView
            clientId={clientId}
            orders={orders}
            onBack={() => handleNavigate('home')}
            onOrdersLoaded={setOrders}
            onResumePayment={handleResumePayment}
            onGoBuy={() => handleNavigate('home')}
          />
        ) : view === 'info' ? (
          <InfoView
            onBack={() => handleNavigate('home')}
            onGoBuy={() => handleNavigate('home')}
          />
        ) : view === 'support' ? (
          <SupportView
            settings={settings}
            onBack={() => handleNavigate('home')}
            onGoBuy={() => handleNavigate('home')}
          />
        ) : (
          <AdminView
            onBack={() => handleNavigate('home')}
            onSettingsUpdated={setSettings}
          />
        )}
      </main>
    </div>
  );
}

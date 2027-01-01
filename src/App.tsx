import { useCallback, useEffect, useRef, useState } from 'react';
import type { OrderRecord, StoreSettings } from '../shared/types.ts';
import { notifyTelegramReady } from './lib/format.ts';
import {
  DEFAULT_STORE_SETTINGS,
  getOrCreateBuyerOwnerId,
  loadMyOrders,
  loadPublicSettings,
} from './lib/firestoreStore.ts';
import { AdminView } from './components/AdminView.tsx';
import { BuyFlowView } from './components/BuyFlowView.tsx';
import { CosmicBackdrop } from './components/CosmicBackdrop.tsx';
import { HomeView, type AppView } from './components/HomeView.tsx';
import { InfoView } from './components/InfoView.tsx';
import { OrdersView } from './components/OrdersView.tsx';
import { ReviewsView } from './components/ReviewsView.tsx';
import { SplashScreen } from './components/SplashScreen.tsx';
import { StarMark } from './components/StarMark.tsx';
import { SupportView } from './components/SupportView.tsx';

export default function App() {
  const [showSplash, setShowSplash] = useState(true);
  const [view, setView] = useState<AppView>('home');
  const [ownerId] = useState<string>(() => getOrCreateBuyerOwnerId());
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_STORE_SETTINGS);
  const [settingsExist, setSettingsExist] = useState<boolean>(false);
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

  useEffect(() => {
    notifyTelegramReady();

    void (async () => {
      const result = await loadPublicSettings();
      setSettings(result.settings);
      setSettingsExist(result.exists);
    })();

    void (async () => {
      try {
        const myOrders = await loadMyOrders(ownerId);
        setOrders(myOrders);
      } catch {
        // ignore transient boot error
      }
    })();

    return () => {
      if (tapResetTimerRef.current) {
        window.clearTimeout(tapResetTimerRef.current);
      }
    };
  }, [ownerId]);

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

  const handleSettingsUpdated = (next: StoreSettings) => {
    setSettings(next);
    setSettingsExist(true);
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
            clientId={ownerId}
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
            clientId={ownerId}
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
        ) : view === 'reviews' ? (
          <ReviewsView
            settings={settings}
            onBack={() => handleNavigate('home')}
            onGoBuy={() => handleNavigate('home')}
          />
        ) : (
          <AdminView
            initialSettings={settings}
            initialSettingsExist={settingsExist}
            onBack={() => handleNavigate('home')}
            onSettingsUpdated={handleSettingsUpdated}
          />
        )}
      </main>
    </div>
  );
}

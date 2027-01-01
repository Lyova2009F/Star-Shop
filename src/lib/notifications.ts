import type { OrderRecord } from '../../shared/types.ts';
import { formatNumber, formatRub } from './format.ts';

const PUSH_PREF_KEY = 'starwish_admin_push_enabled_v1';

export type NotificationPermissionState = NotificationPermission | 'unsupported';

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export function isPushPrefEnabled(): boolean {
  try {
    return window.localStorage.getItem(PUSH_PREF_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPushPrefEnabled(enabled: boolean): void {
  try {
    window.localStorage.setItem(PUSH_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // ignore storage errors
  }
}

export async function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return null;
  }
  try {
    const registration = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    return registration;
  } catch {
    return null;
  }
}

export async function requestAdminNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      setPushPrefEnabled(true);
      await registerNotificationServiceWorker();
    }
    return permission;
  } catch {
    return Notification.permission;
  }
}

export function playNotificationChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.11 + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.26);
    });
  } catch {
    // ignore autoplay restriction errors
  }
}

async function showNativeBanner(title: string, body: string, tag: string): Promise<boolean> {
  if (getNotificationPermission() !== 'granted') return false;
  try {
    const reg =
      ('serviceWorker' in navigator && (await navigator.serviceWorker.getRegistration('./'))) ||
      (await registerNotificationServiceWorker());

    if (reg?.active) {
      reg.active.postMessage({
        type: 'SHOW_NOTIFICATION',
        title,
        body,
        tag,
        url: './',
      });
      return true;
    }

    if (reg && typeof reg.showNotification === 'function') {
      await reg.showNotification(title, {
        body,
        icon: './pwa-192x192.png',
        badge: './pwa-192x192.png',
        tag,
        renotify: true,
        requireInteraction: true,
      } as NotificationOptions);
      return true;
    }

    new Notification(title, {
      body,
      icon: './pwa-192x192.png',
      tag,
    });
    return true;
  } catch {
    return false;
  }
}

export async function notifyAdminPaidOrder(order: OrderRecord): Promise<boolean> {
  playNotificationChime();
  const title = `Оплата: ${order.orderCode}`;
  const body = `${formatNumber(order.stars)} ★ · ${formatRub(order.totalRub)} · ${order.telegramUsername}`;
  return showNativeBanner(title, body, `starwish-order-${order.id}`);
}

export async function sendTestBannerNotification(): Promise<boolean> {
  playNotificationChime();
  return showNativeBanner(
    'StarWish — тест уведомлений',
    'Пуш-уведомления работают. Оплаченные заказы появятся здесь.',
    'starwish-test'
  );
}

import type { StoreSettings } from '../../shared/types.ts';

const CLIENT_ID_KEY = 'stars_market_client_id_v1';

export function getOrCreateClientId(): string {
  try {
    const existing = window.localStorage.getItem(CLIENT_ID_KEY);
    if (existing && existing.length >= 12) {
      return existing;
    }
    const created =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `cl-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
    window.localStorage.setItem(CLIENT_ID_KEY, created);
    return created;
  } catch {
    return `cl-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function formatRub(amount: number): string {
  return `${Math.round(amount).toLocaleString('ru-RU')} ₽`;
}

export function formatNumber(amount: number): string {
  return Math.round(amount).toLocaleString('ru-RU');
}

export function formatDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString('ru-RU', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function normalizeTelegramInput(raw: string): string {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^https?:\/\/t\.me\//i, '');
  cleaned = cleaned.replace(/^t\.me\//i, '');
  cleaned = cleaned.replace(/^@+/, '');
  cleaned = cleaned.split(/[/?#]/)[0].trim();
  return cleaned ? `@${cleaned}` : '';
}

export function isValidTelegramUsername(username: string): boolean {
  const clean = username.replace(/^@/, '');
  return /^[a-zA-Z0-9_]{5,32}$/.test(clean);
}

export function getTelegramLink(username: string): string {
  const clean = username.replace(/^@/, '').trim();
  if (!/^[a-zA-Z0-9_]{3,32}$/.test(clean)) {
    return 'https://t.me/';
  }
  return `https://t.me/${clean}`;
}

export function calculatePricePreview(
  settings: StoreSettings,
  stars: number
): { totalRub: number; effectiveRate: number; isPackagePrice: boolean } {
  const safeStars = Math.max(0, Math.round(stars));
  if (safeStars === 0) {
    return { totalRub: 0, effectiveRate: settings.pricePerStarRub, isPackagePrice: false };
  }
  const exact = settings.packages.find((p) => p.active && p.stars === safeStars);
  if (exact && typeof exact.customPriceRub === 'number' && exact.customPriceRub > 0) {
    const total = Math.round(exact.customPriceRub);
    return {
      totalRub: total,
      effectiveRate: Number((total / safeStars).toFixed(2)),
      isPackagePrice: true,
    };
  }
  const total = Math.ceil(safeStars * settings.pricePerStarRub);
  return {
    totalRub: total,
    effectiveRate: Number((total / safeStars).toFixed(2)),
    isPackagePrice: false,
  };
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const textarea = document.createElement('textarea');
      textarea.value = text;
      textarea.style.position = 'fixed';
      textarea.style.opacity = '0';
      document.body.appendChild(textarea);
      textarea.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(textarea);
      return ok;
    } catch {
      return false;
    }
  }
}

export function formatCountdown(expiresAtIso: string, nowMs: number): string {
  const target = new Date(expiresAtIso).getTime();
  const diff = Math.max(0, target - nowMs);
  const totalSec = Math.floor(diff / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

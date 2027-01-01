import type {
  AdminRole,
  OrderRecord,
  OrderStatus,
  ReviewRecord,
  StarPackage,
  StoreSettings,
} from '../../shared/types.ts';
import { isValidTelegramUsername } from './format.ts';

const OWNER_ID_STORAGE_KEY = 'starwish_owner_id_v2';
const LEGACY_CLIENT_ID_KEY = 'stars_market_client_id_v1';
const ADMIN_SESSION_KEY = 'starwish_admin_session_v1';

export const SUPERADMIN_TELEGRAM_ID = '6159277464';
export const ADMIN_TELEGRAM_IDS = ['1053227539'];

const DEFAULT_WORKER_URL = 'https://starwish-bot.l-zoroglyan.workers.dev';

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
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
    recipientName: '',
    transferNoteHint: '',
    orderTtlMinutes: 30,
  },
  reviewsUrl: '',
};

export interface AdminSession {
  token: string;
  role: AdminRole;
  tgId: string;
  username?: string;
  firstName?: string;
}

export interface TelegramAdminRecord {
  tgId: string;
  label: string;
  createdAt: string;
}

function generateCapabilityId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function isValidCapabilityFormat(value: string): boolean {
  return value.length >= 24 && value.length <= 100 && /^[a-zA-Z0-9_-]+$/.test(value);
}

export function getOrCreateBuyerOwnerId(): string {
  try {
    const existing = window.localStorage.getItem(OWNER_ID_STORAGE_KEY);
    if (existing && isValidCapabilityFormat(existing)) {
      return existing;
    }
    const legacy = window.localStorage.getItem(LEGACY_CLIENT_ID_KEY);
    if (legacy && isValidCapabilityFormat(legacy) && !legacy.startsWith('tg:')) {
      window.localStorage.setItem(OWNER_ID_STORAGE_KEY, legacy);
      return legacy;
    }
    const created = generateCapabilityId();
    window.localStorage.setItem(OWNER_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return generateCapabilityId();
  }
}

export function getWorkerBaseUrl(): string {
  const raw = String(import.meta.env.VITE_CLOUDFLARE_WORKER_URL || DEFAULT_WORKER_URL)
    .trim()
    .replace(/\/+$/, '');
  if (!raw) return '';
  if (raw.startsWith('https://') || raw.startsWith('http://localhost')) {
    return raw;
  }
  return '';
}

function getApiUrl(path: string): string {
  const base = getWorkerBaseUrl();
  if (!base) {
    throw new Error('Адрес Cloudflare Worker не настроен');
  }
  return `${base}${path}`;
}

export function loadSavedAdminSession(): AdminSession | null {
  try {
    const raw = window.sessionStorage.getItem(ADMIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AdminSession>;
    if (
      typeof parsed.token === 'string' &&
      parsed.token.startsWith('v1.') &&
      (parsed.role === 'superadmin' || parsed.role === 'admin') &&
      typeof parsed.tgId === 'string' &&
      /^\d{4,20}$/.test(parsed.tgId)
    ) {
      return {
        token: parsed.token,
        role: parsed.role,
        tgId: parsed.tgId,
        username: parsed.username,
        firstName: parsed.firstName,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveAdminSession(session: AdminSession): void {
  try {
    window.sessionStorage.setItem(ADMIN_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore storage errors
  }
}

export function clearAdminSession(): void {
  try {
    window.sessionStorage.removeItem(ADMIN_SESSION_KEY);
  } catch {
    // ignore storage errors
  }
}

function authHeaders(): Record<string, string> {
  const session = loadSavedAdminSession();
  return session?.token
    ? { 'Content-Type': 'application/json', Authorization: `Bearer ${session.token}` }
    : { 'Content-Type': 'application/json' };
}

async function readJsonError(res: Response, fallback: string): Promise<Error> {
  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return new Error(typeof payload.error === 'string' && payload.error ? payload.error : fallback);
}

function mapPackage(raw: unknown, idx: number): StarPackage | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const stars = Math.round(Number(p.stars));
  if (!Number.isFinite(stars) || stars < 10 || stars > 1000000) return null;
  const customPriceRaw = p.customPriceRub;
  const customPriceRub =
    customPriceRaw === null || customPriceRaw === undefined || customPriceRaw === ''
      ? null
      : Math.round(Number(customPriceRaw));
  return {
    id: typeof p.id === 'string' && p.id.trim() ? p.id.trim().slice(0, 48) : `pkg-${stars}-${idx}`,
    stars,
    customPriceRub:
      customPriceRub !== null && Number.isFinite(customPriceRub) && customPriceRub > 0
        ? customPriceRub
        : null,
    label: typeof p.label === 'string' ? p.label.slice(0, 48) : '',
    popular: Boolean(p.popular),
    active: p.active !== false,
  };
}

export function normalizeReviewsUrl(raw: string): string {
  const trimmed = raw.trim().slice(0, 300);
  if (!trimmed) return '';
  if (/^https?:\/\/.+/i.test(trimmed)) return trimmed;
  if (/^(t\.me|telegram\.me)\/.+/i.test(trimmed)) return `https://${trimmed}`;
  throw new Error('Ссылка должна начинаться с https:// (или t.me/...)');
}

export function sanitizeSettingsForSave(input: StoreSettings): StoreSettings {
  const storeName = input.storeName.trim().slice(0, 48);
  if (!storeName) throw new Error('Укажите название магазина');
  const supportRaw = input.supportUsername.trim().replace(/^@+/, '');
  const supportUsername = `@${supportRaw}`;
  if (!isValidTelegramUsername(supportUsername)) {
    throw new Error('Некорректный @username поддержки');
  }
  const pricePerStarRub = Number(input.pricePerStarRub);
  if (!Number.isFinite(pricePerStarRub) || pricePerStarRub < 0.1 || pricePerStarRub > 500) {
    throw new Error('Цена за звезду должна быть от 0.1 до 500 ₽');
  }
  const minCustomStars = Math.round(Number(input.minCustomStars));
  const maxCustomStars = Math.round(Number(input.maxCustomStars));
  if (
    !Number.isFinite(minCustomStars) ||
    minCustomStars < 10 ||
    !Number.isFinite(maxCustomStars) ||
    maxCustomStars < minCustomStars ||
    maxCustomStars > 1000000
  ) {
    throw new Error('Проверьте минимальное и максимальное количество звёзд');
  }
  const packages = input.packages
    .map((item, idx) => mapPackage(item, idx))
    .filter((item): item is StarPackage => item !== null)
    .slice(0, 20);
  if (packages.length === 0) throw new Error('Добавьте хотя бы один пакет');
  const ttl = Math.round(Number(input.paymentDetails.orderTtlMinutes) || 30);

  return {
    storeName,
    supportUsername,
    pricePerStarRub,
    minCustomStars,
    maxCustomStars,
    packages,
    paymentDetails: {
      bankName: input.paymentDetails.bankName.trim().slice(0, 64),
      cardNumber: input.paymentDetails.cardNumber.trim().slice(0, 32),
      sbpPhone: input.paymentDetails.sbpPhone.trim().slice(0, 32),
      recipientName: '',
      transferNoteHint: '',
      orderTtlMinutes: Math.max(5, Math.min(180, ttl)),
    },
    reviewsUrl: normalizeReviewsUrl(input.reviewsUrl || ''),
  };
}

// --- PUBLIC STOREFRONT (Cloudflare Worker + KV) ---

export async function loadPublicSettings(): Promise<{
  settings: StoreSettings;
  exists: boolean;
}> {
  try {
    const res = await fetch(getApiUrl('/api/settings'));
    if (!res.ok) return { settings: DEFAULT_STORE_SETTINGS, exists: false };
    const data = (await res.json()) as { settings?: StoreSettings; exists?: boolean };
    if (!data.settings) return { settings: DEFAULT_STORE_SETTINGS, exists: false };
    return {
      settings: {
        ...DEFAULT_STORE_SETTINGS,
        ...data.settings,
        paymentDetails: {
          ...DEFAULT_STORE_SETTINGS.paymentDetails,
          ...(data.settings.paymentDetails || {}),
          recipientName: '',
          transferNoteHint: '',
        },
        reviewsUrl: data.settings.reviewsUrl || '',
      },
      exists: Boolean(data.exists),
    };
  } catch {
    return { settings: DEFAULT_STORE_SETTINGS, exists: false };
  }
}

export async function createOrder(
  ownerId: string,
  settings: StoreSettings,
  starsInput: number,
  telegramUsername: string
): Promise<OrderRecord> {
  const stars = Math.round(Number(starsInput));
  if (
    !Number.isFinite(stars) ||
    stars < settings.minCustomStars ||
    stars > settings.maxCustomStars
  ) {
    throw new Error(
      `Количество звёзд: от ${settings.minCustomStars} до ${settings.maxCustomStars}`
    );
  }
  if (!isValidTelegramUsername(telegramUsername)) {
    throw new Error('Укажите корректный @username (5–32 символа: латиница, цифры, _)');
  }
  const safeOwnerId = isValidCapabilityFormat(ownerId) ? ownerId : getOrCreateBuyerOwnerId();
  const res = await fetch(getApiUrl('/api/orders'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ownerId: safeOwnerId, stars, telegramUsername }),
  });
  if (!res.ok) throw await readJsonError(res, 'Не удалось создать заказ');
  const data = (await res.json()) as { order: OrderRecord };
  return data.order;
}

export async function markOrderPaid(
  ownerId: string,
  currentOrder: OrderRecord
): Promise<{ order: OrderRecord; notified: boolean }> {
  const res = await fetch(getApiUrl('/api/orders/paid'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ownerId, orderId: currentOrder.id }),
  });
  if (!res.ok) throw await readJsonError(res, 'Не удалось подтвердить оплату');
  const data = (await res.json()) as { order: OrderRecord; notified?: boolean };
  return { order: data.order, notified: Boolean(data.notified) };
}

export async function loadMyOrders(ownerId: string): Promise<OrderRecord[]> {
  if (!isValidCapabilityFormat(ownerId)) return [];
  const res = await fetch(getApiUrl(`/api/orders/my?ownerId=${encodeURIComponent(ownerId)}`));
  if (!res.ok) return [];
  const data = (await res.json()) as { orders?: OrderRecord[] };
  return Array.isArray(data.orders) ? data.orders : [];
}

export async function submitReview(
  authorInput: string,
  ratingInput: number,
  textInput: string
): Promise<ReviewRecord> {
  const author = authorInput.trim().slice(0, 48);
  const text = textInput.trim().slice(0, 800);
  const rating = Math.max(1, Math.min(5, Math.round(Number(ratingInput) || 5)));
  if (text.length < 3) {
    throw new Error('Напишите хотя бы пару слов (от 3 символов)');
  }
  const res = await fetch(getApiUrl('/api/reviews'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ author, rating, text }),
  });
  if (!res.ok) throw await readJsonError(res, 'Не удалось отправить отзыв');
  const data = (await res.json()) as { review: ReviewRecord };
  return data.review;
}

// --- ADMIN AUTH (Telegram ID only, zero Google, zero Firebase!) ---

export async function requestTelegramAdminSession(
  initData: string
): Promise<
  | { ok: true; data: AdminSession }
  | { ok: false; status: number; error: string; tgId?: string }
> {
  const workerUrl = getWorkerBaseUrl();
  if (!workerUrl) {
    return { ok: false, status: 503, error: 'Адрес Cloudflare Worker не задан' };
  }
  try {
    const res = await fetch(`${workerUrl}/admin-auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ initData }),
    });
    const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        error: String(payload.error || 'Ошибка входа'),
        tgId: typeof payload.tgId === 'string' ? payload.tgId : undefined,
      };
    }
    const session: AdminSession = {
      token: String(payload.token || ''),
      role: payload.role === 'superadmin' ? 'superadmin' : 'admin',
      tgId: String(payload.tgId || ''),
      username: typeof payload.username === 'string' ? payload.username : undefined,
      firstName: typeof payload.firstName === 'string' ? payload.firstName : undefined,
    };
    saveAdminSession(session);
    return { ok: true, data: session };
  } catch {
    return { ok: false, status: 0, error: 'Нет связи с Cloudflare Worker' };
  }
}

export async function verifyCurrentAdminSession(): Promise<AdminSession | null> {
  const saved = loadSavedAdminSession();
  if (!saved) return null;
  try {
    const res = await fetch(getApiUrl('/api/admin/me'), { headers: authHeaders() });
    if (!res.ok) {
      clearAdminSession();
      return null;
    }
    const data = (await res.json()) as { tgId: string; role: AdminRole };
    const updated: AdminSession = { ...saved, tgId: data.tgId, role: data.role };
    saveAdminSession(updated);
    return updated;
  } catch {
    return saved;
  }
}

// --- ADMIN DATA (Cloudflare Worker + KV) ---

export async function fetchAdminOrders(): Promise<OrderRecord[]> {
  const res = await fetch(getApiUrl('/api/admin/orders'), { headers: authHeaders() });
  if (!res.ok) throw await readJsonError(res, 'Нет доступа к списку заказов');
  const data = (await res.json()) as { orders?: OrderRecord[] };
  return Array.isArray(data.orders) ? data.orders : [];
}

export async function updateAdminOrder(
  _ownerId: string,
  orderId: string,
  patch: { status?: OrderStatus; adminNote?: string }
): Promise<void> {
  const res = await fetch(getApiUrl(`/api/admin/orders/${encodeURIComponent(orderId)}`), {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка обновления заказа');
}

export async function deleteAdminOrder(_ownerId: string, orderId: string): Promise<void> {
  const res = await fetch(getApiUrl(`/api/admin/orders/${encodeURIComponent(orderId)}`), {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка удаления заказа');
}

export async function fetchAdminReviews(): Promise<ReviewRecord[]> {
  const res = await fetch(getApiUrl('/api/admin/reviews'), { headers: authHeaders() });
  if (!res.ok) throw await readJsonError(res, 'Нет доступа к отзывам');
  const data = (await res.json()) as { reviews?: ReviewRecord[] };
  return Array.isArray(data.reviews) ? data.reviews : [];
}

export async function deleteAdminReview(reviewId: string): Promise<void> {
  const res = await fetch(getApiUrl(`/api/admin/reviews/${encodeURIComponent(reviewId)}`), {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка удаления отзыва');
}

export async function saveStoreSettings(
  next: StoreSettings,
  _docExists: boolean
): Promise<StoreSettings> {
  const clean = sanitizeSettingsForSave(next);
  const res = await fetch(getApiUrl('/api/admin/settings'), {
    method: 'PUT',
    headers: authHeaders(),
    body: JSON.stringify(clean),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка сохранения настроек');
  const data = (await res.json()) as { settings: StoreSettings };
  return data.settings;
}

export async function saveReviewsUrl(
  rawUrl: string,
  _currentSettings: StoreSettings,
  _docExists: boolean
): Promise<string> {
  const cleanUrl = normalizeReviewsUrl(rawUrl);
  const res = await fetch(getApiUrl('/api/admin/reviews-url'), {
    method: 'PATCH',
    headers: authHeaders(),
    body: JSON.stringify({ reviewsUrl: cleanUrl }),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка сохранения ссылки');
  const data = (await res.json()) as { reviewsUrl: string };
  return data.reviewsUrl;
}

// --- BOSS-ONLY DYNAMIC ADMINS ---

export async function fetchTelegramAdmins(): Promise<TelegramAdminRecord[]> {
  const res = await fetch(getApiUrl('/api/admin/admins'), { headers: authHeaders() });
  if (!res.ok) throw await readJsonError(res, 'Не удалось загрузить список админов');
  const data = (await res.json()) as { admins?: TelegramAdminRecord[] };
  return Array.isArray(data.admins) ? data.admins : [];
}

export async function addTelegramAdmin(
  tgIdInput: string,
  labelInput: string
): Promise<TelegramAdminRecord[]> {
  const tgId = tgIdInput.trim();
  if (!/^\d{4,20}$/.test(tgId)) {
    throw new Error('Telegram ID должен состоять только из цифр (от 4 до 20)');
  }
  const res = await fetch(getApiUrl('/api/admin/admins'), {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ tgId, label: labelInput.trim().slice(0, 48) }),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка добавления админа');
  const data = (await res.json()) as { admins?: TelegramAdminRecord[] };
  return Array.isArray(data.admins) ? data.admins : [];
}

export async function removeTelegramAdmin(tgId: string): Promise<TelegramAdminRecord[]> {
  const cleanId = tgId.trim();
  const res = await fetch(getApiUrl(`/api/admin/admins/${encodeURIComponent(cleanId)}`), {
    method: 'DELETE',
    headers: authHeaders(),
  });
  if (!res.ok) throw await readJsonError(res, 'Ошибка удаления админа');
  const data = (await res.json()) as { admins?: TelegramAdminRecord[] };
  return Array.isArray(data.admins) ? data.admins : [];
}

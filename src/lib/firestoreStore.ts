import type { User } from 'firebase/auth';
import {
  Timestamp,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AdminRole,
  OrderRecord,
  OrderStatus,
  StarPackage,
  StoreSettings,
} from '../../shared/types.ts';
import { calculatePricePreview, isValidTelegramUsername } from './format.ts';
import { OperationType, db, handleFirestoreError } from './firebase.ts';

const OWNER_ID_STORAGE_KEY = 'starwish_owner_id_v2';
const LEGACY_CLIENT_ID_KEY = 'stars_market_client_id_v1';
const ORDER_HISTORY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export const SUPERADMIN_EMAIL = 'l.zoroglyan@gmail.com';
export const SUPERADMIN_TELEGRAM_ID = '6159277464';
export const ADMIN_TELEGRAM_IDS = ['1053227539'];

export interface AdminUserRecord {
  uid: string;
  email: string;
  role: AdminRole;
  createdAt: string;
}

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
};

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

function generateOrderCode(): string {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  const num = 100000 + (arr[0] % 900000);
  return `ST-${num}`;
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

const DEFAULT_WORKER_URL = 'https://starwish-bot.l-zoroglyan.workers.dev';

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

function tsToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (typeof value === 'string' && value.length > 0) {
    return value;
  }
  return new Date().toISOString();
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

function mapSettingsDoc(data: Record<string, unknown>): StoreSettings {
  const pd = (data.paymentDetails || {}) as Record<string, unknown>;
  const pkgsRaw = Array.isArray(data.packages) ? data.packages : [];
  const packages = pkgsRaw
    .map((item, idx) => mapPackage(item, idx))
    .filter((item): item is StarPackage => item !== null);

  return {
    storeName:
      typeof data.storeName === 'string' && data.storeName.trim()
        ? data.storeName.trim().slice(0, 48)
        : DEFAULT_STORE_SETTINGS.storeName,
    supportUsername:
      typeof data.supportUsername === 'string' && data.supportUsername.trim()
        ? data.supportUsername.trim().slice(0, 33)
        : DEFAULT_STORE_SETTINGS.supportUsername,
    pricePerStarRub:
      typeof data.pricePerStarRub === 'number' && data.pricePerStarRub >= 0.1
        ? data.pricePerStarRub
        : DEFAULT_STORE_SETTINGS.pricePerStarRub,
    minCustomStars:
      typeof data.minCustomStars === 'number' && data.minCustomStars >= 10
        ? Math.round(data.minCustomStars)
        : DEFAULT_STORE_SETTINGS.minCustomStars,
    maxCustomStars:
      typeof data.maxCustomStars === 'number' && data.maxCustomStars >= 10
        ? Math.round(data.maxCustomStars)
        : DEFAULT_STORE_SETTINGS.maxCustomStars,
    packages: packages.length > 0 ? packages : DEFAULT_STORE_SETTINGS.packages,
    paymentDetails: {
      bankName:
        typeof pd.bankName === 'string' && pd.bankName.trim()
          ? pd.bankName.trim().slice(0, 64)
          : DEFAULT_STORE_SETTINGS.paymentDetails.bankName,
      cardNumber:
        typeof pd.cardNumber === 'string'
          ? pd.cardNumber.trim().slice(0, 32)
          : DEFAULT_STORE_SETTINGS.paymentDetails.cardNumber,
      sbpPhone:
        typeof pd.sbpPhone === 'string'
          ? pd.sbpPhone.trim().slice(0, 32)
          : DEFAULT_STORE_SETTINGS.paymentDetails.sbpPhone,
      recipientName: '',
      transferNoteHint: '',
      orderTtlMinutes:
        typeof pd.orderTtlMinutes === 'number' && pd.orderTtlMinutes >= 5 && pd.orderTtlMinutes <= 180
          ? Math.round(pd.orderTtlMinutes)
          : DEFAULT_STORE_SETTINGS.paymentDetails.orderTtlMinutes,
    },
  };
}

function mapOrderDoc(id: string, data: Record<string, unknown>): OrderRecord {
  const statusRaw = String(data.status || 'pending_payment');
  const validStatuses: OrderStatus[] = [
    'pending_payment',
    'paid_review',
    'processing',
    'completed',
    'cancelled',
  ];
  const status: OrderStatus = validStatuses.includes(statusRaw as OrderStatus)
    ? (statusRaw as OrderStatus)
    : 'pending_payment';

  return {
    id,
    orderCode: String(data.orderCode || ''),
    clientId: String(data.ownerId || ''),
    stars: Math.round(Number(data.stars) || 0),
    pricePerStarRub: Number(data.pricePerStarRub) || 0,
    totalRub: Math.round(Number(data.totalRub) || 0),
    telegramUsername: String(data.telegramUsername || ''),
    buyerComment: '',
    status,
    adminNote: typeof data.adminNote === 'string' ? data.adminNote : '',
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
    paidReportedAt: data.paidReportedAt ? tsToIso(data.paidReportedAt) : null,
    expiresAt: tsToIso(data.expiresAt),
  };
}

function sortOrdersDesc(orders: OrderRecord[]): OrderRecord[] {
  return [...orders].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

export async function loadPublicSettings(): Promise<{
  settings: StoreSettings;
  exists: boolean;
}> {
  const path = 'settings/store';
  try {
    const snap = await getDoc(doc(db, 'settings', 'store'));
    if (!snap.exists()) {
      return { settings: DEFAULT_STORE_SETTINGS, exists: false };
    }
    return {
      settings: mapSettingsDoc(snap.data() as Record<string, unknown>),
      exists: true,
    };
  } catch (error) {
    console.warn('Could not load store settings from Firestore:', error);
    return { settings: DEFAULT_STORE_SETTINGS, exists: false };
  }
}

export function sanitizeSettingsForSave(input: StoreSettings): StoreSettings {
  const storeName = input.storeName.trim().slice(0, 48);
  if (!storeName) {
    throw new Error('Укажите название магазина');
  }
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
  if (packages.length === 0) {
    throw new Error('Добавьте хотя бы один пакет');
  }
  const ttl = Math.round(Number(input.paymentDetails.orderTtlMinutes) || 30);
  const clampedTtl = Math.max(5, Math.min(180, ttl));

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
      orderTtlMinutes: clampedTtl,
    },
  };
}

export async function saveStoreSettings(
  next: StoreSettings,
  role: AdminRole,
  docExists: boolean
): Promise<StoreSettings> {
  const path = 'settings/store';
  const clean = sanitizeSettingsForSave(next);
  const ref = doc(db, 'settings', 'store');

  try {
    if (role === 'superadmin') {
      await setDoc(ref, {
        ...clean,
        updatedAt: serverTimestamp(),
      });
    } else {
      if (!docExists) {
        throw new Error('Настройки магазина ещё не созданы главным админом');
      }
      await updateDoc(ref, {
        pricePerStarRub: clean.pricePerStarRub,
        minCustomStars: clean.minCustomStars,
        maxCustomStars: clean.maxCustomStars,
        packages: clean.packages,
        updatedAt: serverTimestamp(),
      });
    }
    return clean;
  } catch (error) {
    handleFirestoreError(error, docExists ? OperationType.UPDATE : OperationType.CREATE, path);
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
  const orderId = generateCapabilityId();
  const orderCode = generateOrderCode();
  const preview = calculatePricePreview(settings, stars);
  const totalRub = Math.max(1, Math.round(preview.totalRub));
  const ttlMinutes = Math.max(5, Math.min(180, Math.round(settings.paymentDetails.orderTtlMinutes || 30)));
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000).toISOString();
  const path = `buyers/${safeOwnerId}/orders/${orderId}`;

  try {
    await setDoc(doc(db, 'buyers', safeOwnerId, 'orders', orderId), {
      orderCode,
      ownerId: safeOwnerId,
      stars,
      pricePerStarRub: preview.effectiveRate,
      totalRub,
      telegramUsername,
      buyerComment: '',
      status: 'pending_payment',
      adminNote: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      paidReportedAt: null,
      expiresAt,
    });

    return {
      id: orderId,
      orderCode,
      clientId: safeOwnerId,
      stars,
      pricePerStarRub: preview.effectiveRate,
      totalRub,
      telegramUsername,
      buyerComment: '',
      status: 'pending_payment',
      adminNote: '',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      paidReportedAt: null,
      expiresAt,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

async function notifyPaidWorker(ownerId: string, orderId: string): Promise<boolean> {
  const workerUrl = getWorkerBaseUrl();
  if (!workerUrl) return false;
  try {
    const res = await fetch(`${workerUrl}/notify-paid`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ownerId, orderId }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function markOrderPaid(
  ownerId: string,
  currentOrder: OrderRecord
): Promise<{ order: OrderRecord; notified: boolean }> {
  const path = `buyers/${ownerId}/orders/${currentOrder.id}`;
  try {
    await updateDoc(doc(db, 'buyers', ownerId, 'orders', currentOrder.id), {
      status: 'paid_review',
      paidReportedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  const nowIso = new Date().toISOString();
  const notified = await notifyPaidWorker(ownerId, currentOrder.id);

  return {
    order: {
      ...currentOrder,
      status: 'paid_review',
      paidReportedAt: nowIso,
      updatedAt: nowIso,
      telegramNotified: notified,
    },
    notified,
  };
}

export async function loadMyOrders(ownerId: string): Promise<OrderRecord[]> {
  if (!isValidCapabilityFormat(ownerId)) return [];
  const path = `buyers/${ownerId}/orders`;
  try {
    const q = query(
      collection(db, 'buyers', ownerId, 'orders'),
      where('ownerId', '==', ownerId),
      limit(50)
    );
    const snap = await getDocs(q);
    const cutoff = Date.now() - ORDER_HISTORY_DAYS_MS;
    const rows = snap.docs
      .map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>))
      .filter((order) => new Date(order.createdAt).getTime() >= cutoff);
    return sortOrdersDesc(rows);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function subscribeAdminOrders(
  onOrders: (orders: OrderRecord[]) => void,
  onError: (err: Error) => void
): Unsubscribe {
  const path = 'collectionGroup(orders)';
  const q = query(collectionGroup(db, 'orders'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => mapOrderDoc(d.id, d.data() as Record<string, unknown>));
      onOrders(sortOrdersDesc(list));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

export async function updateAdminOrder(
  ownerId: string,
  orderId: string,
  patch: { status?: OrderStatus; adminNote?: string }
): Promise<void> {
  const path = `buyers/${ownerId}/orders/${orderId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.status !== undefined) {
    payload.status = patch.status;
    if (patch.status === 'paid_review') {
      payload.paidReportedAt = serverTimestamp();
    }
  }
  if (patch.adminNote !== undefined) {
    payload.adminNote = patch.adminNote.slice(0, 300);
  }
  try {
    await updateDoc(doc(db, 'buyers', ownerId, 'orders', orderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdminOrder(ownerId: string, orderId: string): Promise<void> {
  const path = `buyers/${ownerId}/orders/${orderId}`;
  try {
    await deleteDoc(doc(db, 'buyers', ownerId, 'orders', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export interface TelegramAdminAuthResult {
  token: string;
  role: AdminRole;
  uid: string;
  tgId: string;
  username?: string;
  firstName?: string;
}

export async function requestTelegramAdminToken(
  initData: string
): Promise<
  | { ok: true; data: TelegramAdminAuthResult }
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
    return {
      ok: true,
      data: {
        token: String(payload.token || ''),
        role: payload.role === 'superadmin' ? 'superadmin' : 'admin',
        uid: String(payload.uid || ''),
        tgId: String(payload.tgId || ''),
        username: typeof payload.username === 'string' ? payload.username : undefined,
        firstName: typeof payload.firstName === 'string' ? payload.firstName : undefined,
      },
    };
  } catch {
    return { ok: false, status: 0, error: 'Нет связи с Cloudflare Worker' };
  }
}

export async function resolveAdminRole(user: User | null): Promise<AdminRole | null> {
  if (!user) return null;
  try {
    const idToken = await user.getIdTokenResult();
    if (idToken.claims.role === 'superadmin' || idToken.claims.role === 'admin') {
      return idToken.claims.role;
    }
  } catch {
    // fall through to email / collection check
  }
  if (user.emailVerified && user.email?.toLowerCase() === SUPERADMIN_EMAIL) {
    return 'superadmin';
  }
  if (!user.emailVerified) return null;
  const path = `admins/${user.uid}`;
  try {
    const snap = await getDoc(doc(db, 'admins', user.uid));
    if (!snap.exists()) return null;
    const role = (snap.data() as Record<string, unknown>).role;
    if (role === 'superadmin' || role === 'admin') {
      return role;
    }
    return null;
  } catch (error) {
    console.warn('Could not resolve admin role:', path, error);
    return null;
  }
}

export async function listAdminUsers(): Promise<AdminUserRecord[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(query(collection(db, 'admins'), limit(50)));
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        uid: d.id,
        email: String(data.email || ''),
        role: data.role === 'superadmin' ? 'superadmin' : 'admin',
        createdAt: tsToIso(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertAdminUser(
  uid: string,
  email: string,
  role: AdminRole
): Promise<void> {
  const cleanUid = uid.trim();
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(cleanUid)) {
    throw new Error('Некорректный UID пользователя');
  }
  if (cleanEmail.length < 3 || cleanEmail.length > 120 || !cleanEmail.includes('@')) {
    throw new Error('Укажите корректный email');
  }
  const path = `admins/${cleanUid}`;
  const ref = doc(db, 'admins', cleanUid);
  try {
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        role,
        email: cleanEmail,
      });
    } else {
      await setDoc(ref, {
        role,
        email: cleanEmail,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function removeAdminUser(uid: string): Promise<void> {
  const path = `admins/${uid}`;
  try {
    await deleteDoc(doc(db, 'admins', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

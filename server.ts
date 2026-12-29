import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type {
  AdminRole,
  OrderRecord,
  OrderStatus,
  StarPackage,
  StoreSettings,
} from './shared/types.ts';

dotenv.config();

interface StoreData {
  settings: StoreSettings;
  orders: OrderRecord[];
  adminPasswordHash: string | null;
  staffAdminPasswordHash: string | null;
}

interface AdminRequest extends Request {
  adminRole?: AdminRole;
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'store.json');
const PORT = Number(process.env.PORT || 3000);
const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const ALLOWED_STATUSES: ReadonlySet<OrderStatus> = new Set([
  'pending_payment',
  'paid_review',
  'processing',
  'completed',
  'cancelled',
]);

const DEFAULT_SETTINGS: StoreSettings = {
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

function ensureStoreFile(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreData = {
      settings: structuredClone(DEFAULT_SETTINGS),
      orders: [],
      adminPasswordHash: null,
      staffAdminPasswordHash: null,
    };
    writeStore(initial);
  }
}

function readStore(): StoreData {
  ensureStoreFile();
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<StoreData>;
    return {
      settings: {
        ...structuredClone(DEFAULT_SETTINGS),
        ...(parsed.settings || {}),
        paymentDetails: {
          ...DEFAULT_SETTINGS.paymentDetails,
          ...(parsed.settings?.paymentDetails || {}),
        },
        packages: Array.isArray(parsed.settings?.packages)
          ? parsed.settings.packages
          : structuredClone(DEFAULT_SETTINGS.packages),
      },
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      adminPasswordHash:
        typeof parsed.adminPasswordHash === 'string' ? parsed.adminPasswordHash : null,
      staffAdminPasswordHash:
        typeof parsed.staffAdminPasswordHash === 'string' ? parsed.staffAdminPasswordHash : null,
    };
  } catch {
    const fallback: StoreData = {
      settings: structuredClone(DEFAULT_SETTINGS),
      orders: [],
      adminPasswordHash: null,
      staffAdminPasswordHash: null,
    };
    writeStore(fallback);
    return fallback;
  }
}

function writeStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = path.resolve(DATA_DIR, `store.${process.pid}.${Date.now()}.tmp`);
  if (!tmpPath.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid store path');
  }
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmpPath, STORE_PATH);
}

// --- Security helpers ---

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function verifyEnvPassword(password: string, envPass: string): boolean {
  const a = crypto.createHash('sha256').update(password).digest();
  const b = crypto.createHash('sha256').update(envPass).digest();
  return crypto.timingSafeEqual(a, b);
}

function getEnvAdminPassword(): string {
  return (process.env.ADMIN_PASSWORD || '').trim();
}

function getEnvStaffAdminPassword(): string {
  return (process.env.STAFF_ADMIN_PASSWORD || '').trim();
}

function hasAdminCredentials(store: StoreData): boolean {
  return (
    getEnvAdminPassword().length > 0 ||
    getEnvStaffAdminPassword().length > 0 ||
    Boolean(store.adminPasswordHash) ||
    Boolean(store.staffAdminPasswordHash)
  );
}

const activeSessions = new Map<string, { role: AdminRole; expiresAt: number }>();

function issueSessionToken(role: AdminRole): string {
  const token = crypto.randomBytes(32).toString('hex');
  activeSessions.set(token, { role, expiresAt: Date.now() + SESSION_TTL_MS });
  return token;
}

function getSessionForToken(token: string): { role: AdminRole; expiresAt: number } | null {
  const session = activeSessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    activeSessions.delete(token);
    return null;
  }
  return session;
}

function requireAdmin(req: AdminRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization || '';
  const match = auth.match(/^Bearer\s+([a-f0-9]{64})$/i);
  const session = match ? getSessionForToken(match[1]) : null;
  if (!session) {
    res.status(401).json({ error: 'Требуется вход администратора.' });
    return;
  }
  req.adminRole = session.role;
  next();
}

function requireSuperAdmin(req: AdminRequest, res: Response, next: NextFunction): void {
  if (req.adminRole !== 'superadmin') {
    res.status(403).json({ error: 'Доступно только главному администратору.' });
    return;
  }
  next();
}

// Lightweight in-memory rate limiter
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(key: string, maxRequests: number, windowMs: number): boolean {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now > bucket.resetAt) {
    rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (bucket.count >= maxRequests) {
    return false;
  }
  bucket.count += 1;
  return true;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || 'unknown';
}

// --- Domain helpers ---

function normalizeTelegramUsername(raw: string): string | null {
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^https?:\/\/t\.me\//i, '');
  cleaned = cleaned.replace(/^t\.me\//i, '');
  cleaned = cleaned.replace(/^@+/, '');
  cleaned = cleaned.split(/[/?#]/)[0].trim();
  if (!/^[a-zA-Z0-9_]{5,32}$/.test(cleaned)) {
    return null;
  }
  return `@${cleaned}`;
}

function computeOrderPrice(settings: StoreSettings, stars: number): { totalRub: number; effectiveRate: number } {
  const exactPkg = settings.packages.find((p) => p.active && p.stars === stars);
  if (exactPkg && typeof exactPkg.customPriceRub === 'number' && exactPkg.customPriceRub > 0) {
    const total = Math.round(exactPkg.customPriceRub);
    return {
      totalRub: total,
      effectiveRate: Number((total / stars).toFixed(2)),
    };
  }
  const total = Math.ceil(stars * settings.pricePerStarRub);
  return {
    totalRub: total,
    effectiveRate: Number((total / stars).toFixed(2)),
  };
}

function generateOrderCode(existing: OrderRecord[]): string {
  const existingSet = new Set(existing.map((o) => o.orderCode));
  for (let i = 0; i < 20; i++) {
    const num = crypto.randomInt(100000, 999999);
    const code = `ST-${num}`;
    if (!existingSet.has(code)) return code;
  }
  return `ST-${Date.now().toString().slice(-6)}`;
}

function escapeHtml(input: string): string {
  return input
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isTelegramBotConfigured(): boolean {
  return Boolean(
    (process.env.TELEGRAM_BOT_TOKEN || '').trim() &&
      (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim()
  );
}

async function sendTelegramNotification(messageHtml: string): Promise<{ ok: boolean; error?: string }> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = (process.env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (!token || !chatId) {
    return { ok: false, error: 'Telegram Bot не настроен в переменных окружения.' };
  }
  try {
    const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: messageHtml,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
    });
    if (!response.ok) {
      return { ok: false, error: `Telegram API вернул статус ${response.status}` };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Ошибка сети' };
  }
}

function getSafeAppUrl(): string | null {
  const raw = (process.env.APP_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return null;
  }
}

function getLowestStarRate(settings: StoreSettings): number {
  const active = settings.packages.filter((p) => p.active);
  return active.reduce((min, pkg) => {
    const price = pkg.customPriceRub ?? Math.ceil(pkg.stars * settings.pricePerStarRub);
    const rate = price / pkg.stars;
    return rate < min ? rate : min;
  }, settings.pricePerStarRub);
}

async function sendTelegramWelcomeMessage(chatId: string | number, firstName?: string): Promise<void> {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return;

  const store = readStore();
  const appUrl = getSafeAppUrl();
  const lowestRate = getLowestStarRate(store.settings).toFixed(2).replace('.', ',');
  const safeName = firstName ? `, ${escapeHtml(firstName.trim().slice(0, 40))}` : '';
  const buttonLabel = `⭐ ${store.settings.storeName}`;

  const text = [
    `<b>⭐ ${escapeHtml(store.settings.storeName)}</b>`,
    '',
    `Привет${safeName}! 👋`,
    'Быстрая покупка <b>Telegram Stars</b> без входа в аккаунт:',
    '',
    `⭐️ От <b>${lowestRate} ₽</b> за звезду`,
    '💳 Оплата переводом на карту',
    '⚡ Зачисление за 5–15 минут',
    '',
    'Нажмите кнопку ниже 👇',
  ].join('\n');

  const sendWithStyle = async (includeStyle: boolean): Promise<boolean> => {
    const payload: Record<string, unknown> = {
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    };

    if (appUrl) {
      const btn: Record<string, unknown> = appUrl.startsWith('https://')
        ? { text: buttonLabel, web_app: { url: appUrl } }
        : { text: buttonLabel, url: appUrl };
      if (includeStyle) {
        btn.style = 'primary';
      }
      payload.reply_markup = {
        inline_keyboard: [[btn]],
      };
    }

    const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/sendMessage`;
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      console.error('Telegram welcome sendMessage error:', response.status, errText.slice(0, 200));
      return false;
    }
    return true;
  };

  try {
    const sent = await sendWithStyle(true);
    if (!sent) {
      await sendWithStyle(false);
    }
  } catch (err) {
    console.error('Telegram welcome network error:', err instanceof Error ? err.message : 'unknown');
  }
}

async function configureTelegramMenuButton(token: string): Promise<void> {
  const store = readStore();
  const appUrl = getSafeAppUrl();
  const menuLabel = `⭐ ${store.settings.storeName}`;

  try {
    // Register /start command in Telegram command menu
    await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/setMyCommands`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        commands: [{ command: 'start', description: 'Открыть StarWish' }],
      }),
    });
  } catch {
    // non-fatal
  }

  if (!appUrl || !appUrl.startsWith('https://')) return;
  try {
    const url = `https://api.telegram.org/bot${encodeURIComponent(token)}/setChatMenuButton`;
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        menu_button: {
          type: 'web_app',
          text: menuLabel,
          web_app: { url: appUrl },
        },
      }),
    });
  } catch {
    // non-fatal
  }
}

function isPrivateAiStudioUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    return /^ais-(dev|pre)-/.test(host) && host.endsWith('.run.app');
  } catch {
    return false;
  }
}

function startTelegramBotPolling(): void {
  const token = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return;

  const appUrl = getSafeAppUrl();
  if (isPrivateAiStudioUrl(appUrl)) {
    console.log('Telegram bot polling skipped in private preview environment.');
    return;
  }

  void configureTelegramMenuButton(token);

  let offset = 0;
  let stopped = false;

  const poll = async (): Promise<void> => {
    // Ensure no stale webhook blocks getUpdates polling
    try {
      await fetch(
        `https://api.telegram.org/bot${encodeURIComponent(token)}/deleteWebhook?drop_pending_updates=false`,
        { method: 'POST' }
      );
    } catch {
      // ignore
    }

    while (!stopped) {
      try {
        const url =
          `https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates` +
          `?timeout=20&offset=${offset}&allowed_updates=${encodeURIComponent(JSON.stringify(['message']))}`;
        const response = await fetch(url);
        if (response.status === 409) {
          console.log('Telegram bot polling conflict (409), retrying shortly...');
          await new Promise((r) => setTimeout(r, 5000));
          continue;
        }
        if (response.status === 401) {
          console.log('Telegram bot polling stopped: invalid bot token.');
          stopped = true;
          return;
        }
        if (!response.ok) {
          await new Promise((r) => setTimeout(r, 4000));
          continue;
        }
        const data = (await response.json()) as {
          ok?: boolean;
          result?: Array<{
            update_id: number;
            message?: {
              text?: string;
              chat?: { id: number; type?: string };
              from?: { first_name?: string };
            };
          }>;
        };
        if (data.ok && Array.isArray(data.result)) {
          for (const update of data.result) {
            offset = Math.max(offset, update.update_id + 1);
            const msg = update.message;
            const text = (msg?.text || '').trim();
            if (
              msg?.chat?.id &&
              (msg.chat.type === 'private' || /^\/start(@\w+)?(\s|$)/i.test(text))
            ) {
              if (
                /^\/start(@\w+)?(\s|$)/i.test(text) ||
                /^\/menu(@\w+)?(\s|$)/i.test(text) ||
                text.toLowerCase() === 'старт' ||
                text.toLowerCase() === 'меню'
              ) {
                await sendTelegramWelcomeMessage(msg.chat.id, msg.from?.first_name);
              }
            }
          }
        }
      } catch {
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  };

  void poll();
}

function sanitizePackage(pkg: unknown, index: number): StarPackage | null {
  if (!pkg || typeof pkg !== 'object') return null;
  const candidate = pkg as Record<string, unknown>;
  const stars = Math.round(Number(candidate.stars));
  if (!Number.isFinite(stars) || stars < 10 || stars > 1000000) return null;
  const rawPrice = candidate.customPriceRub;
  const customPriceRub =
    rawPrice === null || rawPrice === undefined || rawPrice === ''
      ? null
      : Math.round(Number(rawPrice));
  if (customPriceRub !== null && (!Number.isFinite(customPriceRub) || customPriceRub <= 0)) {
    return null;
  }
  const id =
    typeof candidate.id === 'string' && candidate.id.trim().length > 0
      ? candidate.id.trim().slice(0, 48)
      : `pkg-${stars}-${index}`;
  const label =
    typeof candidate.label === 'string' ? candidate.label.trim().slice(0, 32) : '';
  return {
    id,
    stars,
    customPriceRub,
    label,
    popular: Boolean(candidate.popular),
    active: candidate.active !== false,
  };
}

function verifyTelegramInitData(initData: string): string | null {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!botToken || !initData || initData.length > 4096) return null;

  try {
    const params = new URLSearchParams(initData);
    const receivedHash = params.get('hash');
    if (!receivedHash || !/^[a-f0-9]{64}$/i.test(receivedHash)) return null;

    const entries: string[] = [];
    params.forEach((value, key) => {
      if (key !== 'hash') {
        entries.push(`${key}=${value}`);
      }
    });
    entries.sort();
    const dataCheckString = entries.join('\n');

    const secretKey = crypto
      .createHmac('sha256', 'WebAppData')
      .update(botToken)
      .digest();
    const computedHash = crypto
      .createHmac('sha256', secretKey)
      .update(dataCheckString)
      .digest('hex');

    const a = Buffer.from(computedHash, 'hex');
    const b = Buffer.from(receivedHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return null;
    }

    const authDate = Number(params.get('auth_date') || '0');
    const maxAgeSec = 7 * 24 * 60 * 60;
    if (!Number.isFinite(authDate) || authDate <= 0 || Date.now() / 1000 - authDate > maxAgeSec) {
      return null;
    }

    const userRaw = params.get('user');
    if (!userRaw) return null;
    const user = JSON.parse(userRaw) as { id?: number | string };
    const idStr = String(user?.id ?? '').trim();
    if (!/^\d{4,20}$/.test(idStr)) return null;
    return `tg:${idStr}`;
  } catch {
    return null;
  }
}

function resolveBuyerOwnerKey(req: Request, rawClientId: string): string | null {
  const initDataHeader = req.headers['x-telegram-init-data'];
  if (typeof initDataHeader === 'string' && initDataHeader.trim().length > 0) {
    // If Telegram Mini App sent initData, require valid verification (never fall back to shared device clientId)
    return verifyTelegramInitData(initDataHeader.trim());
  }
  const cleanClientId = rawClientId.trim();
  // Reserve "tg:" prefix exclusively for cryptographically verified Telegram Mini App users
  if (cleanClientId.startsWith('tg:')) return null;
  if (cleanClientId.length < 8 || cleanClientId.length > 100) return null;
  return cleanClientId;
}

function sanitizeOrderForClient(order: OrderRecord) {
  return {
    id: order.id,
    orderCode: order.orderCode,
    clientId: '',
    stars: order.stars,
    pricePerStarRub: order.pricePerStarRub,
    totalRub: order.totalRub,
    telegramUsername: order.telegramUsername,
    buyerComment: '',
    status: order.status,
    adminNote: order.adminNote,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
    paidReportedAt: order.paidReportedAt,
    expiresAt: order.expiresAt,
  };
}

// --- Express App ---

async function startServer() {
  ensureStoreFile();
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));

  // Ultra-lightweight health check for uptime pingers (2 bytes body)
  app.get('/api/health', (_req, res) => {
    res.type('text/plain').send('ok');
  });

  // Public store config
  app.get('/api/config', (_req, res) => {
    const store = readStore();
    res.json({
      settings: store.settings,
      telegramBotEnabled: isTelegramBotConfigured(),
    });
  });

  // Buyer orders for last 30 days — strictly isolated per buyer (no cross-user search)
  app.get('/api/orders/mine', (req, res) => {
    const rawClientId = typeof req.query.clientId === 'string' ? req.query.clientId : '';
    const ownerKey = resolveBuyerOwnerKey(req, rawClientId);
    if (!ownerKey) {
      res.json({ orders: [] });
      return;
    }

    const cutoff = Date.now() - THIRTY_DAYS_MS;
    const store = readStore();

    const matched = store.orders
      .filter((order) => order.clientId === ownerKey)
      .filter((order) => new Date(order.createdAt).getTime() >= cutoff)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .map(sanitizeOrderForClient);

    res.json({ orders: matched });
  });

  // Create order (server-authoritative pricing)
  app.post('/api/orders', async (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`create-order:${ip}`, 25, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Слишком много заявок. Попробуйте через пару минут.' });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const rawStars = Math.round(Number(body.stars));
    const rawUsername = typeof body.telegramUsername === 'string' ? body.telegramUsername : '';
    const rawClientId = typeof body.clientId === 'string' ? body.clientId : '';
    const ownerKey = resolveBuyerOwnerKey(req, rawClientId);
    const buyerComment = '';

    if (!ownerKey) {
      res.status(400).json({ error: 'Некорректный идентификатор сессии покупателя.' });
      return;
    }

    const telegramUsername = normalizeTelegramUsername(rawUsername);
    if (!telegramUsername) {
      res.status(400).json({
        error: 'Укажите корректный Telegram-юзернейм (от 5 до 32 символов: латиница, цифры и _).',
      });
      return;
    }

    const store = readStore();
    const { minCustomStars, maxCustomStars, paymentDetails } = store.settings;
    const isActivePackage = store.settings.packages.some((p) => p.active && p.stars === rawStars);

    if (
      !Number.isFinite(rawStars) ||
      (!isActivePackage && (rawStars < minCustomStars || rawStars > maxCustomStars))
    ) {
      res.status(400).json({
        error: `Выберите пакет или введите количество от ${minCustomStars} до ${maxCustomStars} звёзд.`,
      });
      return;
    }

    const { totalRub, effectiveRate } = computeOrderPrice(store.settings, rawStars);
    const now = new Date();
    const ttlMinutes = Math.max(5, Math.min(180, Number(paymentDetails.orderTtlMinutes) || 30));
    const expiresAt = new Date(now.getTime() + ttlMinutes * 60 * 1000);

    const newOrder: OrderRecord = {
      id: crypto.randomUUID(),
      orderCode: generateOrderCode(store.orders),
      clientId: ownerKey,
      stars: rawStars,
      pricePerStarRub: effectiveRate,
      totalRub,
      telegramUsername,
      buyerComment,
      status: 'pending_payment',
      adminNote: '',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
      paidReportedAt: null,
      expiresAt: expiresAt.toISOString(),
      telegramNotified: false,
    };

    store.orders.unshift(newOrder);
    writeStore(store);

    // Admin is notified only after buyer clicks "Оплатил" (/mark-paid)
    res.status(201).json({ order: sanitizeOrderForClient(newOrder) });
  });

  // Buyer reports payment transferred
  app.post('/api/orders/:id/mark-paid', async (req, res) => {
    const orderId = String(req.params.id || '');
    const body = req.body as Record<string, unknown>;
    const rawClientId = typeof body.clientId === 'string' ? body.clientId : '';
    const ownerKey = resolveBuyerOwnerKey(req, rawClientId);

    const store = readStore();
    const order = store.orders.find((o) => o.id === orderId);
    if (!order) {
      res.status(404).json({ error: 'Заказ не найден.' });
      return;
    }
    if (!ownerKey || order.clientId !== ownerKey) {
      res.status(403).json({ error: 'Нет доступа к этому заказу.' });
      return;
    }
    if (order.status === 'cancelled') {
      res.status(400).json({ error: 'Заказ уже отменён.' });
      return;
    }
    if (order.status === 'pending_payment') {
      order.status = 'paid_review';
      order.paidReportedAt = new Date().toISOString();
      order.updatedAt = new Date().toISOString();
      writeStore(store);

      if (isTelegramBotConfigured()) {
        const msg = [
          `<b>Оплата подтверждена клиентом — ${escapeHtml(order.orderCode)}</b>`,
          `Звёзд: <b>${order.stars.toLocaleString('ru-RU')}</b>`,
          `Сумма: <b>${order.totalRub.toLocaleString('ru-RU')} ₽</b>`,
          `Получатель: <b>${escapeHtml(order.telegramUsername)}</b>`,
          `Проверьте поступление и подтвердите заказ в админ-панели.`,
        ].join('\n');
        const notifyResult = await sendTelegramNotification(msg);
        if (notifyResult.ok) {
          const latest = readStore();
          const found = latest.orders.find((o) => o.id === order.id);
          if (found) {
            found.telegramNotified = true;
            writeStore(latest);
          }
        }
      }
    }

    res.json({ order: sanitizeOrderForClient(order) });
  });

  // --- Admin Auth ---

  app.get('/api/admin/status', (_req, res) => {
    const store = readStore();
    res.json({
      hasPassword: hasAdminCredentials(store),
      envLocked: getEnvAdminPassword().length > 0,
      telegramConfigured: isTelegramBotConfigured(),
    });
  });

  // One-time first-run password setup (locked once set or if env ADMIN_PASSWORD exists)
  app.post('/api/admin/bootstrap', (req, res) => {
    const store = readStore();
    if (hasAdminCredentials(store)) {
      res.status(409).json({ error: 'Пароль администратора уже настроен.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    if (password.length < 4 || password.length > 128) {
      res.status(400).json({ error: 'Код должен содержать от 4 до 128 символов.' });
      return;
    }
    store.adminPasswordHash = hashPassword(password);
    writeStore(store);
    const token = issueSessionToken('superadmin');
    res.status(201).json({ token, role: 'superadmin' });
  });

  app.post('/api/admin/login', (req, res) => {
    const ip = getClientIp(req);
    if (!checkRateLimit(`admin-login:${ip}`, 15, 10 * 60 * 1000)) {
      res.status(429).json({ error: 'Слишком много попыток входа. Подождите 10 минут.' });
      return;
    }
    const body = req.body as Record<string, unknown>;
    const password = typeof body.password === 'string' ? body.password : '';
    const store = readStore();
    const envSuper = getEnvAdminPassword();
    const envStaff = getEnvStaffAdminPassword();

    let role: AdminRole | null = null;
    if (envSuper.length > 0 && verifyEnvPassword(password, envSuper)) {
      role = 'superadmin';
    } else if (envSuper.length === 0 && store.adminPasswordHash && verifyPasswordHash(password, store.adminPasswordHash)) {
      role = 'superadmin';
    } else if (envStaff.length > 0 && verifyEnvPassword(password, envStaff)) {
      role = 'admin';
    } else if (envStaff.length === 0 && store.staffAdminPasswordHash && verifyPasswordHash(password, store.staffAdminPasswordHash)) {
      role = 'admin';
    }

    if (!role) {
      res.status(401).json({ error: 'Неверный код доступа.' });
      return;
    }

    const token = issueSessionToken(role);
    res.json({ token, role });
  });

  app.post('/api/admin/logout', (req, res) => {
    const auth = req.headers.authorization || '';
    const match = auth.match(/^Bearer\s+([a-f0-9]{64})$/i);
    if (match) {
      activeSessions.delete(match[1]);
    }
    res.json({ ok: true });
  });

  // --- Protected Admin Routes ---

  app.get('/api/admin/orders', requireAdmin, (req: AdminRequest, res) => {
    const store = readStore();
    const orders = [...store.orders].sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    );
    res.json({
      orders,
      settings: store.settings,
      role: req.adminRole || 'admin',
      telegramConfigured: isTelegramBotConfigured(),
    });
  });

  app.patch('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const orderId = String(req.params.id || '');
    const body = req.body as Record<string, unknown>;
    const store = readStore();
    const order = store.orders.find((o) => o.id === orderId);
    if (!order) {
      res.status(404).json({ error: 'Заказ не найден.' });
      return;
    }

    if (body.status !== undefined) {
      if (typeof body.status !== 'string' || !ALLOWED_STATUSES.has(body.status as OrderStatus)) {
        res.status(400).json({ error: 'Недопустимый статус заказа.' });
        return;
      }
      order.status = body.status as OrderStatus;
    }

    if (typeof body.adminNote === 'string') {
      order.adminNote = body.adminNote.trim().slice(0, 300);
    }

    order.updatedAt = new Date().toISOString();
    writeStore(store);
    res.json({ order });
  });

  app.delete('/api/admin/orders/:id', requireAdmin, (req, res) => {
    const orderId = String(req.params.id || '');
    const store = readStore();
    const prevLen = store.orders.length;
    store.orders = store.orders.filter((o) => o.id !== orderId);
    if (store.orders.length === prevLen) {
      res.status(404).json({ error: 'Заказ не найден.' });
      return;
    }
    writeStore(store);
    res.json({ ok: true });
  });

  app.put('/api/admin/settings', requireAdmin, (req: AdminRequest, res) => {
    const body = req.body as Partial<StoreSettings>;
    const store = readStore();
    const isSuper = req.adminRole === 'superadmin';

    // Regular admins are strictly blocked from changing bank details, support handle, or store name
    if (
      !isSuper &&
      (body.paymentDetails !== undefined ||
        body.supportUsername !== undefined ||
        body.storeName !== undefined)
    ) {
      res.status(403).json({
        error: 'Изменять реквизиты и контакты может только главный администратор.',
      });
      return;
    }

    const pricePerStarRub = Number(body.pricePerStarRub ?? store.settings.pricePerStarRub);
    if (!Number.isFinite(pricePerStarRub) || pricePerStarRub < 0.1 || pricePerStarRub > 500) {
      res.status(400).json({ error: 'Базовая цена за звезду должна быть от 0.1 до 500 ₽.' });
      return;
    }

    const minCustomStars = Math.round(Number(body.minCustomStars ?? store.settings.minCustomStars));
    const maxCustomStars = Math.round(Number(body.maxCustomStars ?? store.settings.maxCustomStars));
    if (
      !Number.isFinite(minCustomStars) ||
      !Number.isFinite(maxCustomStars) ||
      minCustomStars < 10 ||
      maxCustomStars < minCustomStars ||
      maxCustomStars > 1000000
    ) {
      res.status(400).json({ error: 'Проверьте диапазон произвольного количества звёзд.' });
      return;
    }

    let supportUsername = store.settings.supportUsername;
    if (isSuper && typeof body.supportUsername === 'string') {
      const normalized = normalizeTelegramUsername(body.supportUsername);
      if (!normalized) {
        res.status(400).json({ error: 'Укажите корректный Telegram-юзернейм поддержки.' });
        return;
      }
      supportUsername = normalized;
    }

    let packages = store.settings.packages;
    if (Array.isArray(body.packages)) {
      const sanitized = body.packages
        .map((pkg, idx) => sanitizePackage(pkg, idx))
        .filter((pkg): pkg is StarPackage => pkg !== null)
        .sort((a, b) => a.stars - b.stars);
      if (sanitized.length === 0) {
        res.status(400).json({ error: 'Должен остаться хотя бы один пакет звёзд.' });
        return;
      }
      packages = sanitized;
    }

    const pd = isSuper && body.paymentDetails ? body.paymentDetails : store.settings.paymentDetails;
    const nextSettings: StoreSettings = {
      storeName:
        isSuper && typeof body.storeName === 'string' && body.storeName.trim()
          ? body.storeName.trim().slice(0, 48)
          : store.settings.storeName,
      supportUsername,
      pricePerStarRub: Number(pricePerStarRub.toFixed(2)),
      minCustomStars,
      maxCustomStars,
      packages,
      paymentDetails: {
        bankName: String(pd.bankName || '').trim().slice(0, 64),
        cardNumber: String(pd.cardNumber || '').trim().slice(0, 32),
        sbpPhone: String(pd.sbpPhone || '').trim().slice(0, 32),
        recipientName: String(pd.recipientName || '').trim().slice(0, 64),
        transferNoteHint: String(pd.transferNoteHint || '').trim().slice(0, 220),
        orderTtlMinutes: Math.max(5, Math.min(180, Math.round(Number(pd.orderTtlMinutes) || 30))),
      },
    };

    store.settings = nextSettings;
    writeStore(store);
    res.json({ settings: nextSettings });
  });

  app.post('/api/admin/test-telegram', requireAdmin, requireSuperAdmin, async (_req, res) => {
    if (!isTelegramBotConfigured()) {
      res.status(400).json({
        error:
          'Сначала добавьте TELEGRAM_BOT_TOKEN и TELEGRAM_ADMIN_CHAT_ID в настройки секретов окружения.',
      });
      return;
    }
    const result = await sendTelegramNotification(
      '<b>Тестовое уведомление</b>\nБот подключён к StarWish.'
    );
    if (!result.ok) {
      res.status(502).json({ error: result.error || 'Не удалось отправить сообщение.' });
      return;
    }
    res.json({ ok: true });
  });

  // --- Vite / Static ---

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://localhost:${PORT}`);
    startTelegramBotPolling();
  });
}

startServer();

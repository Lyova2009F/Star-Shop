/**
 * StarWish Cloudflare Worker + KV Backend
 * ----------------------------------------
 * Full backend on Cloudflare Free Tier — NO Google Sign-In & NO FIREBASE_SERVICE_ACCOUNT_JSON!
 *
 * Bindings (Settings -> Bindings -> KV namespace):
 *   - STORE_KV                  : KV namespace for settings, orders, reviews, and added admins
 *
 * Variables / Secrets (Settings -> Variables and Secrets):
 *   - BOT_TOKEN                 : Token from @BotFather (also accepts TELEGRAM_BOT_TOKEN) [Secret]
 *   - WEBHOOK_SECRET            : Secret token set in Telegram setWebhook             [Secret]
 *   - SITE_URL                  : https://lyova2009f.github.io/Star-Shop/ (or APP_URL) [Text]
 *   - TELEGRAM_ADMIN_CHAT_ID    : Numeric Telegram chat ID for paid-order alerts       [Text]
 *   - SUPERADMIN_TELEGRAM_ID    : Optional override (default: 6159277464)              [Text]
 *   - ADMIN_TELEGRAM_IDS        : Optional override (default: 1053227539)              [Text]
 */

const DEFAULT_SITE_URL = 'https://lyova2009f.github.io/Star-Shop/';
const DEFAULT_SUPERADMIN_TG_IDS = ['6159277464'];
const DEFAULT_ADMIN_TG_IDS = ['1053227539'];
const DEFAULT_ALLOWED_ORIGINS = [
  'https://lyova2009f.github.io',
  'https://triple-blend-t6lcq.web.app',
  'https://triple-blend-t6lcq.firebaseapp.com',
];

const ORDER_HISTORY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
const SESSION_TTL_SEC = 24 * 3600;
const MAX_REVIEWS = 200;
const MAX_ADMINS = 50;

const VALID_ORDER_STATUSES = [
  'pending_payment',
  'paid_review',
  'processing',
  'completed',
  'cancelled',
];

const DEFAULT_STORE_SETTINGS = {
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

const encoder = new TextEncoder();

function getBotToken(env) {
  return String(env.BOT_TOKEN || env.TELEGRAM_BOT_TOKEN || '').trim();
}

function getSiteUrl(env) {
  const raw = String(env.SITE_URL || env.APP_URL || DEFAULT_SITE_URL).trim();
  return raw.startsWith('https://') ? raw : DEFAULT_SITE_URL;
}

function getOriginFromUrl(fullUrl) {
  try {
    return new URL(fullUrl).origin;
  } catch {
    return '';
  }
}

function safeEqual(a, b) {
  const s1 = String(a ?? '');
  const s2 = String(b ?? '');
  if (!s1 || !s2 || s1.length !== s2.length) return false;
  let diff = 0;
  for (let i = 0; i < s1.length; i++) {
    diff |= s1.charCodeAt(i) ^ s2.charCodeAt(i);
  }
  return diff === 0;
}

function escapeHtml(input) {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function parseIdList(raw, fallbackList) {
  const str = String(raw || '').trim();
  if (!str) return fallbackList;
  return str
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^\d{4,20}$/.test(s));
}

function corsHeaders(env, request) {
  const allowed = new Set(DEFAULT_ALLOWED_ORIGINS);
  const siteOrigin = getOriginFromUrl(getSiteUrl(env));
  if (siteOrigin) allowed.add(siteOrigin);
  const reqOrigin = String(request.headers.get('Origin') || '').trim().replace(/\/+$/, '');
  const allow = reqOrigin && (allowed.has(reqOrigin) || reqOrigin.startsWith('http://localhost')) ? reqOrigin : '';
  return {
    ...(allow ? { 'Access-Control-Allow-Origin': allow } : {}),
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Notify-Secret',
    Vary: 'Origin',
  };
}

function jsonRes(cors, data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

function isValidId(id, minLen = 1) {
  return typeof id === 'string' && id.length >= minLen && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function isValidUsername(u) {
  return typeof u === 'string' && /^@[a-zA-Z0-9_]{5,32}$/.test(u);
}

function bytesToHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlEncode(str) {
  return btoa(unescape(encodeURIComponent(str)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function base64UrlDecode(b64) {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return decodeURIComponent(escape(atob(padded)));
}

async function hmacSha256(keyBytes, message) {
  const key = await crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  return crypto.subtle.sign('HMAC', key, encoder.encode(message));
}

async function verifyTelegramInitData(initData, botToken) {
  if (!initData || !botToken) return null;
  const params = new URLSearchParams(initData);
  const hash = (params.get('hash') || '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(hash)) return null;

  const entries = [];
  for (const [key, value] of params.entries()) {
    if (key === 'hash') continue;
    entries.push([key, value]);
  }
  entries.sort(([a], [b]) => a.localeCompare(b));
  const dataCheckString = entries.map(([k, v]) => `${k}=${v}`).join('\n');

  const secretKey = await hmacSha256(encoder.encode('WebAppData'), botToken);
  const computed = bytesToHex(await hmacSha256(secretKey, dataCheckString));
  if (!safeEqual(computed, hash)) return null;

  const authDate = Number(params.get('auth_date') || 0);
  const nowSec = Math.floor(Date.now() / 1000);
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > 86400 || authDate > nowSec + 300) {
    return null;
  }

  const userRaw = params.get('user');
  if (!userRaw) return null;
  try {
    const user = JSON.parse(userRaw);
    if (!user || !user.id) return null;
    return {
      id: String(user.id),
      username: typeof user.username === 'string' ? user.username : '',
      firstName: typeof user.first_name === 'string' ? user.first_name : '',
    };
  } catch {
    return null;
  }
}

async function signSessionToken(botToken, tgId, role) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SEC;
  const payload = base64UrlEncode(JSON.stringify({ tgId, role, exp }));
  const keyBytes = await hmacSha256(encoder.encode('StarWishAdminSession'), botToken);
  const sig = bytesToHex(await hmacSha256(keyBytes, `v1.${payload}`));
  return `v1.${payload}.${sig}`;
}

async function verifySessionToken(env, request) {
  const botToken = getBotToken(env);
  if (!botToken) return null;
  const authHeader = String(request.headers.get('Authorization') || '').trim();
  if (!authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1') return null;

  const payload = parts[1];
  const sig = parts[2].toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sig)) return null;

  const keyBytes = await hmacSha256(encoder.encode('StarWishAdminSession'), botToken);
  const expected = bytesToHex(await hmacSha256(keyBytes, `v1.${payload}`));
  if (!safeEqual(expected, sig)) return null;

  try {
    const decoded = JSON.parse(base64UrlDecode(payload));
    const tgId = String(decoded.tgId || '');
    const exp = Number(decoded.exp || 0);
    if (!/^\d{4,20}$/.test(tgId) || exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    const role = await resolveRoleForTgId(env, tgId);
    if (!role) return null;
    return { tgId, role };
  } catch {
    return null;
  }
}

async function getDynamicAdmins(env) {
  if (!env.STORE_KV) return [];
  const raw = await env.STORE_KV.get('admins', 'json');
  if (!Array.isArray(raw)) return [];
  return raw.filter((a) => a && typeof a.tgId === 'string' && /^\d{4,20}$/.test(a.tgId));
}

async function resolveRoleForTgId(env, tgId) {
  const superAdminIds = parseIdList(env.SUPERADMIN_TELEGRAM_ID, DEFAULT_SUPERADMIN_TG_IDS);
  const adminIds = parseIdList(env.ADMIN_TELEGRAM_IDS, DEFAULT_ADMIN_TG_IDS);
  if (superAdminIds.includes(tgId)) return 'superadmin';
  if (adminIds.includes(tgId)) return 'admin';
  const dynamic = await getDynamicAdmins(env);
  if (dynamic.some((a) => a.tgId === tgId)) return 'admin';
  return null;
}

function normalizeReviewsUrl(raw) {
  const trimmed = String(raw || '').trim().slice(0, 300);
  if (!trimmed) return '';
  if (/^https?:\/\/.+/i.test(trimmed)) return trimmed;
  if (/^(t\.me|telegram\.me)\/.+/i.test(trimmed)) return `https://${trimmed}`;
  throw new Error('Ссылка должна начинаться с https:// (или t.me/...)');
}

function sanitizePackage(raw, idx) {
  if (!raw || typeof raw !== 'object') return null;
  const stars = Math.round(Number(raw.stars));
  if (!Number.isFinite(stars) || stars < 10 || stars > 1000000) return null;
  const customRaw = raw.customPriceRub;
  const customPriceRub =
    customRaw === null || customRaw === undefined || customRaw === ''
      ? null
      : Math.round(Number(customRaw));
  return {
    id: typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 48) : `pkg-${stars}-${idx}`,
    stars,
    customPriceRub:
      customPriceRub !== null && Number.isFinite(customPriceRub) && customPriceRub > 0
        ? customPriceRub
        : null,
    label: typeof raw.label === 'string' ? raw.label.slice(0, 48) : '',
    popular: Boolean(raw.popular),
    active: raw.active !== false,
  };
}

function sanitizeSettings(input) {
  if (!input || typeof input !== 'object') {
    throw new Error('Некорректные настройки');
  }
  const storeName = String(input.storeName || '').trim().slice(0, 48);
  if (!storeName) throw new Error('Укажите название магазина');

  const supportRaw = String(input.supportUsername || '').trim().replace(/^@+/, '');
  const supportUsername = `@${supportRaw}`;
  if (!isValidUsername(supportUsername)) {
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

  const packages = Array.isArray(input.packages)
    ? input.packages.map((p, idx) => sanitizePackage(p, idx)).filter(Boolean).slice(0, 20)
    : [];
  if (packages.length === 0) throw new Error('Добавьте хотя бы один пакет');

  const pd = input.paymentDetails || {};
  const ttl = Math.round(Number(pd.orderTtlMinutes) || 30);

  return {
    storeName,
    supportUsername,
    pricePerStarRub,
    minCustomStars,
    maxCustomStars,
    packages,
    paymentDetails: {
      bankName: String(pd.bankName || '').trim().slice(0, 64),
      cardNumber: String(pd.cardNumber || '').trim().slice(0, 32),
      sbpPhone: String(pd.sbpPhone || '').trim().slice(0, 32),
      recipientName: '',
      transferNoteHint: '',
      orderTtlMinutes: Math.max(5, Math.min(180, ttl)),
    },
    reviewsUrl: normalizeReviewsUrl(input.reviewsUrl || ''),
  };
}

async function getSettingsFromKv(env) {
  if (!env.STORE_KV) return { settings: DEFAULT_STORE_SETTINGS, exists: false };
  const stored = await env.STORE_KV.get('settings', 'json');
  if (!stored || typeof stored !== 'object') {
    return { settings: DEFAULT_STORE_SETTINGS, exists: false };
  }
  return {
    settings: {
      ...DEFAULT_STORE_SETTINGS,
      ...stored,
      paymentDetails: {
        ...DEFAULT_STORE_SETTINGS.paymentDetails,
        ...(stored.paymentDetails || {}),
        recipientName: '',
        transferNoteHint: '',
      },
      reviewsUrl: typeof stored.reviewsUrl === 'string' ? stored.reviewsUrl : '',
    },
    exists: true,
  };
}

function calculatePrice(settings, stars) {
  const safeStars = Math.max(0, Math.round(stars));
  const exact = settings.packages.find((p) => p.active !== false && p.stars === safeStars);
  if (exact && typeof exact.customPriceRub === 'number' && exact.customPriceRub > 0) {
    const totalRub = Math.round(exact.customPriceRub);
    return { totalRub, effectiveRate: Number((totalRub / safeStars).toFixed(2)) };
  }
  const totalRub = Math.ceil(safeStars * settings.pricePerStarRub);
  return { totalRub, effectiveRate: Number((totalRub / safeStars).toFixed(2)) };
}

function generateOrderCode() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return `ST-${100000 + (arr[0] % 900000)}`;
}

async function listAllOrders(env, maxCount = 150) {
  const listed = await env.STORE_KV.list({ prefix: 'order:', limit: 500 });
  const keys = listed.keys.slice(0, maxCount);
  const items = await Promise.all(keys.map((k) => env.STORE_KV.get(k.name, 'json')));
  return items
    .filter((o) => o && typeof o.id === 'string')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

async function tgCall(token, method, payload) {
  return fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

async function sendPaidAlert(env, order) {
  const botToken = getBotToken(env);
  const chatId = String(env.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (!botToken || !chatId) return false;

  const text = [
    `<b>Оплата подтверждена клиентом — ${escapeHtml(order.orderCode)}</b>`,
    `Звёзд: <b>${Math.round(order.stars).toLocaleString('ru-RU')}</b>`,
    `Сумма: <b>${Math.round(order.totalRub).toLocaleString('ru-RU')} ₽</b>`,
    `Получатель: <b>${escapeHtml(order.telegramUsername)}</b>`,
    'Проверьте поступление и подтвердите заказ в админ-панели.',
  ].join('\n');

  const res = await tgCall(botToken, 'sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  });
  return res.ok;
}

async function sendStarWishReply(env, botToken, chatId, isStart) {
  const siteUrl = getSiteUrl(env);
  const { settings } = await getSettingsFromKv(env);
  const storeName = String(settings.storeName || 'StarWish').slice(0, 48);

  let minRate = Number(settings.pricePerStarRub) || 1.75;
  for (const pkg of settings.packages || []) {
    if (!pkg || pkg.active === false) continue;
    const stars = Number(pkg.stars);
    const customPrice = Number(pkg.customPriceRub);
    if (stars > 0 && customPrice > 0) {
      const r = customPrice / stars;
      if (r < minRate) minRate = r;
    }
  }
  const lowestRate = minRate.toFixed(2).replace('.', ',');

  const responseText = isStart
    ? [
        `<b>⭐ Добро пожаловать в ${escapeHtml(storeName)}!</b>`,
        '',
        'Здесь ты можешь быстро купить <b>Telegram Stars</b> без входа в аккаунт. ✨',
        '',
        `⭐️ От <b>${lowestRate} ₽</b> за звезду`,
        '💳 Оплата переводом на карту',
        '⚡ Зачисление за 5–15 минут',
        '',
        'Нажми кнопку ниже и выбери нужное количество звёзд! 🚀',
      ].join('\n')
    : [
        'Привет! 👋',
        '',
        'Чтобы открыть магазин или начать заново, отправь команду /start.',
      ].join('\n');

  const buttonLabel = `⭐ Открыть ${storeName}`;
  const basePayload = {
    chat_id: chatId,
    text: responseText,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };

  const r1 = await tgCall(botToken, 'sendMessage', {
    ...basePayload,
    reply_markup: {
      inline_keyboard: [[{ text: buttonLabel, web_app: { url: siteUrl }, style: 'primary' }]],
    },
  });

  if (!r1.ok) {
    return tgCall(botToken, 'sendMessage', {
      ...basePayload,
      reply_markup: {
        inline_keyboard: [[{ text: buttonLabel, web_app: { url: siteUrl } }]],
      },
    });
  }
  return r1;
}

function requireKv(env, cors) {
  if (!env.STORE_KV) {
    return jsonRes(cors, { error: 'STORE_KV не подключён (Settings -> Bindings -> KV namespace: STORE_KV)' }, 503);
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (request.method === 'GET' && url.pathname === '/') {
      return new Response('StarWish Telegram Worker is running successfully!', {
        status: 200,
        headers: cors,
      });
    }

    if (url.pathname === '/health') {
      return new Response('ok', { status: 200, headers: cors });
    }

    const botToken = getBotToken(env);

    // 1. Telegram Webhook (/start, /menu, старт, меню)
    if (url.pathname === '/webhook') {
      if (request.method !== 'POST') {
        return new Response('Method not allowed', { status: 405 });
      }
      const secret = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
      if (!env.WEBHOOK_SECRET || !safeEqual(secret, env.WEBHOOK_SECRET)) {
        return new Response('Unauthorized', { status: 401 });
      }
      if (!botToken) {
        return new Response('BOT_TOKEN not configured', { status: 500 });
      }

      try {
        const update = await request.json();
        const message = update?.message;
        if (!message || !message.chat) {
          return new Response('OK', { status: 200 });
        }
        const chatId = message.chat.id;
        const text = String(message.text || '').trim();
        const isStart =
          /^\/start(?:@[a-zA-Z0-9_]+)?(?:\s|$)/i.test(text) ||
          /^\/menu(?:@[a-zA-Z0-9_]+)?(?:\s|$)/i.test(text) ||
          text.toLowerCase() === 'старт' ||
          text.toLowerCase() === 'меню';

        const tgRes = await sendStarWishReply(env, botToken, chatId, isStart);
        if (!tgRes.ok) {
          return new Response('Telegram API error', { status: 500 });
        }
        return new Response('OK', { status: 200 });
      } catch {
        return new Response('Internal server error', { status: 500 });
      }
    }

    // 2. Вход в админку по Telegram ID (без Google и без Firebase!)
    if (url.pathname === '/admin-auth' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const initData = String(body.initData || '').trim();
      if (!initData) return jsonRes(cors, { error: 'Missing initData' }, 400);
      if (!botToken) return jsonRes(cors, { error: 'BOT_TOKEN not configured' }, 503);

      const tgUser = await verifyTelegramInitData(initData, botToken);
      if (!tgUser) return jsonRes(cors, { error: 'Invalid Telegram signature' }, 401);

      const role = await resolveRoleForTgId(env, tgUser.id);
      if (!role) return jsonRes(cors, { error: 'Access denied', tgId: tgUser.id }, 403);

      const token = await signSessionToken(botToken, tgUser.id, role);
      return jsonRes(cors, {
        token,
        role,
        tgId: tgUser.id,
        username: tgUser.username,
        firstName: tgUser.firstName,
      });
    }

    // 3. Проверка текущей сессии админа
    if (url.pathname === '/api/admin/me' && request.method === 'GET') {
      const session = await verifySessionToken(env, request);
      if (!session) return jsonRes(cors, { error: 'Unauthorized' }, 401);
      return jsonRes(cors, session);
    }

    // --- PUBLIC STOREFRONT ROUTES (KV) ---
    if (url.pathname === '/api/settings' && request.method === 'GET') {
      const kvErr = requireKv(env, cors);
      if (kvErr) return kvErr;
      const result = await getSettingsFromKv(env);
      return jsonRes(cors, result);
    }

    if (url.pathname === '/api/orders' && request.method === 'POST') {
      const kvErr = requireKv(env, cors);
      if (kvErr) return kvErr;
      const body = await request.json().catch(() => ({}));
      const ownerId = String(body.ownerId || '').trim();
      const stars = Math.round(Number(body.stars));
      const telegramUsername = String(body.telegramUsername || '').trim();

      if (!isValidId(ownerId, 24)) return jsonRes(cors, { error: 'Некорректный ID покупателя' }, 400);
      if (!isValidUsername(telegramUsername)) {
        return jsonRes(cors, { error: 'Укажите корректный @username' }, 400);
      }

      const { settings } = await getSettingsFromKv(env);
      if (
        !Number.isFinite(stars) ||
        stars < settings.minCustomStars ||
        stars > settings.maxCustomStars
      ) {
        return jsonRes(
          cors,
          { error: `Количество звёзд: от ${settings.minCustomStars} до ${settings.maxCustomStars}` },
          400
        );
      }

      const { totalRub, effectiveRate } = calculatePrice(settings, stars);
      const id = crypto.randomUUID();
      const now = new Date();
      const ttlMinutes = Math.max(5, Math.min(180, Number(settings.paymentDetails?.orderTtlMinutes || 30)));
      const order = {
        id,
        orderCode: generateOrderCode(),
        ownerId,
        clientId: ownerId,
        stars,
        pricePerStarRub: effectiveRate,
        totalRub: Math.max(1, totalRub),
        telegramUsername,
        buyerComment: '',
        status: 'pending_payment',
        adminNote: '',
        createdAt: now.toISOString(),
        updatedAt: now.toISOString(),
        paidReportedAt: null,
        expiresAt: new Date(now.getTime() + ttlMinutes * 60_000).toISOString(),
      };

      await env.STORE_KV.put(`order:${id}`, JSON.stringify(order));
      const buyerKey = `buyer_orders:${ownerId}`;
      const existingIds = (await env.STORE_KV.get(buyerKey, 'json')) || [];
      const nextIds = [id, ...(Array.isArray(existingIds) ? existingIds : []).filter((x) => x !== id)].slice(0, 50);
      await env.STORE_KV.put(buyerKey, JSON.stringify(nextIds));

      return jsonRes(cors, { order }, 201);
    }

    if (url.pathname === '/api/orders/my' && request.method === 'GET') {
      const kvErr = requireKv(env, cors);
      if (kvErr) return kvErr;
      const ownerId = String(url.searchParams.get('ownerId') || '').trim();
      if (!isValidId(ownerId, 24)) return jsonRes(cors, { orders: [] });

      const ids = (await env.STORE_KV.get(`buyer_orders:${ownerId}`, 'json')) || [];
      if (!Array.isArray(ids) || ids.length === 0) return jsonRes(cors, { orders: [] });

      const items = await Promise.all(ids.slice(0, 50).map((id) => env.STORE_KV.get(`order:${id}`, 'json')));
      const cutoff = Date.now() - ORDER_HISTORY_DAYS_MS;
      const orders = items
        .filter((o) => o && o.ownerId === ownerId && new Date(o.createdAt).getTime() >= cutoff)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

      return jsonRes(cors, { orders });
    }

    if (url.pathname === '/api/orders/paid' && request.method === 'POST') {
      const kvErr = requireKv(env, cors);
      if (kvErr) return kvErr;
      const body = await request.json().catch(() => ({}));
      const ownerId = String(body.ownerId || '').trim();
      const orderId = String(body.orderId || '').trim();
      if (!isValidId(ownerId, 24) || !isValidId(orderId, 1)) {
        return jsonRes(cors, { error: 'Invalid order reference' }, 400);
      }

      const order = await env.STORE_KV.get(`order:${orderId}`, 'json');
      if (!order || order.ownerId !== ownerId) {
        return jsonRes(cors, { error: 'Заказ не найден' }, 404);
      }
      if (order.status === 'pending_payment') {
        const nowIso = new Date().toISOString();
        order.status = 'paid_review';
        order.paidReportedAt = nowIso;
        order.updatedAt = nowIso;
        await env.STORE_KV.put(`order:${orderId}`, JSON.stringify(order));
      }

      const notified = order.status === 'paid_review' ? await sendPaidAlert(env, order).catch(() => false) : false;
      return jsonRes(cors, { order: { ...order, telegramNotified: notified }, notified });
    }

    if (url.pathname === '/api/reviews' && request.method === 'POST') {
      const kvErr = requireKv(env, cors);
      if (kvErr) return kvErr;
      const body = await request.json().catch(() => ({}));
      const author = String(body.author || '').trim().slice(0, 48);
      const text = String(body.text || '').trim().slice(0, 800);
      const rating = Math.max(1, Math.min(5, Math.round(Number(body.rating) || 5)));

      if (text.length < 3) {
        return jsonRes(cors, { error: 'Напишите хотя бы пару слов (от 3 символов)' }, 400);
      }

      const review = {
        id: crypto.randomUUID(),
        author,
        rating,
        text,
        createdAt: new Date().toISOString(),
      };
      const existing = (await env.STORE_KV.get('reviews', 'json')) || [];
      const next = [review, ...(Array.isArray(existing) ? existing : [])].slice(0, MAX_REVIEWS);
      await env.STORE_KV.put('reviews', JSON.stringify(next));
      return jsonRes(cors, { review }, 201);
    }

    // --- ADMIN ROUTES (require valid signed Telegram session token) ---
    if (url.pathname.startsWith('/api/admin/')) {
      const kvErr = requireKv(env, cors);
      if (kvErr) return kvErr;
      const session = await verifySessionToken(env, request);
      if (!session) return jsonRes(cors, { error: 'Unauthorized' }, 401);

      // Orders
      if (url.pathname === '/api/admin/orders' && request.method === 'GET') {
        const orders = await listAllOrders(env, 150);
        return jsonRes(cors, { orders });
      }

      const orderMatch = url.pathname.match(/^\/api\/admin\/orders\/([a-zA-Z0-9_-]+)$/);
      if (orderMatch) {
        const orderId = orderMatch[1];
        if (request.method === 'PATCH') {
          const order = await env.STORE_KV.get(`order:${orderId}`, 'json');
          if (!order) return jsonRes(cors, { error: 'Order not found' }, 404);
          const body = await request.json().catch(() => ({}));
          if (body.status !== undefined) {
            if (!VALID_ORDER_STATUSES.includes(body.status)) {
              return jsonRes(cors, { error: 'Invalid status' }, 400);
            }
            order.status = body.status;
            if (body.status === 'paid_review' && !order.paidReportedAt) {
              order.paidReportedAt = new Date().toISOString();
            }
          }
          if (body.adminNote !== undefined) {
            order.adminNote = String(body.adminNote || '').slice(0, 300);
          }
          order.updatedAt = new Date().toISOString();
          await env.STORE_KV.put(`order:${orderId}`, JSON.stringify(order));
          return jsonRes(cors, { order });
        }
        if (request.method === 'DELETE') {
          await env.STORE_KV.delete(`order:${orderId}`);
          return jsonRes(cors, { ok: true });
        }
      }

      // Reviews
      if (url.pathname === '/api/admin/reviews' && request.method === 'GET') {
        const existing = (await env.STORE_KV.get('reviews', 'json')) || [];
        return jsonRes(cors, { reviews: Array.isArray(existing) ? existing : [] });
      }

      const reviewMatch = url.pathname.match(/^\/api\/admin\/reviews\/([a-zA-Z0-9_-]+)$/);
      if (reviewMatch && request.method === 'DELETE') {
        const reviewId = reviewMatch[1];
        const existing = (await env.STORE_KV.get('reviews', 'json')) || [];
        const next = (Array.isArray(existing) ? existing : []).filter((r) => r && r.id !== reviewId);
        await env.STORE_KV.put('reviews', JSON.stringify(next));
        return jsonRes(cors, { ok: true });
      }

      // Settings (full access for ANY authorized admin)
      if (url.pathname === '/api/admin/settings' && request.method === 'PUT') {
        try {
          const body = await request.json().catch(() => ({}));
          const clean = sanitizeSettings(body);
          await env.STORE_KV.put('settings', JSON.stringify(clean));
          return jsonRes(cors, { settings: clean });
        } catch (err) {
          return jsonRes(cors, { error: err instanceof Error ? err.message : 'Ошибка сохранения' }, 400);
        }
      }

      if (url.pathname === '/api/admin/reviews-url' && request.method === 'PATCH') {
        try {
          const body = await request.json().catch(() => ({}));
          const cleanUrl = normalizeReviewsUrl(body.reviewsUrl || '');
          const { settings } = await getSettingsFromKv(env);
          const next = { ...settings, reviewsUrl: cleanUrl };
          await env.STORE_KV.put('settings', JSON.stringify(next));
          return jsonRes(cors, { reviewsUrl: cleanUrl, settings: next });
        } catch (err) {
          return jsonRes(cors, { error: err instanceof Error ? err.message : 'Ошибка ссылки' }, 400);
        }
      }

      // Dynamic Telegram Admins (MAIN BOSS ONLY!)
      if (url.pathname === '/api/admin/admins' && request.method === 'GET') {
        if (session.role !== 'superadmin') return jsonRes(cors, { error: 'Forbidden' }, 403);
        const admins = await getDynamicAdmins(env);
        return jsonRes(cors, { admins });
      }

      if (url.pathname === '/api/admin/admins' && request.method === 'POST') {
        if (session.role !== 'superadmin') return jsonRes(cors, { error: 'Forbidden' }, 403);
        const body = await request.json().catch(() => ({}));
        const tgId = String(body.tgId || '').trim();
        const label = String(body.label || '').trim().slice(0, 48);
        if (!/^\d{4,20}$/.test(tgId)) {
          return jsonRes(cors, { error: 'Telegram ID должен состоять только из цифр (4–20)' }, 400);
        }
        const existing = await getDynamicAdmins(env);
        const filtered = existing.filter((a) => a.tgId !== tgId);
        const next = [{ tgId, label, createdAt: new Date().toISOString() }, ...filtered].slice(0, MAX_ADMINS);
        await env.STORE_KV.put('admins', JSON.stringify(next));
        return jsonRes(cors, { admins: next }, 201);
      }

      const adminMatch = url.pathname.match(/^\/api\/admin\/admins\/(\d{4,20})$/);
      if (adminMatch && request.method === 'DELETE') {
        if (session.role !== 'superadmin') return jsonRes(cors, { error: 'Forbidden' }, 403);
        const targetId = adminMatch[1];
        const superAdminIds = parseIdList(env.SUPERADMIN_TELEGRAM_ID, DEFAULT_SUPERADMIN_TG_IDS);
        if (superAdminIds.includes(targetId)) {
          return jsonRes(cors, { error: 'Нельзя удалить главного босса' }, 400);
        }
        const existing = await getDynamicAdmins(env);
        const next = existing.filter((a) => a.tgId !== targetId);
        await env.STORE_KV.put('admins', JSON.stringify(next));
        return jsonRes(cors, { admins: next });
      }

      return jsonRes(cors, { error: 'Not found' }, 404);
    }

    return new Response('Not found', { status: 404, headers: cors });
  },
};

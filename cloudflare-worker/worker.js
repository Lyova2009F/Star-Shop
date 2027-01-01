/**
 * StarWish Cloudflare Worker
 * --------------------------
 * Replaces Render for:
 *   1. Telegram bot commands (/start, /menu) via POST /webhook
 *   2. Paid-order alerts after buyer taps "Оплатил" via POST /notify-paid
 *   3. Passwordless Telegram-ID Admin login via POST /admin-auth
 *
 * Required Worker Secrets (Dashboard -> Workers -> Settings -> Variables and Secrets):
 *   - TELEGRAM_BOT_TOKEN            : Token from @BotFather
 *   - TELEGRAM_ADMIN_CHAT_ID        : Numeric Telegram chat ID for paid-order alerts
 *   - WEBHOOK_SECRET                : Random string for Telegram webhook verification
 *   - FIREBASE_SERVICE_ACCOUNT_JSON : Service account JSON from Firebase Console
 *                                     (Project Settings -> Service accounts -> Generate new private key)
 *   - APP_URL                       : https://triple-blend-t6lcq.web.app
 *
 * Optional Worker Variables:
 *   - SUPERADMIN_TELEGRAM_ID        : Defaults to "6159277464"
 *   - ADMIN_TELEGRAM_IDS            : Comma-separated IDs, defaults to "1053227539"
 *   - FIREBASE_PROJECT_ID           : triple-blend-t6lcq
 *   - FIRESTORE_DATABASE_ID         : ai-studio-10421888-38cf-43f1-b8de-10448f6f3a7b
 *   - NOTIFY_SECRET                 : Optional shared secret for server-to-worker calls
 */

const DEFAULT_PROJECT_ID = 'triple-blend-t6lcq';
const DEFAULT_DATABASE_ID = 'ai-studio-10421888-38cf-43f1-b8de-10448f6f3a7b';
const DEFAULT_SUPERADMIN_TG_IDS = ['6159277464'];
const DEFAULT_ADMIN_TG_IDS = ['1053227539'];
const DEFAULT_ALLOWED_ORIGINS = [
  'https://lyova2009f.github.io',
  'https://triple-blend-t6lcq.web.app',
  'https://triple-blend-t6lcq.firebaseapp.com',
];

const encoder = new TextEncoder();

function escapeHtml(input) {
  return String(input ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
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
  const envOrigin = String(env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envOrigin) allowed.add(envOrigin);
  const reqOrigin = String(request.headers.get('Origin') || '').trim().replace(/\/+$/, '');
  const allow = reqOrigin && allowed.has(reqOrigin) ? reqOrigin : '';
  return {
    ...(allow ? { 'Access-Control-Allow-Origin': allow } : {}),
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Notify-Secret',
    Vary: 'Origin',
  };
}

function isValidId(id, minLen = 1) {
  return typeof id === 'string' && id.length >= minLen && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

function bytesToHex(buf) {
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

function base64UrlEncode(input) {
  const bytes = input instanceof Uint8Array ? input : encoder.encode(String(input));
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function pemToArrayBuffer(pem) {
  const clean = String(pem || '')
    .replace(/\\n/g, '\n')
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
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

async function createFirebaseCustomToken(serviceAccountJson, uid, claims) {
  const sa = typeof serviceAccountJson === 'string' ? JSON.parse(serviceAccountJson) : serviceAccountJson;
  if (!sa?.client_email || !sa?.private_key) {
    throw new Error('Invalid service account JSON');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iss: sa.client_email,
      sub: sa.client_email,
      aud: 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit',
      iat: nowSec,
      exp: nowSec + 3600,
      uid,
      claims,
    })
  );
  const signingInput = `${header}.${payload}`;
  const privateKey = await crypto.subtle.importKey(
    'pkcs8',
    pemToArrayBuffer(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, encoder.encode(signingInput));
  return `${signingInput}.${base64UrlEncode(new Uint8Array(sig))}`;
}

async function tgCall(token, method, payload) {
  return fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

function readFsString(fields, key) {
  return fields?.[key]?.stringValue ?? '';
}

function readFsNumber(fields, key) {
  const f = fields?.[key];
  if (!f) return 0;
  if (f.integerValue !== undefined) return Number(f.integerValue);
  if (f.doubleValue !== undefined) return Number(f.doubleValue);
  return 0;
}

async function fetchFirestoreDoc(env, docPath) {
  const projectId = String(env.FIREBASE_PROJECT_ID || DEFAULT_PROJECT_ID).trim();
  const dbId = String(env.FIRESTORE_DATABASE_ID || DEFAULT_DATABASE_ID).trim();
  const apiUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(dbId)}/documents/${docPath}`;
  const res = await fetch(apiUrl);
  if (!res.ok) return null;
  return res.json();
}

async function sendWelcomeMessage(env, chatId, firstName) {
  const appUrl = String(env.APP_URL || '').trim().replace(/\/+$/, '');
  let lowestRate = '1,55';
  let storeName = 'StarWish';

  try {
    const storeDoc = await fetchFirestoreDoc(env, 'settings/store');
    const fields = storeDoc?.fields;
    if (fields) {
      const nameVal = readFsString(fields, 'storeName');
      if (nameVal) storeName = nameVal.slice(0, 48);
      const baseRate = readFsNumber(fields, 'pricePerStarRub') || 1.75;
      const pkgs = fields.packages?.arrayValue?.values || [];
      let minRate = baseRate;
      for (const item of pkgs) {
        const pFields = item?.mapValue?.fields;
        if (!pFields) continue;
        if (pFields.active?.booleanValue === false) continue;
        const stars = readFsNumber(pFields, 'stars');
        const customPrice = readFsNumber(pFields, 'customPriceRub');
        if (stars > 0 && customPrice > 0) {
          const r = customPrice / stars;
          if (r < minRate) minRate = r;
        }
      }
      lowestRate = minRate.toFixed(2).replace('.', ',');
    }
  } catch {
    // use defaults
  }

  const safeName = firstName ? `, ${escapeHtml(String(firstName).trim().slice(0, 40))}` : '';
  const text = [
    `<b>⭐ ${escapeHtml(storeName)}</b>`,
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

  const basePayload = {
    chat_id: chatId,
    text,
    parse_mode: 'HTML',
    disable_web_page_preview: true,
  };

  if (appUrl.startsWith('https://')) {
    const buttonLabel = `⭐ ${storeName}`;
    const r1 = await tgCall(env.TELEGRAM_BOT_TOKEN, 'sendMessage', {
      ...basePayload,
      reply_markup: {
        inline_keyboard: [[{ text: buttonLabel, web_app: { url: appUrl }, style: 'primary' }]],
      },
    });
    if (!r1.ok) {
      await tgCall(env.TELEGRAM_BOT_TOKEN, 'sendMessage', {
        ...basePayload,
        reply_markup: {
          inline_keyboard: [[{ text: buttonLabel, web_app: { url: appUrl } }]],
        },
      });
    }
  } else {
    await tgCall(env.TELEGRAM_BOT_TOKEN, 'sendMessage', basePayload);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(env, request);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    if (url.pathname === '/health') {
      return new Response('ok', { status: 200, headers: cors });
    }

    // 1. Telegram Webhook: responds to /start, /menu, старт, меню
    if (url.pathname === '/webhook' && request.method === 'POST') {
      const secretHeader = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
      if (env.WEBHOOK_SECRET && !safeEqual(secretHeader, env.WEBHOOK_SECRET)) {
        return new Response('Forbidden', { status: 403 });
      }
      const update = await request.json().catch(() => null);
      const msg = update?.message;
      const text = String(msg?.text || '').trim();
      if (
        msg?.chat?.id &&
        (/^\/start(@\w+)?(\s|$)/i.test(text) ||
          /^\/menu(@\w+)?(\s|$)/i.test(text) ||
          text.toLowerCase() === 'старт' ||
          text.toLowerCase() === 'меню')
      ) {
        await sendWelcomeMessage(env, msg.chat.id, msg.from?.first_name);
      }
      return new Response('ok', { status: 200 });
    }

    // 2. Passwordless Admin Sign-In via verified Telegram Mini App initData
    if (url.pathname === '/admin-auth' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const initData = String(body.initData || '').trim();
      if (!initData) {
        return new Response(JSON.stringify({ error: 'Missing initData' }), {
          status: 400,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
      if (!env.TELEGRAM_BOT_TOKEN) {
        return new Response(JSON.stringify({ error: 'TELEGRAM_BOT_TOKEN not configured' }), {
          status: 503,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
      const tgUser = await verifyTelegramInitData(initData, env.TELEGRAM_BOT_TOKEN);
      if (!tgUser) {
        return new Response(JSON.stringify({ error: 'Invalid Telegram signature' }), {
          status: 401,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }

      const superAdminIds = parseIdList(env.SUPERADMIN_TELEGRAM_ID, DEFAULT_SUPERADMIN_TG_IDS);
      const adminIds = parseIdList(env.ADMIN_TELEGRAM_IDS, DEFAULT_ADMIN_TG_IDS);
      let role = null;
      if (superAdminIds.includes(tgUser.id)) {
        role = 'superadmin';
      } else if (adminIds.includes(tgUser.id)) {
        role = 'admin';
      }

      if (!role) {
        return new Response(JSON.stringify({ error: 'Access denied', tgId: tgUser.id }), {
          status: 403,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }

      if (!env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        return new Response(
          JSON.stringify({ error: 'FIREBASE_SERVICE_ACCOUNT_JSON not configured' }),
          {
            status: 503,
            headers: { ...cors, 'Content-Type': 'application/json' },
          }
        );
      }

      try {
        const uid = `tg_${tgUser.id}`;
        const token = await createFirebaseCustomToken(env.FIREBASE_SERVICE_ACCOUNT_JSON, uid, {
          role,
          tgId: tgUser.id,
        });
        return new Response(
          JSON.stringify({
            token,
            role,
            uid,
            tgId: tgUser.id,
            username: tgUser.username,
            firstName: tgUser.firstName,
          }),
          {
            status: 200,
            headers: { ...cors, 'Content-Type': 'application/json' },
          }
        );
      } catch {
        return new Response(JSON.stringify({ error: 'Failed to sign custom token' }), {
          status: 500,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }
    }

    // 3. Paid-order alert (verifies real Firestore order OR server-side NOTIFY_SECRET)
    if (url.pathname === '/notify-paid' && request.method === 'POST') {
      const body = await request.json().catch(() => ({}));
      const providedSecret = request.headers.get('X-Notify-Secret') || '';
      const hasValidSecret = Boolean(env.NOTIFY_SECRET && safeEqual(providedSecret, env.NOTIFY_SECRET));

      let orderCode = '';
      let stars = 0;
      let totalRub = 0;
      let telegramUsername = '';

      if (hasValidSecret && body.orderCode) {
        orderCode = String(body.orderCode).slice(0, 24);
        stars = Number(body.stars);
        totalRub = Number(body.totalRub);
        telegramUsername = String(body.telegramUsername || '').slice(0, 40);
      } else {
        const ownerId = String(body.ownerId || '');
        const orderId = String(body.orderId || '');
        if (!isValidId(ownerId, 24) || !isValidId(orderId, 1)) {
          return new Response(JSON.stringify({ error: 'Invalid order reference' }), {
            status: 400,
            headers: { ...cors, 'Content-Type': 'application/json' },
          });
        }
        const doc = await fetchFirestoreDoc(env, `buyers/${ownerId}/orders/${orderId}`);
        const fields = doc?.fields;
        if (!fields) {
          return new Response(JSON.stringify({ error: 'Order not found' }), {
            status: 404,
            headers: { ...cors, 'Content-Type': 'application/json' },
          });
        }
        const status = readFsString(fields, 'status');
        if (status !== 'paid_review') {
          return new Response(JSON.stringify({ error: 'Order not marked as paid' }), {
            status: 409,
            headers: { ...cors, 'Content-Type': 'application/json' },
          });
        }
        orderCode = readFsString(fields, 'orderCode');
        stars = readFsNumber(fields, 'stars');
        totalRub = readFsNumber(fields, 'totalRub');
        telegramUsername = readFsString(fields, 'telegramUsername');
      }

      if (!orderCode || !Number.isFinite(stars) || !Number.isFinite(totalRub) || !telegramUsername) {
        return new Response(JSON.stringify({ error: 'Invalid payload' }), {
          status: 400,
          headers: { ...cors, 'Content-Type': 'application/json' },
        });
      }

      const text = [
        `<b>Оплата подтверждена клиентом — ${escapeHtml(orderCode)}</b>`,
        `Звёзд: <b>${Math.round(stars).toLocaleString('ru-RU')}</b>`,
        `Сумма: <b>${Math.round(totalRub).toLocaleString('ru-RU')} ₽</b>`,
        `Получатель: <b>${escapeHtml(telegramUsername)}</b>`,
        'Проверьте поступление и подтвердите заказ в админ-панели.',
      ].join('\n');

      const tgRes = await tgCall(env.TELEGRAM_BOT_TOKEN, 'sendMessage', {
        chat_id: env.TELEGRAM_ADMIN_CHAT_ID,
        text,
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      });

      return new Response(JSON.stringify({ ok: tgRes.ok }), {
        status: tgRes.ok ? 200 : 502,
        headers: { ...cors, 'Content-Type': 'application/json' },
      });
    }

    return new Response('Not found', { status: 404, headers: cors });
  },
};

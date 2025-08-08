/**
 * whatsappManager.js
 * Универсальный менеджер WPP-Connect-сессии.
 *
 * Возможности
 * ───────────
 * • Старт / рестарт клиента (Chromium + Puppeteer).
 * • QR-авторизация (PNG сохраняется в ./sessions/qr.png + шлётся в Telegram).
 * • Смена аккаунта (logout + новый QR).
 * • Смена SOCKS5-прокси (полный перезапуск браузера с аргументом --proxy-server).
 * • Отправка сообщений, нормализация номера (7999…@c.us, без «+»).
 * • Телеграм-уведомления о подключении / дисконнекте / ошибках.
 * • Получение общедоступных данных аккаунта (wid, push-name).
 */

const wppconnect          = require('@wppconnect-team/wppconnect');
const { executablePath }  = require('puppeteer');
const fs                  = require('fs');
const path                = require('path');
const axios               = require('axios');
const FormData            = require('form-data');
const sharp               = require('sharp');

// ───────────────────────────────────────────────────────────
// окружение
// ───────────────────────────────────────────────────────────
const SESSIONS_DIR = path.resolve(__dirname, 'sessions');

const TG_BOT_TOKEN = process.env.TG_BOT_TOKEN || '8158811365:AAG2eMD37GGNjcxvvMNDPRj6TE7TFv_Fclc';
const TG_CHAT_ID   = process.env.TG_CHAT_ID   || '794991817';

if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR, { recursive: true });
}

// ───────────────────────────────────────────────────────────
// состояния модуля
// ───────────────────────────────────────────────────────────
let wppClient     = null;                // экземпляр клиента
let sessionStatus = 'not_started';       // not_started | initializing | qr_pending | connected | disconnected
let proxyArgs     = [];                  // аргумент --proxy-server для Chromium

// ───────────────────────────────────────────────────────────
// вспомогательные утилиты
// ───────────────────────────────────────────────────────────
const setStatus = (s) => {
  sessionStatus = s;
  console.log('[WPP] status →', s);
};

async function sendTelegram(text, imgBuf = null) {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return;

  try {
    // сообщение с фото (QR)
    if (imgBuf) {
      const form = new FormData();
      form.append('chat_id', TG_CHAT_ID);
      form.append('caption', text);
      form.append('photo', imgBuf, { filename: 'qr.png' });

      await axios.post(
        `https://api.telegram.org/bot${TG_BOT_TOKEN}/sendPhoto`,
        form, { headers: form.getHeaders() }
      );
      return;
    }

    // обычный текст
    await axios.post(
      `https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`,
      { chat_id: TG_CHAT_ID, text }
    );
  } catch (err) {
    console.error('[telegram]', err?.message);
  }
}

// ───────────────────────────────────────────────────────────
// генерация и отправка QR-кода
// ───────────────────────────────────────────────────────────
async function handleQR(base64png) {
  try {
    const png = await sharp(Buffer.from(
      base64png.replace(/^data:image\/png;base64,/, ''), 'base64'
    )).resize(512, 512).png().toBuffer();

    fs.writeFileSync(path.join(SESSIONS_DIR, 'qr.png'), png);
    setStatus('qr_pending');

    await sendTelegram('📲 Отсканируйте QR-код для входа в WhatsApp', png);
  } catch (err) {
    console.error('[QR]', err.message);
    await sendTelegram('❌ Ошибка обработки QR-кода');
  }
}

// ───────────────────────────────────────────────────────────
// запуск клиента (внутренняя функция)
// ───────────────────────────────────────────────────────────
async function createClient(onDisconnectCb = null) {
  setStatus('initializing');

  const client = await wppconnect.create({
    session          : 'main',
    catchQR          : handleQR,
    statusFind       : (st) => setStatus(st),      // от WPP-Connect
    logQR            : false,
    headless         : true,
    useChrome        : true,
    browserPath      : executablePath(),
    puppeteerOptions : {
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        ...proxyArgs
      ]
    }
  });

  // реакция на смену состояния Web-WhatsApp
  client.onStateChange(state => {
    const conn = state.connection;                // CONNECTED | DISCONNECTED …

    if (conn === 'CONNECTED') {
      setStatus('connected');
      sendTelegram('✅ WhatsApp подключён');
    } else if (['CONFLICT', 'UNPAIRED', 'TIMEOUT', 'DISCONNECTED'].includes(conn)) {
      setStatus('disconnected');
      sendTelegram(`⚠️ WhatsApp-сессия прервана: ${conn}`);
      if (onDisconnectCb) onDisconnectCb(conn);
    }
  });

  return client;
}

// ───────────────────────────────────────────────────────────
// публичные функции управления сессией
// ───────────────────────────────────────────────────────────
async function startSession(onDisconnectCb = null) {
  if (wppClient) return wppClient;
  wppClient = await createClient(onDisconnectCb);
  return wppClient;
}

async function changeAccount(onDisconnectCb = null) {
  if (wppClient) {
    try { await wppClient.logout(); } catch { /* ignore */ }
  }
  wppClient = null;
  return startSession(onDisconnectCb);
}

async function clearSession(onDisconnectCb = null) {
  if (wppClient) {
    try { await wppClient.logout(); } catch { /* ignore */ }
  }
  wppClient = null;

  fs.rmSync(SESSIONS_DIR, { recursive: true, force: true });
  setStatus('not_started');

  return startSession(onDisconnectCb);
}

async function changeProxy(proxyCfg, onDisconnectCb = null) {
  // proxyCfg = { proxy_ip, proxy_port, proxy_login?, proxy_password? }
  if (!proxyCfg?.proxy_ip || !proxyCfg?.proxy_port) {
    throw new Error('Некорректный proxy-конфиг');
  }

  const auth = proxyCfg.proxy_login && proxyCfg.proxy_password
    ? `${proxyCfg.proxy_login}:${proxyCfg.proxy_password}@`
    : '';

  proxyArgs = [`--proxy-server=socks5://${auth}${proxyCfg.proxy_ip}:${proxyCfg.proxy_port}`];

  if (wppClient) {
    try { await wppClient.logout(); } catch { /* ignore */ }
    wppClient = null;
  }

  setStatus('initializing');
  return startSession(onDisconnectCb);
}

// ───────────────────────────────────────────────────────────
// отправка сообщений
// ───────────────────────────────────────────────────────────
function normalizePhoneNumber(raw) {
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    throw new Error(`Некорректный номер: ${raw}`);
  }
  return digits;                   // именно цифры, без «+»
}

async function sendMessage(rawNumber, text) {
  if (!wppClient) throw new Error('Клиент WhatsApp ещё не запущен');
  const jid = `${normalizePhoneNumber(rawNumber)}@c.us`;
  return wppClient.sendText(jid, text);
}

// ───────────────────────────────────────────────────────────
// получение статуса + инфо аккаунта
// ───────────────────────────────────────────────────────────
async function getStatus() {
  if (!wppClient) return { status: sessionStatus, authenticated: false };

  if (sessionStatus === 'connected') {
    return { status: sessionStatus, authenticated: true };
  }

  try {
    const token = await wppClient.getSessionTokenBrowser();
    return { status: sessionStatus, authenticated: Boolean(token) };
  } catch {
    return { status: sessionStatus, authenticated: false };
  }
}

async function getAccountInfo() {
  if (!wppClient) return null;                // не стартовали
  try {
    const me = await wppClient.getMe();       // { id: '7999…@c.us', pushname: 'Name' }
    return me ? { wid: me.id, pushname: me.pushname } : null;
  } catch {
    return null;
  }
}

// ───────────────────────────────────────────────────────────
module.exports = {
  // управление сессией
  startSession,
  changeAccount,
  clearSession,
  changeProxy,

  // сообщения
  sendMessage,
  normalizePhoneNumber,

  // статус и инфо
  getStatus,
  getAccountInfo,

  // телеграм-нотификации (используется server.js)
  sendTelegramAlert: sendTelegram
};

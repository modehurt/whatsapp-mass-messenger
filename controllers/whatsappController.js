/**
 * controllers/whatsappController.js
 * REST-контроллер Express: отправка, лимиты,
 * остановка, смена прокси, статус, информация об аккаунте.
 */

const whatsapp = require('../whatsappManager');
const fs       = require('fs');
const path     = require('path');
const axios    = require('axios');

// ───────────────────────────────────────────────────────────
// параметры лимита
// ───────────────────────────────────────────────────────────
const LIMIT_PER_DAY = 200;                                   // сообщений в сутки
const LIMIT_FILE    = path.resolve(__dirname, '../send_limit.json');

// флаги текущей рассылки
let isBroadcasting      = false;
let shouldStopBroadcast = false;

// ───────────────────────────────────────────────────────────
// вспомогательные функции для лимитов
// ───────────────────────────────────────────────────────────
function todayISO()           { return new Date().toISOString().slice(0, 10); }
function loadLimit()          { try   { return JSON.parse(fs.readFileSync(LIMIT_FILE, 'utf8')); }
                                catch { return {}; } }
function saveLimit(data)      { fs.writeFileSync(LIMIT_FILE, JSON.stringify(data, null, 2)); }
function sentToday()          { return loadLimit()[todayISO()] || 0; }
function addSent(cnt)         { const d = loadLimit(); d[todayISO()] = (d[todayISO()]||0)+cnt; saveLimit(d); }
function randomDelay()        { return 30_000 + Math.floor(Math.random()*60_000); } // 30–90 сек

// ───────────────────────────────────────────────────────────
// POST /send — рассылка с лимитом
// ───────────────────────────────────────────────────────────
exports.sendMessages = async (req, res) => {
  const { numbers, message } = req.body;

  if (!Array.isArray(numbers) || typeof message !== 'string') {
    return res.status(400).json({ error: 'numbers[] (array) и message (string) обязательны' });
  }

  const remain   = Math.max(0, LIMIT_PER_DAY - sentToday());
  const results  = [];
  let   sentNow  = 0;

  isBroadcasting      = true;
  shouldStopBroadcast = false;

  for (const raw of numbers) {
    if (shouldStopBroadcast) {
      results.push({ number: raw, status: 'stopped',  error: 'Остановлено пользователем' });
      continue;
    }
    if (sentNow >= remain) {
      results.push({ number: raw, status: 'skipped',  error: 'Дневной лимит исчерпан' });
      continue;
    }

    // нормализация
    let normalized;
    try {
      normalized = whatsapp.normalizePhoneNumber(raw);
    } catch (err) {
      results.push({ number: raw, status: 'invalid', error: err.message });
      continue;
    }

    // попытка отправки
    try {
      await whatsapp.sendMessage(normalized, message);
      results.push({ number: normalized, status: 'sent' });
      sentNow++;
    } catch (err) {
      results.push({ number: normalized, status: 'error', error: err.message });
    }

    // пауза между сообщениями
    if (sentNow < remain && !shouldStopBroadcast) {
      await new Promise(r => setTimeout(r, randomDelay()));
    }
  }

  isBroadcasting = false;
  addSent(sentNow);

  res.json({ results });
};

// ───────────────────────────────────────────────────────────
// POST /stop-broadcast — прерывание рассылки
// ───────────────────────────────────────────────────────────
exports.stopBroadcast = (_req, res) => {
  if (!isBroadcasting) return res.json({ status: 'not_broadcasting' });
  shouldStopBroadcast = true;
  res.json({ status: 'stopping' });
};

// ───────────────────────────────────────────────────────────
// POST /change-account — новый QR
// ───────────────────────────────────────────────────────────
exports.changeAccount = async (_req, res) => {
  try {
    await whatsapp.changeAccount();
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('[changeAccount]', err);
    res.status(500).json({ error: err.message });
  }
};

// ───────────────────────────────────────────────────────────
// POST /clear-session — удалить сессию
// ───────────────────────────────────────────────────────────
exports.clearSession = async (_req, res) => {
  try {
    await whatsapp.clearSession();
    res.json({ status: 'ok' });
  } catch (err) {
    console.error('[clearSession]', err);
    res.status(500).json({ error: err.message });
  }
};

// ───────────────────────────────────────────────────────────
// POST /change-proxy — получить новый SOCKS5
// ───────────────────────────────────────────────────────────
exports.changeProxy = async (_req, res) => {
  try {
    const apiURL = process.env.PROXY_API_URL || 'http://localhost:8080/get-proxy';
    const { data: proxy } = await axios.get(apiURL, { timeout: 10_000 });

    if (!proxy?.proxy_ip || !proxy?.proxy_port) {
      return res.status(502).json({ error: 'Proxy-API вернуло пустой ответ' });
    }

    await whatsapp.changeProxy(proxy);
    res.json({ status: 'ok', proxy });
  } catch (err) {
    console.error('[changeProxy]', err);
    res.status(500).json({ error: err.message });
  }
};

// ───────────────────────────────────────────────────────────
// GET /status — короткий статус
// ───────────────────────────────────────────────────────────
exports.getStatus = async (_req, res) => {
  try {
    const { status } = await whatsapp.getStatus();
    res.json({ status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ───────────────────────────────────────────────────────────
// GET /session-status — подробный статус
// ───────────────────────────────────────────────────────────
exports.getSessionStatus = async (_req, res) => {
  try {
    const { status, authenticated } = await whatsapp.getStatus();
    res.json({ authenticated, status });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

// ───────────────────────────────────────────────────────────
// POST /broadcast — быстрая рассылка без лимитов
// ───────────────────────────────────────────────────────────
exports.broadcast = async (req, res) => {
  const { numbers, message } = req.body;

  if (!Array.isArray(numbers) || typeof message !== 'string') {
    return res.status(400).json({ error: 'numbers[] и message обязательны' });
  }

  const results = [];
  for (const raw of numbers) {
    try {
      const n = whatsapp.normalizePhoneNumber(raw);
      await whatsapp.sendMessage(n, message);
      results.push({ number: n, status: 'sent' });
    } catch (err) {
      results.push({ number: raw, status: 'error', error: err.message });
    }
  }

  res.json({ results });
};

// ───────────────────────────────────────────────────────────
// GET /account-info — wid и push-name текущего аккаунта
// ───────────────────────────────────────────────────────────
exports.getAccountInfo = async (_req, res) => {
  try {
    const info = await whatsapp.getAccountInfo();   // null | { wid, pushname }
    if (!info) return res.json({ authenticated: false });
    res.json({ authenticated: true, ...info });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

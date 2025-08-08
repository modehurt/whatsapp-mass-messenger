// routes/whatsappRoutes.js
const express = require('express');
const router  = express.Router();
const ctrl    = require('../controllers/whatsappController');

// 1) Отправка сообщений
// POST /send — базовый путь для рассылки
router.post('/send', ctrl.sendMessages);

// POST /broadcast — альтернативный (если в коде используется)
router.post('/broadcast', ctrl.broadcast);

// 2) Управление аккаунтом и сессией
// POST /change-account — сменить WhatsApp-аккаунт (разлогин + новый QR)
router.post('/change-account', ctrl.changeAccount);

// POST /clear-session — полностью очистить и перезапустить сессию
router.post('/clear-session', ctrl.clearSession);

// POST /change-proxy — сменить SOCKS5-прокси и рестарт
router.post('/change-proxy', ctrl.changeProxy);

// 3) Управление рассылкой
// POST /stop-broadcast — остановить текущий job рассылки
router.post('/stop-broadcast', ctrl.stopBroadcast);

// 4) Статусы
// GET /session-status — подробный статус (используется в боте)
router.get('/session-status', ctrl.getSessionStatus);

// GET /status — краткий статус (опционально)
router.get('/status', ctrl.getStatus);

// GET /account-info — номер, имя профиля
router.get('/account-info', ctrl.getAccountInfo);

// Экспортируем router
module.exports = router;

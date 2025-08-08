# WhatsApp Mass Messenger Bot

Телеграм бот для массовой рассылки сообщений через WhatsApp с использованием WhatsApp Web API.

## 🚀 Возможности

- 📤 Загрузка базы номеров из Excel/CSV файлов
- 💬 Создание и редактирование сообщений для рассылки
- 🚀 Массовая отправка сообщений через WhatsApp
- 🔄 Автоматическое переподключение при разрыве сессии
- ⚙️ Настройка прокси и смена аккаунтов
- 📊 Мониторинг статуса сессии в реальном времени
- 🔔 Уведомления в Telegram о статусе операций

## 🛠 Технологии

- **Backend**: Node.js + Express
- **WhatsApp API**: whatsapp-web.js
- **Telegram Bot**: python-telegram-bot
- **База данных**: SQLite
- **Файлы**: Excel (.xlsx), CSV

## 📋 Требования

- Node.js 16+
- Python 3.8+
- WhatsApp аккаунт
- Telegram Bot Token

## ⚙️ Установка

### 1. Клонирование репозитория
```bash
git clone https://github.com/your-username/whatsapp-mass-messenger.git
cd whatsapp-mass-messenger
```

### 2. Установка зависимостей

#### Backend (Node.js)
```bash
npm install
```

#### Telegram Bot (Python)
```bash
pip install -r requirements.txt
```

### 3. Настройка переменных окружения

Создайте файл `.env` в корне проекта:

```env
# Telegram Bot
TG_BOT_TOKEN=your_telegram_bot_token

# Server
PORT=5000
SERVER_URL=http://localhost:5000

# Database
DB_PATH=botik_base.sqlite3
```

### 4. Запуск

#### Запуск сервера
```bash
node sever.js
```

#### Запуск Telegram бота
```bash
python botik.py
```

## 📖 Использование

1. **Запустите сервер и бота**
2. **Отправьте `/start` в Telegram боту**
3. **Загрузите базу номеров** (Excel/CSV файл)
4. **Введите сообщение для рассылки**
5. **Нажмите "Начать рассылку"**

## 📁 Структура проекта

```
├── sever.js              # Основной сервер Express
├── whatsappManager.js    # Менеджер WhatsApp сессий
├── botik.py             # Telegram бот
├── routes/
│   └── whatsappRoutes.js    # API маршруты
├── controllers/
│   └── whatsappController.js # Контроллеры WhatsApp
└── botik_base.sqlite3   # База данных SQLite
```

## 🔧 API Endpoints

- `GET /session-status` - Статус WhatsApp сессии
- `POST /send-message` - Отправка сообщения
- `POST /start-session` - Запуск новой сессии
- `POST /stop-session` - Остановка сессии

## ⚠️ Важные замечания

- Используйте только для легальных рассылок
- Соблюдайте лимиты WhatsApp для избежания блокировки
- Рекомендуется использовать прокси для стабильности
- Регулярно проверяйте статус сессии

## 📄 Лицензия

MIT License

## 🤝 Поддержка

При возникновении проблем создайте Issue в репозитории.

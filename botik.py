import os
import io
import csv
import sqlite3
import requests
import openpyxl
import telebot
from telebot import types

# ──────────────────────────────────────────────
#  Настройки
# ──────────────────────────────────────────────
API_TOKEN   = os.getenv('TG_BOT_TOKEN') or '8158811365:AAG2eMD37GGNjcxvvMNDPRj6TE7TFv_Fclc'
SERVER_URL  = 'http://localhost:5000'          # backend-endpoint
DB_PATH     = 'botik_base.sqlite3'

bot         = telebot.TeleBot(API_TOKEN)
user_state  = {}                               # chat_id → {'upload' | 'message'}

BATCH_SIZE = 1
# ──────────────────────────────────────────────
#  Работа с SQLite  
# ──────────────────────────────────────────────
def init_db() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("CREATE TABLE IF NOT EXISTS numbers (number TEXT PRIMARY KEY)")
        conn.execute("CREATE TABLE IF NOT EXISTS message (text   TEXT)")

def save_numbers(numbers: list[str]) -> None:
    if not numbers:
        return
    with sqlite3.connect(DB_PATH) as conn:
        conn.executemany("INSERT OR IGNORE INTO numbers (number) VALUES (?)",
                         [(n,) for n in numbers])

def get_numbers() -> list[str]:
    with sqlite3.connect(DB_PATH) as conn:
        return [row[0] for row in conn.execute("SELECT number FROM numbers")]

def clear_numbers() -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("DELETE FROM numbers")

def set_message(text: str) -> None:
    with sqlite3.connect(DB_PATH) as conn:
        conn.execute("DELETE FROM message")
        conn.execute("INSERT INTO message (text) VALUES (?)", (text,))

def get_message() -> str:
    with sqlite3.connect(DB_PATH) as conn:
        row = conn.execute("SELECT text FROM message").fetchone()
        return row[0] if row else ""

# ──────────────────────────────────────────────
#  Хелпер: отправка на backend
# ──────────────────────────────────────────────
def backend_post(endpoint: str, *, timeout: int | None = 300, **kwargs):
    """
    Упрощённая отправка POST на backend.
    По умолчанию ждём до 5 минут, но можно передать timeout=None,
    чтобы ожидать сколько угодно.
    """
    url = f"{SERVER_URL}{endpoint}"
    return requests.post(url, timeout=timeout, **kwargs)

# ──────────────────────────────────────────────
#  Команда /start  /status
# ──────────────────────────────────────────────
@bot.message_handler(commands=['start', 'status'])
def cmd_start(message):
    chat_id = message.chat.id
    try:
        js = requests.get(f"{SERVER_URL}/session-status", timeout=10).json()
        status_txt = ('✅ WhatsApp подключён.'
                      if js.get('authenticated')
                      else '⚠️ Требуется авторизация, получите QR-код.')
    except Exception:
        status_txt = '❌ Backend недоступен.'

    kb = types.InlineKeyboardMarkup(row_width=2)
    kb.add(
        types.InlineKeyboardButton('📤 Загрузить базу',   callback_data='upload'),
        types.InlineKeyboardButton('💬 Ввести сообщение', callback_data='message'),
        types.InlineKeyboardButton('🚀 Начать рассылку',  callback_data='send'),
        types.InlineKeyboardButton('❌ Остановить',       callback_data='stop'),
        types.InlineKeyboardButton('🔁 Сменить аккаунт',  callback_data='change_account'),
        types.InlineKeyboardButton('🧹 Очистить сессию',  callback_data='clear_session'),
        types.InlineKeyboardButton('🌐 Сменить прокси',   callback_data='change_proxy'),
        types.InlineKeyboardButton('⚙️ Настройки',        callback_data='settings')
    )
    bot.send_message(chat_id, status_txt, reply_markup=kb)

# ──────────────────────────────────────────────
#  Callback-кнопки
# ──────────────────────────────────────────────
@bot.callback_query_handler(func=lambda c: True)
def callback_router(call):
    chat_id = call.message.chat.id
    data    = call.data

    if data == 'upload':
        user_state[chat_id] = 'upload'
        bot.send_message(chat_id, 'Пришлите *файл* (.xlsx/.csv) **или** список номеров.\n'
                                  'Каждый номер — в новой строке.')

    elif data == 'message':
        user_state[chat_id] = 'message'
        bot.send_message(chat_id, 'Введите текст сообщения для рассылки.')

# ─── вместо блока `elif data == 'send': …` ─────────────────────────
    elif data == 'send':
        numbers, msg = get_numbers(), get_message()
        if not numbers or not msg:
            return bot.send_message(chat_id, 'Загрузите номера и сообщение.')

        bot.send_message(chat_id, '⏳ Рассылка запущена, ждём ответ…')
        try:
            # быстрый энд-поинт без таймаута
            r = backend_post('/broadcast',
                             json={'numbers': numbers, 'message': msg},
                             timeout=None)
            bot.send_message(chat_id,
                             '✅ Готово!' if r.ok else f'❌ Backend: {r.status_code}\n{r.text}')
        except Exception as e:
            bot.send_message(chat_id, f'❌ Ошибка запроса: {e}')


    elif data == 'stop':
        try:
            resp = backend_post('/stop-broadcast')
            bot.send_message(chat_id, f'⏹ {resp.text}')
        except Exception as e:
            bot.send_message(chat_id, f'Ошибка: {e}')

    elif data == 'change_account':
        try:
            resp = backend_post('/change-account')
            bot.send_message(chat_id, f'🔄 {resp.text}')
        except Exception as e:
            bot.send_message(chat_id, f'Ошибка: {e}')

    elif data == 'clear_session':
        try:
            resp = backend_post('/clear-session')
            bot.send_message(chat_id, f'🧹 {resp.text}')
        except Exception as e:
            bot.send_message(chat_id, f'Ошибка: {e}')

    elif data == 'change_proxy':
        try:
            js = backend_post('/change-proxy').json()
            p  = js.get('proxy', {})
            bot.send_message(chat_id,
                             f"🌐 Новый прокси:\n`{p.get('proxy_ip')}:{p.get('proxy_port')}`",
                             parse_mode='Markdown')
        except Exception as e:
            bot.send_message(chat_id, f'Ошибка смены прокси: {e}')

    elif data == 'settings':
        # под-меню «Настройки»
        sub = types.InlineKeyboardMarkup()
        sub.add(
            types.InlineKeyboardButton('🔍 Проверить статус WA-клиента', callback_data='check_client'),
            types.InlineKeyboardButton('📱 Аккаунт',       callback_data='wa_account'),
            types.InlineKeyboardButton('⬅️ Назад', callback_data='back_to_main')
        )
        bot.edit_message_reply_markup(chat_id, call.message.message_id, reply_markup=sub)
    elif data == 'back_to_main':
        # просто заново зовём /start чтобы перерисовать главное меню
        cmd_start(call.message)
    elif data == 'check_client':
        try:
            js = requests.get(f"{SERVER_URL}/session-status", timeout=10).json()
            if js.get('authenticated'):
                txt = '✅ WA-клиент авторизован и готов к работе.'
            else:
                txt = f"⚠️ WA-клиент не авторизован.\nСтатус: {js.get('status')}"
        except Exception as e:
            txt = f'❌ Не удалось получить статус: {e}'

        bot.answer_callback_query(call.id)          # скрываем «часики»
        bot.send_message(chat_id, txt)
    elif data == 'wa_account':
        try:
            js = requests.get(f"{SERVER_URL}/account-info", timeout=10).json()
            if js.get('authenticated'):
                wid = js.get('wid', '—')
                name = js.get('pushname', '—')
                txt = f"✅ Аккаунт авторизован\n\n• Номер: `{wid}`\n• Имя: {name}"
            else:
                txt = "⚠️ Клиент не авторизован."
        except Exception as e:
            txt = f"❌ Не удалось получить данные: {e}"

        bot.answer_callback_query(call.id)      # гасим «часики»
        bot.send_message(chat_id, txt, parse_mode='Markdown')


# ──────────────────────────────────────────────
#  Текстовые сообщения (номера или шаблон)
# ──────────────────────────────────────────────
@bot.message_handler(content_types=['text'])
def text_handler(message):
    chat_id = message.chat.id
    state   = user_state.get(chat_id)

    if state == 'upload':
        nums = [ln.strip() for ln in message.text.splitlines()
                           if ln.strip().isdigit() and len(ln.strip()) >= 10]
        if nums:
            save_numbers(nums)
            bot.send_message(chat_id, f'✅ Добавлено {len(nums)} номеров.')
        else:
            bot.send_message(chat_id, 'Не обнаружено номеров.')
        user_state.pop(chat_id, None)

    elif state == 'message':
        set_message(message.text.strip())
        bot.send_message(chat_id, '💾 Шаблон сообщения сохранён.')
        user_state.pop(chat_id, None)

# ──────────────────────────────────────────────
#  Загрузка Excel / CSV
# ──────────────────────────────────────────────
@bot.message_handler(content_types=['document'])
def doc_handler(message):
    chat_id = message.chat.id
    if user_state.get(chat_id) != 'upload':
        return

    file_info = bot.get_file(message.document.file_id)
    file_bin  = bot.download_file(file_info.file_path)
    filename  = message.document.file_name.lower()

    nums: list[str] = []

    try:
        if filename.endswith('.xlsx'):
            wb = openpyxl.load_workbook(io.BytesIO(file_bin))
            for row in wb.active.iter_rows(values_only=True):
                for cell in row:
                    s = ''.join(filter(str.isdigit, str(cell or '')))
                    if len(s) >= 10:
                        nums.append(s)

        elif filename.endswith('.csv'):
            text = file_bin.decode('utf-8', errors='ignore')
            for row in csv.reader(io.StringIO(text)):
                for cell in row:
                    s = ''.join(filter(str.isdigit, cell))
                    if len(s) >= 10:
                        nums.append(s)
        else:
            bot.send_message(chat_id, '❌ Поддерживаются только .xlsx и .csv.')
            return
    except Exception as e:
        bot.send_message(chat_id, f'Ошибка чтения файла: {e}')
        return

    if nums:
        save_numbers(nums)
        bot.send_message(chat_id, f'✅ Загружено {len(nums)} номеров.')
    else:
        bot.send_message(chat_id, 'В файле не найдено номеров.')

    user_state.pop(chat_id, None)

# ──────────────────────────────────────────────
#  Команда /list  — показать первые 20 номеров
# ──────────────────────────────────────────────
@bot.message_handler(commands=['list'])
def cmd_list(message):
    nums = get_numbers()
    if nums:
        preview = '\n'.join(nums[:20]) + ('\n…' if len(nums) > 20 else '')
        bot.send_message(message.chat.id, f'В базе {len(nums)} номеров:\n{preview}')
    else:
        bot.send_message(message.chat.id, 'База пуста.')

# ──────────────────────────────────────────────
#  Запуск рассылки
# ──────────────────────────────────────────────
# ─── и в конце файла (функция стартовой рассылки) ─────────────────
# размер партии: 1 = отправлять по одному номеру.
# при необходимости можно поставить, например, 10.


def start_broadcast(chat_id: int) -> None:
    """Запускает рассылку и отображает прогресс в чате."""

    # --- 1. проверяем данные -------------------------------------------------
    numbers = get_numbers()
    template = get_message()

    if not numbers:
        bot.send_message(chat_id, '⚠️ Список номеров пуст.')
        return
    if not template:
        bot.send_message(chat_id, '⚠️ Шаблон сообщения не задан.')
        return

    total = len(numbers)
    bot.send_message(chat_id, f'🚀 Начинаю рассылку ({total} номеров)…')

    # --- 2. обходим номера пакетами -----------------------------------------
    for index in range(0, total, BATCH_SIZE):
        batch = numbers[index:index + BATCH_SIZE]
        human_index = index + 1                  # счёт от 1, а не от 0
        human_last  = index + len(batch)

        # выводим индикатор «➡️ 3/25: 7999…»
        preview_nums = ', '.join(batch)
        msg = bot.send_message(
            chat_id,
            f'➡️ {human_index}-{human_last}/{total}: {preview_nums}'
        )

        # --- 3. пытаемся отправить через backend ----------------------------
        try:
            response = backend_post(
                '/broadcast',                     # быстрый энд-пойнт без лимитов
                json={'numbers': batch, 'message': template},
                timeout=None                      # ждём сколько нужно
            )
            result = '✅ OK' if response.ok else f'❌ {response.status_code}'
        except Exception as err:
            result = f'❌ {err}'

        # --- 4. обновляем то же сообщение, чтобы не спамить ------------------
        bot.edit_message_text(
            f'{msg.text}  —  {result}',
            chat_id,
            msg.message_id
        )

    # --- 5. финальный аккорд -------------------------------------------------
    bot.send_message(chat_id, '🎉 Рассылка завершена!')



# ──────────────────────────────────────────────
if __name__ == '__main__':
    init_db()
    bot.polling(none_stop=True, skip_pending=True)

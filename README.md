# ============================================================
#  نمونه متغیرهای محیطی — این فایل را به .env تغییر نام دهید یا
#  مقادیر را در Vercel (Settings → Environment Variables) وارد کنید.
#  ⚠️ فایل .env واقعی (با مقادیر واقعی) هرگز کامیت نشود!
# ============================================================

# ---------- الزامی ----------

# توکن ربات بله (از @botfather بله)
BALE_BOT_TOKEN=403461608:YOUR_BOT_TOKEN

# شناسه چت مدیر ربات (دستورات /panel /stats /broadcast ...)
ADMIN_CHAT_ID=1231318374

# 🔐 رمز پنل مدیریت (سکرت) — بدون این رمز، /panel باز نمی‌شود
# خودتان انتخاب کنید (ترکیبی از حروف و عدد) و در Vercel هم همان را بگذارید
ADMIN_PANEL_SECRET=MySecretPanel123

# کلیدهای موتور اصلی z.ai (با کاما جدا — چند کلید = تعویض خودکار در صورت خطا/شلوغی)
ZAI_API_KEYS=YOUR_ZAI_KEY_1,YOUR_ZAI_KEY_2

# آدرس Web App دیتابیس — بعد از Deploy فایل Bale_AI_Bot_Database_API.gs
# (Deploy → New deployment → Web app → Execute as: Me → Who has access: Anyone)
GAS_WEBAPP_URL=https://script.google.com/macros/s/XXXXX/exec

# توکن دسترسی دیتابیس — باید دقیقاً همان ACCESS_TOKEN ابتدای فایل GAS باشد
GAS_DB_TOKEN=YOUR_ACCESS_TOKEN_48_CHARS

# ---------- موتورهای جایگزین (اختیاری — چندکلیده) ----------
# اگر خالی باشند، رد می‌شوند و همه‌چیز از z.ai پاسخ می‌گیرد.
# اگر پر باشند: در منوی /model نمایش داده می‌شوند + در قطعی به‌صورت پشتیبان استفاده می‌شوند.

# کلیدهای Gemini (Google AI Studio — aistudio.google.com → Get API key — رایگان)
GEMINI_API_KEYS=

# کلیدهای OpenRouter (openrouter.ai — مدل‌های :free رایگان‌اند)
OPENROUTER_API_KEYS=

# کلیدهای Groq (console.groq.com — رایگان و بسیار سریع)
GROQ_API_KEYS=

# ---------- پرداخت کیف‌پولی بله ----------

# توکن واقعی پرداخت (از @botfather بله — کیف پول)
BALE_PROVIDER_TOKEN=WALLET-XXXXXXXXXXXXXXXX

# توکن آزمایشی (پول جابه‌جا نمی‌شود)
BALE_PROVIDER_TOKEN_TEST=WALLET-TEST-1111111111111111

# برای تست فرایند خرید بدون پرداخت واقعی: true
USE_TEST_PAYMENT=false

# ---------- اختیاری ----------

# یوزرنیم ربات (برای لینک دعوت)
BOT_USERNAME=Free_AIBot

# مدل‌های z.ai (اولین = پیش‌فرض و ارزان‌ترین — حتی در شلوغی پاسخ می‌دهد)
ZAI_CHAT_MODELS=glm-4.5-flash,glm-4.7-flash

# سکرت وبهوک: اگر تنظیم شود، آدرس وبهوک می‌شود /api/webhook?secret=مقدار
BALE_WEBHOOK_SECRET=

# کانال‌های اسپانسر اولیه (JSON) — بعداً با /addchannel هم قابل افزودن است
SPONSOR_CHANNELS=[{"id":"@YourChannel","name":"کانال حامی","link":"https://ble.ir/join/..."}]

# سیاست‌ها (پیش‌فرض‌ها)
FREE_DAILY_LIMIT=3
REFERRAL_PRO_DAYS=30
ANTISPAM_SECONDS=2

# حداکثر طول پاسخ (توکن) — رایگان / اشتراک
MAX_OUTPUT_TOKENS_FREE=250
MAX_OUTPUT_TOKENS_PREMIUM=1000

# ---------- ساخت تصویر ----------
# موتور تصویر: auto (زنجیره: z.ai → Gemini → رایگان) | zai | pollinations
IMAGE_PROVIDER=auto
# مدل تصویر z.ai (پرداختی — با شارژ اکانت z.ai فعال می‌شود)
ZAI_IMAGE_MODEL=glm-image
ZAI_IMAGE_SIZE=1280x1280
# کیفیت: standard (۵-۱۰ ثانیه) | hd (۲۰ ثانیه)
IMAGE_QUALITY=standard
# مدل تصویر Gemini — رایگان با GEMINI_API_KEYS (Nano Banana)
GEMINI_IMAGE_MODEL=gemini-2.5-flash-image
# ابعاد سرویس رایگان پشتیبان
IMAGE_SIZE=1024x1024

// ============================================================
//  پیکربندی — همه تنظیمات از متغیرهای محیطی (Environment Variables)
//  موتورها: z.ai (پیش‌فرض/پشتیبان نهایی — الزامی) + Gemini +
//  OpenRouter + Groq (اختیاری، چندکلیده؛ خالی = رد می‌شوند)
//  🛡️ طراحی «ضد کرش»: اگر هیچ متغیری تنظیم نشده باشد، ربات باز هم
//  بالا می‌آید — با دیفالت‌های امن و فهرست MISSING_ENV فقط برای گزارش
//  (برای ران کاملِ پاسخ‌گویی حداقل BALE_BOT_TOKEN لازم است)
//  راهنمای کامل: README.md
// ============================================================

// پاکسازی فاصله/خط جدید/کوتیشن احاطه‌کننده (کپی‌پیست از فایل env = باگ خاموش)
const clean = (v) => {
  if (v === undefined || v === null) return "";
  let s = String(v).trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) s = s.slice(1, -1).trim();
  return s;
};
const str = (v, d) => (clean(v) === "" ? d : clean(v));
const num = (v, d) => (clean(v) === "" ? d : Number(clean(v)));
const list = (v, d) => {
  const items = clean(v).split(",").map(s => s.trim()).filter(Boolean);
  return items.length ? items : d;
};

// ---------- موتور z.ai — مدل‌های چت (همیشه موجود؛ ارزان‌ترین اول = پیش‌فرض) ----------
const ZAI_MODEL_CATALOG = {
  "glm-4.5-flash": { name: "⚡ فلاش سبک (سریع و اقتصادی)", style: "پاسخ‌ها را کوتاه، ساده و بسیار روان ارائه بده." },
  "glm-4.7-flash": { name: "🌟 فلاش دقیق (متوازن و دقیق)", style: "پاسخ‌ها را سریع، دقیق و روان ارائه بده." }
};

// ---------- موتورهای اختیاری (فقط اگر کلیدشان در متغیرها باشد نمایش داده می‌شوند) ----------
const EXTRA_ENGINES = [
  {
    provider: "gemini", envKeys: "GEMINI_API_KEYS", models: [
      { id: "gemini-2.0-flash", name: "🚀 سوپرفلاش (بسیار سریع)", style: "با کمترین مقدمه، مستقیم و سریع پاسخ بده." },
      { id: "gemini-2.5-flash", name: "🧠 فلاش پرو (تحلیلی و کامل)", style: "مسئله را تحلیل کن و پاسخ ساختارمند و کامل بده." }
    ]
  },
  {
    provider: "openrouter", envKeys: "OPENROUTER_API_KEYS", models: [
      { id: "deepseek/deepseek-r1:free", name: "🔍 متفکر (استدلال گام‌به‌گام)", style: "مسئله را گام‌به‌گام تحلیل کن و سپس پاسخ دقیق و مستدل بده." },
      { id: "google/gemini-2.0-flash-exp:free", name: "🌀 چابک (سبک و سریع)", style: "پاسخ‌ها را خلاصه و کاربردی ارائه بده." },
      { id: "meta-llama/llama-3.3-70b-instruct:free", name: "🦙 کلاسیک (متوازن)", style: "پاسخ‌ها را با توضیحات روشن و مثال‌محور ارائه بده." }
    ]
  },
  {
    provider: "groq", envKeys: "GROQ_API_KEYS", models: [
      { id: "llama-3.3-70b-versatile", name: "⚡ برق‌آسا (سریع‌ترین)", style: "فوری، مستقیم و بدون حاشیه پاسخ بده." },
      { id: "llama-3.1-8b-instant", name: "💨 سبک‌ترین (پاسخ آنی)", style: "کوتاه و بسیار سریع پاسخ بده." }
    ]
  }
];

// ساخت فهرست حالت‌های پاسخ‌گویی بر اساس کلیدهای موجود
// (کاربر هر حالتی را انتخاب کند، در صورت قطعی خودکار به حالت‌های دیگر و در نهایت z.ai سوئیچ می‌شود)
function buildModels(cfg) {
  const out = [];
  for (const id of cfg.ZAI_MODELS) {
    const c = ZAI_MODEL_CATALOG[id] || { name: "⚡ " + id, style: "پاسخ‌ها را سریع و روان ارائه بده." };
    out.push({ id, provider: "zai", name: c.name, style: c.style });
  }
  for (const eng of EXTRA_ENGINES) {
    if (cfg.PROVIDER_KEYS[eng.provider] && cfg.PROVIDER_KEYS[eng.provider].length) {
      for (const m of eng.models) out.push({ id: m.id, provider: eng.provider, name: m.name, style: m.style });
    }
  }
  return out;
}

// پلن‌های اشتراک — مبالغ به تومان؛ مبلغ فاکتور (ریال) خودکار محاسبه می‌شود
const PLANS = {
  monthly: { id: "monthly", title: "اشتراک نامحدود ماهانه", description: "دسترسی نامحدود یک‌ماهه (۳۰ روز) + پاسخ‌های مفصل‌تر + ساخت تصویر", days: 30, priceToman: 35000, priceRial: 350000 },
  yearly: { id: "yearly", title: "اشتراک نامحدود سالانه", description: "دسترسی نامحدود یک‌ساله (۳۶۵ روز) + ساخت تصویر — چند برابر مقرون‌به‌صرفه", days: 365, priceToman: 350000, priceRial: 3500000 }
};

function loadConfig() {
  const cfg = {
    // --- الزامی ---
    BALE_BOT_TOKEN: clean(process.env.BALE_BOT_TOKEN),
    ADMIN_CHAT_ID: clean(process.env.ADMIN_CHAT_ID),
    // رمز پنل مدیریت (سکرت) — بدون این رمز، /panel باز نمی‌شود
    ADMIN_PANEL_SECRET: clean(process.env.ADMIN_PANEL_SECRET),
    // لایه دیتابیس: Google Apps Script Web App → Google Sheets
    GAS_WEBAPP_URL: clean(process.env.GAS_WEBAPP_URL),
    GAS_DB_TOKEN: clean(process.env.GAS_DB_TOKEN),

    // --- موتورها (چندکلیده؛ با کاما جدا می‌شوند) ---
    ZAI_API_KEYS: list(process.env.ZAI_API_KEYS, []),
    GEMINI_API_KEYS: list(process.env.GEMINI_API_KEYS, []),
    OPENROUTER_API_KEYS: list(process.env.OPENROUTER_API_KEYS, []),
    GROQ_API_KEYS: list(process.env.GROQ_API_KEYS, []),

    // --- پرداخت ---
    PROVIDER_TOKEN: clean(process.env.BALE_PROVIDER_TOKEN),
    PROVIDER_TOKEN_TEST: str(process.env.BALE_PROVIDER_TOKEN_TEST, "WALLET-TEST-1111111111111111"),
    USE_TEST_PAYMENT: clean(process.env.USE_TEST_PAYMENT) === "true",

    // --- آدرس‌های API موتورها ---
    ZAI_API_URL: "https://api.z.ai/api/paas/v4/chat/completions",
    ZAI_IMAGE_API_URL: "https://api.z.ai/api/paas/v4/images/generations",
    OPENROUTER_API_URL: "https://openrouter.ai/api/v1/chat/completions",
    GROQ_API_URL: "https://api.groq.com/openai/v1/chat/completions",

    // --- مدل‌های z.ai (ارزان‌ترین اول = پیش‌فرض؛ حتی در شلوغی پاسخ می‌دهد) ---
    ZAI_MODELS: list(process.env.ZAI_CHAT_MODELS, ["glm-4.5-flash", "glm-4.7-flash"]),

    // --- سیاست‌ها ---
    FREE_DAILY_LIMIT: num(process.env.FREE_DAILY_LIMIT, 3),
    REFERRAL_PRO_DAYS: num(process.env.REFERRAL_PRO_DAYS, 30),
    ANTISPAM_SEC: num(process.env.ANTISPAM_SECONDS, 2),
    MAX_OUTPUT_TOKENS: num(process.env.MAX_OUTPUT_TOKENS_FREE, 250),
    PREMIUM_MAX_OUTPUT_TOKENS: num(process.env.MAX_OUTPUT_TOKENS_PREMIUM, 1000),
    TEMPERATURE: 0.7,

    // --- ساخت تصویر ---
    // IMAGE_PROVIDER: auto (اول z.ai، در خطا خودکار سرویس رایگان) | zai | pollinations
    IMAGE_PROVIDER: str(process.env.IMAGE_PROVIDER, "auto"),
    ZAI_IMAGE_MODEL: str(process.env.ZAI_IMAGE_MODEL, "glm-image"),
    ZAI_IMAGE_SIZE: str(process.env.ZAI_IMAGE_SIZE, "1280x1280"),
    GEMINI_IMAGE_MODEL: str(process.env.GEMINI_IMAGE_MODEL, "gemini-2.5-flash-image"), // Nano Banana — رایگان با GEMINI_API_KEYS
    IMAGE_QUALITY: str(process.env.IMAGE_QUALITY, "standard"), // standard=سریع | hd=باکیفیت‌تر
    IMAGE_API_BASE: "https://image.pollinations.ai/prompt/",
    IMAGE_SIZE: str(process.env.IMAGE_SIZE, "1024x1024"), // ابعاد سرویس رایگان پشتیبان

    // --- امنیت وبهوک (اختیاری) ---
    WEBHOOK_SECRET: clean(process.env.BALE_WEBHOOK_SECRET),

    // --- کانال‌های اسپانسر اولیه (اختیاری — JSON) ---
    // مثال: [{"id":"@mychannel","name":"کانال حامی","link":"https://ble.ir/join/..."}]
    ENV_CHANNELS: (() => {
      try { return JSON.parse(clean(process.env.SPONSOR_CHANNELS) || "[]"); } catch { return []; }
    })(),

    BOT_USERNAME: str(process.env.BOT_USERNAME, "Free_AIBot")
  };

  // کلید هر ارائه‌دهنده در یک نقشه (z.ai همیشه موجود — پشتیبان نهایی)
  cfg.PROVIDER_KEYS = {
    zai: cfg.ZAI_API_KEYS,
    gemini: cfg.GEMINI_API_KEYS,
    openrouter: cfg.OPENROUTER_API_KEYS,
    groq: cfg.GROQ_API_KEYS
  };

  // حالت‌های پاسخ‌گویی بر اساس کلیدهای موجود + پیش‌فرض = ارزان‌ترین z.ai
  cfg.MODELS = buildModels(cfg);
  cfg.DEFAULT_MODEL = cfg.MODELS[0];
  cfg.PLANS = PLANS;

  const missing = [];
  if (!cfg.BALE_BOT_TOKEN) missing.push("BALE_BOT_TOKEN");
  if (!cfg.GAS_WEBAPP_URL || !cfg.GAS_DB_TOKEN) missing.push("GAS_WEBAPP_URL / GAS_DB_TOKEN");
  if (!cfg.ZAI_API_KEYS.length) missing.push("ZAI_API_KEYS");
  // 🛡️ ضد کرش: حتی با متغیرهای ناقص ربات بالا می‌آید؛ MODELS هرگز خالی نمی‌ماند.
  // اگر کلید z.ai نیست، یک مدل سبک جای‌نگه‌دار می‌گذاریم تا کیبورد و /model سالم بمانند؛
  // موتور در لحظه پاسخ «بدون کلید» را فول‌بک متن ثابت می‌کند (engine.askAI).
  if (!cfg.PROVIDER_KEYS.zai.length) {
    cfg.PROVIDER_KEYS.zai = ["__NO_KEY__"];
  }
  if (!cfg.MODELS.length) {
    const fallbackId = (cfg.ZAI_MODELS && cfg.ZAI_MODELS[0]) || "glm-4.5-flash";
    const c = ZAI_MODEL_CATALOG[fallbackId] || { name: "⚡ فلاش سبک", style: "پاسخ‌ها را کوتاه و روان ارائه بده." };
    cfg.MODELS = [{ id: fallbackId, provider: "zai", name: c.name, style: c.style }];
  }
  cfg.DEFAULT_MODEL = cfg.MODELS[0];
  cfg.MISSING_ENV = missing; // خالی = کامل
  // گزارش وضعیت متغیرها برای پنل ادمین و لاگ‌ها (بدون فاش کردن مقادیر)
  cfg.ENV_REPORT = {
    missing,
    configured: {
      BALE_BOT_TOKEN: !!cfg.BALE_BOT_TOKEN,
      ADMIN_CHAT_ID: !!cfg.ADMIN_CHAT_ID,
      ADMIN_PANEL_SECRET: !!cfg.ADMIN_PANEL_SECRET,
      GAS_WEBAPP_URL: !!cfg.GAS_WEBAPP_URL,
      GAS_DB_TOKEN: !!cfg.GAS_DB_TOKEN,
      ZAI_API_KEYS: cfg.ZAI_API_KEYS.length,
      GEMINI_API_KEYS: cfg.GEMINI_API_KEYS.length,
      OPENROUTER_API_KEYS: cfg.OPENROUTER_API_KEYS.length,
      GROQ_API_KEYS: cfg.GROQ_API_KEYS.length,
      PROVIDER_TOKEN: !!cfg.PROVIDER_TOKEN
    }
  };
  return cfg;
}

// فهرست پایه (فقط z.ai) — برای سازگاری؛ فهرست واقعی همیشه cfg.MODELS است
const MODELS = Object.keys(ZAI_MODEL_CATALOG).map(id => ({ id, provider: "zai", name: ZAI_MODEL_CATALOG[id].name, style: ZAI_MODEL_CATALOG[id].style }));

module.exports = { loadConfig, buildModels, ZAI_MODEL_CATALOG, PLANS, MODELS };

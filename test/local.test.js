// ============================================================
//  تست محلی (بدون نیاز به استقرار):  node test/local.test.js
//  نیازمند Node.js نسخه ۱۸ به بالا — بدون هیچ پکیج اضافه
// ============================================================

const assert = require("assert");
const { loadConfig, MODELS, PLANS } = require("../src/config");
const policies = require("../src/policies");
const jalali = require("../src/jalali");
const { buildSystemPrompt, generateImageUrl } = require("../src/engine");

let pass = 0, fail = 0;
function t(label, cond, extra) {
  if (cond) { pass++; console.log("  ✓ " + label); }
  else { fail++; console.log("  ✗ " + label + (extra ? " | " + extra : "")); }
}

// ---------- 1) تاریخ شمسی در برابر تقویم مرجع (Intl) ----------
console.log("=== 1) تاریخ شمسی (جلالی) در برابر تقویم مرجع ===");
const fmt = new Intl.DateTimeFormat("en-US-u-ca-persian", { year: "numeric", month: "numeric", day: "numeric" });
let jalaliBad = 0, tested = 0;
for (let ms = Date.UTC(2024, 0, 1, 12); ms <= Date.UTC(2028, 11, 30, 12); ms += 19 * 86400000) {
  const d = new Date(ms);
  const ref = {};
  for (const p of fmt.formatToParts(d)) if (p.type !== "literal") ref[p.type] = Number(p.value);
  const mine = jalali.gregorianToJalali(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  tested++;
  if (!(mine[0] === ref.year && mine[1] === ref.month && mine[2] === ref.day)) jalaliBad++;
}
t(`تبدیل جلالی روی ${tested} تاریخ (۲۰۲۴-۲۰۲۸)`, jalaliBad === 0, `${jalaliBad} خطا`);
t("نوروز ۱۴۰۵: 2026-03-21 → ۱۴۰۵/۰۱/۰۱", jalali.formatJalali("2026-03-21") === jalali.toPersianDigits("1405/01/01"));

// ---------- 2) ریست ساعت ۰۰:۰۰ تهران ----------
console.log("=== 2) ریست سهمیه ۰۰:۰۰ تهران ===");
t("۲۳:۰۰ تهران همان روز", jalali.tehranDateStr(Date.parse("2026-12-18T23:00:00+03:30")) === "2026-12-18");
t("۰۰:۳۰ تهران روز بعد", jalali.tehranDateStr(Date.parse("2026-12-19T00:00:30+03:30")) === "2026-12-19");

// ---------- 3) موتور سهمیه ----------
console.log("=== 3) موتور سهمیه: ۳ پیام → مسدود → ریست → پرو ===");
const today = "2026-12-19";
const now = Date.parse("2026-12-19T12:00:00Z");
const base = { tier: "free", dailyUsed: 0, lastDate: today, lastMessageTime: 0, freeDailyLimit: 3, antispamSec: 2 };
const v1 = policies.decideQuota(base, now, today);
t("پیام ۱ مجاز", v1.allowed && v1.newDailyUsed === 1 && v1.remaining === 2);
t("پیام ۲ مجاز", policies.decideQuota({ ...base, dailyUsed: 1 }, now, today).allowed);
const v3 = policies.decideQuota({ ...base, dailyUsed: 2 }, now, today);
t("پیام ۳ مجاز (آخرین)", v3.allowed && v3.remaining === 0);
const v4 = policies.decideQuota({ ...base, dailyUsed: 3 }, now, today);
t("پیام ۴ مسدود (سهمیه)", !v4.allowed && v4.blockReason === "quota");
const v5 = policies.decideQuota({ ...base, dailyUsed: 3, lastDate: "2026-12-18" }, now, today);
t("روز جدید: ریست", v5.allowed && v5.isNewDay && v5.newDailyUsed === 1);
t("ضد اسپم: ۱ ثانیه مسدود", policies.decideQuota({ ...base, lastMessageTime: now - 1000 }, now, today).blockReason === "antispam");
t("پرو دعوتی: نامحدود", policies.decideQuota({ ...base, tier: "referral_pro", dailyUsed: 50 }, now, today).remaining === "unlimited");
t("پرو خریداری‌شده: نامحدود", policies.decideQuota({ ...base, tier: "premium", dailyUsed: 999 }, now, today).remaining === "unlimited");

// ---------- 4) سطح دسترسی + انقضای دعوت ۳۰ روزه ----------
console.log("=== 4) انقضای پاداش دعوتی (۳۰ روز) ===");
const todayStr = jalali.tehranDateStr(Date.now());
t("دعوتی فعال → referral_pro", policies.resolveTier({ subscription: "free", referral_pro_until: new Date(Date.now() + 86400000).toISOString() }, todayStr) === "referral_pro");
t("دعوتی منقضی (۳۰ روز گذشت) → free", policies.resolveTier({ subscription: "free", referral_pro_until: new Date(Date.now() - 86400000).toISOString() }, todayStr) === "free");
t("پریمیوم فعال", policies.resolveTier({ subscription: "premium", expiry_date: todayStr }, todayStr) === "premium");
t("پریمیوم منقضی → free", policies.resolveTier({ subscription: "premium", expiry_date: "2020-01-01" }, todayStr) === "free");
const rpu = jalali.computeReferralProUntil(null, 30, Date.parse("2026-12-19T12:00:00Z"));
t("پاداش دعوت = ۳۰ روز", Math.round((Date.parse(rpu) - Date.parse("2026-12-19T12:00:00Z")) / 86400000) === 30);
const rpu2 = jalali.computeReferralProUntil(rpu, 30, Date.parse("2026-12-19T12:00:00Z"));
t("دعوت دوم روی اعتبار فعلی انباشته می‌شود", Math.round((Date.parse(rpu2) - Date.parse("2026-12-19T12:00:00Z")) / 86400000) === 60);

// ---------- 5) تمدید انباشته + payload ----------
console.log("=== 5) تمدید انباشته + فاکتور ===");
const r1 = jalali.computeNewExpiry("premium", todayStr, 30, Date.now());
t("تمدید روی اعتبار فعال", r1.daysLeft >= 30 && r1.daysLeft <= 31, JSON.stringify(r1));
const r2 = jalali.computeNewExpiry("free", "", 365, Date.now());
t("خرید سالانه از رایگان", r2.daysLeft >= 365 && r2.daysLeft <= 366);
t("payload ماهانه", policies.parsePlanFromPayload("premium_monthly_123", PLANS) === PLANS.monthly);
t("payload سالانه", policies.parsePlanFromPayload("premium_yearly_123", PLANS) === PLANS.yearly);
t("مبلغ → پلن", policies.planByAmount(350000, PLANS) === PLANS.monthly && policies.planByAmount(3500000, PLANS) === PLANS.yearly);
t("قیمت‌ها: ۳۵,۰۰۰ / ۳۵۰,۰۰۰ تومان", PLANS.monthly.priceToman === 35000 && PLANS.yearly.priceToman === 350000);

// ---------- 6) پیکربندی و هویت ----------
console.log("=== 6) پیکربندی + هویت اختصاصی ===");
process.env.BALE_BOT_TOKEN = "test:token";
process.env.ADMIN_CHAT_ID = "1";
process.env.ADMIN_PANEL_SECRET = "secret123";
process.env.GAS_WEBAPP_URL = "https://script.google.com/macros/s/TEST/exec";
process.env.GAS_DB_TOKEN = "A".repeat(48);
process.env.ZAI_API_KEYS = "key1,key2";
delete process.env.GEMINI_API_KEYS;
delete process.env.OPENROUTER_API_KEYS;
delete process.env.GROQ_API_KEYS;
const cfg = loadConfig();
t("پیکربندی کامل بارگذاری شد", Array.isArray(cfg.MISSING_ENV) && cfg.MISSING_ENV.length === 0);
t("کلیدها از متغیر محیطی خوانده شد", cfg.ZAI_API_KEYS.length === 2);
t("آدرس و توکن دیتابیس خوانده شد", cfg.GAS_WEBAPP_URL.endsWith("/exec") && cfg.GAS_DB_TOKEN.length === 48);
t("رمز پنل خوانده شد", cfg.ADMIN_PANEL_SECRET === "secret123");
t("پیش‌فرض = ارزان‌ترین z.ai (glm-4.5-flash)", cfg.DEFAULT_MODEL.id === "glm-4.5-flash");
t("بدون کلید Gemini → فقط مدل‌های z.ai", cfg.MODELS.length === 2 && cfg.MODELS.every(m => m.provider === "zai"));
// با کلید Gemini → حالت‌های جدید ظاهر می‌شوند
process.env.GEMINI_API_KEYS = "gk1,gk2";
const cfg2 = loadConfig();
t("با کلید Gemini → ۴ حالت (۲ زد + ۲ جمینی)", cfg2.MODELS.length === 4 && cfg2.MODELS.filter(m => m.provider === "gemini").length === 2);
t("کلیدهای همه ارائه‌دهنده‌ها در نقشه", cfg2.PROVIDER_KEYS.gemini.length === 2 && cfg2.PROVIDER_KEYS.zai.length === 2);
delete process.env.GEMINI_API_KEYS;
const p = buildSystemPrompt("فلاش دقیق", true, cfg);
t("پرامپت شامل هویت Free_AIBot", p.includes("Free_AIBot"));
t("پرامپت شامل «متصل»", p.includes("متصل"));
t("پرامپت شامل حالت انتخابی", p.includes("فلاش دقیق"));
t("هویت دستور عدم افشا دارد", p.includes("فاش نکن"));
t("دانش ربات: آدرس @Free_AIBot", p.includes("@Free_AIBot"));
t("دانش ربات: قیمت پلن‌ها", p.includes("35,000") && p.includes("350,000"));
t("دانش ربات: ویژگی پنل و تصویر", p.includes("پنل مدیریت") && p.includes("ساخت تصویر"));
t("دانش ربات: سهمیه رایگان و دعوت", p.includes("پیام در روز") && p.includes("دعوت"));

// ---------- 6b) موتور چند-ارائه‌دهنده (failover) ----------
console.log("=== 6b) موتور چند-ارائه‌دهنده (تعویض خودکار) ===");
const engine = require("../src/engine");
const chain1 = engine.buildChain(cfg, cfg.MODELS[1]);
t("زنجیره: حالت انتخابی اول است", chain1[0].id === cfg.MODELS[1].id);
t("زنجیره: همه حالت‌ها به‌عنوان پشتیبان", chain1.length === cfg.MODELS.length);
t("زنجیره: z.ai همیشه موجود", chain1.some(m => m.provider === "zai"));
const chain2 = engine.buildChain(cfg, { id: "gemini-2.0-flash", provider: "gemini" });
t("حالت ناموجود → z.ai از ابتدا", chain2[0].provider === "zai");

// ---------- 7) کلاینت دیتابیس (GAS Web App) ----------
console.log("=== 7) کلاینت دیتابیس (شبیه‌سازی API) ===");
const store = require("../src/store");
let lastRequest = null;
const fakeDb = {
  "getUser": { ok: true, user: { chat_id: "1", daily_used: 3, last_date: "2026-12-21", subscription: "free", total_messages: 3 } },
  "saveUser": { ok: true, written: 4 },
  "createUser": { ok: true, created: true, user: { chat_id: "2", invite_code: "ABC123", daily_used: 0, subscription: "free" } },
  "findByInviteCode": { ok: true, inviterId: "9" },
  "allUserIds": { ok: true, ids: ["1", "2", "3"] },
  "allUsers": { ok: true, users: [{ chat_id: "1" }] },
  "addPayment": { ok: true },
  "allPayments": { ok: true, payments: [{ chat_id: "1", amount_rial: 350000, plan: "monthly" }] },
  "getChannels": { ok: true, channels: [{ id: "@ch", name: "کانال", link: "https://ble.ir/x" }] },
  "saveChannels": { ok: true, count: 1 },
  "ping": { ok: true, service: "bale-bot-db" }
};
global.fetch = async (url, opts) => {
  lastRequest = { url, body: JSON.parse(opts.body) };
  const respond = (obj) => ({ text: async () => JSON.stringify(obj), json: async () => obj });
  if (lastRequest.body.token !== cfg.GAS_DB_TOKEN) return respond({ ok: false, error: "unauthorized" });
  return respond(fakeDb[lastRequest.body.action] || { ok: false, error: "unknown action" });
};

(async () => {
  const user = await store.getUser(cfg, "1");
  t("getUser رکورد نرمال‌شده برمی‌گرداند", user && user.chat_id === "1" && user.daily_used === 3 && user.last_date === "2026-12-21");
  t("توکن در هر درخواست ارسال می‌شود", lastRequest.body.token === cfg.GAS_DB_TOKEN);
  t("آدرس Web App درست است", lastRequest.url === cfg.GAS_WEBAPP_URL);

  await store.saveUser(cfg, { chat_id: "1", daily_used: 4, last_date: "2026-12-21", subscription: "free", last_message_time: Date.now(), total_messages: 4 });
  t("saveUser فیلدها را بدون chat_id می‌فرستد", lastRequest.body.action === "saveUser" && lastRequest.body.chatId === "1" && lastRequest.body.fields.daily_used === 4 && !("chat_id" in lastRequest.body.fields));

  const created = await store.createUser(cfg, "2");
  t("createUser کاربر جدید برمی‌گرداند", created && created.invite_code === "ABC123");

  const inviter = await store.findByInviteCode(cfg, "ABC123", "2");
  t("findByInviteCode با excludeChatId", lastRequest.body.excludeChatId === "2" && inviter === "9");

  const ids = await store.allUserIds(cfg);
  t("allUserIds", Array.isArray(ids) && ids.length === 3);

  const pays = await store.allPayments(cfg);
  t("allPayments", pays.length === 1 && pays[0].plan === "monthly");

  const chs = await store.getChannels(cfg);
  t("getChannels", chs.length === 1 && chs[0].id === "@ch");

  let threw = false;
  const origFetch = global.fetch;
  global.fetch = async () => ({ text: async () => JSON.stringify({ ok: false, error: "user not found" }), json: async () => ({ ok: false, error: "user not found" }) });
  try { await store.getUser(cfg, "404"); } catch (e) { threw = true; }
  t("خطای دیتابیس به استثنا تبدیل می‌شود (پیام وصل نیست)", threw);
  // پاسخ HTML ریدایرکت GAS → خطای واضح non-json (نه کرش)
  let threwHtml = false;
  global.fetch = async () => ({ text: async () => "<html>Sign in</html>", json: async () => { throw new Error("not json"); } });
  try { await store.getUser(cfg, "404"); } catch (e) { threwHtml = String(e.message).includes("non-json"); }
  t("پاسخ HTML GAS → خطای non-json واضح", threwHtml);
  global.fetch = origFetch;

  // ---------- 8) URL ساخت تصویر ----------
  console.log("=== 8) ساخت تصویر (زنجیره z.ai → Gemini → رایگان) ===");
  const url = generateImageUrl(cfg, "یک گربه نارنجی", 42);
  t("URL درست", url.startsWith("https://image.pollinations.ai/prompt/") && url.includes("width=1024") && url.includes("seed=42"));
  t("پرامپت فارسی encode می‌شود", url.includes(encodeURIComponent("یک گربه نارنجی")));
  // موتور z.ai موفق
  const fetchSave = global.fetch;
  global.fetch = async () => ({ status: 200, json: async () => ({ data: [{ url: "https://sfile.test/img.png" }] }) });
  const img1 = await engine.generateImageZai(cfg, "گربه");
  t("تصویر z.ai: URL برمی‌گرداند", img1.url === "https://sfile.test/img.png" && img1.engine === "zai");
  // موتور z.ai خطا (مثل 1113 بدون موجودی) → تعویض خودکار به سرویس رایگان
  global.fetch = async () => ({ status: 200, json: async () => ({ error: { code: "1113", message: "Insufficient balance" } }) });
  const img2 = await engine.generateImageSmart(cfg, "گربه");
  t("خطای z.ai (1113) → سرویس رایگان جایگزین می‌شود", img2.engine === "free" && img2.url.startsWith("https://image.pollinations.ai/prompt/"));
  const cfgForceFree = JSON.parse(JSON.stringify(cfg));
  cfgForceFree.IMAGE_PROVIDER = "pollinations";
  const img3 = await engine.generateImageSmart(cfgForceFree, "گربه");
  t("IMAGE_PROVIDER=pollinations → همیشه سرویس رایگان", img3.engine === "free");
  // Gemini با خروجی base64 (Nano Banana)
  process.env.GEMINI_API_KEYS = "gk1";
  const cfgGem = loadConfig();
  global.fetch = async () => ({ status: 200, json: async () => ({ candidates: [{ content: { parts: [{ inlineData: { mimeType: "image/png", data: "iVBOR" } }] } }] }) });
  const img4 = await engine.generateImageGemini(cfgGem, "گربه");
  t("تصویر Gemini: base64 برمی‌گرداند", img4.base64 === "iVBOR" && img4.engine === "gemini");
  delete process.env.GEMINI_API_KEYS;
  global.fetch = fetchSave;

  // ---------- 9) عدم افشای سرویس در پیام‌های کاربر ----------
  console.log("=== 9) اسکن عدم افشا (White-Label) ===");
  const fs = require("fs");
  const path = require("path");
  function walk(dir) {
    return fs.readdirSync(dir).flatMap(f => {
      const p2 = path.join(dir, f);
      return fs.statSync(p2).isDirectory() ? walk(p2) : [p2];
    });
  }
  const srcFiles = walk(path.join(__dirname, "..", "src")).concat([path.join(__dirname, "..", "api", "webhook.js")]);
  let leaks = 0;
  for (const f of srcFiles) {
    const code = fs.readFileSync(f, "utf8");
    const msgRe = /(?:sendMessage|sendPhoto|sendInvoice|answerPreCheckoutQuery)\((?:[^)]|\n)*?`([\s\S]*?)`/g;
    let m;
    while ((m = msgRe.exec(code)) !== null) {
      if (/z\.ai|openrouter/i.test(m[1])) { leaks++; console.log("    LEAK in " + f + ": " + m[1].slice(0, 60)); }
    }
  }
  t("هیچ پیام کاربری نام سرویس را فاش نمی‌کند", leaks === 0);

  // ---------- 10) کیبورد پایین و منو ----------
  console.log("=== 10) کیبورد و منوها ===");
  const { MAIN_KEYBOARD, glassMenu } = require("../src/handler");
  t("کیبورد پایین ۶ دکمه دارد", MAIN_KEYBOARD.keyboard.flat().length === 6);
  t("کیبورد پایین resize دارد", MAIN_KEYBOARD.resize_keyboard === true);
  const gm = glassMenu();
  t("منوی شیشه‌ای ۶ دکمه دارد", gm.inline_keyboard.flat().length === 6);
  t("منوی شیشه‌ای شروع چت دارد", gm.inline_keyboard.flat().some(b => b.callback_data === "start_chat"));

  console.log(`\n===== نتیجه: ${pass} موفق / ${fail} ناموفق =====`);
  process.exit(fail === 0 ? 0 : 1);
})();

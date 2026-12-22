// ============================================================
//  تست سناریوی «متغیرهای محیطی ناقص» — ضد کرش
//  ربات باید با هیچ متغیری تنظیم‌نشده هم بالا بیاید:
//   - loadConfig بدون کرش و با دیفالت‌های امن
//   - store در حالت حافظه‌ای کار کند (بدون GAS)
//   - engine بدون کلید → null (نه کرش)
//   - webhook → همیشه ۲۰۰ (نه 500)
//  اجرا: node test/missing-env.test.js
// ============================================================

const assert = require("assert");

let pass = 0, fail = 0;
function t(label, cond, extra) {
  if (cond) { pass++; console.log("  ✓ " + label); }
  else { fail++; console.log("  ✗ " + label + (extra ? " | " + extra : "")); }
}

// ① محیط کاملاً خالی — هیچ متغیری تنظیم نشده
const ENV_KEYS = ["BALE_BOT_TOKEN", "ADMIN_CHAT_ID", "ADMIN_PANEL_SECRET", "GAS_WEBAPP_URL", "GAS_DB_TOKEN",
  "ZAI_API_KEYS", "GEMINI_API_KEYS", "OPENROUTER_API_KEYS", "GROQ_API_KEYS", "BALE_PROVIDER_TOKEN"];
const saved = {};
for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }

console.log("=== ۱) پیکربندی بدون هیچ متغیر ===");
let cfg;
try {
  cfg = require("../src/config").loadConfig();
  t("loadConfig بدون کرش", true);
} catch (e) {
  t("loadConfig بدون کرش", false, e.message);
  process.exit(1);
}
t("MISSING_ENV گزارش می‌شود (نه استثنا)", Array.isArray(cfg.MISSING_ENV) && cfg.MISSING_ENV.length >= 3);
t("DEFAULT_MODEL همیشه موجود", cfg.DEFAULT_MODEL && cfg.DEFAULT_MODEL.id && cfg.DEFAULT_MODEL.provider === "zai");
t("MODELS خالی نمی‌ماند (کیبورد سالم)", cfg.MODELS.length >= 1);
t("PLANS سالم", cfg.PLANS && cfg.PLANS.monthly && cfg.PLANS.yearly);
t("ENV_REPORT ساخته می‌شود", cfg.ENV_REPORT && typeof cfg.ENV_REPORT === "object" && Array.isArray(cfg.ENV_REPORT.missing));
t("توکن جعلی __NO_KEY__ در zai", cfg.PROVIDER_KEYS.zai.includes("__NO_KEY__"));

// ② دیتابیس حافظه‌ای
console.log("=== ۲) دیتابیس حافظه‌ای (بدون GAS) ===");
const store = require("../src/store");
(async () => {
  t("isMemoryMode فعال", store.isMemoryMode(cfg) === true);
  let u1;
  try { u1 = await store.getUser(cfg, "123"); t("getUser بدون کرش (کاربر موقت ساخته شد)", !!u1); }
  catch (e) { t("getUser بدون کرش", false, e.message); }
  t("کاربر موقت کد دعوت دارد", u1 && !!u1.invite_code);
  t("کاربر موقت سهمیه free دارد", u1 && u1.subscription === "free");

  u1.daily_used = 2;
  await store.saveUser(cfg, u1);
  const u1b = await store.getUser(cfg, "123");
  t("saveUser در حافظه کار می‌کند", u1b.daily_used === 2);

  const created = await store.createUser(cfg, "456");
  t("createUser کار می‌کند", created && created.chat_id === "456");

  const inviter = await store.findByInviteCode(cfg, u1.invite_code, "999");
  t("findByInviteCode در حافظه", inviter === "123");

  const ids = await store.allUserIds(cfg);
  t("allUserIds در حافظه", ids.length === 2);

  const all = await store.allUsers(cfg);
  t("allUsers در حافظه", all.length === 2);

  const pays = await store.allPayments(cfg);
  t("allPayments در حافظه (خالی)", Array.isArray(pays) && pays.length === 0);
  await store.addPayment(cfg, { chat_id: "123", amount_rial: 350000, plan: "monthly" });
  t("addPayment در حافظه", (await store.allPayments(cfg)).length === 1);

  const chs = await store.getChannels(cfg);
  t("getChannels در حافظه (خالی)", Array.isArray(chs) && chs.length === 0);

  const ping = await store.ping(cfg);
  t("ping در حالت حافظه‌ای ok=true با توضیح", ping && ping.ok === true && /حافظه/.test(ping.note || ping.mode || ""));

  // ③ موتور بدون کلید → null بدون کرش
  console.log("=== ۳) موتور بدون هیچ کلید API ===");
  const engine = require("../src/engine");
  global.fetch = async () => { throw new Error("نباید fetch صدا شود!"); };
  let answer;
  try {
    answer = await engine.askAI(cfg, "سلام", "123", "free", cfg.DEFAULT_MODEL);
    t("askAI بدون کلید → null (نه کرش)", answer === null);
  } catch (e) { t("askAI بدون کلید → null (نه کرش)", false, e.message); }

  // ④ وبهوک همیشه ۲۰۰
  console.log("=== ۴) وبهوک با پیکربندی ناقص ===");
  const bale = require("../src/bale");
  const sent = [];
  // بله‌کلاینت را ماک می‌کنیم تا پیام گزارش به مدیر ثبت شود
  bale.sendMessage = async (c, chatId, text) => { sent.push({ chatId, text }); return { ok: true }; };
  const webhook = require("../api/webhook");
  const fakeRes = () => {
    const state = { code: 0, body: null };
    return {
      status(c) { state.code = c; return this; },
      send(b) { state.body = b; return this; },
      json(b) { state.body = b; return this; },
      get code() { return state.code; },
      get body() { return state.body; }
    };
  };
  const resGet = fakeRes();
  await webhook({ method: "GET", query: {} }, resGet);
  t("GET وبهوک → ۲۰۰ با گزارش ناقص", resGet.code === 200 && /ناقص/.test(String(resGet.body)));
  const resPost = fakeRes();
  await webhook({ method: "POST", query: {}, body: { update_id: 1 } }, resPost);
  t("POST وبهوک → ۲۰۰ (نه ۵۰۰)", resPost.code === 200 && resPost.body && resPost.body.ok === true);

  // ⑤ handleUpdate با پیکربندی ناقص نباید کرش کند (توکن جعلی → بله‌کلاینت فقط لاگ می‌کند)
  console.log("=== ۵) handleUpdate با متغیرهای ناقص ===");
  const { handleUpdate } = require("../src/handler");
  global.fetch = async () => ({ ok: false, description: "fake" }); // همه فراخوانی‌های بله ناموفق — بدون کرش
  let crashed = false;
  try {
    await handleUpdate({ message: { chat: { id: 777 }, from: { id: 777, is_bot: false }, text: "/start", date: Date.now() / 1000 } }, cfg);
    await handleUpdate({ message: { chat: { id: 777 }, from: { id: 777, is_bot: false }, text: "سلام ربات", date: Date.now() / 1000 } }, cfg);
    await handleUpdate({ callback_query: { id: "cb1", from: { id: 777 }, data: "show_help", message: { chat: { id: 777 }, message_id: 5 } } }, cfg);
  } catch (e) { crashed = true; console.log("    خطا:", e.message); }
  t("handleUpdate (پیام/دستور/دکمه) بدون کرش", !crashed);

  // ⑥ بعد از تنظیم فقط BALE_BOT_TOKEN — ربات باید «کامل‌تر» شود
  console.log("=== ۶) فقط توکن تنظیم شود (بقیه ناقص) ===");
  process.env.BALE_BOT_TOKEN = "123:fake";
  const cfg2 = require("../src/config").loadConfig();
  t("فقط GAS و ZAI ناقص می‌مانند", cfg2.MISSING_ENV.length === 2 && cfg2.MISSING_ENV.join().includes("GAS") && cfg2.MISSING_ENV.join().includes("ZAI"));
  t("با فقط توکن هم MODELS سالم", cfg2.MODELS.length >= 1 && cfg2.DEFAULT_MODEL.id === "glm-4.5-flash");

  // 🩹 بازیابی محیط
  for (const k of ENV_KEYS) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }

  console.log(`\n===== نتیجه تست متغیرهای ناقص: ${pass} موفق / ${fail} ناموفق =====`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("کرش تست:", e);
  process.exit(1);
});

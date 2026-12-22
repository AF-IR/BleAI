// ============================================================
//  هندلر اصلی — مسیریابی آپدیت‌های بله (پیام، دکمه، پرداخت)
//  سیاست‌ها: سهمیه ۳ پیام روزانه (ریست ۰۰:۰۰ تهران) | دعوت = ۳۰ روز نامحدود
//  (بعد از ۳۰ روز باطل می‌شود) | اسپانسر همیشه چک می‌شود | تصویر فقط برای پرو پولی
//  دیتابیس: Google Sheets از طریق GAS Web App (src/store.js)
// ============================================================

const { sendMessage, sendPhoto, sendPhotoBlob, sendInvoice, getChatMember, deleteMessage, answerCallbackQuery, answerPreCheckoutQuery, inquireTransaction } = require("./bale");
const store = require("./store");
const policies = require("./policies");
const jalali = require("./jalali");
const engine = require("./engine");

// ---------- کیبورد پایین (منوی همیشگی) ----------
const MAIN_KEYBOARD = {
  keyboard: [
    [{ text: "💬 شروع چت" }, { text: "📊 وضعیت" }],
    [{ text: "🏆 دعوت دوستان" }, { text: "💎 پلن‌ها" }],
    [{ text: "🎨 ساخت تصویر" }, { text: "❓ راهنما" }]
  ],
  resize_keyboard: true
};

// ---------- منوی شیشه‌ای (دکمه‌های شیشه‌ای داخل چت) ----------
function glassMenu() {
  return {
    inline_keyboard: [
      [{ text: "💬 شروع چت", callback_data: "start_chat" }, { text: "📊 وضعیت من", callback_data: "my_status" }],
      [{ text: "🏆 دعوت +۳۰ روز رایگان", callback_data: "my_invite" }, { text: "💎 پلن‌ها", callback_data: "show_plans" }],
      [{ text: "🎨 ساخت تصویر", callback_data: "img_help" }, { text: "❓ راهنما", callback_data: "show_help" }]
    ]
  };
}

// ---------- ابزار ----------
function getModel(cfg, user) {
  if (!user || !user.selected_model_id) return cfg.DEFAULT_MODEL;
  return cfg.MODELS.find(m => m.id + "|" + m.provider === user.selected_model_id) || cfg.DEFAULT_MODEL;
}

const fa = (n) => jalali.toPersianDigits(String(n));

// بررسی عضویت در کانال‌های اسپانسر — در «هر» پیام (عضویت باید دائمی باشد)
async function checkMembership(cfg, userId) {
  const channels = await store.getChannels(cfg);
  const notJoined = [];
  for (const ch of channels) {
    try {
      const res = await getChatMember(cfg, ch.id, userId);
      const st = res.ok && res.result ? res.result.status : null;
      if (!(st === "member" || st === "administrator" || st === "creator")) notJoined.push(ch);
    } catch { notJoined.push(ch); }
  }
  return { channels, notJoined };
}

async function sendJoinRequired(cfg, chatId, notJoined) {
  let text = "🔒 *اول عضو کانال‌های حامی ما شو:* \n\n";
  const keyboard = { inline_keyboard: [] };
  for (const ch of notJoined) {
    text += `▫️ ${ch.name}\n`;
    keyboard.inline_keyboard.push([{ text: `📢 عضویت در ${ch.name}`, url: ch.link }]);
  }
  text += "\nبعد از عضویت، دکمه زیر را بزن ✅";
  keyboard.inline_keyboard.push([{ text: "✅ عضو شدم، بررسی کن", callback_data: "verify_join" }]);
  await sendMessage(cfg, chatId, text, keyboard);
}

// ساخت یا خواندن کاربر + اعمال دعوت (هر دعوت موفق = ۳۰ روز نامحدود، انباشته)
async function ensureUser(cfg, chatId, referrerCode) {
  let user = await store.getUser(cfg, chatId);
  if (user) return user;
  user = await store.createUser(cfg, chatId, cfg.DEFAULT_MODEL.id + "|" + cfg.DEFAULT_MODEL.provider);
  if (referrerCode) {
    const inviterId = await store.findByInviteCode(cfg, referrerCode, chatId);
    if (inviterId) {
      const inviter = await store.getUser(cfg, inviterId);
      if (inviter) {
        const until = jalali.computeReferralProUntil(inviter.referral_pro_until, cfg.REFERRAL_PRO_DAYS, Date.now());
        inviter.referral_count = (Number(inviter.referral_count) || 0) + 1;
        inviter.referral_pro_until = until;
        await store.saveUser(cfg, inviter);
        user.referrer_id = inviter.chat_id;
        await store.saveUser(cfg, user);
        await sendMessage(cfg, inviter.chat_id,
          "🎉 *ایول! یک دوست با لینک تو پیوست* 🎉\n\n" +
          `🏆 پاداش: *${fa(cfg.REFERRAL_PRO_DAYS)} روز پیام نامحدود رایگان*\n` +
          `📅 اعتبار تا: *${jalali.formatJalali(until.slice(0, 10))}*\n` +
          `👥 مجموع دعوت‌ها: *${fa(inviter.referral_count)}*\n\n` +
          `💡 هر دعوت = ${fa(cfg.REFERRAL_PRO_DAYS)} روز دیگر! /invite`);
      }
    }
  }
  return user;
}

// اعمال سهمیه: تصمیم ← «ثبت در دیتابیس قبل از پاسخ» (ضدتقلب)
async function enforceQuota(cfg, user, todayStr) {
  const tier = policies.resolveTier(user, todayStr);
  const v = policies.decideQuota({
    tier,
    dailyUsed: user.daily_used,
    lastDate: user.last_date,
    lastMessageTime: user.last_message_time,
    freeDailyLimit: cfg.FREE_DAILY_LIMIT,
    antispamSec: cfg.ANTISPAM_SEC
  }, Date.now(), todayStr);
  if (!v.allowed) return { allowed: false, reason: v.blockReason, tier };

  user.daily_used = v.newDailyUsed;
  user.last_date = todayStr;
  user.last_message_time = Date.now();
  user.total_messages = (Number(user.total_messages) || 0) + 1;
  await store.saveUser(cfg, user); // ⭐ ثبت قبل از پاسخ‌گویی
  return { allowed: true, tier, remaining: v.remaining };
}

// ============================================================
//                       متن‌ها (مختصر و کامل)
// ============================================================

function welcomeText(cfg) {
  return "✨ *به Free_AIBot خوش اومدی!* ✨\n\n" +
    "🤖 من مدل اختصاصی ربات Free_AIBot در بله هستم — هر چی می‌خوای بپرس!\n\n" +
    `🎁 رایگان: *${fa(cfg.FREE_DAILY_LIMIT)} پیام در روز*\n` +
    `🏆 دعوت دوست: *+${fa(cfg.REFERRAL_PRO_DAYS)} روز نامحدود* رایگان\n` +
    `💎 اشتراک: ۳۵,۰۰۰ / ۳۵۰,۰۰۰ تومان (نامحدود + 🎨 تصویر)\n\n` +
    "✍️ *همین حالا اولین سوالت رو بنویس!*";
}

function startChatText() {
  return "🚀 *عالی! من آماده‌ام*\n\n" +
    "✍️ حالا سوالت رو بنویس — مثلاً:\n" +
    "▫️ «یه متن خوش‌آمدگویی برای کانالم بنویس»\n" +
    "▫️ «فرق هوش مصنوعی و یادگیری ماشین چیه؟»\n" +
    "▫️ «یک برنامه ورزشی خانگی ۳ روزه بده»";
}

function helpText(cfg) {
  return "❓ *راهنمای سریع*\n\n" +
    "✍️ *سوالت رو بنویس* — همین!\n\n" +
    `📊 وضعیت — سهمیه و اشتراک\n🏆 دعوت دوستان — +${fa(cfg.REFERRAL_PRO_DAYS)} روز رایگان\n💎 پلن‌ها — خرید اشتراک\n🎨 ساخت تصویر — /img + توضیح (ویژه اشتراک)\n🤖 تغییر حالت پاسخ — /model\n\n` +
    "دکمه‌های پایین همیشه پیش تو هستند 👇";
}

function quotaBlockedText(cfg) {
  return "⛔ *سهمیه امروزت تموم شد!* (" + fa(cfg.FREE_DAILY_LIMIT) + " از " + fa(cfg.FREE_DAILY_LIMIT) + ")\n\n" +
    `🏆 دعوت دوست → *${fa(cfg.REFERRAL_PRO_DAYS)} روز نامحدود رایگان*: /invite\n` +
    "💎 اشتراک ماهانه ۳۵,۰۰۰ / سالانه ۳۵۰,۰۰۰ تومان: /plans\n\n" +
    "⏰ فردا ساعت ۰۰:۰۰ (تهران) ریست می‌شود 🙏";
}

// ============================================================
//                        منوها
// ============================================================

async function showStatus(cfg, chatId, user) {
  const todayStr = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(user, todayStr);
  const todayUsed = String(user.last_date) === todayStr ? (Number(user.daily_used) || 0) : 0;
  const model = getModel(cfg, user);
  let msg = "📊 *وضعیت حساب شما*\n\n";
  if (tier === "premium") {
    msg += "💎 اشتراک: *ویژه (خریداری‌شده)* ✨\n";
    if (user.plan_type) msg += `📦 پلن: ${user.plan_type === "yearly" ? "سالانه 👑" : "ماهانه 💎"}\n`;
    if (user.expiry_date) {
      const daysLeft = jalali.computeNewExpiry("premium", user.expiry_date, 0, Date.now()).daysLeft;
      msg += `📅 اعتبار: ${jalali.formatJalali(user.expiry_date)} (${fa(daysLeft)} روز دیگر)\n`;
    }
    msg += "🎨 تصویر: فعال (/img)\n♾️ پیام: نامحدود";
  } else if (tier === "referral_pro") {
    const until = new Date(user.referral_pro_until);
    const daysLeft = Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86400000));
    msg += "🏆 دسترسی: *پاداش دعوتی (نامحدود)*\n";
    msg += `📅 اعتبار: ${jalali.formatJalali(until.toISOString().slice(0, 10))} (${fa(daysLeft)} روز دیگر)\n`;
    msg += `👥 دعوت‌های موفق: ${fa(user.referral_count || 0)}\n`;
    msg += `💡 بعد از پایان، با دعوت جدید ${fa(cfg.REFERRAL_PRO_DAYS)} روز دیگر بگیر: /invite`;
  } else {
    const remaining = Math.max(0, cfg.FREE_DAILY_LIMIT - todayUsed);
    msg += "🎁 دسترسی: رایگان\n";
    msg += `🤖 حالت: ${model.name}\n`;
    msg += `📨 امروز: ${fa(todayUsed)} از ${fa(cfg.FREE_DAILY_LIMIT)}`;
    if (remaining > 0) {
      msg += ` — *${fa(remaining)} پیام دیگر*`;
      if (remaining === 1) msg += "\n⚠️ آخرین پیام رایگان امروزت!";
    } else msg += " — ⛔ تمام شد";
    msg += `\n⏰ ریست: فردا ۰۰:۰۰ تهران\n`;
    msg += `🏆 دعوت دوست → +${fa(cfg.REFERRAL_PRO_DAYS)} روز رایگان: /invite\n`;
    msg += `👥 دعوت‌های موفق: ${fa(user.referral_count || 0)}\n`;
    msg += "💎 اشتراک (نامحدود + تصویر): /plans";
  }
  await sendMessage(cfg, chatId, msg, MAIN_KEYBOARD);
}

async function showInvite(cfg, chatId, user) {
  const todayStr = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(user, todayStr);
  let msg = "🏆 *لینک دعوت اختصاصی تو*\n\n`https://ble.ir/" + cfg.BOT_USERNAME + "?start=" + user.invite_code + "`\n\n";
  msg += `🎁 هر دعوت موفق = *${fa(cfg.REFERRAL_PRO_DAYS)} روز پیام نامحدود رایگان*\n`;
  if (tier === "referral_pro" && user.referral_pro_until) {
    const until = new Date(user.referral_pro_until);
    const daysLeft = Math.max(0, Math.ceil((until.getTime() - Date.now()) / 86400000));
    msg += `✅ وضعیت تو: نامحدود (${fa(daysLeft)} روز دیگر)\n💡 دعوت جدید روی اعتبار فعلیت *اضافه* می‌شود\n`;
  } else {
    msg += `✨ با اولین دعوت، ${fa(cfg.REFERRAL_PRO_DAYS)} روز نامحدود بگیر!\n`;
  }
  msg += `\n👥 مجموع دعوت‌های موفق: *${fa(user.referral_count || 0)}*\n\n📡 تو گروه‌ها و استوریت به اشتراک بذار!`;
  await sendMessage(cfg, chatId, msg, MAIN_KEYBOARD);
}

async function showPlans(cfg, chatId, user) {
  const todayStr = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(user, todayStr);
  let text = "💎 *پلن‌ها*\n\n" +
    `🎁 رایگان: ${fa(cfg.FREE_DAILY_LIMIT)} پیام در روز\n` +
    `🏆 دعوتی: ${fa(cfg.REFERRAL_PRO_DAYS)} روز نامحدود (رایگان): /invite\n\n` +
    `💎 *ماهانه ${cfg.PLANS.monthly.priceToman.toLocaleString("en-US")} تومان* — ۳۰ روز نامحدود\n` +
    `👑 *سالانه ${cfg.PLANS.yearly.priceToman.toLocaleString("en-US")} تومان* — ۳۶۵ روز نامحدود\n\n` +
    "✨ مزایای اشتراک:\n▫️ پیام نامحدود\n▫️ پاسخ‌های مفصل‌تر\n▫️ 🎨 ساخت تصویر (/img)";
  if (tier === "premium" && user.expiry_date) {
    text = "💎 *اشتراک فعلی تو فعال است*\n📅 اعتبار: " + jalali.formatJalali(user.expiry_date) +
      "\n(خرید جدید روی اعتبار فعلی *اضافه* می‌شود)\n\n" + text;
  }
  const keyboard = {
    inline_keyboard: [
      [{ text: `💎 ماهانه — ${cfg.PLANS.monthly.priceToman.toLocaleString("en-US")} ت`, callback_data: "buy_plan:monthly" }],
      [{ text: `👑 سالانه — ${cfg.PLANS.yearly.priceToman.toLocaleString("en-US")} ت`, callback_data: "buy_plan:yearly" }],
      [{ text: "🏆 ۳۰ روز رایگان با دعوت دوست", callback_data: "my_invite" }]
    ]
  };
  await sendMessage(cfg, chatId, text, keyboard);
}

async function showModelMenu(cfg, chatId, user) {
  const current = getModel(cfg, user);
  const keyboard = {
    inline_keyboard: cfg.MODELS.map(m => ([{
      text: (m.id === current.id && m.provider === current.provider ? "✅ " : "🔄 ") + m.name,
      callback_data: `set_model:${m.id}:${m.provider}`
    }]))
  };
  await sendMessage(cfg, chatId,
    "🤖 *انتخاب حالت پاسخ‌گویی*\n\nحالت فعلی: *" + current.name + "*\n\n" +
    "پاسخ همیشه با موتور اختصاصی Free_AIBot ارائه می‌شود؛ حالت انتخابی فقط سبک و سرعت پاسخ را عوض می‌کند.\n\n" +
    "💡 اگر حالتی موقتاً در دسترس نباشد، خودکار به حالت پشتیبان سوئیچ می‌شود.", keyboard);
}

// ============================================================
//                        پرداخت
// ============================================================
async function handlePreCheckout(cfg, q) {
  const plan = policies.parsePlanFromPayload(q.invoice_payload, cfg.PLANS);
  const amountOk = plan && (!q.total_amount || q.total_amount === plan.priceRial);
  if (!plan || !amountOk) {
    console.error("[payment] فاکتور نامعتبر:", JSON.stringify(q).slice(0, 200));
    return answerPreCheckoutQuery(cfg, q.id, false, "فاکتور نامعتبر یا منقضی است. دوباره از /plans اقدام کنید.");
  }
  return answerPreCheckoutQuery(cfg, q.id, true);
}

async function handleSuccessfulPayment(cfg, message) {
  const sp = message.successful_payment;
  const userId = String(message.from.id);
  let plan = policies.parsePlanFromPayload(sp.invoice_payload, cfg.PLANS) || policies.planByAmount(sp.total_amount, cfg.PLANS);
  if (!plan) {
    console.error("[payment] پلن ناشناخته:", JSON.stringify(sp).slice(0, 200));
    await sendMessage(cfg, cfg.ADMIN_CHAT_ID, `⚠️ پرداخت با payload ناشناخته:\nکاربر: ${userId}\nPayload: ${sp.invoice_payload}\nمبلغ: ${sp.total_amount} ریال`);
    plan = cfg.PLANS.monthly; // جلوگیری از ضرر کاربر
  }
  const user = await ensureUser(cfg, userId);
  const result = jalali.computeNewExpiry(user.subscription, user.expiry_date, plan.days, Date.now());
  user.subscription = "premium";
  user.expiry_date = result.expiryStr;
  user.plan_type = plan.id;
  await store.saveUser(cfg, user);
  await store.addPayment(cfg, {
    chat_id: userId, amount_rial: sp.total_amount, status: "success",
    invoice_payload: sp.invoice_payload, plan: plan.id, date: new Date().toISOString(),
    charge_id: sp.provider_payment_charge_id || sp.telegram_payment_charge_id || ""
  });
  inquireTransaction(cfg, sp.provider_payment_charge_id || sp.telegram_payment_charge_id);
  await sendMessage(cfg, userId,
    "🎉 *تبریک! اشتراک تو فعال شد* 🎉\n\n" +
    `📦 ${plan.title}\n` +
    `📅 اعتبار: تا ${jalali.formatJalali(result.expiryStr)} (${fa(result.daysLeft)} روز)\n\n` +
    "✨ از الان:\n▫️ پیام نامحدود\n▫️ پاسخ مفصل‌تر\n▫️ 🎨 ساخت تصویر: /img + توضیح\n\n🚀 سوالت رو بپرس!", MAIN_KEYBOARD);
}

// ============================================================
//            ساخت تصویر (فقط اشتراک خریداری‌شده)
// ============================================================
async function sendImageHelp(cfg, chatId, user) {
  const todayStr = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(user, todayStr);
  if (tier !== "premium") {
    await sendMessage(cfg, chatId,
      "🎨 *ساخت تصویر با هوش مصنوعی*\n\nاین قابلیت ویژه اشتراک‌های *خریداری‌شده* است.\n\n" +
      `💎 ماهانه: ${cfg.PLANS.monthly.priceToman.toLocaleString("en-US")} تومان\n` +
      `👑 سالانه: ${cfg.PLANS.yearly.priceToman.toLocaleString("en-US")} تومان\n\n` +
      `📌 خرید: /plans\n💡 یا با دعوت دوست، ${fa(cfg.REFERRAL_PRO_DAYS)} روز نامحدود رایگان بگیر: /invite`, MAIN_KEYBOARD);
    return;
  }
  await sendMessage(cfg, chatId,
    "🎨 *ساخت تصویر*\n\n`/img توضیح تصویر`\n\nمثال:\n`/img یک گربه فضانورد روی ماه، سبک کارتونی`", MAIN_KEYBOARD);
}

async function handleImageCommand(cfg, chatId, user, text) {
  const todayStr = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(user, todayStr);
  if (tier !== "premium") { await sendImageHelp(cfg, chatId, user); return; }
  const prompt = text.startsWith("/img ") ? text.substring(5).trim() : "";
  if (!prompt) { await sendImageHelp(cfg, chatId, user); return; }
  if (prompt.length > 500) { await sendMessage(cfg, chatId, "⚠️ توضیح تصویر خیلی طولانی است (حداکثر ۵۰۰ حرف).", MAIN_KEYBOARD); return; }
  await sendMessage(cfg, chatId, "🎨 *در حال ساخت تصویر...*\n⏳ حدود ۱۰ تا ۶۰ ثانیه", MAIN_KEYBOARD);

  // زنجیره تعویض خودکار: z.ai (glm-image) → Gemini Nano Banana → سرویس رایگان Flux
  const img = await engine.generateImageSmart(cfg, prompt);

  // ۱) خروجی base64 (Gemini) → آپلود مستقیم به بله
  if (img.base64) {
    const res = await sendPhotoBlob(cfg, chatId, img.base64, "🎨 " + prompt);
    if (res.ok) return;
    console.error("[image] ارسال base64 ناموفق:", JSON.stringify(res).slice(0, 150));
  }

  // ۲) خروجی URL (z.ai) → ارسال با لینک + تلاش مجدد با سرویس رایگان
  const candidates = [];
  if (img.url) candidates.push(img.url);
  for (let attempt = 0; attempt < 2; attempt++) {
    candidates.push(engine.generateImageUrl(cfg, prompt, Math.floor(Math.random() * 1000000)));
  }
  for (const url of candidates) {
    const res = await sendPhoto(cfg, chatId, url, "🎨 " + prompt);
    if (res.ok) return;
    console.error("[image] ارسال ناموفق:", JSON.stringify(res).slice(0, 150));
    await new Promise(r => setTimeout(r, 6000)); // سرویس رایگان: حداقل فاصله بین درخواست‌ها
  }
  await sendMessage(cfg, chatId, "❌ *ساخت تصویر موفق نبود*\nسرویس الان شلوغه؛ چند لحظه بعد دوباره امتحان کن 🙏", MAIN_KEYBOARD);
}

// ============================================================
//                     پنل مدیریت (کامل)
// ============================================================
function isAdmin(cfg, chatId) { return String(chatId) === String(cfg.ADMIN_CHAT_ID); }

async function showAdminPanel(cfg, chatId) {
  const engines = Object.keys(cfg.PROVIDER_KEYS).filter(p => cfg.PROVIDER_KEYS[p].length);
  const text = "🛠 *پنل مدیریت* (قفل: رمز سکرت ✅)\n\n" +
    "📥 *ارسال پیام:*\n" +
    "`/broadcast متن` → همه کاربران\n" +
    "`/sendn 20 متن` → ۲۰ کاربر اول\n" +
    "`/sendlast 20 متن` → ۲۰ کاربر جدید\n" +
    "`/send شناسه متن` → یک کاربر خاص\n" +
    "`/broadcastphoto لینک | متن` → عکس به همه\n" +
    "`/sendphoto شناسه لینک | متن` → عکس به یک کاربر\n\n" +
    "🔧 *ابزارها:*\n" +
    "`/user شناسه` → جزئیات کاربر\n" +
    "`/grant شناسه monthly|yearly|30` → اعطای اشتراک\n" +
    "`/reset شناسه` → ریست سهمیه امروز کاربر\n" +
    "`/top` → برترین دعوت‌کنندگان\n" +
    "`/stats` → آمار کامل\n\n" +
    "🗄 *دیتابیس و کانال‌ها:*\n" +
    "`/dbping` → سلامت دیتابیس\n" +
    "`/dbrepair` → تعمیر سلول‌های تاریخ (شمارنده)\n" +
    "`/addchannel @id نام لینک` / `/delchannel @id`\n\n" +
    `⚙️ موتورهای فعال: ${fa(engines.length)} (${engines.map(e => fa(cfg.PROVIDER_KEYS[e].length) + " کلید").join(" + ")})`;
  const keyboard = {
    inline_keyboard: [
      [{ text: "📈 آمار کلی", callback_data: "admin_stats" }, { text: "🏆 برترین دعوت‌ها", callback_data: "admin_top" }],
      [{ text: "🗄 سلامت دیتابیس", callback_data: "admin_dbping" }, { text: "🧪 تست پیام به خودم", callback_data: "admin_testmsg" }]
    ]
  };
  await sendMessage(cfg, chatId, text, keyboard);
}

async function handleStats(cfg, chatId) {
  const users = await store.allUsers(cfg);
  let paid = 0, referralPro = 0, free = 0, totalMessages = 0, newToday = 0, msgsToday = 0;
  const todayStr = jalali.tehranDateStr(Date.now());
  for (const u of users) {
    totalMessages += Number(u.total_messages) || 0;
    const tier = policies.resolveTier(u, todayStr);
    if (tier === "premium") paid++;
    else if (tier === "referral_pro") referralPro++;
    else free++;
    if (String(u.last_date) === todayStr) msgsToday += Number(u.daily_used) || 0;
    if (String(u.created_at || "").slice(0, 10) === new Date().toISOString().slice(0, 10)) newToday++;
  }
  let msg = "📈 *آمار ربات* — " + jalali.formatJalali(todayStr) + "\n\n" +
    `👥 کل کاربران: *${fa(users.length)}*\n` +
    `💎 اشتراک خریداری‌شده: *${fa(paid)}*\n` +
    `🏆 دسترسی دعوتی: *${fa(referralPro)}*\n` +
    `🎁 رایگان: *${fa(free)}*\n` +
    `🆕 امروز: *${fa(newToday)}*\n` +
    `📨 پیام‌های امروز: *${fa(msgsToday)}*\n` +
    `📨 مجموع پیام‌ها: *${fa(totalMessages)}*`;
  const payments = await store.allPayments(cfg);
  if (payments.length) {
    const sum = payments.reduce((a, p) => a + (Number(p.amount_rial) || 0), 0);
    const monthly = payments.filter(p => p.plan === "monthly").length;
    const yearly = payments.filter(p => p.plan === "yearly").length;
    msg += `\n\n💰 *پرداخت‌ها:*\n🧾 موفق: *${fa(payments.length)}*\n💎 ماهانه: *${fa(monthly)}* | 👑 سالانه: *${fa(yearly)}*\n💵 مجموع: *${fa((sum / 10).toLocaleString("en-US"))} تومان*`;
  }
  await sendMessage(cfg, chatId, msg, MAIN_KEYBOARD);
}

// ارسال هدفمند: N کاربر اول (/sendn) یا N کاربر آخر (/sendlast)
async function handleSendN(cfg, chatId, text, mode) {
  const parts = text.split(" ");
  const n = parseInt(parts[1], 10);
  const body = text.split(" ").slice(2).join(" ").trim();
  if (!n || n < 1 || !body) {
    await sendMessage(cfg, chatId, "📤 *راهنما:* `" + (mode === "last" ? "/sendlast" : "/sendn") + " تعداد متن پیام`\nمثال: `/sendn 20 خبر مهم ربات`");
    return;
  }
  const all = await store.allUserIds(cfg);
  const ids = (mode === "last" ? all.slice(-n) : all.slice(0, n)).map(String);
  await sendMessage(cfg, chatId, `⏳ *ارسال به ${fa(ids.length)} کاربر...*`);
  let ok = 0, fail = 0;
  for (const id of ids) {
    try {
      const res = await sendMessage(cfg, id, body);
      if (res && res.ok) ok++; else fail++;
    } catch { fail++; }
    await new Promise(r => setTimeout(r, 50));
  }
  await sendMessage(cfg, chatId, `📤 *ارسال هدفمند تمام شد*\n👥 گیرندگان: ${fa(ids.length)}\n✅ موفق: ${fa(ok)} | ❌ ناموفق: ${fa(fail)}`);
}

// برترین دعوت‌کنندگان: /top
async function handleTop(cfg, chatId) {
  const users = await store.allUsers(cfg);
  const top = users.filter(u => Number(u.referral_count) > 0)
    .sort((a, b) => Number(b.referral_count) - Number(a.referral_count))
    .slice(0, 10);
  if (!top.length) { await sendMessage(cfg, chatId, "🏆 هنوز دعوت موفقی ثبت نشده است."); return; }
  let msg = "🏆 *برترین دعوت‌کنندگان*\n\n";
  const medals = ["🥇", "🥈", "🥉"];
  top.forEach((u, i) => {
    msg += `${medals[i] || fa(i + 1) + "."} \`${u.chat_id}\` — *${fa(u.referral_count)}* دعوت\n`;
  });
  await sendMessage(cfg, chatId, msg, MAIN_KEYBOARD);
}

// سلامت دیتابیس: /dbping
async function handleDbPing(cfg, chatId) {
  try {
    const r = await store.ping(cfg);
    const sheets = r.sheets ? Object.keys(r.sheets).map(k => `${k}: ${fa(Math.max(0, r.sheets[k]))}`).join(" | ") : "—";
    await sendMessage(cfg, chatId,
      `🗄 *سلامت دیتابیس* ✅\n\n⏱ پاسخ: ${fa(r.ms)} میلی‌ثانیه\n📅 امروز (تهران): ${r.today}\n🕒 منطقه فایل: ${r.timezone}\n📊 شیت‌ها — ${sheets}` +
      (r.missingSheets && r.missingSheets.length ? "\n⚠️ ناموجود: " + r.missingSheets.join(", ") : ""), MAIN_KEYBOARD);
  } catch (e) {
    await sendMessage(cfg, chatId, "❌ *دیتابیس پاسخ نمی‌دهد!*\n" + String(e && e.message || e).slice(0, 150), MAIN_KEYBOARD);
  }
}

// تعمیر سلول‌های تاریخ شیت: /dbrepair
async function handleDbRepair(cfg, chatId) {
  try {
    const repaired = await store.repairDates(cfg);
    await sendMessage(cfg, chatId,
      repaired > 0
        ? `🔧 *${fa(repaired)} سلول تاریخ‌شده تعمیر شد* — شمارنده و روزشمار سالم شدند.`
        : "✅ هیچ سلول تاریخ‌شده‌ای نبود — داده‌ها سالم‌اند.", MAIN_KEYBOARD);
  } catch (e) {
    await sendMessage(cfg, chatId, "❌ تعمیر ناموفق: " + String(e && e.message || e).slice(0, 150), MAIN_KEYBOARD);
  }
}

async function handleBroadcast(cfg, chatId, text) {
  const body = text.startsWith("/broadcast ") ? text.substring("/broadcast ".length).trim() : "";
  if (!body) { await sendMessage(cfg, chatId, "📤 *راهنما:* `/broadcast متن پیام`"); return; }
  await sendMessage(cfg, chatId, "⏳ *در حال ارسال گروهی...*");
  const ids = await store.allUserIds(cfg);
  let ok = 0, fail = 0;
  for (const id of ids) {
    try {
      const res = await sendMessage(cfg, String(id), body);
      if (res && res.ok) ok++; else fail++;
    } catch { fail++; }
    await new Promise(r => setTimeout(r, 50));
  }
  await sendMessage(cfg, chatId, `📤 *ارسال گروهی تمام شد*\n✅ موفق: ${fa(ok)}\n❌ ناموفق: ${fa(fail)}`);
}

// ارسال به یک کاربر خاص: /send <شناسه> <متن>
async function handleSend(cfg, chatId, text) {
  const parts = text.split(" ");
  const targetId = parts[1];
  const body = text.split(" ").slice(2).join(" ").trim();
  if (!targetId || !body) { await sendMessage(cfg, chatId, "📤 *راهنما:* `/send شناسه کاربر متن پیام`"); return; }
  const res = await sendMessage(cfg, String(targetId), body);
  await sendMessage(cfg, chatId, res && res.ok
    ? `✅ پیام به \`${targetId}\` ارسال شد.`
    : `❌ ارسال ناموفق: ${res && res.description ? res.description : "خطای نامشخص"}`);
}

// عکس با لینک مستقیم به همه: /broadcastphoto <url> | <caption>
async function handleBroadcastPhoto(cfg, chatId, text) {
  const rest = text.replace(/^\/broadcastphoto\s*/, "").trim();
  const [url, caption] = rest.split("|").map(s => s.trim());
  if (!url || !caption) { await sendMessage(cfg, chatId, "🖼 *راهنما:* `/broadcastphoto لینک عکس | متن زیر عکس`"); return; }
  const ids = await store.allUserIds(cfg);
  let ok = 0, fail = 0;
  for (const id of ids) {
    try {
      const res = await sendPhoto(cfg, String(id), url, caption);
      if (res && res.ok) ok++; else fail++;
    } catch { fail++; }
    await new Promise(r => setTimeout(r, 50));
  }
  await sendMessage(cfg, chatId, `🖼 *ارسال عکس گروهی تمام شد*\n✅ موفق: ${fa(ok)} | ❌ ناموفق: ${fa(fail)}`);
}

// عکس با لینک مستقیم به یک کاربر: /sendphoto <شناسه> <url> | <caption>
async function handleSendPhoto(cfg, chatId, text) {
  const rest = text.replace(/^\/sendphoto\s*/, "").trim();
  const spaceIdx = rest.indexOf(" ");
  const targetId = spaceIdx > 0 ? rest.substring(0, spaceIdx).trim() : "";
  const after = spaceIdx > 0 ? rest.substring(spaceIdx + 1).trim() : "";
  const [url, caption] = after.split("|").map(s => s.trim());
  if (!targetId || !url || !caption) { await sendMessage(cfg, chatId, "🖼 *راهنما:* `/sendphoto شناسه کاربر لینک عکس | متن`"); return; }
  const res = await sendPhoto(cfg, String(targetId), url, caption);
  await sendMessage(cfg, chatId, res && res.ok ? `✅ عکس به \`${targetId}\` ارسال شد.` : "❌ ارسال عکس ناموفق بود.");
}

// جزئیات یک کاربر: /user <شناسه>
async function handleUserInfo(cfg, chatId, text) {
  const targetId = text.split(" ")[1];
  if (!targetId) { await sendMessage(cfg, chatId, "🔍 *راهنما:* `/user شناسه کاربر`"); return; }
  const u = await store.getUser(cfg, targetId);
  if (!u) { await sendMessage(cfg, chatId, `❌ کاربر \`${targetId}\` یافت نشد.`); return; }
  const todayStr = jalali.tehranDateStr(Date.now());
  const tier = policies.resolveTier(u, todayStr);
  const todayUsed = String(u.last_date) === todayStr ? u.daily_used : 0;
  await sendMessage(cfg, chatId,
    `👤 *کاربر:* \`${u.chat_id}\`\n\n` +
    `▫️ سطح: *${tier === "premium" ? "پرو خریداری‌شده" : tier === "referral_pro" ? "پرو دعوتی" : "رایگان"}*\n` +
    `▫️ اشتراک: ${u.subscription} | پلن: ${u.plan_type || "—"}\n` +
    `▫️ انقضا: ${u.expiry_date ? jalali.formatJalali(u.expiry_date) + " (" + u.expiry_date + ")" : "—"}\n` +
    `▫️ پاداش دعوتی تا: ${u.referral_pro_until ? jalali.formatJalali(u.referral_pro_until.slice(0, 10)) : "—"}\n` +
    `▫️ امروز: ${fa(todayUsed)} از ${fa(cfg.FREE_DAILY_LIMIT)} | کل پیام‌ها: ${fa(u.total_messages || 0)}\n` +
    `▫️ دعوت‌های موفق: ${fa(u.referral_count || 0)}\n` +
    `▫️ عضویت: ${u.created_at ? jalali.formatJalali(u.created_at.slice(0, 10)) : "—"}`);
}

// اعطای دستی اشتراک: /grant <شناسه> <monthly|yearly|30>
async function handleGrant(cfg, chatId, text) {
  const parts = text.split(" ").filter(Boolean);
  const targetId = parts[1];
  const planKey = (parts[2] || "").toLowerCase();
  if (!targetId || !["monthly", "yearly", "30"].includes(planKey)) {
    await sendMessage(cfg, chatId, "👑 *راهنما:* `/grant شناسه کاربر monthly` یا `yearly` یا `30` (۳۰ روز پاداش دعوتی)");
    return;
  }
  const u = await store.getUser(cfg, targetId);
  if (!u) { await sendMessage(cfg, chatId, `❌ کاربر \`${targetId}\` یافت نشد.`); return; }
  let msgToUser;
  if (planKey === "30") {
    u.referral_pro_until = jalali.computeReferralProUntil(u.referral_pro_until, 30, Date.now());
    u.referral_count = (Number(u.referral_count) || 0) + 1;
    msgToUser = `🎁 *۳۰ روز پیام نامحدود* به حساب شما اضافه شد!\n📅 تا ${jalali.formatJalali(u.referral_pro_until.slice(0, 10))}`;
  } else {
    const plan = cfg.PLANS[planKey];
    const result = jalali.computeNewExpiry(u.subscription, u.expiry_date, plan.days, Date.now());
    u.subscription = "premium";
    u.expiry_date = result.expiryStr;
    u.plan_type = plan.id;
    msgToUser = `👑 *اشتراک ${planKey === "yearly" ? "سالانه" : "ماهانه"}* برای شما فعال شد!\n📅 تا ${jalali.formatJalali(result.expiryStr)}`;
  }
  await store.saveUser(cfg, u);
  await sendMessage(cfg, String(targetId), msgToUser + "\n\n🚀 سوالت رو بپرس!", MAIN_KEYBOARD);
  await sendMessage(cfg, chatId, `✅ اعطا شد به \`${targetId}\` (${planKey})`);
}

// ریست سهمیه امروز کاربر: /reset <شناسه>
async function handleResetQuota(cfg, chatId, text) {
  const targetId = text.split(" ")[1];
  if (!targetId) { await sendMessage(cfg, chatId, "♻️ *راهنما:* `/reset شناسه کاربر`"); return; }
  const u = await store.getUser(cfg, targetId);
  if (!u) { await sendMessage(cfg, chatId, `❌ کاربر \`${targetId}\` یافت نشد.`); return; }
  u.daily_used = 0;
  u.last_date = jalali.tehranDateStr(Date.now());
  await store.saveUser(cfg, u);
  await sendMessage(cfg, String(targetId), "♻️ *سهمیه پیام‌های امروز شما ریست شد!*\n🚀 دوباره می‌توانی سوال بپرسی.", MAIN_KEYBOARD);
  await sendMessage(cfg, chatId, `✅ سهمیه \`${targetId}\` ریست شد.`);
}

// /addchannel <chatId> <نام> <لینک>  |  /delchannel <chatId>
async function handleChannelAdmin(cfg, chatId, text) {
  const parts = text.split(" ").filter(Boolean);
  if (text.startsWith("/addchannel")) {
    if (parts.length < 4) { await sendMessage(cfg, chatId, "📢 *راهنما:* `/addchannel @channel کانال حامی https://ble.ir/join/...`"); return; }
    const channels = await store.getChannels(cfg);
    channels.push({ id: parts[1], name: parts.slice(2, -1).join(" "), link: parts[parts.length - 1] });
    await store.setChannels(cfg, channels);
    await sendMessage(cfg, chatId, `✅ کانال «${parts.slice(2, -1).join(" ")}» اضافه شد (مجموع: ${fa(channels.length)}).`);
  } else if (text.startsWith("/delchannel")) {
    if (parts.length < 2) { await sendMessage(cfg, chatId, "📢 *راهنما:* `/delchannel @channel`"); return; }
    let channels = await store.getChannels(cfg);
    const before = channels.length;
    channels = channels.filter(ch => String(ch.id) !== parts[1]);
    await store.setChannels(cfg, channels);
    await sendMessage(cfg, chatId, before === channels.length ? "⚠️ کانالی حذف نشد (یافت نشد)." : `✅ کانال حذف شد (مجموع: ${fa(channels.length)}).`);
  }
}

// ============================================================
//                    پردازش پیام
// ============================================================
async function handleMessage(cfg, message) {
  if (!message || !message.from || message.from.is_bot) return;
  if (message.successful_payment) return; // جداگانه پردازش می‌شود

  const chatId = String(message.chat.id);
  const text = message.text ? message.text.trim() : "";
  const userId = message.from.id;

  // ① اسپانسر: همیشه چک — بعد از هر دستور و هر پیام (عضویت باید دائمی باشد)
  const { notJoined } = await checkMembership(cfg, userId);
  if (notJoined.length > 0) { await sendJoinRequired(cfg, chatId, notJoined); return; }

  // ② دکمه‌های کیبورد پایین (متن دکمه = پیام)
  const btn = text.replace(/^[\u200c\s]+/, "").trim();
  const isAdminUser = isAdmin(cfg, userId);
  let handled =
    await (async () => {
      switch (btn) {
        case "💬 شروع چت":
        case "شروع چت":
          await sendMessage(cfg, chatId, startChatText(), MAIN_KEYBOARD);
          return true;
        case "📊 وضعیت":
        case "وضعیت": {
          const u = await ensureUser(cfg, chatId);
          await showStatus(cfg, chatId, u);
          return true;
        }
        case "🏆 دعوت دوستان":
        case "دعوت دوستان": {
          const u = await ensureUser(cfg, chatId);
          await showInvite(cfg, chatId, u);
          return true;
        }
        case "💎 پلن‌ها":
        case "پلن‌ها": {
          const u = await ensureUser(cfg, chatId);
          await showPlans(cfg, chatId, u);
          return true;
        }
        case "🎨 ساخت تصویر":
        case "ساخت تصویر": {
          const u = await ensureUser(cfg, chatId);
          await sendImageHelp(cfg, chatId, u);
          return true;
        }
        case "❓ راهنما":
        case "راهنما":
          await sendMessage(cfg, chatId, helpText(cfg), MAIN_KEYBOARD);
          return true;
        default:
          return false;
      }
    })();
  if (handled) return;

  // ③ دستورات
  if (text === "/start" || text.startsWith("/start ")) {
    const referrerCode = text.includes(" ") ? text.split(" ")[1].trim() : "";
    const existing = await store.getUser(cfg, chatId);
    if (!existing) await ensureUser(cfg, chatId, referrerCode);
    await sendMessage(cfg, chatId, welcomeText(cfg), MAIN_KEYBOARD);
    await sendMessage(cfg, chatId, "🗂 *منوی اصلی*\nاز دکمه‌های زیر یا کیبورد پایین استفاده کن 👇", glassMenu());
    return;
  }
  if (text === "/help") { await sendMessage(cfg, chatId, helpText(cfg), MAIN_KEYBOARD); return; }
  if (text === "/status") { const u = await ensureUser(cfg, chatId); await showStatus(cfg, chatId, u); return; }
  if (text === "/invite") { const u = await ensureUser(cfg, chatId); await showInvite(cfg, chatId, u); return; }
  if (text === "/model") { const u = await ensureUser(cfg, chatId); await showModelMenu(cfg, chatId, u); return; }
  if (text === "/buy" || text === "/plans") { const u = await ensureUser(cfg, chatId); await showPlans(cfg, chatId, u); return; }
  if (text === "/channels") {
    const channels = await store.getChannels(cfg);
    if (!channels.length) { await sendMessage(cfg, chatId, "❌ فعلاً کانال حامی‌ای تعریف نشده است."); return; }
    let t = "🌟 *کانال‌های حامی ما*\n\n";
    const keyboard = { inline_keyboard: [] };
    for (const ch of channels) { t += `▫️ ${ch.name}\n`; keyboard.inline_keyboard.push([{ text: `📢 عضویت در ${ch.name}`, url: ch.link }]); }
    t += "\n🔒 برای استفاده از ربات باید عضو بمانید.";
    await sendMessage(cfg, chatId, t, keyboard);
    return;
  }
  if (text.startsWith("/img")) { const u = await ensureUser(cfg, chatId); await handleImageCommand(cfg, chatId, u, text); return; }

  // ④ دستورات مدیر
  if (text === "/panel" || text === "/admin" || text.startsWith("/panel ") || text.startsWith("/admin ")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    // 🔐 قفل رمز: پنل فقط با رمز سکرت (متغیر ADMIN_PANEL_SECRET در Vercel) باز می‌شود
    const pass = text.split(" ")[1] || "";
    if (!cfg.ADMIN_PANEL_SECRET) {
      await sendMessage(cfg, chatId, "⚠️ *رمز پنل تنظیم نشده است.*\nابتدا متغیر `ADMIN_PANEL_SECRET` را در Vercel تنظیم و دوباره Deploy کنید.");
      return;
    }
    if (pass !== cfg.ADMIN_PANEL_SECRET) {
      await sendMessage(cfg, chatId, "🔐 *پنل قفل است.*\nرمز را بفرست: `/panel رمز`");
      return;
    }
    await showAdminPanel(cfg, chatId); return;
  }
  if (text === "/stats") {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleStats(cfg, chatId); return;
  }
  if (text === "/top") {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleTop(cfg, chatId); return;
  }
  if (text === "/dbping") {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleDbPing(cfg, chatId); return;
  }
  if (text === "/dbrepair") {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleDbRepair(cfg, chatId); return;
  }
  if (text.startsWith("/broadcastphoto")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleBroadcastPhoto(cfg, chatId, text); return;
  }
  if (text.startsWith("/broadcast")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleBroadcast(cfg, chatId, text); return;
  }
  if (text.startsWith("/sendn ")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleSendN(cfg, chatId, text, "first"); return;
  }
  if (text.startsWith("/sendlast ")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleSendN(cfg, chatId, text, "last"); return;
  }
  if (text.startsWith("/sendphoto")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleSendPhoto(cfg, chatId, text); return;
  }
  if (text.startsWith("/send")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleSend(cfg, chatId, text); return;
  }
  if (text.startsWith("/user")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleUserInfo(cfg, chatId, text); return;
  }
  if (text.startsWith("/grant")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleGrant(cfg, chatId, text); return;
  }
  if (text.startsWith("/reset")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleResetQuota(cfg, chatId, text); return;
  }
  if (text.startsWith("/addchannel") || text.startsWith("/delchannel")) {
    if (!isAdminUser) { await sendMessage(cfg, chatId, "⛔ فقط برای مدیر."); return; }
    await handleChannelAdmin(cfg, chatId, text); return;
  }

  if (text === "") { await sendMessage(cfg, chatId, "❓ *یک متن معتبر بفرست.*", MAIN_KEYBOARD); return; }

  // ⑤ سهمیه (ضدتقلب: قبل از پاسخ در دیتابیس ثبت می‌شود)
  const user = await ensureUser(cfg, chatId);
  const todayStr = jalali.tehranDateStr(Date.now());
  const q = await enforceQuota(cfg, user, todayStr);
  if (!q.allowed) {
    if (q.reason === "antispam") {
      await sendMessage(cfg, chatId, "⏳ *کمی صبر کن!* فاصله دو پیام حداقل " + fa(cfg.ANTISPAM_SEC) + " ثانیه است.", MAIN_KEYBOARD);
    } else {
      await sendMessage(cfg, chatId, quotaBlockedText(cfg), MAIN_KEYBOARD);
    }
    return;
  }

  // ⑥ پاسخ با موتور اختصاصی (چند-ارائه‌دهنده با تعویض خودکار)
  const model = getModel(cfg, user);
  let answer = await engine.askAI(cfg, text, chatId, q.tier, model);
  if (!answer) {
    // شکست همه موتورها → سهمیه این پیام به کاربر برگردانده می‌شود
    user.daily_used = Math.max(0, Number(user.daily_used) - 1);
    user.total_messages = Math.max(0, Number(user.total_messages) - 1);
    await store.saveUser(cfg, user);
    // پیام شفاف: علت را هم بگو (کلید نیست یا همه مسیرها قطع شدند)
    const noKeys = !Object.values(cfg.PROVIDER_KEYS).some(keys => (keys || []).some(k => k && k !== "__NO_KEY__"));
    await sendMessage(cfg, chatId,
      (noKeys
        ? "⚠️ *موتور پاسخ‌گویی هنوز فعال نشده است.*\nکلید API تنظیم نشده — مدیر باید `ZAI_API_KEYS` را در Vercel تنظیم و Redeploy کند."
        : "⚠️ *موتور پاسخ‌گویی موقتاً در دسترس نیست.*") +
      "\n♻️ سهمیه این پیام به شما *برگشت داده شد*.\n" +
      "لطفاً چند لحظه بعد دوباره امتحان کن 🙏", MAIN_KEYBOARD);
    return;
  }
  if (q.tier === "free" && q.remaining === 1) {
    answer += `\n\n🎁 فقط *۱ پیام رایگان دیگر* برای امروز داری! دوستت رو دعوت کن و ${fa(cfg.REFERRAL_PRO_DAYS)} روز نامحدود بگیر: /invite`;
  } else if (q.tier === "free" && q.remaining === 0) {
    answer += "\n\n🎁 این *آخرین پیام رایگان امروزت* بود! برای ادامه: /invite (رایگان) یا /plans";
  }
  await sendMessage(cfg, chatId, answer, MAIN_KEYBOARD);
}

// ============================================================
//                    دکمه‌ها (Callback)
// ============================================================
async function handleCallback(cfg, callbackQuery) {
  const chatId = String(callbackQuery.from.id);
  const data = callbackQuery.data || "";
  const messageId = callbackQuery.message ? callbackQuery.message.message_id : null;

  if (data === "start_chat") {
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    await sendMessage(cfg, chatId, startChatText(), MAIN_KEYBOARD);
  } else if (data === "my_status") {
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    const u = await ensureUser(cfg, chatId);
    await showStatus(cfg, chatId, u);
  } else if (data === "my_invite") {
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    const u = await ensureUser(cfg, chatId);
    await showInvite(cfg, chatId, u);
  } else if (data === "show_plans") {
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    const u = await ensureUser(cfg, chatId);
    await showPlans(cfg, chatId, u);
  } else if (data === "img_help") {
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    const u = await ensureUser(cfg, chatId);
    await sendImageHelp(cfg, chatId, u);
  } else if (data === "show_help") {
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    await sendMessage(cfg, chatId, helpText(cfg), MAIN_KEYBOARD);
  } else if (data === "admin_stats") {
    if (isAdmin(cfg, chatId)) await handleStats(cfg, chatId);
  } else if (data === "admin_top") {
    if (isAdmin(cfg, chatId)) await handleTop(cfg, chatId);
  } else if (data === "admin_dbping") {
    if (isAdmin(cfg, chatId)) await handleDbPing(cfg, chatId);
  } else if (data === "admin_testmsg") {
    if (isAdmin(cfg, chatId)) await sendMessage(cfg, chatId, "🧪 *این یک پیام آزمایشی است.* سیستم ارسال سالم است.", MAIN_KEYBOARD);
  } else if (data.startsWith("set_model:")) {
    const parts = data.split(":");
    if (parts.length === 3) {
      const model = cfg.MODELS.find(m => m.id === parts[1] && m.provider === parts[2]);
      if (model) {
        const u = await ensureUser(cfg, chatId);
        u.selected_model_id = model.id + "|" + model.provider;
        await store.saveUser(cfg, u);
        await sendMessage(cfg, chatId, `✅ حالت پاسخ‌گویی: *${model.name}*`, MAIN_KEYBOARD);
      }
    }
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
  } else if (data.startsWith("buy_plan:")) {
    const plan = cfg.PLANS[data.split(":")[1]];
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    if (plan) {
      const res = await sendInvoice(cfg, chatId, plan);
      if (!res.ok) await sendMessage(cfg, chatId, "❌ خطا در ایجاد فاکتور. چند لحظه بعد از /plans اقدام کنید.");
    }
  } else if (data.startsWith("verify_join")) {
    const { notJoined } = await checkMembership(cfg, chatId);
    if (messageId) await deleteMessage(cfg, chatId, messageId).catch(() => {});
    if (notJoined.length === 0) {
      await sendMessage(cfg, chatId, "✅ *با تشکر از عضویت!*\n🎉 حالا می‌توانی سوالت را بپرسی — همین حالا شروع کن!", MAIN_KEYBOARD);
    } else {
      await sendJoinRequired(cfg, chatId, notJoined);
    }
  }
  await answerCallbackQuery(cfg, callbackQuery.id).catch(() => {});
}

// ---------- نقطه ورود ----------
async function handleUpdate(update, cfg) {
  try {
    if (update.pre_checkout_query) await handlePreCheckout(cfg, update.pre_checkout_query); // پاسخ سریع (مهلت ۱۰ ثانیه)
    if (update.message) {
      await handleMessage(cfg, update.message);
      if (update.message.successful_payment) await handleSuccessfulPayment(cfg, update.message);
    }
    if (update.callback_query) await handleCallback(cfg, update.callback_query);
  } catch (e) {
    console.error("[handler] خطا:", e);
    // خطای دیتابیس؟ به کاربر پیام بده (اگر ممکن باشد)
    try {
      const chatId = (update && update.message && update.message.chat && String(update.message.chat.id))
        || (update && update.callback_query && update.callback_query.from && String(update.callback_query.from.id));
      if (chatId && e && e.message && String(e.message).startsWith("db:")) {
        await sendMessage(cfg, chatId, "⚠️ *اتصال به دیتابیس موقتاً قطع است.*\nلطفاً چند لحظه بعد دوباره امتحان کن 🙏", MAIN_KEYBOARD);
      } else if (chatId && String(e && e.message).includes("Cannot read properties of undefined") === false) {
        // خطای عمومی غیرکرش — برای اطمینان کاربر، فقط لاگ (پیام نمی‌فرستیم تا اسپم نشود)
        console.error("[handler] خطای غیر دیتابیسی — فقط لاگ.");
      }
    } catch (_) { /* noop */ }
  }
}

module.exports = { handleUpdate, handleMessage, handleCallback, handlePreCheckout, handleSuccessfulPayment, enforceQuota, checkMembership, getModel, showStatus, showInvite, showPlans, MAIN_KEYBOARD, glassMenu };

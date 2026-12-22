// ============================================================
//  سیاست‌های ربات — منطق خالص (بدون I/O) — قابل تست مستقل
// ============================================================

// تعیین سطح دسترسی: premium (خریداری‌شده) > referral_pro (پاداش دعوت) > free
function resolveTier(user, todayStr) {
  if (user.subscription === "premium" && user.expiry_date && String(user.expiry_date).slice(0, 10) >= todayStr) {
    return "premium";
  }
  if (user.referral_pro_until && new Date(user.referral_pro_until) > new Date()) {
    return "referral_pro";
  }
  return "free";
}

// منطق خالص تصمیم سهمیه (ضدتقلب — در دیتابیس «قبل از پاسخ» ثبت می‌شود)
// state: {tier, dailyUsed, lastDate, lastMessageTime, freeDailyLimit, antispamSec}
// خروجی: {allowed, blockReason("none"|"quota"|"antispam"), isNewDay, newDailyUsed, remaining}
function decideQuota(state, nowMs, todayStr) {
  const isNewDay = String(state.lastDate || "") !== todayStr;
  let used = isNewDay ? 0 : (Number(state.dailyUsed) || 0);
  const base = { tier: state.tier, isNewDay, newDailyUsed: used };
  if (state.lastMessageTime && (nowMs - Number(state.lastMessageTime)) < (state.antispamSec * 1000)) {
    return Object.assign(base, { allowed: false, blockReason: "antispam", remaining: null });
  }
  if (state.tier === "free") {
    const remaining = Math.max(0, state.freeDailyLimit - used);
    if (remaining <= 0) return Object.assign(base, { allowed: false, blockReason: "quota", remaining: 0 });
    return Object.assign(base, { allowed: true, blockReason: "none", newDailyUsed: used + 1, remaining: remaining - 1 });
  }
  return Object.assign(base, { allowed: true, blockReason: "none", remaining: "unlimited" });
}

// استخراج پلن از payload فاکتور (قالب: premium_<planId>_<timestamp>)
function parsePlanFromPayload(payload, PLANS) {
  if (!payload) return null;
  const parts = payload.split("_");
  if (parts[0] === "premium" && PLANS[parts[1]]) return PLANS[parts[1]];
  return null;
}

// تشخیص پلن از مبلغ فاکتور (ریال)
function planByAmount(amountRial, PLANS) {
  for (const k of Object.keys(PLANS)) if (PLANS[k].priceRial === amountRial) return PLANS[k];
  return null;
}

// تولید کد دعوت یکتا
function generateInviteCode() {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars.charAt(Math.floor(Math.random() * chars.length));
  return code;
}

// کاربر جدید با مقادیر پیش‌فرض (سهمیه ۳ پیام روزانه از امروز تهران)
function newUser(chatId, referrerCode, nowMs) {
  return {
    chat_id: String(chatId),
    invite_code: generateInviteCode(),
    referrer_id: referrerCode || "",
    referral_count: 0,
    daily_used: 0,
    last_date: null,
    subscription: "free",
    premium_until: "",
    expiry_date: "",
    plan_type: "",
    referral_pro_until: "",
    last_message_time: 0,
    created_at: new Date(nowMs || Date.now()).toISOString(),
    selected_model_id: null, // حالت پیش‌فرض موتور
    total_messages: 0
  };
}

module.exports = { resolveTier, decideQuota, parsePlanFromPayload, planByAmount, generateInviteCode, newUser };

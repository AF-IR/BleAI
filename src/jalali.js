// ============================================================
//  زمان تهران + تاریخ شمسی (جلالی) + محاسبات تاریخ اشتراک
// ============================================================

// ایران بدون ساعت تابستانی است: همیشه UTC+03:30
const TEHRAN_OFFSET_MS = 3.5 * 60 * 60 * 1000;

// تاریخ امروز به وقت تهران: "YYYY-MM-DD" (ریست سهمیه ۰۰:۰۰ تهران)
function tehranDateStr(ms) {
  return new Date((ms || Date.now()) + TEHRAN_OFFSET_MS).toISOString().slice(0, 10);
}

// تبدیل میلادی به جلالی (الگوریتم استاندارد تقویم هجری شمسی)
function gregorianToJalali(gy, gm, gd) {
  const g_d_m = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
  let jy = (gy <= 1600) ? 0 : 979;
  gy -= (gy <= 1600) ? 621 : 1600;
  const gy2 = (gm > 2) ? (gy + 1) : gy;
  let days = (365 * gy) + Math.floor((gy2 + 3) / 4) - Math.floor((gy2 + 99) / 100) +
             Math.floor((gy2 + 399) / 400) - 80 + gd + g_d_m[gm - 1];
  jy += 33 * Math.floor(days / 12053);
  days %= 12053;
  jy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) { jy += Math.floor((days - 1) / 365); days = (days - 1) % 365; }
  const jm = (days < 186) ? 1 + Math.floor(days / 31) : 7 + Math.floor((days - 186) / 30);
  const jd = 1 + ((days < 186) ? (days % 31) : ((days - 186) % 30));
  return [jy, jm, jd];
}

const PERSIAN_DIGITS = ["۰", "۱", "۲", "۳", "۴", "۵", "۶", "۷", "۸", "۹"];
function toPersianDigits(s) {
  return String(s).replace(/[0-9]/g, d => PERSIAN_DIGITS[Number(d)]);
}

// نمایش شمسی: "۱۴۰۵/۰۹/۲۸"
function formatJalali(dateStr) {
  if (!dateStr) return "";
  const s = String(dateStr).slice(0, 10);
  const parts = s.split("-");
  if (parts.length !== 3) return s;
  const [jy, jm, jd] = gregorianToJalali(Number(parts[0]), Number(parts[1]), Number(parts[2]));
  return toPersianDigits(jy + "/" + String(jm).padStart(2, "0") + "/" + String(jd).padStart(2, "0"));
}

// محاسبه انقضای جدید (تمدید انباشته روی اعتبار فعلی) — تاریخ‌ها به وقت تهران
function computeNewExpiry(currentSubscription, currentExpiryStr, days, nowMs) {
  const todayStr = tehranDateStr(nowMs);
  let baseStr = todayStr;
  if (currentSubscription === "premium" && currentExpiryStr && String(currentExpiryStr) >= todayStr) {
    baseStr = String(currentExpiryStr).slice(0, 10);
  }
  const base = new Date(baseStr + "T00:00:00Z");
  const newExpiry = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  const daysLeft = Math.ceil((newExpiry.getTime() - (nowMs || Date.now())) / (24 * 60 * 60 * 1000));
  return { expiryStr: tehranDateStr(newExpiry.getTime()), daysLeft };
}

// پاداش دعوت: N روز از الان (یا انباشته روی اعتبار فعلی)
function computeReferralProUntil(currentUntilIso, days, nowMs) {
  const now = new Date(nowMs || Date.now());
  const current = currentUntilIso ? new Date(currentUntilIso) : null;
  const base = (current && current > now) ? current : now;
  return new Date(base.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
}

module.exports = { TEHRAN_OFFSET_MS, tehranDateStr, gregorianToJalali, toPersianDigits, formatJalali, computeNewExpiry, computeReferralProUntil };

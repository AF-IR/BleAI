// ============================================================
//  کلاینت API بله — سازگار با مستندات docs.bale.ai
//  (sendInvoice بدون currency و مبلغ به ریال؛ پاسخ pre_checkout حداکثر ۱۰ ثانیه)
// ============================================================

function bale(cfg, method, payload) {
  return fetch("https://tapi.bale.ai/bot" + cfg.BALE_BOT_TOKEN + "/" + method, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload)
  }).then(r => r.json()).catch(e => {
    console.error(`[bale] خطا در ${method}:`, e.message);
    return { ok: false, error: e.message };
  });
}

async function sendMessage(cfg, chatId, text, replyMarkup) {
  const payload = { chat_id: chatId, text, parse_mode: "Markdown" };
  if (replyMarkup) payload.reply_markup = replyMarkup;
  const res = await bale(cfg, "sendMessage", payload);
  if (!res.ok) console.error("[bale] خطای sendMessage:", res);
  return res;
}

async function sendPhoto(cfg, chatId, photoUrl, caption) {
  const payload = { chat_id: chatId, photo: photoUrl };
  if (caption) payload.caption = caption;
  return bale(cfg, "sendPhoto", payload);
}

// ارسال عکس از داده باینری (base64) — برای موتورهایی که خروجی base64 می‌دهند (multipart)
async function sendPhotoBlob(cfg, chatId, base64Data, caption) {
  try {
    const buffer = Buffer.from(base64Data, "base64");
    const form = new FormData();
    form.append("chat_id", String(chatId));
    if (caption) form.append("caption", caption);
    form.append("photo", new Blob([buffer], { type: "image/png" }), "image.png");
    const res = await fetch("https://tapi.bale.ai/bot" + cfg.BALE_BOT_TOKEN + "/sendPhoto", {
      method: "POST",
      body: form
    }).then(r => r.json());
    if (!res.ok) console.error("[bale] خطای sendPhotoBlob:", res);
    return res;
  } catch (e) {
    console.error("[bale] استثنای sendPhotoBlob:", e.message);
    return { ok: false, error: e.message };
  }
}

async function sendInvoice(cfg, chatId, plan) {
  return bale(cfg, "sendInvoice", {
    chat_id: chatId,
    title: plan.title,
    description: plan.description,
    payload: `premium_${plan.id}_${Date.now()}`,
    provider_token: cfg.USE_TEST_PAYMENT ? cfg.PROVIDER_TOKEN_TEST : cfg.PROVIDER_TOKEN,
    prices: [{ label: plan.title, amount: plan.priceRial }]
  });
}

async function getChatMember(cfg, chatId, userId) {
  return bale(cfg, "getChatMember", { chat_id: chatId, user_id: userId });
}

async function getChat(cfg, chatId) {
  return bale(cfg, "getChat", { chat_id: chatId });
}

async function deleteMessage(cfg, chatId, messageId) {
  return bale(cfg, "deleteMessage", { chat_id: chatId, message_id: messageId });
}

async function answerCallbackQuery(cfg, callbackQueryId) {
  return bale(cfg, "answerCallbackQuery", { callback_query_id: callbackQueryId });
}

// پاسخ سریع به pre_checkout_query (مهلت بله: حداکثر ۱۰ ثانیه)
async function answerPreCheckoutQuery(cfg, preCheckoutQueryId, ok, errorMessage) {
  const payload = { pre_checkout_query_id: preCheckoutQueryId, ok };
  if (!ok && errorMessage) payload.error_message = errorMessage;
  return bale(cfg, "answerPreCheckoutQuery", payload);
}

// استعلام تراکنش (راستی‌آزمایی — مزاحم فرایند نمی‌شود)
async function inquireTransaction(cfg, transactionId) {
  try {
    const res = await bale(cfg, "inquireTransaction", { transaction_id: transactionId });
    console.log("[payment] استعلام تراکنش:", JSON.stringify(res).slice(0, 300));
    return res;
  } catch (e) {
    console.error("[payment] خطای استعلام:", e.message);
    return null;
  }
}

module.exports = { bale, sendMessage, sendPhoto, sendPhotoBlob, sendInvoice, getChatMember, getChat, deleteMessage, answerCallbackQuery, answerPreCheckoutQuery, inquireTransaction };

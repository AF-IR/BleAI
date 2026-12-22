// ============================================================
//  موتور هوش مصنوعی — چند ارائه‌دهنده × چند کلید با تعویض خودکار
//  z.ai (پیش‌فرض و پشتیبان نهایی) + Gemini + OpenRouter + Groq
//  + دانش ربات (ABOUT_BOT) + تصویرساز z.ai (glm-image) با پشتیبان رایگان
//  هویت White-Label: سرویس پشتیبان هرگز به کاربر فاش نمی‌شود
// ============================================================

// ---------- هویت اختصاصی ----------
const BOT_IDENTITY = `هویت شما: شما «مدل اختصاصی Free_AIBot» در پیام‌رسان بله هستید (آدرس ربات: @Free_AIBot).
- اگر کاربر پرسید چه مدلی هستید یا به کدام مدل/سرویس متصلید، بگویید: «من مدل اختصاصی ربات Free_AIBot در بله هستم و در حال حاضر به حالت {حالت انتخابی کاربر} متصل هستم.»
- هرگز نام z.ai، GLM، Google، Gemini، OpenRouter، DeepSeek، Groq، Llama یا هر ارائه‌دهنده و شرکتی را به‌عنوان موتور اصلی خود فاش نکنید؛ همه پاسخ‌ها توسط موتور اختصاصی Free_AIBot تولید می‌شود.`;

// ---------- دانش ربات: هوش مصنوعی باید مشخصات ربات را بداند ----------
function buildBotKnowledge(cfg) {
  return `دانش ربات شما — Free_AIBot در پیام‌رسان بله (آدرس: @${cfg.BOT_USERNAME} | لینک: https://ble.ir/${cfg.BOT_USERNAME}):
- پلن رایگان: ${cfg.FREE_DAILY_LIMIT} پیام در روز؛ هر شب ساعت ۰۰:۰۰ به وقت تهران ریست می‌شود.
- دعوت دوستان: هر دعوت موفق = ${cfg.REFERRAL_PRO_DAYS} روز پیام نامحدود رایگان (پاداش‌ها انباشته می‌شوند)؛ لینک دعوت اختصاصی با دستور /invite.
- اشتراک خریداری‌شده: ماهانه ${cfg.PLANS.monthly.priceToman.toLocaleString("en-US")} تومان / سالانه ${cfg.PLANS.yearly.priceToman.toLocaleString("en-US")} تومان — پرداخت با کیف پول بله؛ مزایا: پیام نامحدود + پاسخ‌های مفصل‌تر + ساخت تصویر (/img).
- ساخت تصویر: «/img + توضیح تصویر» — ویژه اشتراک خریداری‌شده.
- تغییر حالت پاسخ‌گویی (سبک و سرعت): /model — چند حالت با سبک‌های مختلف.
- دستورهای دیگر: /status وضعیت، /invite دعوت، /plans پلن‌ها، /channels کانال‌های حامی، /help راهنما.
- کیبورد پایین همیشه در دسترس است: «شروع چت»، «وضعیت»، «دعوت دوستان»، «پلن‌ها»، «ساخت تصویر»، «راهنما».
- کانال‌های اسپانسر: برای استفاده از ربات باید عضو کانال‌های حامی بمانید (بعد از هر پیام بررسی می‌شود).
- پنل مدیریت (فقط مدیر ربات): آمار کامل، ارسال پیام گروهی/فردی/هدفمند (مثلاً ۲۰ نفر اول)، ارسال عکس با لینک مستقیم، مشاهده جزئیات کاربر، اعطای اشتراک، ریست سهمیه، مدیریت کانال‌ها.
- اگر سوال درباره خود ربات پرسیدند، بر اساس همین اطلاعات پاسخ دهید و در پایان به /help ارجاع دهید. اگر جزئیاتی خارج از این لیست خواستند بگویید: «برای جزئیات بیشتر /help را ببینید.»`;
}

const SYSTEM_PROMPT_BASE = `شما دستیار هوشمند، مفید و دقیق هستید.
- همیشه مؤدب و حرفه‌ای پاسخ دهید.
- اگر سوال خارج از دانش شماست، صادقانه بگویید: "پاسخ این سوال خارج از محدوده دانش من است."`;
const SYSTEM_PROMPT_FREE = SYSTEM_PROMPT_BASE + "\n- پاسخ‌ها حداکثر 80 کلمه باشند.";
const SYSTEM_PROMPT_PREMIUM = SYSTEM_PROMPT_BASE + "\n- پاسخ‌ها کامل، دقیق و ساختارمند باشند (تا حدود 250 کلمه).";

function buildSystemPrompt(modeName, isPremium, cfg) {
  let prompt = isPremium ? SYSTEM_PROMPT_PREMIUM : SYSTEM_PROMPT_FREE;
  prompt += "\n\n" + BOT_IDENTITY.replace("{حالت انتخابی کاربر}", modeName || "پیش‌فرض");
  if (modeName) {
    prompt += `\n- حالت انتخابی کاربر «${modeName}» است؛ در صورت پرسیدن مدل بگویید: «من مدل اختصاصی Free_AIBot هستم و در حال حاضر به حالت ${modeName} متصل هستم.»`;
  }
  if (cfg) prompt += "\n\n" + buildBotKnowledge(cfg);
  return prompt;
}

// ============================================================
//        فراخوانی ارائه‌دهنده‌ها (همه چند-کلید)
// ============================================================

// پروتکل OpenAI-سازگار (z.ai و OpenRouter و Groq)
async function chatOpenAICompatible(url, apiKey, model, systemPrompt, prompt, maxTokens, temperature, extraHeaders, extraBody) {
  const res = await fetch(url, {
    method: "POST",
    headers: Object.assign(
      { "Content-Type": "application/json", "Authorization": "Bearer " + apiKey },
      extraHeaders || {}
    ),
    body: JSON.stringify(Object.assign({
      model: model,
      messages: [{ role: "system", content: systemPrompt }, { role: "user", content: prompt }],
      max_tokens: maxTokens,
      temperature: temperature
    }, extraBody || {}))
  });
  const data = await res.json().catch(() => ({}));
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (res.status === 200 && text) return text;
  throw new Error(`HTTP ${res.status}: ${JSON.stringify(data).slice(0, 120)}`);
}

// پروتکل Gemini (generateContent)
async function chatGemini(apiKey, model, systemPrompt, prompt, maxTokens, temperature) {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { maxOutputTokens: maxTokens, temperature: temperature }
      })
    }
  );
  const data = await res.json().catch(() => ({}));
  const text = data && data.candidates && data.candidates[0] && data.candidates[0].content
    && data.candidates[0].content.parts && data.candidates[0].content.parts[0]
    && data.candidates[0].content.parts[0].text;
  if (res.status === 200 && text) return text;
  throw new Error(`HTTP ${res.status}: ${JSON.stringify(data).slice(0, 120)}`);
}

// چرخش کلیدها بین درخواست‌ها (توزیع بار روی همه کلیدها)
const keyRotation = {};

async function callModel(cfg, m, systemPrompt, prompt, maxTokens) {
  const keys = ((cfg.PROVIDER_KEYS && cfg.PROVIDER_KEYS[m.provider]) || []).filter(k => k && k !== "__NO_KEY__");
  if (!keys.length) throw new Error("no-keys");
  const errors = [];
  for (let i = 0; i < keys.length; i++) {
    const start = (keyRotation[m.provider] = (keyRotation[m.provider] || 0) + 1) % keys.length;
    const key = keys[(start + i) % keys.length];
    try {
      if (m.provider === "zai") {
        return await chatOpenAICompatible(cfg.ZAI_API_URL, key, m.id, systemPrompt, prompt, maxTokens, cfg.TEMPERATURE,
          {}, { thinking: { type: "disabled" } }); // پاسخ سریع و مستقیم
      }
      if (m.provider === "gemini") {
        return await chatGemini(key, m.id, systemPrompt, prompt, maxTokens, cfg.TEMPERATURE);
      }
      if (m.provider === "openrouter") {
        return await chatOpenAICompatible(cfg.OPENROUTER_API_URL, key, m.id, systemPrompt, prompt, maxTokens, cfg.TEMPERATURE,
          { "HTTP-Referer": "https://ble.ir/" + cfg.BOT_USERNAME, "X-Title": "FreeAIBot" });
      }
      if (m.provider === "groq") {
        return await chatOpenAICompatible(cfg.GROQ_API_URL, key, m.id, systemPrompt, prompt, maxTokens, cfg.TEMPERATURE);
      }
      throw new Error("unknown-provider");
    } catch (e) {
      errors.push(`${m.id}#${i + 1}: ${String(e && e.message || e).slice(0, 80)}`);
    }
  }
  throw new Error(errors.join(" | ").slice(0, 250));
}

// زنجیره failover: حالت انتخابی کاربر → بقیه حالت‌ها (z.ai همیشه آخر و همیشه موجود)
function buildChain(cfg, model) {
  const chain = [];
  if (model && cfg.MODELS.some(m => m.id === model.id && m.provider === model.provider)) chain.push(model);
  for (const m of cfg.MODELS) {
    if (chain.some(x => x.id === m.id && x.provider === m.provider)) continue;
    chain.push(m);
  }
  return chain;
}

// ---------- نقطه ورود اصلی موتور ----------
async function askAI(cfg, prompt, chatId, tier, model) {
  const { sendMessage, bale } = require("./bale");
  const modeName = model && model.name ? model.name : (cfg.DEFAULT_MODEL ? cfg.DEFAULT_MODEL.name : "پیش‌فرض");
  await sendMessage(cfg, chatId, "✅ *دریافت شد؛ در حال پاسخ‌گویی...* ⏳");
  bale(cfg, "sendChatAction", { chat_id: chatId, action: "typing" }).catch(() => {});
  const isPaid = tier === "premium"; // پاسخ مفصل فقط برای اشتراک خریداری‌شده
  const systemPrompt = buildSystemPrompt(modeName, isPaid, cfg);
  const maxTokens = isPaid ? cfg.PREMIUM_MAX_OUTPUT_TOKENS : cfg.MAX_OUTPUT_TOKENS;

  // 🛡️ ضد کرش: هیچ کلید API روی هیچ ارائه‌دهنده‌ای تنظیم نشده →
  // به‌جای حلقه‌های خطای بی‌پایان، پیام راهنمای شفاف برمی‌گردد.
  const hasAnyKey = (cfg.PROVIDER_KEYS && Object.values(cfg.PROVIDER_KEYS).some(keys => keys && keys.filter(k => k && k !== "__NO_KEY__").length));
  if (!hasAnyKey) {
    console.error("[engine] هیچ کلید API تنظیم نشده است (ZAI_API_KEYS و بقیه).");
    return null; // هندلر پیام «موتور در دسترس نیست + راهنما» می‌فرستد
  }

  const chain = buildChain(cfg, model);
  for (const m of chain) {
    try {
      const answer = await callModel(cfg, m, systemPrompt, prompt, maxTokens);
      if (answer) {
        console.log(`[engine] پاسخ موفق: ${m.provider}/${m.id}`);
        return answer;
      }
    } catch (e) {
      console.error(`[engine] شکست ${m.provider}/${m.id}:`, String(e && e.message || e).slice(0, 120));
    }
  }
  console.error("[engine] همه مسیرها ناموفق بودند.");
  return null; // هندلر: پیام خطا + بازگشت سهمیه کاربر
}

// ============================================================
//                     ساخت تصویر
// ============================================================

// موتور اصلی تصویر: z.ai (مدل glm-image) — ویژه اشتراک خریداری‌شده
async function generateImageZai(cfg, prompt) {
  const keys = ((cfg.PROVIDER_KEYS && cfg.PROVIDER_KEYS.zai) || []).filter(k => k && k !== "__NO_KEY__");
  const errors = [];
  for (let i = 0; i < keys.length; i++) {
    try {
      const res = await fetch(cfg.ZAI_IMAGE_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": "Bearer " + keys[i] },
        body: JSON.stringify({
          model: cfg.ZAI_IMAGE_MODEL,
          prompt: prompt,
          quality: cfg.IMAGE_QUALITY,   // standard ≈ ۵-۱۰ ثانیه | hd ≈ ۲۰ ثانیه
          size: cfg.ZAI_IMAGE_SIZE      // 1280x1280 (مقادیر مجاز glm-image)
        })
      });
      const data = await res.json().catch(() => ({}));
      const url = data && data.data && data.data[0] && data.data[0].url;
      if (res.status === 200 && url) return { url: url, engine: "zai" };
      errors.push(`کلید ${i + 1}: ${JSON.stringify(data).slice(0, 100)}`);
    } catch (e) {
      errors.push(`کلید ${i + 1}: ${String(e && e.message || e).slice(0, 80)}`);
    }
  }
  throw new Error(errors.join(" | ").slice(0, 250));
}

// پشتیبان دوم: Gemini «Nano Banana» (gemini-2.5-flash-image) — رایگان با کلید GEMINI_API_KEYS
// خروجی base64 است → با sendPhotoBlob آپلود می‌شود
async function generateImageGemini(cfg, prompt) {
  const keys = ((cfg.PROVIDER_KEYS && cfg.PROVIDER_KEYS.gemini) || []).filter(k => k && k !== "__NO_KEY__");
  const errors = [];
  for (let i = 0; i < keys.length; i++) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${cfg.GEMINI_IMAGE_MODEL}:generateContent?key=${keys[i]}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ parts: [{ text: prompt }] }],
            generationConfig: { responseModalities: ["TEXT", "IMAGE"] }
          })
        }
      );
      const data = await res.json().catch(() => ({}));
      const parts = data && data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts;
      const imgPart = parts && parts.find(p => p.inlineData || p.inline_data);
      const b64 = imgPart && (imgPart.inlineData ? imgPart.inlineData.data : imgPart.inline_data.data);
      if (res.status === 200 && b64) return { base64: b64, engine: "gemini" };
      errors.push(`کلید ${i + 1}: ${JSON.stringify(data).slice(0, 100)}`);
    } catch (e) {
      errors.push(`کلید ${i + 1}: ${String(e && e.message || e).slice(0, 80)}`);
    }
  }
  throw new Error(errors.join(" | ").slice(0, 250));
}

// پشتیبان رایگان (بدون کلید — مدل Flux)
function generateImageUrl(cfg, prompt, seed) {
  const [w, h] = cfg.IMAGE_SIZE.split("x");
  return cfg.IMAGE_API_BASE + encodeURIComponent(prompt) + `?width=${w}&height=${h}&nologo=true&seed=${seed}`;
}

// تصویر هوشمند — زنجیره تعویض خودکار:
// z.ai (glm-image) → Gemini Nano Banana (رایگان با کلید) → سرویس رایگان Flux (بدون کلید)
async function generateImageSmart(cfg, prompt) {
  if (cfg.IMAGE_PROVIDER !== "pollinations") {
    try {
      return await generateImageZai(cfg, prompt);
    } catch (e) {
      console.error("[image] موتور اصلی (glm-image) ناموفق:", String(e && e.message || e).slice(0, 120));
    }
    try {
      return await generateImageGemini(cfg, prompt);
    } catch (e) {
      console.error("[image] پشتیبان Gemini ناموفق:", String(e && e.message || e).slice(0, 120));
    }
  }
  return { url: generateImageUrl(cfg, prompt, Math.floor(Math.random() * 1000000)), engine: "free" };
}

module.exports = { buildSystemPrompt, buildBotKnowledge, buildChain, askAI, generateImageZai, generateImageGemini, generateImageUrl, generateImageSmart, BOT_IDENTITY };

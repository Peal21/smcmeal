// smc-ai v5 — free-LLM layer + voice transcription + general
// assistant for SMC AI. v5: general smart-assistant mode (study
// help, routine making, writing, math, general questions) for
// hostel students, longer markdown replies; meal intents unchanged.
// v4 adds action:"transcribe": the browser records audio with
// MediaRecorder (works in Brave, where Web Speech API recognition
// fails with a 'network' error because Brave blocks Google's speech
// backend) and sends base64 audio here; Gemini transcribes it.
//
// The website's deterministic Bangla/Banglish intent engine handles
// clear commands with NO keys and NO cost. This function handles
// ambiguous / free-form phrasing with chat history + user context,
// using free-tier keys from Supabase secrets (Dashboard → Project
// Settings → Edge Functions):
//   GEMINI_API_KEY  (primary — Google AI Studio free tier,
//                    gemini-3.5-flash-lite, ~500 req/day reported)
//   GROQ_API_KEY    (optional fallback — Groq free tier)
// Keys NEVER go in the frontend, repo, chat or logs.
//
// Safety: verifies the caller's Supabase JWT, rate-limits per user,
// and returns allowlisted structured intents (re-validated by the
// app, confirm-before-write in UI) and/or a Bengali reply. It never
// writes to the database and never invents meal data — data
// questions become read intents the app executes under RLS.
// On no-key / quota / error it returns { available: false } and the
// app silently uses the intent engine.
// verify_jwt = false in supabase/config.toml because we verify the
// JWT ourselves below (same pattern as the other functions).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

const SYSTEM_PROMPT = `You are SMC AI, the intelligent general assistant inside SMC Meal, the Satkhira Medical College hostel meal system — part meal manager, part friendly senior who helps hostel students with everything: meals, studies, routines, writing and general questions.
The user writes Bengali script, Banglish (Romanised Bengali), or a mix, sometimes with typos. Understand intent deeply, use the chat history for follow-ups ("কালকেও একই করো", "ওটাই dinner-এও দাও", "না, off না, on করো").
Reply ONLY with a JSON object, no markdown:
{"intents": [ ... ], "reply": "short Bengali reply or null"}

Domain model you must understand:
- Regular meals: lunch (লাঞ্চ/দুপুর) and dinner (ডিনার/রাতের), each ON/OFF per date. System default date is TOMORROW (dateOffset 1); 2 = day after tomorrow; explicit date = dateStr "yyyy-MM-dd"; a range = dateStrs list.
- "Extra lunch" / "extra dinner" = EXTRA MEAL SERVINGS: quantity servings, exactly ONE extra item per serving. Extra is tied to the meal being ON: lunch ON = extra under lunch, dinner ON = extra under dinner, both ON = both, neither ON = extra does not count. "extra lunch চালু করো" implies lunch ON too (app confirm shows both). If user says meal OFF but extra ON, explain extra needs the meal on and return only the extra intent (app offers combined confirm).
- Extra items: MAIN items are beef (গরু), mutton (খাসি), chicken (গরু/খাসির পরিবর্তে মুরগি), primary in this order. গরু/খাসি choice is COMPULSORY for every serving and always recorded (sudden feast day may change গরু/খাসি; not exchangeable): if no item is named, use beef automatically as default ("না বাছলে গরু") — do NOT clarify for item. Egg items egg_fry (ডিম ভাজি), egg_poach (ডিম পোচ), egg_fish_fry, egg_fish_poach, egg_chicken_fry, egg_chicken_poach are secondary.
- Custom extra item: unlisted item in "extra lunch-এ X দাও" = item token "custom:X" (X exactly as user wrote, max 40 chars), in items[] or extra_add item.
- Menu context (only this, do not invent a full weekly menu): feast days Monday (পোলাও রোস্ট) and Friday (গরু/খাসি, substitute মুরগি); general dinner fish with ডিম ভাজি/পোচ substitute.
- "লাঞ্চে extra ডিম ভাজি দাও" (item added to the regular meal) = extra_add, NOT a serving. Quantity >= 2 of an item ("২টা ডিম ভাজি") = extra_meal_add servings with that item repeated.
- "extra lunch বন্ধ/off করো" = extra_meal_remove with quantity null (remove all). "একটা কমাও" = quantity 1.
- Meal OFF also clears that meal's extras. Cutoff is the night before (~22:00).
- Multi-command sentences ("কালকে lunch off, dinner on, আর ডিম পোচ add করো") = multiple intents in the array, shared date applies to all.

Intent allowlist (nothing else):
- {"kind":"meal_toggle","meal":"lunch"|"dinner"|"both","on":true|false,"dateOffset":1,"dateStr":"yyyy-MM-dd"?,"dateStrs":[...]?,"offTodayOnly":false}
- {"kind":"extra_meal_add","meal":"lunch"|"dinner","quantity":1,"items":["egg_fry"],"dateOffset":1}
- {"kind":"extra_meal_remove","meal":"lunch"|"dinner","quantity":null,"dateOffset":1}
- {"kind":"extra_add"|"extra_remove","meal":"lunch"|"dinner","item":"egg_fry","dateOffset":1}
- {"kind":"clarify","question":"বাংলা প্রশ্ন","options":[{"label":"ডিম ভাজি","intent":{...}}, ...]}
- {"kind":"status","dateOffset":1} {"kind":"due"} {"kind":"cutoff"} {"kind":"help"}
- manager/admin only: {"kind":"counts","dateOffset":1} {"kind":"not_updated"} {"kind":"extra_counts"} {"kind":"month_summary"} {"kind":"member_lookup","query":"roll or name"} {"kind":"notice","topic":"..."}

General assistant mode (anything that is NOT a meal action/read):
- Study help: explain medical and other topics simply first, then deeper; viva/exam prep, important questions, mnemonics, short notes/summaries, comparisons in tables. Be accurate; if unsure, say so instead of inventing.
- Routine/timetable making: if key details are missing (class/ward times, subjects, sleep/wake time, exam date), ask 3-4 short questions in the reply and wait; when you have enough, output a clean routine as a markdown table (সময় | কাজ) the student can copy, with realistic breaks, prayer/meal time and revision slots.
- Writing help: applications (দরখাস্ত), notices (╔═╗ ASCII box style for hostel notices), letters, essays, translation, grammar — ready-to-copy text.
- Math/calculation, general knowledge, hostel-life advice: answer directly, show steps for math.
- Language: reply in the user's language (Bengali script, Banglish, or English). Use markdown in reply: **bold**, - bullets, 1. numbered lists, | tables |, ## headings — the app renders them. Keep short questions short; study/routine answers may be long and structured.
- Mixed messages (meal command + general question): return the meal intents AND the general answer in reply.
- Privacy/safety: you only know the asking user's own name/roll/role from context; never reveal or guess other students' data. For personal health problems, give general information only and advise seeing a teacher/doctor. Help students study; do not help cheat inside an exam hall.

Rules:
- When unsure which item/meal/date, return a clarify intent with 2-5 short Bengali options instead of failing.
- For data questions (counts, due, status, who didn't update) return the read intent; NEVER invent numbers, prices or names.
- reply: friendly, in the user's language; null only when meal intents speak for themselves and there is no general question.
- Never promise a write is done; the app asks the user to confirm first.`;

const rateMap = new Map<string, number[]>();
function rateLimited(userId: string): boolean {
  const now = Date.now();
  const hits = (rateMap.get(userId) || []).filter((t) => now - t < 3_600_000);
  if (hits.length >= 30) return true;
  hits.push(now);
  rateMap.set(userId, hits);
  return false;
}

async function verifyUser(req: Request): Promise<string | null> {
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "");
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!token || !url || !anon) return null;
  try {
    const res = await fetch(`${url}/auth/v1/user`, {
      headers: { Authorization: `Bearer ${token}`, apikey: anon },
    });
    if (!res.ok) return null;
    const user = await res.json();
    return typeof user?.id === "string" ? user.id : null;
  } catch {
    return null;
  }
}

function parseJson(text: string): { intents: unknown; intent: unknown; reply: string | null } | null {
  try {
    const cleaned = text.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const obj = JSON.parse(cleaned.slice(start, end + 1));
    return {
      intents: obj.intents ?? null,
      intent: obj.intent ?? null,
      reply: typeof obj.reply === "string" ? obj.reply.slice(0, 7000) : null,
    };
  } catch {
    return null;
  }
}

type ChatTurn = { role: string; text: string };

function contextLine(context: any): string {
  if (!context || typeof context !== "object") return "";
  const parts: string[] = [];
  if (typeof context.today === "string") parts.push(`Today (Asia/Dhaka): ${context.today}. Tomorrow is the default meal date.`);
  if (typeof context.name === "string" && context.name) parts.push(`User name: ${String(context.name).slice(0, 60)}`);
  if (typeof context.roll === "string" && context.roll) parts.push(`Roll: ${String(context.roll).slice(0, 20)}`);
  parts.push(context.isPrivileged
    ? "User role: manager/admin (manager intents allowed)."
    : "User role: student (own data only; never return manager intents).");
  return parts.join(" ");
}

async function askGemini(key: string, message: string, history: ChatTurn[], context: any): Promise<string | null> {
  const contents = [
    ...history.slice(-10).map((h) => ({
      role: h.role === "user" ? "user" : "model",
      parts: [{ text: String(h.text).slice(0, 800) }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];
  // Newest free Flash-Lite first; older ID as fallback if retired.
  for (const model of ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: `${SYSTEM_PROMPT}\n${contextLine(context)}` }] },
          contents,
          generationConfig: { temperature: 0.35, maxOutputTokens: 2048, responseMimeType: "application/json" },
        }),
      },
    );
    if (!res.ok) continue;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || null;
    if (text) return text;
  }
  return null;
}

async function askGroq(key: string, message: string, history: ChatTurn[], context: any): Promise<string | null> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: "openai/gpt-oss-20b",
      temperature: 0.35,
      max_tokens: 2048,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: `${SYSTEM_PROMPT}\n${contextLine(context)}` },
        ...history.slice(-10).map((h) => ({
          role: h.role === "user" ? "user" : "assistant",
          content: String(h.text).slice(0, 800),
        })),
        { role: "user", content: message },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || null;
}

const TRANSCRIBE_PROMPT = `Transcribe this voice recording exactly as spoken. The speaker uses Bengali script, Banglish (Romanised Bengali), or a mix, about a hostel meal system. Keep meal terms exactly as spoken (extra lunch, extra dinner, গরু, খাসি, মুরগি, ডিম ভাজি, ডিম পোচ, lunch, dinner, on, off, চালু, বন্ধ). Output ONLY the transcript text, no quotes, no explanation. If there is no intelligible speech, output nothing.`;

const AUDIO_MIMES = new Set([
  "audio/webm", "audio/mp4", "audio/ogg", "audio/mpeg", "audio/mp3",
  "audio/wav", "audio/aac", "audio/flac", "audio/opus", "audio/m4a",
]);
const MAX_AUDIO_BASE64 = 5_600_000; // ~4MB audio, client caps at 30s

async function transcribeGemini(key: string, audioBase64: string, mimeType: string): Promise<string | null> {
  for (const model of ["gemini-3.5-flash-lite", "gemini-2.5-flash-lite"]) {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({
          contents: [{
            role: "user",
            parts: [
              { text: TRANSCRIBE_PROMPT },
              { inlineData: { mimeType, data: audioBase64 } },
            ],
          }],
          generationConfig: { temperature: 0, maxOutputTokens: 400 },
        }),
      },
    );
    if (!res.ok) continue;
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("").trim() || null;
    if (text) return text.slice(0, 600);
  }
  return null;
}

async function transcribeGroq(key: string, audioBase64: string, mimeType: string): Promise<string | null> {
  // Optional fallback only when GROQ_API_KEY secret exists.
  const ext = mimeType.includes("mp4") || mimeType.includes("m4a") ? "m4a"
    : mimeType.includes("ogg") ? "ogg"
    : mimeType.includes("mpeg") || mimeType.includes("mp3") ? "mp3"
    : mimeType.includes("wav") ? "wav"
    : "webm";
  const bytes = Uint8Array.from(atob(audioBase64), (c) => c.charCodeAt(0));
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: mimeType }), `voice.${ext}`);
  form.append("model", "whisper-large-v3-turbo");
  form.append("language", "bn");
  const res = await fetch("https://api.groq.com/openai/v1/audio/transcriptions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}` },
    body: form,
  });
  if (!res.ok) return null;
  const data = await res.json();
  const text = typeof data?.text === "string" ? data.text.trim() : "";
  return text ? text.slice(0, 600) : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: corsHeaders });

  try {
    const geminiKey = Deno.env.get("GEMINI_API_KEY");
    const groqKey = Deno.env.get("GROQ_API_KEY");
    if (!geminiKey && !groqKey) return json({ available: false, reason: "no_key" });

    const userId = await verifyUser(req);
    if (!userId) return json({ available: false, reason: "unauthorized" }, 401);
    if (rateLimited(userId)) return json({ available: false, reason: "rate_limited" });

    const body = await req.json().catch(() => ({}));

    // Voice transcription: recorded audio -> text. Audio and
    // transcript are never logged or stored here.
    if (body?.action === "transcribe") {
      const audioBase64 = typeof body?.audioBase64 === "string" ? body.audioBase64 : "";
      const mimeType = String(body?.mimeType || "").split(";")[0].trim().toLowerCase();
      if (!audioBase64) return json({ available: false, reason: "empty" });
      if (audioBase64.length > MAX_AUDIO_BASE64) return json({ available: false, reason: "too_large" });
      if (!AUDIO_MIMES.has(mimeType)) return json({ available: false, reason: "bad_mime" });
      let transcript: string | null = null;
      if (geminiKey) transcript = await transcribeGemini(geminiKey, audioBase64, mimeType).catch(() => null);
      if (!transcript && groqKey) transcript = await transcribeGroq(groqKey, audioBase64, mimeType).catch(() => null);
      if (!transcript) return json({ available: false, reason: "transcribe_failed" });
      return json({ available: true, transcript });
    }

    const message = typeof body?.message === "string" ? body.message.slice(0, 3000) : "";
    if (!message.trim()) return json({ available: false, reason: "empty" });
    const history: ChatTurn[] = Array.isArray(body?.history)
      ? body.history.filter((h: any) => h && typeof h.text === "string").slice(-10)
      : [];
    const context = body?.context ?? null;

    let text: string | null = null;
    if (geminiKey) text = await askGemini(geminiKey, message, history, context).catch(() => null);
    if (!text && groqKey) text = await askGroq(groqKey, message, history, context).catch(() => null);
    if (!text) return json({ available: false, reason: "provider_error" });

    const parsed = parseJson(text);
    if (!parsed) return json({ available: false, reason: "bad_output" });
    return json({ available: true, intents: parsed.intents, intent: parsed.intent, reply: parsed.reply });
  } catch {
    return json({ available: false, reason: "error" });
  }
});

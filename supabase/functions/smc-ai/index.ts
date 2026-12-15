// smc-ai — optional free-LLM layer for the SMC AI assistant.
//
// The website's deterministic Bangla/Banglish intent engine works
// with NO keys and NO cost. This function only handles phrasing the
// engine doesn't recognise, and only when a free-tier key exists in
// Supabase secrets (Dashboard → Project Settings → Edge Functions):
//   GEMINI_API_KEY  (primary — Google AI Studio free tier,
//                    gemini-2.5-flash-lite, ~500 req/day reported)
//   GROQ_API_KEY    (optional fallback — Groq free tier)
// Keys NEVER go in the frontend, repo, chat or logs.
//
// Safety: verifies the caller's Supabase JWT, rate-limits per user,
// and returns either an allowlisted intent JSON (re-validated by the
// app, confirm-before-write in UI) or a Bengali reply. It never
// writes to the database. On no-key / quota / error it returns
// { available: false } and the app silently uses the intent engine.
// verify_jwt = false in supabase/config.toml because we verify the
// JWT ourselves below (same pattern as the other functions).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

const SYSTEM_PROMPT = `You are SMC AI, assistant for Satkhira Medical College hostel meal system (SMC Meal).
The user writes Bengali script or Banglish (Romanised Bengali). Reply ONLY with a JSON object, no markdown:
{"intent": {...} | null, "reply": "short Bengali reply or null"}
Intent kinds (allowlist — nothing else):
- {"kind":"meal_toggle","meal":"lunch"|"dinner"|"both","on":true|false,"dateOffset":1,"offTodayOnly":false}
- {"kind":"extra_add"|"extra_remove","meal":"lunch"|"dinner","item":"beef"|"mutton"|"chicken"|"egg_fry"|"egg_poach"|"egg_fish_fry"|"egg_fish_poach"|"egg_chicken_fry"|"egg_chicken_poach","dateOffset":1}
- {"kind":"status","dateOffset":1} {"kind":"due"} {"kind":"cutoff"} {"kind":"help"}
- manager only: {"kind":"counts"} {"kind":"not_updated"} {"kind":"extra_counts"} {"kind":"month_summary"} {"kind":"member_lookup","query":"roll or name"} {"kind":"notice","topic":"..."}
dateOffset: 1=tomorrow (system default), 2=day after tomorrow.
If the message is a general question you can answer about the meal system, set intent null and reply in Bengali (max 3 sentences).
If unsure, intent null and reply asking to rephrase with an example. Never invent meal data, prices or counts.`;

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

function parseJson(text: string): { intent: unknown; reply: string | null } | null {
  try {
    const cleaned = text.replace(/```json|```/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start < 0 || end <= start) return null;
    const obj = JSON.parse(cleaned.slice(start, end + 1));
    return {
      intent: obj.intent ?? null,
      reply: typeof obj.reply === "string" ? obj.reply.slice(0, 1200) : null,
    };
  } catch {
    return null;
  }
}

async function askGemini(key: string, message: string): Promise<string | null> {
  const res = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-lite:generateContent",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: message }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 400, responseMimeType: "application/json" },
      }),
    },
  );
  if (!res.ok) return null;
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.map((p: any) => p.text || "").join("") || null;
}

async function askGroq(key: string, message: string): Promise<string | null> {
  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: "llama-3.1-8b-instant",
      temperature: 0.2,
      max_tokens: 400,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        { role: "user", content: message },
      ],
    }),
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || null;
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
    const message = typeof body?.message === "string" ? body.message.slice(0, 600) : "";
    if (!message.trim()) return json({ available: false, reason: "empty" });

    let text: string | null = null;
    if (geminiKey) text = await askGemini(geminiKey, message).catch(() => null);
    if (!text && groqKey) text = await askGroq(groqKey, message).catch(() => null);
    if (!text) return json({ available: false, reason: "provider_error" });

    const parsed = parseJson(text);
    if (!parsed) return json({ available: false, reason: "bad_output" });
    return json({ available: true, intent: parsed.intent, reply: parsed.reply });
  } catch {
    return json({ available: false, reason: "error" });
  }
});

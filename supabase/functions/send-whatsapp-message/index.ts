// send-whatsapp-message — WhatsApp Cloud API (Meta) template message sender.
//
// SETUP (one-time, free tier first):
// 1. WhatsApp Business account + a Cloud API phone number:
//    Meta Business Suite → WhatsApp Manager → create an app at
//    developers.facebook.com → add the "WhatsApp" product → note the
//    Phone number ID (not the phone number itself).
// 2. Permanent access token: Meta App → WhatsApp → API Setup → generate a
//    permanent token (a user / system-user token). Never commit it — set it
//    as a Supabase secret instead (see step 4).
// 3. Approved utility template: WhatsApp Manager → Message Templates →
//    create a UTILITY template in Bengali (language "bn") with 4 body
//    variables, in this order:
//      {{1}} = student name, {{2}} = meal (লাঞ্চ/ডিনার),
//      {{3}} = date, {{4}} = status (চালু/বন্ধ)
//    Example body: "সালাম {{1}}, আপনার {{2}} ({{3}}) ম্যানেজার {{4}} করেছেন — SMC Meal"
//    The template must be APPROVED by Meta before messages are delivered.
// 4. Supabase secrets (Dashboard → Project Settings → Edge Functions):
//      WHATSAPP_TOKEN             (permanent token from step 2)
//      WHATSAPP_PHONE_NUMBER_ID   (from step 1)
//      WHATSAPP_TEMPLATE_NAME     (template name from step 3)
//      WHATSAPP_TEMPLATE_LANGUAGE (optional, default "bn")
//    Deploy: `supabase functions deploy send-whatsapp-message`
//    (verify_jwt = false in supabase/config.toml, same as
//    send-meal-update-email, so the website can invoke it.)
//
// COST: Meta gives 1,000 free service conversations per month per WhatsApp
// Business account; after that Meta charges per conversation (rate varies
// by country / category). At this app's scale that is effectively free,
// but it is NOT unlimited — check usage in WhatsApp Manager.
//
// BEHAVIOUR: if any env var is missing the function returns 200 with
// { skipped: true } and sends nothing — the website keeps working and the
// manager's toast is never blocked. No SMS is sent anywhere (SMS has no
// free tier; it needs a paid gateway account).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Content-Type": "application/json",
};

// "01XXXXXXXXX" -> "8801XXXXXXXXX"; "+880..." / "880..." kept as-is.
function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("880")) return digits;
  if (digits.startsWith("0")) return `880${digits.slice(1)}`;
  return digits;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const token = Deno.env.get("WHATSAPP_TOKEN");
    const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
    const templateName = Deno.env.get("WHATSAPP_TEMPLATE_NAME");
    const templateLanguage = Deno.env.get("WHATSAPP_TEMPLATE_LANGUAGE") || "bn";

    if (!token || !phoneNumberId || !templateName) {
      console.warn("WhatsApp not configured — skipping message.");
      return new Response(
        JSON.stringify({
          ok: true,
          skipped: true,
          reason: "WhatsApp not configured",
        }),
        { status: 200, headers: corsHeaders },
      );
    }

    const body = await req.json();
    const { phone, mealType, action, mealDate, name } = body;

    if (!phone) {
      return new Response(JSON.stringify({ error: "phone is required" }), {
        status: 400,
        headers: corsHeaders,
      });
    }
    const to = normalizePhone(String(phone));
    if (!to) {
      return new Response(JSON.stringify({ error: "invalid phone number" }), {
        status: 400,
        headers: corsHeaders,
      });
    }

    const mealLabel = mealType === "lunch" ? "লাঞ্চ" : "ডিনার";
    const statusLabel = action === "ON" ? "চালু" : "বন্ধ";

    const res = await fetch(
      `https://graph.facebook.com/v21.0/${phoneNumberId}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: templateName,
            language: { code: templateLanguage },
            components: [
              {
                type: "body",
                parameters: [
                  { type: "text", text: name || "" },
                  { type: "text", text: mealLabel },
                  { type: "text", text: mealDate || "" },
                  { type: "text", text: statusLabel },
                ],
              },
            ],
          },
        }),
      },
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      console.error("WhatsApp API error:", res.status, JSON.stringify(data));
      return new Response(
        JSON.stringify({
          ok: false,
          error: data?.error?.message || "WhatsApp API request failed",
        }),
        { status: 502, headers: corsHeaders },
      );
    }

    return new Response(
      JSON.stringify({ ok: true, messageId: data?.messages?.[0]?.id || null }),
      { status: 200, headers: corsHeaders },
    );
  } catch (err) {
    console.error("send-whatsapp-message error:", err);
    return new Response(JSON.stringify({ ok: false, error: String(err) }), {
      status: 500,
      headers: corsHeaders,
    });
  }
});

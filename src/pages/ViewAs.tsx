import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Eye, LogIn, UtensilsCrossed, ShieldCheck, Sparkles, Send, Lock } from "lucide-react";
import CampusBackdrop from "@/components/meal/CampusBackdrop";
import {
  VIEW_ONLY_TOAST,
  VIEW_ONLY_BANNER,
  VIEW_ONLY_BANNER_DEMO,
  DEMO_MEMBERS,
  DEMO_STATS,
  DEMO_EXTRA_ITEMS,
  guestAiReply,
  sanitizeViewPayload,
  isViewPayload,
  type ViewPayload,
} from "@/lib/viewAs";
import { supabase } from "@/integrations/supabase/client";

// Guest "View as" preview: whole interface, REAL live data (alex's choice,
// sanitized by view-as-data edge function), demo fallback, zero write paths.
export default function ViewAs() {
  const [tab, setTab] = useState<"student" | "admin" | "ai">("student");
  const [chat, setChat] = useState<{ role: "user" | "ai"; text: string }[]>([
    { role: "ai", text: "আসসালামু আলাইকুম! আমি SMC AI (demo)। পড়ার রুটিন বা topic নিয়ে জিজ্ঞেস করে দেখো — মিল change করতে login লাগবে।" },
  ]);
  const [input, setInput] = useState("");
  const [live, setLive] = useState<ViewPayload | null>(null);
  const [liveState, setLiveState] = useState<"loading" | "live" | "demo">("loading");

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const { data, error } = await supabase.functions.invoke("view-as-data", { method: "GET" });
        const clean = sanitizeViewPayload(data);
        if (!cancelled && !error && isViewPayload(clean)) {
          setLive(clean);
          setLiveState("live");
          return;
        }
      } catch { /* fall through to demo */ }
      if (!cancelled) setLiveState("demo");
    })();
    return () => { cancelled = true; };
  }, []);

  const isLive = liveState === "live" && live !== null;
  const stats = isLive ? live!.stats : DEMO_STATS;
  const members = isLive
    ? live!.members
    : DEMO_MEMBERS.map((m) => ({ ...m, extraItems: m.extra ? [m.extra] : [], monthMeals: 0, due: 0 }));

  const blocked = () => toast.info(VIEW_ONLY_TOAST);

  const sendChat = (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text) return;
    setInput("");
    const { reply } = guestAiReply(text);
    setChat((c) => [...c, { role: "user", text }, { role: "ai", text: reply }]);
  };

  const toggleCard = (label: string, on: boolean, emoji: string) => (
    <button
      type="button"
      onClick={blocked}
      aria-disabled="true"
      className={`flex-1 rounded-2xl p-4 text-left shadow-sm transition hover:scale-[1.02] ${
        on
          ? "bg-gradient-to-br from-emerald-500 to-sky-500 text-white"
          : "glass-card border border-hairline text-ink-secondary"
      }`}
    >
      <div className="text-2xl">{emoji}</div>
      <div className="font-bengali mt-1 font-bold">{label}</div>
      <div className="font-bengali text-sm opacity-90">{on ? "চালু ✅" : "বন্ধ"}</div>
    </button>
  );

  return (
    <div className="min-h-screen bg-canvas/70 font-bengali">
      <CampusBackdrop />
      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-3xl flex-col px-3 pb-10 sm:px-6">
        {/* Persistent view-only banner */}
        <div className="sticky top-0 z-20 -mx-3 px-3 pt-3 sm:-mx-6 sm:px-6">
          <div className="flex items-center gap-2 rounded-full bg-gradient-to-r from-sky-600 via-blue-600 to-fuchsia-600 px-4 py-2.5 text-white shadow-lg">
            <Eye className="h-4 w-4 shrink-0" />
            <p className="flex-1 text-xs font-semibold sm:text-sm">{isLive ? VIEW_ONLY_BANNER : VIEW_ONLY_BANNER_DEMO}</p>
            <Link
              to="/auth"
              className="inline-flex shrink-0 items-center gap-1 rounded-full bg-white/20 px-3 py-1 text-xs font-bold backdrop-blur transition hover:bg-white/30"
            >
              <LogIn className="h-3.5 w-3.5" /> Login
            </Link>
          </div>
        </div>

        <header className="py-6 text-center">
          <h1 className="animate-fade-up text-2xl font-bold sm:text-3xl">SMC Meal — শুধু দেখুন 👀</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {liveState === "loading"
              ? "Login ছাড়াই পুরো website ঘুরে দেখো — live data লোড হচ্ছে…"
              : isLive
                ? `Login ছাড়াই পুরো website ঘুরে দেখো — এটা আসল live data (${live!.date})।`
                : "Login ছাড়াই পুরো website ঘুরে দেখো। Live data পাওয়া যায়নি, তাই demo data দেখাচ্ছে।"}
          </p>
        </header>

        {/* Tabs */}
        <div className="glass-card mb-4 grid grid-cols-3 gap-1 rounded-2xl border border-hairline p-1">
          {(
            [
              ["student", UtensilsCrossed, "ছাত্র Dashboard"],
              ["admin", ShieldCheck, "Admin Panel"],
              ["ai", Sparkles, "SMC AI"],
            ] as const
          ).map(([key, Icon, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex items-center justify-center gap-1.5 rounded-xl px-2 py-2.5 text-xs font-bold transition sm:text-sm ${
                tab === key
                  ? "bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow"
                  : "text-ink-secondary hover:bg-sunken"
              }`}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>

        {tab === "student" && (
          <section className="animate-fade-up space-y-4">
            <div className="flex gap-3">
              {toggleCard("লাঞ্চ", true, "🍽️")}
              {toggleCard("ডিনার", true, "🌙")}
            </div>
            <div className="glass-card rounded-2xl border border-hairline p-4">
              <p className="text-sm text-ink-secondary">{isLive ? "আজকের live সারসংক্ষেপ" : "আমার বকেয়া (demo)"}</p>
              <p className="text-2xl font-bold">
                {isLive ? `লাঞ্চ ${stats.lunchOn} • ডিনার ${stats.dinnerOn}` : DEMO_STATS.due}
              </p>
              <p className="mt-1 text-xs text-ink-muted">
                {isLive
                  ? `সদস্য ${stats.members} জন • আপডেট দেয়নি ${stats.notUpdated} জন${live!.extraCounts.length ? ` • extra: ${live!.extraCounts.map((e) => `${e.label} ×${e.count}`).join(", ")}` : ""}`
                  : "আজকের সারসংক্ষেপ: লাঞ্চ চালু, ডিনার চালু, extra — গরু"}
              </p>
            </div>
            <div className="glass-card rounded-2xl border border-hairline p-4">
              <h2 className="mb-1 font-bold">🍖 মূল আইটেম বাছুন <span className="text-xs font-normal text-ink-muted">{isLive ? "(extra item — live)" : "(extra item — demo)"}</span></h2>
              <p className="mb-3 text-xs text-ink-muted">গরু/খাসি বাছা compulsory — না বাছলে গরু</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {DEMO_EXTRA_ITEMS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={blocked}
                    aria-disabled="true"
                    className="rounded-xl border border-rose-300/60 bg-surface/70 p-3 text-left transition hover:scale-[1.03]"
                  >
                    <div className="text-xl">{item.emoji}</div>
                    <div className="text-sm font-bold">{item.label}</div>
                    <div className="text-[11px] text-ink-muted">{item.note}</div>
                  </button>
                ))}
              </div>
            </div>
          </section>
        )}

        {tab === "admin" && (
          <section className="animate-fade-up space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                ["লাঞ্চ চালু", stats.lunchOn],
                ["ডিনার চালু", stats.dinnerOn],
                ["এই মাসে মিল", stats.monthMeals],
                [isLive ? "সদস্য (live)" : "সদস্য (demo)", stats.members],
              ].map(([label, value]) => (
                <div key={label} className="glass-card rounded-2xl border border-hairline p-4 text-center">
                  <p className="bg-gradient-to-r from-sky-600 to-fuchsia-600 bg-clip-text text-2xl font-extrabold text-transparent">{value}</p>
                  <p className="text-xs text-ink-secondary">{label}</p>
                </div>
              ))}
            </div>
            <div className="glass-card overflow-hidden rounded-2xl border border-hairline">
              <h2 className="border-b border-hairline px-4 py-3 font-bold">সদস্য তালিকা <span className="text-xs font-normal text-ink-muted">{isLive ? "(live data)" : "(demo data)"}</span></h2>
              <ul className="divide-y divide-hairline">
                {members.map((m) => (
                  <li key={m.roll} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{m.name} <span className="text-ink-muted">• রোল {m.roll}</span></p>
                      <p className="text-xs text-ink-muted">
                        {m.updated ? `লাঞ্চ ${m.lunch ? "চালু" : "বন্ধ"} • ডিনার ${m.dinner ? "চালু" : "বন্ধ"}${m.extra ? ` • extra: ${m.extra}` : ""}` : "🔴 আপডেট দেয়নি"}
                        {isLive ? ` • এই মাসে ${m.monthMeals} মিল • বকেয়া ৳${m.due}` : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={blocked}
                      aria-disabled="true"
                      className={`relative h-7 w-12 shrink-0 rounded-full transition ${m.lunch ? "bg-emerald-500" : "bg-sunken"}`}
                      aria-label="মিল toggle (view only)"
                    >
                      <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${m.lunch ? "left-[22px]" : "left-0.5"}`} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
            <button type="button" onClick={blocked} aria-disabled="true" className="btn-gradient w-full rounded-2xl py-3 font-bold text-white">
              <Lock className="mr-1 inline h-4 w-4" /> হিসাব / পেমেন্ট (login লাগবে)
            </button>
          </section>
        )}

        {tab === "ai" && (
          <section className="animate-fade-up glass-card flex flex-col rounded-2xl border border-hairline p-4">
            <h2 className="mb-3 flex items-center gap-2 font-bold"><Sparkles className="h-5 w-5 text-sky-500" /> SMC AI <span className="text-xs font-normal text-ink-muted">(demo — general প্রশ্ন)</span></h2>
            <div className="mb-3 flex flex-wrap gap-2">
              {["আমার পড়ার রুটিন বানাও", "একটা topic বুঝিয়ে দাও", "কালকে extra lunch চালু করে দাও"].map((chip) => (
                <button key={chip} type="button" onClick={() => sendChat(chip)} className="rounded-full border border-sky-300/60 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold transition hover:scale-105">
                  {chip}
                </button>
              ))}
            </div>
            <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
              {chat.map((m, i) => (
                <div
                  key={i}
                  className={`whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    m.role === "user"
                      ? "ml-auto max-w-[85%] rounded-br-md bg-gradient-to-r from-sky-600 to-blue-600 text-white"
                      : "mr-auto max-w-[90%] rounded-bl-md bg-sunken"
                  }`}
                >
                  {m.text}
                </div>
              ))}
            </div>
            <div className="mt-3 flex gap-2">
              <input
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendChat()}
                placeholder="প্রশ্ন লিখুন…"
                className="h-11 flex-1 rounded-xl border border-hairline bg-surface px-3 text-base outline-none focus:ring-2 focus:ring-sky-500"
              />
              <button type="button" onClick={() => sendChat()} className="btn-gradient flex h-11 w-11 items-center justify-center rounded-xl text-white" aria-label="পাঠান">
                <Send className="h-4 w-4" />
              </button>
            </div>
          </section>
        )}

        <footer className="mt-8 text-center">
          <Link to="/auth" className="btn-gradient inline-flex items-center gap-2 rounded-full px-6 py-3 font-bold text-white shadow-lg transition hover:scale-105">
            <LogIn className="h-4 w-4" /> নিজের মিল manage করতে Login করুন
          </Link>
          <p className="mt-3 text-xs text-ink-muted">{isLive ? "View as mode-এ কোনো কিছু change হয় না — শুধু live data দেখা যায়।" : "View as mode-এ কোনো কিছু change হয় না — demo data দেখাচ্ছে।"}</p>
        </footer>
      </div>
    </div>
  );
}

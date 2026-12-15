import { useEffect, useRef, useState } from 'react';
import { Bot, Send, X, Sparkles, Check, Ban } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import { parseIntent, validateIntent, type SmcIntent } from '@/lib/smcAi/intent';
import { describeWrite, executeRead, executeWrite, type AiContext } from '@/lib/smcAi/actions';

/**
 * SMC AI (smc-ai-v1) — free inbuilt assistant.
 * Deterministic Bangla/Banglish intent engine first (zero cost);
 * unknown phrasing optionally goes to the smc-ai edge function
 * (Gemini/Groq free tiers, keys only in Supabase secrets) which may
 * return an allowlisted intent or a Bengali reply. Every write needs
 * an explicit confirm tap. Hidden when logged out.
 */

type Msg = { id: number; role: 'user' | 'ai'; text: string };
type Pending = { intent: SmcIntent; description: string } | null;

const QUICK = [
  'আমার মিলের স্ট্যাটাস কী?',
  'কালকে লাঞ্চ বন্ধ করো',
  'আগামীকাল দুটোই চালু করো',
  'লাঞ্চে extra ডিম ভাজি দাও',
  'আমার বকেয়া কত?',
  'কাটঅফ কখন?',
];

let nextId = 1;

export default function SmcAiChat() {
  const { user, profile, isManager, isAdmin, isHistoricalManager } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const scrollRef = useRef<HTMLDivElement>(null);

  const ctx: AiContext | null = user
    ? {
        userId: user.id,
        name: profile?.full_name || '',
        roll: profile?.roll_number || '',
        isPrivileged: isManager || isAdmin || isHistoricalManager,
      }
    : null;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, pending, busy, open]);

  if (!user || !ctx) return null;

  const push = (role: Msg['role'], text: string) =>
    setMsgs(prev => [...prev.slice(-60), { id: nextId++, role, text }]);

  const handleIntent = async (intent: SmcIntent) => {
    const description = describeWrite(intent);
    if (description) {
      setPending({ intent, description });
      push('ai', `নিশ্চিত করুন 👇\n${description}`);
      return;
    }
    push('ai', await executeRead(ctx, intent));
  };

  const askLlm = async (text: string): Promise<boolean> => {
    try {
      const { data, error } = await supabase.functions.invoke('smc-ai', {
        body: { message: text, isPrivileged: ctx.isPrivileged },
      });
      if (error || !data || data.available === false) return false;
      const intent = validateIntent(data.intent);
      if (intent) {
        await handleIntent(intent);
        return true;
      }
      if (typeof data.reply === 'string' && data.reply.trim()) {
        push('ai', data.reply.trim());
        return true;
      }
      return false;
    } catch {
      return false;
    }
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || busy) return;
    setInput('');
    setPending(null);
    push('user', text);
    setBusy(true);
    try {
      const intent = parseIntent(text);
      if (intent.kind === 'unknown') {
        const handled = await askLlm(text);
        if (!handled) {
          push('ai', 'বুঝতে পারিনি 🤔 এভাবে বলুন: "কালকে লাঞ্চ বন্ধ করো", "extra ডিম ভাজি দাও", "আমার বকেয়া কত?" — অথবা "সাহায্য" লিখুন।');
        }
      } else {
        await handleIntent(intent);
      }
    } catch (e: any) {
      push('ai', `❌ সমস্যা হয়েছে: ${e?.message || 'আবার চেষ্টা করুন'}`);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!pending || busy) return;
    const { intent } = pending;
    setPending(null);
    setBusy(true);
    try {
      push('ai', await executeWrite(ctx, intent));
    } catch (e: any) {
      push('ai', `❌ সমস্যা হয়েছে: ${e?.message || 'আবার চেষ্টা করুন'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {/* Floating button — above the student bottom quick-action bar */}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-label="SMC AI সহকারী খুলুন"
        data-smc-ai="smc-ai-v1"
        className="smc-ai-fab fixed bottom-24 right-4 z-[65] flex h-14 w-14 items-center justify-center rounded-full text-white shadow-[0_12px_32px_-8px_rgba(37,99,235,0.7)] md:bottom-6"
      >
        {open ? <X className="h-6 w-6" /> : <Bot className="h-7 w-7" />}
        {!open && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-400 text-[9px] font-bold text-emerald-950">
            AI
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="SMC AI চ্যাট"
          className="smc-ai-panel fixed bottom-40 right-3 z-[65] flex h-[min(560px,68dvh)] w-[min(384px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-sky-400/40 bg-canvas/95 shadow-[0_24px_64px_-16px_rgba(2,132,199,0.55)] backdrop-blur-xl md:bottom-24 md:right-4"
        >
          <div className="smc-ai-header flex items-center gap-2.5 px-4 py-3 text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-bengali text-sm font-bold leading-tight">SMC AI সহকারী</p>
              <p className="font-bengali text-[11px] text-white/85">বাংলা / Banglish-এ বলুন, মিলের কাজ করে দেব</p>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="বন্ধ করুন"
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
            {msgs.length === 0 && (
              <div className="smc-ai-msg-ai max-w-[88%] whitespace-pre-line rounded-2xl rounded-bl-md px-3.5 py-2.5 font-bengali text-sm leading-relaxed">
                আসসালামু আলাইকুম! 👋 আমি SMC AI। মিল চালু/বন্ধ, extra item, বকেয়া, কাটঅফ — শুধু বাংলায় বা Banglish-এ লিখুন। প্রতিটা পরিবর্তনের আগে confirm চাইব।
              </div>
            )}
            {msgs.map(m => (
              <div
                key={m.id}
                className={
                  m.role === 'user'
                    ? 'smc-ai-msg-user ml-auto max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md px-3.5 py-2.5 font-bengali text-sm leading-relaxed text-white'
                    : 'smc-ai-msg-ai max-w-[88%] whitespace-pre-line rounded-2xl rounded-bl-md px-3.5 py-2.5 font-bengali text-sm leading-relaxed'
                }
              >
                {m.text}
              </div>
            ))}
            {busy && (
              <div className="smc-ai-msg-ai flex w-16 items-center justify-center gap-1 rounded-2xl rounded-bl-md px-3 py-3" aria-label="ভাবছি">
                <span className="smc-ai-dot" /><span className="smc-ai-dot" style={{ animationDelay: '150ms' }} /><span className="smc-ai-dot" style={{ animationDelay: '300ms' }} />
              </div>
            )}
            {pending && !busy && (
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={confirm}
                  className="btn-gradient flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl font-bengali text-sm font-bold"
                >
                  <Check className="h-4 w-4" /> হ্যাঁ, করে দাও
                </button>
                <button
                  type="button"
                  onClick={() => { setPending(null); push('ai', 'ঠিক আছে, বাতিল করা হলো। আর কিছু লাগলে বলুন।'); }}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-hairline bg-sunken font-bengali text-sm font-semibold text-ink-secondary"
                >
                  <Ban className="h-4 w-4" /> না, বাতিল
                </button>
              </div>
            )}
          </div>

          <div className="flex gap-1.5 overflow-x-auto px-3 pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {QUICK.map(q => (
              <button
                key={q}
                type="button"
                onClick={() => void send(q)}
                className="shrink-0 rounded-full border border-sky-400/40 bg-sky-500/10 px-3 py-1.5 font-bengali text-xs font-medium text-sky-700 transition hover:bg-sky-500/20 dark:text-sky-300"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            className="flex items-center gap-2 border-t border-hairline px-3 py-2.5"
            onSubmit={e => { e.preventDefault(); void send(); }}
          >
            <input
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder="লিখুন… যেমন: kalke lunch off koro"
              aria-label="SMC AI-কে বার্তা লিখুন"
              className="min-h-[44px] flex-1 rounded-xl border border-hairline bg-sunken px-3.5 font-bengali text-sm text-ink outline-none placeholder:text-ink-muted focus:border-sky-400"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="পাঠান"
              className="btn-gradient flex h-11 w-11 shrink-0 items-center justify-center rounded-xl disabled:opacity-50"
            >
              <Send className="h-5 w-5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}

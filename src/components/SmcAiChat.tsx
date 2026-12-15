import { useEffect, useRef, useState } from 'react';
import { Bot, Send, X, Sparkles, Check, Ban, Mic, Square, Loader2, Volume2, VolumeX, Copy } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { supabase } from '@/integrations/supabase/client';
import {
  parseIntents, validateIntents, validateIntent,
  type SmcIntent, type ClarifyOption,
} from '@/lib/smcAi/intent';
import { describeWrites, executeRead, executeWrites, type AiContext } from '@/lib/smcAi/actions';
import { classifyRoute } from '@/lib/smcAi/routing';
import AiMarkdown from '@/components/AiMarkdown';
import {
  VOICE_LANGS, describeVoiceError, nextVoiceLang,
  MAX_RECORD_MS, MAX_AUDIO_BYTES, pickRecordingMimeType, normalizeAudioMime,
  chooseVoiceMode, bytesToBase64, formatRecordTime, describeRecordError,
} from '@/lib/smcAi/voice';

/**
 * SMC AI (smc-ai-v6) — free inbuilt general assistant with voice.
 * v6: extra items tied to meal ON (extra implies meal on, conflict
 * explained), compulsory গরু default, custom extra items.
 * v5: general smart-assistant mode — study help, routine making,
 * writing, math, general questions (LLM), markdown/table replies
 * with copy button; meal commands unchanged.
 * Deterministic Bangla/Banglish intent engine first (zero cost):
 * extra-meal servings, quantities, multi-command, ranges, follow-ups,
 * clarification chips. Ambiguous/free-form input goes to the smc-ai
 * edge function (Gemini free tier, key only in Supabase secrets) with
 * chat history + user context; its structured intents are re-validated
 * here. Every write needs an explicit confirm tap. Voice input:
 * MediaRecorder recording transcribed by the smc-ai edge function
 * (Gemini free tier) — works in Brave, where Web Speech API
 * recognition fails with a 'network' error; SpeechRecognition is
 * only a fallback. Optional voice reply via speechSynthesis.
 * Hidden when logged out.
 */

type Msg = { id: number; role: 'user' | 'ai'; text: string };
type Pending = { intents: SmcIntent[]; description: string } | null;

const QUICK = [
  'কালকে extra lunch চালু করে দাও',
  'আমার পড়ার রুটিন বানাও',
  'আমার মিলের স্ট্যাটাস কী?',
  'কালকে লাঞ্চ বন্ধ, ডিনার চালু করো',
  'একটা topic বুঝিয়ে দাও',
  '২টা ডিম ভাজি extra দাও',
  'আমার বকেয়া কত?',
  'কাটঅফ কখন?',
];

const WRITE_KINDS = ['meal_toggle', 'extra_add', 'extra_remove', 'extra_meal_add', 'extra_meal_remove'];

let nextId = 1;

// Minimal Web Speech API typings (not in TS DOM lib everywhere).
type SpeechRec = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((e: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: any) => void) | null;
  start: () => void;
  stop: () => void;
};

function getRecognition(): SpeechRec | null {
  const w = window as any;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  return Ctor ? (new Ctor() as SpeechRec) : null;
}

export default function SmcAiChat({ viewOnly = false }: { viewOnly?: boolean } = {}) {
  const { user, profile, isManager, isAdmin, isHistoricalManager } = useAuth();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<Pending>(null);
  const [clarify, setClarify] = useState<{ question: string; options: ClarifyOption[] } | null>(null);
  const [customExtra, setCustomExtra] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [listening, setListening] = useState(false);
  const [voiceState, setVoiceState] = useState<'idle' | 'recording' | 'transcribing'>('idle');
  const [recordSecs, setRecordSecs] = useState(0);
  const [voiceHint, setVoiceHint] = useState('');
  const [voiceReply, setVoiceReply] = useState<boolean>(
    () => typeof localStorage !== 'undefined' && localStorage.getItem('smc-ai-voice-reply') === '1',
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const recRef = useRef<SpeechRec | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const recordAutoStopRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userStoppedRef = useRef(false);
  const autoSendTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const lastWriteRef = useRef<SmcIntent | null>(null);
  const msgsRef = useRef<Msg[]>([]);
  msgsRef.current = msgs;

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
  }, [msgs, pending, clarify, busy, open]);

  useEffect(() => () => {
    if (autoSendTimerRef.current) clearTimeout(autoSendTimerRef.current);
    if (recordTimerRef.current) clearInterval(recordTimerRef.current);
    if (recordAutoStopRef.current) clearTimeout(recordAutoStopRef.current);
    try { recRef.current?.stop(); } catch { /* noop */ }
    try { if (mediaRecRef.current?.state !== 'inactive') mediaRecRef.current?.stop(); } catch { /* noop */ }
    mediaStreamRef.current?.getTracks().forEach(t => t.stop());
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }, []);

  if (!user || !ctx) return null;

  const speak = (text: string) => {
    if (!voiceReply || typeof speechSynthesis === 'undefined') return;
    try {
      speechSynthesis.cancel();
      const clean = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}✅❌⚠️⏰]/gu, '').replace(/[*_`#|]/g, ' ').replace(/-{3,}/g, ' ').slice(0, 420);
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = 'bn-BD';
      const bnVoice = speechSynthesis.getVoices().find(v => v.lang?.toLowerCase().startsWith('bn'));
      if (bnVoice) u.voice = bnVoice;
      u.rate = 1.02;
      speechSynthesis.speak(u);
    } catch { /* voice reply is optional */ }
  };

  const push = (role: Msg['role'], text: string) => {
    setMsgs(prev => [...prev.slice(-60), { id: nextId++, role, text }]);
    if (role === 'ai') speak(text);
  };

  const handleIntents = async (intents: SmcIntent[]) => {
    const clarifyIntent = intents.find(i => i.kind === 'clarify');
    const writes = intents.filter(i => WRITE_KINDS.includes(i.kind));
    const reads = intents.filter(i => !WRITE_KINDS.includes(i.kind) && i.kind !== 'clarify' && i.kind !== 'unknown');

    if (viewOnly && writes.length) {
      push('ai', '👀 এটা শুধু দেখার mode — মিল চালু/বন্ধ বা extra item change করতে আগে login করুন।');
    } else if (writes.length) {
      // Extra needs the meal ON: meal OFF + extra for same meal/date
      // is a conflict — offer combined confirm (meal ON + extra).
      const extraMeals = new Set(
        writes.filter(w => w.kind === 'extra_add' || w.kind === 'extra_meal_add')
          .map(w => (w as { meal: string }).meal),
      );
      const conflicts = writes.filter(w =>
        w.kind === 'meal_toggle' && !w.on &&
        (w.meal === 'both' ? extraMeals.size > 0 : extraMeals.has(w.meal)));
      const effectiveWrites = conflicts.length
        ? writes.filter(w => !conflicts.includes(w))
        : writes;
      lastWriteRef.current = effectiveWrites[effectiveWrites.length - 1];
      const description = await describeWrites(ctx, effectiveWrites);
      if (description) {
        setPending({ intents: effectiveWrites, description });
        push('ai', conflicts.length
          ? `⚠️ Extra item শুধু চালু মিলের সাথেই হয় — মিল বন্ধ রেখে extra দেওয়া যাবে না। তাই মিল চালু + extra একসাথে করছি, নিশ্চিত করুন 👇\n${description}`
          : `নিশ্চিত করুন 👇\n${description}`);
      }
    }
    for (const read of reads) {
      push('ai', await executeRead(ctx, read));
    }
    if (clarifyIntent && clarifyIntent.kind === 'clarify') {
      setClarify({ question: clarifyIntent.question, options: clarifyIntent.options });
      push('ai', clarifyIntent.question);
    }
    return writes.length + reads.length + (clarifyIntent ? 1 : 0) > 0;
  };

  const askLlm = async (text: string): Promise<{ handled: boolean; reason?: string }> => {
    try {
      const history = msgsRef.current.slice(-10).map(m => ({ role: m.role, text: m.text.slice(0, 800) }));
      const { data, error } = await supabase.functions.invoke('smc-ai', {
        body: {
          message: text,
          history,
          context: {
            name: ctx.name,
            roll: ctx.roll,
            isPrivileged: ctx.isPrivileged,
            today: new Date().toISOString().slice(0, 10),
          },
        },
      });
      if (error || !data || data.available === false) {
        return { handled: false, reason: typeof data?.reason === 'string' ? data.reason : 'error' };
      }
      const intents = validateIntents(data.intents ?? data.intent);
      if (intents.length) {
        if (typeof data.reply === 'string' && data.reply.trim() && !intents.some(i => WRITE_KINDS.includes(i.kind))) {
          push('ai', data.reply.trim());
        }
        await handleIntents(intents);
        return { handled: true };
      }
      const single = validateIntent(data.intent);
      if (single) {
        await handleIntents([single]);
        return { handled: true };
      }
      if (typeof data.reply === 'string' && data.reply.trim()) {
        push('ai', data.reply.trim());
        return { handled: true };
      }
      return { handled: false, reason: 'empty_reply' };
    } catch {
      return { handled: false, reason: 'error' };
    }
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if (!text || busyRef.current) return;
    setInput('');
    setVoiceHint('');
    setPending(null);
    setClarify(null);
    push('user', text);
    setBusy(true);
    try {
      const intents = parseIntents(text, new Date(), lastWriteRef.current);
      // v5 routing: meal commands stay deterministic; study /
      // routine / writing / general questions go to the LLM
      // general-assistant mode; mixed messages try LLM first with
      // deterministic meal handling as fallback.
      const route = classifyRoute(text, intents);
      if (route !== 'meal') {
        const { handled, reason } = await askLlm(text);
        if (handled) return;
        const unknown = intents.every(i => i.kind === 'unknown');
        if (!unknown) {
          // LLM unavailable but the meal part is clear — do that part.
          await handleIntents(intents);
          if (route === 'mixed') {
            push('ai', 'ℹ️ সাধারণ প্রশ্নের অংশটার জন্য AI connection লাগবে, এখন পাচ্ছি না — একটু পরে আবার জিজ্ঞেস করুন। মিলের কাজটা উপরে করে দিলাম।');
          }
          return;
        }
        push('ai', reason === 'rate_limited'
          ? '⏳ এই ঘণ্টায় AI প্রশ্নের free limit শেষ — একটু পরে আবার জিজ্ঞেস করুন। মিলের command (যেমন "কালকে lunch off করো") এখনো চলবে।'
          : '🤖 এই প্রশ্নের উত্তরের জন্য AI connection লাগবে, এখন পাচ্ছি না — একটু পরে আবার চেষ্টা করুন। ততক্ষণে মিলের কাজ বলুন: "কালকে extra lunch চালু করে দাও", "আমার বকেয়া কত?" — অথবা 🎤 মাইকে মুখে বলুন।');
        return;
      }
      await handleIntents(intents);
    } catch (e: any) {
      push('ai', `❌ সমস্যা হয়েছে: ${e?.message || 'আবার চেষ্টা করুন'}`);
    } finally {
      setBusy(false);
    }
  };

  const chooseClarify = async (option: ClarifyOption) => {
    if (busy) return;
    setClarify(null);
    push('user', option.label);
    setBusy(true);
    try {
      await handleIntents([option.intent]);
    } catch (e: any) {
      push('ai', `❌ সমস্যা হয়েছে: ${e?.message || 'আবার চেষ্টা করুন'}`);
    } finally {
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!pending || busy) return;
    const { intents } = pending;
    setPending(null);
    setBusy(true);
    try {
      push('ai', await executeWrites(ctx, intents));
    } catch (e: any) {
      push('ai', `❌ সমস্যা হয়েছে: ${e?.message || 'আবার চেষ্টা করুন'}`);
    } finally {
      setBusy(false);
    }
  };

  const startRecognition = (lang: string) => {
    const rec = getRecognition();
    if (!rec) return false;
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    let finalText = '';
    let gotError = false;
    rec.onstart = () => {
      setListening(true);
      setVoiceHint('🎤 শুনছি… বাংলায় বলুন, যেমন "কালকে extra lunch চালু করে দাও"');
    };
    rec.onresult = (e: any) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interim += r[0].transcript;
      }
      setInput((finalText + interim).trim());
    };
    rec.onerror = (e: any) => {
      gotError = true;
      console.warn('[smc-ai voice] recognition error:', e?.error, 'lang:', lang);
      const info = describeVoiceError(e?.error, userStoppedRef.current);
      if (info.action === 'retry-next-lang') {
        const next = nextVoiceLang(lang);
        if (next) {
          setVoiceHint('🎤 ভাষা বদলে আবার শুনছি…');
          setTimeout(() => startRecognition(next), 150);
          return;
        }
        setListening(false);
        push('ai', '🎤 এই device-এ বাংলা voice recognition সাপোর্ট করছে না। Chrome browser-এ smcmeal.me খুলে চেষ্টা করুন, অথবা লিখে বলুন।');
        return;
      }
      setListening(false);
      if (info.action === 'show-message') push('ai', info.message);
    };
    rec.onend = () => {
      setListening(false);
      const text = finalText.trim();
      if (text && !gotError) {
        setInput(text);
        setVoiceHint('🎤 শুনেছি! পাঠিয়ে দিচ্ছি… ভুল হলে লেখাটা ঠিক করে নিন।');
        if (autoSendTimerRef.current) clearTimeout(autoSendTimerRef.current);
        autoSendTimerRef.current = setTimeout(() => { void send(text); }, 900);
      } else if (!gotError && !userStoppedRef.current) {
        setVoiceHint('🎤 কিছু শুনতে পাইনি — আবার মাইক চেপে পরিষ্কার করে বলুন।');
      }
    };
    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
      return true;
    } catch (err) {
      console.warn('[smc-ai voice] start failed:', err, 'lang:', lang);
      setListening(false);
      const next = nextVoiceLang(lang);
      if (next) return startRecognition(next);
      push('ai', '🎤 Voice শুরু করা গেল না — আবার মাইক চাপুন, Chrome-এ সবচেয়ে ভালো কাজ করে, অথবা লিখে বলুন।');
      return false;
    }
  };

  const stopStreamTracks = () => {
    mediaStreamRef.current?.getTracks().forEach(t => t.stop());
    mediaStreamRef.current = null;
    if (recordTimerRef.current) { clearInterval(recordTimerRef.current); recordTimerRef.current = null; }
    if (recordAutoStopRef.current) { clearTimeout(recordAutoStopRef.current); recordAutoStopRef.current = null; }
  };

  const transcribeRecording = async (blob: Blob) => {
    if (blob.size === 0) {
      setVoiceState('idle');
      push('ai', describeRecordError('empty'));
      return;
    }
    if (blob.size > MAX_AUDIO_BYTES) {
      setVoiceState('idle');
      push('ai', describeRecordError('too-large'));
      return;
    }
    setVoiceState('transcribing');
    setVoiceHint('🎤 শুনেছি, বুঝছি… একটু অপেক্ষা করুন');
    try {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const { data, error } = await supabase.functions.invoke('smc-ai', {
        body: {
          action: 'transcribe',
          audioBase64: bytesToBase64(bytes),
          mimeType: normalizeAudioMime(blob.type),
        },
      });
      const transcript = typeof data?.transcript === 'string' ? data.transcript.trim() : '';
      if (error || !transcript) {
        const reason = typeof data?.reason === 'string' ? data.reason : 'transcribe_failed';
        console.warn('[smc-ai voice] transcribe failed:', reason);
        setVoiceState('idle');
        setVoiceHint('');
        push('ai', describeRecordError(reason));
        return;
      }
      setVoiceState('idle');
      setInput(transcript);
      setVoiceHint('🎤 শুনেছি! পাঠিয়ে দিচ্ছি… ভুল হলে লেখাটা ঠিক করে নিন।');
      if (autoSendTimerRef.current) clearTimeout(autoSendTimerRef.current);
      autoSendTimerRef.current = setTimeout(() => { void send(transcript); }, 900);
    } catch (err) {
      console.warn('[smc-ai voice] transcribe error:', err);
      setVoiceState('idle');
      setVoiceHint('');
      push('ai', describeRecordError('transcribe_failed'));
    }
  };

  const startRecording = async () => {
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
    } catch (err: any) {
      console.warn('[smc-ai voice] getUserMedia failed:', err?.name);
      push('ai', describeRecordError(err?.name || 'not-allowed'));
      return;
    }
    mediaStreamRef.current = stream;
    const mimeType = pickRecordingMimeType(
      m => typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m),
    );
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        audioBitsPerSecond: 64_000,
      });
    } catch (err) {
      console.warn('[smc-ai voice] MediaRecorder failed:', err);
      stopStreamTracks();
      push('ai', describeRecordError('unsupported'));
      return;
    }
    recordChunksRef.current = [];
    recorder.ondataavailable = e => {
      if (e.data && e.data.size > 0) recordChunksRef.current.push(e.data);
    };
    recorder.onerror = (e: any) => {
      console.warn('[smc-ai voice] recorder error:', e?.error?.name || e);
      stopStreamTracks();
      setVoiceState('idle');
      setVoiceHint('');
      push('ai', describeRecordError(e?.error?.name));
    };
    recorder.onstop = () => {
      const blob = new Blob(recordChunksRef.current, {
        type: recorder.mimeType || mimeType || 'audio/webm',
      });
      recordChunksRef.current = [];
      stopStreamTracks();
      void transcribeRecording(blob);
    };
    mediaRecRef.current = recorder;
    setRecordSecs(0);
    setVoiceState('recording');
    setVoiceHint('🔴 রেকর্ড হচ্ছে 0:00 — বাংলায় বলুন, শেষ হলে ■ stop চাপুন (সর্বোচ্চ ৩০ সেকেন্ড)');
    const startedAt = Date.now();
    recordTimerRef.current = setInterval(() => {
      const secs = Math.floor((Date.now() - startedAt) / 1000);
      setRecordSecs(secs);
      setVoiceHint(`🔴 রেকর্ড হচ্ছে ${formatRecordTime(secs)} — বাংলায় বলুন, শেষ হলে ■ stop চাপুন`);
    }, 500);
    recordAutoStopRef.current = setTimeout(() => {
      try { if (recorder.state !== 'inactive') recorder.stop(); } catch { /* noop */ }
    }, MAX_RECORD_MS);
    try {
      recorder.start(250);
    } catch (err) {
      console.warn('[smc-ai voice] recorder start failed:', err);
      stopStreamTracks();
      setVoiceState('idle');
      setVoiceHint('');
      push('ai', describeRecordError('unsupported'));
    }
  };

  const toggleVoice = async () => {
    if (voiceState === 'recording') {
      try { mediaRecRef.current?.stop(); } catch { /* noop */ }
      return;
    }
    if (voiceState === 'transcribing') return;
    if (listening) {
      userStoppedRef.current = true;
      try { recRef.current?.stop(); } catch { /* noop */ }
      setListening(false);
      setVoiceHint('');
      return;
    }
    // Recording is the primary path — it works in Brave, where Web
    // Speech API recognition throws a 'network' error. Speech
    // recognition only when MediaRecorder is unavailable.
    const mode = chooseVoiceMode({
      hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      hasGetUserMedia: !!navigator.mediaDevices?.getUserMedia,
      hasSpeechRecognition: !!getRecognition(),
    });
    if (mode === 'record') {
      await startRecording();
      return;
    }
    if (mode === 'unsupported') {
      push('ai', describeRecordError('unsupported'));
      return;
    }
    userStoppedRef.current = false;
    setVoiceHint('🎤 শুনছি… বাংলায় বলুন, যেমন "কালকে extra lunch চালু করে দাও"');
    startRecognition(VOICE_LANGS[0]);
  };

  const toggleVoiceReply = () => {
    setVoiceReply(prev => {
      const next = !prev;
      try { localStorage.setItem('smc-ai-voice-reply', next ? '1' : '0'); } catch { /* noop */ }
      if (!next && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
      return next;
    });
  };

  return (
    <>
      {/* Floating button — above the student bottom quick-action bar */}
      <button
        type="button"
        onClick={() => setOpen(v => !v)}
        aria-label="SMC AI সহকারী খুলুন"
        data-smc-ai="smc-ai-v6"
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
          className="smc-ai-panel fixed bottom-40 right-3 z-[65] flex h-[min(580px,70dvh)] w-[min(384px,calc(100vw-24px))] flex-col overflow-hidden rounded-2xl border border-sky-400/40 bg-canvas/95 shadow-[0_24px_64px_-16px_rgba(2,132,199,0.55)] backdrop-blur-xl md:bottom-24 md:right-4"
        >
          <div className="smc-ai-header flex items-center gap-2.5 px-4 py-3 text-white">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
              <Sparkles className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <p className="font-bengali text-sm font-bold leading-tight">SMC AI সহকারী</p>
              <p className="font-bengali text-[11px] text-white/85">মিল, পড়ালেখা, রুটিন — সবই জিজ্ঞেস করুন 🎤</p>
            </div>
            <button
              type="button"
              onClick={toggleVoiceReply}
              aria-label={voiceReply ? 'ভয়েস উত্তর বন্ধ করুন' : 'ভয়েস উত্তর চালু করুন'}
              title={voiceReply ? 'ভয়েস উত্তর: চালু' : 'ভয়েস উত্তর: বন্ধ'}
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/20"
            >
              {voiceReply ? <Volume2 className="h-5 w-5" /> : <VolumeX className="h-5 w-5 opacity-70" />}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="বন্ধ করুন"
              className="flex h-9 w-9 items-center justify-center rounded-full transition hover:bg-white/20"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div ref={scrollRef} className="flex-1 space-y-2.5 overflow-y-auto px-3 py-3">
            {msgs.length === 0 && (
              <div className="smc-ai-msg-ai max-w-[88%] whitespace-pre-line rounded-2xl rounded-bl-md px-3.5 py-2.5 font-bengali text-sm leading-relaxed">
                আসসালামু আলাইকুম! 👋 আমি SMC AI — মিলের কাজও করি, পড়ালেখায়ও সাহায্য করি। "কালকে extra lunch চালু করে দাও" বললে মিল সামলাব, আবার "আমার পড়ার রুটিন বানাও" বা "একটা topic বুঝিয়ে দাও" বললে সেটাও করে দেব। লিখে বা 🎤 মাইকে মুখে বলুন।
              </div>
            )}
            {msgs.map(m => (
              <div
                key={m.id}
                className={
                  m.role === 'user'
                    ? 'smc-ai-msg-user ml-auto max-w-[85%] whitespace-pre-line rounded-2xl rounded-br-md px-3.5 py-2.5 font-bengali text-sm leading-relaxed text-white'
                    : 'smc-ai-msg-ai max-w-[92%] rounded-2xl rounded-bl-md px-3.5 py-2.5 font-bengali text-sm leading-relaxed'
                }
              >
                {m.role === 'ai' ? <AiMarkdown text={m.text} /> : m.text}
                {m.role === 'ai' && m.text.length > 240 && (
                  <button
                    type="button"
                    onClick={() => { void navigator.clipboard?.writeText(m.text).catch(() => {}); }}
                    className="mt-1.5 flex items-center gap-1 rounded-full border border-sky-400/40 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-700 transition hover:bg-sky-500/20 dark:text-sky-300"
                  >
                    <Copy className="h-3 w-3" /> Copy করুন
                  </button>
                )}
              </div>
            ))}
            {busy && (
              <div className="smc-ai-msg-ai flex w-16 items-center justify-center gap-1 rounded-2xl rounded-bl-md px-3 py-3" aria-label="ভাবছি">
                <span className="smc-ai-dot" /><span className="smc-ai-dot" style={{ animationDelay: '150ms' }} /><span className="smc-ai-dot" style={{ animationDelay: '300ms' }} />
              </div>
            )}
{clarify && !busy && (
              <div className="space-y-1.5 pt-1">
                {/* Primary extra items first: গরু / খাসি / মুরগি — none pre-selected */}
                <div className="flex flex-wrap gap-1.5">
                  {clarify.options.filter(o => o.primary !== false).map(o => (
                    <button
                      key={o.label}
                      type="button"
                      onClick={() => void chooseClarify(o)}
                      className={`rounded-full font-bengali font-bold transition active:scale-95 ${
                        o.primary
                          ? 'min-h-[48px] bg-gradient-to-r from-rose-500 via-orange-500 to-amber-500 px-4 py-2.5 text-base text-white shadow-[0_8px_20px_-6px_rgba(244,63,94,0.65)] hover:brightness-110'
                          : 'min-h-[40px] border border-sky-400/50 bg-sky-500/15 px-3.5 py-2 text-sm font-semibold text-sky-700 hover:bg-sky-500/30 dark:text-sky-200'
                      }`}
                    >
                      {o.primary ? `🍖 ${o.label}` : o.label}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-1.5 pt-1">
                  <input
                    value={customExtra}
                    onChange={e => setCustomExtra(e.target.value.slice(0, 40))}
                    placeholder="তুমি কি চাও extra item-এ? নিজের item লিখুন"
                    className="min-h-[40px] flex-1 rounded-full border border-hairline bg-sunken px-3.5 font-bengali text-sm text-ink"
                  />
                  <button
                    type="button"
                    disabled={!customExtra.trim()}
                    onClick={() => {
                      const text = customExtra.trim();
                      setCustomExtra('');
                      void send(`extra lunch-এ ${text} দাও`);
                    }}
                    className="min-h-[40px] rounded-full bg-sky-500/20 px-3.5 font-bengali text-sm font-bold text-sky-700 transition active:scale-95 disabled:opacity-40 dark:text-sky-200"
                  >
                    Custom দাও
                  </button>
                </div>
                {clarify.options.some(o => o.primary === false) && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-bengali text-[11px] text-ink-muted">অন্যান্য:</span>
                    {clarify.options.filter(o => o.primary === false).map(o => (
                      <button
                        key={o.label}
                        type="button"
                        onClick={() => void chooseClarify(o)}
                        className="min-h-[34px] rounded-full border border-hairline bg-sunken px-3 py-1.5 font-bengali text-xs font-medium text-ink-secondary transition hover:bg-sky-500/15 active:scale-95"
                      >
                        🍳 {o.label}
                      </button>
                    ))}
                  </div>
                )}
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

          {voiceHint && (
            <p className="px-3 pb-1.5 font-bengali text-xs font-medium text-sky-700 dark:text-sky-300" role="status">
              {voiceHint}
            </p>
          )}

          <form
            className="flex items-center gap-2 border-t border-hairline px-3 py-2.5"
            onSubmit={e => { e.preventDefault(); void send(); }}
          >
            <button
              type="button"
              onClick={toggleVoice}
              aria-label={
                voiceState === 'recording' ? 'রেকর্ড বন্ধ করুন'
                : voiceState === 'transcribing' ? 'কথা বুঝছি'
                : listening ? 'শোনা বন্ধ করুন' : 'ভয়েসে বলুন'
              }
              title={voiceState === 'recording' ? 'Stop' : 'ভয়েসে বলুন'}
              className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition active:scale-95 ${
                voiceState === 'recording' || listening
                  ? 'smc-ai-mic-listening bg-rose-500'
                  : 'bg-gradient-to-br from-sky-500 to-violet-600'
              }`}
            >
              {voiceState === 'transcribing'
                ? <Loader2 className="h-5 w-5 animate-spin" />
                : voiceState === 'recording'
                  ? <Square className="h-5 w-5 fill-current" />
                  : <Mic className="h-5 w-5" />}
            </button>
            <input
              value={input}
              onChange={e => { if (autoSendTimerRef.current) clearTimeout(autoSendTimerRef.current); setInput(e.target.value); }}
              placeholder={
                voiceState === 'recording' ? `রেকর্ড হচ্ছে ${formatRecordTime(recordSecs)}…`
                : voiceState === 'transcribing' ? 'কথা বুঝছি…'
                : listening ? 'শুনছি…'
                : 'লিখুন… যেমন: kalke extra lunch chalu koro'
              }
              aria-label="SMC AI-কে বার্তা লিখুন"
              className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-hairline bg-sunken px-3.5 font-bengali text-sm text-ink outline-none placeholder:text-ink-muted focus:border-sky-400"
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

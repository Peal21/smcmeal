/**
 * SMC AI voice-input helpers (pure logic, unit-tested).
 * Speech recognition itself lives in SmcAiChat; this module maps
 * browser SpeechRecognition errors to clear Bengali guidance and
 * defines the language fallback chain.
 */

/** Try Bengali (Bangladesh) first, then generic Bengali, then English. */
export const VOICE_LANGS = ['bn-BD', 'bn', 'en-US'] as const;

export type VoiceErrorAction = 'retry-next-lang' | 'show-message' | 'ignore';

export interface VoiceErrorInfo {
  action: VoiceErrorAction;
  /** Bengali message to show the user (empty when action is ignore/retry). */
  message: string;
}

export function describeVoiceError(error: string | undefined, userStopped: boolean): VoiceErrorInfo {
  switch (error) {
    case 'language-not-supported':
      // bn-BD is not available on every device/browser — fall back.
      return { action: 'retry-next-lang', message: '' };
    case 'not-allowed':
    case 'service-not-allowed':
      return {
        action: 'show-message',
        message:
          '🎤 মাইকের অনুমতি পাইনি। Browser-এর address bar / site settings থেকে Microphone "Allow" করে আবার মাইক চাপুন। Facebook/Messenger-এর ভেতরের browser-এ মাইক কাজ নাও করতে পারে — Chrome-এ smcmeal.me খুলে চেষ্টা করুন, অথবা লিখে বলুন।',
      };
    case 'audio-capture':
      return {
        action: 'show-message',
        message:
          '🎤 মাইক পাওয়া যাচ্ছে না। অন্য app মাইক ব্যবহার করছে কিনা দেখুন, headphone খুলে আবার চেষ্টা করুন, অথবা লিখে বলুন।',
      };
    case 'network':
      return {
        action: 'show-message',
        message:
          '🎤 Voice recognition-এর জন্য internet লাগে, এখন network পাচ্ছি না। Connection ঠিক করে আবার মাইক চাপুন, অথবা লিখে বলুন।',
      };
    case 'no-speech':
      return {
        action: 'show-message',
        message: '🎤 কিছু শুনতে পাইনি — মাইক আবার চেপে একটু জোরে, পরিষ্কার করে বলুন।',
      };
    case 'aborted':
      return userStopped
        ? { action: 'ignore', message: '' }
        : {
            action: 'show-message',
            message: '🎤 শোনা মাঝপথে বন্ধ হয়ে গেছে — আবার মাইক চেপে বলুন।',
          };
    default:
      return {
        action: 'show-message',
        message: `🎤 Voice কাজ করল না (${error || 'unknown'}) — আবার চেষ্টা করুন, Chrome browser-এ সবচেয়ে ভালো কাজ করে, অথবা লিখে বলুন।`,
      };
  }
}

export function nextVoiceLang(current: string): string | null {
  const i = (VOICE_LANGS as readonly string[]).indexOf(current);
  return i >= 0 && i < VOICE_LANGS.length - 1 ? VOICE_LANGS[i + 1] : null;
}

/**
 * Record-and-transcribe path (smc-ai-v4).
 *
 * Web Speech API recognition depends on the browser vendor's speech
 * backend: Brave blocks Google's service, so webkitSpeechRecognition
 * throws a 'network' error there even with perfect internet. So the
 * reliable primary path is: record with MediaRecorder (works in
 * Brave/Chrome/Safari/Firefox), send the clip to the smc-ai edge
 * function, transcribe with Gemini free tier. SpeechRecognition is
 * only a fallback when MediaRecorder is unavailable.
 */

export const MAX_RECORD_MS = 30_000;
export const MAX_AUDIO_BYTES = 4_000_000; // 30s opus/aac is far below this

/** Preferred recording formats; Safari records mp4/aac, Chromium webm/opus. */
export const RECORDING_MIME_CANDIDATES = [
  'audio/webm;codecs=opus',
  'audio/webm',
  'audio/mp4',
  'audio/ogg;codecs=opus',
  'audio/ogg',
] as const;

export function pickRecordingMimeType(isTypeSupported: (mime: string) => boolean): string {
  for (const mime of RECORDING_MIME_CANDIDATES) {
    try {
      if (isTypeSupported(mime)) return mime;
    } catch { /* keep trying */ }
  }
  return ''; // let the browser choose its default
}

/** Strip codec params and normalise aliases for the transcribe API. */
export function normalizeAudioMime(mime: string | undefined | null): string {
  const base = (mime || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a') return 'audio/mp4';
  if (base === 'audio/mp3') return 'audio/mpeg';
  return base || 'audio/webm';
}

export type VoiceMode = 'record' | 'speech' | 'unsupported';

export function chooseVoiceMode(opts: {
  hasMediaRecorder: boolean;
  hasGetUserMedia: boolean;
  hasSpeechRecognition: boolean;
}): VoiceMode {
  // Recording first: it works in Brave and every modern browser,
  // unlike SpeechRecognition's vendor backend.
  if (opts.hasMediaRecorder && opts.hasGetUserMedia) return 'record';
  if (opts.hasSpeechRecognition) return 'speech';
  return 'unsupported';
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function formatRecordTime(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Bengali guidance for recording / transcription failures. */
export function describeRecordError(code: string | undefined): string {
  switch (code) {
    case 'NotAllowedError':
    case 'SecurityError':
    case 'not-allowed':
      return '🎤 মাইকের অনুমতি পাইনি। Browser-এর address bar / site settings থেকে Microphone "Allow" করে আবার মাইক চাপুন। Facebook/Messenger-এর ভেতরের browser-এ মাইক কাজ নাও করতে পারে — Brave/Chrome/Safari-তে smcmeal.me খুলে চেষ্টা করুন, অথবা লিখে বলুন।';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'no-mic':
      return '🎤 এই device-এ মাইক পাওয়া যাচ্ছে না। Headphone/mic ঠিকমতো লাগানো আছে কিনা দেখুন, অথবা লিখে বলুন।';
    case 'NotReadableError':
    case 'TrackStartError':
      return '🎤 মাইক অন্য app ব্যবহার করছে মনে হচ্ছে। অন্য call/recording বন্ধ করে আবার চেষ্টা করুন, অথবা লিখে বলুন।';
    case 'unsupported':
      return '🎤 দুঃখিত, এই browser-এ voice recording সাপোর্ট করে না। Brave/Chrome/Safari-তে smcmeal.me খুলে চেষ্টা করুন — লিখে বললেও আমি সব বুঝব, যেমন "কালকে extra lunch চালু করে দাও"।';
    case 'too-large':
      return '🎤 Recording-টা অনেক বড় হয়ে গেছে। ছোট করে, ৩০ সেকেন্ডের মধ্যে বলে আবার চেষ্টা করুন।';
    case 'empty':
    case 'no-speech':
      return '🎤 কিছু শুনতে পাইনি — মাইক আবার চেপে একটু জোরে, পরিষ্কার করে বলুন, তারপর stop চাপুন।';
    case 'rate_limited':
      return '🎤 এই ঘণ্টায় voice-এর limit শেষ। একটু পরে আবার চেষ্টা করুন, অথবা এখন লিখে বলুন।';
    case 'no_key':
    case 'unavailable':
      return '🎤 Voice transcription এখন চালু নেই। লিখে বলুন — আমি সব বুঝব।';
    case 'transcribe_failed':
    case 'provider_error':
    case 'bad_output':
      return '🎤 কথাটা লেখায় বদলাতে পারলাম না। Internet connection দেখে আবার মাইক চেপে বলুন, অথবা লিখে বলুন।';
    default:
      return `🎤 Voice কাজ করল না (${code || 'unknown'}) — আবার মাইক চেপে বলুন, অথবা লিখে বলুন।`;
  }
}

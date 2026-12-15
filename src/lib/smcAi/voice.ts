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

import { describe, expect, it } from 'vitest';
import {
  VOICE_LANGS, describeVoiceError, nextVoiceLang,
  pickRecordingMimeType, normalizeAudioMime, chooseVoiceMode,
  bytesToBase64, formatRecordTime, describeRecordError,
  MAX_RECORD_MS, MAX_AUDIO_BYTES,
} from '@/lib/smcAi/voice';

describe('SMC AI voice helpers', () => {
  it('tries bn-BD first, then bn, then en-US', () => {
    expect(VOICE_LANGS[0]).toBe('bn-BD');
    expect(nextVoiceLang('bn-BD')).toBe('bn');
    expect(nextVoiceLang('bn')).toBe('en-US');
    expect(nextVoiceLang('en-US')).toBeNull();
  });

  it('retries with next language when bn-BD unsupported', () => {
    expect(describeVoiceError('language-not-supported', false).action).toBe('retry-next-lang');
  });

  it('explains mic permission denial in Bengali', () => {
    const info = describeVoiceError('not-allowed', false);
    expect(info.action).toBe('show-message');
    expect(info.message).toContain('অনুমতি');
  });

  it('explains network and audio-capture failures', () => {
    expect(describeVoiceError('network', false).message).toContain('internet');
    expect(describeVoiceError('audio-capture', false).message).toContain('মাইক');
  });

  it('ignores aborted when user stopped, explains otherwise', () => {
    expect(describeVoiceError('aborted', true).action).toBe('ignore');
    expect(describeVoiceError('aborted', false).action).toBe('show-message');
  });

  it('never stays silent on unknown errors', () => {
    const info = describeVoiceError('something-new', false);
    expect(info.action).toBe('show-message');
    expect(info.message.length).toBeGreaterThan(10);
  });

  it('picks webm/opus first, mp4 for Safari, empty for browser default', () => {
    expect(pickRecordingMimeType(() => true)).toBe('audio/webm;codecs=opus');
    expect(pickRecordingMimeType(m => m === 'audio/mp4')).toBe('audio/mp4');
    expect(pickRecordingMimeType(m => m === 'audio/ogg;codecs=opus')).toBe('audio/ogg;codecs=opus');
    expect(pickRecordingMimeType(() => false)).toBe('');
    expect(pickRecordingMimeType(() => { throw new Error('nope'); })).toBe('');
  });

  it('normalises recording mime types for transcription', () => {
    expect(normalizeAudioMime('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(normalizeAudioMime('audio/mp4')).toBe('audio/mp4');
    expect(normalizeAudioMime('audio/x-m4a')).toBe('audio/mp4');
    expect(normalizeAudioMime('')).toBe('audio/webm');
    expect(normalizeAudioMime(undefined)).toBe('audio/webm');
  });

  it('records first (Brave-safe), speech recognition only as fallback', () => {
    expect(chooseVoiceMode({ hasMediaRecorder: true, hasGetUserMedia: true, hasSpeechRecognition: true })).toBe('record');
    expect(chooseVoiceMode({ hasMediaRecorder: true, hasGetUserMedia: true, hasSpeechRecognition: false })).toBe('record');
    expect(chooseVoiceMode({ hasMediaRecorder: false, hasGetUserMedia: true, hasSpeechRecognition: true })).toBe('speech');
    expect(chooseVoiceMode({ hasMediaRecorder: true, hasGetUserMedia: false, hasSpeechRecognition: true })).toBe('speech');
    expect(chooseVoiceMode({ hasMediaRecorder: false, hasGetUserMedia: false, hasSpeechRecognition: false })).toBe('unsupported');
  });

  it('base64-encodes audio bytes in chunks', () => {
    expect(bytesToBase64(new Uint8Array([104, 105]))).toBe('aGk=');
    const big = new Uint8Array(100_000).fill(65);
    expect(atob(bytesToBase64(big)).length).toBe(100_000);
  });

  it('formats recording timer and caps duration/size', () => {
    expect(formatRecordTime(0)).toBe('0:00');
    expect(formatRecordTime(7)).toBe('0:07');
    expect(formatRecordTime(30)).toBe('0:30');
    expect(MAX_RECORD_MS).toBe(30_000);
    expect(MAX_AUDIO_BYTES).toBeGreaterThan(1_000_000);
  });

  it('explains recording/transcription failures in Bengali', () => {
    expect(describeRecordError('NotAllowedError')).toContain('অনুমতি');
    expect(describeRecordError('NotFoundError')).toContain('মাইক');
    expect(describeRecordError('unsupported')).toContain('Brave');
    expect(describeRecordError('empty')).toContain('শুনতে পাইনি');
    expect(describeRecordError('transcribe_failed')).toContain('লেখায় বদলাতে');
    expect(describeRecordError('rate_limited')).toContain('limit');
    expect(describeRecordError('whatever').length).toBeGreaterThan(10);
  });
});

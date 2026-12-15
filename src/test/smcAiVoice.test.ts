import { describe, expect, it } from 'vitest';
import { VOICE_LANGS, describeVoiceError, nextVoiceLang } from '@/lib/smcAi/voice';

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
});

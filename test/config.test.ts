import { expect, it } from 'vitest';
import { configSchema } from '../src/config.js';

it('accepts defaults and rejects removed channel settings, unknown keys, and oversized limits', () => {
  expect(configSchema.safeParse({}).success).toBe(true);
  for (const value of [
    { channelIds: ['123456789012345678'] },
    { includeThreads: true },
    { typo: true },
    { maxImageBytes: 52_428_801 },
  ]) {
    expect(configSchema.safeParse(value).success).toBe(false);
  }
});

it('validates result message types and Discord message length', () => {
  expect(configSchema.safeParse({ detectedMessage: 'x'.repeat(2000), notDetectedMessage: null }).success).toBe(true);
  expect(configSchema.safeParse({ detectedMessage: 'x'.repeat(2001) }).success).toBe(false);
  expect(configSchema.safeParse({ notDetectedMessage: false }).success).toBe(false);
});

it('keeps author notifications opt-in and validates the setting', () => {
  expect(configSchema.parse({}).mentionAuthor).toBe(false);
  expect(configSchema.parse({ mentionAuthor: true }).mentionAuthor).toBe(true);
  expect(configSchema.safeParse({ mentionAuthor: 'true' }).success).toBe(false);
});

import { expect, it } from 'vitest';
import { configSchema } from '../src/config.js';

it('rejects empty channels, unknown settings, numeric IDs, and oversized limits', () => {
  for (const value of [
    { channelIds: [] },
    { channelIds: [123] },
    { channelIds: ['123456789012345678'], typo: true },
    { channelIds: ['123456789012345678'], maxImageBytes: 52_428_801 },
  ]) {
    expect(configSchema.safeParse(value).success).toBe(false);
  }
});

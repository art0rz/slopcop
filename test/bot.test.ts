import { expect, it, vi } from 'vitest';
import { configSchema } from '../src/config.js';
import { createMessageHandler } from '../src/bot.js';
import type { IncomingMessage } from '../src/bot.js';
import { resultSchema } from '../src/provenance.js';
import { WorkQueue } from '../src/queue.js';

const channelId = '123456789012345678';
const config = configSchema.parse({ channelIds: [channelId] });
const result = resultSchema.parse({ object: 'content_provenance_check', created_at: 1, results: [
  { type: 'c2pa', outcome: 'not_detected', validation_state: 'invalid', issuer: null, model: null, generated_at: null },
  { type: 'synthid', outcome: 'detected', model: null, generated_at: null },
] });
const attachment = { name: 'image.png', contentType: 'image/png', size: 3, url: 'https://cdn.discordapp.com/attachments/1/2/image.png' };
function message(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return { channelId, parentId: null, isThread: false, isGuild: true, isBot: false, attachments: [attachment], reply: vi.fn<IncomingMessage['reply']>().mockResolvedValue(undefined), ...overrides };
}

  it('filters bots, DMs, other channels, and threads by default', async () => {
    const check = vi.fn().mockResolvedValue(result);
    const download = vi.fn().mockResolvedValue(new Uint8Array(3));
    const handle = createMessageHandler(config, check, download);
    for (const overrides of [{ isBot: true }, { isGuild: false }, { channelId: 'other' }, { channelId: 'thread', isThread: true, parentId: channelId }]) await handle(message(overrides));
    expect(download).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });
  it('checks every supported attachment, including opted-in threads', async () => {
    const check = vi.fn().mockResolvedValue(result);
    const download = vi.fn().mockResolvedValue(new Uint8Array(3));
    const input = message({ channelId: 'thread', parentId: channelId, isThread: true, attachments: [attachment, { ...attachment, name: 'a.webp', contentType: 'image/webp' }, { ...attachment, name: 'a.gif', contentType: 'image/gif' }] });
    await createMessageHandler({ ...config, includeThreads: true }, check, download)(input);
    expect(check).toHaveBeenCalledTimes(2);
    expect(input.reply).toHaveBeenCalledTimes(2);
  });
  it('skips large images and continues after an individual API failure', async () => {
    const check = vi.fn().mockRejectedValueOnce(new Error('secret')).mockResolvedValue(result);
    const input = message({ attachments: [{ ...attachment, size: config.maxImageBytes + 1 }, attachment, attachment] });
    await createMessageHandler(config, check, vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
    expect(check).toHaveBeenCalledTimes(2);
    expect(input.reply).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(vi.mocked(input.reply).mock.calls)).not.toContain('secret');
  });
it('bounds concurrency and backlog and recovers after failed work', async () => {
  const onError = vi.fn();
  const queue = new WorkQueue(1, 1, onError);
  let release: (() => void) | undefined;
  const blocked = new Promise<void>((resolve) => { release = resolve; });
  const next = vi.fn().mockResolvedValue(undefined);
  expect(queue.add(async () => { await blocked; throw new Error('failure'); })).toBe(true);
  expect(queue.add(next)).toBe(true);
  expect(queue.add(next)).toBe(false);
  expect(next).not.toHaveBeenCalled();
  release?.();
  await vi.waitFor(() => expect(next).toHaveBeenCalledTimes(1));
  expect(onError).toHaveBeenCalledTimes(1);
  queue.close();
  expect(queue.add(next)).toBe(false);
});

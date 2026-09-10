import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { configSchema } from '../src/config.js';
import { createMessageHandler } from '../src/bot.js';
import type { IncomingMessage } from '../src/bot.js';
import { resultSchema } from '../src/provenance.js';
import { WorkQueue } from '../src/queue.js';

const channelId = '123456789012345678';
const config = configSchema.parse({});
const result = resultSchema.parse({ object: 'content_provenance_check', created_at: 1, results: [
  { type: 'c2pa', outcome: 'not_detected', validation_state: 'invalid', issuer: null, model: null, generated_at: null },
  { type: 'synthid', outcome: 'detected', model: null, generated_at: null },
] });
const attachment = { name: 'image.png', contentType: 'image/png', size: 3, url: 'https://cdn.discordapp.com/attachments/1/2/image.png' };
function message(overrides: Partial<IncomingMessage> = {}): IncomingMessage {
  return { channelId, parentId: null, isThread: false, isGuild: true, isOwnMessage: false, attachments: [attachment], deleteOriginal: vi.fn<IncomingMessage['deleteOriginal']>().mockResolvedValue(undefined), directMessage: vi.fn<NonNullable<IncomingMessage['directMessage']>>().mockResolvedValue(undefined), reply: vi.fn<IncomingMessage['reply']>().mockResolvedValue(undefined), ...overrides };
}

  it('filters only own messages and DMs', async () => {
    const check = vi.fn().mockResolvedValue(result);
    const download = vi.fn().mockResolvedValue(new Uint8Array(3));
    const handle = createMessageHandler(config, check, download);
    for (const overrides of [{ isOwnMessage: true }, { isGuild: false }]) await handle(message(overrides));
    expect(download).not.toHaveBeenCalled();
    expect(check).not.toHaveBeenCalled();
  });
  it('checks every supported attachment, including threads', async () => {
    const check = vi.fn().mockResolvedValue(result);
    const download = vi.fn().mockResolvedValue(new Uint8Array(3));
    const input = message({ channelId: 'thread', parentId: channelId, isThread: true, attachments: [attachment, { ...attachment, name: 'a.webp', contentType: 'image/webp' }, { ...attachment, name: 'a.gif', contentType: 'image/gif' }] });
    await createMessageHandler(config, check, download)(input);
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

 beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('logs receipt and successful checks with independent signal outcomes', async () => {
  await createMessageHandler(config, vi.fn().mockResolvedValue(result), vi.fn().mockResolvedValue(new Uint8Array(3)))(message({ messageId: 'message-1' }));
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('"event":"image_received"'));
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('"event":"provenance_check_succeeded"'));
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('"messageId":"message-1"'));
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('"outcome":"not_detected"'));
  expect(console.error).not.toHaveBeenCalled();
});

it('distinguishes download and provenance failures without logging raw errors', async () => {
  const check = vi.fn().mockRejectedValue(new Error('sensitive-error-data'));
  await createMessageHandler(config, check, vi.fn().mockRejectedValue(new Error('signed-url-secret')))(message());
  expect(check).not.toHaveBeenCalled();
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"event":"image_download_failed"'));
  await createMessageHandler(config, check, vi.fn().mockResolvedValue(new Uint8Array(3)))(message());
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('"event":"provenance_check_failed"'));
  const logs = JSON.stringify(vi.mocked(console.error).mock.calls);
  expect(logs).not.toContain('sensitive-error-data');
  expect(logs).not.toContain('signed-url-secret');
  expect(console.info).not.toHaveBeenCalledWith(expect.stringContaining('"event":"provenance_check_succeeded"'));
});

it('processes accessible channels and threads without channel configuration', async () => {
  const check = vi.fn().mockResolvedValue(result);
  const handle = createMessageHandler(configSchema.parse({}), check, vi.fn().mockResolvedValue(new Uint8Array(3)));
  await handle(message({ channelId: 'another-channel' }));
  await handle(message({ channelId: 'thread', parentId: 'another-channel', isThread: true }));
  expect(check).toHaveBeenCalledTimes(2);
  await handle(message({ isOwnMessage: true }));
  await handle(message({ isGuild: false }));
  expect(check).toHaveBeenCalledTimes(2);
});

it('chooses detected if any signal is detected and not-detected otherwise', async () => {
  const noSignals = { ...result, results: result.results.map((signal) => ({ ...signal, outcome: 'not_detected' as const })) };
  const check = vi.fn().mockResolvedValueOnce(result).mockResolvedValueOnce(noSignals);
  const input = message({ attachments: [attachment, attachment] });
  await createMessageHandler(configSchema.parse({ detectedMessage: 'Custom detected!', notDetectedMessage: 'Custom not detected.' }), check, vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(input.reply).toHaveBeenNthCalledWith(1, 'Custom detected!');
  expect(input.reply).toHaveBeenNthCalledWith(2, 'Custom not detected.');
});

it.each([null, '', '   '])('suppresses both result replies for %j but still checks and logs every image', async (text) => {
  const noSignals = { ...result, results: result.results.map((signal) => ({ ...signal, outcome: 'not_detected' as const })) };
  const check = vi.fn().mockResolvedValueOnce(result).mockResolvedValueOnce(noSignals);
  const input = message({ attachments: [attachment, attachment] });
  await createMessageHandler(configSchema.parse({ detectedMessage: text, notDetectedMessage: text }), check, vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(check).toHaveBeenCalledTimes(2);
  expect(input.reply).not.toHaveBeenCalled();
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining('provenance_check_succeeded'));
});

it('still reports failures when successful result replies are disabled', async () => {
  const input = message();
  await createMessageHandler(configSchema.parse({ detectedMessage: null, notDetectedMessage: null }), vi.fn().mockRejectedValue(new Error('failure')), vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(input.reply).toHaveBeenCalledWith('Could not download or verify this image.');
});

it('sends private results only to the author in DM mode', async () => {
  const input = message();
  await createMessageHandler(configSchema.parse({ replyMode: 'dm', detectedMessage: 'Private result' }), vi.fn().mockResolvedValue(result), vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(input.directMessage).toHaveBeenCalledWith('Private result');
  expect(input.reply).not.toHaveBeenCalled();
});

it('does not publicly disclose results if DMs fail and continues with later images', async () => {
  const send = vi.fn<NonNullable<IncomingMessage['directMessage']>>().mockRejectedValueOnce(new Error('blocked')).mockResolvedValue(undefined);
  const input = message({ directMessage: send, attachments: [attachment, attachment] });
  await createMessageHandler(configSchema.parse({ replyMode: 'dm' }), vi.fn().mockResolvedValue(result), vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(send).toHaveBeenCalledTimes(2);
  expect(input.reply).not.toHaveBeenCalled();
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('reply_failed'));
});

it('skips DM delivery for nonhuman authors without skipping checks', async () => {
  const check = vi.fn().mockResolvedValue(result);
  const input = message({ directMessage: null });
  await createMessageHandler(configSchema.parse({ replyMode: 'dm' }), check, vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(check).toHaveBeenCalledTimes(1);
  expect(input.reply).not.toHaveBeenCalled();
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('no_human_recipient'));
});

it('respects suppression and sends errors privately in DM mode', async () => {
  const input = message({ attachments: [attachment, attachment] });
  const check = vi.fn().mockResolvedValueOnce(result).mockRejectedValueOnce(new Error('failure'));
  await createMessageHandler(configSchema.parse({ replyMode: 'dm', detectedMessage: null }), check, vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(input.directMessage).toHaveBeenCalledExactlyOnceWith('Could not download or verify this image.');
  expect(input.reply).not.toHaveBeenCalled();
});

it('keeps channel replies as the default without sending DMs', async () => {
  const input = message();
  await createMessageHandler(config, vi.fn().mockResolvedValue(result), vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(input.reply).toHaveBeenCalledTimes(1);
  expect(input.directMessage).not.toHaveBeenCalled();
});

it('deletes once after checking all images, even with replies suppressed', async () => {
  const input = message({ attachments: [attachment, attachment] });
  const check = vi.fn().mockResolvedValue(result);
  await createMessageHandler(configSchema.parse({ deleteOnDetected: true, detectedMessage: null }), check, vi.fn().mockResolvedValue(new Uint8Array(3)))(input);
  expect(check).toHaveBeenCalledTimes(2);
  expect(input.deleteOriginal).toHaveBeenCalledTimes(1);
  expect(input.reply).not.toHaveBeenCalled();
  expect(vi.mocked(input.deleteOriginal).mock.invocationCallOrder[0]).toBeGreaterThan(check.mock.invocationCallOrder[1] ?? 0);
});

it('never deletes by default or for negative, failed, or skipped checks', async () => {
  const download = vi.fn().mockResolvedValue(new Uint8Array(3));
  const normal = message();
  await createMessageHandler(config, vi.fn().mockResolvedValue(result), download)(normal);
  expect(normal.deleteOriginal).not.toHaveBeenCalled();
  const noSignals = { ...result, results: result.results.map((signal) => ({ ...signal, outcome: 'not_detected' as const })) };
  const input = message({ attachments: [attachment, attachment, { ...attachment, size: config.maxImageBytes + 1 }] });
  await createMessageHandler(configSchema.parse({ deleteOnDetected: true }), vi.fn().mockResolvedValueOnce(noSignals).mockRejectedValueOnce(new Error('failure')), download)(input);
  expect(input.deleteOriginal).not.toHaveBeenCalled();
});

it.each(['channel', 'dm'] as const)('still deletes when %s delivery fails and handles deletion failure', async (replyMode) => {
  const input = message({ reply: vi.fn().mockRejectedValue(new Error('blocked')), directMessage: vi.fn().mockRejectedValue(new Error('blocked')), deleteOriginal: vi.fn().mockRejectedValue(new Error('missing permission')) });
  await expect(createMessageHandler(configSchema.parse({ deleteOnDetected: true, replyMode }), vi.fn().mockResolvedValue(result), vi.fn().mockResolvedValue(new Uint8Array(3)))(input)).resolves.toBeUndefined();
  expect(input.deleteOriginal).toHaveBeenCalledTimes(1);
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('original_message_delete_failed'));
});

it('counts both signals once per image and deletes once per message', async () => {
  const { Stats } = await import('../src/stats.js');
  const stats = new Stats(null, 'config.json');
  const check = vi.fn().mockResolvedValue({ ...result, results: result.results.map((signal) => ({ ...signal, outcome: 'detected' })) });
  const input = message({ serverId: '123', attachments: [attachment, attachment] });
  await createMessageHandler(configSchema.parse({ deleteOnDetected: true }), check, vi.fn().mockResolvedValue(new Uint8Array(3)), console, stats)(input);
  expect(stats.get('123')).toMatchObject({ imagesReceived: 2, checksSucceeded: 2, checksFailed: 0, imagesDetected: 2, imagesNotDetected: 0, c2paDetections: 2, synthidDetections: 2, messagesDeleted: 1 });
});

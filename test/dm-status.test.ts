import { Events, GatewayIntentBits, Partials } from 'discord.js';
import type { ClientEvents } from 'discord.js';
import { expect, it, vi } from 'vitest';
import { Stats } from '../src/stats.js';
import { createBot } from '../src/bot.js';
import { configSchema } from '../src/config.js';

it('receives uncached DMs, replies to humans, ignores bots, and handles delivery failures', async () => {
  const signals = vi.spyOn(process, 'once').mockReturnValue(process);
  const check = vi.fn();
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const stats = new Stats(null, 'config.json');
  const client = createBot(configSchema.parse({}), check, logger, stats);
  signals.mockRestore();
  try {
    expect(client.options.intents.has(GatewayIntentBits.DirectMessages)).toBe(true);
    expect(client.options.partials).toContain(Partials.Channel);
    const reply = vi.fn().mockResolvedValue(undefined);
    const message = { id: 'message', channelId: 'dm', inGuild: () => false, author: { bot: false }, reply };
    client.emit(Events.MessageCreate, message as unknown as ClientEvents[Events.MessageCreate][0]);
    await Promise.resolve();
    expect(JSON.stringify(reply.mock.calls)).toContain('SlopCop');
    expect(JSON.stringify(reply.mock.calls)).toContain('online and operational');
    expect(JSON.stringify(reply.mock.calls)).not.toContain('Uptime:');
    expect(JSON.stringify(reply.mock.calls)).not.toContain('Last start:');
    reply.mockClear();
    client.emit(Events.MessageCreate, { ...message, author: { bot: true } } as unknown as ClientEvents[Events.MessageCreate][0]);
    expect(reply).not.toHaveBeenCalled();
    expect(stats.dmsReceived).toBe(1);
    reply.mockRejectedValue(new Error('private error details'));
    client.emit(Events.MessageCreate, message as unknown as ClientEvents[Events.MessageCreate][0]);
    await Promise.resolve();
    await vi.waitFor(() => expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('dm_status_reply_failed')));
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('private error details');
    expect(check).not.toHaveBeenCalled();
    expect(stats.dmsReceived).toBe(2);
  } finally {
    await client.destroy();
  }
});

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Guild } from 'discord.js';
import { expect, it, vi } from 'vitest';
import { Stats, reportStats } from '../src/stats.js';

it('persists isolated server counters across restarts without event history', () => {
  const directory = mkdtempSync(join(tmpdir(), 'stats-'));
  try {
    const path = join(directory, 'stats.json');
    const stats = new Stats(path, 'config.json');
    stats.receiveDm();
    stats.increment('123', 'imagesReceived');
    stats.increment('123', 'imagesReceived');
    stats.increment('456', 'checksFailed');
    const restored = new Stats(path, 'config.json');
    expect(restored.get('123').imagesReceived).toBe(2);
    expect(restored.dmsReceived).toBe(1);
    expect(restored.get('456').imagesReceived).toBe(0);
    expect(restored.get('456').checksFailed).toBe(1);
    expect(readFileSync(path, 'utf8')).not.toContain('messageId');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
it('shows only freshly authorized mutual servers and fails closed on lookup errors', async () => {
  const guild = (id: string, permitted: boolean, fail = false): Guild => ({
    id, name: 'Mod Server', roles: { fetch: vi.fn().mockResolvedValue(undefined) },
    members: { fetch: fail ? vi.fn().mockRejectedValue(new Error('unavailable')) : vi.fn().mockResolvedValue({ permissions: { has: () => permitted } }) },
  }) as unknown as Guild;
  const allowed = guild('123', true);
  const send = vi.fn().mockResolvedValue(undefined);
  await reportStats([allowed, guild('456', false), guild('789', true, true)], 'user', new Stats(null, 'config.json'), send, Date.now());
  expect(send).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(send.mock.calls)).toContain('Uptime:');
  expect(JSON.stringify(send.mock.calls)).toContain('Last start:');
  expect(JSON.stringify(send.mock.calls)).toContain('Stats for [Mod Server](https://discord.com/channels/123)');
  expect(JSON.stringify(send.mock.calls)).not.toContain('456');
  expect(JSON.stringify(send.mock.calls)).not.toContain('789');
  // eslint-disable-next-line @typescript-eslint/unbound-method -- inspecting a mocked method, not calling it
  expect(allowed.members.fetch).toHaveBeenCalledWith({ user: 'user', force: true });
});

it('sends no counters or runtime information when no server authorizes the user', async () => {
  const guild = {
    id: '123', roles: { fetch: vi.fn().mockResolvedValue(undefined) },
    members: { fetch: vi.fn().mockResolvedValue({ permissions: { has: () => false } }) },
  } as unknown as Guild;
  const send = vi.fn().mockResolvedValue(undefined);
  await reportStats([guild], 'user', new Stats(null, 'config.json'), send, Date.now());
  expect(send).not.toHaveBeenCalled();
});

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PermissionFlagsBits } from 'discord.js';
import type { Guild } from 'discord.js';
import type { Logger } from './logger.js';

const counter = z.number().int().nonnegative().safe();
const countersSchema = z.strictObject({
  imagesReceived: counter, checksSucceeded: counter, checksFailed: counter,
  imagesDetected: counter, imagesNotDetected: counter, c2paDetections: counter,
  synthidDetections: counter, downloadsFailed: counter, imagesSkipped: counter,
  messagesDeleted: counter, deletionFailures: counter,
});
const schema = z.strictObject({ version: z.literal(1), servers: z.record(z.string().regex(/^\d+$/), countersSchema) });
export type Counters = z.infer<typeof countersSchema>;
const empty = (): Counters => ({ imagesReceived: 0, checksSucceeded: 0, checksFailed: 0, imagesDetected: 0, imagesNotDetected: 0, c2paDetections: 0, synthidDetections: 0, downloadsFailed: 0, imagesSkipped: 0, messagesDeleted: 0, deletionFailures: 0 });

export class Stats {
  private data: z.infer<typeof schema> = { version: 1, servers: {} };
  private readonly path: string | null;
  constructor(file: string | null, configPath: string, private readonly logger: Logger = console) {
    this.path = file ? resolve(dirname(resolve(configPath)), file) : null;
    if (this.path) {
      try {
        if (existsSync(this.path)) this.data = schema.parse(JSON.parse(readFileSync(this.path, 'utf8')));
        this.save();
      } catch { throw new Error('Cannot load or save statsFile. Check its format, path, and permissions.'); }
    }
  }
  get(serverId: string): Counters { return { ...(this.data.servers[serverId] ?? empty()) }; }
  increment(serverId: string | undefined, key: keyof Counters): void {
    if (!serverId) return;
    const counters = this.data.servers[serverId] ??= empty();
    counters[key]++;
    try { this.save(); } catch { this.logger.error('Could not save statistics; counters remain available in memory.'); }
  }
  private save(): void {
    if (!this.path) return;
    mkdirSync(dirname(this.path), { recursive: true });
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temporary, `${JSON.stringify(this.data, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
      renameSync(temporary, this.path);
    } finally { rmSync(temporary, { force: true }); }
  }
}

export async function reportStats(guilds: Iterable<Guild>, userId: string, stats: Stats, send: (content: string) => Promise<unknown>, startedAt?: number): Promise<void> {
  for (const guild of guilds) {
    // Refresh roles and membership; never authorize using only cached membership.
    const authorized = await (async () => {
      try {
        await guild.roles.fetch();
        const member = await guild.members.fetch({ user: userId, force: true });
        return member.permissions.has(PermissionFlagsBits.ManageGuild);
      } catch { return false; }
    })();
    if (!authorized) continue;
    const c = stats.get(guild.id);
    const seconds = startedAt === undefined ? 0 : Math.floor((Date.now() - startedAt) / 1000);
    const runtime = startedAt === undefined ? '' : `Uptime: ${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m ${seconds % 60}s\nLast start: ${new Date(startedAt).toISOString()}\n`;
    await send(`${runtime}Server ${guild.id}\nImages received: ${c.imagesReceived}\nChecks succeeded / failed: ${c.checksSucceeded} / ${c.checksFailed}\nImages detected / not detected: ${c.imagesDetected} / ${c.imagesNotDetected}\nC2PA / SynthID detections: ${c.c2paDetections} / ${c.synthidDetections}\nDownloads failed: ${c.downloadsFailed}\nImages skipped: ${c.imagesSkipped}\nMessages deleted / deletion failures: ${c.messagesDeleted} / ${c.deletionFailures}`);
  }
}

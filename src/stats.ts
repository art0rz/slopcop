import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { escapeMarkdown, PermissionFlagsBits } from 'discord.js';
import type { Guild } from 'discord.js';
import type { Logger } from './logger.js';

const counter = z.number().int().nonnegative().safe();
const countersSchema = z.strictObject({
  imagesReceived: counter, checksSucceeded: counter, checksFailed: counter,
  imagesDetected: counter, imagesNotDetected: counter, c2paDetections: counter,
  synthidDetections: counter, downloadsFailed: counter, imagesSkipped: counter,
  messagesDeleted: counter, deletionFailures: counter,
});
const schema = z.strictObject({ version: z.literal(1), dmsReceived: counter.default(0), servers: z.record(z.string().regex(/^\d+$/), countersSchema) });
export type Counters = z.infer<typeof countersSchema>;
const empty = (): Counters => ({ imagesReceived: 0, checksSucceeded: 0, checksFailed: 0, imagesDetected: 0, imagesNotDetected: 0, c2paDetections: 0, synthidDetections: 0, downloadsFailed: 0, imagesSkipped: 0, messagesDeleted: 0, deletionFailures: 0 });

export class Stats {
  private data: z.infer<typeof schema> = { version: 1, dmsReceived: 0, servers: {} };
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
  get dmsReceived(): number { return this.data.dmsReceived; }
  receiveDm(): void {
    this.data.dmsReceived++;
    try { this.save(); } catch { this.logger.error('Could not save statistics; counters remain available in memory.'); }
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
    const rows: [string, string][] = [];
    if (startedAt !== undefined) {
      rows.push(
        ['Uptime:', `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m ${seconds % 60}s`],
        ['Last start:', new Date(startedAt).toISOString()],
      );
    }
    rows.push(
      ['DMs received (bot total):', String(stats.dmsReceived)],
      ['Server:', guild.id],
      ['Images received:', String(c.imagesReceived)],
      ['Checks succeeded / failed:', `${c.checksSucceeded} / ${c.checksFailed}`],
      ['Images detected / not detected:', `${c.imagesDetected} / ${c.imagesNotDetected}`],
      ['C2PA / SynthID detections:', `${c.c2paDetections} / ${c.synthidDetections}`],
      ['Downloads failed:', String(c.downloadsFailed)],
      ['Images skipped:', String(c.imagesSkipped)],
      ['Messages deleted / deletion failures:', `${c.messagesDeleted} / ${c.deletionFailures}`],
    );
    const width = Math.max(...rows.map(([label]) => label.length));
    const table = rows.map(([label, value]) => `${label.padEnd(width)} ${value}`).join('\n');
    const name = escapeMarkdown(guild.name.replace(/[\r\n]/g, ' '));
    await send(`Stats for [${name}](https://discord.com/channels/${guild.id})\n\`\`\`text\n${table}\n\`\`\``);
  }
}

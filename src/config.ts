import { readFile } from 'node:fs/promises';
import { z } from 'zod';

export const configSchema = z.strictObject({
  channelIds: z.array(z.string().regex(/^\d{17,20}$/)).min(1),
  openInviteOnStartup: z.boolean().default(true),
  debugMessages: z.boolean().default(false),
  includeThreads: z.boolean().default(false),
  discordTokenEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).default('DISCORD_TOKEN'),
  openaiApiKeyEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).default('OPENAI_API_KEY'),
  maxImageBytes: z.number().int().min(1).max(50 * 1024 * 1024).default(20 * 1024 * 1024),
  requestTimeoutMs: z.number().int().min(1000).max(300_000).default(30_000),
  concurrency: z.number().int().min(1).max(10).default(2),
  maxQueueSize: z.number().int().min(1).max(1000).default(100),
});
export type Config = z.infer<typeof configSchema>;

export async function loadConfig(path: string): Promise<Config> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch {
    throw new Error('Cannot read config file or parse it as JSON.');
  }
  const result = configSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid config: ${result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; ')}`);
  }
  return result.data;
}

export function readSecret(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Required environment variable ${name} is empty or missing.`);
  return value;
}

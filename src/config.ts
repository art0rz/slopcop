import { readFile } from 'node:fs/promises';
import { z } from 'zod';

export const configSchema = z.strictObject({
  deleteOnDetected: z.boolean().default(false),
  mentionAuthor: z.boolean().default(false),
  replyMode: z.enum(['channel', 'dm']).default('channel'),
  detectedMessage: z.string().max(2000).nullable().default('🔎 This image contains a supported OpenAI provenance signal.'),
  notDetectedMessage: z.string().max(2000).nullable().default('No supported OpenAI provenance signals found. This does not rule out AI-generated content.'),
  openInviteOnStartup: z.boolean().default(true),
  debugMessages: z.boolean().default(false),
  discordTokenEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).default('DISCORD_TOKEN'),
  openaiApiKeyEnv: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/).default('OPENAI_API_KEY'),
  maxImageBytes: z.number().int().min(1).max(50 * 1024 * 1024).default(20 * 1024 * 1024),
  requestTimeoutMs: z.number().int().min(1000).max(300_000).default(30_000),
  concurrency: z.number().int().min(1).max(10).default(2),
  maxQueueSize: z.number().int().min(1).max(1000).default(100),
}).superRefine((config, context) => {
  if (!config.mentionAuthor || config.replyMode !== 'channel') return;
  for (const field of ['detectedMessage', 'notDetectedMessage'] as const) {
    if ((config[field]?.length ?? 0) > 1976) {
      context.addIssue({ code: 'custom', path: [field], message: 'Maximum 1976 characters when mentionAuthor is enabled, leaving room for the author mention.' });
    }
  }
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

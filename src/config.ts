import { readFile } from 'node:fs/promises';
import { z } from 'zod';

export const configSchema = z.strictObject({
  deleteOnDetected: z.boolean().default(false),
  replyMode: z.enum(['channel', 'dm']).default('channel'),
  detectedMessage: z.string().max(2000).nullable().default('🔎 This image contains a supported OpenAI provenance signal.'),
  notDetectedMessage: z.string().max(2000).nullable().default('No supported OpenAI provenance signals found. This does not rule out AI-generated content.'),
  openInviteOnStartup: z.boolean().default(true),
  statsFile: z.string().trim().min(1).nullable().default(null),
  logFile: z.string().trim().min(1).nullable().default(null),
  debugMessages: z.boolean().default(false),
  discordToken: z.string().trim().optional(),
  openaiApiKey: z.string().trim().optional(),
  maxImageBytes: z.number().int().min(1).max(50 * 1024 * 1024).default(20 * 1024 * 1024),
  requestTimeoutMs: z.number().int().min(1000).max(300_000).default(30_000),
  concurrency: z.number().int().min(1).max(10).default(2),
  maxQueueSize: z.number().int().min(1).max(1000).default(100),
}).superRefine((config, context) => {
  for (const field of ['detectedMessage', 'notDetectedMessage'] as const) {
    const expanded = config[field]?.replaceAll('{author}', '<@12345678901234567890>');
    if (expanded && expanded.length > 2000) {
      context.addIssue({ code: 'custom', path: [field], message: 'Message must fit within 2000 characters after expanding {author} (up to 23 characters per mention).' });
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

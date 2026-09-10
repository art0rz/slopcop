import { confirm, password } from '@inquirer/prompts';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { configSchema, loadConfig } from './config.js';
import type { Config } from './config.js';

const credentialsSchema = z.strictObject({
  discordToken: z.string().trim().min(1).optional(),
  openaiApiKey: z.string().trim().min(1).optional(),
});
type Credentials = z.infer<typeof credentialsSchema>;

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

async function readSavedCredentials(path: string): Promise<Credentials> {
  try {
    const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
    const result = credentialsSchema.safeParse(raw);
    if (!result.success) throw new Error('Invalid credentials');
    return result.data;
  } catch (error) {
    if (isMissing(error)) return {};
    throw new Error(`Cannot read saved credentials at ${path}. Fix or remove that file and run --setup.`, { cause: error });
  }
}

export async function saveCredentials(path: string, credentials: Credentials): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, `${JSON.stringify(credentials, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export interface StartupOptions {
  configPath: string;
  setup: boolean;
  interactive: boolean;
  env: NodeJS.ProcessEnv;
}

export async function prepareStartup(options: StartupOptions): Promise<{
  config: Config;
  discordToken: string;
  openaiApiKey: string;
}> {
  const path = resolve(options.configPath);
  const credentialsPath = `${path}.credentials.json`;
  let exists = true;
  try { await readFile(path, 'utf8'); } catch (error) {
    if (!isMissing(error)) throw new Error(`Cannot read config at ${path}.`, { cause: error });
    exists = false;
  }
  const config = exists ? await loadConfig(path) : configSchema.parse({});
  if (!options.interactive && (options.setup || !exists)) {
    throw new Error(`Setup requires an interactive terminal. Run discord-provenance --setup --config "${path}", or create the JSON config and set the credential environment variables.`);
  }
  const saved = await readSavedCredentials(credentialsPath);
  const envDiscordToken = options.env[config.discordTokenEnv]?.trim() ?? '';
  const envOpenaiApiKey = options.env[config.openaiApiKeyEnv]?.trim() ?? '';
  let discordToken = envDiscordToken || saved.discordToken;
  let openaiApiKey = envOpenaiApiKey || saved.openaiApiKey;
  const needsSetup = options.setup || !exists || !discordToken || !openaiApiKey;
  if (!needsSetup && discordToken && openaiApiKey) return { config, discordToken, openaiApiKey };
  if (!options.interactive) {
    throw new Error(`Missing credentials. Set ${config.discordTokenEnv} and ${config.openaiApiKeyEnv}, or run --setup in an interactive terminal.`);
  }

  console.info('\nWelcome to Discord Provenance setup. Ctrl+C cancels.');
  console.info(`Configuration: ${path}`);
  console.info('\n1. Create your Discord bot: https://discord.com/developers/applications');
  console.info('Choose New Application, then open Bot. Under Token, use Reset Token and copy the bot token.');
  console.info('On the Bot page, enable Message Content Intent under Privileged Gateway Intents.');
  console.info('The bot checks images in channels it can access. Use Discord channel permissions to limit access.');
  const entered: Credentials = {};
  if (discordToken) {
    console.info(`Discord token found in ${options.env[config.discordTokenEnv]?.trim() ? config.discordTokenEnv : 'saved credentials'}.`);
  } else {
    discordToken = (await password({ message: 'Paste your Discord bot token:', mask: '*', validate: (value) => Boolean(value.trim()) || 'A bot token is required.' })).trim();
    entered.discordToken = discordToken;
  }
  await confirm({ message: 'Is Message Content Intent enabled? (Required to receive image attachments)', default: true }).then((enabled) => {
    if (!enabled) throw new Error('Enable Message Content Intent on the Discord Bot page, then run setup again.');
  });

  console.info('\n2. Create your OpenAI API key: https://platform.openai.com/api-keys');
  console.info('Choose your project, create a secret key, and copy it. Your organization needs Content Provenance API access.');
  console.info('API requests may incur costs. A successful check is needed to verify provenance access; this wizard does not upload an image.');
  if (openaiApiKey) {
    console.info(`OpenAI key found in ${options.env[config.openaiApiKeyEnv]?.trim() ? config.openaiApiKeyEnv : 'saved credentials'}.`);
  } else {
    openaiApiKey = (await password({ message: 'Paste your OpenAI API key:', mask: '*', validate: (value) => Boolean(value.trim()) || 'An API key is required.' })).trim();
    entered.openaiApiKey = openaiApiKey;
  }

  if (Object.keys(entered).length > 0 && await confirm({
    message: `Save entered credentials to ${credentialsPath}? Stored as plaintext, owner-only on POSIX; otherwise used only for this run.`,
    default: false,
  })) {
    await saveCredentials(credentialsPath, { ...saved, ...entered });
    console.info('Credentials saved. Do not share or commit the credentials file.');
  }
  if (!exists) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, '{}\n', { flag: 'wx', mode: 0o600 });
    console.info('Created config with default settings.');
  }
  console.info('\n3. Connecting to Discord. If the bot has no servers, its invite link will appear next.');
  console.info('Select your server and authorize the bot, then upload a PNG, JPEG, or WebP image.\n');
  return { config, discordToken, openaiApiKey };
}

import { confirm, password } from '@inquirer/prompts';
import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { configSchema, loadConfig } from './config.js';
import type { Config } from './config.js';

type Credentials = Pick<Config, 'discordToken' | 'openaiApiKey'>;

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export async function saveConfig(path: string, config: Config): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export interface StartupOptions {
  configPath: string;
  setup: boolean;
  interactive: boolean;
}

export async function prepareStartup(options: StartupOptions): Promise<{
  config: Config;
  discordToken: string;
  openaiApiKey: string;
}> {
  const path = resolve(options.configPath);
  let exists = true;
  try { await readFile(path, 'utf8'); } catch (error) {
    if (!isMissing(error)) throw new Error(`Cannot read config at ${path}.`, { cause: error });
    exists = false;
  }
  const config = exists ? await loadConfig(path) : configSchema.parse({});
  if (!options.interactive && (options.setup || !exists)) {
    throw new Error(`Setup requires an interactive terminal. Run discord-provenance --setup --config "${path}", or create the JSON config with discordToken and openaiApiKey.`);
  }
  let discordToken = config.discordToken;
  let openaiApiKey = config.openaiApiKey;
  const needsSetup = options.setup || !exists || !discordToken || !openaiApiKey;
  if (!needsSetup && discordToken && openaiApiKey) return { config, discordToken, openaiApiKey };
  if (!options.interactive) {
    throw new Error('Missing credentials. Set discordToken and openaiApiKey in the config, or run --setup in an interactive terminal.');
  }

  console.info('\nWelcome to Discord Provenance setup. Ctrl+C cancels.');
  console.info(`Configuration: ${path}`);
  console.info('\n1. Create your Discord bot: https://discord.com/developers/applications');
  console.info('Choose New Application, then open Bot. Under Token, use Reset Token and copy the bot token.');
  console.info('On the Bot page, enable Message Content Intent under Privileged Gateway Intents.');
  console.info('The bot checks images in channels it can access. Use Discord channel permissions to limit access.');
  const entered: Credentials = {};
  if (discordToken) {
    console.info('Discord token found in config.');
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
    console.info('OpenAI key found in config.');
  } else {
    openaiApiKey = (await password({ message: 'Paste your OpenAI API key:', mask: '*', validate: (value) => Boolean(value.trim()) || 'An API key is required.' })).trim();
    entered.openaiApiKey = openaiApiKey;
  }

  if (Object.keys(entered).length > 0 && await confirm({
    message: `Save entered credentials directly in ${path}? Stored as plaintext, owner-only on POSIX; otherwise used only for this run.`,
    default: true,
  })) {
    await saveConfig(path, { ...config, ...entered });
    exists = true;
    console.info('Credentials saved in config. Do not share or commit this file.');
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

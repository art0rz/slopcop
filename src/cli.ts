#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { createBot } from './bot.js';
import { loadConfig, readSecret } from './config.js';
import { createChecker } from './provenance.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { config: { type: 'string', short: 'c' }, help: { type: 'boolean', short: 'h' } }, strict: true, allowPositionals: false });
  if (values.help) {
    console.info('Usage: discord-provenance --config <path.json>\nEnvironment: DISCORD_TOKEN and OPENAI_API_KEY (names configurable in JSON).');
    return;
  }
  if (!values.config) throw new Error('Missing --config <path.json>. Use --help for usage.');
  const config = await loadConfig(values.config);
  const token = readSecret(config.discordTokenEnv);
  const checker = createChecker(readSecret(config.openaiApiKeyEnv), config.requestTimeoutMs);
  const client = createBot(config, checker);
  try { await client.login(token); } catch {
    await client.destroy();
    throw new Error('Discord login failed. Check the token, enabled intents, and network connection.');
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : 'Startup failed.');
  process.exitCode = 1;
});

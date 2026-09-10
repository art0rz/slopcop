#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { Stats } from './stats.js';
import { createLogger } from './logger.js';
import { createBot } from './bot.js';
import { prepareStartup } from './setup.js';
import { createChecker } from './provenance.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { config: { type: 'string', short: 'c' }, help: { type: 'boolean', short: 'h' }, setup: { type: 'boolean' } }, strict: true, allowPositionals: false });
  if (values.help) {
    console.info('Usage: discord-provenance [--config <path.json>] [--setup]\nDefaults to ./config.json; missing configuration or credentials starts interactive setup.\nCredentials: discordToken and openaiApiKey in the JSON config.');
    return;
  }
  const { config, discordToken: token, openaiApiKey } = await prepareStartup({
    configPath: values.config ?? 'config.json',
    setup: values.setup ?? false,
    interactive: Boolean(process.stdin.isTTY && process.stdout.isTTY),
  });
  const checker = createChecker(openaiApiKey, config.requestTimeoutMs);
  const logger = createLogger(config.logFile, values.config ?? 'config.json');
  const stats = new Stats(config.statsFile, values.config ?? 'config.json', logger);
  const client = createBot(config, checker, logger, stats);
  try { await client.login(token); } catch {
    await client.destroy();
    throw new Error('Discord login failed. Check the token, enabled intents, and network connection.');
  }
}

main().catch((error: unknown) => {
  if (error instanceof Error && error.name === 'ExitPromptError') {
    console.info('Setup cancelled.');
    process.exitCode = 130;
    return;
  }
  console.error(error instanceof Error ? error.message : 'Startup failed.');
  process.exitCode = 1;
});

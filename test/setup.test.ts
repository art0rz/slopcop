import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { confirm, password } from '@inquirer/prompts';
import { prepareStartup } from '../src/setup.js';

vi.mock('@inquirer/prompts', () => ({ confirm: vi.fn(), password: vi.fn() }));
let directory: string;
let configPath: string;
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'provenance-setup-'));
  configPath = join(directory, 'config.json');
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.mocked(confirm).mockReset();
  vi.mocked(password).mockReset();
});
afterEach(async () => { vi.restoreAllMocks(); await rm(directory, { recursive: true, force: true }); });

it('guides first launch and uses secrets only for the session when saving is declined', async () => {
  vi.mocked(password).mockResolvedValueOnce(' discord-secret ').mockResolvedValueOnce(' openai-secret ');
  vi.mocked(confirm).mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  const result = await prepareStartup({ configPath, setup: false, interactive: true });
  expect(result.discordToken).toBe('discord-secret');
  expect(result.openaiApiKey).toBe('openai-secret');
  expect(await readFile(configPath, 'utf8')).toBe('{}\n');
  await expect(stat(`${configPath}.credentials.json`)).rejects.toMatchObject({ code: 'ENOENT' });
  expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain('discord-secret');
  expect(JSON.stringify(vi.mocked(console.info).mock.calls)).not.toContain('openai-secret');
  expect(password).toHaveBeenCalledWith(expect.objectContaining({ mask: '*' }));
});

it('persists opted-in credentials and reuses them without prompts', async () => {
  vi.mocked(password).mockResolvedValueOnce('discord-secret').mockResolvedValueOnce('openai-secret');
  vi.mocked(confirm).mockResolvedValue(true);
  await prepareStartup({ configPath, setup: true, interactive: true });
  const saved = await readFile(configPath, 'utf8');
  expect(saved).toContain('discord-secret');
  if (process.platform !== 'win32') expect((await stat(configPath)).mode & 0o777).toBe(0o600);
  vi.mocked(password).mockClear();
  expect((await prepareStartup({ configPath, setup: false, interactive: false })).openaiApiKey).toBe('openai-secret');
  expect(password).not.toHaveBeenCalled();
});

it('uses directly configured credentials and preserves existing settings', async () => {
  const content = '{"discordToken":"discord-secret","openaiApiKey":"openai-secret","concurrency":4}\n';
  await writeFile(configPath, content);
  const result = await prepareStartup({ configPath, setup: false, interactive: false });
  expect(result.discordToken).toBe('discord-secret');
  expect(result.openaiApiKey).toBe('openai-secret');
  expect(result.config.concurrency).toBe(4);
  expect(await readFile(configPath, 'utf8')).toBe(content);
  expect(password).not.toHaveBeenCalled();
});

it('saves a missing key without changing the existing token or settings', async () => {
  await writeFile(configPath, '{"discordToken":"existing-token","concurrency":4}');
  vi.mocked(password).mockResolvedValue('new-key');
  vi.mocked(confirm).mockResolvedValue(true);
  await prepareStartup({ configPath, setup: false, interactive: true });
  const saved: unknown = JSON.parse(await readFile(configPath, 'utf8'));
  expect(saved).toMatchObject({ discordToken: 'existing-token', openaiApiKey: 'new-key', concurrency: 4 });
  expect(password).toHaveBeenCalledTimes(1);
});

it('never prompts in noninteractive mode or overwrites invalid configuration', async () => {
  const options = { configPath, setup: false, interactive: false };
  await expect(prepareStartup(options)).rejects.toThrow('interactive terminal');
  await writeFile(configPath, '{}');
  await expect(prepareStartup(options)).rejects.toThrow('Missing credentials');
  await writeFile(configPath, '{invalid');
  await expect(prepareStartup({ ...options, interactive: true })).rejects.toThrow('parse it as JSON');
  expect(await readFile(configPath, 'utf8')).toBe('{invalid');
  expect(password).not.toHaveBeenCalled();
});

it('cancellation leaves new files unwritten', async () => {
  vi.mocked(password).mockRejectedValue(new Error('cancelled'));
  await expect(prepareStartup({ configPath, setup: true, interactive: true })).rejects.toThrow('cancelled');
  await expect(stat(configPath)).rejects.toMatchObject({ code: 'ENOENT' });
  await expect(stat(`${configPath}.credentials.json`)).rejects.toMatchObject({ code: 'ENOENT' });
});

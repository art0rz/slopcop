import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { createLogger } from '../src/logger.js';

const directories: string[] = [];
afterEach(() => {
  vi.restoreAllMocks();
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true });
});
it('disables file logging by default', () => {
  expect(createLogger(null, 'config.json')).toBe(console);
});
it('appends JSON events and lifecycle messages relative to the config directory across restarts', () => {
  const directory = mkdtempSync(join(tmpdir(), 'provenance-logs-'));
  directories.push(directory);
  const output = vi.spyOn(console, 'info').mockImplementation(() => undefined);
  const logger = createLogger('logs/events.jsonl', join(directory, 'config.json'));
  const event = '{"event":"image_received","channelId":"123"}';
  logger.info(event);
  createLogger('logs/events.jsonl', join(directory, 'config.json')).info('Connected');
  const lines = readFileSync(join(directory, 'logs/events.jsonl'), 'utf8').trim().split('\n');
  expect(lines[0]).toBe(event);
  expect(JSON.parse(lines[1] ?? '')).toMatchObject({ level: 'info', message: 'Connected' });
  expect(output).toHaveBeenCalledWith(event);
});
it('rejects an unwritable target at startup', () => {
  const directory = mkdtempSync(join(tmpdir(), 'provenance-logs-'));
  directories.push(directory);
  expect(() => createLogger(directory, 'config.json')).toThrow('Cannot open logFile');
});
it('reports a later failure once and keeps console logging', () => {
  const directory = mkdtempSync(join(tmpdir(), 'provenance-logs-'));
  directories.push(directory);
  const output = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const logger = createLogger('logs/events.jsonl', join(directory, 'config.json'));
  rmSync(join(directory, 'logs'), { recursive: true });
  logger.warn('first');
  logger.warn('second');
  expect(output).toHaveBeenCalledTimes(2);
  expect(errors).toHaveBeenCalledTimes(1);
});

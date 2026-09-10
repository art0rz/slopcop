import { appendFileSync, closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export type Logger = Pick<Console, 'info' | 'warn' | 'error'>;

export function createLogger(logFile: string | null, configPath: string): Logger {
  if (!logFile) return console;
  const path = resolve(dirname(resolve(configPath)), logFile);
  try {
    mkdirSync(dirname(path), { recursive: true });
    closeSync(openSync(path, 'a', 0o600));
  } catch {
    throw new Error('Cannot open logFile for writing. Check its path and permissions.');
  }
  let failed = false;
  const write = (level: 'info' | 'warn' | 'error', message: string): void => {
    console[level](message);
    if (failed) return;
    let line: string;
    try {
      const parsed: unknown = JSON.parse(message);
      line = typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        ? message : JSON.stringify({ timestamp: new Date().toISOString(), level, message });
    } catch {
      line = JSON.stringify({ timestamp: new Date().toISOString(), level, message });
    }
    try {
      appendFileSync(path, `${line}\n`, { mode: 0o600 });
    } catch {
      failed = true;
      console.error('File logging failed; continuing with console logging only.');
    }
  };
  return {
    info: (message: string) => write('info', message),
    warn: (message: string) => write('warn', message),
    error: (message: string) => write('error', message),
  };
}

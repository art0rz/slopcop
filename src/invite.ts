import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PermissionFlagsBits } from 'discord.js';

const execFileAsync = promisify(execFile);

export function createInviteUrl(applicationId: string): string {
  const permissions = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages
    | PermissionFlagsBits.ReadMessageHistory | PermissionFlagsBits.SendMessagesInThreads;
  const url = new URL('https://discord.com/oauth2/authorize');
  url.search = new URLSearchParams({
    client_id: applicationId, scope: 'bot', permissions: permissions.toString(), integration_type: '0',
  }).toString();
  return url.toString();
}

async function openBrowser(url: string): Promise<void> {
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'rundll32.exe' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', url] : [url];
  await execFileAsync(command, args, { timeout: 10_000, windowsHide: true });
}

export async function offerInvite(applicationId: string, openAutomatically: boolean, opener = openBrowser): Promise<void> {
  const url = createInviteUrl(applicationId);
  console.info(`Invite this bot to your server: ${url}`);
  console.info('Choose your server and authorize the bot in Discord. Keep this process running; it will receive messages after joining.');
  if (!openAutomatically) return;
  try {
    await opener(url);
  } catch {
    console.warn('Could not open a browser. Open the invite URL above manually.');
  }
}

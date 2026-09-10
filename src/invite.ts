import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { PermissionFlagsBits } from 'discord.js';

const execFileAsync = promisify(execFile);

export function createInviteUrl(applicationId: string, deleteOnDetected = false): string {
  let permissions = PermissionFlagsBits.ViewChannel | PermissionFlagsBits.SendMessages
    | PermissionFlagsBits.ReadMessageHistory | PermissionFlagsBits.SendMessagesInThreads;
  if (deleteOnDetected) permissions |= PermissionFlagsBits.ManageMessages;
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

export async function offerInvite(applicationId: string, openAutomatically: boolean, opener = openBrowser, deleteOnDetected = false): Promise<void> {
  const url = createInviteUrl(applicationId, deleteOnDetected);
  console.info(`Add this bot to a server (reuse this link for additional servers): ${url}`);
  console.info('Open the link, choose a server you manage, and authorize the bot. Repeat for each additional server; no restart is needed.');
  if (!openAutomatically) return;
  try {
    await opener(url);
  } catch {
    console.warn('Could not open a browser. Open the invite URL above manually.');
  }
}

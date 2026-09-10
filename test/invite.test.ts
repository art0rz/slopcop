import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PermissionFlagsBits } from 'discord.js';
import { createInviteUrl, offerInvite } from '../src/invite.js';

beforeEach(() => {
  vi.spyOn(console, 'info').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

it('builds a guild bot invite with only the required permissions', () => {
  const url = new URL(createInviteUrl('123456789012345678'));
  expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
  expect(url.searchParams.get('client_id')).toBe('123456789012345678');
  expect(url.searchParams.get('scope')).toBe('bot');
  expect(url.searchParams.get('integration_type')).toBe('0');
  expect(url.searchParams.get('permissions')).toBe((PermissionFlagsBits.ViewChannel
    | PermissionFlagsBits.SendMessages | PermissionFlagsBits.ReadMessageHistory
    | PermissionFlagsBits.SendMessagesInThreads).toString());
});

it('opens the generated invite and always prints a manual link', async () => {
  const opener = vi.fn().mockResolvedValue(undefined);
  await offerInvite('123456789012345678', true, opener);
  expect(opener).toHaveBeenCalledExactlyOnceWith(createInviteUrl('123456789012345678'));
  expect(console.info).toHaveBeenCalledWith(expect.stringContaining(createInviteUrl('123456789012345678')));
});

it('supports headless operation and recovers from browser launch failures', async () => {
  const opener = vi.fn().mockRejectedValue(new Error('No desktop'));
  await offerInvite('123456789012345678', false, opener);
  expect(opener).not.toHaveBeenCalled();
  await expect(offerInvite('123456789012345678', true, opener)).resolves.toBeUndefined();
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('Open the invite URL above manually'));
});

it('requests Manage Messages only when deletion is enabled', () => {
  const standard = BigInt(new URL(createInviteUrl('123')).searchParams.get('permissions') ?? '0');
  const deletion = BigInt(new URL(createInviteUrl('123', true)).searchParams.get('permissions') ?? '0');
  expect(standard & PermissionFlagsBits.ManageMessages).toBe(0n);
  expect(deletion).toBe(standard | PermissionFlagsBits.ManageMessages);
});

import { expect, it } from 'vitest';
import { createChannelReply } from '../src/reply.js';
import { configSchema } from '../src/config.js';

it('expands author placeholders in place and only permits that author to be pinged', () => {
  const reply = createChannelReply('Hello {author}! {author} @everyone <@999> {filename}', '123');
  expect(reply.content).toBe('Hello <@123>! <@123> @everyone <@999> {filename}');
  expect(reply.allowedMentions).toEqual({ parse: [], users: ['123'], repliedUser: false });
  expect(reply.failIfNotExists).toBe(false);
});

it('leaves messages without placeholders unchanged with mentions disabled', () => {
  expect(createChannelReply('Result <@123>', '123')).toMatchObject({
    content: 'Result <@123>', allowedMentions: { parse: [], users: [], repliedUser: false },
  });
});

it('validates expanded length including repeated placeholders without truncation', () => {
  expect(configSchema.safeParse({ detectedMessage: '{author}'.repeat(87) }).success).toBe(false);
  const text = 'x'.repeat(1977) + '{author}';
  expect(configSchema.safeParse({ detectedMessage: text }).success).toBe(true);
  expect(createChannelReply(text, '12345678901234567890').content?.length).toBe(2000);
  expect(configSchema.safeParse({ replyMode: 'dm', detectedMessage: text + 'x' }).success).toBe(false);
  expect(() => createChannelReply(text + 'x', '12345678901234567890')).toThrow('exceeds 2000');
});

import { expect, it } from 'vitest';
import { createChannelReply } from '../src/reply.js';
import { configSchema } from '../src/config.js';

it('includes a persistent visible mention and only permits the author to be pinged', () => {
  const reply = createChannelReply('Result @everyone <@999>', '123', true);
  expect(reply.content).toBe('<@123> Result @everyone <@999>');
  expect(reply.allowedMentions).toEqual({ parse: [], users: ['123'], repliedUser: false });
  expect(reply.failIfNotExists).toBe(false);
});

it('leaves text unchanged and disables mentions by default', () => {
  expect(createChannelReply('Result', '123', false)).toMatchObject({
    content: 'Result', allowedMentions: { parse: [], users: [], repliedUser: false },
  });
});

it('reserves space for mentions without silently truncating custom messages', () => {
  expect(configSchema.safeParse({ mentionAuthor: true, detectedMessage: 'x'.repeat(1977) }).success).toBe(false);
  const config = configSchema.parse({ mentionAuthor: true, detectedMessage: 'x'.repeat(1976) });
  expect(createChannelReply(config.detectedMessage ?? '', '12345678901234567890', true).content?.length).toBe(2000);
  expect(configSchema.safeParse({ mentionAuthor: true, replyMode: 'dm', detectedMessage: 'x'.repeat(2000) }).success).toBe(true);
});

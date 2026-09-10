import type { MessageReplyOptions } from 'discord.js';

export function createChannelReply(template: string, authorId: string) {
  const mentionsAuthor = template.includes('{author}');
  const content = template.replaceAll('{author}', `<@${authorId}>`);
  if (content.length > 2000) throw new Error('Reply exceeds 2000 characters after expanding {author}.');
  return {
    content,
    allowedMentions: { parse: [], users: mentionsAuthor ? [authorId] : [], repliedUser: false },
    failIfNotExists: false,
  } satisfies MessageReplyOptions;
}

import type { MessageReplyOptions } from 'discord.js';

export function createChannelReply(content: string, authorId: string, mentionAuthor: boolean): MessageReplyOptions {
  return {
    content: mentionAuthor ? `<@${authorId}> ${content}` : content,
    allowedMentions: { parse: [], users: mentionAuthor ? [authorId] : [], repliedUser: false },
    failIfNotExists: false,
  };
}

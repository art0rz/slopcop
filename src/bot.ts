import { Client, Events, GatewayIntentBits } from 'discord.js';
import type { Message } from 'discord.js';
import type { Config } from './config.js';
import { downloadImage, imageType } from './download.js';
import type { ImageAttachment } from './download.js';
import { describeFailure, formatResult } from './provenance.js';
import type { ProvenanceResult } from './provenance.js';
import { offerInvite } from './invite.js';
import { WorkQueue } from './queue.js';

export interface IncomingMessage {
  messageId?: string;
  channelId: string;
  parentId: string | null;
  isThread: boolean;
  isGuild: boolean;
  isBot: boolean;
  attachments: ImageAttachment[];
  reply: (content: string) => Promise<void>;
}
export type Checker = (bytes: Uint8Array, name: string, type: string) => Promise<ProvenanceResult>;

export function createMessageHandler(config: Config, check: Checker, download = downloadImage) {
  const channels = new Set(config.channelIds);
  return async (message: IncomingMessage): Promise<void> => {
    if (message.isBot || !message.isGuild) return;
    if (!channels.has(message.channelId) && !(config.includeThreads && message.isThread && message.parentId && channels.has(message.parentId))) return;
    for (const attachment of message.attachments) {
      const type = imageType(attachment);
      if (!type) continue;
      const context = {
        messageId: message.messageId,
        channelId: message.channelId,
        attachment: attachment.name,
        sizeBytes: attachment.size,
      };
      const log = (event: string, details: object = {}): string => JSON.stringify({
        timestamp: new Date().toISOString(), event, ...context, ...details,
      });
      console.info(log('image_received'));
      let content: string;
      if (attachment.size > config.maxImageBytes) {
        content = 'Image skipped: it exceeds the configured file size limit.';
        console.warn(log('image_skipped', { reason: 'size_limit' }));
      } else {
        let stage = 'download';
        const startedAt = Date.now();
        try {
          const bytes = await download(attachment, config.maxImageBytes, config.requestTimeoutMs);
          stage = 'provenance';
          const result = await check(bytes, attachment.name, type);
          console.info(log('provenance_check_succeeded', {
            durationMs: Date.now() - startedAt,
            signals: result.results.map(({ type, outcome }) => ({ type, outcome })),
          }));
          content = formatResult(attachment.name, result);
        } catch (error) {
          content = describeFailure(error);
          console.error(log(stage === 'download' ? 'image_download_failed' : 'provenance_check_failed', {
            durationMs: Date.now() - startedAt,
            reason: content,
          }));
        }
      }
      await message.reply(content);
    }
  };
}

export function createBot(config: Config, check: Checker): Client {
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
    allowedMentions: { parse: [], repliedUser: false },
  });
  const handle = createMessageHandler(config, check);
  const queue = new WorkQueue(config.concurrency, config.maxQueueSize, () => console.error('Message processing failed; check Discord permissions and connectivity.'));
  client.once(Events.ClientReady, (ready) => {
    console.info(`Connected as ${ready.user.tag}; joined ${ready.guilds.cache.size} server(s); configured channels: ${config.channelIds.join(', ')}; includeThreads=${String(config.includeThreads)}; debugMessages=${String(config.debugMessages)}.`);
    if (ready.guilds.cache.size === 0) {
      void offerInvite(ready.application.id, config.openInviteOnStartup);
    }
  });
  client.on(Events.GuildCreate, (guild) => console.info(`Joined server ${guild.id}; ready to receive messages in accessible configured channels.`));
  client.on(Events.Error, () => console.error('Discord client error; check connectivity and bot configuration.'));
  client.on(Events.MessageCreate, (message: Message) => {
    const isThread = message.channel.isThread();
    const parentId = isThread ? message.channel.parentId : null;
    const matchesChannel = config.channelIds.includes(message.channelId) || Boolean(config.includeThreads && parentId && config.channelIds.includes(parentId));
    const attachments = [...message.attachments.values()].filter((attachment) => imageType(attachment));
    const skipReason = message.author.bot ? 'bot_author'
      : !message.inGuild() ? 'not_guild_message'
      : !matchesChannel ? 'channel_not_configured'
      : !attachments.length ? 'no_supported_image_attachments'
      : null;
    if (config.debugMessages) {
      console.info(JSON.stringify({
        timestamp: new Date().toISOString(), event: 'discord_message_received',
        messageId: message.id, channelId: message.channelId, parentId,
        attachmentCount: message.attachments.size, supportedImageCount: attachments.length,
        skipReason,
      }));
    }
    if (skipReason) return;
    const accepted = queue.add(() => handle({
      messageId: message.id, channelId: message.channelId, parentId, isThread, isGuild: true, isBot: false, attachments,
      reply: async (content) => { await message.reply({ content, allowedMentions: { parse: [], repliedUser: false }, failIfNotExists: false }); },
    }));
    if (!accepted) console.warn(`Queue full; skipped message ${message.id}.`);
  });
  const shutdown = (): void => {
    queue.close();
    void client.destroy();
    // Allow active requests to finish, but cap shutdown even during SDK retries.
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  return client;
}

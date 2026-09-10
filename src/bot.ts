import { Client, Events, GatewayIntentBits, Partials } from 'discord.js';
import type { Message } from 'discord.js';
import type { Config } from './config.js';
import { downloadImage, imageType } from './download.js';
import type { ImageAttachment } from './download.js';
import { describeFailure } from './provenance.js';
import type { ProvenanceResult } from './provenance.js';
import { createChannelReply } from './reply.js';
import { offerInvite } from './invite.js';
import type { Logger } from './logger.js';
import { Stats, reportStats } from './stats.js';
import { WorkQueue } from './queue.js';

export interface IncomingMessage {
  messageId?: string;
  serverId?: string;
  channelId: string;
  parentId: string | null;
  isThread: boolean;
  isGuild: boolean;
  isOwnMessage: boolean;
  attachments: ImageAttachment[];
  deleteOriginal: () => Promise<void>;
  reply: (content: string) => Promise<void>;
  directMessage: ((content: string) => Promise<void>) | null;
}
export type Checker = (bytes: Uint8Array, name: string, type: string) => Promise<ProvenanceResult>;

export function createMessageHandler(config: Config, check: Checker, download = downloadImage, logger: Logger = console, stats?: Stats) {
  return async (message: IncomingMessage): Promise<void> => {
    if (message.isOwnMessage || !message.isGuild) return;
    let detected = false;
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
      stats?.increment(message.serverId, 'imagesReceived');
      logger.info(log('image_received'));
      let content: string | null;
      if (attachment.size > config.maxImageBytes) {
        stats?.increment(message.serverId, 'imagesSkipped');
        content = 'Image skipped: it exceeds the configured file size limit.';
        logger.warn(log('image_skipped', { reason: 'size_limit' }));
      } else {
        let stage = 'download';
        const startedAt = Date.now();
        try {
          const bytes = await download(attachment, config.maxImageBytes, config.requestTimeoutMs);
          stage = 'provenance';
          const result = await check(bytes, attachment.name, type);
          logger.info(log('provenance_check_succeeded', {
            durationMs: Date.now() - startedAt,
            signals: result.results.map(({ type, outcome }) => ({ type, outcome })),
          }));
          const imageDetected = result.results.some((signal) => signal.outcome === 'detected');
          stats?.increment(message.serverId, 'checksSucceeded');
          stats?.increment(message.serverId, imageDetected ? 'imagesDetected' : 'imagesNotDetected');
          for (const signalType of ['c2pa', 'synthid'] as const) {
            if (result.results.some((signal) => signal.type === signalType && signal.outcome === 'detected')) {
              stats?.increment(message.serverId, signalType === 'c2pa' ? 'c2paDetections' : 'synthidDetections');
            }
          }
          detected ||= imageDetected;
          content = imageDetected
            ? config.detectedMessage
            : config.notDetectedMessage;
        } catch (error) {
          stats?.increment(message.serverId, stage === 'download' ? 'downloadsFailed' : 'checksFailed');
          content = describeFailure(error);
          logger.error(log(stage === 'download' ? 'image_download_failed' : 'provenance_check_failed', {
            durationMs: Date.now() - startedAt,
            reason: content,
          }));
        }
      }
      if (!content?.trim()) continue;
      if (config.replyMode === 'dm') {
        if (!message.directMessage) {
          logger.warn(log('reply_skipped', { reason: 'no_human_recipient', destination: 'dm' }));
          continue;
        }
        try {
          await message.directMessage(content);
        } catch {
          logger.warn(log('reply_failed', { reason: 'Could not deliver DM; the recipient may block direct messages.', destination: 'dm' }));
        }
      } else {
        try {
          await message.reply(content);
        } catch {
          logger.warn(log('reply_failed', { reason: 'Could not deliver channel reply.', destination: 'channel' }));
        }
      }
    }
    if (config.deleteOnDetected && detected) {
      const context = { timestamp: new Date().toISOString(), messageId: message.messageId, channelId: message.channelId };
      try {
        await message.deleteOriginal();
        stats?.increment(message.serverId, 'messagesDeleted');
        logger.info(JSON.stringify({ ...context, event: 'original_message_deleted' }));
      } catch {
        stats?.increment(message.serverId, 'deletionFailures');
        logger.warn(JSON.stringify({ ...context, event: 'original_message_delete_failed', reason: 'Could not delete original message. Check Manage Messages permission; the message may already be deleted.' }));
      }
    }
  };
}

export function createBot(config: Config, check: Checker, logger: Logger = console, stats = new Stats(null, 'config.json', logger)): Client {
  const startedAt = Date.now();
  const client = new Client({
    intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent, GatewayIntentBits.DirectMessages],
    partials: [Partials.Channel],
    allowedMentions: { parse: [], repliedUser: false },
  });
  const handle = createMessageHandler(config, check, downloadImage, logger, stats);
  const queue = new WorkQueue(config.concurrency, config.maxQueueSize, () => logger.error('Message processing failed; check Discord permissions and connectivity.'));
  client.once(Events.ClientReady, (ready) => {
    logger.info(`Connected as ${ready.user.tag}; joined ${ready.guilds.cache.size} server(s); watching all accessible server channels and threads; debugMessages=${String(config.debugMessages)}.`);
    void offerInvite(ready.application.id, ready.guilds.cache.size === 0 && config.openInviteOnStartup, undefined, config.deleteOnDetected);
  });
  client.on(Events.GuildCreate, (guild) => logger.info(`Joined server ${guild.id}; ready to receive messages in accessible channels.`));
  client.on(Events.Error, () => logger.error('Discord client error; check connectivity and bot configuration.'));
  client.on(Events.MessageCreate, (message: Message) => {
    if (!message.inGuild()) {
      if (message.author.bot) return;
      stats.receiveDm();
      void (async () => {
        const send = (content: string) => message.reply({ content, allowedMentions: { parse: [], repliedUser: false } });
        await send(`Hello! I am a bot that checks server images for supported OpenAI provenance signals and takes the moderation actions configured by the server operator. I’m online and operational.`);
        await reportStats(client.guilds.cache.values(), message.author.id, stats, send, startedAt);
      })().catch(() => logger.warn(JSON.stringify({
        timestamp: new Date().toISOString(), event: 'dm_status_reply_failed',
        messageId: message.id, channelId: message.channelId,
        reason: 'Could not deliver bot information or statistics.',
      })));
      return;
    }
    const isThread = message.channel.isThread();
    const parentId = isThread ? message.channel.parentId : null;
    const attachments = [...message.attachments.values()].filter((attachment) => imageType(attachment));
    const skipReason = message.author.id === client.user?.id ? 'own_message'
      : !message.inGuild() ? 'not_guild_message'
      : !attachments.length ? 'no_supported_image_attachments'
      : null;
    if (config.debugMessages) {
      logger.info(JSON.stringify({
        timestamp: new Date().toISOString(), event: 'discord_message_received',
        messageId: message.id, channelId: message.channelId, parentId,
        attachmentCount: message.attachments.size, supportedImageCount: attachments.length,
        skipReason,
      }));
    }
    if (skipReason) return;
    const accepted = queue.add(() => handle({
      messageId: message.id, serverId: message.guildId, channelId: message.channelId, parentId, isThread, isGuild: true, isOwnMessage: false, attachments,
      deleteOriginal: async () => { await message.delete(); },
      directMessage: message.author.bot || message.webhookId ? null : async (content) => {
        const { content: expandedContent, allowedMentions } = createChannelReply(content, message.author.id);
        await message.author.send({ content: expandedContent, allowedMentions });
      },
      reply: async (content) => { await message.reply(createChannelReply(content, message.author.id)); },
    }));
    if (!accepted) logger.warn(`Queue full; skipped message ${message.id}.`);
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

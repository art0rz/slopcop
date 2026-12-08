# SlopCop

<img src="assets/slopcop.webp" alt="SlopCop, a neon-lit detective wearing a fedora and badge" width="320">

SlopCop is a command-line Discord bot that checks new image attachments in accessible server channels using OpenAI's Content Provenance API and replies with a configurable detected or not-detected message.

## Global installation

Once published to npm, install and run with Node.js 22.22.1 or a supported newer LTS release:

```sh
npm install -g @art0rz/slopcop
slopcop
```

`discord-provenance` still works as a command alias for existing scripts.

First launch starts a terminal wizard when configuration or credentials are missing. It walks through creating a Discord bot, enabling Message Content Intent, creating an OpenAI API key, and joining a server. Token input is masked. The wizard creates `./config.json` with defaults; use `--config <path.json>` to select another path.

Run `slopcop --setup` to show the guide again. Existing credentials are reused. To replace a key, edit `discordToken` or `openaiApiKey` in your config, or clear that field and rerun setup.

The wizard asks before saving newly entered credentials directly in your config. This is **plaintext**, written with owner-only permissions on POSIX systems; Windows access follows filesystem ACLs. Saving is offered by default. If declined, entered credentials last only for the current run. Do not share or commit your config. `config.json` and `.config.json` are ignored by Git; if you use a custom filename, exclude it yourself. The published package contains only the example config, not your local settings.

Global installation uses compiled JavaScript and runtime dependencies; it needs neither pnpm nor development tools. The package has no install-time hooks.

## Setup from source

Requires Node.js 22.22.1 or a supported newer LTS release and pnpm 11.19 (`npm install -g pnpm@11.19.0`).

```sh
pnpm install
pnpm hooks:install
pnpm build
pnpm start
```

Alternatively, run `pnpm dev --config ./config.json`, or execute the compiled CLI directly with `node dist/cli.js --config ./config.json`. `--config` / `-c` defaults to `./config.json`; `--help` / `-h` prints usage. Paths are relative to your working directory. Invalid configuration or login failures exit nonzero. Credentials are read directly from the config. Environment variables and `.env` files are not used for credentials.

Create a bot named **SlopCop** in the [Discord Developer Portal](https://discord.com/developers/applications), enable **Message Content Intent**, and invite it with the bot scope. Grant View Channel, Send Messages, and Read Message History in watched channels; grant Send Messages in Threads for thread processing. The bot requests Guilds, GuildMessages, and MessageContent gateway intents. Discord requires Message Content access for attachment fields ([Discord documentation](https://docs.discord.com/developers/events/gateway)).

The OpenAI organization must have access to the content provenance endpoint. A 404 is reported as unavailable access. Put the bot token in `discordToken` and the OpenAI key in `openaiApiKey`, or enter them through the masked setup wizard.

## Configuration

`config.example.json` documents all options. Unknown keys are rejected.

| Field | Default | Purpose |
| --- | --- | --- |
| `openInviteOnStartup` | `true` | Open the server invite in your browser when the bot has joined no servers; the URL is always printed |
| `deleteOnDetected` | `false` | Delete the entire source message if any image has a detected signal; requires Manage Messages |
| `replyMode` | `channel` | Use `dm` to send messages privately to the image author instead of replying in the channel |
| `detectedMessage` | OpenAI signal detected message | Reply if any signal is detected; `null` or empty disables it |
| `notDetectedMessage` | No signals found message | Reply if no signal is detected; `null` or empty disables it |
| `debugMessages` | `false` | Log incoming message metadata and filtering reasons for troubleshooting |
| `discordToken` | Omitted | Discord bot token; missing/empty starts setup in a terminal |
| `openaiApiKey` | Omitted | OpenAI API key; missing/empty starts setup in a terminal |
| `maxImageBytes` | `20971520` | Per-image byte limit; maximum 50 MiB |
| `requestTimeoutMs` | `30000` | Download timeout and timeout per API attempt (1–300 seconds) |
| `concurrency` | `2` | Maximum concurrent message-processing jobs (1–10) |
| `maxQueueSize` | `100` | Maximum waiting messages (1–1000) |


## Behavior

- Checks PNG, JPEG, and WebP attachments on new messages; accepts messages from users, other bots, and webhooks; ignores its own messages, DMs, unsupported formats, arbitrary links, and embed previews. It does not backfill history or process message edits.
- Downloads original attachment URLs without resizing or conversion, preserving available provenance data. Only HTTPS Discord attachment hosts are permitted; redirects are rejected. Both declared and actual downloaded size are bounded.
- Sends one multipart upload per image to `/v1/content_provenance_checks` using the official OpenAI SDK. Each signal outcome is logged independently. The configured detected reply is selected when either signal is detected. No model setting is required.
- Replies in the source channel without pinging users. An image failure does not prevent subsequent attachments from being checked. SDK transient-error retries are capped at two; errors are summarized without logging keys or full API responses.
- Overflow messages are skipped with a console warning. The queue is in memory, with no replay after restart. SIGINT/SIGTERM disconnect Discord, discard pending jobs, and allow up to ten seconds for in-flight work before exit.

The service detects supported OpenAI provenance signals; it is not a universal AI detector. A negative result does not establish human authorship. Uploads are sent to OpenAI, and provenance checks are not eligible for Zero Data Retention. Supported formats, limits, and result interpretation are described in the [OpenAI guide](https://developers.openai.com/api/docs/guides/content-provenance).

## Development

```sh
pnpm check       # typecheck, lint, tests, production build
pnpm lint
pnpm test
```

TypeScript uses strict mode plus unchecked-index and exact-optional-property checking. ESLint enables typescript-eslint's `recommendedTypeChecked` and `stylisticTypeChecked` presets. TypeScript is constrained to version 6 because the installed typescript-eslint release does not support TypeScript 7.

Husky runs lint-staged on pre-commit and commitlint on commit-msg. Use Conventional Commits, e.g. `feat: add provenance replies` or `fix: handle download timeouts`. Run `pnpm hooks:install` in a Git checkout to activate hooks explicitly. If starting from a directory without Git metadata, initialize a repository first and then run `pnpm hooks:install`.

Tests use mocked Discord messages and HTTP responses; they require no credentials and send no real messages or API uploads. A live smoke test requires your own configured bot and API credentials.

## Packaging

Run `npm pack` (or `pnpm pack`) from a development checkout with dependencies installed. The `prepack` script cleans and builds `dist` before packaging. Only compiled output, the example config, README, and package metadata are shipped. Hook setup is an explicit development command and does not run when installing the package.

Smoke-test the tarball without publishing:

```sh
npm pack
npm install -g ./art0rz-slopcop-0.1.0.tgz
slopcop --help
```

## Logging

The terminal logs each supported image when its queued processing starts, followed by a successful provenance check, a download failure, a provenance failure, or a size-limit skip. These events are JSON lines with a timestamp, message/channel IDs, attachment name, and size. Successful checks include each signal's outcome; `not_detected` is a successful check, not an error. Completion events include elapsed milliseconds, including download time. Failure reasons are summarized without raw API errors, credentials, or attachment URLs. Existing connection and queue messages remain plain text.

If no image events appear, set `"debugMessages": true` in your config and restart. Startup reports joined servers. Diagnostic events show every received message's IDs, attachment counts, and skip reason; they do not log message text or URLs. Test with a new PNG/JPEG/WebP upload after connection. Link previews and existing messages are not processed. If no diagnostic event appears, verify the bot was invited, channel permissions allow View Channel, and Message Content Intent is enabled.

## Automatic server invitation

On every startup, the bot prints its OAuth invite URL with instructions for adding it to a server. Reuse the same link to add it to additional servers without restarting. If the bot belongs to no servers, it also attempts to open your default browser. The link requests the bot scope and View Channel, Send Messages, Read Message History, and Send Messages in Threads permissions (accessible threads are processed too). Select a server you can manage and authorize the installation. The bot stays connected and logs when it joins; no restart is needed.

Set `"openInviteOnStartup": false` on headless hosts to print the URL without launching a browser. Existing server memberships skip browser opening but still print the invite URL. Browser launch failures fall back to the printed URL. You still need to create the tokens, enable Message Content Intent in the Developer Portal, and control channel access through Discord permissions; the invite cannot do those steps.

Channel selection is managed entirely through Discord permissions. The bot processes supported image attachments in every server channel and thread it can access. Restrict its View Channel permission to control where it operates, and grant Send Messages / Send Messages in Threads where it should reply. Remove `channelIds` and `includeThreads` from older config files; these settings are no longer accepted.

## Unattended startup

For services and containers, create the JSON config with `discordToken` and `openaiApiKey` populated before starting. Missing configuration or credentials produces a clear error without prompting when stdin/stdout are not terminals. `--setup` requires an interactive terminal. Ctrl+C cancels the wizard. The wizard collects credentials but does not validate OpenAI provenance access with an upload; that is checked when the first image is processed. Discord login validates the bot token after setup.

## Result messages

Customize the entire reply for successful checks in your JSON config:

```json
{
  "detectedMessage": "🔎 Looks like this image has an OpenAI provenance signal!",
  "notDetectedMessage": null
}
```

If either C2PA or SynthID reports `detected`, the bot uses `detectedMessage`. Otherwise it uses `notDetectedMessage`. Omitted fields use the defaults in `config.example.json`. Set either field to `null`, `""`, or whitespace-only text to suppress that outcome's reply completely. Checks still run and results are logged. Each attachment is handled independently, even when an earlier reply is suppressed.

Messages replace the previous technical result report, support Discord Markdown, and are limited to 2,000 characters. Use `{author}` to mention the original poster wherever you want in the message. Other mentions remain disabled. Download/API failures and size-limit skips still produce their existing error replies; they are not classified as not-detected results. Restart after editing the config.

## Private results

Set `"replyMode": "dm"` to send result messages directly to the user who uploaded the image. The default, `"channel"`, preserves public replies. This applies to result messages, download/API failures, and size-limit skips. Null/empty result messages remain suppressed.

The bot never falls back to a channel reply when a DM fails. It logs the delivery failure and continues processing subsequent images. Images from bots or webhooks are still checked and logged, but DM delivery is skipped because there is no human author to contact. Recipient privacy settings can prevent DM delivery. Restart after changing this setting.

## Delete detected posts

Set `"deleteOnDetected": true` to delete the original Discord message if either C2PA or SynthID reports `detected` for any of its images. The default is `false`. This deletes the **entire message**, including text and other attachments, and applies to other bots and webhooks too. All supported attachments are checked and configured replies are attempted before one deletion attempt per message. Not-detected results, failed checks, and size skips do not themselves trigger deletion.

Grant the bot **Manage Messages** in monitored channels. With this option enabled, the startup invite URL requests that additional permission; existing installations can use the URL again or update the bot role/channel permissions. Deletion failures are logged without crashing processing. Deletion is independent of result-message suppression and DM/reply failures. Set `"replyMode": "dm"` for private notifications; privacy settings may prevent delivery even though the post is deleted.


## Author placeholder

Use `{author}` in either result message to insert an explicit uploader mention:

```json
{
  "detectedMessage": "{author}, 🔎 This image contains a supported OpenAI provenance signal.",
  "notDetectedMessage": null
}
```

Every occurrence is replaced in channel replies and DMs. Only the uploader can be pinged, and only when `{author}` is present. Other placeholders are left unchanged. Messages without the placeholder do not ping anyone. The mention remains visible after the original post is deleted. Config validation reserves space for expansion (up to 23 characters per occurrence), and delivery also checks Discord's 2,000-character limit. Null/empty messages remain suppressed.

The `mentionAuthor` option has been removed. Remove it from existing configs and add `{author}` to the messages you want to mention the uploader in.

## Credentials in the config

```json
{
  "discordToken": "your-discord-bot-token",
  "openaiApiKey": "your-openai-api-key"
}
```

Replace the old `discordTokenEnv` and `openaiApiKeyEnv` settings with these fields containing the actual credentials. Existing companion `.credentials.json` files are no longer read; copy their values into the config if needed. The settings file is the single source of credentials.

### File logging

Set `"logFile": "logs/provenance.jsonl"` to append bot logs to a file as well as the console. Relative paths are resolved from the config file's directory; absolute paths work too. Omit the setting or use `null` to disable file logging. Parent directories are created automatically, and new files use owner-only permissions.

Existing JSON events retain their format (one JSON object per line). Plain-text bot lifecycle and queue messages are stored as JSON with `timestamp`, `level`, and `message`. Interactive setup, invite instructions, and CLI startup errors remain console-only. `debugMessages` events are included when enabled. Files are appended across restarts; rotation is not automatic. An unwritable file prevents startup; a later write failure reports an error and falls back to console-only logging. Writes are synchronous so completed log writes do not need flushing on shutdown.

### DM status reply

Send the bot a direct message to receive an introduction. Authorized server managers additionally receive uptime, last-start time, and server statistics. This confirms Discord responsiveness; it does not perform an OpenAI health check. DM attachments are not scanned. Messages from bots are ignored to prevent reply loops. Failed status replies are logged as `dm_status_reply_failed`.

### Server statistics

Set `"statsFile": "stats.json"` to persist cumulative per-server counters. Paths are relative to the config file. Without this setting (or with `null`), statistics are available in memory for the current run only. Every human DM receives a bot introduction. Uptime, last-start time, and server counters are included only in authorized server reports. Only shared servers where you currently have **Manage Server** (or Administrator/owner access) are shown; membership and roles are refreshed on each request and failed lookups disclose no server details.

Counters track images received, checks succeeded/failed, images detected/not detected, C2PA/SynthID detections, downloads failed, images skipped for size, and messages deleted/deletion failures. Received images are supported attachments whose queued processing begins; queue drops and unsupported formats are excluded. Both signals can count for one image, but that image counts only once as detected. Failed checks do not count as not detected. Deletions count whole messages, once per attempt.

Human DMs received are counted globally (DMs do not belong to a server), including the current request, and shown only in authorized reports. Bot-authored DMs are excluded. Existing stats files start this counter at zero.

The file contains server IDs and numbers only, with a schema version. It is atomically replaced after each update, including during shutdown while active requests finish. No content or user IDs are stored. Use one bot process per stats file. Invalid existing files prevent startup rather than resetting totals; runtime write errors retain counters in memory and are logged. Synchronous writes favor durability over throughput.

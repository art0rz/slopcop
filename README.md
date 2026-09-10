# Discord provenance bot

A command-line Discord bot that checks new image attachments in configured server channels using OpenAI's Content Provenance API and replies to each image with its C2PA and SynthID results.

## Global installation

Once published to npm, install and run with Node.js 22.22.1 or a supported newer LTS release:

```sh
npm install -g discord-provenance-detection
export DISCORD_TOKEN='your-discord-bot-token'
export OPENAI_API_KEY='your-openai-api-key'
discord-provenance --config ./config.json
```

Create `config.json` with your watched channels (all other settings have defaults):

```json
{ "channelIds": ["123456789012345678"] }
```

Global installation uses compiled JavaScript and runtime dependencies; it needs neither pnpm nor development tools. The package has no install-time hooks.

## Setup from source

Requires Node.js 22.22.1 or a supported newer LTS release and pnpm 11.19 (`npm install -g pnpm@11.19.0`).

```sh
pnpm install
pnpm hooks:install
cp config.example.json config.json
# Edit config.json with your Discord channel IDs.
export DISCORD_TOKEN='your-discord-bot-token'
export OPENAI_API_KEY='your-openai-api-key'
pnpm build
pnpm start --config ./config.json
```

Alternatively, run `pnpm dev --config ./config.json`, or execute the compiled CLI directly with `node dist/cli.js --config ./config.json`. `--config` / `-c` is required; `--help` / `-h` prints usage. Paths are relative to your working directory. Invalid configuration or login failures exit nonzero. Environment variables must be set by your shell or process manager; `.env` files are not loaded automatically.

Create a bot in the [Discord Developer Portal](https://discord.com/developers/applications), enable **Message Content Intent**, and invite it with the bot scope. Grant View Channel, Send Messages, and Read Message History in watched channels; grant Send Messages in Threads when enabling thread processing. The bot requests Guilds, GuildMessages, and MessageContent gateway intents. Discord requires Message Content access for attachment fields ([Discord documentation](https://docs.discord.com/developers/events/gateway)).

The OpenAI organization must have access to the content provenance endpoint. A 404 is reported as unavailable access. Tokens are read from environment variables; do not put them in JSON or commit them.

## Configuration

`config.example.json` documents all options. Unknown keys are rejected, and IDs must be strings.

| Field | Default | Purpose |
| --- | --- | --- |
| `channelIds` | Required | Nonempty list of exact channel IDs |
| `openInviteOnStartup` | `true` | Open the server invite in your browser when the bot has joined no servers; the URL is always printed |
| `debugMessages` | `false` | Log incoming message metadata and filtering reasons for troubleshooting |
| `includeThreads` | `false` | Also watch accessible threads/posts whose parent channel is listed |
| `discordTokenEnv` | `DISCORD_TOKEN` | Environment variable containing the bot token |
| `openaiApiKeyEnv` | `OPENAI_API_KEY` | Environment variable containing the API key |
| `maxImageBytes` | `20971520` | Per-image byte limit; maximum 50 MiB |
| `requestTimeoutMs` | `30000` | Download timeout and timeout per API attempt (1–300 seconds) |
| `concurrency` | `2` | Maximum concurrent message-processing jobs (1–10) |
| `maxQueueSize` | `100` | Maximum waiting messages (1–1000) |

Restart the bot after changing configuration. Listing a thread ID directly watches that thread even when `includeThreads` is false. Forum posts are threads and can be included through their parent forum ID when accessible to the bot.

## Behavior

- Checks PNG, JPEG, and WebP attachments on new messages; ignores bots, DMs, unsupported formats, arbitrary links, and embed previews. It does not backfill history or process message edits.
- Downloads original attachment URLs without resizing or conversion, preserving available provenance data. Only HTTPS Discord attachment hosts are permitted; redirects are rejected. Both declared and actual downloaded size are bounded.
- Sends one multipart upload per image to `/v1/content_provenance_checks` using the official OpenAI SDK. Each signal is displayed independently, with metadata when present. No model setting is required.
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
npm install -g ./discord-provenance-detection-0.1.0.tgz
discord-provenance --help
```

## Logging

The terminal logs each supported image when its queued processing starts, followed by a successful provenance check, a download failure, a provenance failure, or a size-limit skip. These events are JSON lines with a timestamp, message/channel IDs, attachment name, and size. Successful checks include each signal's outcome; `not_detected` is a successful check, not an error. Completion events include elapsed milliseconds, including download time. Failure reasons are summarized without raw API errors, credentials, or attachment URLs. Existing connection and queue messages remain plain text.

If no image events appear, set `"debugMessages": true` in your config and restart. Startup reports joined servers and exact configured channel IDs. Diagnostic events show every received message's IDs, attachment counts, and skip reason, including messages outside configured channels; they do not log message text or URLs. Test with a new PNG/JPEG/WebP upload after connection. Link previews and existing messages are not processed. If no diagnostic event appears, verify the bot was invited, channel permissions allow View Channel, and Message Content Intent is enabled. For threads, configure the thread ID directly or enable `includeThreads` on the parent channel.

## Automatic server invitation

On startup, if the bot belongs to no servers, it prints an OAuth invite URL and attempts to open your default browser. The link requests the bot scope and View Channel, Send Messages, Read Message History, and Send Messages in Threads permissions (directly configured thread IDs are supported too). Select a server you can manage and authorize the installation. The bot stays connected and logs when it joins; no restart is needed.

Set `"openInviteOnStartup": false` on headless hosts to print the URL without launching a browser. Existing server memberships skip this setup flow. Browser launch failures fall back to the printed URL. You still need to create the tokens, enable Message Content Intent in the Developer Portal, and configure channel IDs; the invite cannot do those steps.

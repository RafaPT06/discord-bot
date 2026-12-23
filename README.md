# Discord Bot

A modular Discord bot built for automation, monitoring, and admin tooling.

## Main UI

- `/help` — Private command guide with categories, current text prefix, and access-aware command discovery. Text-prefix help remains public and opens the private guide on request.
- `/panel` — Private control panel with access-aware pages and contextual actions.

## Public Commands

- `/compliment [user]`
- `/roast [user]`
- `/mimic <text>`
- `/cat`
- `/crazy`
- `/ping`

## Admin / Manage Server (default)

These require **Manage Server** by default (or a custom `/perm_set` override):

- Setup: `/setup_channels`
- Deploy channel: `/set_deploy_channel` `/show_deploy_channel` `/reset_deploy_channel`
- Feed: `/set_feed_channel` `/show_feed_channel` `/reset_feed_channel` `/feed_level` `/feed_test`
- Roblox alerts: `/set_roblox_alert_channel` `/show_roblox_alert_channel` `/reset_roblox_alert_channel`
- Error alerts: `/set_error_alert_channel` `/show_error_alert_channel` `/reset_error_alert_channel` `/test_error_alert`
- Content: `/add_compliment` `/remove_compliment` `/list_compliments`, `/add_roast` `/remove_roast` `/list_roasts`
- TODOs: `/todo_add` `/todo_list` `/todo_done`
- Permissions: `/perm_set` `/perm_add_role` `/perm_show` `/perm_list` `/perm_clear`
- Deploy test: `/deploy_test`

## Owner (default)

Owner-only by default (can be overridden with `/perm_set` if you want):

- `/edit_image <image> <prompt>` — edit an uploaded image with OpenAI
- `/edit_image_access add|remove|list` — control who can use `/edit_image`
- Full database backups: `/set_backup_channel` `/show_backup_channel` `/reset_backup_channel` `/test_backup` `/simulate_backup` (strict owner-only; never delegable)
- `/maintenance <on|off|status>`
- `/set_bubble_status <text>` — set the bot's custom bubble status text; this command cannot be delegated through `/perm_set`
- `/roblox_status`
- Simulation: `/simulate_deploy` `/simulate_error` `/simulate_roblox` `/simulate_feed`


## Setup

1. Install:
```bash
npm install
```

2. Deploy slash commands:
```bash
npm run deploy
```

3. Run:
```bash
node index.js
```

## Environment Variables

Required:
- `BOT_TOKEN`
- `OWNER_ID`
- `DATABASE_URL`

Optional:
- `BACKUP_GUILD_ID` and `BACKUP_CHANNEL_ID` — explicitly approved private Discord destination for full database exports. Both must be configured; otherwise delivery is blocked. Restrict its channel to trusted administrators; public channels are rejected at send time. Existing server backup settings do not authorize delivery by themselves.
- `ROBLOX_USERNAME`
- `OPENAI_API_KEY` — required only for `/edit_image`
- `OPENAI_IMAGE_MODEL` — defaults to `gpt-image-1`

## Notes

- This bot uses PostgreSQL (Railway) for settings and data.
- The deploy script auto-loads commands from `src/commands/*.js`.


## Panel

`/panel` opens a private server control panel. It checks the current user's panel permission on every navigation and action. Overview, Channels, Diagnostics, Usage, Feed, Permissions and Logs are server-scoped; the System, Backups and Simulation pages are only shown to the bot owner.

Contextual actions include channel setup, feed and deploy channel tests, log clearing, maintenance and full backups. Setup, log clearing, maintenance and backup actions require confirmation; owner-only and underlying command permission checks are revalidated. Deploy tests go only to the current server's saved deploy channel and never invoke the global deployment notifier.

- The moderation link filter allows recognized GIF links from Tenor, Giphy, Discord's attachment CDN and direct Imgur GIFs, while continuing to block other links from non-trusted users.




### Made by Rafa

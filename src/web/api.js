const { resolveGuild } = require('./guildContext');
const { requireToken } = require('./apiAuth');
const { registerRoutes: registerCoreSettingsRoutes } = require('./coreSettingsRoutes');
const { registerRoutes: registerGuildResourceRoutes } = require('./guildResourceRoutes');
const { registerRoutes: registerDashboardAccessRoutes } = require('./dashboardAccessRoutes');
const { secureApiHeaders, apiErrorHandler, sendApiError } = require('./apiResponseSecurity');
const { registerRoutes: registerPanelDiagnosticsRoutes } = require('./panelDiagnosticsRoutes');
const { registerRoutes: registerPanelActivityRoutes } = require('./panelActivityRoutes');
const { registerRoutes: registerSystemChannelRoutes } = require('./systemChannelRoutes');
const { describeCommandAccess } = require('../services/commandPerms');
const { registerRoutes: registerAvatarTrackerRoutes } = require('./avatarTrackerRoutes');
const { registerRoutes: registerRoleCreationRoutes } = require('./roleCreationPatch');
const { registerRoutes: registerRoleDeletionRoutes } = require('./roleDeletionPatch');
const { registerRoutes: registerDashboardRoleListRoutes } = require('./dashboardRoleListPatch');
const { registerRoutes: registerStarboardDashboardRoutes } = require('./starboardDashboardPatch');
const { registerRoutes: registerBackupDashboardRoutes } = require('./backupDashboardPatch');
const { registerRoutes: registerServerLayoutDashboardRoutes } = require('./serverLayoutDashboardPatch');
const express = require('express');
const { createMemberEventCardBuffer, createLevelCardBuffer } = require('../utils/levelCard');
const { BRAND_COLORS } = require('../utils/brandColors');
const { runDashboardSimulation } = require('../services/dashboardSimulations');

let started = false;
const startedAt = Date.now();

function formatUptime(ms) {
  const totalSeconds = Math.floor(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

function safeDiscordImageUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return null;
    if (!["cdn.discordapp.com", "media.discordapp.net"].includes(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function safePreviewText(value, fallback, max = 500) {
  const text = String(value ?? fallback ?? "").trim();
  return text.slice(0, max) || String(fallback || "");
}

function safePreviewNumber(value, fallback, min = 0, max = 1_000_000_000) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function safePreviewAccent(value, fallback) {
  // A missing/blank color uses the current brand, but explicit black (0)
  // and custom numeric colors must survive the defaulting step.
  if (typeof value !== 'number' && !(typeof value === 'string' && value.trim())) return fallback;
  return safePreviewNumber(value, fallback, 0, 0xffffff);
}

function getApproxUsers(client) {
  return client.guilds.cache.reduce((total, guild) => total + (guild.memberCount || 0), 0);
}

function optionToJson(option) {
  return {
    name: option.name,
    description: option.description || '',
    type: option.type,
    required: Boolean(option.required),
    choices: Array.isArray(option.choices) ? option.choices.map((choice) => ({ name: choice.name, value: choice.value })) : [],
    options: Array.isArray(option.options) ? option.options.map(optionToJson) : [],
  };
}

const categoryRules = [
  { category: 'AI', names: ['edit_image', 'edit_image_access'] },
  { category: 'Leveling', names: ['level', 'leaderboard', 'simulate_level_up', 'feed_level'] },
  { category: 'Profiles', names: ['profile', 'achievements', 'set_card_background', 'reset_card_background'] },
  { category: 'Roblox', prefixes: ['roblox_'], names: ['simulate_roblox', 'set_roblox_alert_channel', 'reset_roblox_alert_channel', 'show_roblox_alert_channel'] },
  { category: 'Fun', names: ['8ball', 'cat', 'compliment', 'crazy', 'fact', 'mimic', 'poll', 'quote', 'roast', 'trivia', 'would_you_rather', 'add_compliment', 'remove_compliment', 'list_compliments', 'add_roast', 'remove_roast', 'list_roasts'] },
  { category: 'Utility', names: ['help', 'ping', 'stats', 'todo_add', 'todo_done', 'todo_list', 'suggest'] },
  { category: 'Owner', names: ['maintenance', 'presence', 'set_bubble_status'] },
  { category: 'Admin', prefixes: ['set_', 'reset_', 'show_', 'perm_'], names: ['setup_channels', 'permissions_check', 'starboard', 'panel', 'deploy_test', 'simulate_backup', 'simulate_deploy', 'simulate_error', 'simulate_feed', 'simulate_goodbye', 'simulate_welcome', 'test_backup', 'test_error_alert'] },
];

function getCommandCategory(name) {
  for (const rule of categoryRules) {
    if (rule.names?.includes(name)) return rule.category;
    if (rule.prefixes?.some((prefix) => name.startsWith(prefix))) return rule.category;
  }
  return 'Other';
}

function getCommands(client) {
  return Array.from(client.commands?.values?.() || [])
    .map((command) => {
      const raw = typeof command.data?.toJSON === 'function'
        ? command.data.toJSON()
        : { name: command.data?.name, description: command.data?.description };

      const name = raw.name || command.data?.name;
      if (!name) return null;

      return {
        name,
        description: raw.description || 'No description provided.',
        category: command.category || getCommandCategory(name),
        ...describeCommandAccess(name, raw),
        dm: Boolean(raw.dm_permission),
        options: Array.isArray(raw.options) ? raw.options.map(optionToJson) : [],
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name));
}



function startBotApi(client) {
  if (started) return;
  started = true;

  const app = express();
  app.locals.meowzClient = client;
  const port = Number(process.env.PORT || process.env.BOT_API_PORT || 3001);

  app.disable('x-powered-by');
  app.use(secureApiHeaders);
  app.use(express.json());

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', process.env.WEBSITE_ORIGIN || '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });


  app.get('/', (_req, res) => {
    res.json({ ok: true, service: `${client.user?.username || 'Discord Bot'} API` });
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, online: client.isReady(), updatedAt: new Date().toISOString() });
  });


  app.post('/api/previews/:kind', requireToken, async (req, res) => {
    try {
      const kind = String(req.params.kind || '').toLowerCase();
      const payload = req.body && typeof req.body === 'object' ? req.body : {};
      const displayName = safePreviewText(payload.displayName || payload.userName || payload.username, 'Rafa', 80);
      const avatarUrl = safeDiscordImageUrl(payload.avatarUrl);
      let image;

      if (kind === 'welcome' || kind === 'goodbye') {
        image = await createMemberEventCardBuffer({
          type: kind,
          username: displayName,
          displayName,
          avatarUrl,
          memberNumber: safePreviewNumber(payload.memberNumber ?? payload.memberCount, 11, 0, 10_000_000),
          guildName: safePreviewText(payload.guildName || payload.serverName, 'PERSONAL', 100),
          accentColor: safePreviewAccent(payload.accentColor, BRAND_COLORS[kind]),
          messageTemplate: safePreviewText(payload.messageTemplate || payload.message, '', 1000),
          showMember: payload.showMember !== false,
          showAvatar: payload.showAvatar !== false,
        });
      } else if (kind === 'level-up') {
        const previousLevel = safePreviewNumber(payload.previousLevel ?? payload.level, 10, 0, 1_000_000);
        const level = safePreviewNumber(payload.nextLevel, previousLevel + 1, previousLevel, 1_000_001);
        image = await createLevelCardBuffer({
          username: displayName,
          displayName,
          avatarUrl,
          level,
          previousLevel,
          currentXp: safePreviewNumber(payload.currentXp, 480, 0),
          neededXp: safePreviewNumber(payload.neededXp ?? payload.requiredXp, 999, 1),
          totalXp: safePreviewNumber(payload.totalXp, 10_720, 0),
          accentColor: safePreviewAccent(payload.accentColor, BRAND_COLORS.leveling),
          title: 'LEVEL UP!',
        });
      } else {
        return res.status(400).json({ ok: false, error: 'Unsupported preview type.' });
      }

      res.setHeader('Content-Type', 'image/png');
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.send(image);
    } catch (err) {
      return sendApiError(res, err, 'Could not render preview.');
    }
  });

  app.get('/api/commands', requireToken, (_req, res) => {
    const commands = getCommands(client);
    const categories = [...new Set(commands.map((command) => command.category))].sort();

    res.json({
      ok: true,
      botName: client.user?.username || 'Discord Bot',
      commands,
      categories,
      total: commands.length,
      updatedAt: new Date().toISOString(),
    });
  });



  registerGuildResourceRoutes(app);

  registerDashboardAccessRoutes(app);

  registerCoreSettingsRoutes(app);

  app.post('/api/guilds/:guildId/simulations/:event', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const data = await runDashboardSimulation(client, guild, req.params.event, {
        userId: req.body?.userId,
      });
      return res.json(data);
    } catch (err) {
      return sendApiError(res, err, 'Could not run dashboard simulation.');
    }
  });


  app.get('/api/stats', requireToken, (_req, res) => {
    const guildCount = client.guilds.cache.size;
    const commandCount = client.commands?.size || 0;
    const userCount = getApproxUsers(client);
    const ping = Math.max(0, Math.round(client.ws.ping || 0));
    const uptimeMs = Date.now() - startedAt;

    res.json({
      ok: true,
      online: client.isReady(),
      botName: client.user?.username || 'Ruffles Bot',
      botTag: client.user?.tag || null,
      avatarUrl: client.user?.displayAvatarURL?.({ size: 128 }) || null,
      botId: client.user?.id || null,
      inviteUrl: client.user?.id ? `https://discord.com/oauth2/authorize?client_id=${client.user.id}&permissions=8&scope=bot%20applications.commands` : null,
      ping,
      servers: guildCount,
      users: userCount,
      commands: commandCount,
      uptime: formatUptime(uptimeMs),
      uptimeMs,
      updatedAt: new Date().toISOString(),
    });
  });

  registerRoleCreationRoutes(app);
  registerRoleDeletionRoutes(app);
  registerDashboardRoleListRoutes(app);
  registerStarboardDashboardRoutes(app);
  registerBackupDashboardRoutes(app);
  registerServerLayoutDashboardRoutes(app);
  registerAvatarTrackerRoutes(app);
  registerPanelDiagnosticsRoutes(app);
  registerPanelActivityRoutes(app);
  registerSystemChannelRoutes(app);

  app.use(apiErrorHandler);

  app.listen(port, '0.0.0.0', () => {
    console.log(`Bot API running on port ${port}`);
  });
}

module.exports = { startBotApi };

const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const { normalizeOptionalChannelId, ChannelDeliveryError } = require('../services/channelDelivery');
const { sendApiError } = require('./apiResponseSecurity');
const { getLevelSettings, updateLevelSettings } = require('../services/leveling');
const { getWelcomeSettings, updateWelcomeSettings } = require('../services/welcome');
const { getLogSettings, updateLogSettings, getModerationSettings, updateModerationSettings } = require('../services/serverSettings');

// The dashboard's GET and PUT routes share one response contract per feature.
// Domain services still own database access, defaults and write validation.
const settingRoutes = [
  {
    path: 'leveling',
    label: 'leveling',
    channelFields: ['channelId'],
    read: getLevelSettings,
    write: updateLevelSettings,
    serialize: (settings) => ({
      enabled: settings.enabled !== false,
      channelId: settings.channel_id || null,
      xpPerMessage: Number(settings.xp_min || 15),
      cooldownSeconds: Number(settings.cooldown_seconds || 60),
      stackRoles: settings.stack_roles !== false,
      updatedAt: settings.updated_at || null,
    }),
  },
  {
    path: 'welcome',
    label: 'welcome',
    channelFields: ['welcomeChannelId', 'goodbyeChannelId'],
    read: getWelcomeSettings,
    write: updateWelcomeSettings,
    serialize: (settings) => ({
      welcomeEnabled: settings.welcome_enabled !== false,
      goodbyeEnabled: settings.goodbye_enabled !== false,
      welcomeChannelId: settings.welcome_channel_id || null,
      goodbyeChannelId: settings.goodbye_channel_id || null,
      welcomeMessage: settings.welcome_message || '',
      goodbyeMessage: settings.goodbye_message || '',
      welcomeStyle: settings.welcome_style || 'Custom Card (Modern)',
      goodbyeStyle: settings.goodbye_style || 'Text only',
      showMember: settings.show_member !== false,
      showAvatar: settings.show_avatar !== false,
      updatedAt: settings.updated_at || null,
    }),
  },
  {
    path: 'logs',
    label: 'log',
    channelFields: ['channelId'],
    read: getLogSettings,
    write: updateLogSettings,
    serialize: (settings) => ({
      enabled: settings.enabled === true,
      channelId: settings.channel_id || null,
      messageEvents: settings.message_events !== false,
      memberEvents: settings.member_events !== false,
      moderationEvents: settings.moderation_events !== false,
      voiceEvents: settings.voice_events === true,
      updatedAt: settings.updated_at || null,
    }),
  },
  {
    path: 'moderation',
    label: 'moderation',
    channelFields: ['modLogChannelId'],
    read: getModerationSettings,
    write: updateModerationSettings,
    serialize: (settings) => ({
      enabled: settings.enabled === true,
      warningsEnabled: settings.warnings_enabled !== false,
      automodEnabled: settings.automod_enabled === true,
      modLogChannelId: settings.mod_log_channel_id || null,
      blockedWords: settings.blocked_words || '',
      antiSpam: settings.anti_spam === true,
      linkFilter: settings.link_filter === true,
      inviteFilter: settings.invite_filter === true,
      updatedAt: settings.updated_at || null,
    }),
  },
];

function registerRoutes(app) {
  for (const { path, label, channelFields, read, write, serialize } of settingRoutes) {
    const route = `/api/guilds/:guildId/${path}`;

    const handle = (action, loadSettings) => async (req, res) => {
      try {
        const guild = resolveGuild(req, res);
        if (!guild) return;
        const guildId = req.params.guildId;
        const settings = await loadSettings(guildId, req, guild);
        return res.json({
          ok: true,
          guildId,
          settings: serialize(settings),
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        return sendApiError(res, err, `Could not ${action} ${label} settings.`);
      }
    };

    app.get(route, requireToken, handle('load', guildId => read(guildId)));
    app.put(route, requireToken, handle('save', (guildId, req, guild) => {
      const body = req.body ?? {};
      if (typeof body !== 'object' || Array.isArray(body)) throw new ChannelDeliveryError('Invalid settings payload.');
      const settings = { ...body };
      for (const field of channelFields) {
        if (Object.hasOwn(settings, field)) settings[field] = normalizeOptionalChannelId(settings[field]);
      }
      return write(guildId, settings, guild);
    }));
  }
}

module.exports = { registerRoutes };

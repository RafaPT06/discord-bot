const { tokenAllowed } = require('./apiAuth');
const { ChannelType } = require('discord.js');
const { getSettings, setSettings, disable } = require('../services/starboard');



function normalizeThreshold(value) {
  const threshold = Number(value ?? 3);
  if (!Number.isInteger(threshold) || threshold < 1 || threshold > 50) {
    const error = new Error('Starboard threshold must be a whole number between 1 and 50.');
    error.statusCode = 400;
    throw error;
  }
  return threshold;
}

function normalizeEmoji(value) {
  const raw = String(value || '⭐').trim();
  if (!raw || raw.length > 64) {
    const error = new Error('Starboard emoji must be between 1 and 64 characters.');
    error.statusCode = 400;
    throw error;
  }

  const custom = raw.match(/^<a?:([A-Za-z0-9_]{2,32}):\d{15,25}>$/);
  return custom ? custom[1] : raw;
}

function normalizeSettings(settings = null) {
  return {
    enabled: Boolean(settings?.enabled),
    channelId: settings?.channel_id ? String(settings.channel_id) : null,
    threshold: Number(settings?.threshold || 3),
    emoji: String(settings?.emoji || '⭐'),
  };
}

async function resolveGuild(req, res) {
  if (!tokenAllowed(req)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return null;
  }

  const guild = req.app.locals.meowzClient?.guilds?.cache?.get(String(req.params.guildId || ''));
  if (!guild) {
    res.status(404).json({ ok: false, error: 'Guild not found.' });
    return null;
  }
  return guild;
}

async function getStarboardSettings(req, res) {
  try {
    const guild = await resolveGuild(req, res);
    if (!guild) return;
    const settings = normalizeSettings(await getSettings(guild.id));
    return res.json({ ok: true, guildId: guild.id, settings, updatedAt: new Date().toISOString() });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || 'Could not load starboard settings.' });
  }
}

async function updateStarboardSettings(req, res) {
  try {
    const guild = await resolveGuild(req, res);
    if (!guild) return;

    const enabled = Boolean(req.body?.enabled);
    if (!enabled) {
      await disable(guild.id);
      return res.json({
        ok: true,
        guildId: guild.id,
        settings: normalizeSettings(await getSettings(guild.id)),
        updatedAt: new Date().toISOString(),
      });
    }

    const channelId = String(req.body?.channelId || '').trim();
    if (!/^\d{15,25}$/.test(channelId)) {
      return res.status(400).json({ ok: false, error: 'Choose a valid starboard channel.' });
    }

    const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
    if (!channel || channel.type !== ChannelType.GuildText) {
      return res.status(400).json({ ok: false, error: 'Starboard must use a text channel in this server.' });
    }

    const threshold = normalizeThreshold(req.body?.threshold);
    const emoji = normalizeEmoji(req.body?.emoji);
    await setSettings(guild.id, channel.id, threshold, emoji);

    return res.json({
      ok: true,
      guildId: guild.id,
      settings: normalizeSettings(await getSettings(guild.id)),
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || 'Could not save starboard settings.' });
  }
}

function registerRoutes(app) {
  app.get('/api/guilds/:guildId/starboard', getStarboardSettings);
  app.put('/api/guilds/:guildId/starboard', updateStarboardSettings);
}

module.exports = {
  registerRoutes,
  normalizeEmoji,
  normalizeSettings,
  normalizeThreshold,
};

const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { assertTrustedBackupTarget } = require('../services/backupPolicy');
const {
  getBackupStatus,
  setBackupSettings,
  runBackupNow,
} = require('../services/backupScheduler');




async function validateBackupChannel(guild, channelId, enabled) {
  const clean = String(channelId || '').trim();
  if (!clean) {
    if (enabled) {
      const error = new Error('Choose a backup channel before enabling scheduled backups.');
      error.statusCode = 400;
      throw error;
    }
    return null;
  }

  if (!/^\d{15,25}$/.test(clean)) {
    const error = new Error('Choose a valid backup channel.');
    error.statusCode = 400;
    throw error;
  }

  assertTrustedBackupTarget(guild.id, clean);
  const channel = await guild.channels.fetch(clean, { force: true }).catch(() => null);
  if (!channel || channel.type !== ChannelType.GuildText) {
    const error = new Error('Backups must use a text channel in this server.');
    error.statusCode = 400;
    throw error;
  }

  const everyone = guild.roles?.everyone;
  const permissions = everyone && channel.permissionsFor(everyone);
  if (!permissions || permissions.has(PermissionFlagsBits.ViewChannel)) {
    const error = new Error('The approved backup channel must be private.');
    error.statusCode = 403;
    throw error;
  }
  return channel.id;
}

async function getBackups(req, res) {
  try {
    const guild = resolveGuild(req, res);
    if (!guild) return;
    const status = await getBackupStatus(guild.id);
    return res.json({ ok: true, guildId: guild.id, settings: status, updatedAt: new Date().toISOString() });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || 'Could not load backup settings.' });
  }
}

async function updateBackups(req, res) {
  try {
    const guild = resolveGuild(req, res);
    if (!guild) return;

    const enabled = Boolean(req.body?.enabled);
    const channelId = await validateBackupChannel(guild, req.body?.channelId, enabled);
    await setBackupSettings(guild.id, { channelId, enabled });
    const status = await getBackupStatus(guild.id);

    return res.json({ ok: true, guildId: guild.id, settings: status, updatedAt: new Date().toISOString() });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || 'Could not save backup settings.' });
  }
}

async function runBackup(req, res) {
  try {
    const guild = resolveGuild(req, res);
    if (!guild) return;

    const status = await runBackupNow(req.app.locals.meowzClient, guild.id, 'dashboard-manual');
    return res.json({
      ok: true,
      guildId: guild.id,
      settings: status,
      message: `Backup sent to <#${status.channelId}>.`,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ ok: false, error: err.message || 'Could not run backup.' });
  }
}

function registerRoutes(app) {
  app.get('/api/guilds/:guildId/backups', requireToken, getBackups);
  app.put('/api/guilds/:guildId/backups', requireToken, updateBackups);
  app.post('/api/guilds/:guildId/backups/run', requireToken, runBackup);
}

module.exports = { registerRoutes, validateBackupChannel };

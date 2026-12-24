const { ChannelType } = require('discord.js');
const { channelDeliveryPermissions } = require('../services/channelDelivery');
const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const { sendApiError } = require('./apiResponseSecurity');
const { serializeRole: normalizeGuildRole } = require('./rolePermissions');
const { listLevelRewards, setLevelReward, deleteLevelReward, normalizeRewardLevel } = require('../services/levelRewardStore');

async function getDashboardRoles(guild, { requireFresh = false } = {}) {
  let roles = guild.roles.cache;
  try {
    // Use the returned snapshot instead of possibly stale cached role IDs.
    roles = await guild.roles.fetch();
  } catch {
    if (requireFresh) {
      const unavailable = new Error('Could not refresh guild roles.');
      unavailable.statusCode = 503;
      throw unavailable;
    }
  }
  return Array.from(roles.values())
    .filter((role) => role.id !== guild.id && !role.managed)
    .map((role) => normalizeGuildRole(guild, role))
    .sort((a, b) => b.position - a.position || String(a.name).localeCompare(String(b.name)));
}

function normalizeGuildChannel(channel, guild, refreshed) {
  if (!channel) return null;

  const typeLabels = {
    [ChannelType.GuildText]: 'text',
    [ChannelType.GuildAnnouncement]: 'announcement',
    [ChannelType.GuildForum]: 'forum',
    [ChannelType.GuildVoice]: 'voice',
    [ChannelType.GuildStageVoice]: 'stage',
    [ChannelType.GuildCategory]: 'category',
  };

  return {
    id: channel.id,
    name: channel.name,
    type: channel.type,
    typeName: typeLabels[channel.type] || String(channel.type),
    parentId: channel.parentId || null,
    parentName: channel.parent?.name || null,
    position: Number.isFinite(channel.rawPosition) ? channel.rawPosition : (Number.isFinite(channel.position) ? channel.position : 0),
    manageable: Boolean(channel.manageable),
    botPermissions: refreshed ? channelDeliveryPermissions(guild, channel) : null,
  };
}

async function getDashboardChannels(guild) {
  let channels = guild.channels.cache;
  let refreshed = false;
  try {
    channels = await guild.channels.fetch();
    refreshed = true;
  } catch {
    // Cached destinations remain useful, but do not claim current permissions.
  }

  const allowedTypes = new Set([
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
    ChannelType.GuildForum,
  ]);

  return Array.from(channels.values())
    .filter((channel) => allowedTypes.has(channel.type))
    .map(channel => normalizeGuildChannel(channel, guild, refreshed))
    .filter(Boolean)
    .sort((a, b) => {
      const parentCompare = String(a.parentName || '').localeCompare(String(b.parentName || ''));
      if (parentCompare) return parentCompare;
      if (a.position !== b.position) return a.position - b.position;
      return String(a.name).localeCompare(String(b.name));
    });
}

function rewardPayload(reward, role) {
  return { ...reward, roleName: role?.name || reward.roleId, roleEditable: Boolean(role?.editable) };
}

function registerRoutes(app) {
  app.get('/api/guilds', requireToken, (_req, res) => {
    const guilds = Array.from(app.locals.meowzClient.guilds.cache.values()).map((guild) => ({
      id: guild.id,
      name: guild.name,
      icon: guild.icon || null,
      memberCount: guild.memberCount || 0,
    }));

    res.json({
      ok: true,
      guilds,
      total: guilds.length,
      updatedAt: new Date().toISOString(),
    });
  });


  app.get('/api/guilds/:guildId/channels', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;

      const channels = await getDashboardChannels(guild);

      res.json({
        ok: true,
        guildId: req.params.guildId,
        channels,
        total: channels.length,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Could not load guild channels.' });
    }
  });


  app.get('/api/guilds/:guildId/roles', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const roles = await getDashboardRoles(guild);
      res.json({ ok: true, guildId: req.params.guildId, roles, total: roles.length, updatedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Could not load guild roles.' });
    }
  });

  app.get('/api/guilds/:guildId/level-rewards', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const roles = await getDashboardRoles(guild);
      const byId = new Map(roles.map((role) => [role.id, role]));
      const rewards = (await listLevelRewards(req.params.guildId))
        .map(reward => rewardPayload(reward, byId.get(reward.roleId)));
      res.json({ ok: true, guildId: req.params.guildId, rewards, total: rewards.length, updatedAt: new Date().toISOString() });
    } catch (err) {
      sendApiError(res, err, 'Could not load level rewards.');
    }
  });

  app.post('/api/guilds/:guildId/level-rewards', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const level = normalizeRewardLevel(req.body?.level);
      const roles = await getDashboardRoles(guild, { requireFresh: true });
      const role = roles.find((item) => item.id === String(req.body?.roleId || ''));
      if (!role) return res.status(400).json({ ok: false, error: 'Role not found in this guild.' });
      if (!role.editable) return res.status(400).json({ ok: false, error: 'This role is not editable by the bot.' });
      const reward = await setLevelReward(req.params.guildId, level, role.id);
      res.json({ ok: true, guildId: req.params.guildId, reward: rewardPayload(reward, role), updatedAt: new Date().toISOString() });
    } catch (err) {
      sendApiError(res, err, 'Could not save level reward.');
    }
  });

  app.delete('/api/guilds/:guildId/level-rewards/:level', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const level = normalizeRewardLevel(req.params.level);
      const removed = await deleteLevelReward(req.params.guildId, level);
      res.json({ ok: true, guildId: req.params.guildId, level, removed, updatedAt: new Date().toISOString() });
    } catch (err) {
      sendApiError(res, err, 'Could not delete level reward.');
    }
  });
}

module.exports = { registerRoutes };

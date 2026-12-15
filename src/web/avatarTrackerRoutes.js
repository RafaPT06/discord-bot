const { ChannelType, PermissionFlagsBits } = require('discord.js');
const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const trackerStore = require('../db/avatarTrackers');

function registerRoutes(app) {
  // Roblox avatar tracker management (website proxies these authenticated endpoints).
  app.get('/api/guilds/:guildId/avatar-trackers', requireToken, async (req, res) => {
    try {
      if (!resolveGuild(req, res, 'Server not found.')) return;
      const rows = await trackerStore.listGuildTrackers(req.params.guildId);
      return res.json({ ok: true, trackers: rows });
    } catch (err) { return res.status(500).json({ ok: false, error: 'Unable to load avatar trackers.' }); }
  });

  app.post('/api/guilds/:guildId/avatar-trackers', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res, 'Server not found.');
      if (!guild) return;
      const channelId = String(req.body?.channelId || '');
      if (!/^\d{15,25}$/.test(channelId)) return res.status(400).json({ ok: false, error: 'Invalid channel ID.' });
      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || channel.type !== ChannelType.GuildText) return res.status(400).json({ ok: false, error: 'Select a text channel from this server.' });
      const botMember = guild.members.me || await guild.members.fetchMe();
      if (!channel.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) {
        return res.status(400).json({ ok: false, error: 'Meowz needs View Channel, Send Messages and Embed Links permissions.' });
      }
      const input = String(req.body?.user || '').trim();
      const match = input.match(/^(?:https?:\/\/(?:www\.)?roblox\.com\/users\/)?(\d{1,20})(?:\/profile\/?(?:\?.*)?)?$/i);
      let userId, username;
      if (match) {
        userId = match[1];
        const { request } = require('undici');
        const response = await request('https://users.roblox.com/v1/users/' + userId);
        if (response.statusCode !== 200) return res.status(400).json({ ok: false, error: 'Roblox user not found.' });
        username = (await response.body.json()).name;
      } else {
        if (!/^[A-Za-z0-9_]{3,20}$/.test(input)) return res.status(400).json({ ok: false, error: 'Enter a valid Roblox username or profile URL.' });
        const { resolveUsername } = require('../services/robloxApi');
        const result = await resolveUsername(input);
        userId = String(result.userId);
        username = result.name;
      }
      if (!username) return res.status(400).json({ ok: false, error: 'Roblox user not found.' });
      await trackerStore.upsertTracker(guild.id, userId, username, channelId);
      return res.json({ ok: true, userId, username, channelId });
    } catch (err) { console.error('Avatar tracker create:', err); return res.status(502).json({ ok: false, error: 'Could not add Roblox user.' }); }
  });

  app.patch('/api/guilds/:guildId/avatar-trackers/:userId', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res, 'Server not found.');
      if (!guild) return;
      const channelId = String(req.body?.channelId || '');
      const channel = await guild.channels.fetch(channelId).catch(() => null);
      if (!channel || channel.type !== ChannelType.GuildText) return res.status(400).json({ ok: false, error: 'Select a text channel from this server.' });
      const botMember = guild.members.me || await guild.members.fetchMe();
      if (!channel.permissionsFor(botMember)?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])) return res.status(400).json({ ok: false, error: 'Missing channel permissions.' });
      const rowCount = await trackerStore.updateTracker(guild.id, req.params.userId, channelId, req.body?.enabled === true);
      return res.status(rowCount ? 200 : 404).json({ ok: !!rowCount });
    } catch (err) { return res.status(500).json({ ok: false, error: 'Could not update tracker.' }); }
  });

  app.delete('/api/guilds/:guildId/avatar-trackers/:userId', requireToken, async (req, res) => {
    try {
      if (!resolveGuild(req, res, 'Server not found.')) return;
      await trackerStore.deleteTracker(req.params.guildId, req.params.userId);
      return res.json({ ok: true });
    } catch (err) { return res.status(500).json({ ok: false, error: 'Could not delete tracker.' }); }
  });
}

module.exports = { registerRoutes };

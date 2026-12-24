const { requireGuildTextDestination, normalizeOptionalChannelId } = require('../services/channelDelivery');
const { sendApiError } = require('./apiResponseSecurity');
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
      const { id: channelId } = await requireGuildTextDestination(guild, req.body?.channelId, {
        label: 'avatar tracker channel', allowAnnouncements: false, embeds: true, attachments: true,
      });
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
    } catch (err) {
      if (err?.statusCode === 400 || err?.statusCode === 503) return sendApiError(res, err, 'Could not validate avatar tracker channel.');
      console.error('Avatar tracker create:', err);
      return res.status(502).json({ ok: false, error: 'Could not add Roblox user.' });
    }
  });

  app.patch('/api/guilds/:guildId/avatar-trackers/:userId', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res, 'Server not found.');
      if (!guild) return;
      const channelId = normalizeOptionalChannelId(req.body?.channelId, 'avatar tracker channel');
      const enabled = req.body?.enabled === true;
      // Pausing an existing tracker must work even when its old channel was deleted.
      // Changing destinations (including while paused) or enabling always validates.
      const current = !enabled && channelId
        ? (await trackerStore.listGuildTrackers(guild.id)).find(row => String(row.userId) === req.params.userId)
        : null;
      if (enabled || !channelId || String(current?.channelId) !== channelId) {
        await requireGuildTextDestination(guild, channelId, {
          label: 'avatar tracker channel', allowAnnouncements: false, embeds: true, attachments: true,
        });
      }
      const rowCount = await trackerStore.updateTracker(guild.id, req.params.userId, channelId, enabled);
      return res.status(rowCount ? 200 : 404).json({ ok: !!rowCount });
    } catch (err) { return sendApiError(res, err, 'Could not update tracker.'); }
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

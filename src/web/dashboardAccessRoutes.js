const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const { getBotOwnerId, listDefaultAccessUsers, resolveManualAccessRows, searchGuildUsers } = require('../services/dashboardAccessUsers');
const { listEditImageAccessUsers, addEditImageAccessUser, removeEditImageAccessUser } = require('../services/editImageAccess');
const { listModerationBypassUsers, addModerationBypassUser, removeModerationBypassUser } = require('../services/moderationAccess');

// Share the dashboard workflow, not the underlying access policies or tables.
const accessRoutes = [
  {
    path: 'image-access',
    label: 'image access',
    userLabel: 'image access user',
    defaultMessage: 'This user already has default access.',
    list: listEditImageAccessUsers,
    add: addEditImageAccessUser,
    remove: removeEditImageAccessUser,
  },
  {
    path: 'moderation-access',
    label: 'moderation access',
    userLabel: 'moderation bypass user',
    defaultMessage: 'This user already has default moderation bypass.',
    list: listModerationBypassUsers,
    add: addModerationBypassUser,
    remove: removeModerationBypassUser,
  },
];

function parseUserId(value) {
  const id = String(value || '').trim();
  return /^\d{15,25}$/.test(id) ? id : null;
}

function registerRoutes(app) {
  const client = app.locals.meowzClient;

  app.get('/api/owner', requireToken, async (_req, res) => {
    try {
      const ownerId = getBotOwnerId(client);
      res.json({ ok: true, ownerId, updatedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Could not resolve bot owner.' });
    }
  });

  for (const { path, label, userLabel, defaultMessage, list, add, remove } of accessRoutes) {
    const route = `/api/guilds/:guildId/${path}`;

    app.get(route, requireToken, async (req, res) => {
      try {
        const guild = resolveGuild(req, res);
        if (!guild) return;
        const guildId = req.params.guildId;
        const defaultUsers = await listDefaultAccessUsers(client, guild);
        const defaultIds = new Set(defaultUsers.map(user => user.userId));
        const rows = await list(guildId);
        const users = await resolveManualAccessRows(client, guild, rows.filter(row => !defaultIds.has(row.user_id)));
        return res.json({
          ok: true,
          guildId,
          defaultUsers,
          users,
          total: users.length + defaultUsers.length,
          manualTotal: users.length,
          defaultTotal: defaultUsers.length,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        return res.status(500).json({ ok: false, error: `Could not load ${label}.` });
      }
    });

    app.post(route, requireToken, async (req, res) => {
      try {
        const guild = resolveGuild(req, res);
        if (!guild) return;
        const guildId = req.params.guildId;
        const userId = parseUserId(req.body?.userId);
        if (!userId) return res.status(400).json({ ok: false, error: 'Invalid Discord user ID.' });

        const defaultUsers = await listDefaultAccessUsers(client, guild);
        if (defaultUsers.some(user => user.userId === userId)) {
          return res.json({ ok: true, guildId, userId, defaultAccess: true, message: defaultMessage, updatedAt: new Date().toISOString() });
        }

        await add(guildId, userId, req.body?.addedBy || null);
        return res.json({ ok: true, guildId, userId, updatedAt: new Date().toISOString() });
      } catch (err) {
        return res.status(500).json({ ok: false, error: `Could not add ${userLabel}.` });
      }
    });

    app.delete(`${route}/:userId`, requireToken, async (req, res) => {
      try {
        const guild = resolveGuild(req, res);
        if (!guild) return;
        const guildId = req.params.guildId;
        const userId = parseUserId(req.params.userId);
        if (!userId) return res.status(400).json({ ok: false, error: 'Invalid Discord user ID.' });

        const removed = await remove(guildId, userId);
        return res.json({ ok: true, guildId, userId, removed, updatedAt: new Date().toISOString() });
      } catch (err) {
        return res.status(500).json({ ok: false, error: `Could not remove ${userLabel}.` });
      }
    });
  }

  app.get('/api/guilds/:guildId/users/search', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const users = await searchGuildUsers(client, guild, req.query.q || req.query.query || '', req.query.limit || 10);
      res.json({ ok: true, guildId: req.params.guildId, users, total: users.length, updatedAt: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ ok: false, error: 'Could not search guild users.' });
    }
  });
}

module.exports = { registerRoutes };

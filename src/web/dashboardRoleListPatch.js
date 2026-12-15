const { canManageRole } = require('./rolePermissions');
const { tokenAllowed } = require('./apiAuth');
const {
  backfillDashboardRolesFromAuditLog,
  listDashboardRoleRecords,
  pruneDashboardRoleRecords,
} = require('../services/dashboardRoles');



function rolePayload(guild, role, record) {
  const editable = canManageRole(guild, role);
  return {
    id: role.id,
    name: role.name,
    color: role.hexColor || null,
    position: role.position || 0,
    managed: Boolean(role.managed),
    editable,
    createdByMeowz: true,
    dashboardCreatedAt: record?.created_at || null,
    dashboardCreatedBy: record?.created_by || null,
  };
}

async function listDashboardRoles(req, res) {
  if (!tokenAllowed(req)) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  try {
    const guild = req.app.locals.meowzClient?.guilds?.cache?.get(String(req.params.guildId || ''));
    if (!guild) return res.status(404).json({ ok: false, error: 'Guild not found.' });

    try { await guild.roles.fetch(); } catch {}
    await backfillDashboardRolesFromAuditLog(guild, req.app.locals.meowzClient?.user?.id);

    const records = await listDashboardRoleRecords(guild.id);
    const existingIds = [...guild.roles.cache.keys()];
    await pruneDashboardRoleRecords(guild.id, existingIds);

    const roles = records
      .map((record) => {
        const role = guild.roles.cache.get(String(record.role_id));
        return role ? rolePayload(guild, role, record) : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.position - a.position || String(a.name).localeCompare(String(b.name)));

    return res.json({
      ok: true,
      guildId: guild.id,
      roles,
      total: roles.length,
      filtered: 'meowz-created',
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    return res.status(error.statusCode || 500).json({
      ok: false,
      error: error.message || 'Could not load Meowz-created roles.',
    });
  }
}

function registerRoutes(app) {
  app.get('/api/guilds/:guildId/dashboard-roles', listDashboardRoles);
}

module.exports = { registerRoutes };

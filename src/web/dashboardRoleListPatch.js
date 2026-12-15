const { serializeRole } = require('./rolePermissions');
const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const {
  backfillDashboardRolesFromAuditLog,
  listDashboardRoleRecords,
  pruneDashboardRoleRecords,
} = require('../services/dashboardRoles');



function rolePayload(guild, role, record) {
  return {
    ...serializeRole(guild, role),
    createdByMeowz: true,
    dashboardCreatedAt: record?.created_at || null,
    dashboardCreatedBy: record?.created_by || null,
  };
}

async function listDashboardRoles(req, res) {
  try {
    const guild = resolveGuild(req, res);
    if (!guild) return;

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
  app.get('/api/guilds/:guildId/dashboard-roles', requireToken, listDashboardRoles);
}

module.exports = { registerRoutes };

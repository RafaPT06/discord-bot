const { requireToken } = require("./apiAuth");
const { resolveGuild } = require("./guildContext");
const { readPanelDiagnostics } = require("../services/panelDiagnostics");

function registerRoutes(app) {
  app.get("/api/guilds/:guildId/panel-diagnostics", requireToken, async (req, res) => {
    const guild = resolveGuild(req, res);
    if (!guild) return;
    try {
      const diagnostics = await readPanelDiagnostics(req.app.locals.meowzClient, guild.id, guild);
      // No owner-only backup target, environment, runtime or internal errors.
      return res.json({ ok: true, ...diagnostics });
    } catch {
      return res.status(503).json({ ok: false, error: "Panel diagnostics unavailable." });
    }
  });
}

module.exports = { registerRoutes };

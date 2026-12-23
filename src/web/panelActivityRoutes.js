const { requireToken } = require("./apiAuth");
const { resolveGuild } = require("./guildContext");
const { readPanelActivity } = require("../services/panelActivity");

function registerRoutes(app) {
  app.get("/api/guilds/:guildId/panel-activity", requireToken, async (req, res) => {
    res.set("Cache-Control", "no-store");
    const guild = resolveGuild(req, res);
    if (!guild) return;
    try {
      return res.json({ ok: true, ...await readPanelActivity(guild.id) });
    } catch {
      return res.status(503).json({ ok: false, error: "Panel activity unavailable." });
    }
  });
}

module.exports = { registerRoutes };

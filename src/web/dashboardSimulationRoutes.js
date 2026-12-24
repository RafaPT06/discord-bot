const { requireToken } = require('./apiAuth');
const { resolveGuild } = require('./guildContext');
const { sendApiError } = require('./apiResponseSecurity');
const { runDashboardSimulation } = require('../services/dashboardSimulations');

function registerRoutes(app) {
  const client = app.locals.meowzClient;

  app.post('/api/guilds/:guildId/simulations/:event', requireToken, async (req, res) => {
    try {
      const guild = resolveGuild(req, res);
      if (!guild) return;
      const data = await runDashboardSimulation(client, guild, req.params.event, {
        userId: req.body?.userId,
      });
      return res.json(data);
    } catch (err) {
      return sendApiError(res, err, 'Could not run dashboard simulation.');
    }
  });
}

module.exports = { registerRoutes };

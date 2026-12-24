const { registerRoutes: registerCoreSettingsRoutes } = require('./coreSettingsRoutes');
const { registerRoutes: registerGuildResourceRoutes } = require('./guildResourceRoutes');
const { registerRoutes: registerDashboardAccessRoutes } = require('./dashboardAccessRoutes');
const { secureApiHeaders, apiErrorHandler } = require('./apiResponseSecurity');
const { registerRoutes: registerPanelDiagnosticsRoutes } = require('./panelDiagnosticsRoutes');
const { registerRoutes: registerPanelActivityRoutes } = require('./panelActivityRoutes');
const { registerRoutes: registerSystemChannelRoutes } = require('./systemChannelRoutes');
const { registerRoutes: registerAvatarTrackerRoutes } = require('./avatarTrackerRoutes');
const { registerRoutes: registerRoleCreationRoutes } = require('./roleCreationPatch');
const { registerRoutes: registerRoleDeletionRoutes } = require('./roleDeletionPatch');
const { registerRoutes: registerDashboardRoleListRoutes } = require('./dashboardRoleListPatch');
const { registerRoutes: registerStarboardDashboardRoutes } = require('./starboardDashboardPatch');
const { registerRoutes: registerBackupDashboardRoutes } = require('./backupDashboardPatch');
const { registerRoutes: registerServerLayoutDashboardRoutes } = require('./serverLayoutDashboardPatch');
const { registerRoutes: registerBotStatusRoutes } = require('./botStatusRoutes');
const { registerRoutes: registerCommandMetadataRoutes } = require('./commandMetadataRoutes');
const { registerRoutes: registerCardPreviewRoutes } = require('./cardPreviewRoutes');
const { registerRoutes: registerDashboardSimulationRoutes } = require('./dashboardSimulationRoutes');
const express = require('express');

let started = false;

function startBotApi(client) {
  if (started) return;
  started = true;

  const app = express();
  app.locals.meowzClient = client;
  const port = Number(process.env.PORT || process.env.BOT_API_PORT || 3001);

  app.disable('x-powered-by');
  app.use(secureApiHeaders);
  app.use(express.json());

  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', process.env.WEBSITE_ORIGIN || '*');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });

  registerBotStatusRoutes(app);
  registerCardPreviewRoutes(app);
  registerCommandMetadataRoutes(app);
  registerGuildResourceRoutes(app);
  registerDashboardAccessRoutes(app);
  registerCoreSettingsRoutes(app);
  registerDashboardSimulationRoutes(app);

  registerRoleCreationRoutes(app);
  registerRoleDeletionRoutes(app);
  registerDashboardRoleListRoutes(app);
  registerStarboardDashboardRoutes(app);
  registerBackupDashboardRoutes(app);
  registerServerLayoutDashboardRoutes(app);
  registerAvatarTrackerRoutes(app);
  registerPanelDiagnosticsRoutes(app);
  registerPanelActivityRoutes(app);
  registerSystemChannelRoutes(app);

  app.use(apiErrorHandler);

  app.listen(port, '0.0.0.0', () => {
    console.log(`Bot API running on port ${port}`);
  });
}

module.exports = { startBotApi };

const { MessageFlags } = require("discord.js");
const { canRunCommand, getHelpCommandPermissions } = require("../services/commandPerms");
const { getMaintenanceEnabled } = require("../services/maintenance");
const { isBackupOwner } = require("../services/backupPolicy");

const PAGE_INFO = {
  overview: { label: "Overview", description: "Server and bot status" },
  channels: { label: "Channels", description: "Configured destinations and setup" },
  diag: { label: "Diagnostics", description: "Permissions and configuration checks" },
  usage: { label: "Usage", description: "Server command activity" },
  feed: { label: "Feed", description: "Event feed settings and test" },
  perms: { label: "Permissions", description: "Command permission overrides" },
  logs: { label: "Logs", description: "Recent server panel events" },
  system: { label: "System", description: "Bot-wide runtime information", owner: true },
  backups: { label: "Backups", description: "Approved backup destination", owner: true },
  sim: { label: "Simulation", description: "Owner-only test commands", owner: true },
};
const ACTIONS = {
  setup_wizard: {
    page: "channels", command: "setup_channels", label: "Setup channels", manager: true,
    confirmation: "Create or reuse the four bot system channels and replace their saved destinations for deploy, Roblox, errors and feed. This does not configure full database backups.",
  },
  deploy_test: { page: "channels", command: "deploy_test", label: "Test deploy channel" },
  feed_test: { page: "feed", command: "feed_test", label: "Test feed", manager: true },
  logs_clear: {
    page: "logs", command: "perm_clear", label: "Clear panel logs", manager: true,
    confirmation: "Delete this server's panel event history. This does not delete Discord messages or other server logs.",
  },
  maintenance_toggle: {
    page: "system", command: "maintenance", label: "Toggle maintenance", owner: true,
    confirmation: "Change maintenance mode for the entire bot, affecting all servers.",
  },
  backup_now: {
    page: "backups", command: "test_backup", label: "Send backup", owner: true,
    confirmation: "Send a full database backup to the approved private destination. The existing backup safety checks still apply.",
  },
};
const SELECT_PREFIX = "panel_select:";
const DENIED = "You no longer have permission to use this panel.";
const STALE = "This panel has been replaced or expired. Run /panel to open your private control panel.";

function visiblePages(owner) {
  return Object.keys(PAGE_INFO).filter(page => owner || !PAGE_INFO[page].owner);
}

function isPrivatePanel(interaction, userId) {
  return Boolean(interaction.guildId && userId === interaction.user?.id &&
    interaction.message?.flags?.has(MessageFlags.Ephemeral));
}

async function getPanelAccess(interaction) {
  if (!interaction.guildId || !interaction.user?.id ||
      !await canRunCommand(interaction, "panel").catch(() => false)) return null;
  const owner = isBackupOwner(interaction.user.id);
  if (!owner && await getMaintenanceEnabled().catch(() => true)) return null;
  const manager = owner || Boolean(interaction.memberPermissions?.has("ManageGuild"));
  const candidates = Object.entries(ACTIONS).filter(([, action]) =>
    (!action.owner || owner) && (!action.manager || manager));
  const { allowed } = await getHelpCommandPermissions(interaction, candidates.map(([, action]) => action.command));
  return {
    owner,
    pages: visiblePages(owner),
    actions: new Set(candidates.filter(([, action]) => allowed.has(action.command)).map(([id]) => id)),
  };
}

module.exports = { PAGE_INFO, ACTIONS, SELECT_PREFIX, DENIED, STALE, visiblePages, isPrivatePanel, getPanelAccess };

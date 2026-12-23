const { randomBytes } = require("node:crypto");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } = require("discord.js");
const { pool } = require("../db/pool");
const { canRunCommand } = require("../services/commandPerms");
const { addPanelEvent, clearPanelEvents } = require("../services/panelEvents");
const { getMaintenanceEnabled, setMaintenanceEnabled } = require("../services/maintenance");
const { refreshPresenceRotation } = require("../services/presenceManager");
const { runBackupNow } = require("../services/backupScheduler");
const { sendFeed, setFeedChannel } = require("../services/feed");
const { infoEmbed, successEmbed, errorEmbed } = require("../utils/embeds");
const { ACTIONS, STALE, DENIED, isPrivatePanel, getPanelAccess } = require("../utils/panelAccess");
const { buildPanelPayload } = require("../utils/panelView");

const confirmations = new Map();
const CONFIRM_TTL = 2 * 60_000;

function createConfirmation(interaction, action, page) {
  const now = Date.now();
  for (const [key, value] of confirmations) {
    if (value.expires <= now || (value.userId === interaction.user.id && value.guildId === interaction.guildId)) confirmations.delete(key);
  }
  if (confirmations.size >= 1000) confirmations.delete(confirmations.keys().next().value);
  const nonce = randomBytes(12).toString("hex");
  confirmations.set(nonce, { action, page, userId: interaction.user.id, guildId: interaction.guildId, expires: now + CONFIRM_TTL });
  const button = (decision, label, style) => new ButtonBuilder()
    .setCustomId(`panelact:${decision}:${nonce}:${interaction.user.id}`).setLabel(label).setStyle(style);
  return {
    content: null,
    embeds: [infoEmbed("Confirm · " + ACTIONS[action].label, ACTIONS[action].confirmation)],
    components: [new ActionRowBuilder().addComponents(
      button("confirm", "Confirm", ButtonStyle.Danger),
      button("cancel", "Cancel", ButtonStyle.Secondary),
    )],
    allowedMentions: { parse: [] },
  };
}

async function upsertSetting(table, guildId, channelId) {
  await pool.query(
    `INSERT INTO ${table} (guild_id, channel_id)
     VALUES ($1, $2)
     ON CONFLICT (guild_id) DO UPDATE SET channel_id=EXCLUDED.channel_id, enabled=TRUE, updated_at=NOW()`,
    [guildId, channelId]
  );
}

async function runSetupWizard(interaction) {
  const guild = interaction.guild;
  if (!guild?.members.me?.permissions?.has(PermissionFlagsBits.ManageChannels)) {
    throw new Error("Bot is missing Manage Channels permission.");
  }
  let category = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === "bot");
  if (!category) category = await guild.channels.create({ name: "bot", type: ChannelType.GuildCategory });
  const overwrites = [
    { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.SendMessages] },
    { id: interaction.client.user.id, allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks, PermissionFlagsBits.AttachFiles] },
  ];
  async function ensureText(name) {
    const existing = guild.channels.cache.find(c =>
      (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement) &&
      c.parentId === category.id && c.name.toLowerCase() === name);
    return existing || guild.channels.create({ name, type: ChannelType.GuildText, parent: category.id, permissionOverwrites: overwrites });
  }
  const deploy = await ensureText("deploy-updates");
  const roblox = await ensureText("roblox-alerts");
  const error = await ensureText("error-alerts");
  const feed = await ensureText("bot-feed");
  await upsertSetting("deploy_channel_settings", interaction.guildId, deploy.id);
  await upsertSetting("roblox_alert_settings", interaction.guildId, roblox.id);
  await upsertSetting("error_alert_settings", interaction.guildId, error.id);
  await setFeedChannel(interaction.guildId, feed.id);
  return "System channels are configured. Backups and other settings are unchanged.";
}

async function testDeployChannel(client, guildId) {
  const { rows } = await pool.query("SELECT channel_id FROM deploy_channel_settings WHERE guild_id=$1 AND enabled=TRUE LIMIT 1", [guildId]);
  if (!rows[0]?.channel_id) return false;
  const channel = await client.channels.fetch(rows[0].channel_id).catch(() => null);
  if (!channel || channel.guildId !== guildId || !channel.isTextBased()) return false;
  await channel.send({ embeds: [infoEmbed("Deploy notification test", "Meowz reached this server's configured deploy channel.")], allowedMentions: { parse: [] } });
  return true;
}

async function performAction(interaction, client, action) {
  const guildId = interaction.guildId;
  const who = `<@${interaction.user.id}>`;
  let message;
  switch (action) {
    case "maintenance_toggle": {
      const next = !await getMaintenanceEnabled();
      await setMaintenanceEnabled(next);
      await refreshPresenceRotation(client).catch(() => {});
      message = `Maintenance is now ${next ? "enabled" : "disabled"} for all servers.`;
      break;
    }
    case "backup_now":
      await runBackupNow(client, guildId, "panel");
      message = "Backup sent to the approved destination.";
      break;
    case "feed_test": {
      const sent = await sendFeed(client, guildId, 2, infoEmbed("Feed test", "Meowz reached this server's configured feed channel."));
      if (!sent) return { ok: false, message: "Feed test was not sent. Check the configured channel, feed level, bot permissions, or try again in a moment." };
      message = "Feed test sent.";
      break;
    }
    case "deploy_test":
      if (!await testDeployChannel(client, guildId)) return { ok: false, message: "No reachable deploy channel is configured for this server." };
      message = "Deploy test sent to this server's configured channel.";
      break;
    case "setup_wizard":
      message = await runSetupWizard(interaction);
      break;
    case "logs_clear":
      await clearPanelEvents(guildId);
      message = "Panel logs cleared.";
      break;
    default:
      throw new Error("Unknown panel action");
  }
  // Logging is best-effort: a completed mutation must not be reported as failed
  // solely because its audit event could not be saved.
  await addPanelEvent(guildId, { level: 2, kind: action, message: `${message} (by ${who})` }).catch(() => {});
  return { ok: true, message };
}

async function handlePanelAction(interaction, client) {
  const parts = String(interaction.customId || "").split(":");
  const [, type, pageOrNonce, userId] = parts;
  if (parts.length !== 4 || !isPrivatePanel(interaction, userId)) {
    return interaction.reply({ content: STALE, ephemeral: true });
  }
  await interaction.deferUpdate();

  let action = type;
  let page = pageOrNonce;
  let pending = null;
  if (type === "confirm" || type === "cancel") {
    pending = confirmations.get(pageOrNonce);
    if (!pending || pending.expires <= Date.now() ||
        pending.userId !== userId || pending.guildId !== interaction.guildId) {
      return interaction.followUp({ content: STALE, ephemeral: true });
    }
    // Consume synchronously before any awaits; duplicate clicks cannot execute twice.
    confirmations.delete(pageOrNonce);
    action = pending.action;
    page = pending.page;
  }

  try {
    const access = await getPanelAccess(interaction);
    if (!access || !access.pages.includes(page)) {
      return interaction.editReply({ content: DENIED, embeds: [], components: [] });
    }
    if (type === "cancel" || action === "refresh") {
      return interaction.editReply(await buildPanelPayload(interaction, client, access, page));
    }
    const spec = ACTIONS[action];
    if (!spec || spec.page !== page || !access.actions.has(action) ||
        !await canRunCommand(interaction, spec.command).catch(() => false)) {
      return interaction.editReply({ content: DENIED, embeds: [], components: [] });
    }
    if (spec.confirmation && !pending) return interaction.editReply(createConfirmation(interaction, action, page));

    // Remove confirm buttons before doing anything with side effects.
    if (pending) await interaction.editReply({ content: "Applying action…", embeds: [], components: [] });
    let outcome;
    try {
      outcome = await performAction(interaction, client, action);
    } catch (err) {
      console.error("panel action error:", err);
      await addPanelEvent(interaction.guildId, { level: 1, kind: "error", message: `Panel action failed (${action})` }).catch(() => {});
      outcome = { ok: false, message: "The action could not be completed. Check the configuration and bot permissions before retrying." };
    }
    // Result is private and the user keeps the current page after the action.
    const result = outcome.ok ? successEmbed("Action completed", outcome.message) : errorEmbed("Action not completed", outcome.message);
    await interaction.followUp({ embeds: [result], ephemeral: true, allowedMentions: { parse: [] } }).catch(() => {});
    return interaction.editReply(await buildPanelPayload(interaction, client, access, page));
  } catch (err) {
    console.error("panel action interaction error:", err);
    return interaction.editReply({ content: "The panel could not be loaded. Please try /panel again.", embeds: [], components: [] });
  }
}

module.exports = { handlePanelAction };

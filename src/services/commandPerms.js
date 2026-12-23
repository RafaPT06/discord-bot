const { pool } = require("../db/pool");
const { isUserAllowedForEditImage } = require("./editImageAccess");

// Always allowed to everyone (Guild + DMs)
const PUBLIC_COMMANDS = new Set([
  "help",
  "ping",
  "compliment",
  "roast",
  "mimic",
  "cat",
  "crazy",
  "poll",
  "quote",
  "suggest",
  "8ball",
  "would_you_rather",
  "fact",
  "trivia",
  "roblox_profile",
  "roblox_avatar",
  "roblox_game",
]);

// Default: requires Manage Server (unless overridden via /perm_set)
const MANAGE_GUILD_COMMANDS = new Set([
  // Panel / setup
  "panel",
  "setup_channels",

  // Channels / settings
  "set_deploy_channel",
  "show_deploy_channel",
  "reset_deploy_channel",
  "set_roblox_alert_channel",
  "show_roblox_alert_channel",
  "reset_roblox_alert_channel",
  "set_error_alert_channel",
  "show_error_alert_channel",
  "reset_error_alert_channel",
  "set_feed_channel",
  "show_feed_channel",
  "reset_feed_channel",
  "feed_level",
  "feed_test",

  // Content
  "add_compliment",
  "add_roast",
  "list_compliments",
  "list_roasts",
  "remove_compliment",
  "remove_roast",

  // TODOs
  "todo_add",
  "todo_list",
  "todo_done",

  // Permissions system
  "perm_set",
  "perm_add_role",
  "perm_show",
  "perm_list",
  "perm_clear",
  "permissions_check",
  "edit_image_access",
  "starboard",

  // Tests (still restricted)
  "deploy_test",
  "test_error_alert",
]);

// Owner-only by default (unless overridden via /perm_set)
const OWNER_COMMANDS = new Set([
  "set_backup_channel",
  "show_backup_channel",
  "reset_backup_channel",
  "test_backup",
  "simulate_backup",
  "edit_image",
  "maintenance",
  "presence",
  "set_bubble_status",
  "roblox_status",
  "simulate_deploy",
  "simulate_error",
  "simulate_roblox",
  "simulate_feed",
]);

// Never delegable through /perm_set: bot-wide account or data operations.
const STRICT_OWNER_COMMANDS = new Set([
  "set_bubble_status",
  "set_backup_channel",
  "show_backup_channel",
  "reset_backup_channel",
  "test_backup",
  "simulate_backup",
]);

// Some commands additionally enforce permissions in their own handlers rather
// than in the global permission table. Keep this metadata read-only: it must
// describe access, never grant it or change the execution checks below.
const HANDLER_MANAGE_GUILD_COMMANDS = new Set([
  "set_welcome_channel", "reset_welcome_channel",
  "set_goodbye_channel", "reset_goodbye_channel",
  "set_level_channel", "reset_level_channel",
  "set_prefix", "set_card_background", "reset_card_background", "voice",
]);
const MODERATION_COMMANDS = new Set(["warn", "warnings", "clear_warnings"]);
const HANDLER_OWNER_COMMANDS = new Set([
  "maintenance", "simulate_deploy", "simulate_error", "simulate_roblox", "simulate_feed",
]);

function describeCommandAccess(name, raw = {}) {
  if (STRICT_OWNER_COMMANDS.has(name) || HANDLER_OWNER_COMMANDS.has(name)) {
    return { visibility: "owner", accessDescription: "Restricted to the bot owner." };
  }
  if (name === "edit_image") {
    return { visibility: "restricted", accessDescription: "Bot owner or users explicitly approved through AI Image Access in the server dashboard." };
  }
  if (OWNER_COMMANDS.has(name)) {
    return { visibility: "owner", accessDescription: "Bot owner by default; server-specific command permission overrides may apply." };
  }
  if (MODERATION_COMMANDS.has(name)) {
    return { visibility: "admin", accessDescription: "Requires Discord's Moderate Members permission by default; server command permissions may vary." };
  }
  if (HANDLER_MANAGE_GUILD_COMMANDS.has(name) || MANAGE_GUILD_COMMANDS.has(name)) {
    return { visibility: "admin", accessDescription: "Requires Manage Server or bot owner by default; command-specific restrictions or server permission overrides may apply." };
  }
  if (raw.default_member_permissions != null) {
    return { visibility: "admin", accessDescription: "Restricted by the command's Discord permission settings." };
  }
  if (name === "suggest") {
    return { visibility: "public", accessDescription: "Anyone can submit a suggestion; listing, approving and rejecting suggestions require Manage Server." };
  }
  return { visibility: "public", accessDescription: "Available to members by default; server-specific permissions may apply." };
}

function isOwner(interaction) {
  return interaction.user?.id === process.env.OWNER_ID;
}

function hasManageGuild(interaction) {
  return Boolean(interaction.memberPermissions?.has("ManageGuild"));
}

function memberRoleIds(interaction) {
  const roles = interaction.member?.roles;
  if (roles?.cache) return [...roles.cache.keys()];
  return [];
}

// Shared by execution and the read-only help snapshot. Normal execution always
// uses the database-backed readers; help can reuse a single guild snapshot.
const liveReaders = {
  image: isUserAllowedForEditImage,
  async overrides(guildId, commandName) {
    const { rows } = await pool.query(
      `SELECT allowed_role_ids, allow_manage_guild
       FROM command_permissions
       WHERE guild_id=$1 AND command_name=$2`,
      [guildId, commandName]
    );
    return rows;
  },
};

async function evaluateCommandPermission(interaction, commandName, targetMember, readers) {
  const inGuild = Boolean(interaction.guildId);
  const targetUser = targetMember?.user || interaction.user;
  const targetId = targetUser?.id || interaction.user?.id;
  const targetRoles = targetMember?.roles?.cache
    ? [...targetMember.roles.cache.keys()]
    : memberRoleIds(interaction);
  const targetHasManageGuild = targetMember?.permissions
    ? Boolean(targetMember.permissions.has("ManageGuild"))
    : hasManageGuild(interaction);
  const targetIsOwner = targetId === process.env.OWNER_ID;

  const reasons = [];
  const result = (allowed, source) => ({
    allowed,
    commandName,
    source,
    targetId,
    targetIsOwner,
    hasManageGuild: targetHasManageGuild,
    roleIds: targetRoles,
    reasons,
  });

  if (!inGuild) {
    reasons.push(PUBLIC_COMMANDS.has(commandName) ? "Public command is allowed in DMs." : "Only public commands are allowed in DMs.");
    return result(PUBLIC_COMMANDS.has(commandName), "dm");
  }

  if (PUBLIC_COMMANDS.has(commandName)) {
    reasons.push("This command is public.");
    return result(true, "public");
  }

  if (targetIsOwner) {
    reasons.push("Bot owner bypass applies.");
    return result(true, "owner");
  }

  if (STRICT_OWNER_COMMANDS.has(commandName)) {
    reasons.push("This command is restricted to the bot owner and cannot be delegated.");
    return result(false, "strict_owner_only");
  }

  if (commandName === "edit_image") {
    const allowedForImageEdit = await readers.image(interaction.guildId, targetId);
    reasons.push(allowedForImageEdit
      ? "Allowed by the /edit_image access list."
      : "Not listed in the /edit_image access list.");
    return result(allowedForImageEdit, allowedForImageEdit ? "edit_image_user" : "edit_image_denied");
  }

  const rows = await readers.overrides(interaction.guildId, commandName);

  if (rows.length) {
    const allowedRoles = rows[0].allowed_role_ids || [];
    const allowManageGuild = rows[0].allow_manage_guild !== false;

    reasons.push("Custom permission override exists.");
    if (allowManageGuild && targetHasManageGuild) {
      reasons.push("Allowed because Manage Server is enabled for this command and the user has it.");
      return result(true, "custom_manage_guild");
    }

    if (!allowedRoles.length) {
      reasons.push(allowManageGuild ? "No allowed roles matched." : "Manage Server is disabled and no allowed roles are configured.");
      return result(false, "custom_denied");
    }

    const myRoles = new Set(targetRoles);
    const matched = allowedRoles.filter((rid) => myRoles.has(rid));
    if (matched.length) {
      reasons.push(`Allowed by role override: ${matched.map((id) => `<@&${id}>`).join(", ")}.`);
      return result(true, "custom_role");
    }

    reasons.push(`Required role override did not match: ${allowedRoles.map((id) => `<@&${id}>`).join(", ")}.`);
    return result(false, "custom_denied");
  }

  if (OWNER_COMMANDS.has(commandName)) {
    reasons.push("Default rule: owner-only command.");
    return result(false, "default_owner_only");
  }

  if (MANAGE_GUILD_COMMANDS.has(commandName)) {
    reasons.push("Default rule: requires Manage Server.");
    return result(targetHasManageGuild, "default_manage_guild");
  }

  reasons.push("No restriction matched, so the command is open by default.");
  return result(true, "default_open");
}

async function explainCommandPermission(interaction, commandName, targetMember = null) {
  return evaluateCommandPermission(interaction, commandName, targetMember, liveReaders);
}

// Help is a discovery aid, not a permission grant. Read overrides in one query,
// and fail closed for restricted entries if saved permissions cannot be loaded.
async function getHelpCommandPermissions(interaction, names) {
  const commands = [...new Set(names)];
  const allowed = new Set();
  let partial = false;
  const guildId = interaction.guildId;
  const owner = Boolean(interaction.user?.id && isOwner(interaction));
  let rowsByName = new Map();
  let imageAllowed = false;

  if (guildId && !owner) {
    try {
      const { rows } = await pool.query(
        `SELECT command_name, allowed_role_ids, allow_manage_guild
         FROM command_permissions WHERE guild_id=$1 AND command_name=ANY($2::text[])`,
        [guildId, commands.filter(name => !PUBLIC_COMMANDS.has(name))]
      );
      for (const row of rows) rowsByName.set(row.command_name, [row]);
    } catch {
      partial = true;
      rowsByName = null;
    }
    if (commands.includes("edit_image")) {
      try {
        // Unlike the execution helper, discovery never initializes or writes tables.
        const { rows } = await pool.query(
          "SELECT 1 FROM edit_image_access_users WHERE guild_id=$1 AND user_id=$2 LIMIT 1",
          [guildId, interaction.user.id]
        );
        imageAllowed = rows.length > 0;
      } catch {
        partial = true;
      }
    }
  }

  const readers = {
    image: async () => imageAllowed,
    overrides: async (_guild, name) => rowsByName?.get(name) || [],
  };

  for (const name of commands) {
    if (guildId && !owner && !rowsByName && !PUBLIC_COMMANDS.has(name) && name !== "edit_image") continue;
    const result = await evaluateCommandPermission(interaction, name, null, readers);
    if (result.allowed) allowed.add(name);
  }
  return { allowed, partial };
}

async function canRunCommand(interaction, commandName) {
  const info = await explainCommandPermission(interaction, commandName);
  return info.allowed;
}

module.exports = { canRunCommand, getHelpCommandPermissions, explainCommandPermission, describeCommandAccess, PUBLIC_COMMANDS, MANAGE_GUILD_COMMANDS, OWNER_COMMANDS, STRICT_OWNER_COMMANDS };

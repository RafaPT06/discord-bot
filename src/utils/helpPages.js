const {
  ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder,
  InteractionContextType, StringSelectMenuBuilder, escapeMarkdown,
} = require("discord.js");
const { BRAND_COLORS } = require("./brandColors");
const { describeCommandAccess, getHelpCommandPermissions } = require("../services/commandPerms");
const { getGuildPrefix } = require("../services/prefixSettings");
const { PREFIX_SUPPORTED } = require("../services/prefixCommands");

const WEBSITE = "https://meowz.up.railway.app";
const PAGE_INFO = {
  start: ["Getting started", "Find commands, text shortcuts and setup links"],
  social: ["Community & fun", "Entertainment, polls, quotes and suggestions"],
  leveling: ["Levels & profiles", "XP, rank, profiles and achievements"],
  roblox: ["Roblox", "Profiles, avatars, games and friends"],
  tools: ["Utilities", "Bot latency, image editing and other tools"],
  moderation: ["Moderation", "Member warnings and moderation settings"],
  settings: ["Server settings", "Welcome, leveling, channels and voice"],
  management: ["Admin tools", "Permissions, content, diagnostics and tests"],
  owner: ["Owner tools", "Bot-wide controls and backups"],
  text: ["Text commands", "Shortcuts using the current server prefix"],
};
const SOCIAL = new Set(["compliment", "roast", "mimic", "cat", "crazy", "poll", "quote", "suggest", "8ball", "would_you_rather", "fact", "trivia"]);
const LEVELING = new Set(["level", "leaderboard", "profile", "stats", "achievements"]);
const MODERATION = new Set(["warn", "warnings", "clear_warnings"]);
const HANDLER_MANAGERS = new Set([
  "add_compliment", "add_roast", "remove_compliment", "remove_roast",
  "perm_add_role", "perm_clear", "perm_list", "perm_set", "perm_show",
  "reset_deploy_channel", "set_deploy_channel", "show_deploy_channel",
  "reset_card_background", "set_card_background", "reset_goodbye_channel",
  "reset_level_channel", "reset_welcome_channel", "set_goodbye_channel",
  "set_level_channel", "set_prefix", "set_welcome_channel", "setup_channels",
  "todo_add", "todo_done", "todo_list", "edit_image_access", "voice",
]);
// These public global commands have server-only handlers.
const GUILD_ONLY_PUBLIC = new Set(["quote", "suggest"]);
const OPEN_ID = "help:open";
const SELECT_PREFIX = "help_select:";

function category(name, access) {
  if (access === "owner") return "owner";
  if (SOCIAL.has(name)) return "social";
  if (LEVELING.has(name)) return "leveling";
  if (MODERATION.has(name)) return "moderation";
  if (name.startsWith("roblox_")) return "roblox";
  if (name === "voice" || name === "setup_channels" || name === "starboard" ||
      /^(set|show|reset)_(?!backup)/.test(name) ||
      /^simulate_(welcome|goodbye|level_up)$/.test(name)) return "settings";
  return access === "admin" ? "management" : "tools";
}

function code(value) {
  // A custom prefix can contain Markdown punctuation. Keep it literal in help.
  const clean = String(value).replace(/[\r\n]/g, " ");
  return clean.includes("`") ? escapeMarkdown(clean) : "`" + clean + "`";
}

function defaultDiscordAccess(interaction, raw) {
  if (raw.default_member_permissions == null) return true;
  try {
    const bits = BigInt(raw.default_member_permissions);
    return bits === 0n ? Boolean(interaction.memberPermissions?.has("Administrator")) :
      Boolean(interaction.memberPermissions?.has(bits));
  } catch {
    return false;
  }
}

function compatibleContext(interaction, raw) {
  if (interaction.guildId) return !raw.contexts || raw.contexts.includes(InteractionContextType.Guild);
  if (raw.dm_permission === false || GUILD_ONLY_PUBLIC.has(raw.name)) return false;
  if (!raw.contexts) return true;
  return raw.contexts.includes(interaction.context ?? InteractionContextType.BotDM);
}

function entriesFrom(client) {
  return Array.from(client.commands?.values() || []).flatMap(cmd => {
    try {
      const raw = cmd.data.toJSON();
      return raw?.name && raw?.description ? [raw] : [];
    } catch {
      // One invalid registration should not break the entire guide.
      return [];
    }
  }).sort((a, b) => a.name.localeCompare(b.name));
}

function commandLine(raw, managesGuild) {
  let name = "/" + raw.name;
  let description = raw.description;
  if (raw.name === "quote") {
    name += " random";
    description = managesGuild ? "Browse quotes; save, list or remove them too." : "Browse quotes; save or list them too.";
  }
  if (raw.name === "suggest") {
    name += " add";
    description = managesGuild ? "Submit suggestions; use list, approve or reject to manage them." : "Submit a suggestion.";
  }
  return code(name) + " — " + description;
}

function prefixLines(interaction, prefix, { shared = false } = {}) {
  const owner = Boolean(interaction.user?.id && interaction.user.id === process.env.OWNER_ID);
  const canManage = Boolean(interaction.guildId && (owner || interaction.memberPermissions?.has("ManageGuild")));
  return Array.from(PREFIX_SUPPORTED.values())
    .filter(info => (interaction.guildId || info.dm) && (!info.admin || (!shared && canManage)))
    .map(info => code(prefix + info.usage));
}

async function loadGuide(interaction, client) {
  const owner = Boolean(interaction.user?.id && interaction.user.id === process.env.OWNER_ID);
  const managesGuild = Boolean(interaction.memberPermissions?.has("ManageGuild"));
  const canManage = Boolean(interaction.guildId && (owner || managesGuild));
  const candidates = entriesFrom(client).filter(raw => {
    const { visibility } = describeCommandAccess(raw.name, raw);
    if (!compatibleContext(interaction, raw) || !defaultDiscordAccess(interaction, raw)) return false;
    // Keep the owner category undiscoverable to other users, even if an
    // individual owner-default command can be delegated by a custom override.
    if (visibility === "owner" && !owner) return false;
    if (HANDLER_MANAGERS.has(raw.name) && !canManage) return false;
    return true;
  });
  const [{ allowed, partial }, prefix] = await Promise.all([
    getHelpCommandPermissions(interaction, candidates.map(raw => raw.name)),
    getGuildPrefix(interaction.guildId),
  ]);
  const pages = Object.fromEntries(Object.keys(PAGE_INFO).map(page => [page, []]));
  for (const raw of candidates) {
    if (!allowed.has(raw.name) || raw.name === "help") continue;
    const { visibility } = describeCommandAccess(raw.name, raw);
    pages[category(raw.name, visibility)].push(commandLine(raw, managesGuild));
  }
  pages.text = prefixLines(interaction, prefix);

  return { pages, prefix, canManage, partial, allowed, guild: Boolean(interaction.guildId) };
}

function helpEmbed(title, description) {
  return new EmbedBuilder().setColor(BRAND_COLORS.primary).setTitle(title).setDescription(description);
}

function links(canManage) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Documentation").setURL(WEBSITE + "/docs"),
  );
  if (canManage) row.addComponents(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Dashboard").setURL(WEBSITE + "/dashboard"));
  return row;
}

// Split long categories into bounded select options, preserving every command.
function pageChunks(lines) {
  const chunks = [];
  let current = [];
  let length = 0;
  for (const line of lines) {
    if (current.length && length + line.length + 1 > 3200) {
      chunks.push(current.join("\n"));
      current = [];
      length = 0;
    }
    current.push(line);
    length += line.length + 1;
  }
  if (current.length) chunks.push(current.join("\n"));
  return chunks;
}

async function buildHelpPayload(interaction, client, requested = "start") {
  const guide = await loadGuide(interaction, client);
  const pages = new Map([["start", { title: PAGE_INFO.start[0], description: PAGE_INFO.start[1] }]]);
  for (const [key, lines] of Object.entries(guide.pages)) {
    if (!lines.length) continue;
    const chunks = pageChunks(lines);
    chunks.forEach((body, index) => {
      const [title, description] = PAGE_INFO[key];
      const part = chunks.length > 1 ? ` (${index + 1}/${chunks.length})` : "";
      pages.set(index ? `${key}:${index}` : key, { title: title + part, description, body });
    });
  }
  const active = pages.has(requested) ? requested : "start";
  const page = pages.get(active);
  const intro = [
    guide.guild ? "Choose a category to explore commands in this server." : "Choose a category to explore commands available in direct messages.",
    "",
    "**Try a command**",
    ...(guide.allowed.has("ping") ? [code("/ping") + " — check Meowz's latency."] : []),
    ...(guide.allowed.has("cat") ? [code("/cat") + " — get a random cat."] : []),
    code(guide.prefix + "help") + " — use text shortcuts.",
    "",
    "**Your guide**",
    ...Array.from(pages.entries()).filter(([id]) => id !== "start" && !id.includes(":"))
      .map(([, item]) => "**" + item.title.replace(/ \(\d+\/\d+\)$/, "") + "** — " + item.description),
  ];
  if (guide.canManage) intro.push("", "Open the dashboard to configure your server, then run its Setup check to review saved settings.");
  const footer = guide.partial
    ? "Some permissions could not be checked. Restricted commands may be missing."
    : "Based on current Meowz access and default Discord permissions. Server overrides and command checks may still apply.";
  const embed = helpEmbed("Meowz · " + page.title, active === "start" ? intro.join("\n") : page.body)
    .setFooter({ text: active === "text" ? "Text shortcuts have their own permission rules." : footer });
  const menu = new StringSelectMenuBuilder()
    .setCustomId(SELECT_PREFIX + interaction.user.id)
    .setPlaceholder("Choose a command category")
    .addOptions(Array.from(pages.entries()).map(([value, item]) => ({
      label: item.title,
      description: item.description,
      value,
      default: value === active,
    })));
  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(menu), links(guide.canManage)], allowedMentions: { parse: [] } };
}

async function buildPrefixHelpPayload(interaction) {
  const prefix = await getGuildPrefix(interaction.guildId);
  const embed = helpEmbed("Meowz · Text commands", [
    "Use these public shortcuts, or open a private guide for slash commands and server tools.",
    "",
    ...prefixLines(interaction, prefix, { shared: true }),
  ].join("\n"));
  return {
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder().setStyle(ButtonStyle.Secondary).setCustomId(OPEN_ID).setLabel("Open command guide"),
      new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel("Documentation").setURL(WEBSITE + "/docs"),
    )],
    allowedMentions: { parse: [] },
  };
}

module.exports = { buildHelpPayload, buildPrefixHelpPayload, OPEN_ID, SELECT_PREFIX };

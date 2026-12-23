const assert = require("node:assert/strict");
const {
  SlashCommandBuilder, InteractionContextType, PermissionsBitField,
  PermissionFlagsBits, MessageFlags, MessageFlagsBitField,
} = require("discord.js");
const { pool } = require("../src/db/pool");
const { getHelpCommandPermissions, canRunCommand } = require("../src/services/commandPerms");
const { buildHelpPayload, buildPrefixHelpPayload, SELECT_PREFIX } = require("../src/utils/helpPages");
const help = require("../src/commands/help");
const { handleHelpButton, handleHelpSelect } = require("../src/handlers/helpButtons");

const originalQuery = pool.query;
const originalOwner = process.env.OWNER_ID;
process.env.OWNER_ID = "owner";
const baseCommands = [
  ["help"], ["ping"], ["cat"], ["level"], ["quote"], ["suggest"], ["roblox_profile"],
  ["roblox_friends"], ["panel"], ["setup_channels"], ["set_prefix"], ["set_welcome_channel"],
  ["warn", PermissionFlagsBits.ModerateMembers], ["edit_image"], ["maintenance"],
  ["set_bubble_status"], ["set_backup_channel", PermissionFlagsBits.ManageGuild],
  ["starboard"], ["simulate_welcome", PermissionFlagsBits.ManageGuild],
];
function registry(rows = baseCommands) {
  return { commands: new Map(rows.map(([name, bits, contexts]) => {
    const data = new SlashCommandBuilder().setName(name).setDescription("Learn about " + name);
    if (bits != null) data.setDefaultMemberPermissions(bits);
    if (contexts) data.setContexts(...contexts);
    return [name, { data }];
  })) };
}
const client = registry();
let records = [];
let overrides = [];
let imageAccess = false;
let unavailable = false;
let prefix = "!";
pool.query = async (sql, args) => {
  records.push([sql, args]);
  if (sql.includes("prefix_settings")) return { rows: [{ prefix }] };
  if (sql.includes("edit_image_access_users")) {
    if (unavailable) throw new Error("offline");
    return { rows: imageAccess ? [{}] : [] };
  }
  if (sql.includes("command_permissions")) {
    if (unavailable) throw new Error("offline");
    if (Array.isArray(args[1])) return { rows: overrides.filter(row => args[1].includes(row.command_name)) };
    return { rows: overrides.filter(row => row.command_name === args[1]) };
  }
  throw new Error("Unexpected query: " + sql);
};
function user(id = "member", permissions = [], roles = [], guildId = "guild") {
  return {
    user: { id }, guildId,
    context: guildId ? InteractionContextType.Guild : InteractionContextType.BotDM,
    member: { roles: { cache: new Map(roles.map(role => [role, {}])) } },
    memberPermissions: new PermissionsBitField(permissions),
    client,
  };
}
function json(payload) {
  return {
    embed: payload.embeds[0].toJSON(),
    components: payload.components.map(row => row.toJSON()),
  };
}
function values(payload) {
  return json(payload).components[0].components[0].options.map(option => option.value);
}
async function guide(who, page) { return buildHelpPayload(who, client, page); }

(async () => {
  const ordinary = user();
  let payload = await guide(ordinary);
  assert.match(json(payload).embed.title, /Getting started/);
  assert.equal(json(payload).embed.color, 0xa0a0a0);
  assert.match(json(payload).embed.description, /!help/);
  assert(!values(payload).includes("owner"));
  assert(!values(payload).includes("management"));
  assert(!values(payload).includes("moderation"));
  assert.equal(records.filter(([sql]) => sql.includes("command_permissions")).length, 1);
  assert.equal(records.filter(([sql]) => sql.includes("edit_image_access_users")).length, 1);
  assert(records.every(([sql]) => /^\s*SELECT/i.test(sql)));
  payload = await guide(ordinary, "owner");
  assert.match(json(payload).embed.title, /Getting started/);
  assert.doesNotMatch(json(payload).embed.description, /set_bubble_status|maintenance|test_backup/);
  payload = await guide(ordinary, "social");
  assert.match(json(payload).embed.description, /\/suggest add/);
  assert.doesNotMatch(json(payload).embed.description, /approve|reject|remove/);
  payload = await guide(ordinary, "text");
  assert.match(json(payload).embed.description, /!help/);
  assert.doesNotMatch(json(payload).embed.description, /set_prefix/);

  const manager = user("manager", [PermissionFlagsBits.ManageGuild]);
  payload = await guide(manager, "settings");
  assert.match(json(payload).embed.description, /\/set_welcome_channel/);
  assert(!values(payload).includes("owner"));
  assert(values(payload).includes("management"));
  assert(json(payload).components[1].components.some(button => button.label === "Dashboard"));
  payload = await guide(manager, "text");
  assert.match(json(payload).embed.description, /!set_prefix/);

  const moderator = user("mod", [PermissionFlagsBits.ModerateMembers]);
  payload = await guide(moderator, "moderation");
  assert.match(json(payload).embed.description, /\/warn/);
  assert(!values(payload).includes("management"));

  records = [];
  const owner = user("owner", [PermissionFlagsBits.ManageGuild]);
  payload = await guide(owner, "owner");
  assert.match(json(payload).embed.description, /\/maintenance/);
  assert.match(json(payload).embed.description, /\/set_bubble_status/);
  assert.match(json(payload).embed.description, /\/set_backup_channel/);
  assert.equal(records.filter(([sql]) => sql.includes("command_permissions") || sql.includes("edit_image_access_users")).length, 0);

  records = [];
  const dm = user("owner", [], [], null);
  payload = await guide(dm);
  assert(!values(payload).includes("owner"));
  assert(!values(payload).includes("leveling"));
  assert(!values(payload).includes("settings"));
  assert(!values(payload).includes("management"));
  assert.match(json(payload).embed.description, /\.help/);
  assert.equal(records.length, 0);
  payload = await guide(dm, "social");
  assert.doesNotMatch(json(payload).embed.description, /\/quote|\/suggest/);
  payload = await guide(dm, "roblox");
  assert.match(json(payload).embed.description, /\/roblox_profile/);
  assert.doesNotMatch(json(payload).embed.description, /\/roblox_friends/);

  // The actual command permission engine and help see the same saved overrides.
  overrides = [
    { command_name: "starboard", allowed_role_ids: ["trusted"], allow_manage_guild: false },
    { command_name: "panel", allowed_role_ids: [], allow_manage_guild: false },
    { command_name: "level", allowed_role_ids: [], allow_manage_guild: false },
    { command_name: "setup_channels", allowed_role_ids: ["trusted"], allow_manage_guild: false },
    { command_name: "maintenance", allowed_role_ids: ["trusted"], allow_manage_guild: false },
  ];
  const trusted = user("trusted-user", [], ["trusted"]);
  const snapshot = await getHelpCommandPermissions(trusted, ["starboard", "panel", "level", "setup_channels", "maintenance"]);
  for (const command of ["starboard", "panel", "level", "setup_channels", "maintenance"]) {
    assert.equal(snapshot.allowed.has(command), await canRunCommand(trusted, command), command);
  }
  payload = await guide(trusted, "settings");
  assert.match(json(payload).embed.description, /\/starboard/);
  assert.doesNotMatch(json(payload).embed.description, /\/setup_channels/);
  assert(!values(payload).includes("owner"));
  assert(!values(payload).includes("leveling"));
  assert(!values(await guide(manager)).includes("management"));
  imageAccess = true;
  payload = await guide(trusted, "tools");
  assert.match(json(payload).embed.description, /\/edit_image/);
  imageAccess = false;
  assert.doesNotMatch(json(await guide(trusted, "tools")).embed.description, /\/edit_image/);

  unavailable = true;
  payload = await guide(manager);
  assert.match(json(payload).embed.footer.text, /could not be checked/);
  assert(!values(payload).includes("settings"));
  assert(!values(payload).includes("management"));
  assert(values(payload).includes("social"));
  unavailable = false;
  overrides = [];

  // Text-prefix guide is public and does not contain admin/owner options.
  records = [];
  payload = await buildPrefixHelpPayload(owner);
  assert.doesNotMatch(json(payload).embed.description, /set_prefix|maintenance|backup/);
  assert.equal(json(payload).components[0].components[0].custom_id, "help:open");
  assert.equal(records.length, 1);

  const calls = [];
  const interaction = {
    ...owner,
    isChatInputCommand: () => true,
    deferReply: async opts => calls.push(["deferReply", opts]),
    editReply: async data => calls.push(["editReply", data]),
    reply: async data => calls.push(["reply", data]),
    deferUpdate: async () => calls.push(["deferUpdate"]),
  };
  await help.execute(interaction, client);
  assert.deepEqual(calls[0], ["deferReply", { ephemeral: true }]);
  assert(values(calls[1][1]).includes("owner"));

  calls.length = 0;
  await help.execute({ ...interaction, isChatInputCommand: () => false }, client);
  assert.equal(calls[0][0], "reply");
  assert.doesNotMatch(json(calls[0][1]).embed.description, /set_prefix|maintenance/);

  calls.length = 0;
  await handleHelpButton({ ...interaction, ...ordinary, customId: "help:owner" }, client);
  assert.deepEqual(calls[0], ["deferReply", { ephemeral: true }]);
  assert(!values(calls[1][1]).includes("owner"));

  calls.length = 0;
  await handleHelpSelect({
    ...interaction, ...ordinary, customId: SELECT_PREFIX + "owner",
    message: { flags: new MessageFlagsBitField(MessageFlags.Ephemeral) }, values: ["owner"],
  }, client);
  assert.equal(calls[0][0], "reply");
  assert.equal(calls[0][1].ephemeral, true);
  assert.equal(calls.length, 1);

  calls.length = 0;
  await handleHelpSelect({
    ...interaction, ...ordinary, customId: SELECT_PREFIX + "member",
    message: { flags: new MessageFlagsBitField(0) }, values: ["owner"],
  }, client);
  assert.equal(calls[0][0], "reply");

  calls.length = 0;
  await handleHelpSelect({
    ...interaction, ...ordinary, customId: SELECT_PREFIX + "member",
    message: { flags: new MessageFlagsBitField(MessageFlags.Ephemeral) }, values: ["owner"],
  }, client);
  assert.equal(calls[0][0], "deferUpdate");
  assert.match(json(calls[1][1]).embed.title, /Getting started/);
  assert(!values(calls[1][1]).includes("owner"));

  // Large categories remain within Discord embed limits and keep every entry.
  const lots = registry(Array.from({ length: 60 }, (_, i) => ["utility_" + i]));
  for (const command of lots.commands.values()) command.data.setDescription("A".repeat(100));
  payload = await buildHelpPayload(ordinary, lots, "tools");
  const parts = values(payload).filter(id => id.startsWith("tools"));
  assert(parts.length > 1);
  const seen = new Set();
  for (const part of parts) {
    const view = json(await buildHelpPayload(ordinary, lots, part));
    assert(view.embed.description.length <= 4096);
    for (const match of view.embed.description.matchAll(/\/utility_(\d+)/g)) seen.add(match[1]);
  }
  assert.equal(seen.size, 60);

  console.log("Help guide: scoped access, role overrides, DM context, prefix help, private interactions, snapshot failures and pagination passed");
})().catch(err => {
  console.error(err);
  process.exitCode = 1;
}).finally(async () => {
  pool.query = originalQuery;
  if (originalOwner === undefined) delete process.env.OWNER_ID; else process.env.OWNER_ID = originalOwner;
  await pool.end();
});

const assert = require('node:assert/strict');
const { resolveGuild } = require('../src/web/guildContext');
const { canManageRole, serializeRole } = require('../src/web/rolePermissions');
const { PermissionFlagsBits } = require('discord.js');

const guild = { id: 'guild', members: { me: {
  permissions: { has: (permission) => permission === PermissionFlagsBits.ManageRoles },
  roles: { highest: {} },
} } };
const req = { app: { locals: { meowzClient: { guilds: { cache: new Map([['guild', guild]]) } } } }, params: { guildId: 'guild' } };
let status, body;
const res = { status(value) { status = value; return this; }, json(value) { body = value; } };
assert.equal(resolveGuild(req, res), guild);
assert.equal(status, undefined);
req.params.guildId = 'missing';
assert.equal(resolveGuild(req, res), null);
assert.equal(status, 404);
assert.deepEqual(body, { ok: false, error: 'Guild not found.' });
assert.equal(resolveGuild(req, res, 'Server not found.'), null);
assert.equal(body.error, 'Server not found.');
const role = { id: 'role', name: 'Member', hexColor: '#ffffff', position: 1, managed: false, comparePositionTo: () => -1 };
assert.equal(canManageRole(guild, role), true);
assert.equal(canManageRole(guild, { ...role, managed: true }), false);
assert.equal(canManageRole(guild, { ...role, id: guild.id }), false);
assert.equal(canManageRole(guild, { ...role, comparePositionTo: () => 0 }), false);
assert.equal(canManageRole(guild, { ...role, comparePositionTo: () => 1 }), false);
assert.equal(canManageRole(guild, role, null), false);
assert.equal(canManageRole(guild, role, { permissions: { has: () => false } }), false);
assert.deepEqual(serializeRole(guild, role), {
  id: 'role', name: 'Member', color: '#ffffff', position: 1, managed: false, editable: true,
});
console.log('Guild context and role permissions tests passed');

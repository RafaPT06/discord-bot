const { PermissionFlagsBits } = require('discord.js');

function canManageRole(guild, role, member = guild.members.me) {
  return Boolean(role && !role.managed && role.id !== guild.id
    && member?.permissions?.has(PermissionFlagsBits.ManageRoles)
    && role.comparePositionTo(member.roles.highest) < 0);
}

function serializeRole(guild, role) {
  return {
    id: role.id,
    name: role.name,
    color: role.hexColor || null,
    position: role.position || 0,
    managed: Boolean(role.managed),
    editable: canManageRole(guild, role),
  };
}

module.exports = { canManageRole, serializeRole };

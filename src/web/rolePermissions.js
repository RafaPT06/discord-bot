const { PermissionFlagsBits } = require('discord.js');

function canManageRole(guild, role, member = guild.members.me) {
  return Boolean(role && !role.managed && role.id !== guild.id
    && member?.permissions?.has(PermissionFlagsBits.ManageRoles)
    && role.comparePositionTo(member.roles.highest) < 0);
}

module.exports = { canManageRole };

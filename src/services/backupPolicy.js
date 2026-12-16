// Full-database exports are restricted to one explicitly approved destination.
// A saved Discord server setting is not sufficient authorization to export data.
const SNOWFLAKE = /^\d{15,25}$/;

function trustedBackupTarget(env = process.env) {
  const guildId = String(env.BACKUP_GUILD_ID || '').trim();
  const channelId = String(env.BACKUP_CHANNEL_ID || '').trim();
  return SNOWFLAKE.test(guildId) && SNOWFLAKE.test(channelId) ? { guildId, channelId } : null;
}

function isTrustedBackupTarget(guildId, channelId, env = process.env) {
  const target = trustedBackupTarget(env);
  return Boolean(target && target.guildId === String(guildId) && target.channelId === String(channelId));
}

function assertTrustedBackupTarget(guildId, channelId, env = process.env) {
  if (!isTrustedBackupTarget(guildId, channelId, env)) {
    const error = new Error('Full backups require the bot owner to configure an approved private destination.');
    error.statusCode = 403;
    throw error;
  }
}

function isBackupOwner(userId, env = process.env) {
  const ownerId = String(env.OWNER_ID || '').trim();
  return Boolean(ownerId && String(userId || '') === ownerId);
}

module.exports = { trustedBackupTarget, isTrustedBackupTarget, assertTrustedBackupTarget, isBackupOwner };

// Dashboard destinations must be ordinary guild text channels (or announcement
// channels where supported), not threads, forums, DMs or channels in other guilds.
const permissionLabels = {
  ViewChannel: 'View Channel',
  SendMessages: 'Send Messages',
  EmbedLinks: 'Embed Links',
  AttachFiles: 'Attach Files',
};

class ChannelDeliveryError extends Error {
  constructor(message, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

function normalizeOptionalChannelId(value, label = 'channel') {
  if (value === undefined || value === null) return value;
  if (typeof value !== 'string') throw new ChannelDeliveryError(`Invalid ${label} ID.`);
  const id = value.trim();
  if (!id) return null;
  if (!/^\d{15,25}$/.test(id)) throw new ChannelDeliveryError(`Invalid ${label} ID.`);
  return id;
}

function isGuildTextDestination(guild, channel, { allowAnnouncements = true } = {}) {
  return Boolean(guild?.id && channel?.guildId === guild.id &&
    (channel.type === 0 || (allowAnnouncements && channel.type === 5)) &&
    typeof channel.send === 'function');
}

// A read-only permissions snapshot for dashboard hints. Never substitute
// missing data with a denial; the save path independently checks Discord.
function channelDeliveryPermissions(guild, channel) {
  if (!isGuildTextDestination(guild, channel) || !guild.members?.me) return null;
  try {
    const permissions = channel.permissionsFor(guild.members.me);
    if (!permissions) return null;
    return Object.fromEntries(Object.keys(permissionLabels).map(key => [key, permissions.has(key)]));
  } catch {
    return null;
  }
}

async function requireGuildTextDestination(guild, value, {
  label = 'channel', allowAnnouncements = true, embeds = false, attachments = false,
} = {}) {
  const id = normalizeOptionalChannelId(value, label);
  if (!id) throw new ChannelDeliveryError(`Choose a valid ${label}.`);
  let channel;
  try {
    channel = await guild.channels.fetch(id, { force: true });
  } catch (error) {
    if ([10003, 50001, 50013].includes(Number(error?.code)) || [403, 404].includes(error?.status)) {
      throw new ChannelDeliveryError(`The selected ${label} is unavailable in this server.`);
    }
    throw new ChannelDeliveryError('Discord channel lookup failed. Try again later.', 503);
  }
  if (!isGuildTextDestination(guild, channel, { allowAnnouncements }) || channel.id !== id) {
    const types = allowAnnouncements ? 'text or announcement channel' : 'text channel';
    throw new ChannelDeliveryError(`Choose a ${types} in this server for the ${label}.`);
  }
  let botMember, permissions;
  try {
    botMember = guild.members.me || await guild.members.fetchMe();
    permissions = botMember && channel.permissionsFor(botMember);
  } catch {
    throw new ChannelDeliveryError('Discord permission lookup failed. Try again later.', 503);
  }
  const required = ['ViewChannel', 'SendMessages'];
  if (embeds) required.push('EmbedLinks');
  if (attachments) required.push('AttachFiles');
  if (!permissions?.has(required)) {
    throw new ChannelDeliveryError(`Meowz needs ${required.map(key => permissionLabels[key]).join(', ')} in the ${label}.`);
  }
  return channel;
}

// A disabled feature may retain its previous destination, even if it is now
// inaccessible. A newly selected destination or a re-enabled feature is checked.
async function validateConfiguredChannel(guild, { channelId, previousId, enabled, ...options }) {
  if (!channelId || (!enabled && channelId === previousId)) return;
  await requireGuildTextDestination(guild, channelId, options);
}

module.exports = {
  ChannelDeliveryError, normalizeOptionalChannelId, isGuildTextDestination,
  requireGuildTextDestination, validateConfiguredChannel, channelDeliveryPermissions,
};

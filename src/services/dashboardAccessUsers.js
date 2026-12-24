const { PermissionFlagsBits } = require('discord.js');

async function resolveAccessUser(client, guild, userId, source, fallbackLabel = null) {
  let username = null;
  let displayName = fallbackLabel || null;
  let avatarUrl = null;

  try {
    const member = await guild.members.fetch(userId);
    username = member.user?.tag || member.user?.username || null;
    displayName = member.displayName || username || displayName;
    avatarUrl = member.user?.displayAvatarURL?.({ size: 64 }) || null;
  } catch {
    try {
      const user = await client.users.fetch(userId);
      username = user.tag || user.username || null;
      displayName = username || displayName;
      avatarUrl = user.displayAvatarURL?.({ size: 64 }) || null;
    } catch {}
  }

  return {
    userId,
    username,
    displayName: displayName || username || userId,
    avatarUrl,
    source,
    removable: false,
  };
}

function getBotOwnerId(client) {
  const envOwner = process.env.OWNER_ID || process.env.BOT_OWNER_ID;
  if (envOwner) return envOwner;
  const appOwner = client.application?.owner;
  if (!appOwner) return null;
  if (appOwner.id) return appOwner.id;
  if (appOwner.user?.id) return appOwner.user.id;
  return null;
}

async function listDefaultAccessUsers(client, guild) {
  const users = [];
  const seen = new Set();
  const ownerId = getBotOwnerId(client);

  if (ownerId) {
    const owner = await resolveAccessUser(client, guild, ownerId, 'bot_owner', 'Bot owner');
    users.push(owner);
    seen.add(ownerId);
  }

  try {
    await guild.members.fetch();
  } catch {
    // If the bot cannot fetch all members, fall back to the member cache.
  }

  const managers = Array.from(guild.members.cache.values())
    .filter((member) => {
      if (member.user?.bot) return false;
      if (seen.has(member.id)) return false;
      return member.permissions?.has(PermissionFlagsBits.ManageGuild);
    })
    .map((member) => ({
      userId: member.id,
      username: member.user?.tag || member.user?.username || null,
      displayName: member.displayName || member.user?.username || member.id,
      avatarUrl: member.user?.displayAvatarURL?.({ size: 64 }) || null,
      source: 'manage_server',
      removable: false,
    }))
    .sort((a, b) => String(a.displayName).localeCompare(String(b.displayName)));

  users.push(...managers);
  return users;
}

async function resolveManualAccessRows(client, guild, rows) {
  return Promise.all(rows.map(async (row) => ({
    ...await resolveAccessUser(client, guild, row.user_id, 'manual'),
    addedBy: row.added_by,
    createdAt: row.created_at,
    removable: true,
  })));
}

async function searchGuildUsers(client, guild, query, limit = 10) {
  const raw = String(query || '').trim();
  if (!raw) return [];
  const numeric = /^\d{15,25}$/.test(raw);
  const maxResults = Math.min(Math.max(Number(limit) || 10, 1), 25);
  const seen = new Set();
  const results = [];

  function addMember(member) {
    if (!member?.user || member.user.bot || seen.has(member.id)) return;
    seen.add(member.id);
    results.push({
      userId: member.id,
      username: member.user.tag || member.user.username || null,
      displayName: member.displayName || member.user.username || member.id,
      avatarUrl: member.user.displayAvatarURL?.({ size: 64 }) || null,
    });
  }

  if (numeric) {
    try { addMember(await guild.members.fetch(raw)); } catch {}
    if (!seen.has(raw)) {
      try {
        const user = await client.users.fetch(raw);
        if (!user.bot) {
          seen.add(user.id);
          results.push({ userId: user.id, username: user.tag || user.username || null, displayName: user.username || user.id, avatarUrl: user.displayAvatarURL?.({ size: 64 }) || null });
        }
      } catch {}
    }
  }

  try {
    const fetched = await guild.members.search({ query: raw, limit: maxResults });
    fetched.forEach(addMember);
  } catch {
    try { await guild.members.fetch(); } catch {}
    const lower = raw.toLowerCase();
    Array.from(guild.members.cache.values())
      .filter((member) => !member.user?.bot && (
        member.user?.username?.toLowerCase().includes(lower) ||
        member.user?.tag?.toLowerCase().includes(lower) ||
        member.displayName?.toLowerCase().includes(lower) ||
        member.id === raw
      ))
      .sort((a, b) => String(a.displayName || a.user?.username || '').localeCompare(String(b.displayName || b.user?.username || '')))
      .slice(0, maxResults)
      .forEach(addMember);
  }

  return results.slice(0, maxResults);
}

module.exports = { getBotOwnerId, listDefaultAccessUsers, resolveManualAccessRows, searchGuildUsers };

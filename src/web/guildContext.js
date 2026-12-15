// Resolve guilds only after the route's authentication middleware succeeds.
function resolveGuild(req, res, notFoundMessage = 'Guild not found.') {
  const guild = req.app.locals.meowzClient?.guilds?.cache?.get(String(req.params.guildId || ''));
  if (!guild) {
    res.status(404).json({ ok: false, error: notFoundMessage });
    return null;
  }
  return guild;
}

module.exports = { resolveGuild };

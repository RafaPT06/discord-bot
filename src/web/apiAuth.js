const { timingSafeEqual } = require('node:crypto');

function tokenAllowed(req, token = process.env.BOT_API_TOKEN) {
  if (typeof token !== 'string' || !token.trim()) return false;
  const authorization = req?.headers?.authorization;
  if (typeof authorization !== 'string') return false;
  const actual = Buffer.from(authorization);
  const expected = Buffer.from(`Bearer ${token}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function requireToken(req, res, next) {
  if (!tokenAllowed(req)) return res.status(401).json({ ok: false, error: 'Unauthorized' });
  return next();
}

module.exports = { tokenAllowed, requireToken };

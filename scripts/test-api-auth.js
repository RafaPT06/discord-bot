const assert = require('node:assert/strict');
const { tokenAllowed, requireToken } = require('../src/web/apiAuth');
const req = (authorization) => ({ headers: { authorization } });
assert.equal(tokenAllowed(req('Bearer test'), 'test'), true);
for (const value of [undefined, '', 'Bearer wrong', 'Basic test', 'Bearer tes']) {
  assert.equal(tokenAllowed(req(value), 'test'), false);
}
for (const token of ['', ' ', null]) {
  assert.equal(tokenAllowed(req('Bearer test'), token), false);
}
const previous = process.env.BOT_API_TOKEN;
try {
  delete process.env.BOT_API_TOKEN;
  let status;
  let body;
  requireToken(req('Bearer test'), {
    status(value) { status = value; return this; },
    json(value) { body = value; },
  }, () => assert.fail('Unexpected authorization'));
  assert.equal(status, 401);
  assert.deepEqual(body, { ok: false, error: 'Unauthorized' });
  process.env.BOT_API_TOKEN = 'test';
  let called = false;
  requireToken(req('Bearer test'), {}, () => { called = true; });
  assert.equal(called, true);
} finally {
  if (previous === undefined) delete process.env.BOT_API_TOKEN;
  else process.env.BOT_API_TOKEN = previous;
}
console.log('API authentication regression tests passed');

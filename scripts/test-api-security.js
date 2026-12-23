const assert = require('node:assert/strict');
const { tokenAllowed } = require('../src/web/apiAuth');
const { secureApiHeaders, apiErrorHandler, sendApiError } = require('../src/web/apiResponseSecurity');
const token = 'example-test-token';
const req = authorization => ({ headers: { authorization } });
assert.equal(tokenAllowed(req('Bearer ' + token), token), true);
for (const value of [undefined, '', 'bearer ' + token, 'Bearer ' + token + ' ', 'Bearer wrong-token', ['Bearer ' + token]]) {
  assert.equal(tokenAllowed(req(value), token), false);
}
for (const secret of ['', ' ', null, 123]) assert.equal(tokenAllowed(req('Bearer ' + token), secret), false);
assert.equal(tokenAllowed({}, token), false);
const headers = {};
let next = 0;
const res = { setHeader(key, value) { headers[key] = value; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
secureApiHeaders({}, res, () => next++);
assert.equal(next, 1);
assert.deepEqual(headers, { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
for (const [type, status] of [['entity.too.large', 413], ['entity.parse.failed', 400], ['other', 500]]) {
  apiErrorHandler({ type, message: 'sensitive internal details' }, {}, res, () => assert.fail());
  assert.equal(res.code, status);
  assert(!res.body.error.includes('sensitive'));
}
sendApiError(res, { statusCode: 409, message: 'Refresh and retry.' }, 'Failed.');
assert.equal(res.code, 409);
assert.equal(res.body.error, 'Refresh and retry.');
sendApiError(res, { message: 'sensitive internal details' }, 'Failed.');
assert.equal(res.code, 500);
assert.equal(res.body.error, 'Failed.');
res.headersSent = true;
const err = new Error('test');
apiErrorHandler(err, {}, res, e => assert.equal(e, err));
console.log('Bot API security tests passed');

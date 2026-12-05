'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const B = require('../../assets/js/api-base.js');

test('the site uses the club API', () => {
  assert.equal(B.base('ncan.nz'), 'https://api.ncan.nz/v1');
  assert.equal(B.base(''), 'https://api.ncan.nz/v1');
  assert.equal(B.API, 'https://api.ncan.nz/v1');
});

test('this computer uses the API on port 8765', () => {
  assert.equal(B.base('localhost'), 'http://localhost:8765/v1');
  assert.equal(B.base('127.0.0.1'), 'http://127.0.0.1:8765/v1');
  assert.equal(B.base('localhost.evil.nz'), 'https://api.ncan.nz/v1');
});

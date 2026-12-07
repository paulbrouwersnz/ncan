// Tests for assets/js/install-app.js: who gets the iPhone "Add to Home Screen" hint.
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const I = require('../../assets/js/install-app.js');

test('iPhones and iPads get the Home Screen hint', () => {
  assert.equal(I.isIOS('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15', 5), true);
  assert.equal(I.isIOS('Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)', 5), true);
  // iPadOS says it's a Mac, but has a touch screen
  assert.equal(I.isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 5), true);
});

test('computers and Android phones don’t (their browsers offer to install)', () => {
  assert.equal(I.isIOS('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', 0), false);
  assert.equal(I.isIOS('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Edg/131.0', 0), false);
  assert.equal(I.isIOS('Mozilla/5.0 (Linux; Android 15) Chrome/131.0 Mobile', 5), false);
});

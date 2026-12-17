'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../src/core.js');
require('../src/dom.js');
const {setInlineText} = globalThis.CGWDOM;

test('inline labels have no DOM text and update accessible names without redundant writes', () => {
  const attrs = new Map();
  let changes = 0;
  const node = {
    textContent: 'Complete',
    getAttribute: k => attrs.get(k) ?? null,
    hasAttribute: k => attrs.has(k),
    setAttribute(k,v) { changes++; attrs.set(k,v); },
    removeAttribute(k) { changes++; attrs.delete(k); },
  };
  setInlineText(node, 'Complete');
  assert.equal(node.textContent, '');
  assert.equal(attrs.get('data-cgw-inline-label'), 'Complete');
  assert.equal(attrs.get('aria-label'), 'Complete');
  setInlineText(node, 'Complete');
  assert.equal(changes, 2);
  setInlineText(node, '✓ Done · Expand');
  assert.equal(node.textContent, '');
  assert.equal(attrs.get('aria-label'), '✓ Done · Expand');
  setInlineText(node, '2', '2 exchanges');
  assert.equal(attrs.get('data-cgw-inline-label'), '2');
  assert.equal(attrs.get('aria-label'), '2 exchanges');
  setInlineText(node, '');
  assert.ok(!attrs.has('aria-label'));
  assert.equal(attrs.get('data-cgw-inline-label'), '');
});

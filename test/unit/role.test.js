import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roleFor } from '../../src/app/role.js';

test('roleFor', () => {
  assert.equal(roleFor({ isOwner: true, canEdit: true, canWrite: true, isPerson: false }), 'admin');
  assert.equal(roleFor({ isOwner: false, canEdit: true, canWrite: true, isPerson: false }), 'admin');
  // With the root rule at write: admin, Contributors get can("data.write") === false, like Viewers.
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: false, isPerson: true }), 'team');
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: false, isPerson: false }), 'tv');
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: true, isPerson: false }), 'team');
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: null, isPerson: false }), 'tv');
});

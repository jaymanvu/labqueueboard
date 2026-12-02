import { test } from 'node:test';
import assert from 'node:assert/strict';
import { roleFor } from '../../src/app/role.js';

test('roleFor', () => {
  assert.equal(roleFor({ isOwner: true, canEdit: true, canWrite: true }), 'admin');
  assert.equal(roleFor({ isOwner: false, canEdit: true, canWrite: true }), 'admin');
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: true }), 'team');
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: null }), 'team');
  assert.equal(roleFor({ isOwner: false, canEdit: false, canWrite: false }), 'tv');
});

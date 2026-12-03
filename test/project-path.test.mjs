import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveProjectPath } from '../dist/project-path.js';

test('an explicit project argument wins', () => {
  assert.equal(resolveProjectPath('/a/ion', { CLAUDE_PROJECT_DIR: '/a/ion_wt2' }, '/x'), '/a/ion');
});

test('without an argument, the Claude session folder is the project', () => {
  assert.equal(resolveProjectPath(undefined, { CLAUDE_PROJECT_DIR: '/a/ion_wt2' }, '/x'), '/a/ion_wt2');
  assert.equal(resolveProjectPath('', { CLAUDE_PROJECT_DIR: '/a/ion_wt2' }, '/x'), '/a/ion_wt2');
});

test('without an argument or CLAUDE_PROJECT_DIR, the working folder is the project', () => {
  assert.equal(resolveProjectPath(undefined, {}, '/a/ion_wt3'), '/a/ion_wt3');
});

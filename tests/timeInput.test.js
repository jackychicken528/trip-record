import test from 'node:test';
import assert from 'node:assert/strict';

import { formatTimeInput, isValidTime, normalizeTimeInput } from '../src/lib/timeInput.js';

test('time input formats digits as a 24-hour HH:MM value', () => {
  assert.equal(formatTimeInput('0930'), '09:30');
  assert.equal(formatTimeInput('9:30'), '9:30');
  assert.equal(normalizeTimeInput('9:30'), '09:30');
});

test('time input validates hours and minutes instead of accepting locale formats', () => {
  assert.equal(isValidTime('23:59'), true);
  assert.equal(isValidTime('24:00'), false);
  assert.equal(isValidTime('9:30'), false);
  assert.equal(isValidTime('9:30 PM'), false);
});

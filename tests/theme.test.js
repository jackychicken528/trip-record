import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getMapStyleForTheme,
  normalizeThemePreference,
  resolveThemePreference,
} from '../src/lib/theme.js';

test('theme preference preserves supported legacy light and dark values', () => {
  assert.equal(normalizeThemePreference('light'), 'light');
  assert.equal(normalizeThemePreference('dark'), 'dark');
});

test('missing or invalid theme preference migrates to system', () => {
  assert.equal(normalizeThemePreference(null), 'system');
  assert.equal(normalizeThemePreference('auto'), 'system');
});

test('system theme resolves from the current appearance', () => {
  assert.equal(resolveThemePreference('system', true), 'dark');
  assert.equal(resolveThemePreference('system', false), 'light');
  assert.equal(resolveThemePreference('light', true), 'light');
  assert.equal(resolveThemePreference('dark', false), 'dark');
});

test('resolved appearance maps to the synchronized map style', () => {
  assert.equal(getMapStyleForTheme('light'), 'plain');
  assert.equal(getMapStyleForTheme('dark'), 'dark');
});

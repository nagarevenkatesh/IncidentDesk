import test from 'node:test';
import assert from 'node:assert/strict';
import { isThemePreference, readThemePreference, resolveTheme, THEME_STORAGE_KEY } from '../../client/src/services/themePreference.js';

test('appearance preferences accept light, dark and system and resolve system changes', () => {
  assert.equal(isThemePreference('light'), true);
  assert.equal(isThemePreference('dark'), true);
  assert.equal(isThemePreference('system'), true);
  assert.equal(isThemePreference('automatic'), false);
  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');
});

test('appearance preference reads safely, defaults invalid storage and tolerates storage failures', () => {
  assert.equal(readThemePreference({ getItem: (key) => key === THEME_STORAGE_KEY ? 'dark' : null }), 'dark');
  assert.equal(readThemePreference({ getItem: () => 'unexpected' }), 'system');
  assert.equal(readThemePreference({ getItem: () => { throw new Error('storage denied'); } }), 'system');
  assert.equal(readThemePreference({ getItem: () => null, setItem() { throw new Error('storage denied'); } }), 'system');
});

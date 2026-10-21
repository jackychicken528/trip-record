import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseModule from '@babel/traverse';
import messages from '../src/lib/locales/messages.js';
import { categoryLabel, DEFAULT_LANGUAGE, getLanguage, getLocale, LANGUAGES, normalizeLanguage, readStoredLanguage, setLanguage, subscribeLanguage, translate } from '../src/lib/i18n.js';
import { getCountryName } from '../src/lib/countryLabels.js';
import { validateTripForm } from '../src/lib/tripFormData.js';
import { buildDashboardStats } from '../src/lib/dashboardStats.js';

const traverse = traverseModule.default;
test('every UI message has English and Japanese translations with matching placeholders', () => {
  for (const [source, translations] of Object.entries(messages)) {
    const placeholders = text => [...new Set(text.match(/\{\w+\}/g) || [])].sort();
    for (const language of ['en', 'ja']) {
      assert.ok(translations[language]?.trim(), `${language}: ${source}`);
      assert.deepEqual(placeholders(translations[language]), placeholders(source), `${language}: ${source}`);
    }
  }
  function checkDirectory(directory) {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) { if (!['locales', 'assets'].includes(entry.name)) checkDirectory(file); continue; }
      if (!/\.(js|jsx)$/.test(file)) continue;
      traverse(parse(readFileSync(file, 'utf8'), { sourceType: 'module', plugins: ['jsx'] }), {
        CallExpression({ node }) {
          if (node.callee.name !== 't' || node.arguments[0]?.type !== 'StringLiteral') return;
          const source = node.arguments[0].value;
          assert.ok(Object.hasOwn(messages, source), `${file}: ${source}`);
        },
      });
    }
  }
  checkDirectory('src');
});

test('language preferences, fallbacks, interpolation and category identities', () => {
  assert.deepEqual(LANGUAGES.map(item => item.value), ['zh-Hant', 'en', 'ja']);
  assert.equal(normalizeLanguage('invalid'), DEFAULT_LANGUAGE);
  assert.equal(readStoredLanguage(), null);
  let notifications = 0;
  const unsubscribe = subscribeLanguage(() => { notifications++; });
  try {
    setLanguage('en');
    assert.equal(getLanguage(), 'en');
    assert.equal(getLocale(), 'en-GB');
    assert.equal(translate('新增行程'), 'Add trip');
    assert.equal(translate('匯入 {0} 筆', { 0: 7 }), 'Import 7 trips');
    assert.equal(translate('unknown {0}', { 0: 'station' }), 'unknown station');
    assert.equal(translate('未知 {0}'), '未知 {0}');
    assert.equal(translate('刪除{0}', { 0: '東京 {1}' }), 'Delete 東京 {1}');
    assert.equal(categoryLabel({ name: '航空', is_default: true }), 'Flight');
    assert.equal(categoryLabel({ name: '航空', is_default: false }), '航空');
    assert.equal(categoryLabel('My private category'), 'My private category');
    assert.equal(getCountryName('JP'), 'Japan');
    assert.equal(validateTripForm({}).date, 'Enter a date');
    assert.equal(buildDashboardStats([], {}).weekdayData[0].day, 'Sun');
    setLanguage('ja');
    assert.equal(translate('新增行程'), '旅程を追加');
    assert.equal(getCountryName('JP'), '日本');
    assert.equal(validateTripForm({}).date, '日付を入力してください');
    assert.equal(buildDashboardStats([], {}).weekdayData[0].day, '日');
    setLanguage('unsupported');
    assert.equal(getLanguage(), 'zh-Hant');
    assert.equal(translate('新增行程'), '新增行程');
    assert.equal(notifications, 3);
  } finally { unsubscribe(); setLanguage(DEFAULT_LANGUAGE); }
});

test('storage exceptions do not stop language switching', () => {
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('unavailable'); } });
  try { setLanguage('ja'); assert.equal(getLanguage(), 'ja'); assert.equal(readStoredLanguage(), null); }
  finally { delete globalThis.localStorage; setLanguage(DEFAULT_LANGUAGE); }
});

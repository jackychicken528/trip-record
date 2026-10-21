import test from 'node:test';
import assert from 'node:assert/strict';

import {
  flattenTransportTypes,
  getTransportFilterGroups,
  getTransportTypes,
  getCategoryIcon,
  getCategoryColor,
  getTripTransportType,
  isTripVisibleByTransportFilters,
} from '../src/lib/tripHelpers.js';
import { getTransportIcon } from '../src/lib/transportIcons.js';

test('default transport types expose main groups and coloured subtypes', () => {
  const types = getTransportTypes();
  const highSpeed = types.find(main => main.name === '高速鐵路');

  assert.deepEqual(highSpeed.subtypes.map(subtype => subtype.name), ['高速鐵路', '新幹線', 'KTX', '臥鋪高鐵']);
  assert.equal(highSpeed.color, undefined);
  assert.ok(highSpeed.subtypes.every(subtype => subtype.color));
});

test('result train types keep their rail icon and filters when no configured subtype matches', () => {
  const trip = { category: 'Intercity', main_category_id: 'main-rail' };
  const type = getTripTransportType(trip);
  assert.equal(type.subtype.name, 'Intercity');
  assert.equal(type.main.id, 'main-rail');
  assert.equal(getCategoryIcon(trip), 'train');
  const groups = getTransportFilterGroups(undefined, [trip, { category: 'Unknown' }]);
  const rail = groups.find(main => main.id === 'main-rail');
  assert.ok(rail.subtypes.some(subtype => subtype.name === 'Intercity'));
  assert.equal(isTripVisibleByTransportFilters(trip, new Set([rail.key])), false);
  assert.ok(groups.find(main => main.id === 'main-unclassified').subtypes.some(subtype => subtype.name === 'Unknown'));
});

test('legacy flat settings migrate custom categories into the other main group', () => {
  const types = getTransportTypes({
    categories: [
      { name: '航空', color: '#123456', icon: 'plane', is_default: true },
      { name: '磁浮', color: '#abcdef', icon: 'train', is_default: false },
    ],
  });
  const custom = types.flatMap(main => main.subtypes).find(subtype => subtype.name === '磁浮');

  assert.equal(custom.color, '#abcdef');
  assert.equal(custom.main_id, 'main-other');
  assert.equal(flattenTransportTypes(types).find(subtype => subtype.name === '航空').main_name, '航空');
});

test('main and subtype filter keys hide the matching trips', () => {
  const trips = [{ category: '新幹線' }, { category: '航空' }];
  const groups = getTransportFilterGroups(undefined, trips);
  const rail = groups.find(main => main.name === '高速鐵路');
  const subtype = rail.subtypes.find(item => item.name === '新幹線');

  assert.equal(isTripVisibleByTransportFilters(trips[0], new Set([rail.key]), undefined), false);
  assert.equal(isTripVisibleByTransportFilters(trips[0], new Set([subtype.key]), undefined), false);
  assert.equal(isTripVisibleByTransportFilters(trips[1], new Set([subtype.key]), undefined), true);
});

test('all subtypes inherit the icon of their main trip type', () => {
  const types = getTransportTypes();
  for (const main of types) {
    assert.equal(getTransportIcon(main.icon).key, main.icon);
    for (const subtype of main.subtypes) {
      assert.equal(subtype.icon, main.icon);
      assert.equal(getCategoryIcon({ category_id: subtype.id }), main.icon);
    }
  }
  const rail = types.filter(main => ['main-high-speed-rail', 'main-rail', 'main-city-rail'].includes(main.id));
  assert.equal(new Set(rail.map(main => getTransportIcon(main.icon).body)).size, 3);
});

test('older subtype icon choices inherit their parent without changing colours or identity', () => {
  const settings = { transport_types: [{
    id: 'main-rail', name: '鐵路', icon: 'train', subtypes: [
      { id: 'express', name: '急行', icon: 'train-express', color: '#123456', is_default: true },
      { id: 'custom', name: '特快', icon: 'plane', color: '#abcdef', is_default: false },
    ],
  }] };
  const before = structuredClone(settings);
  const [express, custom] = getTransportTypes(settings)[0].subtypes;
  assert.equal(express.icon, 'train');
  assert.equal(custom.icon, 'train');
  assert.equal(express.id, 'express');
  assert.equal(custom.id, 'custom');
  assert.equal(getCategoryColor({ category_id: 'express' }, settings), '#123456');
  assert.equal(getCategoryColor({ category_id: 'custom' }, settings), '#abcdef');
  assert.deepEqual(settings, before);
});

test('changing or moving a subtype to a new main type updates its inherited icon', () => {
  const subtype = { id: 'custom', name: '旅遊專線', color: '#123456', icon: 'train-express' };
  const settings = { transport_types: [
    { id: 'rail', name: '鐵路', icon: 'train', subtypes: [subtype] },
    { id: 'water', name: '水上交通', icon: 'ferry', subtypes: [] },
  ] };
  assert.equal(getCategoryIcon({ category_id: 'custom' }, settings), 'train');
  settings.transport_types[0].icon = 'bus';
  assert.equal(getCategoryIcon({ category_id: 'custom' }, settings), 'bus');
  settings.transport_types[0].subtypes = [];
  settings.transport_types[1].subtypes = [subtype];
  assert.equal(getCategoryIcon({ category_id: 'custom' }, settings), 'ferry');
  assert.equal(flattenTransportTypes(getTransportTypes(settings))[0].icon, 'ferry');
});

test('legacy flat categories and retired main icon keys resolve to main-type symbols', () => {
  const settings = { categories: [
    { name: '新幹線', icon: 'train-shinkansen', color: '#123456' },
    { name: '急行', icon: 'train-express', color: '#abcdef' },
    { name: '輕軌', icon: 'light-rail', color: '#654321' },
  ] };
  assert.equal(getCategoryIcon('新幹線', settings), 'train-fast');
  assert.equal(getCategoryIcon('急行', settings), 'train');
  assert.equal(getCategoryIcon('輕軌', settings), 'metro');
  const customMain = { transport_types: [{ id: 'custom', name: '區域交通', icon: 'train-intercity', subtypes: [{ id: 'one', name: '專線' }] }] };
  assert.equal(getCategoryIcon({ category_id: 'one' }, customMain), 'train');
  assert.equal(getTransportIcon('tram').key, 'metro');
  assert.equal(getCategoryIcon('未知類型', settings), 'circle');
});

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  flattenTransportTypes,
  getTransportFilterGroups,
  getTransportTypes,
  isTripVisibleByTransportFilters,
} from '../src/lib/tripHelpers.js';

test('default transport types expose main groups and coloured subtypes', () => {
  const types = getTransportTypes();
  const highSpeed = types.find(main => main.name === '高速鐵路');

  assert.deepEqual(highSpeed.subtypes.map(subtype => subtype.name), ['高速鐵路', '新幹線', 'KTX', '臥鋪高鐵']);
  assert.equal(highSpeed.color, undefined);
  assert.ok(highSpeed.subtypes.every(subtype => subtype.color));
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

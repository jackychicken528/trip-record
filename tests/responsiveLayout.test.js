import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampPanelWidth,
  getMapViewportInsets,
  getMobilePanelHeights,
  resolveMobilePanelSnap,
} from '../src/lib/responsiveLayout.js';

test('desktop trip panel width stays within its readable range', () => {
  assert.equal(clampPanelWidth(200), 340);
  assert.equal(clampPanelWidth(420), 420);
  assert.equal(clampPanelWidth(900), 520);
  assert.equal(clampPanelWidth('not-a-number'), 400);
});

test('mobile panel exposes collapsed, half, and full heights', () => {
  const heights = getMobilePanelHeights(844, 62);
  assert.deepEqual(heights, { hidden: 64, half: 407, full: 770 });
});

test('mobile panel uses the measured safe content height, including short viewports', () => {
  // 932px screen minus 59px status bar and a 62px tab bar with 34px bottom inset.
  assert.deepEqual(getMobilePanelHeights(777), { hidden: 64, half: 404, full: 765 });
  assert.deepEqual(getMobilePanelHeights(250), { hidden: 64, half: 130, full: 238 });
  assert.deepEqual(getMobilePanelHeights(0), { hidden: 0, half: 0, full: 0 });
});

test('mobile panel snaps by position and honours a decisive drag velocity', () => {
  assert.equal(resolveMobilePanelSnap({ height: 70, viewportHeight: 844, tabBarHeight: 62 }), 'hidden');
  assert.equal(resolveMobilePanelSnap({ height: 420, viewportHeight: 844, tabBarHeight: 62 }), 'half');
  assert.equal(resolveMobilePanelSnap({ height: 700, viewportHeight: 844, tabBarHeight: 62 }), 'full');
  assert.equal(resolveMobilePanelSnap({ height: 350, velocity: -700, viewportHeight: 844, tabBarHeight: 62 }), 'half');
  assert.equal(resolveMobilePanelSnap({ height: 520, velocity: -700, viewportHeight: 844, tabBarHeight: 62 }), 'full');
  assert.equal(resolveMobilePanelSnap({ height: 300, velocity: 700, viewportHeight: 844, tabBarHeight: 62 }), 'hidden');
});

test('map insets reserve asymmetric space for panels and inspector', () => {
  assert.deepEqual(getMapViewportInsets({ isMobile: false, panelWidth: 400, inspectorWidth: 440 }), {
    top: 32,
    right: 472,
    bottom: 32,
    left: 432,
  });
  assert.deepEqual(getMapViewportInsets({ isMobile: true, mobilePanelHeight: 407 }), {
    top: 16,
    right: 16,
    bottom: 423,
    left: 16,
  });
  assert.deepEqual(getMapViewportInsets({
    isMobile: false,
    panelWidth: 400,
    inspectorWidth: 440,
    inspectorSide: 'left',
  }), {
    top: 32,
    right: 32,
    bottom: 32,
    left: 884,
  });
});

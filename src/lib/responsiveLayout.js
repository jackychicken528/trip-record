export const PANEL_WIDTH_MIN = 340;
export const PANEL_WIDTH_MAX = 520;
export const PANEL_WIDTH_DEFAULT = 400;

export function clampPanelWidth(width, min = PANEL_WIDTH_MIN, max = PANEL_WIDTH_MAX) {
  const numeric = Number(width);
  if (!Number.isFinite(numeric)) return PANEL_WIDTH_DEFAULT;
  return Math.min(max, Math.max(min, numeric));
}

export function getMobilePanelHeights(viewportHeight, tabBarHeight = 0) {
  const usableHeight = Math.max(0, Number(viewportHeight) - Number(tabBarHeight || 0));
  return {
    hidden: Math.min(64, usableHeight),
    half: Math.round(usableHeight * 0.52),
    full: Math.max(0, usableHeight - 12),
  };
}

export function resolveMobilePanelSnap({
  height,
  velocity = 0,
  viewportHeight,
  tabBarHeight = 0,
}) {
  const heights = getMobilePanelHeights(viewportHeight, tabBarHeight);
  if (velocity < -500) return height >= heights.half ? 'full' : 'half';
  if (velocity > 500) return height <= heights.half ? 'hidden' : 'half';
  return Object.entries(heights).reduce((closest, [mode, value]) => {
    const distance = Math.abs(Number(height) - value);
    return distance < closest.distance ? { mode, distance } : closest;
  }, { mode: 'half', distance: Number.POSITIVE_INFINITY }).mode;
}

export function getMapViewportInsets({
  isMobile = false,
  panelWidth = PANEL_WIDTH_DEFAULT,
  mobilePanelHeight = 0,
  inspectorWidth = 0,
  inspectorSide = 'right',
  navigationWidth = 0,
}) {
  if (isMobile) {
    return { top: 16, right: 16, bottom: Math.max(24, mobilePanelHeight + 16), left: 16 };
  }
  const panelInset = panelWidth + navigationWidth;
  if (inspectorWidth > 0 && inspectorSide === 'left') {
    return {
      top: 32,
      right: 32,
      bottom: 32,
      left: Math.max(32, panelInset + inspectorWidth + 44),
    };
  }
  return {
    top: 32,
    right: Math.max(32, inspectorWidth + 32),
    bottom: 32,
    left: Math.max(32, panelInset + 32),
  };
}

export const MOTION = {
  fast: 0.12,
  standard: 0.2,
  panel: 0.28,
  ease: [0.2, 0.8, 0.2, 1],
  panelSpring: { type: 'spring', stiffness: 420, damping: 38, mass: 0.8 },
};

export function motionTransition(reducedMotion, kind = 'standard') {
  if (reducedMotion) return { duration: 0.08 };
  if (kind === 'panel') return MOTION.panelSpring;
  return { duration: MOTION[kind] || MOTION.standard, ease: MOTION.ease };
}

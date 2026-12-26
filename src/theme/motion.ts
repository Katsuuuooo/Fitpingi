/**
 * Shared playful & bouncy spring configurations for Fitpingi UI motion.
 * Used across buttons, segmented switches, accordion collapse/expand,
 * drag-and-drop settle, and set-completion pop feedback.
 */
export const BOUNCY_SPRING = {
  damping: 14,
  stiffness: 280,
  mass: 0.72,
} as const;

export const DRAG_SPRING = {
  damping: 17,
  stiffness: 270,
  mass: 0.68,
} as const;

export const PRESS_SCALE = 0.94;

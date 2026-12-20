export const MUSCLE_GROUPS_15 = [
  'chest',
  'front_delts',
  'side_delts',
  'rear_delts',
  'lats',
  'upper_back',
  'lower_back',
  'biceps',
  'triceps',
  'forearms',
  'abs',
  'glutes',
  'quads',
  'hamstrings',
  'calves',
] as const;

export type MuscleGroup15 = (typeof MUSCLE_GROUPS_15)[number];

const MUSCLE_GROUP_SET: ReadonlySet<string> = new Set<string>(MUSCLE_GROUPS_15);

export const MUSCLE_LABELS_DE: Readonly<Record<MuscleGroup15, string>> = {
  chest: 'Brust',
  front_delts: 'Vordere Schulter',
  side_delts: 'Seitliche Schulter',
  rear_delts: 'Hintere Schulter',
  lats: 'Latissimus',
  upper_back: 'Oberer Rücken',
  lower_back: 'Unterer Rücken',
  biceps: 'Bizeps',
  triceps: 'Trizeps',
  forearms: 'Unterarme',
  abs: 'Bauch',
  glutes: 'Gesäß',
  quads: 'Quadrizeps',
  hamstrings: 'Beinbeuger',
  calves: 'Waden',
};

export function isMuscleGroup15(value: unknown): value is MuscleGroup15 {
  return typeof value === 'string' && MUSCLE_GROUP_SET.has(value);
}

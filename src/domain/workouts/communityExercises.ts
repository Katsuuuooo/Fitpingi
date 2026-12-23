import { isMuscleGroup15, type MuscleGroup15 } from '../muscles';
import type { CouplingMode, LoadMode, SideMode } from '../../db/schema';

export const COMMUNITY_ID_PREFIX = 'community:';
export const COMMUNITY_PROVIDER = 'community';

export function toCommunityCatalogId(rawId: string): string {
  return `${COMMUNITY_ID_PREFIX}${rawId}`;
}

export function fromCommunityCatalogId(catalogId: string): string | null {
  if (!catalogId.startsWith(COMMUNITY_ID_PREFIX)) {
    return null;
  }
  const rest = catalogId.slice(COMMUNITY_ID_PREFIX.length);
  return rest.length > 0 ? rest : null;
}

export interface NormalizedCommunityExercise {
  id: string;
  creatorUserId: string;
  name: string;
  aliases: string;
  equipment: string;
  primaryMuscles: MuscleGroup15[];
  secondaryMuscles: MuscleGroup15[];
  defaultLoadMode: LoadMode;
  defaultSideMode: SideMode;
  defaultCouplingMode: CouplingMode;
  notes: string | null;
}

const VALID_LOAD_MODES = new Set<string>([
  'external_weight',
  'weighted_bodyweight',
  'bodyweight',
  'assisted_bodyweight',
]);
const VALID_SIDE_MODES = new Set<string>(['bilateral', 'unilateral_split']);
const VALID_COUPLING_MODES = new Set<string>([
  'both',
  'weight_only',
  'reps_only',
  'none',
]);

export function normalizeCommunityExerciseRow(
  raw: Record<string, unknown>,
): NormalizedCommunityExercise | null {
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!id || !name) {
    return null;
  }
  const primary = Array.isArray(raw.primary_muscles)
    ? raw.primary_muscles.filter(isMuscleGroup15)
    : [];
  if (primary.length === 0) {
    return null;
  }
  const secondary = Array.isArray(raw.secondary_muscles)
    ? raw.secondary_muscles.filter(
        (m): m is MuscleGroup15 => isMuscleGroup15(m) && !primary.includes(m),
      )
    : [];

  const loadModeRaw = String(raw.default_load_mode ?? 'external_weight');
  const sideModeRaw = String(raw.default_side_mode ?? 'bilateral');
  const couplingModeRaw = String(raw.default_coupling_mode ?? 'both');

  return {
    id,
    creatorUserId:
      typeof raw.creator_user_id === 'string' ? raw.creator_user_id : '',
    name,
    aliases: typeof raw.aliases === 'string' ? raw.aliases : '',
    equipment:
      typeof raw.equipment === 'string' && raw.equipment.trim().length > 0
        ? raw.equipment.trim()
        : 'Eigenes Gerät',
    primaryMuscles: primary,
    secondaryMuscles: secondary,
    defaultLoadMode: VALID_LOAD_MODES.has(loadModeRaw)
      ? (loadModeRaw as LoadMode)
      : 'external_weight',
    defaultSideMode: VALID_SIDE_MODES.has(sideModeRaw)
      ? (sideModeRaw as SideMode)
      : 'bilateral',
    defaultCouplingMode: VALID_COUPLING_MODES.has(couplingModeRaw)
      ? (couplingModeRaw as CouplingMode)
      : 'both',
    notes:
      typeof raw.notes === 'string' && raw.notes.trim().length > 0
        ? raw.notes.trim()
        : null,
  };
}

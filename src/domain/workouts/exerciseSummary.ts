import type { LoadMode, SetSide, SetType, SideMode } from '@/db/schema';
import { countExerciseSetProgress } from '@/domain/workouts/couplingState';

export interface SummarizableSet {
  setNumber: number;
  side: SetSide;
  setType?: SetType;
  weightKg: number | null;
  reps: number | null;
  isCompleted: boolean;
}

function formatGermanKg(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(rounded).replace('.', ',');
}

function formatWeightLabel(weightKg: number, loadMode: LoadMode): string {
  const num = formatGermanKg(weightKg);
  if (loadMode === 'weighted_bodyweight') {
    return `+${num} kg`;
  }
  if (loadMode === 'assisted_bodyweight') {
    return `-${num} kg`;
  }
  return `${num} kg`;
}

interface CollapsedEntry {
  weightKey: string | null;
  weightLabel: string | null;
  repsToken: string;
  rawToken?: string;
}

function buildBilateralEntries(
  sets: readonly SummarizableSet[],
  loadMode: LoadMode,
): CollapsedEntry[] {
  const completed = [...sets]
    .filter((s) => s.isCompleted)
    .sort((a, b) => a.setNumber - b.setNumber);

  const entries: CollapsedEntry[] = [];
  for (const s of completed) {
    if (loadMode === 'bodyweight') {
      if (s.reps !== null) {
        entries.push({
          weightKey: '__bw__',
          weightLabel: null,
          repsToken: String(s.reps),
        });
      }
      continue;
    }

    if (s.weightKg !== null && s.reps !== null) {
      const wLabel = formatWeightLabel(s.weightKg, loadMode);
      entries.push({
        weightKey: wLabel,
        weightLabel: wLabel,
        repsToken: String(s.reps),
      });
    } else if (s.reps !== null) {
      entries.push({
        weightKey: '__reps_only__',
        weightLabel: null,
        repsToken: String(s.reps),
      });
    } else if (s.weightKg !== null) {
      const wLabel = formatWeightLabel(s.weightKg, loadMode);
      entries.push({
        weightKey: null,
        weightLabel: null,
        repsToken: '',
        rawToken: wLabel,
      });
    }
  }
  return entries;
}

function buildUnilateralEntries(
  sets: readonly SummarizableSet[],
  loadMode: LoadMode,
): CollapsedEntry[] {
  const byBlock = new Map<
    number,
    { left?: SummarizableSet; right?: SummarizableSet }
  >();
  for (const s of sets) {
    const existing = byBlock.get(s.setNumber) ?? {};
    if (s.side === 'left') existing.left = s;
    else if (s.side === 'right') existing.right = s;
    byBlock.set(s.setNumber, existing);
  }

  const blockNums = Array.from(byBlock.keys()).sort((a, b) => a - b);
  const entries: CollapsedEntry[] = [];

  for (const num of blockNums) {
    const block = byBlock.get(num);
    if (!block) continue;
    const leftDone = block.left?.isCompleted ? block.left : null;
    const rightDone = block.right?.isCompleted ? block.right : null;
    if (!leftDone && !rightDone) continue;

    if (loadMode === 'bodyweight') {
      if (leftDone && rightDone && leftDone.reps !== null && rightDone.reps !== null) {
        const repTok =
          leftDone.reps === rightDone.reps
            ? String(leftDone.reps)
            : `${leftDone.reps}/${rightDone.reps}`;
        entries.push({ weightKey: '__bw__', weightLabel: null, repsToken: repTok });
      } else if (leftDone && leftDone.reps !== null) {
        entries.push({
          weightKey: null,
          weightLabel: null,
          repsToken: '',
          rawToken: `L ${leftDone.reps} Wdh.`,
        });
      } else if (rightDone && rightDone.reps !== null) {
        entries.push({
          weightKey: null,
          weightLabel: null,
          repsToken: '',
          rawToken: `R ${rightDone.reps} Wdh.`,
        });
      }
      continue;
    }

    if (leftDone && rightDone) {
      if (
        leftDone.weightKg !== null &&
        rightDone.weightKg !== null &&
        leftDone.weightKg === rightDone.weightKg &&
        leftDone.reps !== null &&
        rightDone.reps !== null
      ) {
        const wLabel = formatWeightLabel(leftDone.weightKg, loadMode);
        const repTok =
          leftDone.reps === rightDone.reps
            ? String(leftDone.reps)
            : `${leftDone.reps}/${rightDone.reps}`;
        entries.push({
          weightKey: wLabel,
          weightLabel: wLabel,
          repsToken: repTok,
        });
      } else {
        const lText =
          leftDone.weightKg !== null && leftDone.reps !== null
            ? `L ${formatGermanKg(leftDone.weightKg)}×${leftDone.reps}`
            : leftDone.reps !== null
              ? `L ${leftDone.reps} Wdh.`
              : null;
        const rText =
          rightDone.weightKg !== null && rightDone.reps !== null
            ? `R ${formatGermanKg(rightDone.weightKg)}×${rightDone.reps}`
            : rightDone.reps !== null
              ? `R ${rightDone.reps} Wdh.`
              : null;
        const joined = [lText, rText].filter(Boolean).join(' / ');
        if (joined) {
          entries.push({
            weightKey: null,
            weightLabel: null,
            repsToken: '',
            rawToken: joined,
          });
        }
      }
    } else {
      const only = leftDone ?? rightDone;
      const sidePrefix = leftDone ? 'L' : 'R';
      if (only && only.weightKg !== null && only.reps !== null) {
        entries.push({
          weightKey: null,
          weightLabel: null,
          repsToken: '',
          rawToken: `${sidePrefix} ${formatWeightLabel(only.weightKg, loadMode)} × ${only.reps}`,
        });
      } else if (only && only.reps !== null) {
        entries.push({
          weightKey: null,
          weightLabel: null,
          repsToken: '',
          rawToken: `${sidePrefix} ${only.reps} Wdh.`,
        });
      }
    }
  }

  return entries;
}

/**
 * Formats a concise collapsed-card summary for an active workout exercise,
 * e.g.:
 * - `3/4 Sätze · 80 kg × 8, 8, 7`
 * - `3/3 Sätze · 60 kg × 10 · 80 kg × 8, 7`
 * - `2/3 Sätze · 12, 10 Wdh.` (bodyweight)
 * - `0/3 Sätze` (nothing completed yet)
 */
export function formatCollapsedExerciseSummary(params: {
  sets: readonly SummarizableSet[];
  sideMode: SideMode;
  loadMode: LoadMode;
}): string {
  const { sets, sideMode, loadMode } = params;
  const progress = countExerciseSetProgress(
    sets.map((s) => ({
      setNumber: s.setNumber,
      side: s.side,
      setType: s.setType ?? 'working',
      isCompleted: s.isCompleted,
    })),
    sideMode,
  );
  const setLabel = progress.totalSets === 1 ? 'Satz' : 'Sätze';
  const countPart = `${progress.completedSets}/${progress.totalSets} ${setLabel}`;

  const entries =
    sideMode === 'unilateral_split'
      ? buildUnilateralEntries(sets, loadMode)
      : buildBilateralEntries(sets, loadMode);

  if (entries.length === 0) {
    return countPart;
  }

  // Group consecutive entries with the same weightKey for concise display.
  const segments: string[] = [];
  let idx = 0;
  while (idx < entries.length) {
    const current = entries[idx];
    if (current.rawToken) {
      segments.push(current.rawToken);
      idx += 1;
      continue;
    }

    const repsGroup = [current.repsToken];
    let nextIdx = idx + 1;
    while (
      nextIdx < entries.length &&
      !entries[nextIdx].rawToken &&
      entries[nextIdx].weightKey === current.weightKey
    ) {
      repsGroup.push(entries[nextIdx].repsToken);
      nextIdx += 1;
    }

    if (current.weightLabel) {
      segments.push(`${current.weightLabel} × ${repsGroup.join(', ')}`);
    } else {
      segments.push(`${repsGroup.join(', ')} Wdh.`);
    }
    idx = nextIdx;
  }

  return `${countPart} · ${segments.join(' · ')}`;
}

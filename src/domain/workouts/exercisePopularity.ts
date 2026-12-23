export interface ExercisePopularityInput {
  nameEn: string;
  nameDe?: string;
  equipment?: string;
  primaryMuscles?: readonly string[];
  source?: 'catalog' | 'custom';
}

export interface ExerciseRankingCandidate extends ExercisePopularityInput {
  id: string;
  aliases?: string;
  popularityScore?: number;
}

/**
 * Canonical ExerciseDB v1 names (normalized lowercase, collapsed spaces)
 * mapped to realistic real-world gym frequency scores (1..100).
 *
 * Tiers:
 *   90-100: Universal gym staples
 *   65-89:  Common gym variations & solid machine/cable/barbell/dumbbell movements
 *   35-64:  Moderate / secondary variations
 *    1-34:  Niche, obscure, acrobatic, stretching, or gimmick exercises
 */
const EXACT_NAME_SCORES: Record<string, number> = {
  // Chest (90-100 staples)
  'barbell bench press': 100,
  'dumbbell bench press': 97,
  'barbell incline bench press': 96,
  'dumbbell incline bench press': 96,
  'push-up': 96,
  'chest dip': 94,
  'dumbbell fly': 92,
  'cable middle fly': 93,
  'lever seated fly': 94,
  'lever chest press': 93,
  'cable low fly': 91,
  'cable crossover': 91,
  'cable seated chest press': 88,
  'lever incline chest press': 89,
  'lever decline chest press': 80,
  'barbell decline bench press': 85,
  'dumbbell decline bench press': 84,
  'smith bench press': 84,
  'smith incline bench press': 86,
  'smith decline bench press': 76,
  'cable bench press': 83,
  'cable incline bench press': 84,
  'incline push-up': 82,
  'decline push-up': 78,
  'dumbbell incline fly': 87,
  'cable lying fly': 79,
  'cable standing fly': 86,
  'assisted chest dip (kneeling)': 86,

  // Legs / Glutes / Calves (90-100 staples)
  'barbell full squat': 99,
  'barbell romanian deadlift': 97,
  'sled 45° leg press': 97,
  'sled 45в° leg press': 97,
  'lever leg extension': 96,
  'lever lying leg curl': 96,
  'lever seated leg curl': 95,
  'barbell glute bridge': 92,
  'barbell glute bridge two legs on bench (male)': 90,
  'barbell front squat': 93,
  'dumbbell goblet squat': 93,
  'lever standing calf raise': 93,
  'lever seated calf raise': 92,
  'dumbbell romanian deadlift': 92,
  'smith squat': 86,
  'sled hack squat': 90,
  'smith hack squat': 82,
  'walking lunge': 89,
  'dumbbell lunge': 88,
  'barbell lunge': 86,
  'split squats': 86,
  'barbell standing calf raise': 85,
  'dumbbell standing calf raise': 84,
  'bodyweight standing calf raise': 82,
  'barbell hip thrust': 95,
  'lever hip abduction': 86,
  'lever hip adduction': 85,
  'smith leg press': 84,
  'kettlebell goblet squat': 87,
  'barbell good morning': 79,
  'barbell sumo deadlift': 88,
  'trap bar deadlift': 87,
  'lever alternate leg press': 79,
  'lever kneeling leg curl': 78,
  'dumbbell step-up': 82,
  'barbell squat': 99,
  'glute bridge march': 74,
  'sissy squat': 66,
  'donkey calf raise': 70,
  'hack calf raise': 75,

  // Back (90-100 staples)
  'barbell deadlift': 99,
  'pull-up': 98,
  'cable pulldown': 98,
  'cable seated row': 96,
  'barbell bent over row': 96,
  'chin-up': 94,
  'dumbbell bent over row': 94,
  'cable pulldown (pro lat bar)': 94,
  'cable lat pulldown full range of motion': 95,
  'lever front pulldown': 92,
  'lever seated row': 92,
  'hyperextension': 88,
  'hyperextension (on bench)': 86,
  'lever back extension': 85,
  'weighted pull-up': 88,
  'assisted pull-up': 88,
  'cable low seated row': 89,
  'cable rope seated row': 87,
  'lever narrow grip seated row': 87,
  'lever bent over row': 86,
  'smith bent over row': 79,
  'dumbbell one arm row': 90,
  'cable one arm pulldown': 80,
  'dumbbell pullover': 82,
  'lever pullover': 81,
  'barbell pullover': 77,
  'lever reverse t-bar row': 87,
  'lever t-bar reverse grip row': 84,
  'cable straight arm pulldown': 85,
  'cable rear pulldown': 74,
  'inverted row': 80,
  'barbell shrug': 85,
  'dumbbell shrug': 87,
  'cable shrug': 79,
  'smith shrug': 78,
  'lever shrug': 80,
  'dumbbell deadlift': 82,
  'cable deadlift': 70,
  'lever deadlift': 74,
  'smith deadlift': 73,
  'reverse grip machine lat pulldown': 84,
  'twin handle parallel grip lat pulldown': 86,

  // Shoulders (90-100 staples)
  'dumbbell seated shoulder press': 96,
  'dumbbell lateral raise': 96,
  'barbell seated overhead press': 96,
  'dumbbell standing overhead press': 94,
  'lever shoulder press': 91,
  'smith shoulder press': 87,
  'cable lateral raise': 92,
  'lever lateral raise': 88,
  'dumbbell arnold press': 89,
  'dumbbell reverse fly': 89,
  'lever seated reverse fly': 90,
  'dumbbell rear lateral raise': 86,
  'dumbbell rear delt raise': 86,
  'barbell rear delt row': 78,
  'dumbbell front raise': 83,
  'cable front raise': 80,
  'barbell front raise': 75,
  'barbell upright row': 81,
  'dumbbell upright row': 79,
  'cable upright row': 78,
  'cable shoulder press': 82,
  'barbell standing wide military press': 82,
  'smith standing military press': 84,
  'lever military press': 86,
  'band reverse fly': 72,
  'face pull': 93,
  'cable face pull': 93,

  // Arms - Biceps (90-100 staples)
  'dumbbell biceps curl': 96,
  'barbell curl': 95,
  'dumbbell hammer curl': 95,
  'ez barbell curl': 94,
  'lever preacher curl': 89,
  'barbell preacher curl': 88,
  'dumbbell preacher curl': 88,
  'cable preacher curl': 85,
  'dumbbell incline biceps curl': 89,
  'dumbbell incline hammer curl': 85,
  'dumbbell seated hammer curl': 86,
  'dumbbell concentration curl': 86,
  'cable curl': 88,
  'dumbbell alternate biceps curl': 90,
  'barbell reverse curl': 78,
  'ez barbell reverse curl': 76,
  'dumbbell reverse curl': 76,
  'barbell wrist curl': 68,
  'dumbbell wrist curl': 68,

  // Arms - Triceps (90-100 staples)
  'cable pushdown': 96,
  'cable pushdown (with rope attachment)': 95,
  'cable triceps pushdown (v-bar)': 96,
  'triceps dip': 92,
  'barbell lying triceps extension skull crusher': 89,
  'barbell lying triceps extension': 86,
  'dumbbell lying triceps extension': 86,
  'cable overhead triceps extension': 92,
  'cable rope overhead triceps extension': 92,
  'lever triceps extension': 84,
  'barbell close-grip bench press': 88,
  'ez-bar close-grip bench press': 83,
  'dumbbell kickback': 80,
  'cable kickback': 78,
  'triceps dip (bench leg)': 79,
  'assisted triceps dip (kneeling)': 84,
  'cable incline pushdown': 78,
  'cable reverse-grip pushdown': 76,
  'cable kneeling triceps extension': 78,
  'cable incline triceps extension': 80,
  'dumbbell one arm triceps extension': 80,
  'dumbbell seated triceps extension': 85,
  'diamond push-up': 82,

  // Core / Abs (90-100 staples)
  'weighted front plank': 92,
  'plank': 95,
  'front plank': 95,
  'hanging leg raise': 93,
  'hanging straight leg raise': 89,
  'crunch floor': 92,
  'decline crunch': 86,
  'reverse crunch': 85,
  'russian twist': 84,
  'weighted russian twist': 82,
  'mountain climber': 80,
  'dead bug': 81,
  'wheel rollerout': 82,
  'cable kneeling crunch': 88,
  'cable crunch': 88,
  'lying leg raise flat bench': 85,
  'side plank': 82,
  'burpee': 79,
  'flutter kicks': 74,
  'bicycle crunch': 84,
  'v-up': 72,
  'leg raise': 84,

  // Explicitly niche / gimmick entries
  '45° side bend': 16,
  '45в° side bend': 16,
  'potty squat': 12,
  'impossible dips': 10,
};

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replaceAll('ß', 'ss')
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeExactKey(nameEn: string): string {
  return nameEn.toLowerCase().replace(/\s+/g, ' ').trim();
}

function getEquipmentBaseScore(equipment: string): number {
  switch (equipment.toLowerCase().trim()) {
    case 'barbell':
      return 62;
    case 'dumbbell':
      return 60;
    case 'cable':
      return 58;
    case 'leverage machine':
      return 56;
    case 'ez barbell':
      return 55;
    case 'trap bar':
      return 54;
    case 'sled machine':
      return 53;
    case 'smith machine':
      return 50;
    case 'olympic barbell':
      return 50;
    case 'rope':
      return 48;
    case 'weighted':
      return 48;
    case 'assisted':
      return 46;
    case 'body weight':
      return 42;
    case 'kettlebell':
      return 42;
    case 'resistance band':
    case 'band':
      return 36;
    case 'stationary bike':
    case 'stepmill machine':
    case 'elliptical machine':
    case 'skierg machine':
      return 38;
    case 'wheel roller':
    case 'roller':
      return 28;
    case 'stability ball':
    case 'medicine ball':
    case 'bosu ball':
      return 20;
    case 'tire':
    case 'hammer':
    case 'upper body ergometer':
      return 18;
    default:
      return 40;
  }
}

interface PatternRule {
  pattern: RegExp;
  delta: number;
}

const BOOST_RULES: PatternRule[] = [
  { pattern: /\bbench press\b/, delta: 14 },
  { pattern: /\bincline bench press\b/, delta: 4 },
  { pattern: /\boverhead press\b|\bshoulder press\b|\bmilitary press\b/, delta: 12 },
  { pattern: /\blateral raise\b/, delta: 12 },
  { pattern: /\bsquat\b/, delta: 11 },
  { pattern: /\bdeadlift\b/, delta: 12 },
  { pattern: /\broman(ian)? deadlift\b/, delta: 4 },
  { pattern: /\bpull-up\b|\bpull up\b|\bchin-up\b|\bchin up\b/, delta: 12 },
  { pattern: /\bpulldown\b/, delta: 12 },
  { pattern: /\bbent over row\b|\bseated row\b|\bt-bar\b/, delta: 11 },
  { pattern: /\bchest press\b/, delta: 10 },
  { pattern: /\bleg press\b|\bleg extension\b|\bleg curl\b/, delta: 12 },
  { pattern: /\bhip thrust\b|\bglute bridge\b/, delta: 10 },
  { pattern: /\bcalf raise\b/, delta: 9 },
  { pattern: /\blunge\b|\bsplit squat\b/, delta: 8 },
  { pattern: /\bbiceps curl\b|\bhammer curl\b|\bpreacher curl\b|\bbarbell curl\b/, delta: 10 },
  { pattern: /\bpushdown\b|\bskull ?crusher\b|\btriceps extension\b/, delta: 10 },
  { pattern: /\bface pull\b/, delta: 14 },
  { pattern: /\bfly\b|\bcrossover\b/, delta: 7 },
  { pattern: /\bcrunch\b|\bplank\b|\bleg raise\b/, delta: 6 },
  { pattern: /\bpush-up\b/, delta: 8 },
  { pattern: /\bdip\b/, delta: 8 },
  { pattern: /\bshrug\b|\breverse fly\b|\bhyperextension\b/, delta: 7 },
  { pattern: /\bpullover\b/, delta: 5 },
  { pattern: /\bback extension\b/, delta: 5 },
  { pattern: /\brow\b/, delta: 4 },
  { pattern: /\bcurl\b/, delta: 4 },
];

const PENALTY_RULES: PatternRule[] = [
  // Gimmick / acrobatic / obscure names
  { pattern: /\bpotty\b|\bimpossible\b|\bbear crawl\b|\balligator\b|\binchworm\b/, delta: -42 },
  { pattern: /\bcrab\b|\bspiderman\b|\bmonkey\b|\bfrog\b|\bclapping\b|\bclap\b/, delta: -24 },
  { pattern: /\bside bend\b|\b45° side bend\b|\b45в° side bend\b/, delta: -32 },
  { pattern: /\bwrist circles\b|\bneck\b|\bjaw\b|\bfinger\b|\btoe\b/, delta: -30 },

  // Stretches / mobility / foam rolling
  { pattern: /\bstretch\b|\bdehnung\b|\bfoam roll\b|\broll\b/, delta: -26 },
  { pattern: /\broller\b/, delta: -14 },

  // Unstable / novelty props
  { pattern: /\bbosu\b/, delta: -34 },
  { pattern: /\bstability ball\b|\bexercise ball\b|\bgymnastikball\b/, delta: -26 },
  { pattern: /\bmedicine ball\b/, delta: -18 },
  { pattern: /\bwith towel\b|\btowel\b/, delta: -26 },
  { pattern: /\bon a staircase\b|\bchair\b|\bdoor\b/, delta: -20 },

  // Catalog noise / duplicate POV / weird generator prefixes
  { pattern: /\bv\.\s*[2345]\b/, delta: -22 },
  { pattern: /\b(side|back|front) pov\b/, delta: -26 },
  { pattern: /\(male\)|\(female\)/, delta: -12 },
  { pattern: /\btargeted style\b|\bactive style\b|\bgentle style\b|\bsquared\b|\bsmooth\b/, delta: -16 },
  { pattern: /\bwith arm blaster\b|\bwith leg raised\b|\bwith twist\b/, delta: -14 },
  { pattern: /\bhorizontal\b|\bbeginner variation\b/, delta: -10 },

  // Less common / overly specific variations
  { pattern: /\breverse grip\b|\bunderhand\b|\bbehind neck\b/, delta: -10 },
  { pattern: /\bpalms in\b|\bpalms out\b|\bwaiter\b|\bscott\b/, delta: -8 },
  { pattern: /\bone arm\b|\bsingle leg\b|\bone leg\b|\balternate\b|\balternating\b/, delta: -6 },
  { pattern: /\bband\b|\bresistance band\b/, delta: -6 },
  { pattern: /\bjump\b|\bplyo\b|\bexplosive\b/, delta: -10 },
  { pattern: /\bflexible\b|\bupright smith\b|\bcore barbell\b/, delta: -14 },
  { pattern: /\bl-pull-up\b|\bring\b|\bsuspended\b/, delta: -12 },
];

function clampScore(score: number): number {
  return Math.max(1, Math.min(100, Math.round(score)));
}

/**
 * Computes a deterministic popularity / average-frequency score in `[1, 100]`
 * for any catalog or custom exercise.
 */
export function getExercisePopularityScore(
  input: ExercisePopularityInput,
): number {
  const exactKey = normalizeExactKey(input.nameEn || input.nameDe || '');
  const exact = EXACT_NAME_SCORES[exactKey];
  if (typeof exact === 'number') {
    return clampScore(exact);
  }

  let score = getEquipmentBaseScore(input.equipment ?? '');
  const combinedName = `${input.nameEn ?? ''} ${input.nameDe ?? ''}`.toLowerCase();

  for (const rule of BOOST_RULES) {
    if (rule.pattern.test(combinedName)) {
      score += rule.delta;
    }
  }

  for (const rule of PENALTY_RULES) {
    if (rule.pattern.test(combinedName)) {
      score += rule.delta;
    }
  }

  // Slight preference for concise, clean exercise names over verbose multi-modifier names
  const wordCount = exactKey.split(' ').filter(Boolean).length;
  if (wordCount <= 3) {
    score += 4;
  } else if (wordCount >= 6) {
    score -= Math.min(16, (wordCount - 5) * 3);
  }

  // Non-exact rule-based matches stay below top universal staples unless explicitly curated.
  return clampScore(Math.min(89, score));
}

/**
 * Computes text relevance score (higher is better) for ranking search results
 * before combining with popularity.
 *
 * Tiers:
 *   400+: Exact German or English name match
 *   300+: Starts with query
 *   200+: Contains full query substring in name
 *   100+: All query tokens match in name/aliases
 *     0+: Partial/FTS-only match
 */
export function computeSearchMatchScore(
  rawQuery: string,
  candidate: ExerciseRankingCandidate,
): number {
  const query = normalizeText(rawQuery);
  if (!query) {
    return 0;
  }

  const nameDe = normalizeText(candidate.nameDe ?? '');
  const nameEn = normalizeText(candidate.nameEn ?? '');
  const aliases = normalizeText(candidate.aliases ?? '');
  const tokens = query.split(' ').filter(Boolean);

  if (nameDe === query || nameEn === query) {
    return 400;
  }

  let best = 0;
  if (nameDe.startsWith(query) || nameEn.startsWith(query)) {
    best = Math.max(best, 255);
  }

  // Exact word or hyphen boundary match in name
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRegex = new RegExp(`(?:^|\\s|-)${escaped}(?:$|\\s|-)`);
  if (wordRegex.test(nameDe) || wordRegex.test(nameEn)) {
    best = Math.max(best, 250);
  } else if (nameDe.includes(query) || nameEn.includes(query)) {
    best = Math.max(best, 245);
  }

  if (tokens.length > 1) {
    const allInName = tokens.every((t) => nameDe.includes(t) || nameEn.includes(t));
    if (allInName) {
      best = Math.max(best, 240);
    } else if (
      tokens.every(
        (t) => nameDe.includes(t) || nameEn.includes(t) || aliases.includes(t),
      )
    ) {
      best = Math.max(best, 130);
    }
  } else if (aliases.includes(query)) {
    best = Math.max(best, 120);
  }

  return best;
}

/**
 * Ranks exercises deterministically:
 * - Empty query: custom exercises first (alphabetical), then catalog by
 *   `popularityScore DESC`, then `nameDe ASC`.
 * - Non-empty query: combines text relevance tier + popularity score so
 *   universal staples always outrank obscure variants matching the same query.
 */
export function rankExercises<T extends ExerciseRankingCandidate>(
  items: readonly T[],
  rawQuery: string,
): T[] {
  const trimmed = rawQuery.trim();
  const scored = items.map((item) => {
    const popularity =
      typeof item.popularityScore === 'number'
        ? item.popularityScore
        : getExercisePopularityScore(item);
    const matchScore = trimmed ? computeSearchMatchScore(trimmed, item) : 0;
    const isCustom = item.source === 'custom' ? 1 : 0;
    return { item, popularity, matchScore, isCustom };
  });

  scored.sort((a, b) => {
    if (!trimmed) {
      // Custom exercises appear first when browsing.
      if (a.isCustom !== b.isCustom) {
        return b.isCustom - a.isCustom;
      }
      if (a.popularity !== b.popularity) {
        return b.popularity - a.popularity;
      }
      return (a.item.nameDe ?? a.item.nameEn).localeCompare(
        b.item.nameDe ?? b.item.nameEn,
        'de',
      );
    }

    // With query: blend compressed relevance tiers with strong popularity
    // weight so equipment-prefixed staples decisively lead name matches.
    const combinedA = a.matchScore + a.popularity * 2.0 + a.isCustom * 15;
    const combinedB = b.matchScore + b.popularity * 2.0 + b.isCustom * 15;
    if (combinedA !== combinedB) {
      return combinedB - combinedA;
    }
    if (a.popularity !== b.popularity) {
      return b.popularity - a.popularity;
    }
    return (a.item.nameDe ?? a.item.nameEn).localeCompare(
      b.item.nameDe ?? b.item.nameEn,
      'de',
    );
  });

  return scored.map((entry) => entry.item);
}

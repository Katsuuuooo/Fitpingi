#!/usr/bin/env node
/**
 * Builds `assets/data/exercise-media-map.json` mapping Fitpingi's 1,500
 * ExerciseDB v1 catalog IDs to:
 *   - RepDB free 512px flat WebP stills (`r`: `[start, peak]` or `[main]`)
 *   - MoveKit 480p watermarked preview MP4s & posters (`m`: `<slug>`)
 *
 * Usage:
 *   node scripts/build-exercise-media-map.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const REPDB_URL = 'https://cdn.jsdelivr.net/gh/RepDB/exercise-dataset@main/exercises.json';
const REPDB_BASE_URL = 'https://cdn.jsdelivr.net/gh/RepDB/exercise-dataset@main/';
const MOVEKIT_URL = 'https://cdn.jsdelivr.net/gh/movekit-dev/exercise-database@main/data/exercises.json';
const MOVEKIT_BASE_URL = 'https://previews.movekit.com/exercises/';

const CATALOG_PATH = path.join(ROOT, 'assets/data/exercisedb-v1-normalized.json');
const TRANSLATIONS_PATH = path.join(ROOT, 'assets/data/exercises-de.json');
const OUTPUT_PATH = path.join(ROOT, 'assets/data/exercise-media-map.json');

const STOP_WORDS = new Set([
  'with',
  'and',
  'or',
  'the',
  'a',
  'an',
  'on',
  'in',
  'at',
  'to',
  'for',
  'of',
  'by',
  'from',
  'over',
  'under',
  'into',
  'using',
  'style',
  'version',
  'variation',
  'classic',
  'gentle',
  'improved',
  'extended',
  'stability',
  'resistance',
  'core',
  'male',
  'female',
  'exercise',
  'movement',
  'v',
  'ii',
  'iii',
]);

const SINGULAR_MAP = new Map([
  ['pulldowns', 'pulldown'],
  ['pushdowns', 'pushdown'],
  ['raises', 'raise'],
  ['curls', 'curl'],
  ['presses', 'press'],
  ['squats', 'squat'],
  ['lunges', 'lunge'],
  ['flyes', 'fly'],
  ['flies', 'fly'],
  ['flys', 'fly'],
  ['extensions', 'extension'],
  ['flexions', 'flexion'],
  ['crunches', 'crunch'],
  ['shrugs', 'shrug'],
  ['rows', 'row'],
  ['dips', 'dip'],
  ['pulls', 'pull'],
  ['pushes', 'push'],
  ['twists', 'twist'],
  ['kicks', 'kick'],
  ['bridges', 'bridge'],
  ['planks', 'plank'],
  ['deadlifts', 'deadlift'],
  ['pullups', 'pullup'],
  ['pushups', 'pushup'],
  ['chinups', 'chinup'],
  ['situps', 'situp'],
  ['stepups', 'stepup'],
  ['thrusts', 'thrust'],
  ['swings', 'swing'],
  ['stretches', 'stretch'],
  ['holds', 'hold'],
  ['walks', 'walk'],
  ['jumps', 'jump'],
  ['hops', 'hop'],
  ['circles', 'circle'],
  ['rotations', 'rotation'],
  ['drops', 'drop'],
  ['rolls', 'roll'],
  ['triceps', 'tricep'],
  ['biceps', 'bicep'],
  ['dumbbells', 'dumbbell'],
  ['barbells', 'barbell'],
  ['kettlebells', 'kettlebell'],
  ['cables', 'cable'],
  ['bands', 'band'],
  ['machines', 'machine'],
  ['knees', 'knee'],
  ['legs', 'leg'],
  ['arms', 'arm'],
  ['hips', 'hip'],
  ['glutes', 'glute'],
  ['calves', 'calf'],
  ['shoulders', 'shoulder'],
  ['hands', 'hand'],
  ['feet', 'foot'],
  ['one', 'single'],
]);

function normalizeText(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let s = raw
    .toLowerCase()
    .replaceAll('ä', 'ae')
    .replaceAll('ö', 'oe')
    .replaceAll('ü', 'ue')
    .replaceAll('ß', 'ss')
    .replace(/\((?:male|female|side view|front view|back view|version \d+|v\.\s*\d+)\)/gi, ' ')
    .replace(/\bv\.\s*\d+\b/gi, ' ')
    .replace(/\bez[- ]?barbell\b/g, 'ez bar')
    .replace(/\bez[- ]?curl\b/g, 'ez bar curl')
    .replace(/\bbody[- ]?weight\b/g, 'bodyweight')
    .replace(/\bpull[- ]?ups?\b/g, 'pullup')
    .replace(/\bpush[- ]?ups?\b/g, 'pushup')
    .replace(/\bchin[- ]?ups?\b/g, 'chinup')
    .replace(/\bsit[- ]?ups?\b/g, 'situp')
    .replace(/\bstep[- ]?ups?\b/g, 'stepup')
    .replace(/\bface[- ]?pulls?\b/g, 'facepull')
    .replace(/\bcross[- ]?over\b/g, 'crossover')
    .replace(/\blat[- ]?pull[- ]?downs?\b/g, 'lat pulldown')
    .replace(/\bkh\b/g, 'kurzhantel')
    .replace(/\blh\b/g, 'langhantel')
    .replace(/\bdb\b/g, 'dumbbell')
    .replace(/\bbb\b/g, 'barbell')
    .replace(/\bkb\b/g, 'kettlebell')
    .replace(/[()[\]{},.;:!?/\\'"`’–—-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return s
    .split(' ')
    .map((tok) => SINGULAR_MAP.get(tok) ?? tok)
    .filter(Boolean)
    .join(' ');
}

function tokenize(raw) {
  const norm = normalizeText(raw);
  if (!norm) return new Set();
  const out = new Set();
  for (const tok of norm.split(' ')) {
    if (tok.length <= 1) continue;
    if (STOP_WORDS.has(tok)) continue;
    out.add(tok);
  }
  return out;
}

const EQUIP_GROUPS = [
  'barbell',
  'dumbbell',
  'kettlebell',
  'cable',
  'band',
  'smith',
  'machine',
  'bodyweight',
  'ez',
  'medicine_ball',
  'stability_ball',
  'roller',
];

function extractEquipTag(rawList) {
  const joined = (Array.isArray(rawList) ? rawList : [rawList])
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  if (!joined) return null;
  if (joined.includes('ez')) return 'ez';
  if (joined.includes('smith')) return 'smith';
  if (joined.includes('dumbbell')) return 'dumbbell';
  if (joined.includes('kettlebell')) return 'kettlebell';
  if (joined.includes('barbell') || joined.includes('trap bar') || joined.includes('olympic')) return 'barbell';
  if (joined.includes('cable')) return 'cable';
  if (joined.includes('band')) return 'band';
  if (joined.includes('medicine ball')) return 'medicine_ball';
  if (joined.includes('stability ball') || joined.includes('swiss ball') || joined.includes('exercise ball')) return 'stability_ball';
  if (joined.includes('roller') || joined.includes('foam')) return 'roller';
  if (joined.includes('machine') || joined.includes('sled') || joined.includes('lever')) return 'machine';
  if (joined.includes('body weight') || joined.includes('bodyweight') || joined.includes('none')) return 'bodyweight';
  return null;
}

function extractEquipFromName(normName) {
  if (!normName) return null;
  if (/\bez bar\b/.test(normName)) return 'ez';
  if (/\bsmith\b/.test(normName)) return 'smith';
  if (/\bdumbbell\b/.test(normName)) return 'dumbbell';
  if (/\bkettlebell\b/.test(normName)) return 'kettlebell';
  if (/\bbarbell\b/.test(normName)) return 'barbell';
  if (/\bcable\b/.test(normName)) return 'cable';
  if (/\bband\b/.test(normName)) return 'band';
  if (/\bmedicine ball\b/.test(normName)) return 'medicine_ball';
  if (/\bstability ball\b/.test(normName)) return 'stability_ball';
  if (/\broller\b/.test(normName)) return 'roller';
  if (/\bmachine\b|\bsled\b|\blever\b/.test(normName)) return 'machine';
  if (/\bbodyweight\b/.test(normName)) return 'bodyweight';
  return null;
}

function equipCompatible(catEquip, candEquip) {
  if (!catEquip || !candEquip) return true;
  if (catEquip === candEquip) return true;
  // Allow barbell <-> ez only if explicitly both free-weight bars
  if ((catEquip === 'barbell' && candEquip === 'ez') || (catEquip === 'ez' && candEquip === 'barbell')) {
    return false;
  }
  // Strict incompatibility across distinct equipment classes
  if (EQUIP_GROUPS.includes(catEquip) && EQUIP_GROUPS.includes(candEquip)) {
    return false;
  }
  return true;
}

const MUSCLE_SYNONYMS = {
  chest: 'chest',
  pectoralis: 'chest',
  pectorals: 'chest',
  pecs: 'chest',
  front_delts: 'shoulders',
  side_delts: 'shoulders',
  rear_delts: 'shoulders',
  shoulders: 'shoulders',
  deltoids: 'shoulders',
  delts: 'shoulders',
  anterior_deltoid: 'shoulders',
  lateral_deltoid: 'shoulders',
  posterior_deltoid: 'shoulders',
  lats: 'back',
  latissimus_dorsi: 'back',
  upper_back: 'back',
  mid_back: 'back',
  back: 'back',
  rhomboids: 'back',
  traps: 'back',
  trapezius: 'back',
  lower_back: 'lower_back',
  erector_spinae: 'lower_back',
  spine: 'lower_back',
  biceps: 'biceps',
  brachialis: 'biceps',
  triceps: 'triceps',
  forearms: 'forearms',
  abs: 'core',
  abdominals: 'core',
  rectus_abdominis: 'core',
  obliques: 'core',
  core: 'core',
  glutes: 'glutes',
  gluteus_maximus: 'glutes',
  gluteus_medius: 'glutes',
  gluteus_minimus: 'glutes',
  abductors: 'glutes',
  quads: 'quads',
  quadriceps: 'quads',
  hip_flexors: 'quads',
  adductors: 'quads',
  hamstrings: 'hamstrings',
  calves: 'calves',
  gastrocnemius: 'calves',
  soleus: 'calves',
};

function canonicalMuscles(list) {
  const out = new Set();
  for (const m of list ?? []) {
    const key = String(m).toLowerCase().trim().replace(/[\s-]+/g, '_');
    const mapped = MUSCLE_SYNONYMS[key];
    if (mapped) out.add(mapped);
  }
  return out;
}

function hasMuscleOverlap(setA, setB) {
  if (setA.size === 0 || setB.size === 0) return true;
  for (const m of setA) {
    if (setB.has(m)) return true;
  }
  return false;
}

function jaccard(a, b) {
  if (a.size === 0 || b.size === 0) return 0;
  let inter = 0;
  for (const x of a) {
    if (b.has(x)) inter += 1;
  }
  const union = a.size + b.size - inter;
  return union > 0 ? inter / union : 0;
}

function findBestCandidate(catItem, exactMap, candidates, minJaccard = 0.72) {
  // 1. Exact normalized English name match
  const exactEn = exactMap.get(catItem.normEn);
  if (exactEn && equipCompatible(catItem.equip, exactEn.equip) && hasMuscleOverlap(catItem.muscles, exactEn.muscles)) {
    return { candidate: exactEn, method: 'exact_en', score: 1 };
  }

  // 2. Exact normalized German name match (for RepDB)
  if (catItem.normDe) {
    const exactDe = exactMap.get(`de:${catItem.normDe}`);
    if (exactDe && equipCompatible(catItem.equip, exactDe.equip) && hasMuscleOverlap(catItem.muscles, exactDe.muscles)) {
      return { candidate: exactDe, method: 'exact_de', score: 1 };
    }
  }

  // 3. Token-set Jaccard match with strict equipment & muscle guards
  let best = null;
  let bestScore = 0;
  for (const cand of candidates) {
    if (!equipCompatible(catItem.equip, cand.equip)) continue;
    if (!hasMuscleOverlap(catItem.muscles, cand.muscles)) continue;

    // Also guard against opposite-variant qualifiers
    const aHasIncline = catItem.tokensEn.has('incline');
    const bHasIncline = cand.tokens.has('incline');
    const aHasDecline = catItem.tokensEn.has('decline');
    const bHasDecline = cand.tokens.has('decline');
    if (aHasIncline !== bHasIncline || aHasDecline !== bHasDecline) continue;

    const aHasSeated = catItem.tokensEn.has('seated');
    const bHasSeated = cand.tokens.has('seated');
    const aHasStanding = catItem.tokensEn.has('standing');
    const bHasStanding = cand.tokens.has('standing');
    if ((aHasSeated && bHasStanding) || (aHasStanding && bHasSeated)) continue;

    const score = Math.max(
      jaccard(catItem.tokensEn, cand.tokens),
      ...cand.aliasTokens.map((at) => jaccard(catItem.tokensEn, at)),
    );
    if (score >= minJaccard && score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best ? { candidate: best, method: 'jaccard', score: bestScore } : null;
}

async function main() {
  console.log('Reading local ExerciseDB v1 catalog...');
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8'));
  const translationsDe = JSON.parse(fs.readFileSync(TRANSLATIONS_PATH, 'utf8'));
  const nameDeById = new Map(translationsDe.map((t) => [t.exerciseId, t.nameDe]));

  console.log('Fetching RepDB & MoveKit datasets...');
  const [repdbRes, movekitRes] = await Promise.all([
    fetch(REPDB_URL),
    fetch(MOVEKIT_URL),
  ]);
  if (!repdbRes.ok) throw new Error(`RepDB fetch failed: ${repdbRes.status}`);
  if (!movekitRes.ok) throw new Error(`MoveKit fetch failed: ${movekitRes.status}`);

  const repdbJson = await repdbRes.json();
  const movekitJson = await movekitRes.json();

  // Build RepDB index
  const repdbExact = new Map();
  const repdbCandidates = [];
  for (const ex of repdbJson.exercises ?? []) {
    const flat = ex?.images?.flat ?? {};
    let paths = [];
    if (flat.start && flat.peak) {
      paths = [flat.start, flat.peak];
    } else if (flat.main) {
      paths = [flat.main];
    } else if (flat.start) {
      paths = [flat.start];
    } else if (flat.peak) {
      paths = [flat.peak];
    }
    if (paths.length === 0) continue;

    const normEn = normalizeText(ex.name_en);
    const normDe = normalizeText(ex.name_de);
    const equip = extractEquipFromName(normEn);
    const muscles = canonicalMuscles([...(ex.primary_muscles ?? []), ...(ex.secondary_muscles ?? [])]);
    const cand = {
      id: ex.id,
      name: ex.name_en,
      paths,
      normEn,
      normDe,
      equip,
      muscles,
      tokens: tokenize(ex.name_en),
      aliasTokens: normDe ? [tokenize(ex.name_de)] : [],
    };
    repdbCandidates.push(cand);
    if (normEn && !repdbExact.has(normEn)) repdbExact.set(normEn, cand);
    if (normDe && !repdbExact.has(`de:${normDe}`)) repdbExact.set(`de:${normDe}`, cand);
  }

  // Build MoveKit index
  const movekitExact = new Map();
  const movekitCandidates = [];
  for (const ex of movekitJson.exercises ?? []) {
    if (!ex?.slug || !ex?.preview) continue;
    const normEn = normalizeText(ex.name);
    const equip = extractEquipTag(ex.equipment) ?? extractEquipFromName(normEn);
    const muscles = canonicalMuscles([...(ex.primaryMuscles ?? []), ...(ex.secondaryMuscles ?? [])]);
    const aliases = Array.isArray(ex.aliases) ? ex.aliases : [];
    const cand = {
      slug: ex.slug,
      name: ex.name,
      normEn,
      equip,
      muscles,
      tokens: tokenize(ex.name),
      aliasTokens: aliases.map((a) => tokenize(a)),
    };
    movekitCandidates.push(cand);
    if (normEn && !movekitExact.has(normEn)) movekitExact.set(normEn, cand);
    for (const a of aliases) {
      const na = normalizeText(a);
      if (na && !movekitExact.has(na)) movekitExact.set(na, cand);
    }
  }

  // Match all 1,500 catalog exercises
  const byCatalogId = {};
  let repdbMatched = 0;
  let movekitMatched = 0;
  let eitherMatched = 0;
  let bothMatched = 0;

  for (const ex of catalog) {
    const nameDe = nameDeById.get(ex.id) ?? '';
    const normEn = normalizeText(ex.nameEn);
    const normDe = normalizeText(nameDe);
    const equip = extractEquipTag(ex.equipment) ?? extractEquipFromName(normEn);
    const muscles = canonicalMuscles([...(ex.primaryMuscles ?? []), ...(ex.secondaryMuscles ?? [])]);

    const catItem = {
      id: ex.id,
      nameEn: ex.nameEn,
      nameDe,
      normEn,
      normDe,
      equip,
      muscles,
      tokensEn: tokenize(ex.nameEn),
    };

    const rHit = findBestCandidate(catItem, repdbExact, repdbCandidates, 0.72);
    const mHit = findBestCandidate(catItem, movekitExact, movekitCandidates, 0.72);

    if (rHit || mHit) {
      const entry = {};
      if (rHit) {
        entry.r = rHit.candidate.paths;
        repdbMatched += 1;
      }
      if (mHit) {
        entry.m = mHit.candidate.slug;
        movekitMatched += 1;
      }
      if (rHit && mHit) bothMatched += 1;
      eitherMatched += 1;
      byCatalogId[ex.id] = entry;
    }
  }

  const output = {
    version: 1,
    repdbBaseUrl: REPDB_BASE_URL,
    movekitBaseUrl: MOVEKIT_BASE_URL,
    byCatalogId,
  };

  fs.writeFileSync(OUTPUT_PATH, `${JSON.stringify(output)}\n`, 'utf8');
  const sizeKb = (fs.statSync(OUTPUT_PATH).size / 1024).toFixed(1);

  console.log(`\nDone -> ${OUTPUT_PATH} (${sizeKb} KB)`);
  console.log(`Catalog total:   ${catalog.length}`);
  console.log(`RepDB matched:   ${repdbMatched}`);
  console.log(`MoveKit matched: ${movekitMatched}`);
  console.log(`Both matched:    ${bothMatched}`);
  console.log(`Either matched:  ${eitherMatched}`);

  // Spot-check common exercises
  const probes = [
    'barbell bench press',
    'barbell full squat',
    'barbell deadlift',
    'pull up',
    'barbell bent over row',
    'cable pulldown',
    'dumbbell bicep curl',
    'dumbbell shoulder press',
    'leg press',
    'front plank',
  ];
  console.log('\nSpot-checks:');
  for (const probe of probes) {
    const found = catalog.find((c) => c.nameEn.toLowerCase().includes(probe));
    if (!found) continue;
    const mapped = byCatalogId[found.id];
    console.log(`  ${found.id} (${found.nameEn}) -> r=${mapped?.r ? mapped.r.join(',') : '-'} | m=${mapped?.m ?? '-'}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

import {
  buildAccuracyTrend,
  buildActivityCompletionOverview,
  computeAverageAccuracy,
  computePracticeDuration,
  isValidAssessedAttempt,
  isWithinDateRange,
  resolveLearningLevel,
  roundOneDecimal,
} from './analytics.ts';
import type { StudentProgressDataset } from './repository.ts';
import type {
  ClassAttentionStudentRowDto,
  ClassDifficultyItemDto,
  ClassImprovingPatternItemDto,
  ClassProgressReportDto,
  ClassSoundPatternSummaryDto,
  ClassStrengthPatternItemDto,
  ClassTeachingRecommendationDto,
  IndividualStudentReportDto,
  PositionOrContextRowDto,
  RecommendedActivityRefDto,
  ReportCapabilitiesDto,
  ReportPronunciationStatus,
  ReportSupplementalData,
  ReportTrendLabel,
  StudentNextStepRecommendationDto,
  StudentSoundSkillRowDto,
  StudentWordExampleDto,
} from './reportTypes.ts';
import type { DateRangeFilter, RawAssignedActivity, RawAttemptRecord } from './types.ts';

const DEFAULT_INSTITUTION_NAME = 'SpeakSteps Special Education Pronunciation Programme';

export type SoundPatternKey =
  | 'initial_consonants'
  | 'final_consonants'
  | 'consonant_blends'
  | 'vowel_sounds';

interface SoundPatternMeta {
  key: SoundPatternKey;
  label: string;
  description: string;
}

const SOUND_PATTERNS: ReadonlyArray<SoundPatternMeta> = [
  {
    key: 'initial_consonants',
    label: 'Initial Consonant Sounds',
    description: 'Clear onset articulation at the start of spoken words',
  },
  {
    key: 'final_consonants',
    label: 'Final Consonant Sounds',
    description: 'Completing ending consonant sounds without dropping word endings',
  },
  {
    key: 'consonant_blends',
    label: 'Consonant Blends',
    description: 'Adjacent consonant clusters (e.g. tr-, st-, fr-, -nd, -mp)',
  },
  {
    key: 'vowel_sounds',
    label: 'Vowel Sounds',
    description: 'Short, long, and diphthong vowel nuclei within words',
  },
];

const VOWEL_PHONEME_TOKENS: ReadonlySet<string> = new Set([
  'a', 'e', 'i', 'o', 'u',
  'æ', 'ɑ', 'ɒ', 'ɔ', 'ə', 'ɚ', 'ɜ', 'ɝ', 'ɛ', 'ɪ', 'ʊ', 'ʌ',
  'eɪ', 'aɪ', 'ɔɪ', 'aʊ', 'oʊ', 'əʊ', 'ɪə', 'eə', 'ʊə', 'ju',
  'i:', 'u:', 'ɑ:', 'ɔ:', 'ɜ:',
  // ARPAbet / ASCII vowel tokens
  'aa', 'ae', 'ah', 'ao', 'aw', 'ax', 'axr', 'ay', 'eh', 'er',
  'ey', 'ih', 'ix', 'iy', 'ow', 'oy', 'uh', 'uw', 'ux',
]);

const IPA_DIGRAPHS: ReadonlyArray<string> = [
  'tʃ', 'dʒ', 'eɪ', 'aɪ', 'ɔɪ', 'aʊ', 'oʊ', 'əʊ', 'ɪə', 'eə', 'ʊə',
];

const INITIAL_ORTHO_BLENDS: ReadonlyArray<string> = [
  'str', 'spl', 'spr', 'scr', 'shr', 'thr',
  'bl', 'br', 'cl', 'cr', 'dr', 'fl', 'fr', 'gl', 'gr',
  'pl', 'pr', 'sc', 'sk', 'sl', 'sm', 'sn', 'sp', 'st', 'sw', 'tr', 'tw',
];

const FINAL_ORTHO_BLENDS: ReadonlyArray<string> = [
  'nd', 'nk', 'nt', 'mp', 'st', 'sk', 'sp', 'ft', 'lt', 'lk', 'lp', 'ld', 'pt', 'ct',
];

function normalizeWordKey(word: string): string {
  return word.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Strip slashes, brackets, primary/secondary stress marks, and ARPAbet trailing stress digits.
 */
export function normalizePhonemeToken(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^[/[\]()]+|[/[\]()]+$/g, '')
    .replace(/[ˈˌ'012]/g, '')
    .replace(/ː/g, ':')
    .trim();
  if (!cleaned) return '';
  // Strip trailing colon except when checking vowel length; keep canonical lowercase symbol
  return cleaned.replace(/:+$/g, '').toLowerCase();
}

export function formatPhonemeDisplay(symbol: string): string {
  const clean = normalizePhonemeToken(symbol);
  if (!clean) return symbol.trim();
  return `/${clean}/`;
}

export function isVowelPhoneme(token: string): boolean {
  const norm = normalizePhonemeToken(token);
  if (!norm) return false;
  return VOWEL_PHONEME_TOKENS.has(norm);
}

export function isConsonantPhoneme(token: string): boolean {
  const norm = normalizePhonemeToken(token);
  if (!norm) return false;
  return !VOWEL_PHONEME_TOKENS.has(norm) && /[a-zθðʃʒŋɹɡ]/i.test(norm);
}

/**
 * Tokenizes either pre-split phoneme tokens (`['/θ/', '/r/', '/iː/']`) or a single IPA word
 * transcription (`/sʌn/`, `/θriː/`, `/tʃɪp/`) into an ordered sequence of normalized phoneme tokens.
 */
export function tokenizePhonemeSequence(rawPhonemes: ReadonlyArray<string>): string[] {
  const tokens: string[] = [];
  for (const rawItem of rawPhonemes) {
    const stripped = rawItem
      .trim()
      .replace(/^[/[\]()]+|[/[\]()]+$/g, '')
      .replace(/[ˈˌ']/g, '')
      .trim();
    if (!stripped) continue;

    // If space/comma separated or short single token (<= 3 chars ARPAbet/IPA), handle directly
    if (/^[A-Za-z]{1,3}[012]?$/.test(stripped)) {
      const norm = normalizePhonemeToken(stripped);
      if (norm) tokens.push(norm);
      continue;
    }

    // Segment a continuous IPA transcription string character-by-character with digraph lookahead
    const lower = stripped.toLowerCase().replace(/ː/g, '');
    let idx = 0;
    while (idx < lower.length) {
      const ch = lower[idx]!;
      if (/\s|[,.-]/.test(ch)) {
        idx += 1;
        continue;
      }
      const pair = lower.slice(idx, idx + 2);
      if (IPA_DIGRAPHS.includes(pair)) {
        tokens.push(pair);
        idx += 2;
        continue;
      }
      if (/[a-zæɑɒɔəɚɜɝɛɪʊʌθðʃʒŋɹɡ]/i.test(ch)) {
        tokens.push(ch);
      }
      idx += 1;
    }
  }
  return tokens.filter(Boolean);
}

/**
 * Strictly enforce Section 5 & Refinement #1:
 * - 0 valid AI-assessed scores => ALWAYS 'Not Yet Assessed' (never 'Needs Focus', never 0%).
 * - Inconclusive, Failed, Pending Assessment, Pending Sync, and Not Assessed attempts NEVER
 *   affect status classification or numeric averages.
 */
export function classifyPronunciationStatus(
  validScores: ReadonlyArray<number>,
): ReportPronunciationStatus {
  if (validScores.length === 0) {
    return 'Not Yet Assessed';
  }
  const avg = validScores.reduce((sum, score) => sum + score, 0) / validScores.length;
  if (avg >= 80) return 'Consistent';
  if (avg >= 60) return 'Practising';
  return 'Needs Focus';
}

/**
 * Historical comparison rule (Section 3C, 4B, 4E, 5):
 * Only compare historical performance when >= 2 valid AI assessments exist.
 */
export function computeHistoricalTrend(
  chronologicalValidScores: ReadonlyArray<number>,
): {
  trend: ReportTrendLabel;
  previousAverage: number | null;
  recentAverage: number | null;
  delta: number | null;
} {
  if (chronologicalValidScores.length < 2) {
    return {
      trend: 'Not Enough Assessment Data',
      previousAverage: null,
      recentAverage: null,
      delta: null,
    };
  }
  const mid = Math.floor(chronologicalValidScores.length / 2);
  const earlier = chronologicalValidScores.slice(0, mid);
  const recent = chronologicalValidScores.slice(mid);
  const previousAverage = roundOneDecimal(
    earlier.reduce((sum, v) => sum + v, 0) / earlier.length,
  );
  const recentAverage = roundOneDecimal(
    recent.reduce((sum, v) => sum + v, 0) / recent.length,
  );
  const delta = roundOneDecimal(recentAverage - previousAverage);

  if (delta >= 5) {
    return { trend: 'Improving', previousAverage, recentAverage, delta };
  }
  if (delta <= -5) {
    return { trend: 'Needs Review', previousAverage, recentAverage, delta };
  }
  return { trend: 'Steady', previousAverage, recentAverage, delta };
}

function detectOrthographicPatterns(word: string): Set<SoundPatternKey> {
  const result = new Set<SoundPatternKey>();
  const firstToken =
    word
      .trim()
      .toLowerCase()
      .replace(/[^a-z\s]/g, '')
      .split(/\s+/)
      .filter(Boolean)[0] ?? '';
  if (!firstToken) return result;

  if (/[aeiouy]/.test(firstToken)) {
    result.add('vowel_sounds');
  }
  if (/^[bcdfghjklmnpqrstvwxyz]/.test(firstToken)) {
    result.add('initial_consonants');
  }
  if (firstToken.length >= 2 && /[bcdfghjklmnpqrstvwxz]$/.test(firstToken)) {
    result.add('final_consonants');
  }
  if (
    INITIAL_ORTHO_BLENDS.some((b) => firstToken.startsWith(b)) ||
    FINAL_ORTHO_BLENDS.some((b) => firstToken.endsWith(b))
  ) {
    result.add('consonant_blends');
  }
  return result;
}

function detectPatternsFromSequence(seq: ReadonlyArray<string>, fallbackWord: string): Set<SoundPatternKey> {
  if (seq.length === 0) {
    return detectOrthographicPatterns(fallbackWord);
  }
  const patterns = new Set<SoundPatternKey>();
  if (seq.some(isVowelPhoneme)) {
    patterns.add('vowel_sounds');
  }
  if (isConsonantPhoneme(seq[0]!)) {
    patterns.add('initial_consonants');
  }
  if (seq.length >= 2 && isConsonantPhoneme(seq[seq.length - 1]!)) {
    patterns.add('final_consonants');
  }
  for (let i = 0; i < seq.length - 1; i += 1) {
    if (isConsonantPhoneme(seq[i]!) && isConsonantPhoneme(seq[i + 1]!)) {
      patterns.add('consonant_blends');
      break;
    }
  }
  return patterns;
}

interface PatternAccumulator {
  validEntries: Array<{ score: number; at: Date; word: string }>;
  unassessedCount: number;
  words: Set<string>;
}

function createEmptyPatternMap(): Map<SoundPatternKey, PatternAccumulator> {
  const map = new Map<SoundPatternKey, PatternAccumulator>();
  for (const p of SOUND_PATTERNS) {
    map.set(p.key, { validEntries: [], unassessedCount: 0, words: new Set() });
  }
  return map;
}

function buildPhonemeLookupByWord(
  assignedActivities: ReadonlyArray<RawAssignedActivity>,
  supplemental?: ReportSupplementalData,
): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const act of assignedActivities) {
    for (const tw of act.targetWords) {
      const key = normalizeWordKey(tw.word);
      const seq = tokenizePhonemeSequence(tw.phonemes);
      if (key && seq.length > 0 && !map.has(key)) {
        map.set(key, seq);
      }
    }
  }
  if (supplemental) {
    for (const [key, item] of Object.entries(supplemental.referenceMediaByWord)) {
      const seq = tokenizePhonemeSequence(item.phonemes);
      if (key && seq.length > 0 && !map.has(key)) {
        map.set(key, seq);
      }
    }
  }
  return map;
}

function buildActivityTypeLookup(
  assignedActivities: ReadonlyArray<RawAssignedActivity>,
  supplemental?: ReportSupplementalData,
): Map<string, string> {
  const byId = new Map<string, string>();
  for (const act of assignedActivities) {
    byId.set(act.id, (act.activityType || 'WORD').toUpperCase());
  }
  if (supplemental) {
    for (const act of supplemental.availableActivities) {
      if (!byId.has(act.id)) {
        byId.set(act.id, (act.activityType || 'WORD').toUpperCase());
      }
    }
  }
  return byId;
}

function accumulateStudentPatterns(
  periodSyncedAttempts: ReadonlyArray<RawAttemptRecord>,
  assignedActivities: ReadonlyArray<RawAssignedActivity>,
  phonemesByWord: ReadonlyMap<string, string[]>,
): Map<SoundPatternKey, PatternAccumulator> {
  const accMap = createEmptyPatternMap();

  // Seed target words from assigned activities so assigned areas without attempts still show as Not Yet Assessed
  for (const act of assignedActivities) {
    for (const tw of act.targetWords) {
      const word = tw.word.trim();
      if (!word) continue;
      const seq = tokenizePhonemeSequence(tw.phonemes);
      const patterns = detectPatternsFromSequence(seq, word);
      for (const pat of patterns) {
        accMap.get(pat)?.words.add(word);
      }
    }
  }

  const chronological = periodSyncedAttempts
    .slice()
    .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());

  for (const att of chronological) {
    const word = att.targetWord.trim();
    const wordKey = normalizeWordKey(word);
    const valid = isValidAssessedAttempt(att);

    const phItems =
      valid && Array.isArray(att.phonemeLevelAccuracy)
        ? att.phonemeLevelAccuracy.filter(
            (p) =>
              normalizePhonemeToken(p.phoneme).length > 0 &&
              typeof p.accuracy === 'number' &&
              Number.isFinite(p.accuracy) &&
              p.accuracy >= 0 &&
              p.accuracy <= 100,
          )
        : [];

    if (valid && phItems.length > 0) {
      const normalizedPh = phItems.map((p) => ({
        symbol: normalizePhonemeToken(p.phoneme),
        accuracy: roundOneDecimal(p.accuracy as number),
      }));

      // Vowel phonemes
      const vowelScores = normalizedPh.filter((p) => isVowelPhoneme(p.symbol)).map((p) => p.accuracy);
      if (vowelScores.length > 0) {
        const avg = roundOneDecimal(vowelScores.reduce((s, v) => s + v, 0) / vowelScores.length);
        const bucket = accMap.get('vowel_sounds')!;
        bucket.validEntries.push({ score: avg, at: att.attemptedAt, word });
        if (word) bucket.words.add(word);
      }

      // Initial consonant
      if (isConsonantPhoneme(normalizedPh[0]!.symbol)) {
        const bucket = accMap.get('initial_consonants')!;
        bucket.validEntries.push({ score: normalizedPh[0]!.accuracy, at: att.attemptedAt, word });
        if (word) bucket.words.add(word);
      }

      // Final consonant
      if (normalizedPh.length >= 2 && isConsonantPhoneme(normalizedPh[normalizedPh.length - 1]!.symbol)) {
        const bucket = accMap.get('final_consonants')!;
        bucket.validEntries.push({
          score: normalizedPh[normalizedPh.length - 1]!.accuracy,
          at: att.attemptedAt,
          word,
        });
        if (word) bucket.words.add(word);
      }

      // Consonant blends (adjacent consonants)
      const blendScores: number[] = [];
      for (let i = 0; i < normalizedPh.length - 1; i += 1) {
        const curr = normalizedPh[i]!;
        const next = normalizedPh[i + 1]!;
        if (isConsonantPhoneme(curr.symbol) && isConsonantPhoneme(next.symbol)) {
          blendScores.push(curr.accuracy, next.accuracy);
        }
      }
      if (blendScores.length > 0) {
        const avg = roundOneDecimal(blendScores.reduce((s, v) => s + v, 0) / blendScores.length);
        const bucket = accMap.get('consonant_blends')!;
        bucket.validEntries.push({ score: avg, at: att.attemptedAt, word });
        if (word) bucket.words.add(word);
      }
      continue;
    }

    // Fallback to targetPhonemes / word structure
    const seq =
      tokenizePhonemeSequence(att.targetPhonemes).length > 0
        ? tokenizePhonemeSequence(att.targetPhonemes)
        : (phonemesByWord.get(wordKey) ?? []);
    const matchedPatterns = detectPatternsFromSequence(seq, word);

    for (const pat of matchedPatterns) {
      const bucket = accMap.get(pat)!;
      if (word) bucket.words.add(word);
      if (valid) {
        bucket.validEntries.push({
          score: roundOneDecimal(att.accuracyScore),
          at: att.attemptedAt,
          word,
        });
      } else {
        bucket.unassessedCount += 1;
      }
    }
  }

  return accMap;
}

interface PhonemeAccumulator {
  displaySymbol: string;
  categoryLabel: string;
  validEntries: Array<{ score: number; at: Date; word: string }>;
  unassessedCount: number;
  words: Set<string>;
}

function accumulateStudentPhonemes(
  periodSyncedAttempts: ReadonlyArray<RawAttemptRecord>,
  assignedActivities: ReadonlyArray<RawAssignedActivity>,
  phonemesByWord: ReadonlyMap<string, string[]>,
): Map<string, PhonemeAccumulator> {
  const map = new Map<string, PhonemeAccumulator>();

  const ensure = (rawSym: string): PhonemeAccumulator | null => {
    const norm = normalizePhonemeToken(rawSym);
    if (!norm) return null;
    let item = map.get(norm);
    if (!item) {
      item = {
        displaySymbol: formatPhonemeDisplay(norm),
        categoryLabel: isVowelPhoneme(norm) ? 'Vowel Sound' : 'Consonant Sound',
        validEntries: [],
        unassessedCount: 0,
        words: new Set(),
      };
      map.set(norm, item);
    }
    return item;
  };

  for (const act of assignedActivities) {
    for (const tw of act.targetWords) {
      const seq = tokenizePhonemeSequence(tw.phonemes);
      for (const sym of seq) {
        const entry = ensure(sym);
        if (entry && tw.word.trim()) entry.words.add(tw.word.trim());
      }
    }
  }

  const chronological = periodSyncedAttempts
    .slice()
    .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());

  for (const att of chronological) {
    const word = att.targetWord.trim();
    const wordKey = normalizeWordKey(word);
    const valid = isValidAssessedAttempt(att);

    const phItems =
      valid && Array.isArray(att.phonemeLevelAccuracy)
        ? att.phonemeLevelAccuracy.filter(
            (p) =>
              normalizePhonemeToken(p.phoneme).length > 0 &&
              typeof p.accuracy === 'number' &&
              Number.isFinite(p.accuracy) &&
              p.accuracy >= 0 &&
              p.accuracy <= 100,
          )
        : [];

    if (valid && phItems.length > 0) {
      for (const ph of phItems) {
        const entry = ensure(ph.phoneme);
        if (!entry) continue;
        if (word) entry.words.add(word);
        entry.validEntries.push({
          score: roundOneDecimal(ph.accuracy as number),
          at: att.attemptedAt,
          word,
        });
      }
      continue;
    }

    const seq =
      tokenizePhonemeSequence(att.targetPhonemes).length > 0
        ? tokenizePhonemeSequence(att.targetPhonemes)
        : (phonemesByWord.get(wordKey) ?? []);

    for (const sym of seq) {
      const entry = ensure(sym);
      if (!entry) continue;
      if (word) entry.words.add(word);
      if (valid) {
        entry.validEntries.push({
          score: roundOneDecimal(att.accuracyScore),
          at: att.attemptedAt,
          word,
        });
      } else {
        entry.unassessedCount += 1;
      }
    }
  }

  return map;
}

function buildCandidateActivities(
  assignedActivities: ReadonlyArray<RawAssignedActivity>,
  supplemental?: ReportSupplementalData,
): RecommendedActivityRefDto[] {
  const seen = new Set<string>();
  const result: RecommendedActivityRefDto[] = [];

  if (supplemental) {
    for (const act of supplemental.availableActivities) {
      if (seen.has(act.id)) continue;
      seen.add(act.id);
      result.push(act);
    }
  }

  for (const act of assignedActivities) {
    if (seen.has(act.id)) continue;
    seen.add(act.id);
    const phonemes = Array.from(
      new Set(act.targetWords.flatMap((tw) => tokenizePhonemeSequence(tw.phonemes))),
    );
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(act.id);
    result.push({
      id: act.id,
      title: act.title,
      source: isUuid ? 'lesson_activity' : 'learning_activity',
      activityType: act.activityType || 'WORD',
      category: act.category || 'Pronunciation',
      targetWords: act.targetWords.map((tw) => tw.word).filter(Boolean),
      targetPhonemes: phonemes,
    });
  }

  return result;
}

function matchRecommendedActivity(params: {
  candidates: ReadonlyArray<RecommendedActivityRefDto>;
  targetPhoneme?: string | null;
  patternKey?: SoundPatternKey | null;
  targetWords?: ReadonlyArray<string>;
  usedActivityIds?: Set<string>;
}): RecommendedActivityRefDto | null {
  const { candidates, targetPhoneme, patternKey, targetWords = [], usedActivityIds } = params;
  if (candidates.length === 0) return null;

  const normPhoneme = targetPhoneme ? normalizePhonemeToken(targetPhoneme) : '';
  const wantedWords = new Set(targetWords.map(normalizeWordKey).filter(Boolean));

  let best: RecommendedActivityRefDto | null = null;
  let bestScore = -1;

  for (const cand of candidates) {
    let score = 0;
    if (usedActivityIds?.has(cand.id)) {
      score -= 3;
    }
    if (cand.source === 'lesson_activity') {
      score += 1;
    }

    const candPhonemes = cand.targetPhonemes.map(normalizePhonemeToken);
    if (normPhoneme && candPhonemes.includes(normPhoneme)) {
      score += 10;
    }

    for (const w of cand.targetWords) {
      if (wantedWords.has(normalizeWordKey(w))) {
        score += 8;
      }
      if (patternKey) {
        const pats = detectPatternsFromSequence(candPhonemes, w);
        if (pats.has(patternKey)) {
          score += 5;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return bestScore > 0 ? best : (candidates[0] ?? null);
}

// ============================================================
// INDIVIDUAL STUDENT REPORT BUILDER
// ============================================================

export function buildIndividualStudentReport(params: {
  dataset: StudentProgressDataset;
  dateRange: DateRangeFilter;
  supplemental?: ReportSupplementalData;
  teacherRemarksOverride?: string;
  generatedAt?: Date;
  institutionName?: string;
}): IndividualStudentReportDto {
  const {
    dataset,
    dateRange,
    supplemental,
    teacherRemarksOverride,
    generatedAt = new Date(),
    institutionName = DEFAULT_INSTITUTION_NAME,
  } = params;

  const capabilities: ReportCapabilitiesDto = supplemental?.capabilities ?? {
    lessonPlansAvailable: false,
    lessonActivitiesAvailable: false,
  };

  const allSyncedAttempts = dataset.attempts.filter((a) => a.isSynced);
  const periodSyncedAttempts = allSyncedAttempts.filter((a) =>
    isWithinDateRange(a.attemptedAt, dateRange),
  );
  const validPeriodAttempts = periodSyncedAttempts.filter(isValidAssessedAttempt);
  const unassessedOrInconclusiveAttempts =
    periodSyncedAttempts.length - validPeriodAttempts.length;

  const activityCompletion = buildActivityCompletionOverview({
    assignedActivities: dataset.assignedActivities,
    progressRecords: dataset.progressRecords,
    allSyncedAttempts,
    periodAttempts: periodSyncedAttempts,
  });

  const { average: overallAccuracy, validCount: validAssessmentCount } =
    computeAverageAccuracy(periodSyncedAttempts);
  const overallStatus = classifyPronunciationStatus(
    validPeriodAttempts.map((a) => a.accuracyScore),
  );

  const activePracticeDays = new Set(
    periodSyncedAttempts.map((a) => a.attemptedAt.toISOString().slice(0, 10)),
  ).size;

  const duration = computePracticeDuration(periodSyncedAttempts);
  const phonemesByWord = buildPhonemeLookupByWord(dataset.assignedActivities, supplemental);
  const activityTypeById = buildActivityTypeLookup(dataset.assignedActivities, supplemental);

  // Section B: Pronunciation Skill Analysis (Patterns + Phonemes)
  const patternAccMap = accumulateStudentPatterns(
    periodSyncedAttempts,
    dataset.assignedActivities,
    phonemesByWord,
  );

  const patternGroups: StudentSoundSkillRowDto[] = [];
  for (const meta of SOUND_PATTERNS) {
    const bucket = patternAccMap.get(meta.key)!;
    if (
      bucket.validEntries.length === 0 &&
      bucket.unassessedCount === 0 &&
      bucket.words.size === 0
    ) {
      continue;
    }
    const scores = bucket.validEntries.map((e) => e.score);
    const status = classifyPronunciationStatus(scores);
    const currentAccuracy =
      scores.length > 0
        ? roundOneDecimal(scores.reduce((s, v) => s + v, 0) / scores.length)
        : null;
    const hist = computeHistoricalTrend(scores);

    patternGroups.push({
      soundOrPattern: meta.label,
      categoryLabel: 'Sound Pattern',
      currentStatus: status,
      currentAccuracy,
      previousAccuracy: hist.previousAverage,
      trend: hist.trend,
      validAssessmentCount: scores.length,
      unassessedAttemptCount: bucket.unassessedCount,
      targetWords: Array.from(bucket.words).slice(0, 5),
    });
  }

  const phonemeAccMap = accumulateStudentPhonemes(
    periodSyncedAttempts,
    dataset.assignedActivities,
    phonemesByWord,
  );

  const phonemeSkills: StudentSoundSkillRowDto[] = Array.from(phonemeAccMap.values())
    .map((entry) => {
      const scores = entry.validEntries.map((e) => e.score);
      const currentStatus = classifyPronunciationStatus(scores);
      const currentAccuracy =
        scores.length > 0
          ? roundOneDecimal(scores.reduce((s, v) => s + v, 0) / scores.length)
          : null;
      const hist = computeHistoricalTrend(scores);

      return {
        soundOrPattern: entry.displaySymbol,
        categoryLabel: entry.categoryLabel,
        currentStatus,
        currentAccuracy,
        previousAccuracy: hist.previousAverage,
        trend: hist.trend,
        validAssessmentCount: scores.length,
        unassessedAttemptCount: entry.unassessedCount,
        targetWords: Array.from(entry.words).slice(0, 5),
      };
    })
    .sort((a, b) => {
      const statusOrder: Record<ReportPronunciationStatus, number> = {
        'Needs Focus': 0,
        Practising: 1,
        Consistent: 2,
        'Not Yet Assessed': 3,
      };
      const diff = statusOrder[a.currentStatus] - statusOrder[b.currentStatus];
      if (diff !== 0) return diff;
      if (a.currentAccuracy !== null && b.currentAccuracy !== null) {
        return a.currentAccuracy - b.currentAccuracy;
      }
      return a.soundOrPattern.localeCompare(b.soundOrPattern);
    });

  // Section C: Word-Level Examples (3-5 relevant words)
  const wordAttemptsMap = new Map<string, RawAttemptRecord[]>();
  for (const att of periodSyncedAttempts) {
    const key = normalizeWordKey(att.targetWord);
    if (!key) continue;
    const list = wordAttemptsMap.get(key) ?? [];
    list.push(att);
    wordAttemptsMap.set(key, list);
  }

  const allWordExamples: Array<StudentWordExampleDto & { priorityRank: number }> = [];
  for (const [wordKey, list] of wordAttemptsMap.entries()) {
    const chronological = list
      .slice()
      .sort((a, b) => a.attemptedAt.getTime() - b.attemptedAt.getTime());
    const latestAttempt = chronological[chronological.length - 1]!;
    const validList = chronological.filter(isValidAssessedAttempt);
    const validScores = validList.map((a) => roundOneDecimal(a.accuracyScore));
    const status = classifyPronunciationStatus(validScores);

    const latestAccuracy =
      validScores.length > 0 ? validScores[validScores.length - 1]! : null;
    const bestAccuracy =
      validScores.length > 0 ? Math.max(...validScores) : null;

    const seq =
      tokenizePhonemeSequence(latestAttempt.targetPhonemes).length > 0
        ? tokenizePhonemeSequence(latestAttempt.targetPhonemes)
        : (phonemesByWord.get(wordKey) ?? []);
    const targetSoundOrPhoneme =
      seq.length > 0
        ? seq.slice(0, 4).map(formatPhonemeDisplay).join(' ')
        : 'Whole-word pronunciation';

    const hist = computeHistoricalTrend(validScores);

    let observation: string;
    if (validScores.length === 0) {
      const incCount = chronological.filter(
        (a) => a.assessmentStatus === 'Inconclusive' || a.assessmentStatus === 'Failed',
      ).length;
      if (incCount > 0) {
        observation = `${incCount} practice recording(s) could not be scored clearly — Not Yet Assessed. Check microphone distance and background noise.`;
      } else {
        observation = `${chronological.length} practice attempt(s) logged without AI pronunciation scoring — Not Yet Assessed.`;
      }
    } else if (hist.trend === 'Improving' && hist.previousAverage !== null && hist.recentAverage !== null) {
      observation = `Improved from ${hist.previousAverage}% to ${hist.recentAverage}% across ${validScores.length} assessed tries.`;
    } else if (status === 'Needs Focus') {
      observation =
        latestAttempt.encouragementTip ||
        latestAttempt.feedback ||
        `Latest score ${latestAccuracy}% (best ${bestAccuracy}%). Benefit from slow model listening and syllable cueing.`;
    } else if (status === 'Practising') {
      observation =
        latestAttempt.encouragementTip ||
        `Developing steadiness (latest ${latestAccuracy}%, best ${bestAccuracy}%). Continue guided repetition.`;
    } else {
      observation = `Consistently clear pronunciation (latest ${latestAccuracy}%, best ${bestAccuracy}%).`;
    }

    const refMedia = supplemental?.referenceMediaByWord[wordKey];
    const referenceAudioUrl =
      refMedia?.referenceAudioUrl && refMedia.referenceAudioUrl.trim()
        ? refMedia.referenceAudioUrl.trim()
        : null;

    const latestRecorded = [...chronological]
      .reverse()
      .find((a) => Boolean(a.audioUrl && a.audioUrl.trim()));
    const studentAudioUrl = latestRecorded?.audioUrl?.trim() || null;

    // Priority: 0 = Needs Focus, 1 = Improving, 2 = Practising, 3 = Consistent, 4 = Not Yet Assessed
    let priorityRank = 4;
    if (status === 'Needs Focus') priorityRank = 0;
    else if (hist.trend === 'Improving') priorityRank = 1;
    else if (status === 'Practising') priorityRank = 2;
    else if (status === 'Consistent') priorityRank = 3;

    allWordExamples.push({
      targetWord: latestAttempt.targetWord.trim(),
      targetSoundOrPhoneme,
      status,
      latestAccuracy,
      bestAccuracy,
      totalAttempts: chronological.length,
      validAssessmentCount: validScores.length,
      observation,
      referenceAudioUrl,
      studentAudioUrl,
      recordedAttemptId: latestRecorded?.id ?? null,
      priorityRank,
    });
  }

  allWordExamples.sort((a, b) => {
    if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;
    if (b.validAssessmentCount !== a.validAssessmentCount) {
      return b.validAssessmentCount - a.validAssessmentCount;
    }
    return a.targetWord.localeCompare(b.targetWord);
  });

  const wordExamples: StudentWordExampleDto[] = allWordExamples
    .slice(0, 5)
    .map(({ priorityRank: _rank, ...rest }) => rest);

  // Section D: Word Position & Pronunciation Context (ONLY include categories with >= 1 recorded item)
  const positionBuckets: Record<
    'Initial Sound' | 'Middle Sound' | 'Final Sound',
    { validScores: number[]; recordedCount: number; examples: Set<string> }
  > = {
    'Initial Sound': { validScores: [], recordedCount: 0, examples: new Set() },
    'Middle Sound': { validScores: [], recordedCount: 0, examples: new Set() },
    'Final Sound': { validScores: [], recordedCount: 0, examples: new Set() },
  };

  const contextBuckets: Record<
    'Sound in Isolation' | 'Sound in a Word' | 'Sound in a Short Phrase',
    { validScores: number[]; recordedCount: number; examples: Set<string> }
  > = {
    'Sound in Isolation': { validScores: [], recordedCount: 0, examples: new Set() },
    'Sound in a Word': { validScores: [], recordedCount: 0, examples: new Set() },
    'Sound in a Short Phrase': { validScores: [], recordedCount: 0, examples: new Set() },
  };

  for (const att of periodSyncedAttempts) {
    const word = att.targetWord.trim();
    const wordKey = normalizeWordKey(word);
    const valid = isValidAssessedAttempt(att);

    // Context classification
    const actType = (
      activityTypeById.get(att.activityId) ??
      supplemental?.referenceMediaByWord[wordKey]?.activityType ??
      ''
    ).toUpperCase();

    let ctxKey: 'Sound in Isolation' | 'Sound in a Word' | 'Sound in a Short Phrase';
    if (actType === 'PHONEME' || /^\/?[a-zθðʃʒŋɹɡ]{1,2}\/?$/i.test(word)) {
      ctxKey = 'Sound in Isolation';
    } else if (actType === 'SENTENCE' || /\s/.test(word)) {
      ctxKey = 'Sound in a Short Phrase';
    } else {
      ctxKey = 'Sound in a Word';
    }

    contextBuckets[ctxKey].recordedCount += 1;
    if (word) contextBuckets[ctxKey].examples.add(word);
    if (valid) {
      contextBuckets[ctxKey].validScores.push(roundOneDecimal(att.accuracyScore));
    }

    // Position classification (strictly when multi-phoneme sequence or phonemeLevelAccuracy is recorded)
    const phItems =
      valid && Array.isArray(att.phonemeLevelAccuracy)
        ? att.phonemeLevelAccuracy.filter(
            (p) =>
              normalizePhonemeToken(p.phoneme).length > 0 &&
              typeof p.accuracy === 'number' &&
              Number.isFinite(p.accuracy) &&
              p.accuracy >= 0 &&
              p.accuracy <= 100,
          )
        : [];

    if (valid && phItems.length >= 2) {
      positionBuckets['Initial Sound'].recordedCount += 1;
      positionBuckets['Initial Sound'].validScores.push(roundOneDecimal(phItems[0]!.accuracy as number));
      if (word) positionBuckets['Initial Sound'].examples.add(word);

      positionBuckets['Final Sound'].recordedCount += 1;
      positionBuckets['Final Sound'].validScores.push(
        roundOneDecimal(phItems[phItems.length - 1]!.accuracy as number),
      );
      if (word) positionBuckets['Final Sound'].examples.add(word);

      if (phItems.length >= 3) {
        const midScores = phItems
          .slice(1, phItems.length - 1)
          .map((p) => p.accuracy as number);
        const midAvg = roundOneDecimal(
          midScores.reduce((s, v) => s + v, 0) / midScores.length,
        );
        positionBuckets['Middle Sound'].recordedCount += 1;
        positionBuckets['Middle Sound'].validScores.push(midAvg);
        if (word) positionBuckets['Middle Sound'].examples.add(word);
      }
    } else {
      const seq =
        tokenizePhonemeSequence(att.targetPhonemes).length > 0
          ? tokenizePhonemeSequence(att.targetPhonemes)
          : (phonemesByWord.get(wordKey) ?? []);
      if (seq.length >= 2 && ctxKey === 'Sound in a Word') {
        positionBuckets['Initial Sound'].recordedCount += 1;
        if (word) positionBuckets['Initial Sound'].examples.add(word);
        positionBuckets['Final Sound'].recordedCount += 1;
        if (word) positionBuckets['Final Sound'].examples.add(word);
        if (seq.length >= 3) {
          positionBuckets['Middle Sound'].recordedCount += 1;
          if (word) positionBuckets['Middle Sound'].examples.add(word);
        }
      }
    }
  }

  const toPositionOrContextRows = (
    entries: Array<[string, { validScores: number[]; recordedCount: number; examples: Set<string> }]>,
  ): PositionOrContextRowDto[] =>
    entries
      .filter(([, bucket]) => bucket.recordedCount > 0)
      .map(([label, bucket]) => ({
        label,
        status: classifyPronunciationStatus(bucket.validScores),
        averageAccuracy:
          bucket.validScores.length > 0
            ? roundOneDecimal(
                bucket.validScores.reduce((s, v) => s + v, 0) / bucket.validScores.length,
              )
            : null,
        validAssessmentCount: bucket.validScores.length,
        recordedAttemptCount: bucket.recordedCount,
        exampleTargets: Array.from(bucket.examples).slice(0, 4),
      }));

  const wordPositions = toPositionOrContextRows(Object.entries(positionBuckets));
  const pronunciationContexts = toPositionOrContextRows(Object.entries(contextBuckets));

  // Section E: Pronunciation Improvement Trend
  const activityTitleMap = new Map(
    dataset.assignedActivities.map((a) => [a.id, a.title]),
  );
  const trendPoints = buildAccuracyTrend(periodSyncedAttempts, activityTitleMap);
  const overallHist = computeHistoricalTrend(trendPoints.map((p) => p.accuracyScore));

  const allEvaluatedSkills = [...patternGroups, ...phonemeSkills];
  const improvingPatterns = allEvaluatedSkills
    .filter((s) => s.trend === 'Improving')
    .map((s) => s.soundOrPattern);
  const consistentPatterns = allEvaluatedSkills
    .filter((s) => s.currentStatus === 'Consistent' && s.trend !== 'Needs Review')
    .map((s) => s.soundOrPattern);
  const limitedImprovementAreas = allEvaluatedSkills
    .filter(
      (s) =>
        s.validAssessmentCount >= 2 &&
        (s.currentStatus === 'Needs Focus' ||
          s.currentStatus === 'Practising' ||
          s.trend === 'Needs Review') &&
        s.trend !== 'Improving',
    )
    .map((s) => s.soundOrPattern);
  const insufficientDataAreas = allEvaluatedSkills
    .filter((s) => s.validAssessmentCount < 2)
    .map((s) => s.soundOrPattern);

  // Existing student goals (from student record + LessonPlan assignments)
  const matchedPlanGoals = (supplemental?.existingPlanGoals ?? [])
    .filter(
      (g) =>
        g.targetStudentIds.includes(dataset.student.id) ||
        (Boolean(dataset.student.classId) && g.targetClassIds.includes(dataset.student.classId)),
    )
    .map((g) => (g.goals ? `${g.title}: ${g.goals}` : g.title))
    .filter(Boolean);
  const existingLearningGoals = Array.from(
    new Set([...dataset.student.learningGoals, ...matchedPlanGoals]),
  );

  // Section A: Development Summary prose
  let developmentSummary: string;
  if (periodSyncedAttempts.length === 0) {
    developmentSummary = `${dataset.student.name} has no recorded pronunciation practice during ${dateRange.label}. Assign a starter listening-and-repeat activity to establish baseline pronunciation data.`;
  } else if (validAssessmentCount === 0) {
    developmentSummary = `${dataset.student.name} recorded ${periodSyncedAttempts.length} practice attempt(s) across ${activePracticeDays} active day(s), but Not Enough Assessment Data is available yet for AI pronunciation scoring. Conduct a short guided recording check-in in a quiet setting.`;
  } else {
    const focusList = [...phonemeSkills, ...patternGroups]
      .filter((s) => s.currentStatus === 'Needs Focus' || s.currentStatus === 'Practising')
      .slice(0, 2)
      .map((s) => s.soundOrPattern);
    const strengthList = [...patternGroups, ...phonemeSkills]
      .filter((s) => s.currentStatus === 'Consistent')
      .slice(0, 2)
      .map((s) => s.soundOrPattern);

    const parts: string[] = [
      `${dataset.student.name} completed ${validAssessmentCount} valid AI-assessed pronunciation attempt(s) across ${activePracticeDays} active practice day(s) with an overall accuracy of ${overallAccuracy}% (${overallStatus}).`,
    ];
    if (overallHist.hasOwnProperty('trend') && overallHist.trend === 'Improving' && overallHist.previousAverage !== null && overallHist.recentAverage !== null) {
      parts.push(`Recent scores improved from ${overallHist.previousAverage}% to ${overallHist.recentAverage}%.`);
    }
    if (strengthList.length > 0) {
      parts.push(`Demonstrates steady control in ${strengthList.join(' and ')}.`);
    }
    if (focusList.length > 0) {
      parts.push(`Current priority support area: ${focusList.join(' and ')}.`);
    }
    developmentSummary = parts.join(' ');
  }

  // Section F: Recommended Next Learning Steps
  const candidates = buildCandidateActivities(dataset.assignedActivities, supplemental);
  const usedActivityIds = new Set<string>();
  const recommendedNextSteps: StudentNextStepRecommendationDto[] = [];

  const prioritySkills = [...phonemeSkills, ...patternGroups].filter(
    (s) => s.currentStatus === 'Needs Focus' || s.currentStatus === 'Practising',
  );

  for (const skill of prioritySkills.slice(0, 2)) {
    const matchingPatternMeta = SOUND_PATTERNS.find((p) => p.label === skill.soundOrPattern);
    const recAct = matchRecommendedActivity({
      candidates,
      targetPhoneme: matchingPatternMeta ? null : skill.soundOrPattern,
      patternKey: matchingPatternMeta?.key ?? null,
      targetWords: skill.targetWords,
      usedActivityIds,
    });
    if (recAct) usedActivityIds.add(recAct.id);

    const wordsToSuggest =
      skill.targetWords.length > 0
        ? skill.targetWords.slice(0, 4)
        : (recAct?.targetWords.slice(0, 4) ?? []);

    recommendedNextSteps.push({
      id: `rec-stu-${recommendedNextSteps.length + 1}`,
      prioritySoundOrPattern: skill.soundOrPattern,
      reason:
        skill.currentStatus === 'Needs Focus'
          ? `Assessed average is ${skill.currentAccuracy}% across ${skill.validAssessmentCount} valid assessment(s), indicating consistent articulatory difficulty.`
          : `Currently at ${skill.currentAccuracy}% (${skill.currentStatus}); targeted repetition will help consolidate accuracy toward 80%+.`,
      suggestedTargetWords: wordsToSuggest,
      recommendedActivity: recAct,
      suggestedLearningObjective: `Practise ${skill.soundOrPattern} with slow audio modelling (0.85x) across ${wordsToSuggest.slice(0, 3).join(', ') || 'assigned target words'}.`,
      expectedProgressIndicator: `Achieve 75%-80%+ AI pronunciation accuracy on ${skill.soundOrPattern} across at least 3 valid attempts.`,
    });
  }

  if (recommendedNextSteps.length === 0) {
    if (validAssessmentCount === 0) {
      const starterAct = candidates[0] ?? null;
      recommendedNextSteps.push({
        id: 'rec-stu-baseline',
        prioritySoundOrPattern: 'Baseline Guided Pronunciation Check',
        reason:
          periodSyncedAttempts.length > 0
            ? `${periodSyncedAttempts.length} practice recording(s) logged without a valid AI assessment score yet.`
            : 'No pronunciation assessments have been recorded in this reporting period.',
        suggestedTargetWords: starterAct?.targetWords.slice(0, 4) ?? [],
        recommendedActivity: starterAct,
        suggestedLearningObjective:
          existingLearningGoals[0] ||
          'Complete 3 guided single-word recordings in a quiet environment after listening to the model audio.',
        expectedProgressIndicator:
          'Record at least 3 valid AI-assessed pronunciation attempts to establish baseline phoneme accuracy.',
      });
    } else {
      const nextAct = candidates[0] ?? null;
      recommendedNextSteps.push({
        id: 'rec-stu-consolidate',
        prioritySoundOrPattern:
          consistentPatterns[0] ?? 'Connected Word & Short-Phrase Generalisation',
        reason: `Overall pronunciation accuracy is strong (${overallAccuracy}% — Consistent). Ready to generalise clear articulation to new words or short phrases.`,
        suggestedTargetWords: nextAct?.targetWords.slice(0, 4) ?? wordExamples.map((w) => w.targetWord).slice(0, 4),
        recommendedActivity: nextAct,
        suggestedLearningObjective:
          existingLearningGoals[0] ||
          'Maintain clear onset and final consonant articulation across unfamiliar words or short phrases.',
        expectedProgressIndicator:
          'Sustain 80%+ pronunciation accuracy across 3 consecutive new target items.',
      });
    }
  }

  const savedNotes = dataset.student.teacherNotes.trim();
  const remarks =
    typeof teacherRemarksOverride === 'string' ? teacherRemarksOverride : savedNotes;

  return {
    reportType: 'individual',
    generatedAt: generatedAt.toISOString(),
    institutionName,
    dateRange: {
      preset: dateRange.preset,
      startIso: dateRange.startIso,
      endIso: dateRange.endIso,
      label: dateRange.label,
    },
    capabilities,
    studentSummary: {
      studentUuid: dataset.student.id,
      studentCode: dataset.student.studentId,
      studentName: dataset.student.name,
      classId: dataset.classroom?.id ?? dataset.student.classId,
      className: dataset.classroom?.name ?? 'Unassigned',
      classCode: dataset.classroom?.classCode ?? '',
      teacherName: dataset.teacher?.name ?? null,
      learningLevel: resolveLearningLevel(dataset.student, dataset.assignedActivities),
      reportingPeriodLabel: dateRange.label,
      totalPracticeAttempts: periodSyncedAttempts.length,
      validAssessmentCount,
      unassessedOrInconclusiveAttempts,
      assignedActivities: activityCompletion.totalAssigned,
      completedActivities: activityCompletion.completed,
      activitiesInProgress: activityCompletion.inProgress,
      completionRatePct: activityCompletion.completionRatePct,
      activePracticeDays,
      practiceDurationSeconds: duration.totalSeconds,
      practiceDurationAvailable: duration.available,
      overallAccuracy,
      overallStatus,
      developmentSummary,
      existingLearningGoals,
    },
    skillAnalysis: {
      patternGroups,
      phonemeSkills,
    },
    wordExamples,
    positionAndContext: {
      wordPositions,
      pronunciationContexts,
    },
    improvementTrend: {
      points: trendPoints,
      hasEnoughDataForComparison: trendPoints.length >= 2,
      earlierPeriodAverage: overallHist.previousAverage,
      recentPeriodAverage: overallHist.recentAverage,
      overallTrend: overallHist.trend,
      improvingPatterns: Array.from(new Set(improvingPatterns)).slice(0, 6),
      consistentPatterns: Array.from(new Set(consistentPatterns)).slice(0, 6),
      limitedImprovementAreas: Array.from(new Set(limitedImprovementAreas)).slice(0, 6),
      insufficientDataAreas: Array.from(new Set(insufficientDataAreas)).slice(0, 6),
    },
    recommendedNextSteps,
    teacherRemarks: {
      savedTeacherNotes: savedNotes,
      remarks,
    },
  };
}

// ============================================================
// CLASS LEARNING PROGRESS REPORT BUILDER
// ============================================================

export function buildClassProgressReport(params: {
  classInfo: {
    classId: string;
    classCode: string;
    className: string;
    teacherName: string;
  };
  studentDatasets: ReadonlyArray<StudentProgressDataset>;
  dateRange: DateRangeFilter;
  supplemental?: ReportSupplementalData;
  teacherRemarks?: string;
  plannedActions?: string;
  generatedAt?: Date;
  institutionName?: string;
}): ClassProgressReportDto {
  const {
    classInfo,
    studentDatasets,
    dateRange,
    supplemental,
    teacherRemarks = '',
    plannedActions = '',
    generatedAt = new Date(),
    institutionName = DEFAULT_INSTITUTION_NAME,
  } = params;

  const capabilities: ReportCapabilitiesDto = supplemental?.capabilities ?? {
    lessonPlansAvailable: false,
    lessonActivitiesAvailable: false,
  };

  let studentsWithRecordedPractice = 0;
  let studentsWithValidAssessments = 0;
  let totalPracticeAttempts = 0;
  let validAssessmentCount = 0;
  let validAccuracySum = 0;
  let assignedActivitiesTotal = 0;
  let completedActivitiesTotal = 0;
  let hasAnyDuration = false;
  let totalDurationSeconds = 0;

  // Per-pattern aggregation across students
  const patternBuckets = new Map<
    SoundPatternKey,
    {
      consistentCount: number;
      practisingCount: number;
      needsFocusCount: number;
      notYetAssessedCount: number;
      studentAverages: number[];
      improvingStudentGains: Array<{ earlier: number; recent: number; gain: number }>;
      sampleWords: Set<string>;
      strugglingStudentCount: number;
      strugglingScores: number[];
    }
  >();

  for (const meta of SOUND_PATTERNS) {
    patternBuckets.set(meta.key, {
      consistentCount: 0,
      practisingCount: 0,
      needsFocusCount: 0,
      notYetAssessedCount: 0,
      studentAverages: [],
      improvingStudentGains: [],
      sampleWords: new Set(),
      strugglingStudentCount: 0,
      strugglingScores: [],
    });
  }

  // Per-phoneme difficulties across students
  const phonemeClassBuckets = new Map<
    string,
    {
      display: string;
      strugglingStudents: Set<string>;
      strugglingScores: number[];
      strongStudents: Set<string>;
      strongScores: number[];
      words: Set<string>;
    }
  >();

  const attentionRows: ClassAttentionStudentRowDto[] = [];
  const allAssignedActivities: RawAssignedActivity[] = [];

  for (const ds of studentDatasets) {
    allAssignedActivities.push(...ds.assignedActivities);
    const allSynced = ds.attempts.filter((a) => a.isSynced);
    const periodSynced = allSynced.filter((a) => isWithinDateRange(a.attemptedAt, dateRange));
    const validPeriod = periodSynced.filter(isValidAssessedAttempt);

    if (periodSynced.length > 0) {
      studentsWithRecordedPractice += 1;
    }
    if (validPeriod.length > 0) {
      studentsWithValidAssessments += 1;
    }

    totalPracticeAttempts += periodSynced.length;
    validAssessmentCount += validPeriod.length;
    validAccuracySum += validPeriod.reduce((s, a) => s + a.accuracyScore, 0);

    const completion = buildActivityCompletionOverview({
      assignedActivities: ds.assignedActivities,
      progressRecords: ds.progressRecords,
      allSyncedAttempts: allSynced,
      periodAttempts: periodSynced,
    });
    assignedActivitiesTotal += completion.totalAssigned;
    completedActivitiesTotal += completion.completed;

    const dur = computePracticeDuration(periodSynced);
    if (dur.available && dur.totalSeconds !== null) {
      hasAnyDuration = true;
      totalDurationSeconds += dur.totalSeconds;
    }

    const phonemesByWord = buildPhonemeLookupByWord(ds.assignedActivities, supplemental);
    const stuPatterns = accumulateStudentPatterns(periodSynced, ds.assignedActivities, phonemesByWord);
    const stuPhonemes = accumulateStudentPhonemes(periodSynced, ds.assignedActivities, phonemesByWord);

    let worstAssessedArea: { label: string; avg: number; status: ReportPronunciationStatus; words: string[] } | null = null;

    for (const meta of SOUND_PATTERNS) {
      const pAcc = stuPatterns.get(meta.key)!;
      const clsBucket = patternBuckets.get(meta.key)!;
      for (const w of pAcc.words) clsBucket.sampleWords.add(w);

      const scores = pAcc.validEntries.map((e) => e.score);
      const status = classifyPronunciationStatus(scores);
      if (status === 'Consistent') clsBucket.consistentCount += 1;
      else if (status === 'Practising') clsBucket.practisingCount += 1;
      else if (status === 'Needs Focus') clsBucket.needsFocusCount += 1;
      else clsBucket.notYetAssessedCount += 1;

      if (scores.length > 0) {
        const avg = roundOneDecimal(scores.reduce((s, v) => s + v, 0) / scores.length);
        clsBucket.studentAverages.push(avg);
        if (status === 'Needs Focus' || (status === 'Practising' && avg < 70)) {
          clsBucket.strugglingStudentCount += 1;
          clsBucket.strugglingScores.push(avg);
        }
        if (
          (status === 'Needs Focus' || (status === 'Practising' && avg < 70)) &&
          (!worstAssessedArea || avg < worstAssessedArea.avg)
        ) {
          worstAssessedArea = {
            label: meta.label,
            avg,
            status,
            words: Array.from(pAcc.words).slice(0, 3),
          };
        }
      }

      const hist = computeHistoricalTrend(scores);
      if (
        hist.trend === 'Improving' &&
        hist.previousAverage !== null &&
        hist.recentAverage !== null &&
        hist.delta !== null
      ) {
        clsBucket.improvingStudentGains.push({
          earlier: hist.previousAverage,
          recent: hist.recentAverage,
          gain: hist.delta,
        });
      }
    }

    for (const [normSym, phAcc] of stuPhonemes.entries()) {
      const scores = phAcc.validEntries.map((e) => e.score);
      if (scores.length === 0) continue;
      const avg = roundOneDecimal(scores.reduce((s, v) => s + v, 0) / scores.length);
      const status = classifyPronunciationStatus(scores);

      let bucket = phonemeClassBuckets.get(normSym);
      if (!bucket) {
        bucket = {
          display: phAcc.displaySymbol,
          strugglingStudents: new Set(),
          strugglingScores: [],
          strongStudents: new Set(),
          strongScores: [],
          words: new Set(),
        };
        phonemeClassBuckets.set(normSym, bucket);
      }
      for (const w of phAcc.words) bucket.words.add(w);

      if (status === 'Needs Focus' || (status === 'Practising' && avg < 70)) {
        bucket.strugglingStudents.add(ds.student.id);
        bucket.strugglingScores.push(avg);
        if (!worstAssessedArea || avg < worstAssessedArea.avg) {
          worstAssessedArea = {
            label: `${phAcc.displaySymbol} (${phAcc.categoryLabel})`,
            avg,
            status,
            words: Array.from(phAcc.words).slice(0, 3),
          };
        }
      } else if (status === 'Consistent') {
        bucket.strongStudents.add(ds.student.id);
        bucket.strongScores.push(avg);
      }
    }

    // Section E check: Students requiring additional attention (NEVER ranked by score; strictly alphabetical)
    // Refinement #1: Students with 0 valid AI assessments keep currentStatus = 'Not Yet Assessed' (never 'Needs Focus')
    const overallScores = validPeriod.map((a) => a.accuracyScore);
    const overallStuStatus = classifyPronunciationStatus(overallScores);
    const inconclusiveCount = periodSynced.filter(
      (a) => a.assessmentStatus === 'Inconclusive' || a.assessmentStatus === 'Failed',
    ).length;

    if (worstAssessedArea) {
      const wordHint =
        worstAssessedArea.words.length > 0
          ? ` using ${worstAssessedArea.words.join(', ')}`
          : '';
      attentionRows.push({
        studentUuid: ds.student.id,
        studentCode: ds.student.studentId,
        studentName: ds.student.name,
        areaRequiringAttention: worstAssessedArea.label,
        currentStatus: worstAssessedArea.status,
        suggestedFocus: `Guided slow-model repetition on ${worstAssessedArea.label}${wordHint}`,
        practiceContextNote:
          inconclusiveCount > 0
            ? `${inconclusiveCount} additional inconclusive/failed recording(s) excluded from score`
            : null,
      });
    } else if (overallStuStatus === 'Needs Focus') {
      attentionRows.push({
        studentUuid: ds.student.id,
        studentCode: ds.student.studentId,
        studentName: ds.student.name,
        areaRequiringAttention: 'General Word Pronunciation',
        currentStatus: 'Needs Focus',
        suggestedFocus: 'Short 1-to-1 listening and single-word imitation sessions',
        practiceContextNote: null,
      });
    } else if (validPeriod.length === 0 && inconclusiveCount >= 2) {
      // Strictly preserves 'Not Yet Assessed' status per Refinement #1
      attentionRows.push({
        studentUuid: ds.student.id,
        studentCode: ds.student.studentId,
        studentName: ds.student.name,
        areaRequiringAttention: 'Audio Capture / Unassessed Tries',
        currentStatus: 'Not Yet Assessed',
        suggestedFocus: 'Assist with quiet environment and tablet microphone distance',
        practiceContextNote: `${inconclusiveCount} inconclusive/failed recording(s); 0 valid AI scores`,
      });
    }
  }

  // Sort Section E strictly alphabetically by student name (NEVER rank students against each other)
  attentionRows.sort((a, b) => a.studentName.localeCompare(b.studentName));

  // Section B: Class Pronunciation Overview
  const pronunciationOverview: ClassSoundPatternSummaryDto[] = SOUND_PATTERNS.map((meta) => {
    const b = patternBuckets.get(meta.key)!;
    const classAverageAccuracy =
      b.studentAverages.length > 0
        ? roundOneDecimal(
            b.studentAverages.reduce((s, v) => s + v, 0) / b.studentAverages.length,
          )
        : null;
    return {
      patternKey: meta.key,
      patternLabel: meta.label,
      description: meta.description,
      consistentCount: b.consistentCount,
      practisingCount: b.practisingCount,
      needsFocusCount: b.needsFocusCount,
      notYetAssessedCount: b.notYetAssessedCount,
      totalStudents: studentDatasets.length,
      classAverageAccuracy,
      sampleTargetWords: Array.from(b.sampleWords).slice(0, 5),
    };
  });

  // Section C: Strengths and Improvements (strictly backed by actual historical assessments)
  const strongPatterns: ClassStrengthPatternItemDto[] = pronunciationOverview
    .filter((p) => p.classAverageAccuracy !== null && p.classAverageAccuracy >= 80)
    .map((p) => ({
      subject: p.patternLabel,
      averageAccuracy: p.classAverageAccuracy as number,
      studentCount: p.consistentCount,
      sampleWords: p.sampleTargetWords.slice(0, 4),
    }))
    .sort((a, b) => b.averageAccuracy - a.averageAccuracy);

  const improvingPatterns: ClassImprovingPatternItemDto[] = [];
  for (const meta of SOUND_PATTERNS) {
    const gains = patternBuckets.get(meta.key)!.improvingStudentGains;
    if (gains.length === 0) continue;
    const earlierAverage = roundOneDecimal(
      gains.reduce((s, g) => s + g.earlier, 0) / gains.length,
    );
    const recentAverage = roundOneDecimal(
      gains.reduce((s, g) => s + g.recent, 0) / gains.length,
    );
    const averageGainPct = roundOneDecimal(
      gains.reduce((s, g) => s + g.gain, 0) / gains.length,
    );
    improvingPatterns.push({
      subject: meta.label,
      averageGainPct,
      earlierAverage,
      recentAverage,
      studentCount: gains.length,
    });
  }
  improvingPatterns.sort((a, b) => b.averageGainPct - a.averageGainPct);

  const progressHighlights: string[] = [];
  if (completedActivitiesTotal > 0) {
    progressHighlights.push(
      `${completedActivitiesTotal} assigned learning activit${completedActivitiesTotal === 1 ? 'y' : 'ies'} completed across the class during ${dateRange.label}.`,
    );
  }
  for (const imp of improvingPatterns.slice(0, 2)) {
    progressHighlights.push(
      `${imp.subject} improved by +${imp.averageGainPct}% (${imp.earlierAverage}% to ${imp.recentAverage}%) across ${imp.studentCount} student(s) with historical assessments.`,
    );
  }
  for (const str of strongPatterns.slice(0, 2)) {
    progressHighlights.push(
      `${str.subject} is a class strength (${str.averageAccuracy}% average across assessed students).`,
    );
  }
  if (progressHighlights.length === 0) {
    progressHighlights.push(
      validAssessmentCount === 0
        ? 'Not Enough Assessment Data in this period to verify pronunciation gains yet.'
        : 'Baseline assessment data recorded; additional repeat assessments are needed to measure historical gains.',
    );
  }

  // Section D: Common Pronunciation Difficulties
  const commonDifficulties: ClassDifficultyItemDto[] = [];

  for (const bucket of phonemeClassBuckets.values()) {
    if (bucket.strugglingStudents.size === 0) continue;
    const avg = roundOneDecimal(
      bucket.strugglingScores.reduce((s, v) => s + v, 0) / bucket.strugglingScores.length,
    );
    commonDifficulties.push({
      soundOrPattern: `Phoneme ${bucket.display}`,
      affectedStudentCount: bucket.strugglingStudents.size,
      averageAccuracy: avg,
      targetWords: Array.from(bucket.words).slice(0, 4),
      difficultyNote: `${bucket.strugglingStudents.size} student(s) scored below consistent threshold (avg ${avg}%).`,
    });
  }

  for (const meta of SOUND_PATTERNS) {
    const b = patternBuckets.get(meta.key)!;
    if (b.strugglingStudentCount === 0) continue;
    const avg = roundOneDecimal(
      b.strugglingScores.reduce((s, v) => s + v, 0) / b.strugglingScores.length,
    );
    commonDifficulties.push({
      soundOrPattern: meta.label,
      affectedStudentCount: b.strugglingStudentCount,
      averageAccuracy: avg,
      targetWords: Array.from(b.sampleWords).slice(0, 4),
      difficultyNote: `${b.strugglingStudentCount} student(s) need guided support on ${meta.label.toLowerCase()} (avg ${avg}%).`,
    });
  }

  commonDifficulties.sort((a, b) => {
    if (b.affectedStudentCount !== a.affectedStudentCount) {
      return b.affectedStudentCount - a.affectedStudentCount;
    }
    return a.averageAccuracy - b.averageAccuracy;
  });

  const topDifficulties = commonDifficulties.slice(0, 6);

  // Section F: Teaching Recommendations & Next Steps
  const candidates = buildCandidateActivities(allAssignedActivities, supplemental);
  const usedActIds = new Set<string>();
  const recommendationItems: ClassTeachingRecommendationDto[] = [];

  for (const diff of topDifficulties.slice(0, 3)) {
    const patternMeta = SOUND_PATTERNS.find((p) => p.label === diff.soundOrPattern);
    const phonemeToken = diff.soundOrPattern.startsWith('Phoneme ')
      ? diff.soundOrPattern.replace(/^Phoneme\s+/i, '')
      : null;

    const recAct = matchRecommendedActivity({
      candidates,
      targetPhoneme: phonemeToken,
      patternKey: patternMeta?.key ?? null,
      targetWords: diff.targetWords,
      usedActivityIds: usedActIds,
    });
    if (recAct) usedActIds.add(recAct.id);

    const words =
      diff.targetWords.length > 0
        ? diff.targetWords
        : (recAct?.targetWords.slice(0, 4) ?? []);

    recommendationItems.push({
      id: `rec-cls-${recommendationItems.length + 1}`,
      priorityArea: diff.soundOrPattern,
      recommendation: `Schedule small-group listening and choral repetition targeting ${diff.soundOrPattern}.`,
      rationale: `${diff.affectedStudentCount} student(s) currently average ${diff.averageAccuracy}% on ${diff.soundOrPattern}.`,
      suggestedTargetWords: words,
      recommendedActivity: recAct,
      suggestedObjective: `Guide students to produce clear ${diff.soundOrPattern.toLowerCase()} in ${words.slice(0, 3).join(', ') || 'target vocabulary'} with visual mouth-shape cues.`,
    });
  }

  if (recommendationItems.length === 0) {
    const fallbackAct = candidates[0] ?? null;
    if (validAssessmentCount === 0) {
      recommendationItems.push({
        id: 'rec-cls-baseline',
        priorityArea: 'Class Baseline Pronunciation Recording',
        recommendation:
          'Conduct a short whole-class guided practice rotation so each child logs 2-3 assessed word recordings.',
        rationale:
          totalPracticeAttempts > 0
            ? `${totalPracticeAttempts} practice attempt(s) logged, but no valid AI pronunciation scores are on record for this period.`
            : 'No practice attempts have been recorded for this class during the selected period.',
        suggestedTargetWords: fallbackAct?.targetWords.slice(0, 4) ?? [],
        recommendedActivity: fallbackAct,
        suggestedObjective:
          'Establish baseline pronunciation accuracy across core single-word targets for all students in the class.',
      });
    } else {
      recommendationItems.push({
        id: 'rec-cls-extend',
        priorityArea: 'Phrase & Minimal-Pair Extension',
        recommendation:
          'Introduce contrast words or short two-word phrases to extend the class’s consistent single-word pronunciation.',
        rationale: `Class average accuracy is ${roundOneDecimal(validAccuracySum / validAssessmentCount)}% with no shared high-difficulty sound pattern.`,
        suggestedTargetWords: fallbackAct?.targetWords.slice(0, 4) ?? [],
        recommendedActivity: fallbackAct,
        suggestedObjective:
          'Maintain 80%+ pronunciation clarity while transitioning from familiar single words to new target vocabulary.',
      });
    }
  }

  const existingClassPlanGoals = Array.from(
    new Set(
      (supplemental?.existingPlanGoals ?? [])
        .filter((g) => g.targetClassIds.includes(classInfo.classId))
        .map((g) => (g.goals ? `${g.title}: ${g.goals}` : g.title))
        .filter(Boolean),
    ),
  );

  const averagePronunciationAccuracy =
    validAssessmentCount > 0
      ? roundOneDecimal(validAccuracySum / validAssessmentCount)
      : null;

  const completionRatePct =
    assignedActivitiesTotal > 0
      ? roundOneDecimal((completedActivitiesTotal / assignedActivitiesTotal) * 100)
      : null;

  return {
    reportType: 'class',
    generatedAt: generatedAt.toISOString(),
    institutionName,
    dateRange: {
      preset: dateRange.preset,
      startIso: dateRange.startIso,
      endIso: dateRange.endIso,
      label: dateRange.label,
    },
    capabilities,
    classSummary: {
      classId: classInfo.classId,
      classCode: classInfo.classCode,
      className: classInfo.className,
      teacherName: classInfo.teacherName,
      reportingPeriodLabel: dateRange.label,
      totalStudents: studentDatasets.length,
      studentsWithRecordedPractice,
      studentsWithValidAssessments,
      totalPracticeAttempts,
      validAssessmentCount,
      unassessedOrInconclusiveAttempts: totalPracticeAttempts - validAssessmentCount,
      averagePronunciationAccuracy,
      assignedActivitiesTotal,
      completedActivitiesTotal,
      activityCompletionAvailable: assignedActivitiesTotal > 0,
      completionRatePct,
      practiceDurationSeconds: hasAnyDuration ? totalDurationSeconds : null,
      practiceDurationAvailable: hasAnyDuration,
    },
    pronunciationOverview,
    strengthsAndImprovements: {
      strongPatterns,
      improvingPatterns,
      progressHighlights,
      hasHistoricalComparisonData: improvingPatterns.length > 0,
    },
    commonDifficulties: topDifficulties,
    studentsRequiringAttention: attentionRows,
    teachingRecommendations: {
      items: recommendationItems,
      existingClassPlanGoals,
      teacherRemarks,
      plannedActions,
    },
  };
}

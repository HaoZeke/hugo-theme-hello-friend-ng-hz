// FSRS-6 spaced-repetition scheduler (free spaced repetition scheduler, version 6).
// Matches ts-fsrs 6.0.1 DefaultScheduler({ version: "FSRS-6", enableFuzz: false }) with standard
// 21-parameter defaults, 90 % desired retention, and 1m / 10m learning and 10m relearning steps.

import { t, tn } from "../i18n.ts";

/** Rating chosen by the reader after seeing the answer. */
export const RATING = {
  Again: 1,
  Hard: 2,
  Good: 3,
  Easy: 4,
} as const;

export type Rating = (typeof RATING)[keyof typeof RATING];

/** All ratings in ascending order. */
export const RATINGS: readonly Rating[] = [RATING.Again, RATING.Hard, RATING.Good, RATING.Easy];

/** Lifecycle state of a card in FSRS-6. */
export const CARD_STATE = {
  New: 0,
  Learning: 1,
  Review: 2,
  Relearning: 3,
} as const;

export type CardState = (typeof CARD_STATE)[keyof typeof CARD_STATE];

/** Default 21 weights of FSRS-6. */
export const FSRS6_WEIGHTS: readonly number[] = Object.freeze([
  0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722, 0.1666, 0.796, 1.4835,
  0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425, 0.0912, 0.0658, 0.1542,
]);

const S_MIN = 0.001;
const S_MAX = 36_500;
const D_MIN = 1;
const D_MAX = 10;
const DESIRED_RETENTION = 0.9;
const MAXIMUM_INTERVAL = 36_500;
const GRADUATING_INTERVAL = 1;
const MINUTES_PER_DAY = 1440;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_DAY = 86_400;
const MS_PER_DAY = 86_400_000;

const LEARNING_STEPS_MINUTES = [1, 10] as const;
const RELEARNING_STEPS_MINUTES = [10] as const;

const DECAY = -(FSRS6_WEIGHTS[20] ?? 0.1542);
const FACTOR = roundTo(Math.exp(Math.pow(DECAY, -1) * Math.log(DESIRED_RETENTION)) - 1, 8);

/** Persisted FSRS-6 scheduling state of a flashcard. */
export interface FsrsCard {
  state: CardState;
  stability: number;
  difficulty: number;
  /** Current index inside the active learning or relearning step list. */
  learningStep: number;
  /** Whole scheduled days (0 for sub-day learning steps). */
  scheduledDays: number;
  /** Epoch milliseconds when the card is next due. */
  dueAt: number;
  /** Epoch milliseconds of the last review, or null for a new card. */
  lastReviewAt: number | null;
  reps: number;
  lapses: number;
}

/** Previewed outcome of one rating, before committing it. */
export interface FsrsOutcome {
  rating: Rating;
  card: FsrsCard;
  /** Exact interval in days (fractional for sub-day steps). */
  intervalDays: number;
}

interface MemoryState {
  stability: number;
  difficulty: number;
}

interface StepPlan {
  minutes: number;
  nextStep: number;
}

/** Creates a fresh FSRS-6 card due immediately at `now`. */
export function createCard(now = Date.now()): FsrsCard {
  return {
    state: CARD_STATE.New,
    stability: 0,
    difficulty: 0,
    learningStep: 0,
    scheduledDays: 0,
    dueAt: now,
    lastReviewAt: null,
    reps: 0,
    lapses: 0,
  };
}

/** Computes the exact outcome for all four ratings at `now`. */
export function previewCard(card: FsrsCard, now = Date.now()): Record<Rating, FsrsOutcome> {
  const elapsedDays =
    card.state === CARD_STATE.New ? 0 : Math.max(0, dateDiffInDays(card.lastReviewAt ?? card.dueAt, now));

  const memories: Record<Rating, MemoryState> = {
    [RATING.Again]: nextMemoryState(card, elapsedDays, RATING.Again),
    [RATING.Hard]: nextMemoryState(card, elapsedDays, RATING.Hard),
    [RATING.Good]: nextMemoryState(card, elapsedDays, RATING.Good),
    [RATING.Easy]: nextMemoryState(card, elapsedDays, RATING.Easy),
  };

  const steps = calculateLearningSteps(card.state, card.learningStep);
  const stepIntervals: Partial<Record<Rating, number>> = {};
  for (const grade of RATINGS) {
    const step = steps[grade];
    if (!step) continue;
    const minutes = Math.round(Math.max(0, step.minutes) * SECONDS_PER_MINUTE) / SECONDS_PER_MINUTE;
    if (minutes > 0) stepIntervals[grade] = minutes / MINUTES_PER_DAY;
  }

  const rawCandidates = RATINGS.map((grade) => {
    const stepInterval = stepIntervals[grade];
    if (stepInterval !== undefined) return stepInterval;
    return Math.max(modelNextInterval(memories[grade].stability), GRADUATING_INTERVAL);
  });

  const result = {} as Record<Rating, FsrsOutcome>;
  for (let index = 0; index < RATINGS.length; index += 1) {
    const grade = RATINGS[index] as Rating;
    const monotonic = calculateScheduleDay(rawCandidates.slice(0, index + 1), MAXIMUM_INTERVAL);
    const capped = Math.min(monotonic, MAXIMUM_INTERVAL);
    const stepInterval = stepIntervals[grade];
    const exactDays = stepInterval !== undefined ? stepInterval : capped;
    const step = stepInterval !== undefined ? steps[grade] : undefined;
    const isLearning = exactDays < GRADUATING_INTERVAL;
    const nextState: CardState = isLearning ? nextLearningState(card.state) : CARD_STATE.Review;
    const nextLearningStep = isLearning && step ? Math.max(0, step.nextStep) : 0;
    const isLapse = card.state === CARD_STATE.Review && grade === RATING.Again;
    const nextCard: FsrsCard = {
      state: nextState,
      stability: memories[grade].stability,
      difficulty: memories[grade].difficulty,
      learningStep: nextLearningStep,
      scheduledDays: Math.floor(Math.max(0, exactDays)),
      dueAt: new Date(now + exactDays * MS_PER_DAY).getTime(),
      lastReviewAt: now,
      reps: card.reps + 1,
      lapses: isLapse ? card.lapses + 1 : card.lapses,
    };
    result[grade] = { rating: grade, card: nextCard, intervalDays: exactDays };
  }
  return result;
}

/** Applies one rating to a card and returns the updated scheduling state. */
export function reviewCard(card: FsrsCard, rating: Rating, now = Date.now()): FsrsCard {
  return previewCard(card, now)[rating].card;
}

/** Human-readable short interval for rating buttons and announcements, such as "1 min", "6 min", or "4 days". */
export function formatInterval(days: number): string {
  if (!Number.isFinite(days) || days <= 0) return t("readerIntervalNow", "now");
  if (days < 1) {
    const minutes = Math.max(1, Math.round(days * MINUTES_PER_DAY));
    if (minutes < 60) return t("readerIntervalMinutes", "{minutes} min", { minutes });
    const hours = Math.round(minutes / 60);
    return tn("readerIntervalHours", hours, { one: "1 hour", other: "{count} hours" });
  }
  const wholeDays = Math.round(days);
  if (wholeDays < 30) return tn("readerIntervalDays", wholeDays, { one: "1 day", other: "{count} days" });
  if (wholeDays < 365) {
    const months = Math.round((wholeDays / 30) * 10) / 10;
    const text = Number.isInteger(months) ? String(months) : months.toFixed(1);
    return tn("readerIntervalMonths", months, { one: "1 month", other: "{count} months" }, { count: text });
  }
  const years = Math.round((wholeDays / 365) * 10) / 10;
  const text = Number.isInteger(years) ? String(years) : years.toFixed(1);
  return tn("readerIntervalYears", years, { one: "1 year", other: "{count} years" }, { count: text });
}

function nextMemoryState(card: FsrsCard, elapsedDays: number, grade: Rating): MemoryState {
  const w = FSRS6_WEIGHTS;
  const { stability: s, difficulty: d } = card;
  if (d === 0 && s === 0) {
    return {
      difficulty: clamp(initDifficulty(grade), D_MIN, D_MAX),
      stability: clamp(w[grade - 1] ?? S_MIN, S_MIN, S_MAX),
    };
  }
  const r = roundTo(Math.pow(1 + (FACTOR * elapsedDays) / s, DECAY), 8);
  let nextS: number;
  if (elapsedDays === 0) {
    const sinc = Math.pow(s, -(w[19] ?? 0)) * Math.exp((w[17] ?? 0) * (grade - 3 + (w[18] ?? 0)));
    const maskedSinc = grade >= RATING.Hard ? Math.max(sinc, 1) : sinc;
    nextS = roundTo(clamp(s * maskedSinc, S_MIN, S_MAX), 8);
  } else if (grade === RATING.Again) {
    const sAfterFail = roundTo(
      clamp(
        (w[11] ?? 0) *
          Math.pow(d, -(w[12] ?? 0)) *
          (Math.pow(s + 1, w[13] ?? 0) - 1) *
          Math.exp((1 - r) * (w[14] ?? 0)),
        S_MIN,
        S_MAX,
      ),
      8,
    );
    const nextSMin = s / Math.exp((w[17] ?? 0) * (w[18] ?? 0));
    nextS = clamp(roundTo(nextSMin, 8), S_MIN, sAfterFail);
  } else {
    const hardPenalty = grade === RATING.Hard ? (w[15] ?? 1) : 1;
    const easyBound = grade === RATING.Easy ? (w[16] ?? 1) : 1;
    nextS = roundTo(
      clamp(
        s *
          (1 +
            Math.exp(w[8] ?? 0) *
              (11 - d) *
              Math.pow(s, -(w[9] ?? 0)) *
              (Math.exp((1 - r) * (w[10] ?? 0)) - 1) *
              hardPenalty *
              easyBound),
        S_MIN,
        S_MAX,
      ),
      8,
    );
  }
  const deltaD = -(w[6] ?? 0) * (grade - 3);
  const d2 = d + roundTo((deltaD * (10 - d)) / 9, 8);
  const nextD = clamp(roundTo((w[7] ?? 0) * initDifficulty(RATING.Easy) + (1 - (w[7] ?? 0)) * d2, 8), D_MIN, D_MAX);
  return { stability: nextS, difficulty: nextD };
}

function initDifficulty(grade: Rating): number {
  const w = FSRS6_WEIGHTS;
  return roundTo((w[4] ?? 0) - Math.exp((grade - 1) * (w[5] ?? 0)) + 1, 8);
}

function modelNextInterval(stability: number): number {
  const raw = (stability / FACTOR) * (Math.pow(DESIRED_RETENTION, 1 / DECAY) - 1);
  return Math.max(Math.round(raw), 1);
}

function calculateLearningSteps(state: CardState, learningStep: number): Partial<Record<Rating, StepPlan>> {
  const steps: readonly number[] =
    state === CARD_STATE.Relearning || state === CARD_STATE.Review ? RELEARNING_STEPS_MINUTES : LEARNING_STEPS_MINUTES;
  if (steps.length === 0 || learningStep >= steps.length) return {};
  const current = steps[Math.max(0, learningStep)] ?? steps[0] ?? 0;
  if (state === CARD_STATE.Review) {
    return { [RATING.Again]: { minutes: current, nextStep: 0 } };
  }
  const first = steps[0] ?? 0;
  const second = steps.length > 1 ? steps[1] : undefined;
  const hard = second === undefined ? first * 1.5 : (first + second) / 2;
  const plan: Partial<Record<Rating, StepPlan>> = {
    [RATING.Again]: { minutes: first, nextStep: 0 },
    [RATING.Hard]: { minutes: hard, nextStep: learningStep },
  };
  const next = steps[learningStep + 1];
  if (next !== undefined) {
    const nextMinutes = learningStep === 0 && second !== undefined ? second : next;
    if (nextMinutes > 0) plan[RATING.Good] = { minutes: nextMinutes, nextStep: learningStep + 1 };
  }
  return plan;
}

function nextLearningState(state: CardState): CardState {
  if (state === CARD_STATE.New) return CARD_STATE.Learning;
  if (state === CARD_STATE.Review) return CARD_STATE.Relearning;
  return state;
}

function toSeconds(days: number): number {
  return Math.round(days * SECONDS_PER_DAY);
}

function calculateScheduleDay(candidates: readonly number[], maximumInterval: number): number {
  let scheduledDay: number | undefined;
  let subDay = candidates[0] ?? 0;
  for (let index = 0; index < candidates.length; index += 1) {
    const interval = candidates[index] ?? 0;
    if (interval >= 1) {
      scheduledDay = Math.min(scheduledDay === undefined ? interval : Math.max(interval, scheduledDay + 1), maximumInterval);
    } else if (scheduledDay === undefined && index > 0) {
      const raised = Math.max(interval, subDay);
      const prev = candidates[index - 1] ?? 0;
      subDay =
        subDay > 0 && toSeconds(interval) >= toSeconds(prev) && toSeconds(raised) === toSeconds(subDay)
          ? subDay + 1 / SECONDS_PER_DAY
          : raised;
    }
  }
  return scheduledDay ?? subDay;
}

function dateDiffInDays(lastMs: number, curMs: number): number {
  const last = new Date(lastMs);
  const cur = new Date(curMs);
  const utc1 = Date.UTC(last.getUTCFullYear(), last.getUTCMonth(), last.getUTCDate());
  const utc2 = Date.UTC(cur.getUTCFullYear(), cur.getUTCMonth(), cur.getUTCDate());
  return Math.floor((utc2 - utc1) / MS_PER_DAY);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function roundTo(value: number, decimals: number): number {
  const scale = Math.pow(10, decimals);
  return Math.round(value * scale) / scale;
}

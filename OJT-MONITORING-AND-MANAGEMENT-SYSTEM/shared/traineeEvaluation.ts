/** Evaluation Form for Practicum Trainees: the ICS form the HTE Supervisor fills in once the trainee finishes the Required Hours. */
import type { HteCriterion } from './hteEvaluation';

export interface TraineeSection {
  id: 'A' | 'B';
  title: string;
  criteria: HteCriterion[];
}

export const TRAINEE_RATING_MIN = 1;
export const TRAINEE_RATING_MAX = 5;
export const TRAINEE_DIVISION_MAX = 120;

export const TRAINEE_EVALUATION_SECTIONS: TraineeSection[] = [
  { id: 'A', title: 'Work Experience', criteria: [
    { id: 'A1', text: 'Knowledge at work (able to grasp as instructed)', weight: 10 },
    { id: 'A2', text: 'Quantity of work (can cope with additional workload)', weight: 10 },
    { id: 'A3', text: 'Quality of work (performs task efficiently)', weight: 10 },
    { id: 'A4', text: 'Attendance (follows assigned schedule)', weight: 10 },
    { id: 'A5', text: 'Punctuality (reports to work on time)', weight: 10 },
  ] },
  { id: 'B', title: 'Personality Traits', criteria: [
    { id: 'B1', text: 'Physical Appearance (well-groomed and appropriately dressed)', weight: 5 },
    { id: 'B2', text: 'Attitude towards work (shows enthusiasm and interest)', weight: 5 },
    { id: 'B3', text: 'Courtesy (observes establishment rules and regulations)', weight: 5 },
    { id: 'B4', text: 'Conduct (observes establishment rules and regulations)', weight: 5 },
    { id: 'B5', text: 'Perseverance/Industriousness (shows initiative)', weight: 5 },
    { id: 'B6', text: 'Drive and leadership (shows inquisitiveness and energy)', weight: 5 },
    { id: 'B7', text: 'Mental maturity (remains calm under pressure)', weight: 5 },
    { id: 'B8', text: 'Sociability (works harmoniously with others)', weight: 5 },
    { id: 'B9', text: 'Reliability (trusted to operate equipment independently)', weight: 5 },
    { id: 'B10', text: 'Employment traits (possesses traits needed for this work)', weight: 5 },
  ] },
];

export const TRAINEE_CRITERIA = TRAINEE_EVALUATION_SECTIONS.flatMap(section => section.criteria);

export type TraineeRatings = Record<string, number>;

/** True only when every criterion has a whole rating from 1 to 5 and nothing else is present. */
export function isValidTraineeRatings(value: unknown): value is TraineeRatings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entries = Object.entries(value as Record<string, unknown>);
  return entries.length === TRAINEE_CRITERIA.length && TRAINEE_CRITERIA.every(({ id }) => {
    const rating = (value as Record<string, unknown>)[id];
    return Number.isInteger(rating) && (rating as number) >= TRAINEE_RATING_MIN && (rating as number) <= TRAINEE_RATING_MAX;
  });
}

/** Points earned for one criterion: weight × rating / 5. */
export const traineePoints = (weight: number, rating: number) => (weight * rating) / TRAINEE_RATING_MAX;

/** Points out of 100: each criterion contributes weight × rating / 5. Missing ratings count as 0. */
export function scoreTraineeEvaluation(ratings: Partial<TraineeRatings>): number {
  const points = TRAINEE_CRITERIA.reduce((sum, { id, weight }) => sum + traineePoints(weight, ratings[id] ?? 0), 0);
  return Math.round(points * 100) / 100;
}

/** The new form stores its per-criterion points under ids A1..B10; legacy evaluations used five named dimensions. */
export const isTraineeFormScores = (rubric: unknown): rubric is Record<string, number> =>
  !!rubric && typeof rubric === 'object' && !Array.isArray(rubric)
  && TRAINEE_CRITERIA.every(({ id }) => typeof (rubric as Record<string, unknown>)[id] === 'number');

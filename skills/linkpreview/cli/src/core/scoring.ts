import type { Issue, ScoreBreakdown, ScoreCategory, ScoreSummary } from '../shared/types.js';
import { SCORE_DISCLAIMER, SCORE_LABELS, SEVERITY_POINTS } from './constants.js';

function gradeFor(score: number): string {
  if (score >= 95) return 'A+';
  if (score >= 90) return 'A';
  if (score >= 80) return 'B';
  if (score >= 70) return 'C';
  if (score >= 60) return 'D';
  return 'F';
}

/**
 * Four separate 0–100 scores. Each starts at 100 and loses the severity weight of every
 * scored issue in its category; scores never drop below zero. Unscored issues (privacy or
 * policy-blocked findings) are reported but do not affect the score.
 */
export function scoreIssues(issues: Issue[]): ScoreSummary {
  const build = (category: ScoreCategory): ScoreBreakdown => {
    const deductions = issues
      .filter((issue) => issue.scored && issue.category === category)
      .map((issue) => ({
        issueId: issue.id,
        title: issue.title,
        severity: issue.severity,
        points: SEVERITY_POINTS[issue.severity],
      }));
    const total = deductions.reduce((sum, deduction) => sum + deduction.points, 0);
    const score = Math.max(0, 100 - total);
    return {
      category,
      label: SCORE_LABELS[category],
      score,
      grade: gradeFor(score),
      deductions,
    };
  };

  return {
    seo: build('seo'),
    social: build('social'),
    icons: build('icons'),
    accessibility: build('accessibility'),
    disclaimer: SCORE_DISCLAIMER,
  };
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { SCORE_DISCLAIMER, SCORE_LABELS, SEVERITY_POINTS } from '../../src/core/constants.js';
import { scoreIssues } from '../../src/core/scoring.js';
import type { Issue, IssueCategory, Severity } from '../../src/shared/types.js';

let sequence = 0;

function issue(category: IssueCategory, severity: Severity, scored = true): Issue {
  sequence += 1;
  return {
    id: `issue-${sequence}`,
    category,
    severity,
    title: `${severity} ${category} finding`,
    explanation: 'Test explanation.',
    fix: 'Test fix.',
    scored,
  };
}

test('no issues means four perfect A+ scores and a disclaimer', () => {
  const scores = scoreIssues([]);
  assert.equal(scores.disclaimer, SCORE_DISCLAIMER);
  assert.match(scores.disclaimer, /not a prediction of search rankings/);
  for (const category of ['seo', 'social', 'icons', 'accessibility'] as const) {
    const breakdown = scores[category];
    assert.equal(breakdown.category, category);
    assert.equal(breakdown.label, SCORE_LABELS[category]);
    assert.equal(breakdown.score, 100);
    assert.equal(breakdown.grade, 'A+');
    assert.deepEqual(breakdown.deductions, []);
  }
});

test('each severity deducts its documented weight', () => {
  assert.deepEqual(SEVERITY_POINTS, { critical: 25, serious: 15, moderate: 8, minor: 3, info: 0 });
  const expected: Record<Severity, { score: number; grade: string }> = {
    critical: { score: 75, grade: 'C' },
    serious: { score: 85, grade: 'B' },
    moderate: { score: 92, grade: 'A' },
    minor: { score: 97, grade: 'A+' },
    info: { score: 100, grade: 'A+' },
  };
  for (const severity of Object.keys(expected) as Severity[]) {
    const finding = issue('seo', severity);
    const seo = scoreIssues([finding]).seo;
    assert.equal(seo.score, expected[severity].score, severity);
    assert.equal(seo.grade, expected[severity].grade, severity);
    assert.deepEqual(seo.deductions, [
      { issueId: finding.id, title: finding.title, severity, points: SEVERITY_POINTS[severity] },
    ]);
  }
});

test('grade thresholds sit exactly at 95, 90, 80, 70 and 60', () => {
  const cases: { severities: Severity[]; score: number; grade: string }[] = [
    { severities: [], score: 100, grade: 'A+' },
    { severities: ['minor'], score: 97, grade: 'A+' },
    { severities: ['minor', 'minor'], score: 94, grade: 'A' },
    { severities: ['moderate'], score: 92, grade: 'A' },
    { severities: ['moderate', 'minor'], score: 89, grade: 'B' },
    { severities: ['serious'], score: 85, grade: 'B' },
    { severities: ['serious', 'minor'], score: 82, grade: 'B' },
    { severities: ['moderate', 'minor', 'minor', 'minor', 'minor'], score: 80, grade: 'B' },
    { severities: ['moderate', 'moderate', 'minor', 'minor'], score: 78, grade: 'C' },
    { severities: ['critical'], score: 75, grade: 'C' },
    { severities: ['critical', 'minor'], score: 72, grade: 'C' },
    { severities: ['serious', 'serious'], score: 70, grade: 'C' },
    { severities: ['critical', 'minor', 'minor'], score: 69, grade: 'D' },
    { severities: ['critical', 'moderate'], score: 67, grade: 'D' },
    { severities: ['critical', 'moderate', 'minor', 'minor'], score: 61, grade: 'D' },
    { severities: ['critical', 'serious'], score: 60, grade: 'D' },
    { severities: ['critical', 'moderate', 'moderate'], score: 59, grade: 'F' },
    { severities: ['critical', 'critical', 'critical', 'critical'], score: 0, grade: 'F' },
  ];
  for (const { severities, score, grade } of cases) {
    const result = scoreIssues(severities.map((severity) => issue('seo', severity))).seo;
    assert.equal(result.score, score, severities.join('+') || 'none');
    assert.equal(result.grade, grade, `${severities.join('+') || 'none'} → ${score}`);
  }
});

test('categories are scored independently and unscored issues are ignored', () => {
  const seoMinor = issue('seo', 'minor');
  const socialSerious = issue('social', 'serious');
  const iconsModerate = issue('icons', 'moderate');
  const a11yCritical = issue('accessibility', 'critical');
  const scores = scoreIssues([
    seoMinor,
    socialSerious,
    iconsModerate,
    a11yCritical,
    issue('accessibility', 'serious', false),
    issue('privacy', 'critical', false),
    issue('performance', 'critical', false),
  ]);

  assert.equal(scores.seo.score, 97);
  assert.equal(scores.social.score, 85);
  assert.equal(scores.icons.score, 92);
  assert.equal(scores.accessibility.score, 75);
  assert.deepEqual(scores.accessibility.deductions.map((deduction) => deduction.issueId), [a11yCritical.id]);
  assert.deepEqual(scores.seo.deductions.map((deduction) => deduction.issueId), [seoMinor.id]);
  assert.deepEqual(scores.social.deductions.map((deduction) => deduction.issueId), [socialSerious.id]);
  assert.deepEqual(scores.icons.deductions.map((deduction) => deduction.issueId), [iconsModerate.id]);
});

test('deductions keep issue order and the score never drops below zero', () => {
  const first = issue('accessibility', 'moderate');
  const second = issue('accessibility', 'critical');
  const third = issue('accessibility', 'minor');
  const fourth = issue('accessibility', 'critical');
  const fifth = issue('accessibility', 'critical');
  const sixth = issue('accessibility', 'critical');
  const scored = scoreIssues([first, second, third, fourth, fifth, sixth]).accessibility;

  assert.equal(scored.score, 0);
  assert.equal(scored.grade, 'F');
  assert.deepEqual(scored.deductions.map((deduction) => deduction.issueId), [first, second, third, fourth, fifth, sixth].map((item) => item.id));
  assert.deepEqual(scored.deductions.map((deduction) => deduction.points), [8, 25, 3, 25, 25, 25]);
  const totalPoints = scored.deductions.reduce((sum, deduction) => sum + deduction.points, 0);
  assert.equal(totalPoints, 111);
});

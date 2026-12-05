import React from "react";
import { CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import type { ScoreItemResponse, SubmitAttemptResponse } from "@/lib/api/types";
import { StatusBadge } from "@/components/shell/StatusBadge";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";
import { AnimatedScoreGauge } from "./AnimatedScoreGauge";
import {
  formatEvaluationMode,
  formatFallbackReason,
  formatGradingSummaryMode,
} from "./summary-helpers";

export interface PostSubmissionResultsProps {
  result: SubmitAttemptResponse;
}

function itemStatusBadge(item: ScoreItemResponse) {
  const isPenaltyRule = item.max_points === 0 && item.awarded_points <= 0;
  if (item.awarded_points < 0) {
    return (
      <StatusBadge
        label="Penalty Applied"
        tone="crimson"
        icon={<AlertTriangle className="h-3 w-3" aria-hidden="true" />}
      />
    );
  }
  if (isPenaltyRule && item.passed) {
    return (
      <StatusBadge
        label="Penalty Avoided"
        tone="neutral"
        icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
      />
    );
  }
  if (item.passed) {
    return (
      <StatusBadge
        label="Passed"
        tone="neutral"
        icon={<CheckCircle2 className="h-3 w-3" aria-hidden="true" />}
      />
    );
  }
  return (
    <StatusBadge
      label="Missed"
      tone="amber"
      icon={<XCircle className="h-3 w-3" aria-hidden="true" />}
    />
  );
}

export function PostSubmissionResults({ result }: PostSubmissionResultsProps) {
  return (
    <div className="space-y-6">
      <section
        aria-label="Final assessment scorecard"
        className="cv-card cv-animate-enter space-y-6 p-6 sm:p-7"
      >
        <div className="flex flex-col gap-5 border-b border-[var(--cv-border)] pb-6 md:flex-row md:items-center md:justify-between">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
            <AnimatedScoreGauge
              score={result.total_score}
              maxScore={result.max_total_score}
            />
            <div className="space-y-1.5">
              <p className="cv-section-label">
                Final Submitted Evaluation (Version {result.assessment_version})
              </p>
              <h2 className="text-2xl font-medium tracking-[-0.02em] text-[var(--cv-ink-primary)] tabular-nums sm:text-3xl">
                Total Score: {result.total_score} / {result.max_total_score}
              </h2>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-xs text-[var(--cv-ink-tertiary)] tabular-nums">
                <span>Submitted: {formatUtcTimestamp(result.submitted_at)}</span>
                <span>Scored: {formatUtcTimestamp(result.scored_at)}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {result.skill_scores.map((skill) => {
            const skillPct =
              skill.max_score > 0
                ? Math.max(0, Math.min(100, (skill.score / skill.max_score) * 100))
                : 0;
            return (
              <div key={skill.skill_id} className="cv-panel space-y-2.5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-tertiary)]">
                    {skill.skill_id}
                  </span>
                  <span className="font-mono text-xs font-semibold text-[var(--cv-ink-primary)] tabular-nums">
                    {skill.score} / {skill.max_score} pts
                  </span>
                </div>
                <p className="text-xs font-medium text-[var(--cv-ink-secondary)]">
                  {skill.skill_name}
                </p>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--cv-surface-muted)]">
                  <div
                    className="h-full rounded-full bg-[var(--cv-accent-ink)] transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                    style={{ width: `${skillPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        <dl className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="cv-panel p-3.5">
            <dt className="text-[var(--cv-ink-tertiary)]">Grading Summary Mode</dt>
            <dd className="mt-1 font-medium text-[var(--cv-ink-primary)]">
              {formatGradingSummaryMode(result.grading_summary_mode)}
            </dd>
          </div>
          <div className="cv-panel p-3.5">
            <dt className="text-[var(--cv-ink-tertiary)]">LLM Tone Points Awarded</dt>
            <dd className="mt-1 font-mono text-sm font-medium text-[var(--cv-ink-primary)] tabular-nums">
              {result.llm_points_awarded}
            </dd>
          </div>
          <div className="cv-panel p-3.5">
            <dt className="text-[var(--cv-ink-tertiary)]">Fallback Tone Points</dt>
            <dd className="mt-1 font-mono text-sm font-medium text-[var(--cv-ink-primary)] tabular-nums">
              {result.fallback_points_awarded}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-label="Skill score breakdowns" className="space-y-5">
        {result.skill_scores.map((skill, idx) => {
          const isClamped = skill.raw_score !== skill.score;
          return (
            <div
              key={skill.skill_id}
              className="cv-card cv-stagger-item overflow-hidden"
              style={{ "--cv-stagger-idx": Math.min(idx, 7) } as React.CSSProperties}
            >
              <div className="flex flex-col gap-2 border-b border-[var(--cv-border)] bg-[color-mix(in_srgb,var(--cv-surface-elevated)_90%,var(--cv-surface-paper))] px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                <div>
                  <span className="cv-section-label">{skill.skill_id}</span>
                  <h3 className="mt-0.5 text-base font-medium text-[var(--cv-ink-primary)]">
                    {skill.skill_name}
                  </h3>
                </div>
                <div className="space-y-0.5 text-left font-mono text-xs tabular-nums sm:text-right">
                  <p className="text-sm font-semibold text-[var(--cv-ink-primary)]">
                    {skill.score} / {skill.max_score} pts
                  </p>
                  {isClamped ? (
                    <p className="text-[var(--cv-amber-ink)]">
                      Raw score: {skill.raw_score} (clamped to {skill.score})
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="p-4 sm:p-6">
                <div className="overflow-x-auto rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead className="border-b border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[11px] uppercase tracking-[0.06em] text-[var(--cv-ink-tertiary)]">
                      <tr>
                        <th className="px-3.5 py-2.5 font-semibold">Criterion</th>
                        <th className="px-3.5 py-2.5 font-semibold">Outcome</th>
                        <th className="px-3.5 py-2.5 font-semibold">Points</th>
                        <th className="px-3.5 py-2.5 font-semibold">Rule</th>
                        <th className="px-3.5 py-2.5 font-semibold">Feedback</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--cv-border)]">
                      {skill.items.map((item) => (
                        <tr
                          key={item.criterion_id}
                          className="transition-colors hover:bg-[var(--cv-surface-subtle)]"
                        >
                          <td className="px-3.5 py-3 align-top font-mono font-medium text-[var(--cv-ink-primary)] tabular-nums">
                            {item.criterion_id}
                          </td>
                          <td className="px-3.5 py-3 align-top">
                            {itemStatusBadge(item)}
                          </td>
                          <td
                            className={`px-3.5 py-3 align-top font-mono tabular-nums ${
                              item.awarded_points < 0
                                ? "font-semibold text-[var(--cv-critical-fg)]"
                                : "text-[var(--cv-ink-primary)]"
                            }`}
                          >
                            {item.awarded_points} / {item.max_points}
                          </td>
                          <td className="px-3.5 py-3 align-top font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
                            {item.evaluation_rule}
                          </td>
                          <td className="px-3.5 py-3 align-top leading-relaxed text-[var(--cv-ink-secondary)]">
                            {item.explanation}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <section
        aria-label="Communication tone provenance"
        className="cv-card overflow-hidden"
      >
        <div className="border-b border-[var(--cv-border)] bg-[color-mix(in_srgb,var(--cv-surface-elevated)_90%,var(--cv-surface-paper))] px-5 py-4 sm:px-6">
          <p className="cv-section-label">Skill 3 Provenance</p>
          <h3 className="mt-0.5 text-base font-medium text-[var(--cv-ink-primary)]">
            Stakeholder Communication Tone Evaluation Provenance
          </h3>
        </div>

        <div className="p-4 sm:p-6">
          <div className="overflow-x-auto rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]">
            <table className="w-full border-collapse text-left text-xs">
              <thead className="border-b border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] text-[11px] uppercase tracking-[0.06em] text-[var(--cv-ink-tertiary)]">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">Thread</th>
                  <th className="px-3.5 py-2.5 font-semibold">Criterion</th>
                  <th className="px-3.5 py-2.5 font-semibold">Mode</th>
                  <th className="px-3.5 py-2.5 font-semibold">Points</th>
                  <th className="px-3.5 py-2.5 font-semibold">LLM Attempted</th>
                  <th className="px-3.5 py-2.5 font-semibold">Fallback</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--cv-border)]">
                {result.tone_provenance.map((prov) => (
                  <tr
                    key={prov.thread_id}
                    className="transition-colors hover:bg-[var(--cv-surface-subtle)]"
                  >
                    <td className="px-3.5 py-3 font-mono font-medium text-[var(--cv-ink-primary)]">
                      {prov.thread_id}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[var(--cv-ink-secondary)]">
                      {prov.criterion_id}
                    </td>
                    <td className="px-3.5 py-3 text-[var(--cv-ink-primary)]">
                      {formatEvaluationMode(prov.evaluation_mode)}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                      {prov.awarded_points} / {prov.max_points}
                    </td>
                    <td className="px-3.5 py-3 text-[var(--cv-ink-secondary)]">
                      {prov.llm_attempted ? "Yes" : "No"}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-[11px] text-[var(--cv-ink-secondary)]">
                      {prov.fallback_triggered
                        ? formatFallbackReason(prov.fallback_reason)
                        : "none"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </div>
  );
}

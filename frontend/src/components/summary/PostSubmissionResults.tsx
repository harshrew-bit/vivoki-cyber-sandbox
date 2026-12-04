import React from "react";
import { CheckCircle2, AlertTriangle, XCircle } from "lucide-react";
import type { ScoreItemResponse, SubmitAttemptResponse } from "@/lib/api/types";
import { StatusBadge } from "@/components/shell/StatusBadge";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";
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
        icon={<AlertTriangle className="h-3 w-3" />}
      />
    );
  }
  if (isPenaltyRule && item.passed) {
    return (
      <StatusBadge
        label="Penalty Avoided"
        tone="neutral"
        icon={<CheckCircle2 className="h-3 w-3" />}
      />
    );
  }
  if (item.passed) {
    return (
      <StatusBadge
        label="Passed"
        tone="neutral"
        icon={<CheckCircle2 className="h-3 w-3" />}
      />
    );
  }
  return (
    <StatusBadge
      label="Missed"
      tone="amber"
      icon={<XCircle className="h-3 w-3" />}
    />
  );
}

export function PostSubmissionResults({ result }: PostSubmissionResultsProps) {
  return (
    <div className="space-y-6">
      <section
        aria-label="Final assessment scorecard"
        className="space-y-5 rounded-[var(--cv-radius-md)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
      >
        <div className="flex flex-col gap-4 border-b border-[var(--cv-border)] pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
              Final Submitted Evaluation (Version {result.assessment_version})
            </p>
            <h2 className="mt-1 text-2xl font-medium tracking-tight text-[var(--cv-ink-primary)] tabular-nums">
              Total Score: {result.total_score} / {result.max_total_score}
            </h2>
          </div>

          <div className="space-y-1 text-left font-mono text-xs text-[var(--cv-ink-secondary)] tabular-nums sm:text-right">
            <p>Submitted: {formatUtcTimestamp(result.submitted_at)}</p>
            <p>Scored: {formatUtcTimestamp(result.scored_at)}</p>
          </div>
        </div>

        <dl className="grid gap-3 text-xs sm:grid-cols-3">
          <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-3">
            <dt className="text-[var(--cv-ink-muted)]">Grading Summary Mode</dt>
            <dd className="mt-1 font-medium text-[var(--cv-ink-primary)]">
              {formatGradingSummaryMode(result.grading_summary_mode)}
            </dd>
          </div>
          <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-3">
            <dt className="text-[var(--cv-ink-muted)]">LLM Tone Points Awarded</dt>
            <dd className="mt-1 font-mono font-medium text-[var(--cv-ink-primary)] tabular-nums">
              {result.llm_points_awarded}
            </dd>
          </div>
          <div className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-3">
            <dt className="text-[var(--cv-ink-muted)]">Fallback Tone Points</dt>
            <dd className="mt-1 font-mono font-medium text-[var(--cv-ink-primary)] tabular-nums">
              {result.fallback_points_awarded}
            </dd>
          </div>
        </dl>
      </section>

      <section aria-label="Skill score breakdowns" className="space-y-5">
        {result.skill_scores.map((skill) => {
          const isClamped = skill.raw_score !== skill.score;
          return (
            <div
              key={skill.skill_id}
              className="space-y-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
            >
              <div className="flex flex-col gap-2 border-b border-[var(--cv-border)] pb-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <span className="font-mono text-xs text-[var(--cv-ink-muted)]">
                    {skill.skill_id}
                  </span>
                  <h3 className="text-base font-medium text-[var(--cv-ink-primary)]">
                    {skill.skill_name}
                  </h3>
                </div>
                <div className="space-y-0.5 text-left font-mono text-xs tabular-nums sm:text-right">
                  <p className="text-sm font-medium text-[var(--cv-ink-primary)]">
                    {skill.score} / {skill.max_score} pts
                  </p>
                  {isClamped ? (
                    <p className="text-[var(--cv-amber-ink)]">
                      Raw score: {skill.raw_score} (clamped to {skill.score})
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="overflow-x-auto rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="border-b border-[var(--cv-border)] bg-[var(--cv-surface-muted)] text-[var(--cv-ink-primary)]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Criterion</th>
                      <th className="px-3 py-2 font-semibold">Outcome</th>
                      <th className="px-3 py-2 font-semibold">Points</th>
                      <th className="px-3 py-2 font-semibold">Rule</th>
                      <th className="px-3 py-2 font-semibold">Feedback</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
                    {skill.items.map((item) => (
                      <tr key={item.criterion_id}>
                        <td className="px-3 py-2.5 align-top font-mono font-medium text-[var(--cv-ink-primary)] tabular-nums">
                          {item.criterion_id}
                        </td>
                        <td className="px-3 py-2.5 align-top">
                          {itemStatusBadge(item)}
                        </td>
                        <td
                          className={`px-3 py-2.5 align-top font-mono tabular-nums ${
                            item.awarded_points < 0
                              ? "font-medium text-[var(--cv-crimson-ink)]"
                              : "text-[var(--cv-ink-primary)]"
                          }`}
                        >
                          {item.awarded_points} / {item.max_points}
                        </td>
                        <td className="px-3 py-2.5 align-top font-mono text-[11px] text-[var(--cv-ink-muted)]">
                          {item.evaluation_rule}
                        </td>
                        <td className="px-3 py-2.5 align-top leading-relaxed text-[var(--cv-ink-secondary)]">
                          {item.explanation}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })}
      </section>

      <section
        aria-label="Communication tone provenance"
        className="space-y-4 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
      >
        <div className="border-b border-[var(--cv-border)] pb-3">
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Skill 3 Provenance
          </p>
          <h3 className="mt-1 text-base font-medium text-[var(--cv-ink-primary)]">
            Stakeholder Communication Tone Evaluation Provenance
          </h3>
        </div>

        <div className="overflow-x-auto rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)]">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="border-b border-[var(--cv-border)] bg-[var(--cv-surface-muted)] text-[var(--cv-ink-primary)]">
              <tr>
                <th className="px-3 py-2 font-semibold">Thread</th>
                <th className="px-3 py-2 font-semibold">Criterion</th>
                <th className="px-3 py-2 font-semibold">Mode</th>
                <th className="px-3 py-2 font-semibold">Points</th>
                <th className="px-3 py-2 font-semibold">LLM Attempted</th>
                <th className="px-3 py-2 font-semibold">Fallback</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--cv-border)] bg-[var(--cv-surface-elevated)]">
              {result.tone_provenance.map((prov) => (
                <tr key={prov.thread_id}>
                  <td className="px-3 py-2.5 font-mono font-medium text-[var(--cv-ink-primary)]">
                    {prov.thread_id}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[var(--cv-ink-secondary)]">
                    {prov.criterion_id}
                  </td>
                  <td className="px-3 py-2.5 text-[var(--cv-ink-primary)]">
                    {formatEvaluationMode(prov.evaluation_mode)}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[var(--cv-ink-primary)] tabular-nums">
                    {prov.awarded_points} / {prov.max_points}
                  </td>
                  <td className="px-3 py-2.5 text-[var(--cv-ink-secondary)]">
                    {prov.llm_attempted ? "Yes" : "No"}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[11px] text-[var(--cv-ink-secondary)]">
                    {prov.fallback_triggered
                      ? formatFallbackReason(prov.fallback_reason)
                      : "none"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

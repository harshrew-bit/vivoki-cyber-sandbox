import React from "react";
import { CornerDownRight } from "lucide-react";
import type { HydratedInboxReplySchema } from "@/lib/api/types";
import { formatUtcTimestamp } from "@/components/evidence/evidence-helpers";

export interface ReplyHistoryProps {
  replies: HydratedInboxReplySchema[];
}

export function ReplyHistory({ replies }: ReplyHistoryProps) {
  return (
    <section
      aria-label="Submitted candidate reply history"
      className="space-y-3"
    >
      <div className="flex items-center justify-between border-b border-[var(--cv-border)] pb-2">
        <h3 className="cv-section-label">
          Your Sent Replies ({replies.length})
        </h3>
        <span className="font-mono text-[11px] text-[var(--cv-ink-tertiary)]">
          Chronological (UTC)
        </span>
      </div>

      {replies.length === 0 ? (
        <p className="cv-panel px-4 py-3.5 text-xs leading-relaxed text-[var(--cv-ink-secondary)]">
          No candidate response has been sent on this thread yet. Compose your
          briefing below using verified facts and clear ownership.
        </p>
      ) : (
        <ol className="space-y-3">
          {replies.map((reply, index) => (
            <li
              key={reply.reply_id}
              className="cv-stagger-item relative overflow-hidden rounded-[var(--cv-radius-md)] border border-[color-mix(in_srgb,var(--cv-accent-ink)_28%,var(--cv-border))] bg-[color-mix(in_srgb,var(--cv-accent-ink)_5%,var(--cv-surface-elevated))] p-4 shadow-[var(--cv-shadow-hairline)]"
              style={{ "--cv-stagger-idx": Math.min(index, 7) } as React.CSSProperties}
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-3 left-0 w-0.5 rounded-r bg-[var(--cv-accent-ink)]"
              />
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cv-border)] pb-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--cv-ink-primary)]">
                  <CornerDownRight
                    className="h-3.5 w-3.5 text-[var(--cv-accent-ink)]"
                    aria-hidden="true"
                  />
                  <span>Candidate Response #{index + 1}</span>
                </span>
                <span className="rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface-muted)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--cv-ink-tertiary)] tabular-nums">
                  {reply.submitted_at
                    ? `Sent: ${formatUtcTimestamp(reply.submitted_at)}`
                    : "Sent: Timestamp unavailable"}
                </span>
              </div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-[var(--cv-ink-primary)]">
                {reply.reply_text}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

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
        <h3 className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
          Your Sent Replies ({replies.length})
        </h3>
        <span className="font-mono text-[11px] text-[var(--cv-ink-muted)]">
          Chronological (UTC)
        </span>
      </div>

      {replies.length === 0 ? (
        <p className="rounded-[var(--cv-radius-sm)] border border-[var(--cv-border)] bg-[var(--cv-surface-muted)]/60 px-3.5 py-3 text-xs text-[var(--cv-ink-secondary)]">
          No candidate response has been sent on this thread yet. Compose your
          briefing below using verified facts and clear ownership.
        </p>
      ) : (
        <ol className="space-y-2.5">
          {replies.map((reply, index) => (
            <li
              key={reply.reply_id}
              className="rounded-[var(--cv-radius-md)] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] p-4 shadow-[var(--cv-shadow-hairline)]"
            >
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cv-border)] pb-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--cv-ink-primary)]">
                  <CornerDownRight
                    className="h-3.5 w-3.5 text-[var(--cv-ink-secondary)]"
                    aria-hidden="true"
                  />
                  <span>Candidate Response #{index + 1}</span>
                </span>
                <span className="font-mono text-[11px] text-[var(--cv-ink-muted)] tabular-nums">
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

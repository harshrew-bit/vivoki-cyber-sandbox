import React from "react";
import type { MergedInboxThread } from "./inbox-helpers";
import { StatusBadge } from "@/components/shell/StatusBadge";
import { THREAD_STATUS_LABELS } from "./inbox-helpers";
import { StakeholderMessage } from "./StakeholderMessage";
import { ReplyHistory } from "./ReplyHistory";
import { ReplyComposer } from "./ReplyComposer";

export interface ThreadDetailProps {
  thread: MergedInboxThread;
  draftText: string;
  isSending: boolean;
  isReadOnly: boolean;
  sendError: string | null;
  onChangeDraft: (nextText: string) => void;
  onSendReply: () => void;
}

export function ThreadDetail({
  thread,
  draftText,
  isSending,
  isReadOnly,
  sendError,
  onChangeDraft,
  onSendReply,
}: ThreadDetailProps) {
  const latestSentReply =
    thread.replies.length > 0
      ? thread.replies[thread.replies.length - 1] ?? null
      : null;

  return (
    <article
      aria-label={`Stakeholder thread ${thread.threadId}`}
      className="space-y-5 rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-elevated)] p-5 shadow-[var(--cv-shadow-hairline)] sm:p-6"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--cv-border)] pb-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.06em] text-[var(--cv-ink-muted)]">
            Active Communication Thread
          </p>
          <h2 className="mt-0.5 text-base font-medium text-[var(--cv-ink-primary)]">
            {thread.scenario.stakeholder_name} — {thread.scenario.stakeholder_role}
          </h2>
        </div>
        <StatusBadge
          label={THREAD_STATUS_LABELS[thread.status]}
          tone={thread.status === "replied" ? "neutral" : "amber"}
        />
      </header>

      <StakeholderMessage message={thread.scenario} />

      <ReplyHistory replies={thread.replies} />

      <ReplyComposer
        threadId={thread.threadId}
        stakeholderName={thread.scenario.stakeholder_name}
        draftText={draftText}
        isSending={isSending}
        isReadOnly={isReadOnly}
        sendError={sendError}
        latestSentReply={latestSentReply}
        onChangeDraft={onChangeDraft}
        onSendReply={onSendReply}
      />
    </article>
  );
}

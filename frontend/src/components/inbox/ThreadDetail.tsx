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
      className="cv-card cv-animate-enter overflow-hidden"
    >
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--cv-border)] bg-[color-mix(in_srgb,var(--cv-surface-elevated)_90%,var(--cv-surface-paper))] px-5 py-4 sm:px-6">
        <div className="space-y-1">
          <p className="cv-section-label">
            Active Communication Thread
          </p>
          <h2 className="text-base font-medium tracking-[-0.01em] text-[var(--cv-ink-primary)]">
            {thread.scenario.stakeholder_name} — {thread.scenario.stakeholder_role}
          </h2>
        </div>
        <StatusBadge
          label={THREAD_STATUS_LABELS[thread.status]}
          tone={thread.status === "replied" ? "neutral" : "amber"}
        />
      </header>

      <div className="space-y-5 p-5 sm:p-6">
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
      </div>
    </article>
  );
}

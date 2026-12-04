import React from "react";
import type { ThreadId } from "@/lib/api/types";
import type { MergedInboxThread } from "./inbox-helpers";
import { ThreadListItem } from "./ThreadListItem";

export interface ThreadListProps {
  threads: MergedInboxThread[];
  selectedThreadId: ThreadId;
  draftsByThreadId: Partial<Record<ThreadId, string>>;
  onSelectThread: (threadId: ThreadId) => void;
}

export function ThreadList({
  threads,
  selectedThreadId,
  draftsByThreadId,
  onSelectThread,
}: ThreadListProps) {
  return (
    <ul
      aria-label="Stakeholder threads"
      className="divide-y divide-[var(--cv-border)] overflow-hidden rounded-[var(--cv-radius-md)] border border-[var(--cv-border)] bg-[var(--cv-surface-paper)] shadow-[var(--cv-shadow-hairline)]"
    >
      {threads.map((thread) => {
        const draft = draftsByThreadId[thread.threadId] ?? "";
        return (
          <ThreadListItem
            key={thread.threadId}
            thread={thread}
            isSelected={selectedThreadId === thread.threadId}
            hasUnsavedDraft={draft.length > 0}
            onSelect={() => onSelectThread(thread.threadId)}
          />
        );
      })}
    </ul>
  );
}

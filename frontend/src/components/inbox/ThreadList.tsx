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
    <ul aria-label="Stakeholder threads" className="space-y-2.5">
      {threads.map((thread, index) => {
        const draft = draftsByThreadId[thread.threadId] ?? "";
        return (
          <ThreadListItem
            key={thread.threadId}
            thread={thread}
            isSelected={selectedThreadId === thread.threadId}
            hasUnsavedDraft={draft.length > 0}
            staggerIndex={index}
            onSelect={() => onSelectThread(thread.threadId)}
          />
        );
      })}
    </ul>
  );
}

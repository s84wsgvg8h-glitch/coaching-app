"use client";

import { Clock3 } from "lucide-react";

type ChatBubbleMetaProps = {
  time: string;
  isMine: boolean;
  overlay?: boolean;
  /** Still uploading/sending: WhatsApp-style clock next to the time. */
  pending?: boolean;
};

export default function ChatBubbleMeta({
  time,
  isMine,
  overlay = false,
  pending = false,
}: ChatBubbleMetaProps) {
  return (
    <span
      className={[
        "chat-bubble-meta",
        isMine ? "chat-bubble-meta--own" : "chat-bubble-meta--other",
        overlay ? "chat-bubble-meta--overlay" : "chat-bubble-meta--inline",
      ]
        .filter(Boolean)
        .join(" ")}
    >
      <span className="chat-message-time">{time}</span>
      {isMine && pending ? (
        <Clock3 className="chat-bubble-meta-check" strokeWidth={2.25} aria-label="Wordt verzonden" />
      ) : null}
    </span>
  );
}

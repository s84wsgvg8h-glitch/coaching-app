"use client";

type ChatBubbleMetaProps = {
  time: string;
  isMine: boolean;
  overlay?: boolean;
};

export default function ChatBubbleMeta({
  time,
  isMine,
  overlay = false,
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
    </span>
  );
}

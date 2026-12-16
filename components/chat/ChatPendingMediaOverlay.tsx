"use client";

import { RotateCw, X } from "lucide-react";
import type { PendingChatUpload } from "@/hooks/useChatMediaUploads";

type ChatPendingMediaOverlayProps = {
  upload: PendingChatUpload;
  onCancel: () => void;
  onRetry: () => void;
};

const RING_RADIUS = 21;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

function formatFileSize(bytes: number) {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} kB`;
}

export default function ChatPendingMediaOverlay({
  upload,
  onCancel,
  onRetry,
}: ChatPendingMediaOverlayProps) {
  const stop = (event: React.SyntheticEvent) => event.stopPropagation();

  if (upload.status === "failed") {
    return (
      <div
        className="chat-pending-media"
        onClick={stop}
        onTouchStart={stop}
        onTouchEnd={stop}
      >
        <button
          type="button"
          onClick={onRetry}
          className="chat-pending-media__retry"
          aria-label="Opnieuw proberen"
        >
          <RotateCw className="h-4 w-4" />
          <span>Opnieuw</span>
        </button>
        <p className="chat-pending-media__error">{upload.error || "Niet verzonden"}</p>
        <button
          type="button"
          onClick={onCancel}
          className="chat-pending-media__dismiss"
          aria-label="Verwijderen"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    );
  }

  const sending = upload.status === "sending";
  const progress = sending ? 1 : upload.progress;
  const determinate = typeof progress === "number" && progress > 0;
  const dashOffset = determinate
    ? RING_CIRCUMFERENCE * (1 - Math.min(1, progress))
    : RING_CIRCUMFERENCE * 0.72;

  return (
    <div
      className="chat-pending-media"
      onClick={stop}
      onTouchStart={stop}
      onTouchEnd={stop}
    >
      <button
        type="button"
        onClick={onCancel}
        disabled={sending}
        className="chat-pending-media__ring"
        aria-label={sending ? "Versturen" : "Upload annuleren"}
      >
        <svg
          viewBox="0 0 48 48"
          className={determinate ? "" : "chat-pending-media__spin"}
          aria-hidden="true"
        >
          <circle cx="24" cy="24" r={RING_RADIUS} className="chat-pending-media__track" />
          <circle
            cx="24"
            cy="24"
            r={RING_RADIUS}
            className="chat-pending-media__bar"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={dashOffset}
          />
        </svg>
        {!sending ? <X className="absolute h-4 w-4" /> : null}
      </button>
      <span className="chat-pending-media__size">
        {determinate && !sending
          ? `${Math.round((progress ?? 0) * 100)}% · ${formatFileSize(upload.file.size)}`
          : formatFileSize(upload.file.size)}
      </span>
    </div>
  );
}

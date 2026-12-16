"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Play, Video } from "lucide-react";
import ChatFullscreenVideoOverlay from "@/components/chat/ChatFullscreenVideoOverlay";
import {
  formatMediaDuration,
  resolveChatMediaSrc,
  withVideoPosterFrame,
} from "@/lib/chatLocalMedia";

type ChatPlainVideoMessageProps = {
  videoUrl: string;
  title?: string;
  onMediaLoaded?: () => void;
  embedded?: boolean;
  /** False while the video is still being sent: no fullscreen, no play badge. */
  interactive?: boolean;
};

export default function ChatPlainVideoMessage({
  videoUrl,
  title = "Video",
  onMediaLoaded,
  embedded = false,
  interactive = true,
}: ChatPlainVideoMessageProps) {
  const [open, setOpen] = useState(false);
  const [duration, setDuration] = useState("");
  const src = resolveChatMediaSrc(videoUrl);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation();
          if (interactive) setOpen(true);
        }}
        className={`relative block w-full overflow-hidden text-left ${
          embedded ? "" : "mb-2 rounded-[16px]"
        }`}
        aria-label="Video openen"
      >
        <video
          src={withVideoPosterFrame(src)}
          preload="metadata"
          playsInline
          muted
          onLoadedData={onMediaLoaded}
          onLoadedMetadata={(event) =>
            setDuration(formatMediaDuration(event.currentTarget.duration))
          }
          className="aspect-[4/5] max-h-72 w-full bg-black object-cover"
        />
        {interactive ? (
          <span className="absolute inset-0 flex items-center justify-center bg-black/15">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/50 text-white backdrop-blur-sm">
              <Play className="ml-0.5 h-5 w-5 fill-current" />
            </span>
          </span>
        ) : null}
        {duration ? (
          <span className="chat-video-duration">
            <Video className="h-3.5 w-3.5" aria-hidden="true" />
            {duration}
          </span>
        ) : null}
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <ChatFullscreenVideoOverlay
            onClose={() => setOpen(false)}
            title={title}
            hideFooter
            media={
              <div className="chat-fullscreen-video__media-wrap">
                <video
                  src={src}
                  controls
                  autoPlay
                  playsInline
                  preload="auto"
                  className="chat-fullscreen-video__media"
                />
              </div>
            }
          />,
          document.body,
        )}
    </>
  );
}

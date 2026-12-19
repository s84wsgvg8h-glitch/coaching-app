"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";

type NativeVideoSourceSheetProps = {
  open: boolean;
  title?: string;
  onClose: () => void;
  onFile: (file: File) => void;
  /** Runs synchronously in the tap handler, before the file input opens. */
  onBeforePick?: () => void;
};

// WKWebView does not open the system camera for a display:none file input.
const fileInputClassName = "fixed top-0 left-[-9999px] h-px w-px opacity-0";

export default function NativeVideoSourceSheet({
  open,
  title = "Video",
  onClose,
  onFile,
  onBeforePick,
}: NativeVideoSourceSheetProps) {
  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const libraryInputRef = useRef<HTMLInputElement | null>(null);
  const pickingRef = useRef(false);

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || pickingRef.current) return;
      event.preventDefault();
      onClose();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, onClose]);

  function releasePickingSoon() {
    window.setTimeout(() => {
      pickingRef.current = false;
    }, 700);
  }

  function beginPick(input: HTMLInputElement | null) {
    if (!input) return;
    pickingRef.current = true;
    onBeforePick?.();
    input.click();
    window.addEventListener("focus", releasePickingSoon, { once: true });
    document.addEventListener(
      "visibilitychange",
      function onVisible() {
        if (document.visibilityState !== "visible") return;
        document.removeEventListener("visibilitychange", onVisible);
        releasePickingSoon();
      },
    );
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    pickingRef.current = false;
    if (!file || file.size <= 0) return;
    onFile(file);
  }

  function requestClose() {
    if (pickingRef.current) return;
    onClose();
  }

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[10050] flex items-end justify-center">
      <button
        type="button"
        aria-label="Sluiten"
        className="absolute inset-0 bg-black/55"
        onClick={requestClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="chat-sheet relative z-10 w-full max-w-lg overflow-hidden pb-[max(12px,env(safe-area-inset-bottom))]"
      >
        <div className="px-4 pb-1 pt-3 text-center">
          <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-app-border" />
          <p className="truncate text-sm font-semibold text-app-text">{title}</p>
        </div>

        <div className="mx-3 mt-2 overflow-hidden rounded-2xl border border-app-border">
          <button
            type="button"
            data-native-video-action="camera"
            onClick={() => beginPick(cameraInputRef.current)}
            className="flex min-h-12 w-full items-center justify-center border-b border-app-border px-4 text-base font-semibold text-app-text active:bg-app-surface-hover"
          >
            Film met camera
          </button>
          <button
            type="button"
            data-native-video-action="library"
            onClick={() => beginPick(libraryInputRef.current)}
            className="flex min-h-12 w-full items-center justify-center px-4 text-base font-semibold text-app-text active:bg-app-surface-hover"
          >
            {"Kies uit foto's"}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="mx-3 mt-2 flex min-h-12 w-[calc(100%-1.5rem)] items-center justify-center rounded-2xl border border-app-border px-4 text-base font-medium text-app-muted active:bg-app-surface-hover"
        >
          Annuleer
        </button>

        <input
          ref={cameraInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          className={fileInputClassName}
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleChange}
        />
        <input
          ref={libraryInputRef}
          type="file"
          accept="video/*"
          className={fileInputClassName}
          tabIndex={-1}
          aria-hidden="true"
          onChange={handleChange}
        />
      </div>
    </div>,
    document.body,
  );
}

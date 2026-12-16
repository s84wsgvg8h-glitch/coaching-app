"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, SendHorizontal, Trash2, Video, X } from "lucide-react";
import {
  CHAT_MEDIA_MAX_SELECTION,
  getChatMediaFileType,
  splitChatMediaSelection,
} from "@/lib/chatMedia";
import { formatMediaDuration, withVideoPosterFrame } from "@/lib/chatLocalMedia";
import { showAppToast } from "@/lib/appToast";
import { deferEffectUpdate } from "@/lib/deferEffectUpdate";

export type ChatMediaComposerItem = {
  file: File;
  caption: string;
};

type ChatMediaComposerProps = {
  open: boolean;
  files: File[];
  onClose: () => void;
  onSend: (items: ChatMediaComposerItem[]) => void;
};

type DraftItem = {
  id: string;
  file: File;
  caption: string;
};

function useObjectUrl(file: File) {
  const [entry, setEntry] = useState<{ file: File; url: string } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    deferEffectUpdate(() => setEntry({ file, url }));
    return () => URL.revokeObjectURL(url);
  }, [file]);

  return entry?.file === file ? entry.url : "";
}

function toDraftItems(files: File[]): DraftItem[] {
  return files.map((file) => ({ id: crypto.randomUUID(), file, caption: "" }));
}

function ComposerPreview({ file }: { file: File }) {
  const url = useObjectUrl(file);

  if (!url) return null;

  if (getChatMediaFileType(file) === "video") {
    return (
      <video
        key={url}
        src={url}
        controls
        playsInline
        className="h-full w-full object-contain"
      />
    );
  }

  return (
    <img
      key={url}
      src={url}
      alt="Voorvertoning"
      className="h-full w-full object-contain"
    />
  );
}

function ComposerThumb({
  file,
  selected,
  onSelect,
}: {
  file: File;
  selected: boolean;
  onSelect: () => void;
}) {
  const url = useObjectUrl(file);
  const isVideo = getChatMediaFileType(file) === "video";
  const [duration, setDuration] = useState("");

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`chat-composer-thumb ${selected ? "chat-composer-thumb--selected" : ""}`}
      aria-label={isVideo ? "Video selecteren" : "Foto selecteren"}
      aria-pressed={selected}
    >
      {!url ? null : isVideo ? (
        <>
          <video
            src={withVideoPosterFrame(url)}
            preload="metadata"
            muted
            playsInline
            onLoadedMetadata={(event) =>
              setDuration(formatMediaDuration(event.currentTarget.duration))
            }
            className="h-full w-full object-cover"
          />
          <span className="chat-composer-thumb__badge">
            <Video className="h-3 w-3" aria-hidden="true" />
            {duration}
          </span>
        </>
      ) : (
        <img src={url} alt="" className="h-full w-full object-cover" />
      )}
    </button>
  );
}

export default function ChatMediaComposer({
  open,
  files,
  onClose,
  onSend,
}: ChatMediaComposerProps) {
  const [items, setItems] = useState<DraftItem[]>(() => toDraftItems(files));
  const [selectedId, setSelectedId] = useState(() => items[0]?.id ?? "");
  const addInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  const selectedIndex = Math.max(
    0,
    items.findIndex((item) => item.id === selectedId),
  );
  const selected = items[selectedIndex];
  const visible = open && items.length > 0;

  useEffect(() => {
    if (!visible) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [visible]);

  function updateCaption(value: string) {
    if (!selected) return;
    setItems((current) =>
      current.map((item) =>
        item.id === selected.id ? { ...item, caption: value } : item,
      ),
    );
  }

  function removeSelected() {
    if (!selected) return;
    const next = items.filter((item) => item.id !== selected.id);
    if (next.length === 0) {
      onClose();
      return;
    }
    setItems(next);
    setSelectedId(next[Math.min(selectedIndex, next.length - 1)].id);
  }

  function addFiles(list: FileList | null) {
    const { accepted, rejected } = splitChatMediaSelection(list, items.length);
    if (rejected.length > 0) showAppToast(rejected[0]);
    if (accepted.length > 0) {
      const added = toDraftItems(accepted);
      setItems((current) => [...current, ...added]);
      setSelectedId(added[0].id);
    }
    if (addInputRef.current) addInputRef.current.value = "";
  }

  function handleSend() {
    if (items.length === 0) return;
    onSend(items.map(({ file, caption }) => ({ file, caption: caption.trim() })));
    onClose();
  }

  if (!visible || !selected || typeof document === "undefined") {
    return null;
  }

  const videoCount = items.filter(
    (item) => getChatMediaFileType(item.file) === "video",
  ).length;
  const title =
    items.length > 1
      ? `${items.length} items`
      : videoCount === 1
        ? "Video versturen"
        : "Foto versturen";

  return createPortal(
    <div className="fixed inset-0 z-[9998] flex items-end justify-center bg-black/70 p-0 md:items-center md:p-6">
      <input
        ref={addInputRef}
        type="file"
        accept="image/*,video/*"
        multiple
        onChange={(event) => addFiles(event.target.files)}
        className="hidden"
      />
      <div className="flex h-[100dvh] w-full flex-col overflow-hidden bg-black md:h-[min(90dvh,820px)] md:max-w-2xl md:rounded-3xl">
        <div className="flex shrink-0 items-center justify-between px-2 pb-2 pt-[max(0.5rem,env(safe-area-inset-top))] text-white">
          <button
            type="button"
            onClick={onClose}
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Sluiten"
          >
            <X className="h-5 w-5" />
          </button>
          <p className="text-sm font-semibold">{title}</p>
          <button
            type="button"
            onClick={removeSelected}
            className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-white/10"
            aria-label="Dit item verwijderen"
          >
            <Trash2 className="h-5 w-5" />
          </button>
        </div>

        <div className="relative min-h-0 flex-1 overflow-hidden bg-black">
          <ComposerPreview key={selected.id} file={selected.file} />
        </div>

        <div className="shrink-0 bg-black px-3 pt-2 pb-[calc(max(12px,env(safe-area-inset-bottom))+var(--keyboard-height,0px))]">
          <div className="-mx-3 mb-2 flex gap-2 overflow-x-auto px-3 pb-1 scrollbar-none">
            {items.map((item) => (
              <ComposerThumb
                key={item.id}
                file={item.file}
                selected={item.id === selected.id}
                onSelect={() => setSelectedId(item.id)}
              />
            ))}
            {items.length < CHAT_MEDIA_MAX_SELECTION ? (
              <button
                type="button"
                onClick={() => addInputRef.current?.click()}
                className="chat-composer-thumb chat-composer-thumb--add"
                aria-label="Meer foto's of video's toevoegen"
              >
                <Plus className="h-5 w-5" />
              </button>
            ) : null}
          </div>

          <div className="flex items-end gap-2">
            <textarea
              rows={1}
              value={selected.caption}
              onChange={(event) => updateCaption(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Voeg een bijschrift toe..."
              className="max-h-28 min-h-[44px] flex-1 resize-none rounded-[22px] border border-white/10 bg-white/[0.08] px-4 py-[11px] text-base text-white outline-none placeholder:text-white/45 md:text-[15px]"
            />
            <button
              type="button"
              onClick={handleSend}
              className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-app-accent text-white shadow-[0_2px_12px_var(--app-accent-glow)] active:scale-95"
              aria-label={
                items.length > 1 ? `${items.length} items versturen` : "Versturen"
              }
            >
              <SendHorizontal className="h-5 w-5" />
              {items.length > 1 ? (
                <span className="absolute -right-1 -top-1 min-w-[20px] rounded-full bg-white px-1.5 text-center text-[11px] font-bold leading-5 text-black">
                  {items.length}
                </span>
              ) : null}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  getChatMediaFileType,
  insertChatMediaMessage,
  isAbortError,
  uploadChatMedia,
} from "@/lib/chatMedia";
import { rememberLocalChatMedia } from "@/lib/chatLocalMedia";
import { getReplyText, type ChatMessage } from "@/lib/chatUtils";
import {
  toStorageMetadata,
  type StorageUploadResult,
} from "@/lib/storage/types";

export type ChatUploadTarget = {
  receiverId?: string;
  groupId?: string;
};

export type PendingChatUploadStatus = "queued" | "uploading" | "sending" | "failed";

export type PendingChatUpload = {
  localId: string;
  cacheKey: string;
  target: ChatUploadTarget;
  file: File;
  previewUrl: string;
  caption: string;
  mediaType: "image" | "video";
  replyTo: ChatMessage | null;
  createdAt: string;
  status: PendingChatUploadStatus;
  /** 0–1, or null while the transport can't report progress. */
  progress: number | null;
  error: string | null;
  uploaded: {
    url: string;
    fileType: "image" | "video";
    storage: StorageUploadResult | null;
  } | null;
};

export type ChatUploadRequest = {
  file: File;
  caption: string;
  replyTo: ChatMessage | null;
  cacheKey: string;
  target: ChatUploadTarget;
};

type UseChatMediaUploadsOptions = {
  userId: string;
  onSent: (message: ChatMessage, upload: PendingChatUpload) => void;
  onFailed?: (upload: PendingChatUpload) => void;
};

const PROGRESS_STEPS = 50;

function friendlyUploadError(error: Error | null) {
  const message = error?.message || "";
  if (/te groot|duurde te lang|geen foto of video|kies een foto/i.test(message)) {
    return message;
  }
  if (/fetch|network|load failed|verbinding|timeout|offline/i.test(message)) {
    return "Geen verbinding. Probeer het opnieuw.";
  }
  return "Uploaden mislukt. Probeer het opnieuw.";
}

export function pendingUploadToMessage(
  upload: PendingChatUpload,
  userId: string,
): ChatMessage {
  return {
    id: upload.localId,
    sender_id: userId,
    receiver_id: upload.target.receiverId ?? null,
    group_id: upload.target.groupId ?? null,
    body: upload.caption || null,
    file_url: upload.previewUrl,
    file_type: upload.mediaType,
    created_at: upload.createdAt,
    read_at: null,
    reply_to_body: upload.replyTo ? getReplyText(upload.replyTo) : null,
    reply_to_file_type: upload.replyTo?.file_type || null,
    reply_to_sender_id: upload.replyTo?.sender_id || null,
  };
}

/**
 * WhatsApp-style background media sending: every item gets an optimistic bubble
 * right away, uploads run one after another (so albums keep their order) and the
 * composer stays usable the whole time.
 */
export function useChatMediaUploads({
  userId,
  onSent,
  onFailed,
}: UseChatMediaUploadsOptions) {
  const [uploads, setUploads] = useState<PendingChatUpload[]>([]);
  const uploadsRef = useRef<PendingChatUpload[]>([]);
  const controllersRef = useRef(new Map<string, AbortController>());
  const runningRef = useRef(false);
  const userIdRef = useRef(userId);
  const onSentRef = useRef(onSent);
  const onFailedRef = useRef(onFailed);

  useEffect(() => {
    userIdRef.current = userId;
    onSentRef.current = onSent;
    onFailedRef.current = onFailed;
  });

  const commit = useCallback(
    (updater: (current: PendingChatUpload[]) => PendingChatUpload[]) => {
      const next = updater(uploadsRef.current);
      uploadsRef.current = next;
      setUploads(next);
    },
    [],
  );

  const patch = useCallback(
    (localId: string, changes: Partial<PendingChatUpload>) => {
      commit((current) =>
        current.map((item) =>
          item.localId === localId ? { ...item, ...changes } : item,
        ),
      );
    },
    [commit],
  );

  const runUpload = useCallback(
    async (upload: PendingChatUpload) => {
      const senderId = userIdRef.current;
      if (!senderId) {
        patch(upload.localId, {
          status: "failed",
          error: "Je bent niet ingelogd.",
        });
        return;
      }

      let uploaded = upload.uploaded;

      if (!uploaded) {
        const controller = new AbortController();
        controllersRef.current.set(upload.localId, controller);
        patch(upload.localId, { status: "uploading", progress: null, error: null });

        let lastStep = -1;
        const result = await uploadChatMedia(senderId, upload.file, {
          signal: controller.signal,
          onProgress: (fraction) => {
            const step = Math.floor(fraction * PROGRESS_STEPS);
            if (step === lastStep) return;
            lastStep = step;
            patch(upload.localId, { progress: step / PROGRESS_STEPS });
          },
        });
        controllersRef.current.delete(upload.localId);

        if (controller.signal.aborted || isAbortError(result.error)) return;

        const fileType = result.fileType;
        if (
          result.error ||
          !result.url ||
          (fileType !== "image" && fileType !== "video")
        ) {
          const failed = {
            status: "failed" as const,
            error: friendlyUploadError(result.error),
          };
          patch(upload.localId, failed);
          onFailedRef.current?.({ ...upload, ...failed });
          return;
        }

        uploaded = { url: result.url, fileType, storage: result.storage };
        patch(upload.localId, { uploaded, progress: 1 });
      }

      patch(upload.localId, { status: "sending" });

      const { data: inserted, error } = await insertChatMediaMessage({
        userId: senderId,
        fileUrl: uploaded.url,
        fileType: uploaded.fileType,
        caption: upload.caption,
        groupId: upload.target.groupId,
        receiverId: upload.target.receiverId,
        replyTo: upload.replyTo,
        storage: uploaded.storage ? toStorageMetadata(uploaded.storage) : null,
      });

      if (error) {
        const failed = {
          status: "failed" as const,
          error: /row-level security/i.test(error.message)
            ? "Je kunt deze persoon op dit moment geen berichten sturen."
            : "Versturen mislukt",
        };
        patch(upload.localId, failed);
        onFailedRef.current?.({ ...upload, ...failed });
        return;
      }

      rememberLocalChatMedia(uploaded.url, upload.previewUrl);

      const message: ChatMessage = {
        ...pendingUploadToMessage(upload, senderId),
        id: (inserted as { id: string } | null)?.id ?? upload.localId,
        file_url: uploaded.url,
        file_type: uploaded.fileType,
      };

      onSentRef.current(message, upload);
      commit((current) =>
        current.filter((item) => item.localId !== upload.localId),
      );
    },
    [commit, patch],
  );

  const runQueue = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    try {
      for (;;) {
        const next = uploadsRef.current.find((item) => item.status === "queued");
        if (!next) break;
        await runUpload(next);
      }
    } finally {
      runningRef.current = false;
    }
  }, [runUpload]);

  const enqueue = useCallback(
    (requests: ChatUploadRequest[]) => {
      const now = Date.now();
      const items: PendingChatUpload[] = [];

      requests.forEach((request, index) => {
        const mediaType = getChatMediaFileType(request.file);
        if (mediaType !== "image" && mediaType !== "video") return;

        items.push({
          localId: `local-${crypto.randomUUID()}`,
          cacheKey: request.cacheKey,
          target: request.target,
          file: request.file,
          previewUrl: URL.createObjectURL(request.file),
          caption: request.caption.trim(),
          mediaType,
          replyTo: request.replyTo,
          createdAt: new Date(now + index).toISOString(),
          status: "queued",
          progress: null,
          error: null,
          uploaded: null,
        });
      });

      if (items.length === 0) return [];

      commit((current) => [...current, ...items]);
      void runQueue();
      return items;
    },
    [commit, runQueue],
  );

  const retry = useCallback(
    (localId: string) => {
      patch(localId, { status: "queued", error: null, progress: null });
      void runQueue();
    },
    [patch, runQueue],
  );

  const cancel = useCallback(
    (localId: string) => {
      const upload = uploadsRef.current.find((item) => item.localId === localId);
      if (!upload || upload.status === "sending") return;

      controllersRef.current.get(localId)?.abort();
      controllersRef.current.delete(localId);
      URL.revokeObjectURL(upload.previewUrl);
      commit((current) => current.filter((item) => item.localId !== localId));
    },
    [commit],
  );

  const uploadsById = useMemo(
    () => new Map(uploads.map((item) => [item.localId, item])),
    [uploads],
  );

  return { uploads, uploadsById, enqueue, retry, cancel };
}

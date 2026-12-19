"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  CHAT_HISTORY_PAGE_SIZE,
  CHAT_OLDER_MESSAGE_PAGE_SIZE,
  loadOlderChatMessages,
  type ChatConversationRef,
} from "@/lib/chatMessageLoader";
import {
  getCachedChatMessages,
  getDirectChatCacheKey,
  getGroupChatCacheKey,
  setCachedChatMessages,
  setChatHistoryComplete,
} from "@/lib/chatMessageCache";
import { mergeMessagesById } from "@/lib/chatMessageList";
import { filterMessagesByClearedAt } from "@/lib/chatSettings";
import type { ChatMessage } from "@/lib/chatUtils";

type UseChatHistoryPaginationOptions = {
  /** The open thread, or null when no thread is open. */
  conversation: ChatConversationRef | null;
  /** Timestamp before which messages were cleared by the user, if any. */
  getClearedAt: () => string | null | undefined;
  /** Receives each page of older, still visible messages (oldest first). */
  onOlderMessages: (olderMessages: ChatMessage[]) => void;
};

type HistoryState = {
  generation: number;
  hasOlder: boolean;
  cursor: string | null;
  inflight: Promise<void> | null;
};

function getConversationCacheKey(conversation: ChatConversationRef) {
  return conversation.kind === "direct"
    ? getDirectChatCacheKey(conversation.userId, conversation.peerUserId)
    : getGroupChatCacheKey(conversation.groupId);
}

/**
 * On-demand history for the open chat thread.
 *
 * Only the most recent messages load when a thread opens. This hook loads
 * older pages when asked (scrolling near the top, in-thread search, jumping to
 * an older message) and tracks whether more history exists.
 */
export function useChatHistoryPagination({
  conversation,
  getClearedAt,
  onOlderMessages,
}: UseChatHistoryPaginationOptions) {
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const stateRef = useRef<HistoryState>({
    generation: 0,
    hasOlder: false,
    cursor: null,
    inflight: null,
  });
  const latestRef = useRef({ conversation, getClearedAt, onOlderMessages });

  useEffect(() => {
    latestRef.current = { conversation, getClearedAt, onOlderMessages };
  });

  /** Call whenever a thread is (re)loaded or emptied. */
  const resetHistory = useCallback(
    (next: { hasOlder: boolean; oldestCreatedAt: string | null }) => {
      const hasOlder = next.hasOlder && Boolean(next.oldestCreatedAt);
      stateRef.current = {
        generation: stateRef.current.generation + 1,
        hasOlder,
        cursor: next.oldestCreatedAt,
        inflight: null,
      };
      setHasOlderMessages(hasOlder);
      setLoadingOlderMessages(false);
    },
    [],
  );

  const load = useCallback(async (mode: "page" | "all"): Promise<void> => {
    const pending = stateRef.current.inflight;
    if (pending) {
      await pending;
      // A single page was already on its way; that satisfies a page request.
      if (mode === "page") return;
    }

    const state = stateRef.current;
    const activeConversation = latestRef.current.conversation;
    if (!state.hasOlder || !state.cursor || !activeConversation) return;
    if (state.inflight) return state.inflight;

    const generation = state.generation;
    const cacheKey = getConversationCacheKey(activeConversation);
    const limit =
      mode === "all" ? CHAT_HISTORY_PAGE_SIZE : CHAT_OLDER_MESSAGE_PAGE_SIZE;
    const isCurrent = () => stateRef.current.generation === generation;

    const task = (async () => {
      setLoadingOlderMessages(true);

      try {
        do {
          const before = stateRef.current.cursor;
          if (!before) break;

          const page = await loadOlderChatMessages(
            activeConversation,
            before,
            limit,
          );
          if (!isCurrent()) return;

          const visible = filterMessagesByClearedAt(
            page,
            latestRef.current.getClearedAt(),
          );
          const oldest = page[0]?.created_at ?? null;
          const exhausted =
            page.length < limit ||
            visible.length < page.length ||
            !oldest ||
            oldest === before;

          if (page.length > 0) {
            setCachedChatMessages(
              cacheKey,
              mergeMessagesById(getCachedChatMessages(cacheKey) || [], page),
            );
          }
          if (visible.length > 0) {
            latestRef.current.onOlderMessages(visible);
          }

          stateRef.current.cursor = oldest ?? before;

          if (exhausted) {
            stateRef.current.hasOlder = false;
            setChatHistoryComplete(cacheKey, true);
            setHasOlderMessages(false);
            break;
          }
        } while (mode === "all");
      } catch (error) {
        if (error instanceof Error) {
          console.error("Oudere chatberichten laden mislukt:", error.message);
        }
      } finally {
        if (isCurrent()) {
          stateRef.current.inflight = null;
          setLoadingOlderMessages(false);
        }
      }
    })();

    stateRef.current.inflight = task;
    return task;
  }, []);

  /** Load one more page of older messages (scroll near the top). */
  const loadOlderMessages = useCallback(() => load("page"), [load]);

  /** Load everything that is left (search, jump to an older message). */
  const loadFullHistory = useCallback(() => load("all"), [load]);

  return {
    hasOlderMessages,
    loadingOlderMessages,
    loadOlderMessages,
    loadFullHistory,
    resetHistory,
  };
}

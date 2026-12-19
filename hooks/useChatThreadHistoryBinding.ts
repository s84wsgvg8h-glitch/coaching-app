"use client";

import { useMemo, useRef } from "react";
import { useChatHistoryPagination } from "@/hooks/useChatHistoryPagination";
import {
  CHAT_INITIAL_MESSAGE_LIMIT,
  type ChatConversationRef,
} from "@/lib/chatMessageLoader";
import { isChatHistoryComplete } from "@/lib/chatMessageCache";
import { getSettingsKey } from "@/lib/chatSettings";
import type { ChatConversationSettings } from "@/lib/chatSettings";
import type { ChatMessage } from "@/lib/chatUtils";
import { mergeMessagesById } from "@/lib/chatMessageList";
import { deferEffectUpdate } from "@/lib/deferEffectUpdate";

type UseChatThreadHistoryBindingOptions = {
  userId: string;
  activeUserId: string;
  activeGroupId: string;
  conversationSettings: Record<string, ChatConversationSettings>;
  messages: ChatMessage[];
  onMergedMessages: (messages: ChatMessage[]) => void;
  syncReactions: (messages: ChatMessage[]) => void | Promise<void>;
};

/**
 * Binds on-demand older-message pagination to the open chat thread without
 * eagerly downloading full history on every conversation open.
 */
export function useChatThreadHistoryBinding({
  userId,
  activeUserId,
  activeGroupId,
  conversationSettings,
  messages,
  onMergedMessages,
  syncReactions,
}: UseChatThreadHistoryBindingOptions) {
  const messagesLatestRef = useRef(messages);
  messagesLatestRef.current = messages;
  const conversationSettingsRef = useRef(conversationSettings);
  conversationSettingsRef.current = conversationSettings;
  const onMergedMessagesRef = useRef(onMergedMessages);
  onMergedMessagesRef.current = onMergedMessages;
  const syncReactionsRef = useRef(syncReactions);
  syncReactionsRef.current = syncReactions;

  const historyConversation = useMemo<ChatConversationRef | null>(() => {
    if (!userId) return null;
    if (activeUserId) {
      return { kind: "direct", userId, peerUserId: activeUserId };
    }
    if (activeGroupId) {
      return { kind: "group", groupId: activeGroupId };
    }
    return null;
  }, [activeGroupId, activeUserId, userId]);

  const pagination = useChatHistoryPagination({
    conversation: historyConversation,
    getClearedAt: () => {
      const key = activeUserId
        ? getSettingsKey({ peerUserId: activeUserId })
        : activeGroupId
          ? getSettingsKey({ groupId: activeGroupId })
          : "";
      return key ? conversationSettingsRef.current[key]?.cleared_at : null;
    },
    onOlderMessages: (olderMessages) => {
      const merged = mergeMessagesById(
        messagesLatestRef.current,
        olderMessages,
      );
      onMergedMessagesRef.current(merged);
      deferEffectUpdate(() => {
        void syncReactionsRef.current(merged);
      });
    },
  });

  function markThreadHistory(
    cacheKey: string,
    loadedMessages: ChatMessage[],
    visibleMessages: ChatMessage[],
  ) {
    pagination.resetHistory({
      hasOlder:
        !isChatHistoryComplete(cacheKey) &&
        loadedMessages.length >= CHAT_INITIAL_MESSAGE_LIMIT,
      oldestCreatedAt: visibleMessages[0]?.created_at ?? null,
    });
  }

  return {
    ...pagination,
    markThreadHistory,
  };
}

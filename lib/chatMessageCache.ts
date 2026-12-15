import type { ChatMessage } from "@/lib/chatUtils";
import {
  CHAT_INITIAL_MESSAGE_LIMIT,
  loadDirectMessagesRecent,
  loadGroupMessagesRecent,
} from "@/lib/chatMessageLoader";

const messageCache = new Map<string, ChatMessage[]>();
const inflightPrefetches = new Map<string, Promise<ChatMessage[]>>();
/** Conversations whose cached messages already reach the start of the thread. */
const completeHistoryKeys = new Set<string>();

export function getDirectChatCacheKey(userId: string, peerUserId: string) {
  return `direct:${userId}:${peerUserId}`;
}

export function getGroupChatCacheKey(groupId: string) {
  return `group:${groupId}`;
}

export function getCachedChatMessages(key: string) {
  return messageCache.get(key);
}

export function setCachedChatMessages(key: string, messages: ChatMessage[]) {
  messageCache.set(key, messages);
}

/** True when no older messages exist on the server for this cached thread. */
export function isChatHistoryComplete(key: string) {
  return completeHistoryKeys.has(key);
}

export function setChatHistoryComplete(key: string, complete: boolean) {
  if (complete) {
    completeHistoryKeys.add(key);
  } else {
    completeHistoryKeys.delete(key);
  }
}

/** Store a fresh "recent messages" load and remember whether older pages exist. */
function storeRecentChatMessages(key: string, messages: ChatMessage[]) {
  messageCache.set(key, messages);
  setChatHistoryComplete(key, messages.length < CHAT_INITIAL_MESSAGE_LIMIT);
}

export function appendCachedChatMessage(key: string, message: ChatMessage) {
  const current = messageCache.get(key);
  if (!current) {
    messageCache.set(key, [message]);
    return;
  }
  if (current.some((item) => item.id === message.id)) return;
  messageCache.set(key, [...current, message]);
}

export function replaceCachedChatMessageId(
  key: string,
  optimisticId: string,
  nextMessage: ChatMessage,
) {
  const current = messageCache.get(key);
  if (!current) return;
  messageCache.set(
    key,
    current.map((item) => (item.id === optimisticId ? nextMessage : item)),
  );
}

export function removeCachedChatMessage(key: string, messageId: string) {
  const current = messageCache.get(key);
  if (!current) return;
  messageCache.set(
    key,
    current.filter((item) => item.id !== messageId),
  );
}

export function prefetchChatMessages(
  userId: string,
  entry: { kind: "direct"; id: string } | { kind: "group"; id: string },
) {
  const key =
    entry.kind === "direct"
      ? getDirectChatCacheKey(userId, entry.id)
      : getGroupChatCacheKey(entry.id);

  if (messageCache.has(key) || inflightPrefetches.has(key)) return;

  const promise =
    entry.kind === "direct"
      ? loadDirectMessagesRecent(userId, entry.id)
      : loadGroupMessagesRecent(entry.id);

  inflightPrefetches.set(key, promise);
  void promise
    .then((messages) => {
      storeRecentChatMessages(key, messages);
    })
    .finally(() => {
      inflightPrefetches.delete(key);
    });
}

export async function resolveChatMessages(
  key: string,
  loader: () => Promise<ChatMessage[]>,
) {
  const inflight = inflightPrefetches.get(key);
  if (inflight) {
    try {
      const messages = await inflight;
      storeRecentChatMessages(key, messages);
      return messages;
    } catch {
      // Fall through to a fresh load.
    }
  }

  const cached = messageCache.get(key);
  if (cached?.length) return cached;

  const messages = await loader();
  storeRecentChatMessages(key, messages);
  return messages;
}

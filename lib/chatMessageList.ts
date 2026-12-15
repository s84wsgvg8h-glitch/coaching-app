import type { ChatMessage } from "@/lib/chatUtils";

type OverviewEntry = {
  id: string;
  unreadCount?: number;
  lastMessage?: string | null;
  lastMessageSender?: string | null;
  lastMessageTime?: string | null;
};

/**
 * Merge a freshly loaded chat list into the current one, keeping local unread
 * counts and any preview that is newer than what the server returned.
 */
export function mergeOverviewEntries<T extends OverviewEntry>(
  current: T[],
  incoming: T[],
) {
  if (current.length === 0) return incoming;
  const previousById = new Map(current.map((item) => [item.id, item]));
  return incoming.map((item) => {
    const previous = previousById.get(item.id);
    if (!previous) return item;
    const previousIsNewer =
      Boolean(previous.lastMessageTime) &&
      (!item.lastMessageTime ||
        new Date(previous.lastMessageTime!).getTime() >
          new Date(item.lastMessageTime).getTime());
    return {
      ...item,
      unreadCount: previous.unreadCount ?? item.unreadCount,
      ...(previousIsNewer
        ? {
            lastMessage: previous.lastMessage,
            lastMessageSender: previous.lastMessageSender,
            lastMessageTime: previous.lastMessageTime,
          }
        : {}),
    };
  });
}

export function upsertMessage(list: ChatMessage[], message: ChatMessage) {
  const index = list.findIndex((item) => item.id === message.id);
  if (index === -1) return [...list, message];
  const next = list.slice();
  next[index] = { ...list[index], ...message };
  return next;
}

export function mergeMessagesById(base: ChatMessage[], incoming: ChatMessage[]) {
  const byId = new Map(base.map((item) => [item.id, item]));
  for (const item of incoming) byId.set(item.id, { ...byId.get(item.id), ...item });
  return Array.from(byId.values()).sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  );
}

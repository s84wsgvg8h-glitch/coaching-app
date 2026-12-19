import { supabase } from "@/lib/supabaseClient";
import type { ChatMessage } from "@/lib/chatUtils";

/** Recent messages shown first; older history loads on demand (scroll or search). */
export const CHAT_INITIAL_MESSAGE_LIMIT = 80;

/** Page size when the user scrolls towards the top of a thread. */
export const CHAT_OLDER_MESSAGE_PAGE_SIZE = 80;

/** Page size when the full history is needed (in-thread search, jump to message). */
export const CHAT_HISTORY_PAGE_SIZE = 500;

export type ChatConversationRef =
  | { kind: "direct"; userId: string; peerUserId: string }
  | { kind: "group"; groupId: string };

function directConversationFilter(currentUserId: string, otherUserId: string) {
  return `and(sender_id.eq.${currentUserId},receiver_id.eq.${otherUserId}),and(sender_id.eq.${otherUserId},receiver_id.eq.${currentUserId})`;
}

export async function loadDirectMessagesRecent(
  currentUserId: string,
  otherUserId: string,
  limit = CHAT_INITIAL_MESSAGE_LIMIT,
) {
  const { data } = await supabase
    .from("messages")
    .select("*")
    .or(directConversationFilter(currentUserId, otherUserId))
    .is("group_id", null)
    .order("created_at", { ascending: false })
    .limit(limit);

  return ((data || []) as ChatMessage[]).reverse();
}

export async function loadDirectMessagesAll(
  currentUserId: string,
  otherUserId: string,
) {
  const { data } = await supabase
    .from("messages")
    .select("*")
    .or(directConversationFilter(currentUserId, otherUserId))
    .is("group_id", null)
    .order("created_at", { ascending: true });

  return (data || []) as ChatMessage[];
}

export async function loadGroupMessagesRecent(
  groupId: string,
  limit = CHAT_INITIAL_MESSAGE_LIMIT,
) {
  const { data } = await supabase
    .from("messages")
    .select("*")
    .eq("group_id", groupId)
    .order("created_at", { ascending: false })
    .limit(limit);

  return ((data || []) as ChatMessage[]).reverse();
}

export async function loadGroupMessagesAll(groupId: string) {
  const { data } = await supabase
    .from("messages")
    .select("*")
    .eq("group_id", groupId)
    .order("created_at", { ascending: true });

  return (data || []) as ChatMessage[];
}

/**
 * One page of messages at or before `before` (oldest first).
 *
 * The cursor is inclusive so messages sharing the exact boundary timestamp are
 * never skipped; callers merge by id, so the boundary message is deduplicated.
 * Throws on a failed request so callers can keep their pagination state.
 */
export async function loadOlderChatMessages(
  conversation: ChatConversationRef,
  before: string,
  limit = CHAT_OLDER_MESSAGE_PAGE_SIZE,
) {
  let query = supabase.from("messages").select("*");

  query =
    conversation.kind === "direct"
      ? query
          .or(
            directConversationFilter(
              conversation.userId,
              conversation.peerUserId,
            ),
          )
          .is("group_id", null)
      : query.eq("group_id", conversation.groupId);

  const { data, error } = await query
    .lte("created_at", before)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error) {
    throw new Error(error.message);
  }

  return ((data || []) as ChatMessage[]).reverse();
}

/** Single message lookup, e.g. a pinned message outside the loaded window. */
export async function loadChatMessageById(messageId: string) {
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("id", messageId)
    .maybeSingle();

  if (error || !data) return null;
  return data as ChatMessage;
}

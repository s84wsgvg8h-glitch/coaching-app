import { supabase } from "@/lib/supabaseClient";
import { getGroupUnreadCount } from "@/lib/chatGroups";
import { getUnreadCountForConversation } from "@/lib/chatUnread";

export type ChatUnreadCounts = {
  direct: Map<string, number>;
  groups: Map<string, number>;
};

type ReadStateIndex = {
  directLastReadAt: Map<string, string>;
  groupLastReadAt: Map<string, string>;
};

function latestTimestamp(current: string | undefined, candidate: unknown) {
  if (typeof candidate !== "string" || !candidate) return current;
  if (!current) return candidate;
  return new Date(candidate) > new Date(current) ? candidate : current;
}

/**
 * Loads every read marker for the user in three queries, instead of two to
 * three lookups per conversation. Returns null when a read-state lookup fails
 * so the caller can fall back to the per-conversation counters.
 */
async function loadReadStateIndex(
  userId: string,
  needsGroups: boolean,
): Promise<ReadStateIndex | null> {
  const [readStates, legacyGroupStates, memberships] = await Promise.all([
    supabase
      .from("chat_read_state")
      .select("peer_user_id, group_id, last_read_at")
      .eq("user_id", userId),
    needsGroups
      ? supabase
          .from("chat_group_read_states")
          .select("group_id, last_read_at")
          .eq("user_id", userId)
      : Promise.resolve({ data: [], error: null }),
    needsGroups
      ? supabase
          .from("chat_group_members")
          .select("group_id, joined_at, created_at")
          .eq("user_id", userId)
      : Promise.resolve({ data: [], error: null }),
  ]);

  if (readStates.error || legacyGroupStates.error) {
    return null;
  }

  // A failed membership lookup is tolerated, exactly like the per-group counter
  // does: the join date then simply does not count as a read marker.
  const membershipRows = memberships.error ? [] : memberships.data || [];

  const directLastReadAt = new Map<string, string>();
  const groupLastReadAt = new Map<string, string>();

  for (const row of readStates.data || []) {
    if (row.peer_user_id) {
      const next = latestTimestamp(
        directLastReadAt.get(row.peer_user_id),
        row.last_read_at,
      );
      if (next) directLastReadAt.set(row.peer_user_id, next);
    } else if (row.group_id) {
      const next = latestTimestamp(
        groupLastReadAt.get(row.group_id),
        row.last_read_at,
      );
      if (next) groupLastReadAt.set(row.group_id, next);
    }
  }

  for (const row of legacyGroupStates.data || []) {
    if (!row.group_id) continue;
    const next = latestTimestamp(
      groupLastReadAt.get(row.group_id),
      row.last_read_at,
    );
    if (next) groupLastReadAt.set(row.group_id, next);
  }

  for (const row of membershipRows as Array<{
    group_id: string | null;
    joined_at?: string | null;
    created_at?: string | null;
  }>) {
    if (!row.group_id) continue;
    let next = latestTimestamp(groupLastReadAt.get(row.group_id), row.joined_at);
    next = latestTimestamp(next, row.created_at);
    if (next) groupLastReadAt.set(row.group_id, next);
  }

  return { directLastReadAt, groupLastReadAt };
}

async function countDirectUnread(
  userId: string,
  peerUserId: string,
  lastReadAt: string | undefined,
) {
  if (lastReadAt) {
    const { count, error } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("sender_id", peerUserId)
      .eq("receiver_id", userId)
      .is("group_id", null)
      .gt("created_at", lastReadAt);

    if (!error) return count || 0;
  }

  const { count, error } = await supabase
    .from("messages")
    .select("*", { count: "exact", head: true })
    .eq("sender_id", peerUserId)
    .eq("receiver_id", userId)
    .is("group_id", null)
    .is("read_at", null);

  if (error) return 0;
  return count || 0;
}

async function countGroupUnread(
  userId: string,
  groupId: string,
  lastReadAt: string | undefined,
) {
  if (!lastReadAt) return 0;

  const { count, error } = await supabase
    .from("messages")
    .select("*", { count: "exact", head: true })
    .eq("group_id", groupId)
    .neq("sender_id", userId)
    .gt("created_at", lastReadAt);

  if (error) return 0;
  return count || 0;
}

/**
 * Unread counts for a set of conversations. Muted conversations must be left
 * out by the caller (they always count as 0).
 */
export async function loadUnreadCountsForConversations(
  userId: string,
  target: { peerUserIds: string[]; groupIds: string[] },
): Promise<ChatUnreadCounts> {
  const direct = new Map<string, number>();
  const groups = new Map<string, number>();

  if (target.peerUserIds.length === 0 && target.groupIds.length === 0) {
    return { direct, groups };
  }

  const index = await loadReadStateIndex(userId, target.groupIds.length > 0);

  const [directCounts, groupCounts] = await Promise.all([
    Promise.all(
      target.peerUserIds.map((peerUserId) =>
        index
          ? countDirectUnread(
              userId,
              peerUserId,
              index.directLastReadAt.get(peerUserId),
            )
          : getUnreadCountForConversation(userId, peerUserId),
      ),
    ),
    Promise.all(
      target.groupIds.map((groupId) =>
        index
          ? countGroupUnread(userId, groupId, index.groupLastReadAt.get(groupId))
          : getGroupUnreadCount(userId, groupId),
      ),
    ),
  ]);

  target.peerUserIds.forEach((peerUserId, position) => {
    direct.set(peerUserId, directCounts[position] ?? 0);
  });
  target.groupIds.forEach((groupId, position) => {
    groups.set(groupId, groupCounts[position] ?? 0);
  });

  return { direct, groups };
}

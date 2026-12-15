import { supabase } from "@/lib/supabaseClient";
import { isAdminRole, isCoachLikeRole } from "@/lib/authRoles";
import { loadBlockedUserIds } from "@/lib/chatBlocks";
import { loadUserChatGroups } from "@/lib/chatGroups";
import {
  getSettingsKey,
  loadAllConversationSettings,
  type ChatConversationSettings,
} from "@/lib/chatSettings";
import { loadUnreadCountsForConversations } from "@/lib/chatUnreadBatch";
import { upsertDirectReadState } from "@/lib/chatReadState";

export const CHAT_UNREAD_CHANGED_EVENT = "chat-unread-changed";

export function notifyChatUnreadChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHAT_UNREAD_CHANGED_EVENT));
  }
}

type ConversationSettingsMap = Record<string, ChatConversationSettings>;

function buildConversationSettingsMap(
  loadedSettings: ChatConversationSettings[],
): ConversationSettingsMap {
  const settingsMap: ConversationSettingsMap = {};

  for (const item of loadedSettings) {
    settingsMap[
      getSettingsKey(
        item.peer_user_id
          ? { peerUserId: item.peer_user_id }
          : { groupId: item.group_id! },
      )
    ] = item;
  }

  return settingsMap;
}

function conversationCountsAsTotal(counts: {
  direct: Map<string, number>;
  groups: Map<string, number>;
}) {
  let total = 0;
  for (const count of counts.direct.values()) total += count;
  for (const count of counts.groups.values()) total += count;
  return total;
}

function isVisibleInChatList(
  settingsMap: ConversationSettingsMap,
  target: { peerUserId: string } | { groupId: string },
) {
  const key = getSettingsKey(target);
  const settings = settingsMap[key];
  if (settings?.muted) return false;
  if (settings?.hidden_at) return false;
  return true;
}

async function loadUserRole(userId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("role, coach_id")
    .eq("id", userId)
    .maybeSingle();

  return {
    role: (data?.role as string) || "atleet",
    coachId: (data?.coach_id as string | null) || null,
  };
}

async function loadVisibleDirectPeerIds(
  userId: string,
  role: string,
  coachId: string | null,
) {
  if (isCoachLikeRole(role)) {
    let contactQuery = supabase.from("profiles").select("id");

    if (isAdminRole(role)) {
      contactQuery = contactQuery
        .eq("role", "coach")
        .neq("id", userId);
    } else {
      contactQuery = contactQuery.eq("role", "atleet").eq("coach_id", userId);
    }

    const { data: profiles } = await contactQuery;
    return (profiles || []).map((row) => row.id as string);
  }

  return coachId ? [coachId] : [];
}

/**
 * Unread total for conversations the chat list can actually show — same peers,
 * groups, mute/hide, and block rules as {@link hydrateChatOverviewUnreadCounts}.
 */
export async function getTotalUnreadMessageCount(
  userId: string,
  roleHint?: string,
) {
  const [profile, settingsRows, blockedPeerIds, groups] = await Promise.all([
    loadUserRole(userId),
    loadAllConversationSettings(userId),
    loadBlockedUserIds(userId),
    loadUserChatGroups(userId),
  ]);

  const role = roleHint || profile.role;

  const settingsMap = buildConversationSettingsMap(settingsRows);
  const blockedSet = new Set(blockedPeerIds);

  const peerUserIds = (
    await loadVisibleDirectPeerIds(userId, role, profile.coachId)
  )
    .filter((peerId) => !blockedSet.has(peerId))
    .filter((peerId) =>
      isVisibleInChatList(settingsMap, { peerUserId: peerId }),
    );

  const groupIds = groups
    .map((group) => group.id)
    .filter((groupId) => isVisibleInChatList(settingsMap, { groupId }));

  const counts = await loadUnreadCountsForConversations(userId, {
    peerUserIds,
    groupIds,
  });

  return conversationCountsAsTotal(counts);
}

export async function getAthleteNotificationCount(athleteId: string) {
  const { data } = await supabase
    .from("profiles")
    .select("coach_id")
    .eq("id", athleteId)
    .maybeSingle();

  const coachId = data?.coach_id as string | undefined;
  if (!coachId) return 0;

  return getUnreadCountForConversation(athleteId, coachId);
}

export async function getUnreadMessageCount(userId: string, roleHint?: string) {
  return getTotalUnreadMessageCount(userId, roleHint);
}

export async function getUnopenedConversationCount(
  userId: string,
  roleHint?: string,
) {
  return getTotalUnreadMessageCount(userId, roleHint);
}

export async function getUnreadCountForConversation(
  userId: string,
  otherUserId: string,
  options?: { muted?: boolean },
) {
  if (options?.muted) {
    return 0;
  }

  const [{ data: readState }, { count: legacyUnreadCount, error: legacyError }] =
    await Promise.all([
      supabase
        .from("chat_read_state")
        .select("last_read_at")
        .eq("user_id", userId)
        .eq("peer_user_id", otherUserId)
        .maybeSingle(),
      supabase
        .from("messages")
        .select("*", { count: "exact", head: true })
        .eq("sender_id", otherUserId)
        .eq("receiver_id", userId)
        .is("group_id", null)
        .is("read_at", null),
    ]);

  if (readState?.last_read_at) {
    const { count, error } = await supabase
      .from("messages")
      .select("*", { count: "exact", head: true })
      .eq("sender_id", otherUserId)
      .eq("receiver_id", userId)
      .is("group_id", null)
      .gt("created_at", readState.last_read_at);

    if (!error) {
      return count || 0;
    }
  }

  if (legacyError) {
    return 0;
  }

  return legacyUnreadCount || 0;
}

export async function markConversationAsRead(
  userId: string,
  otherUserId: string,
) {
  const { data: latestMessage } = await supabase
    .from("messages")
    .select("created_at")
    .eq("sender_id", otherUserId)
    .eq("receiver_id", userId)
    .is("group_id", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  const readAt = latestMessage?.created_at || new Date().toISOString();

  await upsertDirectReadState(userId, otherUserId, readAt);

  await supabase
    .from("messages")
    .update({ read_at: readAt })
    .eq("sender_id", otherUserId)
    .eq("receiver_id", userId)
    .is("group_id", null)
    .is("read_at", null);

  notifyChatUnreadChanged();
}

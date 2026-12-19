import { supabase } from "@/lib/supabaseClient";
import {
  loadUserChatGroups,
  type ChatGroup,
  type ChatGroupListItem,
} from "@/lib/chatGroups";
import {
  getSettingsKey,
  loadAllConversationSettings,
  type ChatConversationSettings,
} from "@/lib/chatSettings";
import { loadUnreadCountsForConversations } from "@/lib/chatUnreadBatch";
import {
  loadDirectMessagePreviews,
  loadGroupMessagePreviews,
} from "@/lib/chatConversationPreviews";
import { isAdminRole, isCoachLikeRole } from "@/lib/authRoles";
import {
  getMessagePreview,
  type ChatMessage,
  type ChatProfile,
} from "@/lib/chatUtils";

export type ChatSettingsMap = Record<string, ChatConversationSettings>;

export type ChatOverviewData = {
  contacts: ChatProfile[];
  groups: ChatGroupListItem[];
  settingsMap: ChatSettingsMap;
};

type LoadChatOverviewOptions = {
  /** Skip per-conversation unread queries for faster first paint. */
  skipUnreadCounts?: boolean;
  /**
   * Reuse the contact and group directory loaded within the last minute and
   * only refresh the message previews. Meant for background refetches.
   */
  reuseDirectory?: boolean;
  /** Settings that are already loaded; skips the settings query. */
  settingsMap?: ChatSettingsMap;
  /**
   * Contacts that are already loaded; skips the contact directory query and
   * only refreshes message previews for these rows.
   */
  contacts?: ChatProfile[];
};

type ContactDirectoryRow = ChatProfile & { coach_id?: string | null };

const PROFILE_LIST_SELECT = "id, full_name, role, avatar_url, coach_id";
const DIRECTORY_TTL_MS = 60_000;

const contactDirectoryCache = new Map<
  string,
  { loadedAt: number; profiles: ContactDirectoryRow[] }
>();
const groupDirectoryCache = new Map<
  string,
  { loadedAt: number; groups: ChatGroup[] }
>();
const inflightSettingsMaps = new Map<string, Promise<ChatSettingsMap>>();

function isFresh(loadedAt: number) {
  return Date.now() - loadedAt < DIRECTORY_TTL_MS;
}

export function buildSettingsMap(loadedSettings: ChatConversationSettings[]) {
  const settingsMap: ChatSettingsMap = {};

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

/**
 * Conversation settings keyed by conversation. Concurrent callers (the chat
 * list and a thread that opens at the same time) share one request.
 */
export function loadConversationSettingsMap(userId: string) {
  const inflight = inflightSettingsMaps.get(userId);
  if (inflight) return inflight;

  const promise = loadAllConversationSettings(userId)
    .then(buildSettingsMap)
    .finally(() => {
      inflightSettingsMaps.delete(userId);
    });

  inflightSettingsMaps.set(userId, promise);
  return promise;
}

/** Drop the cached contact/group directory, e.g. after creating a group. */
export function invalidateChatDirectoryCache(userId: string) {
  for (const key of contactDirectoryCache.keys()) {
    if (key.startsWith(`${userId}:`)) contactDirectoryCache.delete(key);
  }
  groupDirectoryCache.delete(userId);
}

const contactDirectoryInflight = new Map<string, Promise<ContactDirectoryRow[]>>();

async function loadContactDirectory(
  currentUserId: string,
  role: string,
  reuseDirectory: boolean,
) {
  const cacheKey = `${currentUserId}:${role}`;
  const cached = contactDirectoryCache.get(cacheKey);

  if (cached && isFresh(cached.loadedAt) && reuseDirectory) {
    return cached.profiles;
  }

  const inflight = contactDirectoryInflight.get(cacheKey);
  if (inflight) return inflight;

  const promise = (async () => {
    let contactQuery = supabase.from("profiles").select(PROFILE_LIST_SELECT);

    if (isCoachLikeRole(role)) {
      if (isAdminRole(role)) {
        contactQuery = contactQuery
          .eq("role", "coach")
          .neq("id", currentUserId)
          .order("full_name", { ascending: true });
      } else {
        contactQuery = contactQuery.eq("role", "atleet").order("full_name", {
          ascending: true,
        });
        contactQuery = contactQuery.eq("coach_id", currentUserId);
      }
    } else {
      contactQuery = contactQuery.eq("role", "coach").limit(1);
    }

    const { data: profiles } = await contactQuery;
    const rows = (profiles || []) as ContactDirectoryRow[];

    if (profiles && rows.length > 0) {
      contactDirectoryCache.set(cacheKey, {
        loadedAt: Date.now(),
        profiles: rows,
      });
    } else {
      contactDirectoryCache.delete(cacheKey);
    }

    return rows;
  })().finally(() => {
    contactDirectoryInflight.delete(cacheKey);
  });

  contactDirectoryInflight.set(cacheKey, promise);
  return promise;
}

const groupDirectoryInflight = new Map<string, Promise<ChatGroup[]>>();

async function loadGroupDirectory(currentUserId: string, reuseDirectory: boolean) {
  const cached = groupDirectoryCache.get(currentUserId);
  if (cached && isFresh(cached.loadedAt) && reuseDirectory) {
    return cached.groups;
  }

  const inflight = groupDirectoryInflight.get(currentUserId);
  if (inflight) return inflight;

  const promise = (async () => {
    const groups = await loadUserChatGroups(currentUserId);

    if (groups.length > 0) {
      groupDirectoryCache.set(currentUserId, { loadedAt: Date.now(), groups });
    } else {
      groupDirectoryCache.delete(currentUserId);
    }

    return groups;
  })().finally(() => {
    groupDirectoryInflight.delete(currentUserId);
  });

  groupDirectoryInflight.set(currentUserId, promise);
  return promise;
}

/** Contacts with their latest message preview. Unread counts start at 0. */
async function loadOverviewContacts(
  currentUserId: string,
  role: string,
  reuseDirectory: boolean,
  cachedContacts?: ChatProfile[],
): Promise<ChatProfile[]> {
  const profiles =
    cachedContacts && cachedContacts.length > 0
      ? cachedContacts.map((contact) => ({
          id: contact.id,
          full_name: contact.full_name,
          role: contact.role,
          avatar_url: contact.avatar_url,
          coach_id: (contact as ContactDirectoryRow).coach_id,
        }))
      : await loadContactDirectory(currentUserId, role, reuseDirectory);
  const peerIds = profiles.map((profile) => profile.id);
  const previews =
    peerIds.length <= 6
      ? await loadDirectMessagePreviews(currentUserId, peerIds)
      : await loadDirectMessagePreviews(currentUserId);

  return profiles.map((contact) => {
    const lastMessage = previews.get(contact.id);
    const preview = getMessagePreview(lastMessage, currentUserId);
    const existingUnread =
      cachedContacts?.find((item) => item.id === contact.id)?.unreadCount ?? 0;

    return {
      ...contact,
      lastMessage: preview.text,
      lastMessageSender:
        preview.sender ||
        (lastMessage
          ? lastMessage.sender_id === currentUserId
            ? "Jij"
            : contact.full_name
          : ""),
      lastMessageTime: lastMessage?.created_at,
      unreadCount: existingUnread,
    };
  });
}

type OverviewGroupBase = {
  groups: ChatGroup[];
  previews: Map<string, ChatMessage>;
};

async function loadOverviewGroupBase(
  currentUserId: string,
  reuseDirectory: boolean,
): Promise<OverviewGroupBase> {
  const groups = await loadGroupDirectory(currentUserId, reuseDirectory);
  const previews = await loadGroupMessagePreviews(
    groups.map((group) => group.id),
  );

  return { groups, previews };
}

/**
 * Groups with their latest message preview. Sender names already known from
 * the contact list are reused; only unknown senders are looked up.
 */
async function buildOverviewGroups(
  currentUserId: string,
  base: OverviewGroupBase,
  knownNames: Map<string, string>,
): Promise<ChatGroupListItem[]> {
  const senderIds = Array.from(
    new Set(
      base.groups
        .map((group) => base.previews.get(group.id)?.sender_id)
        .filter(
          (senderId): senderId is string =>
            Boolean(senderId) && senderId !== currentUserId,
        ),
    ),
  );

  const senderNames: Record<string, string> = {};
  const unknownSenderIds: string[] = [];

  for (const senderId of senderIds) {
    const knownName = knownNames.get(senderId);
    if (knownName) {
      senderNames[senderId] = knownName;
    } else {
      unknownSenderIds.push(senderId);
    }
  }

  if (unknownSenderIds.length > 0) {
    const { data: senderProfiles } = await supabase
      .from("profiles")
      .select("id, full_name")
      .in("id", unknownSenderIds);

    for (const profile of senderProfiles || []) {
      senderNames[profile.id] = profile.full_name || "Onbekend";
    }
  }

  return base.groups.map((group) => {
    const lastMessage = base.previews.get(group.id);
    const senderName =
      lastMessage && lastMessage.sender_id !== currentUserId
        ? senderNames[lastMessage.sender_id] || "Onbekend"
        : "";
    const preview = getMessagePreview(lastMessage, currentUserId, senderName);

    return {
      ...group,
      lastMessage: preview.text,
      lastMessageSender: preview.sender || senderName || "Groep",
      lastMessageTime: lastMessage?.created_at,
      unreadCount: 0,
    };
  });
}

function buildKnownNames(contacts: ChatProfile[]) {
  const knownNames = new Map<string, string>();
  for (const contact of contacts) {
    if (contact.full_name) knownNames.set(contact.id, contact.full_name);
  }
  return knownNames;
}

export async function loadChatOverview(
  userId: string,
  role: string,
  options: LoadChatOverviewOptions = {},
): Promise<ChatOverviewData> {
  const reuseDirectory = Boolean(options.reuseDirectory);

  // Settings, contacts and groups never depend on each other, so they always
  // load in parallel. Unread counts need the muted flags and run afterwards.
  const [settingsMap, contacts, groupBase] = await Promise.all([
    options.settingsMap
      ? Promise.resolve(options.settingsMap)
      : loadConversationSettingsMap(userId),
    loadOverviewContacts(userId, role, reuseDirectory, options.contacts),
    loadOverviewGroupBase(userId, reuseDirectory),
  ]);

  const groups = await buildOverviewGroups(
    userId,
    groupBase,
    buildKnownNames(contacts),
  );
  const overview: ChatOverviewData = { contacts, groups, settingsMap };

  if (options.skipUnreadCounts) {
    return overview;
  }

  return hydrateChatOverviewUnreadCounts(userId, overview);
}

/** Fill unread badges after the list is already visible. */
export async function hydrateChatOverviewUnreadCounts(
  userId: string,
  data: ChatOverviewData,
): Promise<ChatOverviewData> {
  const unmutedPeerIds = data.contacts
    .filter(
      (contact) =>
        !data.settingsMap[getSettingsKey({ peerUserId: contact.id })]?.muted,
    )
    .map((contact) => contact.id);
  const unmutedGroupIds = data.groups
    .filter(
      (group) => !data.settingsMap[getSettingsKey({ groupId: group.id })]?.muted,
    )
    .map((group) => group.id);

  const counts = await loadUnreadCountsForConversations(userId, {
    peerUserIds: unmutedPeerIds,
    groupIds: unmutedGroupIds,
  });

  return {
    ...data,
    contacts: data.contacts.map((contact) => ({
      ...contact,
      unreadCount: counts.direct.get(contact.id) ?? 0,
    })),
    groups: data.groups.map((group) => ({
      ...group,
      unreadCount: counts.groups.get(group.id) ?? 0,
    })),
  };
}

/**
 * Fresh contact list including unread counts, for explicit refreshes
 * (blocking a user, unmuting a conversation). Bypasses the directory cache.
 */
export async function loadChatContactsWithUnread(
  userId: string,
  role: string,
  settingsMap: ChatSettingsMap,
  blockedUserIds: Iterable<string> = [],
): Promise<ChatProfile[]> {
  const blockedSet = new Set(blockedUserIds);
  const contacts = (await loadOverviewContacts(userId, role, false)).filter(
    (contact) => !blockedSet.has(contact.id),
  );
  const hydrated = await hydrateChatOverviewUnreadCounts(userId, {
    contacts,
    groups: [],
    settingsMap,
  });

  return hydrated.contacts;
}

/**
 * Fresh group list including unread counts, for explicit refreshes (group
 * created or edited). Bypasses the directory cache.
 */
export async function loadChatGroupsWithUnread(
  userId: string,
  settingsMap: ChatSettingsMap,
  knownContacts: ChatProfile[] = [],
): Promise<ChatGroupListItem[]> {
  const groupBase = await loadOverviewGroupBase(userId, false);
  const groups = await buildOverviewGroups(
    userId,
    groupBase,
    buildKnownNames(knownContacts),
  );
  const hydrated = await hydrateChatOverviewUnreadCounts(userId, {
    contacts: [],
    groups,
    settingsMap,
  });

  return hydrated.groups;
}

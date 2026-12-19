"use client";

import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { loadChatOverview, type ChatOverviewData } from "@/lib/chatOverviewLoader";
import { CHAT_UNREAD_CHANGED_EVENT } from "@/lib/chatUnread";
import { queryKeys } from "@/lib/queryKeys";
import { athleteQueryDefaults } from "@/lib/queryOptions";

type QueryClient = ReturnType<typeof useQueryClient>;

/**
 * Loads the chat list. When a list is already cached this is a background
 * refetch, so the contact/group directory from the last minute is reused and
 * only the message previews are refreshed.
 */
export function fetchChatOverview(
  queryClient: QueryClient,
  userId: string,
  role: string,
) {
  const hasCachedOverview = Boolean(
    queryClient.getQueryData<ChatOverviewData>(
      queryKeys.chatOverview(userId, role),
    ),
  );

  return loadChatOverview(userId, role, {
    skipUnreadCounts: true,
    reuseDirectory: hasCachedOverview,
  });
}

export function useChatOverview(userId: string, role: string, enabled = true) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: queryKeys.chatOverview(userId, role),
    queryFn: () => fetchChatOverview(queryClient, userId, role),
    enabled: enabled && Boolean(userId && role),
    initialData: () =>
      userId && role
        ? queryClient.getQueryData<ChatOverviewData>(
            queryKeys.chatOverview(userId, role),
          )
        : undefined,
    ...athleteQueryDefaults,
  });

  useEffect(() => {
    if (!userId || !role) return;

    function handleUnreadChanged() {
      // Never restart a list load that is already running: opening a thread
      // marks it as read, which would otherwise cancel the first list fetch.
      void queryClient.invalidateQueries(
        { queryKey: queryKeys.chatOverview(userId, role) },
        { cancelRefetch: false },
      );
    }

    window.addEventListener(CHAT_UNREAD_CHANGED_EVENT, handleUnreadChanged);
    return () =>
      window.removeEventListener(CHAT_UNREAD_CHANGED_EVENT, handleUnreadChanged);
  }, [queryClient, role, userId]);

  return query;
}

export function prefetchChatOverview(
  queryClient: QueryClient,
  userId: string,
  role: string,
) {
  return queryClient.prefetchQuery({
    queryKey: queryKeys.chatOverview(userId, role),
    queryFn: () => fetchChatOverview(queryClient, userId, role),
    ...athleteQueryDefaults,
  });
}

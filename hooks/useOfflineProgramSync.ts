"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  clearProgramEditQueue,
  dispatchProgramOfflineSyncComplete,
  flushProgramEditQueue,
  getProgramEditQueueCount,
  mirrorProgramEditQueueToIdb,
  PROGRAM_EDIT_QUEUE_CHANGED_EVENT,
  restoreProgramEditQueueFromIdb,
} from "@/lib/offlineProgramEditQueue";

const RETRY_INTERVAL_MS = 20_000;

type OfflineProgramSyncSnapshot = {
  count: number;
  syncing: boolean;
  isOnline: boolean;
};

type OfflineProgramSyncController = {
  getSnapshot: () => OfflineProgramSyncSnapshot;
  subscribe: (listener: () => void) => () => void;
  retry: () => Promise<void>;
  dismiss: () => void;
  refreshCount: () => void;
};

let controller: OfflineProgramSyncController | null = null;

function createOfflineProgramSyncController(): OfflineProgramSyncController {
  let snapshot: OfflineProgramSyncSnapshot = {
    count: 0,
    syncing: false,
    isOnline: typeof navigator === "undefined" ? true : navigator.onLine,
  };
  const listeners = new Set<() => void>();
  let syncing = false;
  let started = false;
  let cleanup: (() => void) | null = null;

  function emit(next: Partial<OfflineProgramSyncSnapshot>) {
    snapshot = { ...snapshot, ...next };
    listeners.forEach((listener) => listener());
  }

  function refreshCount() {
    emit({ count: getProgramEditQueueCount() });
  }

  async function retry() {
    if (syncing) return;
    syncing = true;
    emit({ syncing: true });
    try {
      const result = await flushProgramEditQueue();
      await mirrorProgramEditQueueToIdb();
      refreshCount();
      if (result.synced > 0) {
        dispatchProgramOfflineSyncComplete(result.affectedWeeks);
      }
    } finally {
      syncing = false;
      emit({ syncing: false });
    }
  }

  function dismiss() {
    clearProgramEditQueue();
    void mirrorProgramEditQueueToIdb();
    refreshCount();
  }

  function ensureStarted() {
    if (started || typeof window === "undefined") return;
    started = true;

    void restoreProgramEditQueueFromIdb().then(refreshCount);

    function handleOnline() {
      emit({ isOnline: true });
      void retry();
    }

    function handleOffline() {
      emit({ isOnline: false });
      refreshCount();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void retry();
      }
    }

    function handleQueueChanged() {
      refreshCount();
    }

    void retry();
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener(PROGRAM_EDIT_QUEUE_CHANGED_EVENT, handleQueueChanged);

    const intervalId = window.setInterval(() => {
      if (getProgramEditQueueCount() > 0 && navigator.onLine) {
        void retry();
      }
    }, RETRY_INTERVAL_MS);

    cleanup = () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener(
        PROGRAM_EDIT_QUEUE_CHANGED_EVENT,
        handleQueueChanged,
      );
      window.clearInterval(intervalId);
      started = false;
      cleanup = null;
    };
  }

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      ensureStarted();
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0 && cleanup) {
          cleanup();
        }
      };
    },
    retry,
    dismiss,
    refreshCount,
  };
}

function getController() {
  if (!controller) {
    controller = createOfflineProgramSyncController();
  }
  return controller;
}

/**
 * Shared offline program-edit sync. AppShell and program week pages can both
 * call this without starting duplicate intervals or flushes.
 */
export function useOfflineProgramSync() {
  const active = getController();
  const snapshot = useSyncExternalStore(
    active.subscribe,
    active.getSnapshot,
    active.getSnapshot,
  );

  const retry = useCallback(() => active.retry(), [active]);
  const dismiss = useCallback(() => active.dismiss(), [active]);
  const refreshCount = useCallback(() => active.refreshCount(), [active]);

  return {
    count: snapshot.count,
    syncing: snapshot.syncing,
    isOnline: snapshot.isOnline,
    retry,
    dismiss,
    refreshCount,
  };
}

"use client";

import { useSyncExternalStore } from "react";
import { isNativeCapacitorPlatform } from "@/lib/nativePlatform";

function subscribe() {
  return () => {};
}

function getSnapshot() {
  return isNativeCapacitorPlatform();
}

function getServerSnapshot() {
  return false;
}

export function useIsNativeApp() {
  return useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}

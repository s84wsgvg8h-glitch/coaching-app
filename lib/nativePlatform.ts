type CapacitorWindow = Window & {
  Capacitor?: { isNativePlatform?: () => boolean };
};

/** True only inside the Capacitor shell (`window.Capacitor.isNativePlatform()`). */
export function isNativeCapacitorPlatform() {
  if (typeof window === "undefined") return false;
  return Boolean((window as CapacitorWindow).Capacitor?.isNativePlatform?.());
}

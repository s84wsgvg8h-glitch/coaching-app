const localMediaByRemoteUrl = new Map<string, string>();

/** Keep showing the on-device copy of media we just uploaded instead of re-downloading it. */
export function rememberLocalChatMedia(remoteUrl: string, localUrl: string) {
  if (!remoteUrl || !localUrl) return;
  localMediaByRemoteUrl.set(remoteUrl, localUrl);
}

export function resolveChatMediaSrc(url: string) {
  return localMediaByRemoteUrl.get(url) || url;
}

/**
 * iOS Safari renders a black frame for `preload="metadata"` videos unless a
 * media fragment asks it to seek into the clip.
 */
export function withVideoPosterFrame(url: string) {
  if (!url || url.includes("#")) return url;
  return `${url}#t=0.1`;
}

export function formatMediaDuration(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const total = Math.round(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const paddedSeconds = String(secs).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
  }
  return `${minutes}:${paddedSeconds}`;
}

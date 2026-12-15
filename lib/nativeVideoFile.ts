const VIDEO_EXTENSIONS = new Set([
  "mp4",
  "mov",
  "m4v",
  "webm",
  "mkv",
  "3gp",
  "qt",
]);

function fileExtension(name: string) {
  const parts = name.split(".");
  if (parts.length < 2) return "";
  return parts.pop()?.toLowerCase() || "";
}

/**
 * iOS camera and photo-library picks often arrive as video/quicktime, or with an
 * empty MIME type. Upload paths require a video/* type, so fill that in without
 * reading the bytes.
 */
export function coerceDeviceVideoFile(file: File): File | null {
  if (file.size <= 0) return null;

  const extension = fileExtension(file.name);
  const typeIsVideo = file.type.startsWith("video/");
  const extensionIsVideo = VIDEO_EXTENSIONS.has(extension);
  const genericType =
    file.type === "" ||
    file.type === "application/octet-stream" ||
    file.type === "application/binary";

  if (!typeIsVideo && !extensionIsVideo && !genericType) return null;

  const nextType = typeIsVideo
    ? file.type
    : extension === "mov" || extension === "qt"
      ? "video/quicktime"
      : extension === "webm"
        ? "video/webm"
        : "video/mp4";

  const nextName =
    typeIsVideo || extensionIsVideo
      ? file.name
      : `video-${Date.now()}.${nextType === "video/quicktime" ? "mov" : "mp4"}`;

  if (file.type === nextType && file.name === nextName) return file;

  return new File([file], nextName, {
    type: nextType,
    lastModified: file.lastModified,
  });
}

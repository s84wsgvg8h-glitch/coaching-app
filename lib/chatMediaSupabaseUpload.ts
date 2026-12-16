import { supabase } from "@/lib/supabaseClient";
import { buildStoragePath } from "@/lib/storage/paths";
import { getSupabaseStoragePublicUrl } from "@/lib/storage/supabase";
import type { StorageUploadResult } from "@/lib/storage/types";
import {
  getPublicSupabaseAnonKey,
  getPublicSupabaseUrl,
} from "@/lib/supabasePublicEnv";

const UPLOAD_TIMEOUT_MS = 8 * 60 * 1000;
const UPLOAD_TIMEOUT_MESSAGE =
  "Upload duurde te lang. Probeer opnieuw op wifi of een kleinere video.";

export type ChatUploadOptions = {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
};

function createAbortError() {
  return new DOMException("Upload geannuleerd", "AbortError");
}

function withTimeout<T>(promise: Promise<T>, message: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(message));
    }, UPLOAD_TIMEOUT_MS);

    promise
      .then((value) => {
        window.clearTimeout(timer);
        resolve(value);
      })
      .catch((error) => {
        window.clearTimeout(timer);
        reject(error);
      });
  });
}

function readStorageError(xhr: XMLHttpRequest) {
  try {
    const parsed = JSON.parse(xhr.responseText) as {
      message?: string;
      error?: string;
    };
    return parsed.message || parsed.error || `Upload mislukt (${xhr.status}).`;
  } catch {
    return `Upload mislukt (${xhr.status}).`;
  }
}

/** Same request supabase-js makes, but over XHR so we get upload progress and can abort. */
function uploadObjectWithProgress(params: {
  bucket: string;
  path: string;
  file: File;
  contentType: string;
  accessToken: string;
  options: ChatUploadOptions;
}) {
  const { bucket, path, file, contentType, accessToken, options } = params;
  const endpoint = `${getPublicSupabaseUrl()}/storage/v1/object/${bucket}/${encodeURI(path)}`;

  return new Promise<void>((resolve, reject) => {
    if (options.signal?.aborted) {
      reject(createAbortError());
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open("POST", endpoint);
    xhr.timeout = UPLOAD_TIMEOUT_MS;
    xhr.setRequestHeader("authorization", `Bearer ${accessToken}`);
    xhr.setRequestHeader("apikey", getPublicSupabaseAnonKey());
    xhr.setRequestHeader("content-type", contentType);
    xhr.setRequestHeader("cache-control", "max-age=3600");
    xhr.setRequestHeader("x-upsert", "false");

    const handleAbort = () => xhr.abort();
    options.signal?.addEventListener("abort", handleAbort, { once: true });
    const cleanup = () =>
      options.signal?.removeEventListener("abort", handleAbort);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        options.onProgress?.(event.loaded / event.total);
      }
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        options.onProgress?.(1);
        resolve();
        return;
      }
      reject(new Error(readStorageError(xhr)));
    };
    xhr.onerror = () => {
      cleanup();
      reject(new Error("Upload mislukt. Controleer je verbinding."));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(new Error(UPLOAD_TIMEOUT_MESSAGE));
    };
    xhr.onabort = () => {
      cleanup();
      reject(createAbortError());
    };

    xhr.send(file);
  });
}

/**
 * Upload chat media straight to Supabase Storage from the client.
 * Works reliably on iOS/Capacitor (no cross-origin R2 PUT, no Vercel multipart loop).
 */
export async function uploadChatMediaViaSupabase(
  userId: string,
  file: File,
  options: ChatUploadOptions = {},
): Promise<StorageUploadResult> {
  const { bucket, path } = buildStoragePath("chat-media", userId, file.name);
  const contentType = file.type || "application/octet-stream";

  const { data: sessionData } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;

  if (accessToken && typeof XMLHttpRequest !== "undefined") {
    await uploadObjectWithProgress({
      bucket,
      path,
      file,
      contentType,
      accessToken,
      options,
    });
  } else {
    const uploadResult = await withTimeout(
      supabase.storage.from(bucket).upload(path, file, {
        contentType,
        cacheControl: "3600",
        upsert: false,
      }),
      UPLOAD_TIMEOUT_MESSAGE,
    );

    if (uploadResult.error) {
      throw new Error(uploadResult.error.message);
    }
  }

  return {
    url: getSupabaseStoragePublicUrl(bucket, path),
    path,
    bucket,
    provider: "supabase",
    contentType,
    size: file.size,
  };
}

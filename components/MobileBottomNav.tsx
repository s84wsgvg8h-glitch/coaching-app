"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Dumbbell, Home, MessageCircle } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { useLocale } from "@/components/LocaleProvider";
import { useAthleteTrainingHref } from "@/hooks/useAthleteProgramEntry";
import { prefetchChatOverview } from "@/hooks/useChatOverview";
import { isActiveNavPath } from "@/lib/navigation";
import { prefetchProgramWeekFromHref } from "@/lib/prefetchProgramWeekFromHref";

const athleteMobileLinkKeys = [
  { key: "training", href: "/programs", icon: Dumbbell, labelKey: "nav.training" },
  { key: "home", href: "/dashboard", icon: Home, labelKey: "nav.home" },
  { key: "chat", href: "/chat", icon: MessageCircle, labelKey: "nav.chat" },
] as const;

const leadingNavLinks = athleteMobileLinkKeys.slice(0, 2);
const trailingNavLinks = athleteMobileLinkKeys.slice(2);

export default function MobileBottomNav() {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { userId, role } = useAuth();
  const { t } = useLocale();
  const { href: trainingHref } = useAthleteTrainingHref(
    userId,
    role === "atleet" && Boolean(userId),
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!trainingHref || trainingHref === "/programs") return;
    router.prefetch(trainingHref);
  }, [router, trainingHref]);

  const closePreview = useCallback(() => {
    const current = previewUrlRef.current;
    if (current) URL.revokeObjectURL(current);
    previewUrlRef.current = null;
    setPreviewUrl(null);
  }, []);

  function prefetchTraining() {
    if (!userId || !role) return;
    if (trainingHref && trainingHref !== "/programs") {
      void prefetchProgramWeekFromHref(queryClient, trainingHref, {
        userId,
        role,
      });
      router.prefetch(trainingHref);
    }
  }

  function prefetchHome() {
    router.prefetch("/dashboard");
  }

  function prefetchProfile() {
    if (!userId || !role) return;
    router.prefetch("/profile");
  }

  function prefetchData() {
    router.prefetch("/data");
  }

  function prefetchChat() {
    if (!userId || !role) return;
    void prefetchChatOverview(queryClient, userId, role);
    void import("@/components/chat/ChatApp");
    router.prefetch("/chat");
  }

  function handleCameraFile(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0] ?? null;
    input.value = "";

    if (!file || file.size <= 0) return;

    const url = URL.createObjectURL(file);
    const previous = previewUrlRef.current;
    if (previous) URL.revokeObjectURL(previous);
    previewUrlRef.current = url;
    setPreviewUrl(url);
  }

  function renderLink(item: (typeof athleteMobileLinkKeys)[number]) {
    const href =
      item.key === "training" && trainingHref ? trainingHref : item.href;
    const active = isActiveNavPath(pathname, item.href);
    const Icon = item.icon;

    return (
      <Link
        key={item.key}
        href={href}
        prefetch
        onTouchStart={
          item.key === "training"
            ? prefetchTraining
            : item.key === "chat"
              ? prefetchChat
              : item.key === "home"
                ? prefetchHome
                : undefined
        }
        onMouseEnter={
          item.key === "home"
            ? prefetchProfile
            : item.key === "training"
              ? prefetchData
              : undefined
        }
        aria-current={active ? "page" : undefined}
        className={`athlete-mobile-tab-bar__item min-h-11 ${
          active ? "is-active" : ""
        }`}
      >
        <span className="athlete-mobile-tab-bar__icon-wrap">
          <Icon className="h-5 w-5" strokeWidth={active ? 2.25 : 1.75} />
        </span>
        <span className="athlete-mobile-tab-bar__label">{t(item.labelKey)}</span>
      </Link>
    );
  }

  return (
    <>
      <nav
        className="athlete-mobile-tab-bar fixed inset-x-0 bottom-0 z-40 lg:hidden"
        aria-label={t("nav.mobileAthlete")}
      >
        <div className="grid grid-cols-4">
          {leadingNavLinks.map((item) => renderLink(item))}
          <label className="athlete-mobile-tab-bar__item athlete-mobile-tab-bar__item--camera relative min-h-11 cursor-pointer">
            <input
              type="file"
              accept="video/*"
              capture="environment"
              className="absolute inset-0 z-10 h-full min-h-11 w-full cursor-pointer opacity-0 outline-none"
              aria-label={t("nav.camera")}
              onChange={handleCameraFile}
            />
            <span className="athlete-mobile-tab-bar__icon-wrap pointer-events-none">
              <Camera className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </span>
            <span className="athlete-mobile-tab-bar__label pointer-events-none">
              {t("nav.camera")}
            </span>
          </label>
          {trailingNavLinks.map((item) => renderLink(item))}
        </div>
      </nav>
      {previewUrl ? (
        <AthleteCameraPreviewSheet
          url={previewUrl}
          title={t("nav.video")}
          closeLabel={t("common.close")}
          onClose={closePreview}
        />
      ) : null}
    </>
  );
}

function AthleteCameraPreviewSheet({
  url,
  title,
  closeLabel,
  onClose,
}: {
  url: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
}) {
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[80] lg:hidden">
      <button
        type="button"
        className="absolute inset-0 bg-[var(--app-overlay)]"
        aria-label={closeLabel}
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="athlete-camera-preview-title"
        className="absolute inset-x-0 bottom-0 flex max-h-[90dvh] flex-col overflow-hidden rounded-t-2xl border border-app-border bg-app-surface shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-app-border px-4 py-3">
          <h2
            id="athlete-camera-preview-title"
            className="text-base font-semibold text-app-text"
          >
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="app-btn-secondary app-focus-ring min-h-11 px-4"
          >
            {closeLabel}
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <video
            src={url}
            controls
            playsInline
            preload="metadata"
            className="max-h-[min(60dvh,28rem)] w-full rounded-xl bg-black"
          />
        </div>
      </div>
    </div>
  );
}

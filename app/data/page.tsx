"use client";

import { Suspense, useCallback, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import AppShell from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { PageContainer, PageHeader } from "@/components/ui/design-system";
import { PageLoading } from "@/components/ui/Skeleton";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  RawDataViewLazy,
  StatisticsViewLazy,
} from "@/components/data/DataPageLazyPanels";
import DeloadSuggestionBanner from "@/components/data/DeloadSuggestionBanner";

type DataTab = "statistieken" | "ruwe-data";

function DataPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const embeddedInChat = searchParams.get("embedded") === "chat";
  const tabParam = searchParams.get("tab");
  const athleteParam = searchParams.get("athlete") || "";
  const { userId, role, loading: authLoading } = useAuth();

  useEffect(() => {
    document.title = "Statistieken";
  }, []);

  useEffect(() => {
    if (tabParam === "team" || tabParam === "performance") {
      const params = new URLSearchParams(searchParams.toString());
      params.set("tab", "statistieken");
      router.replace(`/data?${params.toString()}`, { scroll: false });
    }
  }, [tabParam, router, searchParams]);

  const isCoach = isCoachLikeRole(role);
  const activeTab: DataTab =
    tabParam === "ruwe-data" && isCoach ? "ruwe-data" : "statistieken";

  const replaceDataParams = useCallback(
    (mutate: (params: URLSearchParams) => void) => {
      const params = new URLSearchParams(searchParams.toString());
      mutate(params);
      const query = params.toString();
      router.replace(query ? `/data?${query}` : "/data", { scroll: false });
    },
    [router, searchParams],
  );

  function switchTab(tab: DataTab) {
    replaceDataParams((params) => {
      params.set("tab", tab);
    });
  }

  const handleAthleteChange = useCallback(
    (athleteId: string) => {
      replaceDataParams((params) => {
        if (athleteId) {
          params.set("athlete", athleteId);
        } else {
          params.delete("athlete");
        }
      });
    },
    [replaceDataParams],
  );

  if (embeddedInChat) {
    return (
      <main className="min-h-full bg-app-bg">
        <RawDataViewLazy
          embeddedInUnifiedPage
          athleteId={athleteParam}
          onAthleteChange={handleAthleteChange}
        />
      </main>
    );
  }

  if (authLoading) {
    return (
      <AppShell>
        <PageContainer size="full">
          <PageLoading label="Data laden…" />
        </PageContainer>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <PageContainer size="full">
        {!isCoach ? <PageHeader title="Statistieken" /> : null}

        {activeTab === "statistieken" ? (
          <>
            {!isCoach && userId ? (
              <DeloadSuggestionBanner athleteId={userId} />
            ) : null}
            <StatisticsViewLazy
              embedded
              athleteId={athleteParam}
              onAthleteChange={handleAthleteChange}
            />
            {isCoach ? (
              <div className="mt-10 flex w-full justify-center pb-2 sm:pb-4">
                <button
                  type="button"
                  onClick={() => switchTab("ruwe-data")}
                  className="app-btn-secondary app-focus-ring min-h-11 w-full max-w-xs px-6 text-sm font-semibold sm:w-auto"
                >
                  Ruwe data
                </button>
              </div>
            ) : null}
          </>
        ) : (
          <>
            <div className="mb-4">
              <button
                type="button"
                onClick={() => switchTab("statistieken")}
                className="app-focus-ring inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-app-muted transition hover:bg-app-surface-hover hover:text-app-text"
              >
                <ChevronLeft className="h-4 w-4 shrink-0" aria-hidden="true" />
                Overzicht
              </button>
            </div>
            <RawDataViewLazy
              embeddedInUnifiedPage
              athleteId={athleteParam}
              onAthleteChange={handleAthleteChange}
            />
          </>
        )}
      </PageContainer>
    </AppShell>
  );
}

export default function DataPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <PageContainer size="full">
            <PageLoading label="Data laden…" />
          </PageContainer>
        </AppShell>
      }
    >
      <DataPageInner />
    </Suspense>
  );
}

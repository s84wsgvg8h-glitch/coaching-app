"use client";

import "@/styles/organisatie.css";
import { Suspense, useCallback, useEffect, useState } from "react";
import AppShell from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import OrganisationAthletesPanel from "@/components/coach/OrganisationAthletesPanel";
import { PageContainer, PageHeader, Panel } from "@/components/ui/design-system";
import { isCoachLikeRole } from "@/lib/authRoles";
import {
  loadCoachOrganisationOverview,
  type CoachOrganisationRow,
} from "@/lib/coachOrganisationOverview";

export default function OrganisatiePage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <PageContainer size="full">
            <Panel>Laden...</Panel>
          </PageContainer>
        </AppShell>
      }
    >
      <OrganisatiePageContent />
    </Suspense>
  );
}

function OrganisatiePageContent() {
  const { userId: authUserId, role: authRole, loading: authLoading } = useAuth();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CoachOrganisationRow[]>([]);
  const [coachId, setCoachId] = useState("");

  useEffect(() => {
    document.title = "Organisatie";
  }, []);

  const loadRows = useCallback(async (userId: string, role: string) => {
    const overview = await loadCoachOrganisationOverview(userId, role);
    setRows(overview);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (authLoading) return;

    async function init() {
      if (!authUserId) {
        window.location.href = "/login";
        return;
      }

      if (!isCoachLikeRole(authRole)) {
        window.location.href = "/dashboard";
        return;
      }

      setCoachId(authUserId);
      await loadRows(authUserId, authRole || "coach");
    }

    void init();
  }, [authLoading, authRole, authUserId, loadRows]);

  return (
    <AppShell>
      <PageContainer size="full">
        <PageHeader
          title="Organisatie"
          description="Ledenadministratie van de vereniging. Coaching-atleten staan er ook in; nieuwe leden voeg je toe zonder app-account."
        />

        {loading || !coachId ? (
          <Panel>Laden...</Panel>
        ) : (
          <OrganisationAthletesPanel
            coachId={coachId}
            rows={rows}
            onRowsChange={setRows}
          />
        )}
      </PageContainer>
    </AppShell>
  );
}

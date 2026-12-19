"use client";

import { useEffect } from "react";
import AppShell from "@/components/AppShell";
import { useAuth } from "@/components/AuthProvider";
import { PageContainer, Panel } from "@/components/ui/design-system";
import { isCoachLikeRole } from "@/lib/authRoles";

export default function CompetitionChecklistPage() {
  const { userId, role, loading } = useAuth();

  useEffect(() => {
    document.title = "Wedstrijd checklist";
  }, []);

  useEffect(() => {
    if (loading) return;

    if (!userId) {
      window.location.href = "/login";
      return;
    }

    if (isCoachLikeRole(role)) {
      window.location.href = "/profile?section=settings";
      return;
    }

    window.location.href = "/meet-week";
  }, [loading, role, userId]);

  return (
    <AppShell>
      <PageContainer size="full">
        <Panel>
          <p className="text-sm text-app-muted">Doorverwijzen naar meet-week...</p>
        </Panel>
      </PageContainer>
    </AppShell>
  );
}

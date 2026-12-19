"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect } from "react";
import { trackEvent } from "@/lib/analytics";
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarDays,
  Shirt,
  type LucideIcon,
} from "lucide-react";
import "@/styles/athlete-dashboard.css";
import FillTodayCta from "@/components/dashboard/FillTodayCta";
import AthleteTodosHabitsWidget from "@/components/dashboard/AthleteTodosHabitsWidget";
import AthleteDashboardKpiRow from "@/components/dashboard/AthleteDashboardKpiRow";
import { dashboardFirstName } from "@/lib/dashboardGreeting";
import HenkAccountSwitch from "@/components/dashboard/HenkAccountSwitch";

const widgetFallback = () => (
  <div className="min-h-[6rem] animate-pulse rounded-2xl bg-app-surface" />
);

const DashboardAgenda = dynamic(
  () => import("@/components/DashboardAgenda"),
  { loading: widgetFallback, ssr: false },
);
const GoalsProgressWidget = dynamic(
  () => import("@/components/dashboard/GoalsProgressWidget"),
  { loading: widgetFallback, ssr: false },
);
const AthleteInboxPanel = dynamic(
  () => import("@/components/dashboard/AthleteInboxPanel"),
  { loading: widgetFallback, ssr: false },
);

type DesktopQuickLink = {
  href: string;
  label: string;
  icon: LucideIcon;
};

const DESKTOP_QUICK_LINKS: DesktopQuickLink[] = [
  { href: "/data", icon: BarChart3, label: "Data" },
  { href: "/invulscore", icon: Activity, label: "Invulscore" },
  { href: "/merch", icon: Shirt, label: "Merch" },
  { href: "/meet-week", icon: CalendarDays, label: "Meet-week" },
  { href: "/kennisbank", icon: BookOpen, label: "Kennisbank" },
];

type AthleteDashboardProps = {
  userId: string;
  fullName: string;
  role: string;
  weeklyFillScore: number | null;
  fillScoreLoading?: boolean;
  programHref?: string | null;
  programLoading?: boolean;
  hasProgram?: boolean;
};

export default function AthleteDashboard({
  userId,
  fullName,
  role,
  weeklyFillScore,
  fillScoreLoading = false,
  programHref = null,
  programLoading = false,
  hasProgram = true,
}: AthleteDashboardProps) {
  const programLabel = hasProgram ? "Week actief" : "Geen programma";
  const firstName = dashboardFirstName(fullName);

  useEffect(() => {
    trackEvent("dashboard_view", { role: "atleet" });
  }, []);

  return (
    <div className="athlete-dashboard athlete-dashboard--mobile-fit w-full">
      <div className="athlete-dashboard-mobile-column lg:hidden">
        <div className="athlete-dashboard-mobile-primary">
          <div className="athlete-dashboard-mobile-stage">
            <div className="athlete-dashboard-mobile-hero">
              <p className="athlete-dashboard-mobile-greeting">Hey {firstName} 👋</p>
              <div className="mt-2 flex justify-center">
                <HenkAccountSwitch />
              </div>
              <div className="athlete-dashboard-mobile-hero-actions">
                <div className="athlete-dashboard-bento-cta">
                  <FillTodayCta
                    athleteId={userId}
                    variant="athlete"
                    surface="mobile"
                    programHref={programHref}
                    programLoading={programLoading}
                    hasProgram={hasProgram}
                  />
                </div>
              </div>
            </div>

            <section
              className="athlete-dashboard-stats-dock"
              aria-label="stats"
            >
              <Link
                href="/statistics"
                className="athlete-dashboard-stats-btn app-focus-ring"
              >
                stats
              </Link>
            </section>
          </div>
        </div>
      </div>

      <div className="athlete-dashboard-cockpit hidden lg:flex">
        <div className="athlete-dashboard-cockpit-kpi">
          <AthleteDashboardKpiRow
            athleteId={userId}
            weeklyFillScore={weeklyFillScore}
            fillScoreLoading={fillScoreLoading}
            activeProgramLabel={programLabel}
            hasProgram={hasProgram}
          />
        </div>

        <div className="athlete-dashboard-cockpit-grid">
          <div className="athlete-dashboard-cockpit-cta">
            <FillTodayCta
              athleteId={userId}
              variant="athlete"
              surface="desktop"
              programHref={programHref}
              programLoading={programLoading}
              hasProgram={hasProgram}
            />
          </div>

          <div className="athlete-dashboard-cockpit-inbox">
            <AthleteInboxPanel athleteId={userId} />
          </div>

          <div className="athlete-dashboard-cockpit-agenda">
            <DashboardAgenda role={role} userId={userId} variant="athlete" />
          </div>

          <div className="athlete-dashboard-cockpit-goals">
            <GoalsProgressWidget athleteId={userId} variant="athlete" />
          </div>

          <div className="athlete-dashboard-cockpit-todos">
            <AthleteTodosHabitsWidget athleteId={userId} />
          </div>
        </div>

        <section className="athlete-dashboard-cockpit-apps" aria-label="Meer in de app">
          <p className="athlete-dashboard-cockpit-apps-label">Meer in de app</p>
          <div className="athlete-dashboard-app-pills">
            {DESKTOP_QUICK_LINKS.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="athlete-dashboard-app-pill app-focus-ring"
                >
                  <Icon aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}

"use client";

import {
  formatDashboardDate,
  formatDashboardGreetingTitle,
} from "@/lib/dashboardGreeting";

type CoachCockpitHeaderProps = {
  fullName: string;
};

export default function CoachCockpitHeader({
  fullName,
}: CoachCockpitHeaderProps) {
  return (
    <header className="dashboard-search-greeting">
      <h1 className="dashboard-search-greeting-title">
        {formatDashboardGreetingTitle(fullName)}
      </h1>
      <p className="dashboard-search-greeting-sub">{formatDashboardDate()}</p>
    </header>
  );
}

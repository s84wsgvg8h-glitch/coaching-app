"use client";

import {
  dashboardFirstName,
  getDashboardGreeting,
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
        {getDashboardGreeting()}, {dashboardFirstName(fullName)} 👋
      </h1>
    </header>
  );
}

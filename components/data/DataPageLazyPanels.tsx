"use client";

import dynamic from "next/dynamic";

function PanelFallback({ label }: { label: string }) {
  return (
    <div className="ui-panel animate-pulse py-8 text-center text-sm text-app-muted">
      {label}
    </div>
  );
}

export const StatisticsViewLazy = dynamic(
  () => import("@/components/StatisticsView"),
  {
    loading: () => <PanelFallback label="Statistieken laden…" />,
  },
);

export const RawDataViewLazy = dynamic(() => import("@/components/RawDataView"), {
  loading: () => <PanelFallback label="Ruwe data laden…" />,
});

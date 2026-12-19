import Link from "next/link";

type AthleteProgressTab = "data" | "video";

/**
 * Subtle secondary nav between Statistieken and Video's.
 * Kept for any remaining call sites; primary athlete Statistieken page no longer uses tabs.
 */
export default function AthleteProgressTabs({
  active,
}: {
  active: AthleteProgressTab;
}) {
  const tabs: Array<{ id: AthleteProgressTab; href: string; label: string }> = [
    { id: "data", href: "/data", label: "Statistieken" },
    { id: "video", href: "/video-gallery", label: "Video's" },
  ];

  return (
    <div className="mb-4 -mx-1 overflow-x-auto px-1 scrollbar-none">
      <div className="inline-flex min-w-full gap-1 rounded-xl bg-app-surface p-1 shadow-sm sm:flex-wrap">
        {tabs.map((tab) => (
          <Link
            key={tab.id}
            href={tab.href}
            className={`min-h-11 rounded-lg px-4 py-2 text-sm font-bold transition ${
              active === tab.id
                ? "bg-app-text text-app-bg"
                : "text-app-muted hover:bg-app-bg"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

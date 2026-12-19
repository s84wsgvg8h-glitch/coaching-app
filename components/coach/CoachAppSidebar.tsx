"use client";

import "@/styles/dashboard-coach.css";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BookOpen,
  Building2,
  CreditCard,
  Home,
  LineChart,
  ListChecks,
  MessageCircle,
  Shirt,
  Users,
  Library,
  Video,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import LimitlessLogo from "@/components/brand/LimitlessLogo";
import { useCoachNavBadges } from "@/hooks/useCoachNavBadges";
import { isCoachLikeRole } from "@/lib/authRoles";
import { isActiveNavPath } from "@/lib/navigation";

type SidebarLink = {
  href: string;
  label: string;
  icon: React.ReactNode;
  badge?: number;
  children?: SidebarLink[];
};

function CoachSidebarLink({
  link,
  pathname,
  nested = false,
  related = false,
}: {
  link: SidebarLink;
  pathname: string;
  nested?: boolean;
  related?: boolean;
}) {
  const active = isActiveNavPath(pathname, link.href);

  return (
    <Link
      href={link.href}
      prefetch
      aria-current={active ? "page" : undefined}
      className={`coach-app-sidebar-link app-focus-ring${
        nested ? " coach-app-sidebar-link--child" : ""
      }${active ? " is-active" : ""}${related ? " has-active-child" : ""}`}
    >
      <span className="coach-app-sidebar-link-icon">{link.icon}</span>
      <span className="coach-app-sidebar-link-label min-w-0 truncate">
        {link.label}
      </span>
      {link.badge && link.badge > 0 ? (
        <span className="coach-app-sidebar-badge">
          {link.badge > 99 ? "99+" : link.badge}
        </span>
      ) : null}
    </Link>
  );
}

export default function CoachAppSidebar() {
  const pathname = usePathname();
  const { userId, role } = useAuth();
  const badges = useCoachNavBadges(userId, role || "");

  if (!userId || !isCoachLikeRole(role)) return null;

  // Kennisbank sits under Bibliotheek. Merch sits under Organisatie.
  const links: SidebarLink[] = [
    {
      href: "/dashboard",
      label: "Dashboard",
      icon: <Home className="h-[18px] w-[18px]" strokeWidth={1.75} />,
    },
    {
      href: "/athletes",
      label: "Atleten",
      icon: <Users className="h-[18px] w-[18px]" strokeWidth={1.75} />,
      badge: badges.pendingAthletes > 0 ? badges.pendingAthletes : undefined,
    },
    {
      href: "/chat",
      label: "Chat",
      icon: <MessageCircle className="h-[18px] w-[18px]" strokeWidth={1.75} />,
      badge: badges.chat > 0 ? badges.chat : undefined,
    },
    {
      href: "/todo",
      label: "To-do",
      icon: <ListChecks className="h-[18px] w-[18px]" strokeWidth={1.75} />,
      badge: badges.todo > 0 ? badges.todo : undefined,
    },
    {
      href: "/vereniging",
      label: "Vereniging",
      icon: <Building2 className="h-[18px] w-[18px]" strokeWidth={1.75} />,
    },
    {
      href: "/data",
      label: "Data",
      icon: <LineChart className="h-[18px] w-[18px]" strokeWidth={1.75} />,
    },
    {
      href: "/video-review",
      label: "Video review",
      icon: <Video className="h-[18px] w-[18px]" strokeWidth={1.75} />,
      badge: badges.videoReview > 0 ? badges.videoReview : undefined,
    },
    {
      href: "/oefeningenbibliotheek",
      label: "Bibliotheek",
      icon: <Library className="h-[18px] w-[18px]" strokeWidth={1.75} />,
      children: [
        {
          href: "/kennisbank",
          label: "Kennisbank",
          icon: <BookOpen className="h-[18px] w-[18px]" strokeWidth={1.75} />,
        },
      ],
    },
    {
      href: "/organisatie",
      label: "Organisatie",
      icon: <Building2 className="h-[18px] w-[18px]" strokeWidth={1.75} />,
      children: [
        {
          href: "/merch",
          label: "Merch",
          icon: <Shirt className="h-[18px] w-[18px]" strokeWidth={1.75} />,
        },
      ],
    },
  ];

  return (
    <aside className="coach-app-sidebar coach-app-sidebar--pinned" aria-label="Coach navigatie">
      <div className="coach-app-sidebar-brand">
        <LimitlessLogo className="w-full max-w-full" />
      </div>
      <nav className="coach-app-sidebar-nav-root flex-1">
        <ul className="coach-app-sidebar-nav">
          {links.map((link) => {
            const related =
              link.children?.some((child) => isActiveNavPath(pathname, child.href)) ??
              false;

            return (
              <li key={link.href} className="min-w-0">
                <CoachSidebarLink link={link} pathname={pathname} related={related} />
                {link.children?.length ? (
                  <ul className="coach-app-sidebar-subnav">
                    {link.children.map((child) => (
                      <li key={child.href} className="min-w-0">
                        <CoachSidebarLink link={child} pathname={pathname} nested />
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="coach-app-sidebar-footer">
        <Link href="/betalingen" className="coach-app-sidebar-plan app-focus-ring">
          <CreditCard className="h-4 w-4 shrink-0 text-app-accent" strokeWidth={1.75} />
          <span className="coach-app-sidebar-footer-text min-w-0 flex-1">
            <span className="block text-[12px] font-semibold text-app-text">
              Betalingen
            </span>
            <span className="block text-[10px] text-app-muted">
              Prijzen en abonnementen
            </span>
          </span>
        </Link>
      </div>
    </aside>
  );
}

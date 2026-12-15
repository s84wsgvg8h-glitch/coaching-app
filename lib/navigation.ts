import { isCoachLikeRole } from "@/lib/authRoles";

export type NavLink = {
  href: string;
  icon: string;
  title: string;
  description: string;
  badge?: number;
  children?: NavLink[];
};

const COACH_KENNISBANK_LINK: NavLink = {
  href: "/kennisbank",
  icon: "📚",
  title: "Kennisbank & AI-vragen",
  description: "Curated kennis en atleten-AI vragen.",
};

const COACH_MERCH_LINK: NavLink = {
  href: "/merch",
  icon: "👕",
  title: "Merch",
  description: "Teamkleding en merchandise.",
};

/** Search and command palette stay flat; sidebar hierarchy uses `children`. */
export function flattenNavLinks(links: NavLink[]): NavLink[] {
  const flat: NavLink[] = [];

  for (const link of links) {
    const { children, ...item } = link;
    flat.push(item);
    if (children?.length) flat.push(...flattenNavLinks(children));
  }

  return flat;
}

function visibleNavLinks(links: NavLink[], excluded: Set<string>): NavLink[] {
  const visible: NavLink[] = [];

  for (const link of links) {
    const children = link.children?.length
      ? visibleNavLinks(link.children, excluded)
      : [];

    if (excluded.has(link.href)) {
      visible.push(...children);
      continue;
    }

    visible.push(
      children.length > 0 ? { ...link, children } : { ...link, children: undefined },
    );
  }

  return visible;
}

export function getNavLinks(
  role: string,
  pendingCount = 0,
  chatUnreadCount = 0,
): NavLink[] {
  const coachLinks: NavLink[] = [
    {
      href: "/dashboard",
      icon: "🏠",
      title: "Dashboard",
      description: "Kies een atleet en start met coachen.",
    },
    {
      href: "/vereniging",
      icon: "🏛️",
      title: "Vereniging",
      description: "Clubleden, dopingstatus en wedstrijdkalender.",
    },
    {
      href: "/data",
      icon: "📈",
      title: "Data",
      description: "Statistieken, grafieken en ruwe data.",
    },
    {
      href: "/oefeningenbibliotheek",
      icon: "📖",
      title: "Oefeningenbibliotheek",
      description: "Uitlegvideo's per oefening.",
      children: [COACH_KENNISBANK_LINK],
    },
    {
      href: "/betalingen",
      icon: "💳",
      title: "Betalingen",
      description: "Maandprijzen en Stripe-abonnementen per atleet.",
    },
    {
      href: "/organisatie",
      icon: "🏢",
      title: "Organisatie",
      description: "Geboortedata en lidnummers van alle atleten.",
      children: [COACH_MERCH_LINK],
    },
    {
      href: "/limitless-data",
      icon: "📊",
      title: "Limitless Data",
      description: "Voeg atleten toe en beheer lidgegevens.",
    },
  ];

  const athleteLinks: NavLink[] = [
    {
      href: "/dashboard",
      icon: "🏠",
      title: "Dashboard",
      description: "Ga terug naar het dashboard.",
    },
    {
      href: "/data",
      icon: "📈",
      title: "Statistieken",
      description: "Bekijk je trainingsstatistieken.",
    },
    {
      href: "/meet-week",
      icon: "🏁",
      title: "Meet-week",
      description: "Countdown, checklist en wedstrijdinfo.",
    },
    {
      href: "/merch",
      icon: "👕",
      title: "Merch",
      description: "Teamkleding bestellen.",
    },
    {
      href: "/chat",
      icon: "💬",
      title: "Chat met coach",
      description: "Stel vragen aan je coach.",
      badge: chatUnreadCount,
    },
  ];

  const adminLinks: NavLink[] = [
    {
      href: "/admin",
      icon: "🛡️",
      title: "Admin",
      description: "Bekijk alle geregistreerde gebruikers.",
    },
  ];

  if (role === "admin") {
    const adminExcluded = new Set([
      "/video-gallery",
      "/limitless-data",
      "/programs",
      "/invulscore",
      "/data",
      "/merch",
      "/athletes",
      "/oefeningenbibliotheek",
      "/video-review",
      "/meet-week",
    ]);

    return [...visibleNavLinks(coachLinks, adminExcluded), ...adminLinks];
  }

  return isCoachLikeRole(role) ? coachLinks : athleteLinks;
}

export type NavGroup = {
  label: string;
  links: NavLink[];
};

const COACH_GROUP_MAP: Record<string, NavGroup["label"]> = {
  "/dashboard": "Main",
  "/kennisbank": "Coaching",
  "/vereniging": "Coaching",
  "/planning": "Coaching",
  "/meet-week": "Coaching",
  "/data": "Data",
  "/oefeningenbibliotheek": "Data",
  "/video-review": "Data",
  "/video-gallery": "Data",
  "/programs": "Data",
  "/merch": "Admin",
  "/betalingen": "Admin",
  "/organisatie": "Admin",
  "/limitless-data": "Admin",
  "/admin": "Admin",
};

export function getNavGroups(
  role: string,
  pendingCount = 0,
  chatUnreadCount = 0,
): NavGroup[] {
  const links = getNavLinks(role, pendingCount, chatUnreadCount);
  const order: NavGroup["label"][] = ["Main", "Coaching", "Data", "Admin"];
  const buckets = new Map<NavGroup["label"], NavLink[]>();

  for (const link of links) {
    const label = COACH_GROUP_MAP[link.href] || "Main";
    if (!buckets.has(label)) buckets.set(label, []);
    buckets.get(label)!.push(link);
  }

  if (!isCoachLikeRole(role)) {
    return [{ label: "Main", links }];
  }

  return order
    .filter((label) => (buckets.get(label)?.length || 0) > 0)
    .map((label) => ({ label, links: buckets.get(label)! }));
}

export function isActiveNavPath(pathname: string, href: string) {
  if (href === "/dashboard") {
    return pathname === "/dashboard";
  }

  if (href === "/profile") {
    return (
      pathname === "/profile" ||
      pathname.startsWith("/profile?") ||
      pathname.startsWith("/settings/")
    );
  }

  if (href === "/athletes") {
    return (
      pathname === "/athletes" ||
      pathname.startsWith("/athletes/") ||
      pathname === "/atleten-overzicht" ||
      pathname === "/athlete-profiles" ||
      pathname.startsWith("/profile/")
    );
  }

  if (href === "/kennisbank") {
    return pathname === "/kennisbank" || pathname === "/ai-vragen" || pathname.startsWith("/kennisbank/");
  }

  // Nested pages keep their own active state. Parent routes stay on their own path.
  if (href === "/oefeningenbibliotheek") {
    return (
      pathname === "/oefeningenbibliotheek" ||
      pathname.startsWith("/oefeningenbibliotheek/")
    );
  }

  if (href === "/organisatie") {
    return pathname === "/organisatie" || pathname.startsWith("/organisatie/");
  }

  if (href === "/data") {
    return (
      pathname === "/data" ||
      pathname === "/statistics" ||
      pathname === "/raw-data" ||
      pathname === "/video-gallery" ||
      pathname === "/video-review" ||
      pathname === "/programs" ||
      pathname.startsWith("/programs/")
    );
  }

  if (href === "/meet-week") {
    return pathname === "/meet-week" || pathname === "/wedstrijd-checklist";
  }

  if (href === "/programs") {
    return pathname === "/programs" || pathname.startsWith("/programs/");
  }

  if (href === "/betalingen") {
    return pathname === "/betalingen" || pathname === "/coach/subscriptions";
  }

  if (href === "/settings/competition-checklist") {
    return (
      pathname === "/settings/competition-checklist" ||
      pathname === "/wedstrijd-checklist"
    );
  }

  return pathname === href || pathname.startsWith(`${href}/`);
}

const PAGE_TITLE_OVERRIDES: Record<string, string> = {
  "/intake": "Intake",
  "/signup": "Account",
  "/login": "Inloggen",
  "/invulscore": "Invulscore",
  "/doelen": "Doelen",
  "/planning": "Planning",
  "/atleten-overzicht": "Atleten overzicht",
  "/athlete-profiles": "Atleten profielen",
  "/organisatie": "Organisatie",
  "/vereniging": "Vereniging",
  "/coach/subscriptions": "Betalingen",
  "/ai-vragen": "AI-vragen",
  "/statistics": "Statistieken",
  "/raw-data": "Ruwe data",
};

function findNavLinkByHref(links: NavLink[], href: string): NavLink | undefined {
  for (const link of links) {
    if (link.href === href) return link;
    if (link.children?.length) {
      const child = findNavLinkByHref(link.children, href);
      if (child) return child;
    }
  }

  return undefined;
}

function findActiveNavLink(links: NavLink[], pathname: string): NavLink | undefined {
  for (const link of links) {
    if (link.children?.length) {
      const child = findActiveNavLink(link.children, pathname);
      if (child) return child;
    }
    if (isActiveNavPath(pathname, link.href)) return link;
  }

  return undefined;
}

export function getPageTitle(pathname: string, role: string) {
  const links = getNavLinks(role);

  if (
    pathname === "/kennisbank" ||
    pathname.startsWith("/kennisbank/") ||
    pathname === "/ai-vragen"
  ) {
    const kennisbank = findNavLinkByHref(links, "/kennisbank");
    if (kennisbank) return kennisbank.title;
  }

  if (pathname === "/merch" || pathname.startsWith("/merch/")) {
    const merch = findNavLinkByHref(links, "/merch");
    if (merch) return merch.title;
  }

  const match = findActiveNavLink(links, pathname);
  if (match) return match.title;

  for (const [prefix, title] of Object.entries(PAGE_TITLE_OVERRIDES)) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return title;
    }
  }

  if (pathname.startsWith("/profile/")) return "Atleet profiel";
  if (pathname.startsWith("/programs/")) return "Programma";
  if (pathname.startsWith("/athletes/")) return "Atleet hub";
  if (pathname === "/athletes") return "Atleten";

  return "Dashboard";
}

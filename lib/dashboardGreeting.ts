export function getDashboardGreeting(date = new Date()) {
  const hour = date.getHours();
  // Morning no longer prefixes the dashboard heading. Afternoon and evening still do.
  if (hour < 12) return "";
  if (hour < 18) return "Goedemiddag";
  return "Goedenavond";
}

export function dashboardFirstName(fullName: string) {
  return fullName.split(/\s+/)[0] || fullName || "Coach";
}

export function formatDashboardGreetingTitle(
  fullName: string,
  date = new Date(),
) {
  const firstName = dashboardFirstName(fullName);
  const greeting = getDashboardGreeting(date);
  if (!greeting) return `${firstName} 👋`;
  return `${greeting}, ${firstName} 👋`;
}

export function formatDashboardDate(date = new Date()) {
  return new Intl.DateTimeFormat("nl-NL", {
    weekday: "long",
    day: "numeric",
    month: "long",
  }).format(date);
}

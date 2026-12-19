export const queryKeys = {
  athleteProgramEntry: (athleteId: string, actingUserId: string) =>
    ["athlete-program-entry", athleteId, actingUserId] as const,
  athleteFillScore: (athleteId: string) =>
    ["athlete-fill-score", athleteId] as const,
  athleteCoachChatPreview: (athleteId: string) =>
    ["athlete-coach-chat-preview", athleteId] as const,
  notificationCount: (userId: string, role: string) =>
    ["notification-count", userId, role] as const,
  chatOverview: (userId: string, role: string) =>
    ["chat-overview", userId, role] as const,
  programWeekCore: (blockId: string, weekId: string) =>
    ["program-week-core", blockId, weekId] as const,
  athleteDashboardItems: (athleteId: string) =>
    ["athlete-dashboard-items", athleteId] as const,
  coachCalendarEvents: (coachId: string) =>
    ["coach-calendar-events", coachId] as const,
  coachTodos: (coachId: string, role?: string) =>
    ["coach-todos", coachId, role ?? ""] as const,
  coachNavBadges: (coachId: string, role: string) =>
    ["coach-nav-badges", coachId, role] as const,
  coachDashboard: (coachId: string, role: string) =>
    ["coach-dashboard", coachId, role] as const,
  teamEngagement: (coachId: string, role: string) =>
    ["team-engagement", coachId, role] as const,
  teamFillScores: (coachId: string, isAdmin: boolean) =>
    ["team-fill-scores", coachId, isAdmin] as const,
  nextWeekProgramsNeeded: (coachId: string, isAdmin: boolean) =>
    ["next-week-programs-needed", coachId, isAdmin] as const,
  knkfCoachRegistrationNeeds: (coachId: string) =>
    ["knkf-coach-registration-needs", coachId] as const,
  verenigingTodos: (coachId: string) =>
    ["vereniging-todos", coachId] as const,
  coachProgramAthletes: (coachId: string) =>
    ["coach-program-athletes", coachId] as const,
  programHierarchy: (userId: string, role: string, athleteId: string) =>
    ["program-hierarchy", userId, role, athleteId] as const,
  programOutline: (userId: string, role: string, athleteId: string) =>
    ["program-outline", userId, role, athleteId] as const,
  programWeekDetail: (athleteId: string, weekId: string) =>
    ["program-week-detail", athleteId, weekId] as const,
  programAthleteDirectory: (userId: string, role: string) =>
    ["program-athlete-directory", userId, role] as const,
  coachOrgContext: (coachId: string) =>
    ["coach-org-context", coachId] as const,
  commandPalette: (userId: string, role: string) =>
    ["command-palette", userId, role] as const,
} as const;

import { NextResponse } from "next/server";
import { assertCoachLike } from "@/lib/coachApiAuth";
import {
  enrichClubMembersWithAthleteProfiles,
  fetchKnkfClubMembers,
  isKnkfClubPortalConfigured,
} from "@/lib/knkfClubMembers";
import { applyAthleteScope, type CoachOrgContext } from "@/lib/orgAthleteScope";

export async function GET(request: Request) {
  try {
    const access = await assertCoachLike(request);

    if (!access.db || !access.userId) {
      return NextResponse.json({ error: access.error }, { status: 401 });
    }

    if (!isKnkfClubPortalConfigured()) {
      return NextResponse.json(
        {
          error:
            "KNKF clubportaal is niet geconfigureerd. Stel KNKF_CLUB_PORTAL_A en KNKF_CLUB_PORTAL_CODE in (of KNKF_CLUB_PORTAL_URL).",
          configured: false,
          members: [],
        },
        { status: 503 },
      );
    }

    const refresh =
      new URL(request.url).searchParams.get("refresh") === "1" ||
      new URL(request.url).searchParams.get("refresh") === "true";

    const result = await fetchKnkfClubMembers({ bypassCache: refresh });

    const { data: coachProfile } = await access.db
      .from("profiles")
      .select("role, organization_id")
      .eq("id", access.userId)
      .maybeSingle();

    const ctx: CoachOrgContext = {
      coachId: access.userId,
      role: coachProfile?.role || "",
      organizationId: coachProfile?.organization_id ?? null,
    };

    let athletesQuery = access.db
      .from("profiles")
      .select("id, full_name, lidnummer, geboortedatum")
      .eq("role", "atleet");
    athletesQuery = applyAthleteScope(athletesQuery, ctx);

    const { data: athletes } = await athletesQuery;
    const members = enrichClubMembersWithAthleteProfiles(
      result.members,
      athletes || [],
    );

    return NextResponse.json({
      configured: true,
      ...result,
      members,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Clubleden ophalen mislukt.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

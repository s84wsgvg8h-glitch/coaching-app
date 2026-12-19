import AppShellRouteLoading from "@/components/loading/AppShellRouteLoading";
import { AthleteGenericPageSkeleton } from "@/components/mobile/AthleteMobileSkeletons";

export default function WedstrijdChecklistLoading() {
  return (
    <AppShellRouteLoading>
      <AthleteGenericPageSkeleton rows={3} />
    </AppShellRouteLoading>
  );
}

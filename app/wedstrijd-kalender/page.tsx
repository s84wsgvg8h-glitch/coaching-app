import { redirect } from "next/navigation";

/** Calendar lives on /vereniging; keep this route for old bookmarks. */
export default function WedstrijdKalenderPage() {
  redirect("/vereniging");
}

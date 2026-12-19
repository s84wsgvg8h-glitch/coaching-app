"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { loadAthletePendingForm, type AthletePendingForm } from "@/lib/coachForms";

const AthleteCoachFormModal = dynamic(
  () => import("@/components/forms/AthleteCoachFormModal"),
  { ssr: false },
);

const SKIP_PREFIXES = ["/login", "/signup", "/intake", "/pending-approval"];

export default function AthleteCoachFormPrompt() {
  const pathname = usePathname();
  const { userId, role, loading } = useAuth();
  const [form, setForm] = useState<AthletePendingForm | null>(null);
  const [checked, setChecked] = useState(false);

  const skip =
    SKIP_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));

  useEffect(() => {
    if (loading || skip || role !== "atleet" || !userId) {
      setForm(null);
      setChecked(true);
      return;
    }

    let cancelled = false;
    setChecked(false);

    void loadAthletePendingForm(userId).then((pending) => {
      if (cancelled) return;
      setForm(pending);
      setChecked(true);
    });

    return () => {
      cancelled = true;
    };
  }, [loading, userId, role, pathname, skip]);

  if (!checked || !form || !userId) {
    return null;
  }

  return (
    <AthleteCoachFormModal
      athleteId={userId}
      form={form}
      onDone={() => {
        setForm(null);
        void loadAthletePendingForm(userId).then(setForm);
      }}
    />
  );
}
import { supabase } from "@/lib/supabaseClient";

export type AthleteSetUpsertRow = {
  program_exercise_id: string;
  athlete_id: string;
  set_number: number;
  reps: string | null;
  weight: string | null;
  rpe: string | null;
};

export function isAthleteSetRowEmpty(
  row: Pick<AthleteSetUpsertRow, "reps" | "weight" | "rpe">,
) {
  return !(
    row.reps?.trim() ||
    row.weight?.trim() ||
    row.rpe?.trim()
  );
}

export async function upsertAthleteSetRow(row: AthleteSetUpsertRow) {
  const { error } = await supabase.from("athlete_exercise_sets").upsert(row, {
    onConflict: "program_exercise_id,athlete_id,set_number",
  });
  return { error };
}

/**
 * Persist a set row. When all athlete fields are empty (cascade clear / wipe),
 * delete the row so prescribed coach values cannot silently re-enter metrics.
 */
export async function upsertOrDeleteAthleteSetRow(row: AthleteSetUpsertRow) {
  if (isAthleteSetRowEmpty(row)) {
    return deleteAthleteSetRow(row);
  }
  return upsertAthleteSetRow(row);
}

export async function deleteAthleteSetRow(
  row: Pick<
    AthleteSetUpsertRow,
    "program_exercise_id" | "athlete_id" | "set_number"
  >,
) {
  const { error } = await supabase
    .from("athlete_exercise_sets")
    .delete()
    .eq("program_exercise_id", row.program_exercise_id)
    .eq("athlete_id", row.athlete_id)
    .eq("set_number", row.set_number);
  return { error };
}

export function setRowKey(row: Pick<AthleteSetUpsertRow, "program_exercise_id" | "athlete_id" | "set_number">) {
  return `${row.program_exercise_id}:${row.athlete_id}:${row.set_number}`;
}

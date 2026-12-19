/**
 * Ghost set cells show a cascaded value until the athlete edits them.
 * On focus we hide that value so the field looks empty; on blur we skip
 * persist when they left without typing (still a ghost).
 */

export function getAthleteSetInputDisplayValue(
  rawValue: string | null | undefined,
  isGhost: boolean,
  ghostDisplayClearedForField: boolean,
): string {
  if (isGhost && ghostDisplayClearedForField) return "";
  return rawValue || "";
}

export function shouldSkipAthleteGhostBlurSave(options: {
  hadClearedGhostDisplay: boolean;
  value: string;
  isGhost: boolean;
}): boolean {
  return (
    options.hadClearedGhostDisplay &&
    !options.value.trim() &&
    options.isGhost
  );
}
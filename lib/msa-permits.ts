// Keep saved agreement values stable; the editor presents three payment choices.
export const msaPermitValues = [
  "No permit required",
  "Owner obtains and pays",
  "Premium Remodel obtains; owner pays fees",
  "Premium Remodel obtains and pays",
] as const;
export type MsaPermitValue = (typeof msaPermitValues)[number];

const permitChoices = [
  { value: "Owner obtains and pays", label: "Owner pays" },
  { value: "Premium Remodel obtains and pays", label: "Premium Remodel pays" },
  { value: "No permit required", label: "No permits" },
] as const;

export function msaPermitChoices(
  current: string,
): { value: MsaPermitValue; label: string }[] {
  return permitChoices.map((choice) => ({
    ...choice,
    // The old split-responsibility option belongs under Owner pays. Preserve
    // its exact wording until the user explicitly chooses another option.
    value:
      choice.label === "Owner pays" &&
      current === "Premium Remodel obtains; owner pays fees"
        ? current
        : choice.value,
  }));
}

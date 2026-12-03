/**
 * Numeric slider keys of `Adjustments`.
 *
 * This is the contract between the Rust `suggest_adjustments` command and the
 * React sliders: a suggestion key must be one of these, otherwise applying it
 * would silently write to an unrelated field. `scripts/check-parity.mjs`
 * asserts the Rust whitelist and this list stay identical.
 */
export type NumericKey =
  | "exposure"
  | "contrast"
  | "highlights"
  | "shadows"
  | "temperature"
  | "tint"
  | "vibrance"
  | "saturation"
  | "clarity"
  | "grain"
  | "skinProtection"
  | "tone";

export const NUMERIC_KEYS: readonly NumericKey[] = [
  "exposure",
  "contrast",
  "highlights",
  "shadows",
  "temperature",
  "tint",
  "vibrance",
  "saturation",
  "clarity",
  "grain",
  "skinProtection",
  "tone",
];

export function isNumericKey(value: unknown): value is NumericKey {
  return (
    typeof value === "string" &&
    (NUMERIC_KEYS as readonly string[]).includes(value)
  );
}

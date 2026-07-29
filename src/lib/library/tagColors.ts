/**
 * Tag color palette. These are CONTENT, not theme tokens: the chosen color
 * is persisted on the tag row in the local database and must stay stable
 * across scheme changes — like the watermark ink in config/tools.ts, this
 * file is on the hex-guardrail allowlist (see fyredocs_app/DESIGN.md).
 * Hues picked to stay readable as 12px dots/chips on both schemes.
 */
export const TAG_COLORS = [
  '#e05252',
  '#e08a3c',
  '#d4b13f',
  '#4fa361',
  '#4a90c4',
  '#7d6bc4',
  '#c45a9e',
] as const;

/** Deterministic next color: cycles by how many tags already exist. */
export const nextTagColor = (existingCount: number): string =>
  TAG_COLORS[existingCount % TAG_COLORS.length];

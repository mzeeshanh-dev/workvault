/**
 * Categorical series colours for charts on WorkVault's dark surfaces, in fixed order (never
 * cycled). Validated with the dataviz palette checker against #181D19 and #202620 for all
 * pairs: lightness band, chroma, CVD separation (ΔE ≥ 12.8), normal vision (ΔE ≥ 19.4) and
 * 3:1 contrast. Charts show at most three series; more fold into "Other" or separate charts.
 */
export const SERIES_COLORS = ["#e76624", "#338ced", "#00a888"] as const;

export const CHART_INK = {
  grid: "#2a312a",
  axis: "#6f756b",
  text: "#A0A69B",
  surface: "#181D19",
} as const;

import type { Call } from "@/lib/mock";

// UP is a YES (green), DOWN is a NO (red). Every call or side in the UI goes through these helpers.
// Class names are written out in full so Tailwind generates them (lib/ is in the content globs).
export const sideLabel = (c: Call) => (c === "UP" ? "YES" : c === "DOWN" ? "NO" : "—");
export const sideText = (c: Call) => (c === "UP" ? "text-yes" : c === "DOWN" ? "text-no" : "text-muted");
export const sideBg = (c: Call) => (c === "UP" ? "bg-yes" : c === "DOWN" ? "bg-no" : "bg-muted");
export const sideBorder = (c: Call) => (c === "UP" ? "border-yes" : c === "DOWN" ? "border-no" : "border-rule");

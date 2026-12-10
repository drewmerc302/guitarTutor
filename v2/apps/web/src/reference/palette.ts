import type { MarkerColorKey, ToneRole } from "@gt/contracts";

// Stub: replaced by the real palette in the feature commit.
const todo = (): never => {
  throw new Error("not implemented");
};

export const GREY = { fill: "", stroke: "", text: "" };
export const colorFor: (key: MarkerColorKey) => string = todo;
export const toneRoleColor: (role: ToneRole) => string = todo;
export const textColorOn: (fill: string) => "#000000" | "#ffffff" = todo;

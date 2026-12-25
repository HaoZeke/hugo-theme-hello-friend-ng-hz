// The colors that a cover can have.

export interface Colors {
  ground: string;
  /** For the text, and for most of the drawing. */
  ink: string;
  /** For what stands out. */
  accent: string;
}

export const COLORS: ReadonlyMap<string, Colors> = new Map([
  ["night", { ground: "#12213a", ink: "#f2e9d8", accent: "#f0b44c" }],
  ["petrol", { ground: "#0e4250", ink: "#f2e9d8", accent: "#f08a5d" }],
  ["wine", { ground: "#5c1a2b", ink: "#f4e8dc", accent: "#f0a58f" }],
  ["forest", { ground: "#1d4634", ink: "#f1ead6", accent: "#e3c14f" }],
  ["plum", { ground: "#3a2347", ink: "#f3e8ea", accent: "#e8a0b4" }],
  ["graphite", { ground: "#26292e", ink: "#efebe3", accent: "#7cc4bb" }],
  ["brick", { ground: "#a63f26", ink: "#fbeedd", accent: "#ffd27a" }],
  ["ochre", { ground: "#d69a2d", ink: "#251a0c", accent: "#fff3d6" }],
  ["sand", { ground: "#ecdcc0", ink: "#22304a", accent: "#b93a22" }],
  ["bone", { ground: "#f4efe4", ink: "#1d1c1a", accent: "#b93a22" }],
  ["sage", { ground: "#b7c4a7", ink: "#1c3527", accent: "#a63f26" }],
  ["sky", { ground: "#a9c6d8", ink: "#10283b", accent: "#a63f26" }],
  ["rose", { ground: "#e5b9ab", ink: "#44182a", accent: "#1c4f6b" }],
]);

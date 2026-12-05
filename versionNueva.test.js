import { describe, it, expect } from "vitest";
import { hayVersionNueva } from "./versionNueva.js";

describe("versión nueva del sistema", () => {
  it("solo avisa si la publicada es otra", () => {
    expect(hayVersionNueva("2026-12-05T19:00:00.000Z", "2026-12-05T20:00:00.000Z")).toBe(true);
    expect(hayVersionNueva("2026-12-05T19:00:00.000Z", "2026-12-05T19:00:00.000Z")).toBe(false);
  });
  it("sin dato (sin señal o en desarrollo) nunca recarga", () => {
    expect(hayVersionNueva("", "2026-12-05T20:00:00.000Z")).toBe(false);
    expect(hayVersionNueva("2026-12-05T19:00:00.000Z", "")).toBe(false);
  });
});

import { describe, it, expect } from "vitest";
import { precisionDeTipos } from "./functions/lib/precisionLugar.js";
describe("qué tan exacto es un lugar de Google", () => {
  it("una zona (estado, ciudad, colonia, CP) nunca es un punto de entrega", () => {
    expect(precisionDeTipos(["administrative_area_level_1", "political"])).toBe("zona");    // «Michoacán»
    expect(precisionDeTipos(["locality", "political"])).toBe("zona");
    expect(precisionDeTipos(["sublocality_level_1", "political"])).toBe("zona");
    expect(precisionDeTipos(["postal_code"])).toBe("zona");
    expect(precisionDeTipos([])).toBe("zona");
  });
  it("dirección con número o negocio: exacta; solo la calle: calle", () => {
    expect(precisionDeTipos(["street_address"])).toBe("exacta");
    expect(precisionDeTipos(["premise"])).toBe("exacta");
    expect(precisionDeTipos(["store", "point_of_interest", "establishment"])).toBe("exacta");
    expect(precisionDeTipos(["route"])).toBe("calle");
  });
});

import { describe, it, expect } from "vitest";
import { decidirCara, nuevasReferencias, textoAlertaCara } from "./functions/lib/caras.js";

describe("verificación de cara", () => {
  it("decide con sus fotos y las de los demás", () => {
    expect(decidirCara({ propias: [0.62, 0.71, 0.5], otras: [0.4, 0.3] })).toEqual({ resultado: "coincide", parecido: 0.71, parecidoOtro: 0.4 });
    expect(decidirCara({ propias: [0.5, 0.54], otras: [0.3] }).resultado).toBe("dudosa");                // muy poco parecido
    expect(decidirCara({ propias: [0.58, 0.57], otras: [0.56] }).resultado).toBe("dudosa");              // se parece igual a otro chofer
    expect(decidirCara({ hayCara: false }).resultado).toBe("sin_cara");
    expect(decidirCara({ propias: [0.7] }).resultado).toBe("sin_referencia");
  });
  it("solo guarda como referencia las que coinciden (máximo 5)", () => {
    expect(nuevasReferencias([1, 2, 3, 4, 5], 6, "coincide")).toEqual([2, 3, 4, 5, 6]);
    expect(nuevasReferencias([1, 2], 3, "dudosa")).toEqual([1, 2]);
  });
  it("texto de la alerta", () => {
    expect(textoAlertaCara({ nombre: "VICTOR", fecha: "2026-12-12", resultado: "dudosa", parecido: 0.42, parecidoOtro: 0.5, otroNombre: "ISRAEL" }))
      .toBe("VICTOR · entrada 2026-12-12: la selfie se parece 42% a sus fotos anteriores y 50% a las de ISRAEL. Revisa que sea él.");
    expect(textoAlertaCara({ resultado: "coincide", parecido: 0.8 })).toBe("");
  });
});

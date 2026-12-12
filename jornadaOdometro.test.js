import { describe, it, expect } from "vitest";
import { ultimaLecturaUnidad, errorKmEntrada, compararFotosJornada } from "./functions/lib/jornadaReglas.js";

describe("odómetro de la entrada", () => {
  it("la última lectura ya no se envenena con un error de captura", () => {
    // Datos reales de LH23826: 190,942 (debía ser 19,942) y 1,234,567 se colaron antes.
    const j = [{ fecha: "2026-11-25", odometroKm: 190942 }, { fecha: "2026-11-26", odometroKm: 0, odometroFinalKm: 1234567 },
      { fecha: "2026-12-08", odometroKm: 10631, odometroFinalKm: 10635 }, { fecha: "2026-12-04", odometroKm: 15774, odometroFinalKm: 15775 }];
    expect(ultimaLecturaUnidad(j).km).toBe(10635);
    expect(ultimaLecturaUnidad([{ fecha: "2026-12-10", odometroKm: 15775, odometroFinalKm: 15908 }]).km).toBe(15908);
    expect(ultimaLecturaUnidad([])).toBeNull();
  });
  it("avisa si el número no cuadra (otra placa o un dígito de más o de menos)", () => {
    expect(errorKmEntrada(15908, { km: 15908 }, "KV1043A")).toBe("");
    expect(errorKmEntrada(105209, { km: 10635 }, "LH23826")).toMatch(/LH23826 marcaba 10,635 km y escribiste 105,209/);
    expect(errorKmEntrada(599, { km: 10635 }, "LH23826")).toMatch(/Revisa el tablero/);
    expect(errorKmEntrada(15000, null)).toBe("");
    expect(errorKmEntrada(0, { km: 10 })).toMatch(/Escribe/);
  });
  it("compara lo que leyó la IA en las fotos", () => {
    expect(compararFotosJornada({ placa: "LH23826", km: 105209 }, { placasLegibles: true, placa: "77-AA-7Z", tableroLegible: true, km: 105210 })).toEqual(["en la foto las placas dicen 77AA7Z, pero eligió LH23826"]);
    expect(compararFotosJornada({ placa: "KV1043A", km: 15908 }, { placasLegibles: true, placa: "KV-1043-A", tableroLegible: true, km: 1590 })).toEqual(["en la foto el tablero marca 1,590 km, pero escribió 15,908"]);
    expect(compararFotosJornada({ placa: "KV1043A", km: 15908 }, { placasLegibles: false, placa: null, tableroLegible: false, km: null })).toEqual([]);
    expect(compararFotosJornada({ placa: "KV1043A" }, { placasLegibles: true, placa: "KV1O43A" })).toEqual([]);   // una letra mal leída no cuenta
  });
});

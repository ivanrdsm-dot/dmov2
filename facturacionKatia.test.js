import { describe, expect, it } from "vitest";
import { DOMParser } from "@xmldom/xmldom";
import { zipSync, strToU8 } from "fflate";
import { porFacturar, avisoPorFacturar, foliosCotizacion, facturaDelServicio, facturaParaServicio, correoCorte, conceptoFactura, diaTerminado } from "./functions/lib/porFacturar.js";
import { parseCfdi } from "./cfdi.js";
import { agruparArchivos, planearImportacion, camposDesdeCfdi, facturaNuevaDesdeCfdi } from "./importarCfdi.js";
import { cosasRaras } from "./centroMando.ts";

class P extends DOMParser { constructor(){ super({ onError: (_l, m) => { throw new Error(m); } }); } }
const HOY = "2026-12-14";
const ts = iso => ({ toMillis: () => Date.parse(iso + "T18:00:00Z") });
const srv = (folio, o = {}) => ({ id: "id-" + folio, folio, estado: "Entregada", empresa: "SCJ", fechaServicio: "2026-12-01", estadoTs: { Entregada: ts("2026-12-01") }, ...o });
const conCot = (o = {}) => ({ cotizacionId: "c1", cotizacionFolio: "COT-2026-0013", cotizacionEstado: "Aceptada", precio: 4300, ...o });

describe("folios de cotización", () => {
  it("lee folios sueltos, listas y rangos", () => {
    const s = foliosCotizacion("Servicios de noviembre (COT-SCJ-2026-053 a 056), COT-2026-0011 y COT-2026-0034");
    expect([...s]).toEqual(["COT-SCJ-2026-053", "COT-SCJ-2026-054", "COT-SCJ-2026-055", "COT-SCJ-2026-056", "COT-2026-0011", "COT-2026-0034"]);
    expect([...foliosCotizacion("COT-SCJ-2026-050 Rev. 1")]).toEqual(["COT-SCJ-2026-050"]);
  });
  it("prefiere la factura que nombra la cotización tal cual sobre la que la trae en un rango", () => {
    const facturas = [
      { id: "rango", status: "Pagada", cfdiFolio: "A2076", servicio: "13 servicios (COT-SCJ-2026-053 a 068)" },
      { id: "sola", status: "Pagada", cfdiFolio: "A2074", servicio: "COT-SCJ-2026-061, Compra de Raid" },
    ];
    expect(facturaDelServicio(srv("BIT-1", { cotizacionReferencia: "COT-SCJ-2026-061" }), facturas).factura.id).toBe("sola");
    expect(facturaDelServicio(srv("BIT-2", { cotizacionReferencia: "COT-SCJ-2026-055" }), facturas).factura.id).toBe("rango");
  });
  it("no cuenta facturas canceladas", () => {
    const f = [{ id: "x", status: "Cancelada", servicio: "COT-2026-0013" }];
    expect(facturaDelServicio(srv("S", conCot()), f)).toBeNull();
  });
});

describe("lista Por facturar", () => {
  const facturas = [{ id: "f1", status: "Pendiente", cfdiFolio: "A2080", servicio: "COT-2026-0007, Distribución Canon" }];
  const servicios = [
    srv("SRV-1", conCot()),                                                            // listo, 13 días
    srv("SRV-2", { cotizacionId: "c2", cotizacionEstado: "Propuesta" }),               // falta cotización
    srv("SRV-3", conCot({ cotizacionEstado: "Aprobada" })),                            // falta enviarla
    srv("SRV-4", conCot({ precio: 0 })),                                               // falta precio
    srv("SRV-5", conCot({ cotizacionFolio: "COT-2026-0007" })),                       // ya en A2080, sin ligar
    srv("SRV-6", { facturaId: "f1", facturaEstado: "Pendiente" }),                     // ligado: no sale
    srv("BIT-7", { historico: true }),                                                 // histórico de bitácora
    srv("SRV-8", conCot({ estado: "En ruta" })),                                       // no ha terminado
    srv("SRV-9", conCot({ estadoTs: { Entregada: ts("2026-12-12") } })),               // listo, 2 días
    srv("SRV-10", { noSeFactura: "Cortesía" }),                                        // el director dijo que no se factura
  ];
  const r = porFacturar(servicios, facturas, HOY);
  it("separa listos, sin cotización, ya facturados sin ligar e históricos", () => {
    expect(r.listos.map(f => f.folio)).toEqual(["SRV-1", "SRV-9"]);
    expect(r.faltaCotizacion.map(f => [f.folio, f.motivo])).toEqual([["SRV-2", "falta_cotizacion"], ["SRV-3", "falta_enviar_cotizacion"], ["SRV-4", "falta_precio"]]);
    expect(r.sinLigar.map(f => [f.folio, f.factura.folio])).toEqual([["SRV-5", "A2080"]]);
    expect(r.historicos.map(f => f.folio)).toEqual(["BIT-7"]);
    expect(r.montoListos).toBe(8600);
  });
  it("cuenta los días desde que terminó y avisa pasados 7", () => {
    expect(r.listos[0].dias).toBe(13);
    expect(r.atrasados.map(f => f.folio)).toEqual(["SRV-1", "SRV-2", "SRV-3", "SRV-4"]);
    const a = avisoPorFacturar(r);
    expect(a.titulo).toBe("4 servicios terminados hace más de 7 días sin factura");
    expect(a.detalle).toMatch(/^3 sin cotización lista · SRV-1 \(13 d\)/);
    expect(avisoPorFacturar(porFacturar([srv("S", conCot({ estadoTs: { Entregada: ts(HOY) } }))], [], HOY))).toBeNull();
  });
  it("sin sello de entrega usa el último día del viaje", () => {
    expect(diaTerminado({ fechaServicio: "2026-12-10", fechaFin: "2026-12-15" })).toBe("2026-12-15");
  });
  it("el centro de mando marca en rojo lo que lleva más de 7 días sin factura", () => {
    const raras = cosasRaras({ vivos: [], oficina: [], dinero: null, servicios, cotizaciones: [], solicitudes: [], alertasDirector: [], alertas: [], oficinaHoy: [], facturas, hoy: HOY, ahoraMs: Date.parse(HOY + "T08:00:00-06:00") });
    expect(raras.find(x => x.grupo === "Dinero" && /sin factura/.test(x.titulo))).toMatchObject({ nivel: "rojo", ir: "facturas" });
  });
});

describe("solicitud a Katia", () => {
  const s = srv("SRV-2026-0016", conCot({ cotizacionReferencia: "COT-SCJ-2026-069", cotizacionFolio: "COT-2026-0032", descripcion: "Muestras Pledge: Planta Aztecas Toluca a Torre Reforma", fechaServicio: "2026-12-02", precio: 4300, clienteId: "scj" }));
  it("arma el concepto como los que ya recibe Katia", () => {
    expect(conceptoFactura(s)).toBe("COT-SCJ-2026-069, Muestras Pledge: Planta Aztecas Toluca a Torre Reforma (2 dic 2026) · SRV-2026-0016");
    expect(conceptoFactura(srv("S", { fechaServicio: "2026-12-10", fechaFin: "2026-12-15", descripcion: "" }), "Vallejo a Los Cabos")).toBe("Vallejo a Los Cabos (10 dic al 15 dic 2026) · S");
  });
  it("la factura queda Solicitada a Katia, ligada al servicio y a su cotización, con IVA", () => {
    const f = facturaParaServicio(s, { folio: "FAC-ABC123", corteId: "2026-12-14" });
    expect(f).toMatchObject({ status: "Solicitada a Katia", subtotal: 4300, ivaAmt: 688, total: 4988, iva: true, servicioOrigenId: s.id, servicioOrigenFolio: "SRV-2026-0016",
      cotizacionId: "c1", cotizacionFolio: "COT-2026-0032", mesOp: "Dic", anio: 2026, corteId: "2026-12-14", folio: "FAC-ABC123", empresa: "SCJ" });
  });
  it("el correo va a Katia con copia a Sergio y Adriana, y lista cada factura", () => {
    const c = correoCorte({ fecha: "2026-12-14", facturas: [{ empresa: "SCJ", subtotal: 4300, servicio: "COT-SCJ-2026-069, Muestras" }, { empresa: "Canon", subtotal: 8800, servicio: "COT-2026-0007" }] });
    expect(c.para).toBe("facturacion@comprascentrales.mx");
    expect(c.cc).toBe("sramirez@comprascentrales.mx, acaballero@comprascentrales.mx");
    expect(c.asunto).toBe("Solicitud de facturas DMOV · 14 dic 2026");
    expect(c.cuerpo).toContain("2 facturas por $13,100.00 más IVA");
    expect(c.cuerpo).toContain("1. SCJ · $4,300.00 + IVA · COT-SCJ-2026-069, Muestras");
  });
});

/* ── CFDI ── */
const NS = "http://www.sat.gob.mx/cfd/4", TFD = "http://www.sat.gob.mx/TimbreFiscalDigital";
const xml = ({ folio = "2064", uuid = "11111111-2222-3333-4444-555555555555", rfc = "MPR930115NN0", nombre = "MARKETING & PROMOTION SAPI DE CV", subtotal = "4300.00", iva = "688.00", total = "4988.00",
  fecha = "2026-12-10T10:00:00", desc = "Servicio de logística COT-SCJ-2026-069", tipo = "I" } = {}) => `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="${NS}" xmlns:tfd="${TFD}" Version="4.0" Serie="A" Folio="${folio}" Fecha="${fecha}" SubTotal="${subtotal}" Total="${total}" Moneda="MXN" TipoDeComprobante="${tipo}" MetodoPago="PPD" FormaPago="99">
<cfdi:Emisor Rfc="AAA010101AAA" Nombre="Emisor"/>
<cfdi:Receptor Rfc="${rfc}" Nombre="${nombre.replace("&", "&amp;")}" UsoCFDI="G03"/>
<cfdi:Conceptos><cfdi:Concepto ClaveProdServ="78101800" Cantidad="1" Descripcion="${desc}" Importe="${subtotal}"/></cfdi:Conceptos>
<cfdi:Impuestos TotalImpuestosTrasladados="${iva}"><cfdi:Traslados><cfdi:Traslado Impuesto="002" Importe="${iva}" TasaOCuota="0.160000" TipoFactor="Tasa" Base="${subtotal}"/></cfdi:Traslados></cfdi:Impuestos>
<cfdi:Complemento><tfd:TimbreFiscalDigital UUID="${uuid}" FechaTimbrado="${fecha}"/></cfdi:Complemento>
</cfdi:Comprobante>`;
const leer = o => ({ nombre: "A" + (o?.folio || "2064") + ".xml", cfdi: parseCfdi(xml(o), P) });
const uuid = n => `${String(n).padStart(8, "0")}-2222-3333-4444-555555555555`;

describe("leer el XML de Katia", () => {
  it("saca folio, UUID, fecha, receptor, importes, descripción, método y forma de pago", () => {
    const c = parseCfdi(xml(), P);
    expect(c).toMatchObject({ serie: "A", folio: "2064", uuid: "11111111-2222-3333-4444-555555555555", receptorRfc: "MPR930115NN0", receptorNombre: "MARKETING & PROMOTION SAPI DE CV",
      subtotal: "4300.00", iva: 688, total: "4988.00", metodoPago: "PPD", formaPago: "99", usoCfdi: "G03", descripcion: "Servicio de logística COT-SCJ-2026-069" });
    expect(camposDesdeCfdi(c)).toMatchObject({ cfdiFolio: "A2064", fechaEmision: "2026-12-10", rfc: "MPR930115NN0", cfdiTotal: 4988 });
  });
  it("abre un zip con PDF y XML y los empareja por nombre", () => {
    const zip = zipSync({ "facturas/A2064.xml": strToU8(xml()), "facturas/A2064.pdf": strToU8("%PDF-1.7"), "__MACOSX/._A2064.xml": strToU8("x"), "leeme.txt": strToU8("hola") });
    const g = agruparArchivos([{ nombre: "Facturas Katia.zip", bytes: zip }, { nombre: "A2065.XML", bytes: strToU8(xml({ folio: "2065" })) }]);
    expect(g.map(x => [x.nombre, !!x.xml, !!x.pdf])).toEqual([["A2064.xml", true, true], ["A2065.XML", true, false]]);
  });
});

describe("importar y ligar", () => {
  const sol = (id, o = {}) => ({ id, status: "Solicitada a Katia", empresa: "MARKETING & PROMOTION SAPI DE CV", folio: "FAC-" + id, total: 4988, servicio: "COT-SCJ-2026-069", ...o });
  const rfcDe = f => f.rfc || (f.empresa?.startsWith("MARKETING") ? "MPR930115NN0" : "");
  it("liga por UUID, por folio capturado o contra la solicitud del mismo RFC e importe", () => {
    const facturas = [
      { id: "conUuid", status: "Pendiente", uuid: "00000001-2222-3333-4444-555555555555", cfdiFolio: "A2061", fechaEmision: "2026-12-01", rfc: "MPR930115NN0", metodoPago: "PPD", total: 4988 },
      { id: "aMano", status: "Pendiente", cfdiFolio: "A2062", total: 4988 },
      sol("s1"), sol("otroCliente", { empresa: "G-MAP OPERADORA SA DE CV" }),
    ];
    const { filas } = planearImportacion([leer({ folio: "2061", uuid: uuid(1) }), leer({ folio: "2062", uuid: uuid(2) }), leer({ folio: "2063", uuid: uuid(3) })], facturas, rfcDe);
    expect(filas.map(f => [f.accion, f.facturaId])).toEqual([["sin_cambios", "conUuid"], ["completar", "aMano"], ["ligar", "s1"]]);
  });
  it("sin candidato crea la factura en Pendiente marcada sin servicio ligado", () => {
    const { filas } = planearImportacion([leer({ rfc: "GOP170407FV7", nombre: "G-MAP OPERADORA SA DE CV" })], [sol("s1")], rfcDe);
    expect(filas[0].accion).toBe("nueva");
    expect(filas[0].avisos[0]).toMatch(/Sin solicitud que coincida/);
    expect(facturaNuevaDesdeCfdi(filas[0].cfdi, "FAC-X")).toMatchObject({ status: "Pendiente", sinServicioLigado: true, empresa: "G-MAP OPERADORA SA DE CV", total: 4988, ivaAmt: 688, mesOp: "Dic", anio: 2026, cfdiFolio: "A2064" });
  });
  it("si el total no coincide no liga solo: ofrece la solicitud y avisa", () => {
    const { filas } = planearImportacion([leer({ total: "5000.00" })], [sol("s1")], rfcDe);
    expect(filas[0].accion).toBe("nueva");
    expect(filas[0].candidatos).toEqual([expect.objectContaining({ id: "s1", exacta: false })]);
    expect(filas[0].avisos[0]).toMatch(/total del XML es distinto/);
  });
  it("avisa UUID repetido, facturas duplicadas en el mes y folios que faltan", () => {
    const facturas = [{ id: "a2040", status: "Pendiente", cfdiFolio: "A2040", rfc: "GOP170407FV7", total: 15080, servicio: "Distribución Canon", fechaEmision: "2026-09-10" }];
    const canon = o => leer({ rfc: "GOP170407FV7", nombre: "G-MAP OPERADORA SA DE CV", subtotal: "13000.00", iva: "2080.00", total: "15080.00", fecha: "2026-09-20T10:00:00", desc: "Distribución Canon", ...o });
    const { filas, avisos } = planearImportacion([canon({ folio: "2042", uuid: uuid(42) }), canon({ folio: "2042", uuid: uuid(42) }), leer({ folio: "2044", uuid: uuid(44) })], facturas, rfcDe);
    expect(filas[1].accion).toBe("repetido");
    expect(avisos).toContain("A2042 y A2040 parecen la misma factura: mismo RFC, importe y concepto en el mismo mes");
    expect(avisos).toContain("A2042.xml: UUID repetido en lo que subiste");
    expect(avisos).toContain("Faltan folios en la secuencia: A2041, A2043");
  });
  it("no importa complementos de pago y avisa si el folio ya tenía otro UUID", () => {
    const { filas } = planearImportacion([leer({ tipo: "P", subtotal: "0", total: "0" }), leer({ folio: "2050", uuid: uuid(50) })], [{ id: "x", status: "Pendiente", cfdiFolio: "A2050", uuid: uuid(99), total: 4988 }], rfcDe);
    expect(filas[0]).toMatchObject({ accion: "omitir", avisos: ["Es un complemento de pago, no una factura"] });
    expect(filas[1].avisos[0]).toMatch(/ya tenía otro UUID/);
  });
});

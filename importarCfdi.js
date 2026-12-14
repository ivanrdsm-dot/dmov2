/* IMPORTAR CFDI · Katia manda los XML (y PDF, sueltos o en un zip). En vez de capturar
   cada factura, se leen los XML y se ligan solos:
   1) por UUID si ya existe;  2) por folio (A2064) si ya se capturó a mano;
   3) contra las "Solicitada a Katia" del mismo RFC e importe;
   4) si no hay candidato, se crea en Pendiente marcada "sin servicio ligado".
   Antes de guardar se avisan los problemas: UUID repetido, facturas duplicadas
   (mismo RFC, importe y concepto en el mismo mes), folios que faltan en la secuencia
   y total del XML distinto al de la solicitud. Todo es lógica pura (se prueba sin Firebase). */
import { unzipSync } from "fflate";

const t = v => String(v ?? "").trim();
const viva = f => !["Cancelada", "Borrada"].includes(t(f.status));
const num = v => Number(v) || 0;
const r2 = n => Math.round(n * 100) / 100;
const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const norm = s => t(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
export const pesosDif = (a, b) => Math.abs(num(a) - num(b)) > 1;

/** Archivos sueltos o zips → [{base, xml: texto|null, pdf: Uint8Array|null, nombre}]. */
export function agruparArchivos(entradas){
  const planos = [];
  for(const e of entradas){
    const nombre = t(e.nombre), bytes = e.bytes;
    if(/\.zip$/i.test(nombre)){
      const dentro = unzipSync(bytes);
      for(const [n, b] of Object.entries(dentro)) if(!n.endsWith("/") && !/(^|\/)(__MACOSX|\.)/.test(n)) planos.push({ nombre: n.split("/").pop(), bytes: b });
    } else planos.push({ nombre, bytes });
  }
  const grupos = new Map();
  for(const p of planos){
    const ext = (p.nombre.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase();
    if(ext !== "xml" && ext !== "pdf") continue;
    const base = p.nombre.replace(/\.[^.]+$/, "").toLowerCase();
    const g = grupos.get(base) || { base, nombre: p.nombre, xml: null, pdf: null };
    if(ext === "xml"){ g.xml = new TextDecoder("utf-8").decode(p.bytes); g.nombre = p.nombre; }
    else g.pdf = p.bytes;
    grupos.set(base, g);
  }
  return [...grupos.values()];
}

/** Folio fiscal visible: serie + folio ("A2064"). */
export const folioCfdi = c => (t(c.serie) + t(c.folio)).toUpperCase();
const partirFolio = f => { const m = /^([A-Z]*)-?(\d+)$/.exec(t(f).toUpperCase()); return m ? { serie: m[1], n: Number(m[2]), ancho: m[2].length } : null; };

/** Campos de la factura que salen del XML. */
export function camposDesdeCfdi(c){
  const fecha = t(c.fecha).slice(0, 10);
  return {
    cfdiFolio: folioCfdi(c), uuid: t(c.uuid).toUpperCase(), fechaEmision: fecha, rfc: t(c.receptorRfc), rfcReceptor: t(c.receptorRfc),
    cfdiReceptorNombre: t(c.receptorNombre), cfdiSubtotal: num(c.subtotal), cfdiIva: num(c.iva), cfdiTotal: num(c.total),
    metodoPago: t(c.metodoPago), formaPago: t(c.formaPago), usoCfdi: t(c.usoCfdi), cfdiDescripcion: t(c.descripcion).slice(0, 1000),
    cfdiVersion: t(c.version), moneda: t(c.moneda) || "MXN",
  };
}

/** Factura nueva (en Pendiente) cuando ningún registro coincide. */
export function facturaNuevaDesdeCfdi(c, folioInterno){
  const fecha = t(c.fecha).slice(0, 10), iva = num(c.iva);
  return {
    ...camposDesdeCfdi(c), folio: folioInterno, status: "Pendiente", origen: "cfdi_import", sinServicioLigado: true,
    empresa: t(c.receptorNombre), servicio: t(c.descripcion).slice(0, 1000), plan: "", solicitante: "",
    subtotal: num(c.subtotal), ivaAmt: iva, iva: iva > 0, total: num(c.total),
    mesOp: fecha ? MESES[Number(fecha.slice(5, 7)) - 1] : "", anio: fecha ? Number(fecha.slice(0, 4)) : null,
    fechaVenc: "", notas: "Importada del XML " + folioCfdi(c) + "; revisar a qué servicio corresponde",
  };
}

/**
 * Decide qué hacer con cada XML.
 * @param cfdis  [{nombre, cfdi?, error?, pdf?}]  (cfdi = resultado de parseCfdi)
 * @param facturas  facturas existentes (con id)
 * @param rfcDe  (factura) => RFC conocido del cliente de esa factura ("" si no se sabe)
 * Devuelve { filas, avisos }. Cada fila: {nombre, cfdi, accion, facturaId, candidatos, avisos[]}
 * accion: "error" | "omitir" | "repetido" | "sin_cambios" | "completar" | "ligar" | "nueva"
 */
export function planearImportacion(cfdis, facturas, rfcDe = f => t(f.rfc || f.rfcReceptor)){
  const todas = facturas || [], filas = [], vistos = new Set(), usadas = new Set();
  const porUuid = new Map(todas.filter(f => t(f.uuid)).map(f => [t(f.uuid).toUpperCase(), f]));
  for(const e of cfdis){
    const fila = { nombre: e.nombre, cfdi: e.cfdi || null, pdf: !!e.pdf, accion: "", facturaId: "", candidatos: [], avisos: [] };
    filas.push(fila);
    if(e.error || !e.cfdi){ fila.accion = "error"; fila.avisos.push(e.error || "No se pudo leer el XML"); continue; }
    const c = e.cfdi, uuid = t(c.uuid).toUpperCase(), folio = folioCfdi(c);
    if(c.tipoComprobante !== "I"){ fila.accion = "omitir"; fila.avisos.push(c.tipoComprobante === "P" ? "Es un complemento de pago, no una factura" : "No es una factura de ingreso (tipo " + c.tipoComprobante + ")"); continue; }
    if(vistos.has(uuid)){ fila.accion = "repetido"; fila.avisos.push("UUID repetido en los archivos que subiste"); continue; }
    vistos.add(uuid);
    const ya = porUuid.get(uuid);
    if(ya){
      fila.facturaId = ya.id; usadas.add(ya.id);
      const faltan = !t(ya.cfdiFolio) || !t(ya.fechaEmision) || !t(ya.rfc) || !t(ya.metodoPago);
      fila.accion = faltan ? "completar" : "sin_cambios";
      if(!faltan) fila.avisos.push(`Ya estaba importada (${t(ya.cfdiFolio) || ya.folio})`);
      if(pesosDif(ya.total, c.total)) fila.avisos.push(`El total del XML (${c.total}) no es el del registro (${r2(num(ya.total))})`);
      continue;
    }
    const porFolio = folio && todas.find(f => viva(f) && t(f.cfdiFolio).toUpperCase() === folio && !usadas.has(f.id));
    if(porFolio){
      fila.facturaId = porFolio.id; usadas.add(porFolio.id); fila.accion = "completar";
      if(t(porFolio.uuid) && t(porFolio.uuid).toUpperCase() !== uuid) fila.avisos.push(`El folio ${folio} ya tenía otro UUID: revisa si es una sustitución`);
      if(pesosDif(porFolio.total, c.total)) fila.avisos.push(`El total del XML (${c.total}) no es el del registro (${r2(num(porFolio.total))})`);
      continue;
    }
    const rfc = t(c.receptorRfc).toUpperCase(), nombreR = norm(c.receptorNombre);
    const mismoCliente = f => { const r = t(rfcDe(f)).toUpperCase(); return r ? r === rfc : !!nombreR && norm(f.empresa) === nombreR; };
    const solicitadas = todas.filter(f => t(f.status) === "Solicitada a Katia" && !t(f.uuid) && !usadas.has(f.id) && mismoCliente(f));
    const exactas = solicitadas.filter(f => !pesosDif(f.total, c.total));
    fila.candidatos = [...exactas, ...solicitadas.filter(f => !exactas.includes(f))].map(f => ({ id: f.id, folio: t(f.folio), total: r2(num(f.total)), servicio: t(f.servicio).slice(0, 80), exacta: exactas.includes(f) }));
    if(exactas.length){
      fila.accion = "ligar"; fila.facturaId = exactas[0].id; usadas.add(exactas[0].id);
      if(exactas.length > 1) fila.avisos.push(`${exactas.length} solicitudes del mismo cliente e importe: confirma cuál es`);
    } else {
      fila.accion = "nueva";
      if(solicitadas.length) fila.avisos.push(`Hay ${solicitadas.length} solicitud${solicitadas.length > 1 ? "es" : ""} de este cliente con otro total: si es una de ellas, elígela (el total del XML es distinto al de la solicitud)`);
      else fila.avisos.push("Sin solicitud que coincida: se crea en Pendiente, sin servicio ligado");
    }
  }
  return { filas, avisos: avisosDelLote(filas, todas) };
}

/** Problemas que se ven juntando el lote con lo que ya existe. */
export function avisosDelLote(filas, facturas){
  const avisos = [], buenas = filas.filter(f => f.cfdi && !["error", "omitir", "repetido"].includes(f.accion));
  /* UUID repetido en el sistema (dos registros con el mismo UUID) */
  const cuenta = new Map();
  for(const f of facturas || []) if(t(f.uuid)) cuenta.set(t(f.uuid).toUpperCase(), (cuenta.get(t(f.uuid).toUpperCase()) || 0) + 1);
  for(const f of buenas){ const u = t(f.cfdi.uuid).toUpperCase(); if((cuenta.get(u) || 0) > 1) avisos.push(`El UUID de ${folioCfdi(f.cfdi)} ya está en ${cuenta.get(u)} registros`); }
  for(const f of filas) if(f.accion === "repetido") avisos.push(`${f.nombre}: UUID repetido en lo que subiste`);
  /* Duplicadas: mismo RFC, importe y concepto en el mismo mes, ambas vigentes */
  const clave = (rfc, total, concepto, fecha) => [t(rfc).toUpperCase(), r2(num(total)), norm(concepto).slice(0, 80), t(fecha).slice(0, 7)].join("|");
  const existentes = new Map();
  const idsLote = new Set(buenas.map(f => f.facturaId).filter(Boolean));
  for(const f of facturas || []) if(viva(f) && t(f.fechaEmision) && t(f.rfc || f.rfcReceptor) && !idsLote.has(f.id))
    existentes.set(clave(f.rfc || f.rfcReceptor, f.total, f.cfdiDescripcion || f.servicio, f.fechaEmision), t(f.cfdiFolio) || t(f.folio));
  const enLote = new Map();
  for(const f of buenas){
    const c = f.cfdi, k = clave(c.receptorRfc, c.total, c.descripcion, c.fecha), folio = folioCfdi(c);
    const otro = existentes.get(k) || enLote.get(k);
    if(otro && otro !== folio) avisos.push(`${folio} y ${otro} parecen la misma factura: mismo RFC, importe y concepto en el mismo mes`);
    enLote.set(k, folio);
  }
  /* Folios que faltan entre el menor y el mayor del lote (por serie) */
  /* Desde el último folio que ya estaba en el sistema (si es cercano) hasta el mayor del lote. */
  const conocidos = new Map();
  const sumar = folio => { const p = partirFolio(folio); if(!p) return; const s = conocidos.get(p.serie) || { nums: new Set(), ancho: p.ancho }; s.nums.add(p.n); conocidos.set(p.serie, s); };
  for(const f of facturas || []) sumar(f.cfdiFolio);
  const previos = new Map([...conocidos].map(([k, v]) => [k, new Set(v.nums)]));
  const lote = new Map();
  for(const f of buenas){ const p = partirFolio(folioCfdi(f.cfdi)); if(!p) continue; sumar(folioCfdi(f.cfdi)); const l = lote.get(p.serie) || []; l.push(p.n); lote.set(p.serie, l); }
  for(const [serie, ns] of lote){
    const s = conocidos.get(serie), faltan = [], max = Math.max(...ns);
    let min = Math.min(...ns);
    const antes = [...(previos.get(serie) || [])].filter(n => n < min);
    if(antes.length && min - Math.max(...antes) <= 30) min = Math.max(...antes);
    for(let n = min + 1; n < max && faltan.length < 30; n++) if(!s.nums.has(n)) faltan.push(serie + String(n).padStart(s.ancho, "0"));
    if(faltan.length) avisos.push(`Faltan folios en la secuencia: ${faltan.join(", ")}`);
  }
  return avisos;
}

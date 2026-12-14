/* DEL SERVICIO A LA FACTURA · lógica pura, la usan la página (lista "Por facturar",
   avisos de Inicio y del centro de mando) y el servidor (corte semanal a Katia).

   Un servicio terminado (Entregada, Cerrada o Conciliada) necesita una factura viva.
   - Si ya está ligado (facturaId) a una factura que no está cancelada, no sale.
   - Si una factura viva lo menciona (por su cotización, por la referencia del cliente,
     como "COT-SCJ-2026-053 a 068", o por su folio) pero no está ligada, sale como
     "facturado sin ligar": el corte lo liga sin pedir otra factura.
   - Sin cotización enviada o aceptada por el cliente no entra al corte (Adán Pérez
     pide cotización escrita antes de facturar). Tampoco sin precio aprobado.
   - Los servicios históricos de la bitácora (mayo–junio) sin cotización se facturaron
     antes del sistema: se muestran aparte y no generan avisos. */

export const ESTADOS_TERMINADOS = ["Entregada", "Cerrada", "Conciliada"];
export const COTIZACION_LISTA = ["Enviada", "Aceptada"];
export const DIAS_ALERTA = 7;
export const KATIA = {
  para: "facturacion@comprascentrales.mx",
  cc: ["sramirez@comprascentrales.mx", "acaballero@comprascentrales.mx"],
};

const t = v => String(v ?? "").trim();
const muerta = estado => ["Cancelada", "Borrada"].includes(t(estado));

/** Milisegundos de un Timestamp de Firestore, Date, número o texto. */
export function aMs(v){
  if(!v) return 0;
  if(typeof v === "number") return v;
  if(typeof v.toMillis === "function") return v.toMillis();
  if(typeof v.seconds === "number") return v.seconds * 1000;
  if(v instanceof Date) return v.getTime();
  const m = Date.parse(v);
  return Number.isFinite(m) ? m : 0;
}

/** Día (AAAA-MM-DD, hora de la Ciudad de México) en que terminó el servicio. */
export function diaTerminado(s){
  const ms = aMs(s?.estadoTs?.Entregada) || aMs(s?.estadoTs?.Cerrada) || aMs(s?.estadoTs?.Conciliada);
  if(ms) return new Date(ms - 6 * 3600000).toISOString().slice(0, 10);
  const f = t(s?.fechaFin) || t(s?.fechaServicio);
  return /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : "";
}

export function diasEntreFechas(desde, hasta){
  if(!desde || !hasta) return 0;
  return Math.max(0, Math.round((Date.parse(hasta + "T12:00:00Z") - Date.parse(desde + "T12:00:00Z")) / 86400000));
}

/** Folios de cotización que menciona un texto, incluidos rangos ("COT-SCJ-2026-053 a 068"). */
export function foliosCotizacion(texto){
  const s = t(texto).toUpperCase(), out = new Set();
  const re = /\bCOT-((?:[A-Z]+-)?\d{4}-)(\d{2,5})(?:\s*(?:A|AL|-)\s*(?:COT-(?:[A-Z]+-)?\d{4}-)?(\d{2,5}))?\b/g;
  let m;
  while((m = re.exec(s))){
    const pre = "COT-" + m[1], a = Number(m[2]), ancho = m[2].length;
    const b = m[3] ? Number(m[3]) : a;
    if(b >= a && b - a <= 200) for(let n = a; n <= b; n++) out.add(pre + String(n).padStart(ancho, "0"));
    else out.add(pre + m[2]);
  }
  return out;
}

/** Folio de cotización "limpio" (sin "Rev. 1" ni texto extra). */
const folioLimpio = v => [...foliosCotizacion(v)][0] || "";

/** Qué factura viva cubre al servicio y cómo se supo. */
export function facturaDelServicio(s, facturas){
  const vivas = (facturas || []).filter(f => !muerta(f.status));
  if(t(s.facturaId) && !muerta(s.facturaEstado)){
    const f = vivas.find(x => x.id === s.facturaId);
    return { factura: f || { id: s.facturaId, folio: s.facturaFolio }, como: "ligada" };
  }
  const porOrigen = vivas.find(f => t(f.servicioOrigenId) === t(s.id) && t(s.id));
  if(porOrigen) return { factura: porOrigen, como: "origen" };
  const buscados = [folioLimpio(s.cotizacionFolio), folioLimpio(s.cotizacionReferencia), folioLimpio(s.referenciaCliente)].filter(Boolean);
  if(buscados.length){
    const texto = x => [x.cotizacionFolio, x.servicio, x.notas].map(t).join(" ").toUpperCase();
    /* Primero la que nombra la cotización tal cual; luego la que la incluye en un rango. */
    const exacta = vivas.find(x => buscados.some(b => new RegExp("\\b" + b.replace(/-/g, "\\-") + "\\b(?!\\s*(?:A|AL|-)\\s*\\d)").test(texto(x))));
    const f = exacta || vivas.find(x => { const m = foliosCotizacion(texto(x)); return buscados.some(b => m.has(b)); });
    if(f) return { factura: f, como: "cotizacion" };
  }
  const folio = t(s.folio);
  if(folio){
    const re = new RegExp("\\b" + folio.replace(/[-]/g, "\\-") + "\\b");
    const f = vivas.find(x => re.test([x.servicio, x.notas].map(t).join(" ")));
    if(f) return { factura: f, como: "folio" };
  }
  return null;
}

/** Por qué un servicio todavía no puede pedirse a Katia ("" = listo). */
export function motivoNoListo(s){
  const e = t(s.cotizacionEstado);
  if(!t(s.cotizacionId) || !e || ["Propuesta", "Rechazada", "Cancelada"].includes(e)) return "falta_cotizacion";
  if(!COTIZACION_LISTA.includes(e)) return "falta_enviar_cotizacion";
  if(!(Number(s.precio) > 0)) return "falta_precio";
  return "";
}

export const TEXTO_MOTIVO = {
  falta_cotizacion: "Falta cotización",
  falta_enviar_cotizacion: "Falta enviar la cotización al cliente",
  falta_precio: "Falta el precio aprobado",
};

/** Folio con que se reconoce una factura: el CFDI si ya existe, si no el interno. */
export const folioVisible = f => t(f?.cfdiFolio) || t(f?.folio);

/**
 * Clasifica los servicios terminados.
 * @param servicios con `precio` ya juntado (servicios_precios)
 * @param facturas  todas las facturas (con id)
 * @param hoy       AAAA-MM-DD
 */
export function porFacturar(servicios, facturas, hoy){
  const listos = [], faltaCotizacion = [], sinLigar = [], historicos = [];
  for(const s of servicios || []){
    if(!ESTADOS_TERMINADOS.includes(t(s.estado)) || t(s.noSeFactura)) continue;
    const terminado = diaTerminado(s), dias = diasEntreFechas(terminado, hoy);
    const hallada = facturaDelServicio(s, facturas);
    if(hallada?.como === "ligada") continue;
    const fila = { id: s.id, folio: t(s.folio), empresa: t(s.empresa), clienteId: t(s.clienteId), precio: Number(s.precio) || 0,
      cotizacion: t(s.cotizacionReferencia) || t(s.cotizacionFolio), cotizacionEstado: t(s.cotizacionEstado), terminado, dias,
      factura: hallada ? { id: hallada.factura.id, folio: folioVisible(hallada.factura), como: hallada.como } : null, motivo: "" };
    if(hallada){ sinLigar.push(fila); continue; }
    if(s.historico === true && !t(s.cotizacionId)){ historicos.push(fila); continue; }
    fila.motivo = motivoNoListo(s);
    (fila.motivo ? faltaCotizacion : listos).push(fila);
  }
  const orden = (a, b) => b.dias - a.dias || a.folio.localeCompare(b.folio);
  [listos, faltaCotizacion, sinLigar, historicos].forEach(x => x.sort(orden));
  const atrasados = [...listos, ...faltaCotizacion].filter(f => f.dias > DIAS_ALERTA);
  const suma = xs => Math.round(xs.reduce((a, x) => a + x.precio, 0) * 100) / 100;
  return { listos, faltaCotizacion, sinLigar, historicos, atrasados, montoListos: suma(listos), montoAtrasados: suma(atrasados) };
}

/** Aviso corto para Inicio y el centro de mando (null si no hay nada atrasado). */
export function avisoPorFacturar(r){
  const n = r?.atrasados?.length || 0;
  if(!n) return null;
  const sinCot = r.atrasados.filter(f => f.motivo).length;
  return {
    n, titulo: `${n} servicio${n > 1 ? "s" : ""} terminado${n > 1 ? "s" : ""} hace más de ${DIAS_ALERTA} días sin factura`,
    detalle: (sinCot ? `${sinCot} sin cotización lista · ` : "") + r.atrasados.slice(0, 6).map(f => `${f.folio} (${f.dias} d)`).join(", "),
  };
}

const MESES = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MESES_LARGO = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fechaCorta = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso) ? `${Number(iso.slice(8))} ${MESES_LARGO[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}` : "";

/** Concepto como los que ya recibe Katia: "COT-SCJ-2026-069, Muestras Pledge (2 dic 2026)". */
export function conceptoFactura(s, ruta = ""){
  const cot = t(s.cotizacionReferencia) || t(s.cotizacionFolio);
  const que = t(s.descripcion).split("\n")[0].slice(0, 160) || t(ruta);
  const ini = t(s.fechaServicio), fin = t(s.fechaFin);
  const cuando = fin && fin !== ini ? `${fechaCorta(ini).replace(/ \d{4}$/, "")} al ${fechaCorta(fin)}` : fechaCorta(ini);
  return [cot, [que, cuando && `(${cuando})`].filter(Boolean).join(" ")].filter(Boolean).join(", ") + (t(s.folio) ? ` · ${t(s.folio)}` : "");
}

/** Campos de la factura que se pide a Katia para un servicio listo. */
export function facturaParaServicio(s, { folio, corteId = "", ruta = "" } = {}){
  const r2 = n => Math.round(n * 100) / 100;
  const subtotal = r2(Number(s.precio) || 0), ivaAmt = r2(subtotal * 0.16);
  const f = /^\d{4}-\d{2}-\d{2}$/.test(t(s.fechaServicio)) ? t(s.fechaServicio) : "";
  const contacto = t(s.solicitanteContacto);
  return {
    _clienteId: "", solicitanteVerificado: "", cuentaProyecto: "", periodoServicio: "", planOverride: "", sinPlan: false,
    billingConfirmed: false, approvalSource: "cotizacion", approvalDate: "", approvalSnapshot: "",
    mesOp: f ? MESES[Number(f.slice(5, 7)) - 1] : "", anio: f ? Number(f.slice(0, 4)) : null,
    empresa: t(s.empresa), solicitante: t(s.solicitante), plan: t(s.plan), clienteId: t(s.clienteId),
    servicio: conceptoFactura(s, ruta), subtotal, ivaAmt, total: r2(subtotal + ivaAmt), iva: true,
    status: "Solicitada a Katia", notas: "Pedida en el corte semanal " + corteId, fechaEmision: "", fechaVenc: "",
    emailCliente: contacto.includes("@") ? contacto : "", servicioOrigenId: s.id, servicioOrigenFolio: t(s.folio),
    cotizacionId: t(s.cotizacionId), cotizacionFolio: t(s.cotizacionFolio), cotizacionReferencia: t(s.cotizacionReferencia),
    corteId, folio,
  };
}

const pesos = n => "$" + (Number(n) || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Correo para Katia (se copia o se abre en el correo; el sistema no lo manda solo). */
export function correoCorte(corte){
  const fs = corte?.facturas || [];
  const subtotal = fs.reduce((a, f) => a + (Number(f.subtotal) || 0), 0);
  const fecha = fechaCorta(t(corte?.fecha));
  return {
    para: KATIA.para, cc: KATIA.cc.join(", "),
    asunto: `Solicitud de facturas DMOV · ${fecha}`,
    cuerpo: [
      "Hola Katia,",
      "",
      `Te comparto la solicitud de facturación de esta semana: ${fs.length} factura${fs.length === 1 ? "" : "s"} por ${pesos(subtotal)} más IVA.`,
      "",
      ...fs.map((f, i) => `${i + 1}. ${t(f.empresa)} · ${pesos(f.subtotal)} + IVA · ${t(f.servicio)}`),
      "",
      "Adjunto el Excel con una pestaña por factura (plan, razón social, RFC, concepto e importe).",
      "",
      "Gracias,",
      "Iván",
    ].join("\n"),
  };
}

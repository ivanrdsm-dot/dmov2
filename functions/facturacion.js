/* CORTE SEMANAL DE FACTURACIÓN · cada lunes a las 8:00 (Ciudad de México) el servidor
   junta los servicios terminados sin factura y arma la solicitud para Katia:
   - liga los servicios que ya aparecen en una factura viva (por su cotización o folio);
   - pide una factura ("Solicitada a Katia") por cada servicio con cotización enviada o
     aceptada y precio aprobado, ligada al servicio y a su cotización;
   - deja el corte "Por enviar" y avisa al director.
   El correo NO se manda solo: Iván descarga el Excel, lo manda y marca el corte como enviado. */
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onCall, HttpsError } from "firebase-functions/v2/https";
import { logger } from "firebase-functions";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { randomBytes } from "node:crypto";
import { ESTADOS_TERMINADOS, porFacturar, facturaParaServicio, folioVisible } from "./lib/porFacturar.js";

const db = () => getFirestore();
const hoyCDMX = () => new Date(Date.now() - 6 * 3600000).toISOString().slice(0, 10);
const folioFactura = () => "FAC-" + Array.from(randomBytes(4)).map(b => b.toString(36).padStart(2, "0")).join("").slice(0, 6).toUpperCase();
const SISTEMA = { actorUid: "sistema", actorNombre: "Corte de facturación", actorRol: "sistema" };
const nombre = p => String(p?.nombre || p?.direccion || "").split(",")[0].trim();
const ruta = s => { const o = nombre((s.origenes || [])[0]), d = nombre((s.destinos || [])[0]); return o && d ? `${o} a ${d}` : o || d || ""; };

async function servicioConPrecio(){
  const srv = await db().collection("servicios").where("estado", "in", ESTADOS_TERMINADOS).limit(1000).get();
  const refs = srv.docs.map(d => db().doc("servicios_precios/" + d.id));
  const precios = refs.length ? await db().getAll(...refs) : [];
  const precio = Object.fromEntries(precios.filter(p => p.exists).map(p => [p.id, p.data().precio]));
  return srv.docs.map(d => ({ id: d.id, ...d.data(), precio: precio[d.id] }));
}

/** Arma (o completa) el corte del día. Devuelve un resumen. */
export async function ejecutarCorte({ origen, actor = SISTEMA }){
  const hoy = hoyCDMX();
  const [servicios, facSnap] = await Promise.all([servicioConPrecio(), db().collection("facturas").get()]);
  const facturas = facSnap.docs.map(d => ({ id: d.id, ...d.data() }));
  const r = porFacturar(servicios, facturas, hoy);
  const porId = Object.fromEntries(servicios.map(s => [s.id, s]));

  /* El corte del día: si ya se envió, se abre otro. */
  let corteRef = db().doc("cortesFacturacion/" + hoy), previo = await corteRef.get();
  for(let n = 2; previo.exists && previo.data().estado !== "Por enviar"; n++){ corteRef = db().doc(`cortesFacturacion/${hoy}-${n}`); previo = await corteRef.get(); }

  const lote = db().batch(), nuevas = [], ligados = [];
  for(const f of r.sinLigar){
    const ref = db().doc("servicios/" + f.id);
    lote.update(ref, { facturaId: f.factura.id, facturaFolio: f.factura.folio, facturaLigadaPor: f.factura.como, facturaLigadaEn: FieldValue.serverTimestamp() });
    lote.set(ref.collection("eventos").doc(), { tipo: "factura_ligada", ...SISTEMA, ts: FieldValue.serverTimestamp(), datos: { facturaFolio: f.factura.folio, como: f.factura.como } });
    ligados.push({ folio: f.folio, factura: f.factura.folio });
  }
  for(const f of r.listos){
    const s = porId[f.id], refF = db().doc("facturas/servicio_" + s.id + (s.facturaId ? "_" + Date.now() : ""));
    const folio = folioFactura();
    const datos = facturaParaServicio(s, { folio, corteId: corteRef.id, ruta: ruta(s) });
    lote.create(refF, { ...datos, createdAt: FieldValue.serverTimestamp() });
    const refS = db().doc("servicios/" + s.id);
    lote.update(refS, { facturaId: refF.id, facturaFolio: folio, facturaPedidaEn: FieldValue.serverTimestamp(), facturaEstado: "Solicitada a Katia" });
    lote.set(refS.collection("eventos").doc(), { tipo: "factura_pedida", ...actor, ts: FieldValue.serverTimestamp(), datos: { facturaFolio: folio, total: datos.total, corte: corteRef.id } });
    nuevas.push({ id: refF.id, folio, servicioId: s.id, servicioFolio: f.folio, empresa: datos.empresa, servicio: datos.servicio, subtotal: datos.subtotal, total: datos.total });
  }
  const faltan = r.faltaCotizacion.map(f => ({ folio: f.folio, empresa: f.empresa, motivo: f.motivo, dias: f.dias }));
  if(nuevas.length){
    const antes = previo.exists ? previo.data() : null;
    const facturasCorte = [...(antes?.facturas || []), ...nuevas];
    lote.set(corteRef, {
      fecha: hoy, estado: "Por enviar", origen: antes?.origen || origen, facturas: facturasCorte, facturaIds: facturasCorte.map(x => x.id),
      subtotal: Math.round(facturasCorte.reduce((a, x) => a + x.subtotal, 0) * 100) / 100,
      total: Math.round(facturasCorte.reduce((a, x) => a + x.total, 0) * 100) / 100,
      faltaCotizacion: faltan, ligados: [...(antes?.ligados || []), ...ligados],
      creadoEn: antes?.creadoEn || FieldValue.serverTimestamp(), actualizadoEn: FieldValue.serverTimestamp(),
    });
    lote.set(db().collection("alertas_director").doc("corte_facturacion_" + corteRef.id), {
      type: "corte_facturacion", titulo: "Solicitud de facturas lista para Katia",
      message: `${facturasCorte.length} factura${facturasCorte.length > 1 ? "s" : ""} por enviar. Revísalas en Facturación → Por facturar y manda el correo.`,
      atendida: false, read: false, ts: FieldValue.serverTimestamp(), createdAt: FieldValue.serverTimestamp(), corteId: corteRef.id,
    }, { merge: true });
  }
  if(nuevas.length || ligados.length) await lote.commit();
  logger.info("corte de facturación", { corte: corteRef.id, nuevas: nuevas.length, ligados: ligados.length, faltan: faltan.length });
  return { corteId: nuevas.length ? corteRef.id : "", nuevas: nuevas.length, ligados: ligados.length, faltaCotizacion: faltan.length };
}

export const corteFacturacionSemanal = onSchedule({ schedule: "0 8 * * 1", timeZone: "America/Mexico_City", region: "us-central1", retryCount: 0, memory: "256MiB" },
  async () => { await ejecutarCorte({ origen: "automatico" }); });

async function soloDirector(req){
  if(!req.auth) throw new HttpsError("unauthenticated", "Inicia sesión para continuar");
  const p = await db().doc("dmov_usuarios/" + req.auth.uid).get();
  if(!p.exists || p.data().activo !== true || p.data().rol !== "admin") throw new HttpsError("permission-denied", "Solo el director puede hacer esto");
  return { actorUid: req.auth.uid, actorNombre: p.data().nombre || p.data().email || req.auth.uid, actorRol: "admin" };
}

/** El director arma el corte en el momento (no espera al lunes). */
export const generarCorteFacturacion = onCall({ region: "us-central1", maxInstances: 2, memory: "256MiB", timeoutSeconds: 60 }, async req => {
  const actor = await soloDirector(req);
  return ejecutarCorte({ origen: "manual", actor });
});

/** El director dice a mano que un servicio ya tiene factura, o que no se factura (con motivo). */
export const ligarServicioFactura = onCall({ region: "us-central1", maxInstances: 2, memory: "256MiB", timeoutSeconds: 30 }, async req => {
  const actor = await soloDirector(req);
  const servicioId = String(req.data?.servicioId || ""), facturaId = String(req.data?.facturaId || ""), motivo = String(req.data?.noSeFactura || "").trim().slice(0, 200);
  if(!/^[A-Za-z0-9_-]{1,80}$/.test(servicioId)) throw new HttpsError("invalid-argument", "Servicio no válido");
  if(!facturaId && !motivo) throw new HttpsError("invalid-argument", "Elige la factura o escribe por qué no se factura");
  const refS = db().doc("servicios/" + servicioId), s = await refS.get();
  if(!s.exists) throw new HttpsError("not-found", "Servicio no encontrado");
  const lote = db().batch();
  if(facturaId){
    if(!/^[A-Za-z0-9_-]{1,120}$/.test(facturaId)) throw new HttpsError("invalid-argument", "Factura no válida");
    const f = await db().doc("facturas/" + facturaId).get();
    if(!f.exists || ["Cancelada", "Borrada"].includes(f.data().status)) throw new HttpsError("failed-precondition", "Esa factura no existe o está cancelada");
    lote.update(refS, { facturaId, facturaFolio: folioVisible(f.data()), facturaEstado: f.data().status || "", facturaLigadaPor: "director", facturaLigadaEn: FieldValue.serverTimestamp() });
    lote.set(refS.collection("eventos").doc(), { tipo: "factura_ligada", ...actor, ts: FieldValue.serverTimestamp(), datos: { facturaFolio: folioVisible(f.data()), como: "director" } });
  } else {
    lote.update(refS, { noSeFactura: motivo, noSeFacturaPor: actor.actorNombre, noSeFacturaEn: FieldValue.serverTimestamp() });
    lote.set(refS.collection("eventos").doc(), { tipo: "no_se_factura", ...actor, ts: FieldValue.serverTimestamp(), datos: { motivo } });
  }
  await lote.commit();
  return { ok: true };
});

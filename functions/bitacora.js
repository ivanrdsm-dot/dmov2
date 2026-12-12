/* BITÁCORA DE CAMBIOS · el servidor anota en `bitacora` quién creó, editó o borró algo importante,
   cuándo y qué cambió. Solo el director la lee; nadie la puede editar ni borrar (reglas).
   La lógica está en lib/bitacora.js. */
import { onDocumentWrittenWithAuthContext, onDocumentCreated } from "firebase-functions/v2/firestore";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { COLECCIONES, entradaBitacora, entradaDeEvento } from "./lib/bitacora.js";

const OPC = { region: "us-central1", memory: "256MiB", retry: false, maxInstances: 10 };
let nombres = null, nombresEn = 0;
async function nombresDeUsuarios(){
  if(nombres && Date.now() - nombresEn < 10 * 60000) return nombres;
  const s = await getFirestore().collection("dmov_usuarios").get();
  nombres = Object.fromEntries(s.docs.map(d => [d.data().uid || d.id, String(d.data().nombre || d.data().email || "").trim()]));
  nombresEn = Date.now();
  return nombres;
}

export const bitacoraCambios = onDocumentWrittenWithAuthContext({ ...OPC, document: "{col}/{id}" }, async ev => {
  const col = ev.params.col;
  if(!COLECCIONES[col]) return;
  const antes = ev.data?.before?.exists ? ev.data.before.data() : null;
  const despues = ev.data?.after?.exists ? ev.data.after.data() : null;
  const e = entradaBitacora({ coleccion: col, id: ev.params.id, antes, despues, authType: ev.authType, authId: ev.authId,
    nombres: ev.authType === "app_user" ? await nombresDeUsuarios() : {} });
  if(!e) return;
  await getFirestore().collection("bitacora").doc(ev.id).set({ ...e, ts: FieldValue.serverTimestamp() });   // ev.id: si se repite, no duplica
});

export const bitacoraEventosServicio = onDocumentCreated({ ...OPC, document: "servicios/{sid}/eventos/{eid}" }, async ev => {
  const datos = ev.data?.data(); if(!datos) return;
  const s = await getFirestore().doc("servicios/" + ev.params.sid).get();
  const e = entradaDeEvento({ servicioId: ev.params.sid, folio: s.exists ? String(s.data().folio || "") : "", ev: datos });
  if(!e) return;
  await getFirestore().collection("bitacora").doc(ev.id).set({ ...e, ts: FieldValue.serverTimestamp() });
});

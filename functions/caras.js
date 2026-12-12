/* VERIFICACIÓN DE CARA EN LA ENTRADA DEL CHOFER
   Al crearse una jornada, el servidor saca la plantilla de la selfie (modelo abierto Human/FaceRes, corre aquí mismo:
   la foto no sale de Google Cloud) y la compara con sus últimas 5 selfies verificadas y con las de los demás choferes.
   Resultado en la jornada (verificacionFacial: coincide | dudosa | sin_cara | sin_referencia | sin_autorizacion | error).
   Si hay duda → alerta al director. Nunca bloquea la entrada. Solo con el aviso de privacidad vigente autorizado (dato biométrico).
   Las plantillas viven en `caras/{choferId}`: nadie las lee desde la app (reglas). La lógica está en lib/caras.js. */
import { onDocumentCreated } from "firebase-functions/v2/firestore";
import { logger } from "firebase-functions";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import jpeg from "jpeg-js";
import { decidirCara, nuevasReferencias, textoAlertaCara, MAX_REFERENCIAS, MIN_REFERENCIAS } from "./lib/caras.js";
import { VERSION_AVISO } from "./lib/avisoPrivacidad.js";

const require = createRequire(import.meta.url);
const db = () => getFirestore();
let humano = null;
export async function modelo(){
  if(humano) return humano;
  const dirHuman = path.dirname(require.resolve("@vladmandic/human"));          // …/human/dist
  const dirWasm = path.dirname(require.resolve("@tensorflow/tfjs-backend-wasm")); // …/tfjs-backend-wasm/dist
  /* tfjs carga los modelos con fetch: en Node, fetch no lee file://, así que se sirven del disco. */
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (u, o) => { const url = String(u?.url || u);
    if(url.startsWith("file://")) return new Response(readFileSync(fileURLToPath(url)), { status: 200, headers: { "content-type": url.endsWith(".json") ? "application/json" : "application/octet-stream" } });
    return fetchOriginal(u, o); };
  const H = require(path.join(dirHuman, "human.node-wasm.js"));
  const Human = H.Human || H.default?.Human || H.default;
  const h = new Human({ backend: "wasm", wasmPath: pathToFileURL(dirWasm).href + "/", modelBasePath: pathToFileURL(path.join(dirHuman, "..", "models")).href + "/", debug: false,
    face: { enabled: true, detector: { rotation: true, maxDetected: 3, minConfidence: 0.3 }, mesh: { enabled: true }, iris: { enabled: false }, description: { enabled: true },
      emotion: { enabled: false }, antispoof: { enabled: false }, liveness: { enabled: false } },
    body: { enabled: false }, hand: { enabled: false }, object: { enabled: false }, gesture: { enabled: false }, segmentation: { enabled: false } });
  await h.load();
  humano = h;
  return h;
}
/** Plantilla de la cara más grande de la foto, o null si no hay cara. */
async function plantilla(h, ruta){
  const [buf] = await getStorage().bucket().file(ruta).download();
  const im = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 1024 });
  const rgb = new Uint8Array(im.width * im.height * 3);
  for(let i = 0, k = 0; i < im.data.length; i += 4){ rgb[k++] = im.data[i]; rgb[k++] = im.data[i + 1]; rgb[k++] = im.data[i + 2]; }
  const t = h.tf.tensor3d(rgb, [im.height, im.width, 3]);
  try {
    const r = await h.detect(t);
    const caras = r.face.filter(x => x.embedding?.length).sort((a, b) => b.box[2] * b.box[3] - a.box[2] * a.box[3]);
    return caras[0] ? Array.from(caras[0].embedding) : null;
  } finally { t.dispose(); }
}

export const verificarCaraJornada = onDocumentCreated({ document: "jornadas/{id}", region: "us-central1", memory: "2GiB", cpu: 1, timeoutSeconds: 180, retry: false, maxInstances: 3 }, async ev => {
  const j = ev.data?.data();
  if(!j?.selfieRuta || !j.choferId) return;
  const ref = ev.data.ref;
  const guardar = datos => ref.update({ ...datos, caraRevisadaEn: FieldValue.serverTimestamp() });
  try {
    const chofer = (await db().doc("choferes/" + j.choferId).get()).data() || {};
    if(chofer.avisoPrivacidad?.version !== VERSION_AVISO || chofer.avisoPrivacidad?.acepto !== true) return guardar({ verificacionFacial: "sin_autorizacion" });
    const h = await modelo();
    const refCaras = db().doc("caras/" + j.choferId);
    let refs = ((await refCaras.get()).data()?.refs || []).map(r => r.v).filter(v => Array.isArray(v));
    /* Primera vez: las referencias salen de sus selfies anteriores (las 5 más recientes en que se ve una cara). */
    if(refs.length < MIN_REFERENCIAS){
      const previas = (await db().collection("jornadas").where("choferId", "==", j.choferId).limit(80).get()).docs.map(d => d.data())
        .filter(x => x.selfieRuta && x.fecha < j.fecha).sort((a, b) => b.fecha.localeCompare(a.fecha)).slice(0, MAX_REFERENCIAS + 3);
      for(const p of previas){ if(refs.length >= MAX_REFERENCIAS) break; const v = await plantilla(h, p.selfieRuta).catch(() => null); if(v) refs.unshift(v); }
      if(refs.length) await refCaras.set({ choferId: j.choferId, nombre: j.choferNombre || "", refs: refs.map(v => ({ v })), origen: "selfies anteriores", actualizadoEn: FieldValue.serverTimestamp() });
    }
    const v = await plantilla(h, j.selfieRuta);
    const otrosDocs = (await db().collection("caras").get()).docs.filter(d => d.id !== j.choferId);
    const propias = v ? refs.map(r => h.match.similarity(v, r)) : [];
    let otroNombre = "", otras = [];
    if(v) for(const d of otrosDocs){ const s = (d.data().refs || []).map(r => h.match.similarity(v, r.v)); if(!s.length) continue;
      const m = Math.max(...s); otras.push(m); if(m === Math.max(...otras)) otroNombre = d.data().nombre || ""; }
    const r = decidirCara({ hayCara: !!v, propias, otras });
    await guardar({ verificacionFacial: r.resultado, parecidoCara: r.parecido, parecidoOtroChofer: r.parecidoOtro, ...(otroNombre && r.resultado === "dudosa" ? { caraMasParecidaA: otroNombre } : {}) });
    const nuevas = nuevasReferencias(refs, v, r.resultado);
    if(nuevas !== refs) await refCaras.set({ choferId: j.choferId, nombre: j.choferNombre || "", refs: nuevas.map(x => ({ v: x })), actualizadoEn: FieldValue.serverTimestamp() }, { merge: true });
    const msg = textoAlertaCara({ nombre: j.choferNombre || "Chofer", fecha: j.fecha, ...r, otroNombre });
    if(msg) await db().collection("alertas_director").add({ type: "cara_no_coincide", titulo: "La selfie no coincide con el chofer", atendida: false, ts: FieldValue.serverTimestamp(),
      choferId: j.choferId, choferNombre: j.choferNombre || "", ref: { coleccion: "jornadas", id: ev.params.id }, msg });
  } catch(e){
    logger.warn("verificar cara", { jornada: ev.params.id, error: e?.message });
    await guardar({ verificacionFacial: "error" }).catch(() => {});
  }
});

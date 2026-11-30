/* ERRORES PARA PERSONAS: en pantalla, operaciones y choferes solo ven un mensaje claro y qué hacer.
   El detalle técnico se guarda en "errores_app" (solo lo lee el director) para poder diagnosticarlo.
   Los mensajes del servidor ya escritos para personas (faltan datos, condición de operación) sí se muestran. */
import { getFirestore, collection, addDoc, serverTimestamp } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const PARA_PERSONAS = ["functions/invalid-argument", "functions/failed-precondition", "functions/not-found", "functions/already-exists", "functions/permission-denied", "functions/resource-exhausted", "functions/out-of-range"];
const SIN_SENAL = ["functions/unavailable", "functions/deadline-exceeded", "auth/network-request-failed", "storage/retry-limit-exceeded", "unavailable"];
const pareceTecnico = t => /firebase|firestore|functions\/|storage\/|auth\/|internal|undefined|null|TypeError|ReferenceError|stack|\bat\s\w+\s\(|https?:\/\/|\{|\}|permission[_ -]denied|PERMISSION|grpc|status code/i.test(t);

/** Mensaje que ve la persona. `respaldo` = qué decir si el error es técnico. */
export function mensajeAmable(e, respaldo = "No se pudo completar. Intenta otra vez; si sigue, avisa al director."){
  const code = String(e?.code || ""), msg = String(e?.message || "").replace(/^(functions\/[a-z-]+:?\s*|Firebase:\s*)/i, "").trim();
  if(SIN_SENAL.includes(code) || (typeof navigator !== "undefined" && navigator.onLine === false)) return "Sin señal de internet. Lo que llenaste no se pierde: intenta otra vez en un momento.";
  if(PARA_PERSONAS.includes(code) && msg && !pareceTecnico(msg)) return msg;
  if(!code && msg && !pareceTecnico(msg) && msg.length < 200) return msg;
  return respaldo;
}

/** Guarda el detalle técnico para el director (nunca truena si no se puede guardar). */
export function registrarError(app, donde, e, rol = ""){
  try {
    const u = getAuth(app).currentUser;
    if(!u || u.isAnonymous) return;
    addDoc(collection(getFirestore(app), "errores_app"), { uid: u.uid, rol: String(rol || ""), donde: String(donde).slice(0, 120), codigo: String(e?.code || "").slice(0, 80),
      detalle: String(e?.message || e || "").slice(0, 1000), en: serverTimestamp(), pantalla: String(typeof location !== "undefined" ? location.pathname + location.search : "").slice(0, 200) }).catch(() => {});
  } catch {}
}

/** Lo de todos los días: devuelve el mensaje para la persona y, si el error era técnico, lo guarda para el director. */
export function errorParaPantalla(e, donde, { app, rol = "", respaldo } = {}){
  const texto = mensajeAmable(e, respaldo);
  const code = String(e?.code || "");
  if(!PARA_PERSONAS.includes(code) && !SIN_SENAL.includes(code)) registrarError(app, donde, e, rol);
  return texto;
}

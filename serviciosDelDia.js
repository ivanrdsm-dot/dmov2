/* Servicios que tocan un día: los que salen ese día y los viajes de varios días que lo incluyen
   (campo diasServicio, ver functions/lib/fechasServicio.js). Una sola lista, sin repetidos. */
import { collection, onSnapshot, query, where, limit } from "firebase/firestore";

export function suscribirServiciosDelDia(db, dia, cb, onErr = () => {}, max = 300){
  const partes = { a: null, b: null };
  const docs = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
  const emitir = () => { if(partes.a !== null && partes.b !== null) cb([...new Map([...partes.a, ...partes.b].map(x => [x.id, x])).values()]); };
  const u1 = onSnapshot(query(collection(db, "servicios"), where("fechaServicio", "==", dia), limit(max)), s => { partes.a = docs(s); emitir(); }, onErr);
  /* Si esta segunda búsqueda falla, se sigue con los del día (como antes). */
  const u2 = onSnapshot(query(collection(db, "servicios"), where("diasServicio", "array-contains", dia), limit(max)), s => { partes.b = docs(s); emitir(); }, () => { partes.b = []; emitir(); });
  return () => { u1(); u2(); };
}

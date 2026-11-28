/* Firebase del sistema: una sola inicialización para la oficina (App.jsx) y para la app del chofer (EntradaChofer.jsx).
   Separado de App.jsx para que el chofer NO descargue el sistema de oficina completo. */
import { initializeApp } from "firebase/app";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentSingleTabManager, memoryLocalCache } from "firebase/firestore";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey:            import.meta.env.VITE_FIREBASE_API_KEY            || "AIzaSyB7tuRYUEY471IPJdnOB69DI2yKLCU72T0",
  authDomain:        import.meta.env.VITE_FIREBASE_AUTH_DOMAIN        || "salesflow-crm-13c4a.firebaseapp.com",
  projectId:         import.meta.env.VITE_FIREBASE_PROJECT_ID         || "salesflow-crm-13c4a",
  storageBucket:     import.meta.env.VITE_FIREBASE_STORAGE_BUCKET     || "salesflow-crm-13c4a.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID|| "525995422237",
  appId:             import.meta.env.VITE_FIREBASE_APP_ID             || "1:525995422237:web:e69d7e7dd76ac9640c8cf4",
};
export const fbApp = initializeApp(firebaseConfig);
/* Firestore y su copia local en el navegador (IndexedDB).
   - Oficina: SIN copia local (memoria). Siempre está en línea, y la copia local se corrompía al cambiar de
     cuenta con varias pestañas abiertas (la página se quedaba en "Verificando tu perfil…").
   - App del chofer (/chofer): copia local de UNA pestaña, para ver sus rutas sin señal (las entregas sin
     señal ya se guardan aparte en su cola).
   - Si aun así la copia local se daña, se borra sola y la página se recarga una vez (repararCacheFirestore). */
export const ES_APP_CHOFER = typeof window !== "undefined" && window.location.pathname.startsWith("/chofer");
export async function borrarCacheFirestore(){
  try {
    const dbs = (await indexedDB.databases?.()) || [];
    await Promise.all(dbs.filter(d => /^firestore\//.test(d.name || "")).map(d => new Promise(ok => {
      const q = indexedDB.deleteDatabase(d.name); q.onsuccess = q.onerror = q.onblocked = () => ok(); })));
  } catch {}
}
async function repararCacheFirestore(){
  try { const ult = Number(sessionStorage.getItem("dmov-cache-reparada") || 0); if(Date.now() - ult < 5 * 60000) return; sessionStorage.setItem("dmov-cache-reparada", String(Date.now())); } catch {}
  await borrarCacheFirestore();
  window.location.reload();
}
if(typeof window !== "undefined"){
  const esFalloDeCache = e => /INTERNAL ASSERTION FAILED|Error using user provided cache|IndexedDB/i.test(String(e?.message || e?.reason?.message || e?.reason || e || ""));
  window.addEventListener("error", ev => { if(esFalloDeCache(ev.error || ev.message)) repararCacheFirestore(); });
  window.addEventListener("unhandledrejection", ev => { if(esFalloDeCache(ev.reason)) repararCacheFirestore(); });
}
export let db;
try{
  db = initializeFirestore(fbApp,{
    localCache: ES_APP_CHOFER ? persistentLocalCache({tabManager: persistentSingleTabManager()}) : memoryLocalCache(),
  });
}catch(e){
  // Fallback si el navegador no soporta persistencia (modo incógnito estricto)
  db = getFirestore(fbApp);
}
export const auth = getAuth(fbApp);

/* VERSIÓN NUEVA · cuando se publica una versión nueva del sistema, el celular o la computadora la toma sola.
   - Al regresar a la app después de tenerla en segundo plano (1 min o más), se recarga sola: nadie estaba escribiendo.
   - Si la app está abierta en ese momento, aparece un aviso con el botón "Actualizar" (no se pierde lo que se está llenando).
   Los formularios del chofer guardan borrador, así que una recarga no borra fotos ni datos ya tomados. */
export const MIN_FONDO_MS = 60000, CADA_MS = 10 * 60000;

/** ¿La versión publicada es otra distinta de la que está corriendo? (sin dato, no se recarga) */
export const hayVersionNueva = (actual, publicada) => !!actual && !!publicada && String(actual) !== String(publicada);

async function versionPublicada(){
  try {
    const r = await fetch("/version.json?t=" + Date.now(), { cache: "no-store" });
    if(!r.ok) return "";
    return String((await r.json())?.version || "");
  } catch { return ""; }
}

function mostrarAviso(){
  if(document.getElementById("dm-version-nueva")) return;
  const caja = document.createElement("div");
  caja.id = "dm-version-nueva";
  caja.setAttribute("role", "status");
  caja.style.cssText = "position:fixed;left:12px;right:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9999;display:flex;align-items:center;gap:12px;" +
    "background:#fff;color:#042552;border:1px solid #d6dce8;border-radius:14px;padding:12px 14px;font:600 15px -apple-system,BlinkMacSystemFont,system-ui,sans-serif;box-shadow:0 10px 30px rgba(4,37,82,.35)";
  const texto = document.createElement("span");
  texto.textContent = "Hay una versión nueva del sistema.";
  texto.style.flex = "1";
  const boton = document.createElement("button");
  boton.type = "button";
  boton.textContent = "Actualizar";
  boton.style.cssText = "border:0;border-radius:10px;background:#F27B13;color:#fff;font:700 15px inherit;padding:10px 16px;min-height:44px;cursor:pointer";
  boton.onclick = () => window.location.reload();
  caja.append(texto, boton);
  document.body.appendChild(caja);
}

/** Vigila la versión publicada. `actual` es la versión con la que se construyó esta página. */
export function vigilarVersion(actual){
  if(typeof window === "undefined" || !actual) return () => {};
  let ocultaDesde = document.hidden ? Date.now() : 0, nueva = false;
  const revisar = async () => {
    if(nueva) return true;
    nueva = hayVersionNueva(actual, await versionPublicada());
    if(nueva) mostrarAviso();
    return nueva;
  };
  const alCambiar = async () => {
    if(document.hidden){ ocultaDesde = Date.now(); return; }
    const tiempoFuera = ocultaDesde ? Date.now() - ocultaDesde : 0;
    ocultaDesde = 0;
    if(await revisar() && tiempoFuera >= MIN_FONDO_MS) window.location.reload();
  };
  document.addEventListener("visibilitychange", alCambiar);
  const t = setInterval(revisar, CADA_MS);
  return () => { document.removeEventListener("visibilitychange", alCambiar); clearInterval(t); };
}

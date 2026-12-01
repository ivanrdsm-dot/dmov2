/* GOOGLE MAPS en el navegador (el mismo mapa de Google Maps).
   La llave del navegador (VITE_GOOGLE_MAPS_BROWSER_KEY) solo funciona desde el dominio del sistema y solo para mapas.
   Si no hay llave o Google no carga, quien lo usa regresa al mapa anterior (nunca se queda en blanco). */
const LLAVE = import.meta.env.VITE_GOOGLE_MAPS_BROWSER_KEY || "";
let promesa = null;

export const hayGoogleMaps = () => !!LLAVE;

/** Carga el script de Google Maps una sola vez. Resuelve con `google.maps`. */
export function cargarGoogleMaps(){
  if(typeof window !== "undefined" && window.google?.maps?.Map) return Promise.resolve(window.google.maps);
  if(!LLAVE) return Promise.reject(new Error("Sin llave de Google Maps"));
  if(promesa) return promesa;
  promesa = new Promise((ok, mal) => {
    const cb = "__dmovGoogleMaps" + Date.now();
    const t = setTimeout(() => { promesa = null; mal(new Error("Google Maps tardó demasiado")); }, 15000);
    window[cb] = () => { clearTimeout(t); delete window[cb]; ok(window.google.maps); };
    window.gm_authFailure = () => { clearTimeout(t); promesa = null; mal(new Error("Google Maps rechazó la llave")); };
    const s = document.createElement("script");
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(LLAVE)}&v=weekly&language=es&region=MX&loading=async&callback=${cb}`;
    s.async = true; s.onerror = () => { clearTimeout(t); promesa = null; mal(new Error("No se pudo cargar Google Maps")); };
    document.head.appendChild(s);
  });
  return promesa;
}

/** Punto redondo de color en el mapa (sin depender de los marcadores de Google que piden un Map ID). */
export function puntoEnMapa(gm, mapa, { lat, lng, color = "#F27B13", titulo = "", alTocar }){
  class Punto extends gm.OverlayView {
    onAdd(){
      const el = this.el = document.createElement("div");
      el.title = titulo;
      el.style.cssText = `position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:0 0 0 2px ${color},0 2px 6px rgba(0,0,0,.3);cursor:pointer`;
      el.addEventListener("click", e => { e.stopPropagation(); alTocar?.(); });
      this.getPanes().overlayMouseTarget.appendChild(el);
    }
    draw(){ const p = this.getProjection()?.fromLatLngToDivPixel(new gm.LatLng(lat, lng)); if(p && this.el){ this.el.style.left = p.x + "px"; this.el.style.top = p.y + "px"; } }
    onRemove(){ this.el?.remove(); this.el = null; }
  }
  const p = new Punto(); p.setMap(mapa); return p;
}

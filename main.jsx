import React from "react";
import ReactDOM from "react-dom/client";
import { vigilarVersion } from "./versionNueva.js";

/* Sistema siempre actualizado: si se publica una versión nueva, la página la toma (ver versionNueva.js). Solo en producción. */
if(import.meta.env.PROD) vigilarVersion(typeof __VERSION__ !== "undefined" ? __VERSION__ : "");   // eslint-disable-line no-undef

/* La app del chofer (/chofer) carga solo lo suyo; el resto carga el sistema de oficina. */
const raiz = ReactDOM.createRoot(document.getElementById("root"));
const entrada = window.location.pathname.startsWith("/chofer") ? import("./EntradaChofer.jsx") : import("./App.jsx");
entrada.then(m => {
  try { sessionStorage.removeItem("dmov-recarga"); } catch {}
  const Raiz = m.default;
  raiz.render(<React.StrictMode><Raiz/></React.StrictMode>);
}).catch(() => {
  /* Si falló la descarga (señal o versión nueva publicada), se recarga una sola vez. */
  try { const t = Number(sessionStorage.getItem("dmov-recarga") || 0);
    if(Date.now() - t > 60000){ sessionStorage.setItem("dmov-recarga", String(Date.now())); window.location.reload(); return; } } catch {}
  document.getElementById("root").innerHTML = '<div style="padding:40px;font-family:system-ui;text-align:center">No se pudo abrir. Revisa tu señal y vuelve a intentar.</div>';
});

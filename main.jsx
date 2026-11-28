import React from "react";
import ReactDOM from "react-dom/client";

/* La app del chofer (/chofer) carga solo lo suyo; el resto carga el sistema de oficina. */
const raiz = ReactDOM.createRoot(document.getElementById("root"));
const entrada = window.location.pathname.startsWith("/chofer") ? import("./EntradaChofer.jsx") : import("./App.jsx");
entrada.then(m => {
  const Raiz = m.default;
  raiz.render(<React.StrictMode><Raiz/></React.StrictMode>);
}).catch(() => {
  /* Si falló la descarga (señal o versión nueva publicada), se recarga una sola vez. */
  try { if(!sessionStorage.getItem("dmov-recarga")){ sessionStorage.setItem("dmov-recarga", "1"); window.location.reload(); return; } } catch {}
  document.getElementById("root").innerHTML = '<div style="padding:40px;font-family:system-ui;text-align:center">No se pudo abrir. Revisa tu señal y vuelve a intentar.</div>';
});

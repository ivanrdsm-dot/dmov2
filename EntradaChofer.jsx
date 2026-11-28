/* Entrada de la app del chofer (/chofer): carga SOLO lo del chofer, sin el sistema de oficina.
   Así abre mucho más rápido en el celular (antes descargaba también finanzas, reportes, etc.). */
import { Component } from "react";
import ChoferWeb from "./ChoferWeb.jsx";
import { fbApp, db, auth } from "./firebaseApp.js";

class Seguro extends Component {
  constructor(p){ super(p); this.state = { error: null }; }
  static getDerivedStateFromError(error){ return { error }; }
  render(){
    if(!this.state.error) return this.props.children;
    return <div style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, fontFamily: "-apple-system,system-ui,sans-serif", background: "#f2f4f8", color: "#0b1f3a", textAlign: "center" }}>
      <div><div style={{ fontSize: 20, fontWeight: 700, marginBottom: 8 }}>Algo salió mal</div>
        <div style={{ color: "#5b6b80", marginBottom: 18 }}>Vuelve a abrir la app. Si sigue igual, avisa a la oficina.</div>
        <button onClick={() => window.location.reload()} style={{ border: 0, borderRadius: 14, background: "#F27B13", color: "#fff", fontWeight: 700, fontSize: 17, padding: "14px 26px" }}>Volver a abrir</button></div></div>;
  }
}
export default function EntradaChofer(){
  return <Seguro><ChoferWeb db={db} auth={auth} app={fbApp}/></Seguro>;
}

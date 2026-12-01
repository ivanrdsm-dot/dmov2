/* Precisión de un resultado de Google Places (lógica pura; probada en precisionLugar.test.js). */
/** Qué tan exacto es un resultado de Google: "exacta" (número, local, negocio), "calle" (solo la calle) o "zona"
 *  (estado, ciudad, colonia, código postal): una zona NUNCA sirve como punto de entrega. */
export function precisionDeTipos(types = []){
  const t = new Set(types || []);
  if(["street_address", "premise", "subpremise", "establishment", "point_of_interest"].some(x => t.has(x))) return "exacta";
  if(t.has("route") || t.has("intersection")) return "calle";
  if(["country", "administrative_area_level_1", "administrative_area_level_2", "administrative_area_level_3", "locality", "sublocality", "sublocality_level_1",
    "neighborhood", "postal_code", "colloquial_area", "political", "natural_feature"].some(x => t.has(x))) return "zona";
  return t.size ? "exacta" : "zona";   // un negocio trae su giro (store, restaurant…); sin tipos no se confía
}

/* Tipos de fechasServicio.js (módulo JS compartido con el servidor). */
export interface ConFechas { fechaServicio?: unknown; fechaFin?: unknown; regresoEstimado?: unknown; foraneo?: unknown }
export const MAX_DIAS_SERVICIO: number;
export function esFecha(x: unknown): boolean;
export function sumarDias(fecha: string, n: number): string;
export function diasEntre(a: string, b: string): number;
export function inicioServicio(s: ConFechas | null | undefined): string;
export function finServicio(s: ConFechas | null | undefined): string;
export function finConfirmado(s: ConFechas | null | undefined): boolean;
export function listaDias(ini: string, fin: string): string[];
export function diasDelServicio(s: ConFechas | null | undefined): string[];
export function vigenteEn(s: ConFechas | null | undefined, dia: string): boolean;
export function terminoAntesDe(s: ConFechas | null | undefined, dia: string): boolean;
export function diaDelViaje(s: ConFechas | null | undefined, dia: string): { n: number; total: number } | null;
export function rangoCorto(ini: string, fin: string): string;
export function rangoServicio(s: ConFechas | null | undefined): string;
export function etiquetaViaje(s: ConFechas | null | undefined, dia: string): string;
export function errorRangoFechas(ini: string, fin: string): string;
export function camposFechas(s: ConFechas | null | undefined): { fechaFin?: string; diasServicio: string[]; regresoEstimado?: string; diasFuera?: number; diasFueraManual?: boolean };
export function faltaRegreso(s: any): boolean;
export const DIAS_PREGUNTA_REGRESO: number;
export function preguntarRegreso(s: any, hoy: string): boolean;

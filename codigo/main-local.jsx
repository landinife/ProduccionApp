// Entrada de la vista previa: guarda en este navegador
import React from 'react';
import { createRoot } from 'react-dom/client';
import { App, loadState } from './App.jsx';
import * as E from './engine.js';
const KEY = 'produccionapp-preview-v2';
// Vista previa del aviso de material: ítems de ejemplo con el formato de StockApp y fichas para algunas piezas de ejemplo
const STOCK = [
  { id: 's1', codigo: 'AC-0012', descripcion: 'Macizo Ø50 SAE 1045', area: 'aceros', formato: 'Barra redonda', medidas: { diametro: 50, largo: 6000 }, unidad: 'm', kgm: 15.41, costo: 21.5, moneda: 'USD', costoInfo: { origen: 'ComprasApp', oc: 'OC 0153', fecha: Date.parse('2026-11-20') }, stock: 1.2, reservas: [{ id: 'rv1', destino: 'Transportador aéreo 120 m', cantidad: 0.5 }] },
  { id: 's2', codigo: 'NF-0003', descripcion: 'Buje bronce SAE 64 Ø45', area: 'noferrosos', formato: 'Barra redonda', medidas: { diametro: 45, largo: 3000 }, unidad: 'm', kgm: 13.9, costo: 165000, moneda: 'ARS', costoInfo: { origen: 'StockApp', fecha: Date.parse('2026-11-10') }, stock: 2, reservas: [], pedidoCurso: { fecha: '2026-11-12' } },
  { id: 's3', codigo: 'AC-0031', descripcion: 'Macizo Ø60 SAE 1045', area: 'aceros', formato: 'Barra redonda', medidas: { diametro: 60, largo: 6000 }, unidad: 'm', stock: 0.8, reservas: [{ id: 'rv2', destino: 'Escaldadora 6000 aves/h', cantidad: 0.3 }] },
  { id: 's4', codigo: 'AC-0040', descripcion: 'Macizo Ø30 AISI 304', area: 'aceros', formato: 'Barra redonda', medidas: { diametro: 30, largo: 6000 }, unidad: 'un', kgm: 5.61, costo: 168.3, moneda: 'USD', stock: 3, reservas: [] },
  { id: 's5', codigo: 'AC-0007', descripcion: 'Macizo Ø20 AISI 304', area: 'aceros', formato: 'Barra redonda', medidas: { diametro: 20, largo: 6000 }, unidad: 'm', kgm: 2.49, costo: 11.2, moneda: 'USD', costoInfo: { origen: 'ComprasApp', oc: 'OC 0149', fecha: Date.parse('2026-11-05') }, stock: 14, reservas: [] },
  { id: 's6', codigo: 'AC-0101', descripcion: 'Chapa AISI 304 2 mm', area: 'aceros', formato: 'Chapa', medidas: { espesor: 2, ancho: 1500, largo: 3000 }, unidad: 'un', kgUn: 71.4, costo: 420, moneda: 'USD', stock: 6, reservas: [] }
];
const FICHAS = {
  'TPFR-200-110-020-0500': { stockId: 's5', largoU: 180 },
  'TPFR-200-110-020-0015': { stockId: 's4', largoU: 450 }, 'TPFR-200-110-020-0040': { stockId: 's2', largoU: 60 }, 'TPFR-210-130-010-0008': { stockId: 's3', largoU: 30 },
  'TPFR-120-150-010-0031': { chapa: true, stockId: 's6', pesoU: 1.8 }, 'esc-131 eje torneado': { stockId: 's1', largoU: 220 }, 'esc-132 buje torneado': { stockId: 's5', largoU: 35 }, 'esc-220 plegado de laterales': { noMat: true }
};
// Vista previa de familias por unión (25/11): bastidores soldados de distinto largo; el 1503 todavía sin uniones y el 1504 sin familia (para la sugerencia)
const BAST = [['1501', '1200', 3, 1, '2026-10-02'], ['1502', '2400', 4.8, 1, '2026-10-20'], ['1503', '3000', 13, 2, '2026-11-05'], ['1504', '1800', 2.5, 1, '2026-11-12']]
  .map(([n, l, hh, cant, fecha]) => ({ id: 'hb' + n, nombre: `TPFD-009-001-${n} Bastidor caño 40x40 ${l} mm`, hh, cant, fecha }));
// Vista previa de "Tareas por revisar" (11/12): mientras no haya datos guardados en este navegador se arma un proyecto terminado con tareas abiertas,
// una tarea de un proyecto que ya no existe, una sin su pieza padre y un repuesto con "Restan 0"
const revisar = S => {
  try { if (localStorage.getItem(KEY)) return S; } catch (e) { }   // ya hay datos guardados en este navegador: no se toca nada
  if (!S.proyectos.some(p => p.id === 'p2')) return S;
  const rep = S.tareas.find(t => t.tipo === 'rep' && t.estado !== 'terminada' && !S.tareas.some(c => c.parentId === t.id));
  return { ...S, proyectos: S.proyectos.map(p => p.id === 'p2' ? { ...p, terminado: true, terminadoEl: E.today() } : p),
    tareas: [...S.tareas.map(t => rep && t.id === rep.id ? { ...t, restan: 0 } : t),
      { ...E.blankTask('proy', 'p9'), id: 'demo-suelta1', nombre: 'Pieza de un proyecto borrado (ejemplo)', ops: ['o1'], inicio: E.nowDT().slice(0, 11) + '09:00', hh: 4 },
      { ...E.blankTask('proy', 'p1'), id: 'demo-suelta2', parentId: 'ya-no-existe', nombre: 'Pieza sin su padre (ejemplo)', hh: 2 }] };
};
// Vista previa de "Tiempo por proceso" (11/12): una pieza hecha dos veces con Torneado + Fresado (partes terminadas) y una vez cargada del historial por categoría de tarifa
const DESG = 'TPFR-200-110-020-0500 Eje demo desglose';
const conDesglose = S => {
  if (S.tareas.some(t => t.id === 'dg-a') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const par = (id, padre, nombre, op, ops, hhReal, ini, fin, cantFab) => ({ ...E.blankTask('rep'), id, parentId: padre, nombre, parte: true, proceso: true, operacionId: op, ops, hh: hhReal, hhReal, estado: 'terminada', avance: 100, inicio: ini, finReal: fin, cantFab, crono: { acum: hhReal, desde: null } });
  const pieza = (id, orden, cliente, cant, ini, fin, t1, t2, t3) => [
    { ...E.blankTask('rep'), id, orden, cliente, nombre: DESG, cant, restan: 0, partes: true, operacionId: 'k3', ops: ['o3'], hh: t1 + t2, estado: 'terminada', avance: 100, inicio: ini, finReal: fin },
    par(id + '1', id, DESG + ' (parte 1)', 'k3', ['o3'], t1, ini, ini.slice(0, 10) + 'T16:00', cant),
    par(id + '2', id, DESG + ' (Fresado)', 'k4', ['o9'], t2, ini, fin, cant),
    ...(t3 ? [par(id + '3', id, DESG + ' (parte 2)', 'k3', ['o9'], t3, ini, fin, 0)] : [])];
  return { ...S, tareas: [...S.tareas, ...pieza('dg-a', 'Ov 4663-1', 'Camelias', 25, '2026-12-02T07:00', '2026-12-09T15:30', 30, 10, 5.7), ...pieza('dg-b', 'Ov 4702-1', 'Cabaña Norte', 10, '2026-11-20T07:00', '2026-11-24T15:30', 9, 3.5, 0)],
    historico: [...(S.historico || []), { id: 'dg-h', nombre: DESG, hh: 20, cant: 8, fecha: '2026-10-15', fila: 41, operacionId: 'k3', hhCat: { tf1: 20 }, opsTxt: 'Hugo' }] };
};
const conMaterial = S => {
  const fichas = { ...(S.fichas || {}) }; Object.entries(FICHAS).forEach(([k, f]) => { if (!fichas[k] || !fichas[k].stockId && !fichas[k].chapa) fichas[k] = { ...(fichas[k] || {}), ...f }; });
  const historico = [...(S.historico || [])], familias = [...(S.familias || [])];
  // 14/12: la 1804 no tiene familia pero ya se fabricó 3 veces (historial de la planilla): "Editar en lote" le sugiere el promedio
  if (!historico.some(h => h.id === 'hp1804a')) historico.push(...[['a', 3, '2026-09-10'], ['b', 4.5, '2026-10-05'], ['c', 3.5, '2026-11-02']].map(([x, hh, fecha], i) => ({ id: 'hp1804' + x, nombre: 'TPFD-114-900-1804 Pata especial', hh, cant: 1, fecha, fila: 70 + i, operacionId: 'k5' })));
  if (!historico.some(h => h.id === 'hb1501')) { historico.push(...BAST);
    if (!familias.some(f => f.id === 'famb')) familias.push({ id: 'famb', nombre: 'Bastidor caño 40×40', tipo: 'union', base: 0.83, basePeso: 3 });
    fichas['TPFD-009-001-1501'] = { ...(fichas['TPFD-009-001-1501'] || {}), familia: 'famb', uniones: 4 };
    fichas['TPFD-009-001-1502'] = { ...(fichas['TPFD-009-001-1502'] || {}), familia: 'famb', uniones: 6 };
    fichas['TPFD-009-001-1503'] = { ...(fichas['TPFD-009-001-1503'] || {}), familia: 'famb' }; }
  // 11/12: familia por unión "Patas" y 4 piezas pendientes para probar "Editar en lote" con "Según la familia" (1803 sin uniones cargadas, 1804 sin familia)
  let tareas = S.tareas, fams0 = familias;
  if (!tareas.some(t => t.id === 'pt0')) {
    fams0 = [...familias, { id: 'famp', nombre: 'Patas', tipo: 'union', base: 0.83, basePeso: 3 }];
    fichas['TPFD-114-900-1801'] = { ...(fichas['TPFD-114-900-1801'] || {}), familia: 'famp', uniones: 2 };
    fichas['TPFD-114-900-1802'] = { ...(fichas['TPFD-114-900-1802'] || {}), familia: 'famp', uniones: 3 };
    fichas['TPFD-114-900-1803'] = { ...(fichas['TPFD-114-900-1803'] || {}), familia: 'famp' };
    const pt = (id, par, nom, cant) => ({ ...E.blankTask('proy'), id, proyId: 'p1', parentId: par, nombre: nom, cant, estado: 'pendiente', hh: 0, operacionId: 'k5', ops: [], creada: '2026-12-11' });
    tareas = [...tareas, pt('pt0', null, 'ESC-600 Patas soldadas (ejemplo)', 1), pt('pt1', 'pt0', 'TPFD-114-900-1801 Pata chica', 4), pt('pt2', 'pt0', 'TPFD-114-900-1802 Pata mediana', 2), pt('pt3', 'pt0', 'TPFD-114-900-1803 Pata grande', 2), pt('pt4', 'pt0', 'TPFD-114-900-1804 Pata especial', 1)];
  }
  const fams = fams0.map(f => f.id === 'famb' && f.base == null ? { ...f, base: 0.83, basePeso: 3 } : f);
  return conDesglose(revisar({ ...S, tareas, fichas, historico, familias: fams, cfg: { ...S.cfg, corte: S.cfg.corte || { def: 3, rangos: [{ hasta: 50, mm: 3 }, { hasta: 200, mm: 5 }] } } }));
};
// Vista previa de recetas (17/12): un producto con un subconjunto soldado adentro; al cargar una OV/OC de TPFR-400-100-010-0200 se desglosa sola
const conRecetas = S => (S.recetas || []).some(r => r.id === 'rc1') ? S : { ...S, recetas: [...(S.recetas || []), { id: 'rc1', k: 'TPFR-400-100-010-0200', nombre: 'TPFR-400-100-010-0200 Transmisión de cinta (ejemplo)', op: 'k6', items: [
  { id: 'n1', nombre: 'TPFR-300-170-010-0210 Soporte de eje soldado (ejemplo)', cant: 2, op: 'k5', items: [{ id: 'n11', nombre: 'TPFR-200-110-020-0040 Buje de bronce Ø40', cant: 1, op: '', items: [] }, { id: 'n12', nombre: 'TPFR-120-150-010-0044 Guía de patas inox', cant: 2, op: '', items: [] }] },
  { id: 'n2', nombre: 'TPFR-200-110-020-0031 Eje de transportador', cant: 1, op: '', items: [] },
  { id: 'n3', nombre: 'TPFR-210-130-010-0008 Piñón Z18 de transportador', cant: 2, op: '', items: [] }] }] };
// Vista previa de «Seguir con…» agrupado (17/12): operario «Demo Torno» con una sola tarea en proceso (al finalizarla no tiene otra) y
// tres OV/OC sin operario: dos de la Transmisión de cinta y una de un Rodillo tensor; el eje 0031 se repite en las tres
const conSigDemo = S => {
  if (S.tareas.some(t => t.id === 'sg-run') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const op = { id: 'o99', nombre: 'Demo Torno', activo: true, op1: 'k3', op2: 'k4' };
  const ini = E.nowDT().slice(0, 11) + '07:00';
  const T = (id, x) => ({ ...E.blankTask('rep'), id, estado: 'pendiente', ops: [], creada: E.today(), ...x });
  const ov = (id, orden, cliente, prod, cant, hijas) => [T(id, { orden, cliente, nombre: prod, cant, hh: 0 }),
    ...hijas.map(([h, nom, c, opId, hh]) => T(id + h, { parentId: id, nombre: nom, cant: c, operacionId: opId, hh }))];
  return { ...S, operarios: [...S.operarios, op], tareas: [...S.tareas,
    T('sg-run', { orden: 'Ov 5000-1', cliente: 'Demo', nombre: 'TPFR-200-110-020-0099 Eje demo para finalizar', cant: 2, operacionId: 'k3', ops: ['o99'], hh: 3, estado: 'en proceso', inicio: ini }),
    ...ov('sg-r1', 'Ov 5001-1', 'Granja Sur', 'TPFR-400-100-010-0200 Transmisión de cinta (ejemplo)', 2, [['a', 'TPFR-200-110-020-0031 Eje de transportador', 2, 'k3', 4], ['b', 'TPFR-210-130-010-0008 Piñón Z18 de transportador', 4, 'k4', 3], ['c', 'TPFR-200-110-020-0040 Buje de bronce Ø40', 4, 'k3', 1.5]]),
    ...ov('sg-r2', 'Ov 5002-1', 'Avícola Delta', 'TPFR-400-100-010-0200 Transmisión de cinta (ejemplo)', 1, [['a', 'TPFR-200-110-020-0031 Eje de transportador', 1, 'k3', 2], ['b', 'TPFR-210-130-010-0008 Piñón Z18 de transportador', 2, 'k4', 1.5]]),
    ...ov('sg-r3', 'Ov 5003-1', 'Granja Sur', 'TPFR-400-100-010-0300 Rodillo tensor (ejemplo)', 3, [['a', 'TPFR-200-110-020-0031 Eje de transportador', 3, 'k3', 5], ['b', 'TPFR-200-110-020-0077 Tapa de rodillo torneada', 6, 'k3', 2]])] };
};
// Vista previa de Cerrar en lote encadenado (18/12): operario «Demo Lote» con 3 bujes planificados en lote desde ayer a las 7
const conLoteDemo = S => {
  if (S.tareas.some(t => t.id === 'ld-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const d = E.addDays(E.today(), -1), T = (id, nom, hora) => ({ ...E.blankTask('rep'), id, orden: 'Ov 5100-1', cliente: 'Demo', nombre: nom, cant: 4, operacionId: 'k3', ops: ['o98'], hh: 2, estado: 'pendiente', inicio: d + 'T' + hora, creada: d, lote: 'ld1', loteNom: 'Lote demo (bujes)' });
  return { ...S, operarios: [...S.operarios, { id: 'o98', nombre: 'Demo Lote', activo: true, op1: 'k3' }], tareas: [...S.tareas,
    { ...E.blankTask('rep'), id: 'ld-ov', orden: 'Ov 5200-1', cliente: 'Granja Norte', nombre: 'TPFD-114-900-1801 Pata chica', cant: 6, operacionId: 'k5', ops: [], hh: 3, estado: 'pendiente', creada: d },   // la misma pata del proyecto: «Editar en lote» sugiere sumarla
    T('ld-1', 'TPFR-200-110-020-0041 Buje demo A', '07:00'), T('ld-2', 'TPFR-200-110-020-0042 Buje demo B', '09:00'), T('ld-3', 'TPFR-200-110-020-0043 Buje demo C', '11:00')] };
};
// Vista previa de Cerrar en lote con horario real (23/12): «Demo Lote 7», 7 piezas hoy desde las 9 (3,5 h planificadas), con una tarea hecha antes y otra en curso después
const conLote7Demo = S => {
  if (S.tareas.some(t => t.id === 'l7-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const d = E.today(), T = (id, nom, x) => ({ ...E.blankTask('rep'), id, orden: 'Ov 5600-1', cliente: 'Demo', nombre: nom, cant: 1, operacionId: 'k3', ops: ['o96'], turno: 'normal', creada: d, ...x });
  let c = d + 'T09:00'; const S1 = { ...S, operarios: [...S.operarios, { id: 'o96', nombre: 'Demo Lote 7', activo: true, op1: 'k3' }] }, l = [];
  for (let i = 1; i <= 7; i++) { const t = T('l7-' + i, `TPFR-200-110-020-007${i} Buje lote ${i}`, { hh: 0.5, estado: 'pendiente', inicio: c, lote: 'l7', loteNom: 'Lote de 7 piezas (9 a 11)' }); l.push(t); c = E.finOf({ ...S1, tareas: [t] }, t); }
  return { ...S1, tareas: [...S1.tareas, T('l7-a', 'TPFR-200-110-020-0070 Eje hecho antes del lote', { hh: 2, hhReal: 2, estado: 'terminada', avance: 100, inicio: d + 'T07:00', finReal: d + 'T09:00', realFin: true, crono: { acum: 2, desde: null } }), ...l,
    T('l7-z', 'TPFR-200-110-020-0079 Eje después del lote', { hh: 3, estado: 'en proceso', inicio: d + 'T11:00', crono: { acum: 0, desde: d + 'T11:00' } })] };
};
// Vista previa de tareas superpuestas (23/12): «Demo Superpuesto» con dos piezas que se pisan hoy de 10 a 11 y otra que no
const conSupDemo = S => {
  if (S.tareas.some(t => t.id === 'sp-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const d = E.today(), T = (id, nom, ini, hh) => ({ ...E.blankTask('rep'), id, orden: 'Ov 5700-1', cliente: 'Demo', nombre: nom, cant: 1, operacionId: 'k3', ops: ['o95'], turno: 'normal', creada: d, hh, hhReal: hh, estado: 'terminada', avance: 100, inicio: d + 'T' + ini, finReal: d + 'T' + E.pad(Number(ini.slice(0, 2)) + hh) + ':00', realFin: true, crono: { acum: hh, desde: null } });
  return { ...S, operarios: [...S.operarios, { id: 'o95', nombre: 'Demo Superpuesto', activo: true, op1: 'k3' }], tareas: [...S.tareas,
    T('sp-0', 'TPFR-200-110-020-0080 Eje sin problema', '07:00', 1), T('sp-1', 'TPFR-200-110-020-0081 Eje superpuesto A', '08:00', 3), T('sp-2', 'TPFR-200-110-020-0082 Eje superpuesto B', '10:00', 2)] };
};
// Vista previa de «Pegar a la anterior» en un hueco (23/12): «Demo Hueco», mañana (próximo día hábil) 0,63 h y el siguiente 2,5 h; una pieza de 2 h y otra de 12 h sin fecha
const conHuecoDemo = S => {
  if (S.tareas.some(t => t.id === 'hu-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const sig = d => { do d = E.addDays(d, 1); while (!E.isWork(S, d)); return d; }, d1 = sig(E.today()), d2 = sig(d1);
  const T = (id, nom, hh, d) => ({ ...E.blankTask('rep'), id, orden: 'Ov 5800-1', cliente: 'Demo', nombre: nom, cant: 1, operacionId: 'k3', ops: ['o94'], turno: 'normal', creada: E.today(), hh, inicio: d ? E.normStart(S, d + 'T00:00', 'normal', []) : null });
  return { ...S, operarios: [...S.operarios, { id: 'o94', nombre: 'Demo Hueco', activo: true, op1: 'k3' }], tareas: [...S.tareas,
    { ...T('hu-0', 'TPFR-200-110-020-0089 Pieza en curso hoy', 8.5, E.today()), estado: 'en proceso', crono: { acum: 0, desde: E.normStart(S, E.today() + 'T00:00', 'normal', []) } },
    T('hu-1', 'TPFR-200-110-020-0090 Tapa demo', 0.63, d1), T('hu-2', 'TPFR-200-110-020-0091 Eje demo planificado', 2.5, d2), T('hu-3', 'TPFR-200-110-020-0092 Pieza para el hueco', 2), T('hu-4', 'TPFR-200-110-020-0093 Pieza larga', 12),
    ...[1, 2, 3].map(i => ({ ...T('hu-l' + i, `TPFR-200-110-020-01${i}5 Pieza de lote ${i} (ejemplo)`, i), ops: [] }))] };   // 30/12: para «Pegar a la anterior» en Editar en lote
};
// Vista previa de elegir el hueco en el calendario (31/12): «Demo Calendario»; el próximo día hábil tiene una tarea a la mañana, un hueco de 2 h, otra de 1,5 h y libre el final; una pieza de 1,5 h, otra de 4 h y otra sin horas, sin fecha
const conCalDemo = S => {
  if (S.tareas.some(t => t.id === 'cd-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  let d = E.addDays(E.today(), 1); while (!E.isWork(S, d)) d = E.addDays(d, 1);
  const T = (id, nom, hh, ini) => ({ ...E.blankTask('rep'), id, orden: 'Ov 5900-1', cliente: 'Demo', nombre: nom, cant: 1, operacionId: 'k3', ops: ini ? ['o88'] : [], turno: 'normal', creada: E.today(), hh, inicio: ini || null });
  const i1 = E.normStart(S, d + 'T00:00', 'normal', []), f1 = E.addWork(S, i1, 2, 'normal', []).end, i2 = E.addWork(S, f1, 2, 'normal', []).end;
  return { ...S, operarios: [...S.operarios, { id: 'o88', nombre: 'Demo Calendario', activo: true, op1: 'k3' }], tareas: [...S.tareas,
    T('cd-1', 'TPFR-200-110-020-0201 Tarea de la mañana', 2, i1), T('cd-2', 'TPFR-200-110-020-0202 Tarea del mediodía', 1.5, i2),
    T('cd-3', 'TPFR-200-110-020-0203 Pieza corta para ubicar', 1.5), T('cd-4', 'TPFR-200-110-020-0204 Pieza de 4 h para ubicar', 4), T('cd-5', 'TPFR-200-110-020-0205 Pieza sin horas', 0)] };
};
// Vista previa de Rearmar tramos (21/12): operario «Demo Fresa» con una pieza frenada 3 veces que no quedó partida (como antes del arreglo)
const conFrenadasDemo = S => {
  if (S.tareas.some(t => t.id === 'rf-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  let d1 = E.addDays(E.today(), -4); while (!E.isWork(S, d1)) d1 = E.addDays(d1, -1);
  let d2 = E.addDays(d1, 1); while (!E.isWork(S, d2)) d2 = E.addDays(d2, 1);
  const hist = [{ motivo: 'Máquina', nota: '', desde: d1 + 'T15:00', retomada: d2 + 'T09:12' }, { motivo: 'Máquina', nota: '', desde: d1 + 'T15:00', retomada: d2 + 'T09:12' }, { motivo: 'Máquina', nota: '', desde: d1 + 'T15:00', retomada: d2 + 'T06:12' }];   // como el caso real: 3 frenadas con la misma hora (correcciones)
  return { ...S, operarios: [...S.operarios, { id: 'o97', nombre: 'Demo Fresa', activo: true, op1: 'k3' }], tareas: [...S.tareas,
    { ...E.blankTask('rep'), id: 'rf-1', orden: 'Ov 5300-1', cliente: 'Demo', nombre: 'TPFD-005-202-1882 Módulo demo frenado (ejemplo)', cant: 36, operacionId: 'k3', ops: ['o97'], hh: 36, turno: 'normal', estado: 'en proceso', inicio: d2 + 'T06:12', crono: { acum: 0, desde: d2 + 'T06:12' }, frenoHist: hist, creada: d1 }] };
};
// Vista previa de planilla y app en la misma operación (28/12): un eje hecho una vez en la app con Torneado (150 u., 16,28 h) y una vez cargado de la planilla (30 u., 2,5 h de Mecanizado)
const conPlanillaDemo = S => {
  if (S.tareas.some(t => t.id === 'pl-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const nombre = 'TPFR-200-110-020-0700 Eje demo planilla y app';
  return { ...S, tareas: [...S.tareas, { ...E.blankTask('rep'), id: 'pl-1', orden: 'Ov 5900-1', cliente: 'Demo', nombre, cant: 150, restan: 0, operacionId: 'k3', ops: ['o3'], hh: 12.5, hhReal: 16.28, estado: 'terminada', avance: 100, inicio: '2026-12-23T07:00', finReal: '2026-12-28T07:30' }],
    historico: [...(S.historico || []), { id: 'pl-h', src: 'planilla', nombre, hh: 2.5, cant: 30, fecha: '2026-08-14', fila: 72, hhCat: { tf1: 2.5 }, opsTxt: 'Dylan' }] };
};
// Vista previa de Tiempos por proceso (22/12): dos piezas con Fresado hecho en Rectificado y Agujereado, varias veces
const conProcDemo = S => {
  if (S.tareas.some(t => t.id === 'pn-1') || !S.operaciones.some(o => o.id === 'k4')) return S;
  const pieza = (id, nom, cant, f, tor, rec, agu) => { const b = { ...E.blankTask('rep'), estado: 'terminada', avance: 100, inicio: f + 'T07:00', finReal: f + 'T15:00', cant };
    const p = (n, suf, pn, op, o, hh) => ({ ...b, id: id + '-' + n, parentId: id, parte: true, proceso: n > 1, nombre: `${nom} ${suf}`, procNom: pn, operacionId: op, ops: [o], hh, hhReal: hh });
    return [{ ...b, id, orden: 'Ov 54' + id.slice(-1) + '0-1', cliente: 'Demo', nombre: nom, partes: true, operacionId: 'k3', hh: tor + rec + agu }, p(1, '(Desbaste · Torneado) (parte 1)', 'Desbaste', 'k3', 'o3', tor), p(2, '(Rectificado · Fresado)', 'Rectificado', 'k4', 'o9', rec), p(3, '(Agujereado · Fresado)', 'Agujereado', 'k4', 'o9', agu)]; };
  const A = 'TPFR-200-110-020-0600 Placa base demo', B = 'TPFR-200-110-020-0601 Brida demo';
  return { ...S, tareas: [...S.tareas, ...pieza('pn-1', A, 4, '2026-11-10', 4, 8, 2), ...pieza('pn-2', A, 2, '2026-12-01', 2, 3, 1.5), ...pieza('pn-3', B, 10, '2026-12-10', 5, 10, 5)] };
};
// Vista previa de Taller en lista y huecos (23/12): dos casos viejos de Taller (uno terminado con una tarea abierta) y «Demo Horario», ayer de 10:20 a 12 y desde las 14 sin tareas
const conTallerDemo = S => {
  if (S.tareas.some(t => t.id === 'td-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  let d = E.addDays(E.today(), -1); while (!E.isWork(S, d)) d = E.addDays(d, -1);
  const T = (id, pr, nom, x) => ({ ...E.blankTask('proy', pr), id, nombre: nom, creada: d, turno: 'normal', ...x });
  const hecha = (a, b, h, x) => ({ ops: ['o93'], estado: 'terminada', avance: 100, inicio: d + 'T' + a, finReal: d + 'T' + b, realFin: true, hh: h, hhReal: h, crono: { acum: h, desde: null }, ...x });
  return { ...S, operarios: [...S.operarios, { id: 'o93', nombre: 'Demo Horario', activo: true, op1: 'k3', op2: 'k4' }],
    proyectos: [...S.proyectos, { id: 'td-p1', nombre: 'Mantenimiento de tornos', ini: 'TL', color: '#8fbf5a', entrega: '', tl: true }, { id: 'td-p2', nombre: 'Estanterías depósito', ini: 'TL', color: '#6f9df5', entrega: '', tl: true, terminado: true, terminadoEl: d }],
    tareas: [...S.tareas, T('td-1', 'td-p1', 'Cambiar correas torno 2', { hh: 3, operacionId: 'k3' }), T('td-2', 'td-p1', 'Engrasar bancada torno 1', hecha('07:00', '08:00', 1)), T('td-3', 'td-p2', 'Soldar soportes de estantería', hecha('08:00', '09:00', 1)), T('td-4', 'td-p2', 'Pintar estanterías', { hh: 2 }),
      { ...E.blankTask('rep'), id: 'td-5', orden: 'Ov 5900-1', cliente: 'Demo', nombre: 'TPFR-200-110-020-0095 Eje demo de la mañana', creada: d, turno: 'normal', operacionId: 'k3', ...hecha('09:00', '10:20', 1.33) },
      { ...E.blankTask('rep'), id: 'td-6', orden: 'Ov 5900-2', cliente: 'Demo', nombre: 'TPFR-200-110-020-0096 Eje demo de la tarde', creada: d, turno: 'normal', operacionId: 'k3', ...hecha('12:00', '14:00', 1.5) }] };
};
// Vista previa de jornadas reducidas (24/12): «Demo Media jornada» con el próximo día hábil lleno (tres tareas) y el siguiente también, para ver el cartel al cargar la jornada reducida
const conReducidaDemo = S => {
  if (S.tareas.some(t => t.id === 'jr-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  let d1 = E.addDays(E.today(), 1); while (!E.isWork(S, d1)) d1 = E.addDays(d1, 1); let c = E.normStart(S, d1 + 'T00:00', 'normal', []);
  const T = (id, nom, hh) => { const t = { ...E.blankTask('rep'), id, orden: 'Ov 6000-1', cliente: 'Demo', nombre: nom, cant: 1, operacionId: 'k3', ops: ['o92'], turno: 'normal', creada: E.today(), hh, inicio: c }; c = E.normStart(S, E.addWork(S, c, hh, 'normal', []).end, 'normal', []); return t; };
  return { ...S, operarios: [...S.operarios, { id: 'o92', nombre: 'Demo Media jornada', activo: true, op1: 'k3' }], tareas: [...S.tareas, T('jr-1', 'TPFR-200-110-020-0101 Eje de la mañana', 3), T('jr-2', 'TPFR-200-110-020-0102 Eje que no entra', 3), T('jr-3', 'TPFR-200-110-020-0103 Eje de la tarde', 3), T('jr-4', 'TPFR-200-110-020-0104 Eje del día siguiente', 4)] };
};
// Vista previa del 29/12: apellidos inventados para los operarios de ejemplo (los «Demo …» quedan sin apellido) y una tarea terciaria para Raúl
const APES = ['Molina', 'Acosta', 'Zapata', 'Benítez', 'Quiroga', 'Ferreyra', 'Ibarra', 'Domínguez', 'Vera', 'Luna'];
const conApellidos = S => ({ ...S, operarios: S.operarios.map((o, i) => o.nom !== undefined ? o : /^Demo /.test(o.nombre) ? { ...o, nom: o.nombre, apellido: '' } : APES[i] ? { ...o, nom: o.nombre, apellido: APES[i], nombre: `${o.nombre} ${APES[i]}`, ...(i === 0 ? { op3: 'k3' } : {}) } : o) });
// Vista previa del 30/12: «ESC-950» con piezas en proceso a dos niveles (una sin fecha) y una pieza partida con la parte 2 pendiente (no debe verse en proceso)
const conEnProcDemo = S => {
  const b0 = S.tareas.find(t => /^ESC-120/.test(t.nombre)); if (!b0 || S.tareas.some(t => t.id === 'ep-0')) return S;
  const T = (id, nombre, parentId, mas) => ({ ...E.blankTask('proy', b0.proyId), id, nombre, parentId, creada: E.today(), operacionId: b0.operacionId, ...mas });
  const ini = E.normStart(S, E.today() + 'T00:00', 'normal', []);
  return { ...S, tareas: [...S.tareas, T('ep-0', 'ESC-950 Varios niveles (ejemplo)', null, { hh: 0, operacionId: '' }), T('ep-1', 'Mecanizado', 'ep-0', { agrupa: true, hh: 0, operacionId: '' }),
    T('ep-2', 'ESC-951 Eje en proceso', 'ep-1', { estado: 'en proceso', hh: 12, inicio: ini, ops: b0.ops }), T('ep-3', 'ESC-952 Eje pendiente', 'ep-1', { hh: 30, inicio: ini }), T('ep-4', 'ESC-953 En proceso sin fecha', 'ep-0', { estado: 'en proceso', hh: 4 }),
    T('ep-5', 'ESC-960 Partida, resto pendiente (ejemplo)', null, { estado: 'en proceso', partes: true, hh: 8, inicio: ini }), T('ep-6', 'ESC-960 (parte 1)', 'ep-5', { estado: 'terminada', parte: true, hh: 3, hhReal: 3, inicio: ini }), T('ep-7', 'ESC-960 (parte 2)', 'ep-5', { parte: true, hh: 5, inicio: ini })] };
};
// Vista previa del 30/12 (segunda parte): «ESC-970» con secciones cargadas antes, sin marcar como solo grupo (Soldado lleva horas propias: no se toca)
const conSeccDemo = S => {
  const b0 = S.tareas.find(t => /^ESC-120/.test(t.nombre)); if (!b0 || S.tareas.some(t => t.id === 'sg-0')) return S;
  const T = (id, nombre, parentId, mas) => ({ ...E.blankTask('proy', b0.proyId), id, nombre, parentId, creada: E.today(), ...mas });
  return { ...S, tareas: [...S.tareas, T('sg-0', 'ESC-970 Secciones ya cargadas (ejemplo)', null), T('sg-1', 'Mecanizado', 'sg-0'), T('sg-2', 'ESC-971 Eje', 'sg-1', { hh: 3, operacionId: b0.operacionId }), T('sg-3', 'Corte Manual', 'sg-0'), T('sg-4', 'ESC-972 Perfil', 'sg-3', { hh: 1 }), T('sg-5', 'Soldado', 'sg-0', { hh: 2 }), T('sg-6', 'ESC-973 Pata', 'sg-5', { hh: 2 })] };
};
// Vista previa del 30/12 (tercera parte): fecha de venta en los repuestos de ejemplo (algunos quedan sin fecha)
const conVentaDemo = S => ({ ...S, tareas: S.tareas.map((t, i) => t.tipo === 'rep' && !t.parentId && t.fechaVenta === undefined && i % 4 ? { ...t, fechaVenta: E.addDays(t.creada || E.today(), -(2 + i % 9)) } : t) });
// 30/12: repuestos repetidos, como los casos reales (cambió la forma de la descripción, o la planilla trajo un 0 adelante)
const conRepeDemo = S => S.tareas.some(t => t.id === 'rpd1') ? S : { ...S, tareas: [...S.tareas, ...[
  ['rpd1', 'Ov 4686-1', 'Cliente Demo B', 'TPFR-004-401-0499 - Buje de Pateador (090100379 / 15273)', 50, ''], ['rpd2', 'Ov 4686-1', 'Cliente Demo B', 'TPFR-004-401-0499 (090100379 / 15273) Buje de Pateador', 50, '2026-12-03'],
  ['rpd3', 'OV-2', 'Avícola Demo', '0 Rectificado par de ejes arrastradores', 1, ''], ['rpd4', 'OV-2', 'Avícola Demo', 'Rectificado par de ejes arrastradores', 1, '2026-06-23'],
  ['rpd5', 'Ov 4725-10', 'Ávila Demo', 'TPFR-004-003-0253 (3961619) Rolo Evisceradora', 24, '2026-12-17'], ['rpd7', 'OC 1122-1', 'Stock', 'TPFR-004-003-0253 (3961619) Eje 3961619', 150, '2026-07-22'], ['rpd8', 'OC 1158-1', 'Stock', 'TPFR-004-001-0210 (EJE MBP 25) Eje de mancal', 30, '2026-09-02'], ['rpd9', 'Ov 4714-4', 'Granja Sur', 'TPFR-004-001-0210 (EJE MBP 25) Eje de mancal', 25, '2026-12-18'], ['rpd6', 'Ov 4725-2', 'Ávila Demo', 'TPFR-004-003-0253 (3961619) Rolo Evisceradora', 25, '2026-12-01']
].map(([id, orden, cliente, nombre, cant, fechaVenta]) => ({ ...E.blankTask('rep'), id, orden, cliente, nombre, cant, fechaVenta }))] };
// Vista previa del 30/12: planificación del 4 al 18/1 para Molina, Zapata y Benítez, con entregas, una frenada y una pieza sin horas (Exportar planificación)
const conPlanDemo = S => {
  if (S.tareas.some(t => t.id === 'pe-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  const T = (id, orden, cliente, nombre, cant, operacionId, op, hh, inicio, mas) => ({ ...E.blankTask('rep'), id, orden, cliente, nombre, cant, operacionId, ops: op ? [op] : [], hh, inicio, estado: op ? 'proximo' : 'pendiente', turno: 'normal', creada: E.today(), ...mas });
  let S1 = S; const fila = (op, k, l) => { let c = E.normStart(S1, '2027-01-04T00:00', 'normal', [op]); l.forEach(([id, orden, cli, nom, cant, hh, mas]) => { const t = T(id, orden, cli, nom, cant, k, op, hh, c, mas); S1 = { ...S1, tareas: [...S1.tareas, t] }; if (hh) c = E.normStart(S1, E.addWork(S1, c, hh, 'normal', [op]).end, 'normal', [op]); }); };
  fila('o3', 'k3', [['pe-1', 'Ov 6101-1', 'Granja Sur', 'TPFR-200-110-020-0015 Eje de mancal', 8, 14, { prioridad: 'alta', entrega: '2027-01-08' }], ['pe-2', 'Ov 6102-1', 'Avícola Delta', 'TPFR-200-110-020-0040 Buje de bronce Ø40', 60, 11, { obs: 'Ajuste H7 en el agujero' }], ['pe-3', 'Ov 6103-1', 'Camelias', 'TPFR-200-110-020-0500 Eje demo desglose', 25, 30, { entrega: '2027-01-12' }], ['pe-4', 'Ov 6104-1', 'Granja Norte', 'TPFR-210-130-010-0008 Piñón Z18 de transportador', 12, 16]]);
  fila('o1', 'k5', [['pe-5', 'Ov 6105-1', 'Cabaña Norte', 'TPFR-300-170-010-0210 Soporte de eje soldado', 6, 20], ['pe-6', 'Ov 6106-1', 'Granja Sur', 'TPFR-300-170-010-0220 Bastidor de cinta', 2, 26, { entrega: '2027-01-15' }], ['pe-7', 'Ov 6107-1', 'Stock', 'TPFR-300-170-010-0230 Tapa de protección', 4, 0]]);
  fila('o4', 'k4', [['pe-8', 'Ov 6108-1', 'Avícola Delta', 'TPFR-210-130-010-0044 Guía de patas inox', 40, 22], ['pe-9', 'Ov 6109-1', 'Granja Norte', 'TPFR-210-130-010-0050 Placa base fresada', 10, 18]]);
  return { ...S1, tareas: [...S1.tareas, T('pe-10', 'Ov 6110-1', 'Camelias', 'TPFR-210-130-010-0060 Corona Z40', 3, 'k4', 'o4', 9, '2026-12-28T07:00', { estado: 'pendiente', frenada: { motivo: 'Falta de material', nota: 'Llega el 6/1', desde: '2026-12-28T10:00' } }),
    T('pe-11', 'Ov 6111-1', 'Stock', 'TPFR-200-110-020-0111 Separador torneado', 50, 'k3', null, 6, null), T('pe-12', 'Ov 6112-1', 'Granja Sur', 'TPFR-300-170-010-0240 Soporte lateral', 5, 'k5', null, 8, '2027-01-11T07:00')] };
};
// Vista previa de «Partir entre operarios» (31/12): un ensamble de 20 h que «Demo Ensamble A» empezó el día hábil anterior y otro de 12 h sin empezar
const conEnsDemo = S => {
  if (S.tareas.some(t => t.id === 'en-1') || !S.operaciones.some(o => o.id === 'k3')) return S;
  let d = E.addDays(E.today(), -1); while (!E.isWork(S, d)) d = E.addDays(d, -1); const ini = E.normStart(S, d + 'T00:00', 'normal', []), k = (S.operaciones.find(o => /ensambl|armad/i.test(o.nombre)) || { id: 'k3' }).id;
  const T = (id, nom, hh, mas) => ({ ...E.blankTask('rep'), id, orden: 'Ov 6200-' + id.slice(-1), cliente: 'Demo', nombre: nom, cant: 1, operacionId: k, turno: 'normal', creada: d, hh, ops: ['o86'], ...mas });
  return { ...S, operarios: [...S.operarios, { id: 'o86', nombre: 'Demo Ensamble A', activo: true, op1: k }, { id: 'o87', nombre: 'Demo Ensamble B', activo: true, op1: k }], tareas: [...S.tareas,
    T('en-1', 'TPFR-200-110-020-0801 Ensamble largo en curso', 20, { estado: 'en proceso', inicio: ini, crono: { acum: 0, desde: ini } }), T('en-2', 'TPFR-200-110-020-0802 Ensamble sin empezar', 12, { ops: [] }), T('en-3', 'TPFR-200-110-020-0803 Armado que terminó B', 2, { ops: ['o87'], estado: 'terminada', avance: 100, hhReal: 2, inicio: ini, finReal: E.addWork(S, ini, 2, 'normal', []).end, realFin: true, crono: { acum: 2, desde: null } })] };
};
const db = { inicial: () => conEnsDemo(conPlanDemo(conCalDemo(conRepeDemo(conVentaDemo(conApellidos(conSeccDemo(conEnProcDemo(conPlanillaDemo(conReducidaDemo(conTallerDemo(conProcDemo(conFrenadasDemo(conHuecoDemo(conSupDemo(conLote7Demo(conLoteDemo(conSigDemo(conRecetas(conMaterial(loadState())))))))))))))))))))), escribir: (p, n) => { try { localStorage.setItem(KEY, JSON.stringify(n)); } catch (e) { } }, stock: cb => { cb({ items: STOCK, dolar: 1200, ts: Date.now() }); return () => { }; } };
createRoot(document.getElementById('root')).render(<App db={db} />);

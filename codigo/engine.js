// ===== Motor de fechas, cargas y empuje (sin React: se puede reutilizar en la versión Android) =====
export const pad = n => String(n).padStart(2, '0');
export const ds = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const pd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (s, n) => { const d = pd(s); d.setDate(d.getDate() + n); return ds(d); };
export const dow = s => pd(s).getDay();
export const diffDays = (a, b) => Math.round((pd(b) - pd(a)) / 864e5);
export const split = dt => { const [d, t] = dt.split('T'); const [h, m] = t.split(':').map(Number); return [d, h * 60 + m]; };
export const join = (d, m) => { m = Math.round(m); if (m >= 1440) { d = addDays(d, Math.floor(m / 1440)); m %= 1440; } return `${d}T${pad(Math.floor(m / 60))}:${pad(m % 60)}`; };
export const hm = s => { const [h, m] = (s || '0:0').split(':').map(Number); return h * 60 + (m || 0); };
export const today = () => ds(new Date());
export const nowDT = () => { const n = new Date(); return `${ds(n)}T${pad(n.getHours())}:${pad(n.getMinutes())}`; };
export const monday = s => { const g = dow(s); return addDays(s, g === 0 ? -6 : 1 - g); };
export const uid = () => Math.random().toString(36).slice(2, 9);

const DIAS = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
export const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
export const fD = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '—';
export const fDia = d => `${DIAS[dow(d)]} ${fD(d)}`;
export const fDT = dt => dt ? `${fDia(dt.slice(0, 10))} ${dt.slice(11, 16)}` : '—';
export const fH = h => (h == null || isNaN(h)) ? '—' : (Math.round(h * 10) / 10).toLocaleString('es-AR') + ' h';
export const fN = h => (Math.round(h * 10) / 10).toLocaleString('es-AR');

// ---- Calendario laboral ----
export function seasonAt(S, d) {
  let t = S.cfg.temporadas[0].t;
  for (const x of S.cfg.temporadas) if (x.desde <= d) t = x.t;
  return t;
}
export const seasonNow = S => S.cfg.temporadas[S.cfg.temporadas.length - 1].t;
export function schedAt(S, d) {
  const h = S.cfg.horarios[seasonAt(S, d)], r = reducidaDe(S, d);
  const s = { in: hm(h.entrada), out: hm(h.salida), bi: hm(h.descansoIni), bm: Number(h.descansoMin) || 0 };
  return r ? horarioRed(s, hm(r.entrada), hm(r.salida), !!r.sinDescanso) : s;
}
// ---- Jornadas reducidas (24/12): días hábiles con otro horario (por ejemplo media jornada el 24 y el 31) ----
// S.cfg.reducidas = [{ fecha, nombre, entrada, salida, sinDescanso }]. Todo el motor toma el horario de schedAt, así que con esto cambian la capacidad,
// los fines, el cronómetro, los huecos, las horas disponibles y desde dónde arrancan las extras de ese día.
export const reducidaDe = (S, d) => { const l = S.cfg.reducidas; return (l && l.length && l.find(r => r.fecha === d)) || null; };
// Horario efectivo: el descanso cuenta solo si cae adentro; si toca la entrada o la salida, la jornada arranca o termina en el descanso
function horarioRed(s, a, b, sin) {
  const bf = s.bi + s.bm;
  if (sin || !(s.bm > 0) || s.bi >= b || bf <= a) return { in: a, out: b, bi: s.bi, bm: 0 };
  if (s.bi <= a) return { in: Math.min(bf, b), out: b, bi: s.bi, bm: 0 };
  if (bf >= b) return { in: a, out: s.bi, bi: s.bi, bm: 0 };
  return { in: a, out: b, bi: s.bi, bm: s.bm };
}
const _hhmm = m => pad(Math.floor(m / 60)) + ':' + pad(m % 60);
const schedTemp = (S, d) => schedAt({ cfg: { ...S.cfg, reducidas: null } }, d);   // el horario de la temporada, sin la jornada reducida
// Propuesta para un día: desde la entrada normal, la mitad de las horas de la jornada
export function mediaJornada(S, d) {
  const s = schedTemp(S, d), m = Math.round((s.out - s.in - s.bm) / 2), f = s.in + m;
  return { entrada: _hhmm(s.in), salida: _hhmm(s.bm > 0 && f > s.bi ? f + s.bm : f) };
}
// Horas netas de una jornada reducida, las de la jornada normal de ese día y el descanso que cae adentro (null si ninguno)
export function horasRed(S, r) {
  const s = schedTemp(S, r.fecha), a = hm(r.entrada), b = hm(r.salida), x = horarioRed(s, a, b, !!r.sinDescanso);
  return { h: Math.max(0, x.out - x.in - x.bm) / 60, normal: (s.out - s.in - s.bm) / 60, descanso: s.bm > 0 && s.bi > a && s.bi + s.bm < b ? { ini: _hhmm(s.bi), min: s.bm } : null };
}
export const txtRed = r => `${r.entrada} a ${r.salida}`;
// Después de cambiar las jornadas reducidas (S = antes, S2 = después): las sin empezar que caían fuera del horario nuevo van al próximo momento de trabajo,
// y lo que ahora choca con una tarea que termina más tarde se corre lo justo (reflow: respeta predecesoras y deja la marca de empuje).
// Lo que está en marcha no cambia de inicio por el horario. Devuelve { S, n } con n = tareas que se mueven.
export function correrPorJornada(S, S2) {
  let W = S2; const get = id => W.tareas.find(x => x.id === id);
  S.tareas.filter(t => t.inicio && (t.ops || []).length && t.estado !== 'terminada' && !t.tercerizada && !t.frenada && !deTerminado(S, t) && isLeaf(S, t.id)).sort((a, b) => a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0).forEach(t0 => {
    const t = get(t0.id), ni = normStart(W, t.inicio, t.turno, t.ops);
    if (esPend(t) && ni > normStart(S, t.inicio, t.turno, t.ops)) W = patchTask(W, t.id, { inicio: ni, empuje: t.empuje || t.inicio }, true);
    else if (finOf(W, t) > finOf(S, t0)) W = reflow(W, t.id); });
  let n = 0; W.tareas.forEach((x, i) => { if (x.inicio !== S2.tareas[i].inicio) n++; });
  return { S: n ? W : S2, n };
}
export const netOf = h => (hm(h.salida) - hm(h.entrada) - (Number(h.descansoMin) || 0)) / 60;
export const feriadoDe = (S, d) => S.feriados.find(f => f.fecha === d);
export const choque = (a, b) => (a || 'normal') === (b || 'normal') || a === 'ambos' || b === 'ambos';   // dos turnos que se pisan
// Solapes (18/11): las operaciones marcadas "Se puede solapar" en Configuración (centro de mecanizado y router: máquinas automáticas, un operario controla las dos)
// pueden correr a la vez con el mismo operario. Dos tareas solapan si las dos son de operaciones solapables y DISTINTAS (una misma máquina no hace dos a la vez).
export const opSolapa = (S, t) => !!t && !!t.operacionId && (S.operaciones || []).some(o => o.id === t.operacionId && o.solapa);
export const solapan = (S, a, b) => !!a && !!b && a.id !== b.id && !!a.operacionId && a.operacionId !== b.operacionId && opSolapa(S, a) && opSolapa(S, b);
export const isWork = (S, d) => { const g = dow(d); return g >= 1 && g <= 5 && !feriadoDe(S, d); };
// Disponibilidad del operario: nuevo = cuenta desde su fecha "desde"; ocasional = solo los días que se marcaron en "dias" (de lunes a viernes no feriados)
export const noDispDe = (S, op, d) => {
  const o = (S.operarios || []).find(x => x.id === op); if (!o) return null;
  if (o.desde && d < o.desde) return 'Aún no ingresó';
  if (o.ocasional && isWork(S, d) && !(o.dias || []).includes(d)) return 'No viene';
  return null;
};
export const ausenciaReal = (S, op, d) => (S.ausencias || []).find(a => a.opId === op && a.desde <= d && d <= a.hasta);   // cualquiera que toque ese día (aunque sea medio día)
// Motivos de ausencia precargados (nombre + color). Si el administrador nunca los editó (S.motivosAus no existe) se usan estos.
export const MOTIVOS_AUS_BASE = [
  { id: 'm-vac', nombre: 'Vacaciones', color: '#378ADD' },
  { id: 'm-falta', nombre: 'Falta', color: '#E24B4A' },
  { id: 'm-enf', nombre: 'Enfermedad', color: '#7F77DD' },
  { id: 'm-lic', nombre: 'Licencia', color: '#1D9E75' },
];
export const motivosAus = S => (Array.isArray(S.motivosAus) ? S.motivosAus : MOTIVOS_AUS_BASE);
// Color de un motivo (se busca por nombre, sin importar mayúsculas); null si el motivo no está en la lista
export const colorAus = (S, motivo) => { const k = String(motivo || '').trim().toLowerCase(); const m = motivosAus(S).find(x => String(x.nombre || '').trim().toLowerCase() === k); return m ? m.color : null; };
// Estilo en línea con la variable --aus (la usan los estilos de los calendarios); undefined si el motivo no tiene color
export const ausStyle = (S, aus) => { const c = aus && colorAus(S, aus.motivo); return c ? { '--aus': c } : undefined; };
// Una ausencia puede tener hora de salida (desdeHora, el primer día) y de regreso (hastaHora, el último día); sin hora, son días enteros.
// Si tiene "destino" ('pv' o 'p:<id del caso>') es una salida a Post Venta: el tiempo fuera cuenta como horas del operario cargadas a ese destino.
export const tramoAus = (a, d) => [d === a.desde && a.desdeHora ? hm(a.desdeHora) : 0, d === a.hasta && a.hastaHora ? hm(a.hastaHora) : 1440];   // minutos del día d en que está fuera
const cubreJornada = (S, a, d) => { const [i, f] = tramoAus(a, d), s = schedAt(S, d); return i <= s.in && f >= s.out; };
// Para todo el motor, "no está" = ausencia que deja fuera toda la jornada de ese día, o no disponible (aún no ingresó / ocasional que no viene ese día).
// Una salida a mitad de jornada no entra acá: recorta los tramos trabajables del día (dayIv, capN, dispDia).
export const ausenciaDe = (S, op, d) => (S.ausencias || []).find(a => a.opId === op && a.desde <= d && d <= a.hasta && cubreJornada(S, a, d)) || (m => m ? { id: '_nd', opId: op, desde: d, hasta: d, motivo: m, auto: true } : null)(noDispDe(S, op, d));
// Tramos del día en que el operario está fuera por una ausencia que no cubre toda la jornada
export const tramosAus = (S, op, d) => (S.ausencias || []).filter(a => a.opId === op && a.desde <= d && d <= a.hasta && !cubreJornada(S, a, d)).map(a => tramoAus(a, d));
const jornadaIv = (S, d) => { const s = schedAt(S, d); return !isWork(S, d) ? [] : s.bm > 0 && s.bi > s.in && s.bi + s.bm < s.out ? [[s.in, s.bi], [s.bi + s.bm, s.out]] : [[s.in, s.out - s.bm]]; };
const solape = (iv, c) => iv.reduce((t, [a, b]) => t + Math.max(0, Math.min(b, c[1]) - Math.max(a, c[0])), 0);
// minutos de la jornada normal (sin el almuerzo) en que el operario está fuera; conSalidas = suma también las salidas a Post Venta
const minFuera = (S, op, d, conSalidas) => { const jv = jornadaIv(S, d); return (S.ausencias || []).filter(a => a.opId === op && a.desde <= d && d <= a.hasta && (conSalidas || !a.destino)).reduce((t, a) => t + solape(jv, tramoAus(a, d)), 0); };
const restar = (iv, cortes) => cortes.reduce((acc, [c0, c1]) => acc.flatMap(([a, b, x]) => { if (c1 <= a || c0 >= b) return [x ? [a, b, x] : [a, b]]; const r = []; if (c0 > a) r.push(x ? [a, c0, x] : [a, c0]); if (c1 < b) r.push(x ? [c1, b, x] : [c1, b]); return r; }), iv);
export const extraDe = (S, op, d) => Number(S.extras[op + '|' + d]) || 0;
export function capN(S, op, d) {
  if (!isWork(S, d) || ausenciaDe(S, op, d)) return 0;
  const s = schedAt(S, d); return Math.max(0, (s.out - s.in - s.bm - minFuera(S, op, d, true)) / 60);   // sin las horas que está fuera (ausencia o salida a Post Venta)
}

// Tramos trabajables de un día para un turno y un grupo de operarios
export const modoExtra = (S, op, d) => (S.extraModo || {})[op + '|' + d] === 'sigue' ? 'sigue' : 'aparte';
export const sigueDe = (S, op, d) => modoExtra(S, op, d) === 'sigue' ? extraDe(S, op, d) : 0;
// horas equivalentes de calendario que suma la extra "sigue" a una tarea de turno normal ese día
export const eqSigue = (S, d, ops) => ops.length ? ops.reduce((a, o) => a + sigueDe(S, o, d), 0) / ops.length : 0;
export function dayIv(S, d, turno, ops) {
  const iv = dayIv0(S, d, turno, ops), cortes = (ops || []).flatMap(o => tramosAus(S, o, d));   // si sale a mitad de jornada alguno de sus operarios, la tarea no avanza en ese tramo
  return cortes.length ? restar(iv, cortes) : iv;
}
function dayIv0(S, d, turno, ops) {
  if (ops && ops.length && ops.some(o => ausenciaDe(S, o, d))) return [];   // si falta alguno de sus operarios, ese día la tarea no avanza
  const s = schedAt(S, d), wd = isWork(S, d);
  if (turno === 'ambos') {   // normal + extra: el turno normal y después todas las horas extra de ese día
    const iv = !wd ? [] : s.bm > 0 && s.bi > s.in && s.bi + s.bm < s.out ? [[s.in, s.bi], [s.bi + s.bm, s.out]] : [[s.in, s.out - s.bm]];
    const h = ops.length ? Math.min(...ops.map(o => extraDe(S, o, d))) : 0; if (h > 0) { const st = wd ? s.out : s.in; iv.push([st, st + h * 60, true]); }
    return iv;
  }
  if (turno !== 'extra') {
    const iv = !wd ? [] : s.bm > 0 && s.bi > s.in && s.bi + s.bm < s.out ? [[s.in, s.bi], [s.bi + s.bm, s.out]] : [[s.in, s.out - s.bm]];
    const eq = eqSigue(S, d, ops); if (eq > 0) { const st = wd ? s.out : s.in; iv.push([st, st + eq * 60, true]); }
    return iv;
  }
  const h = ops.length ? Math.min(...ops.map(o => modoExtra(S, o, d) === 'sigue' ? 0 : extraDe(S, o, d))) : 0;
  if (h <= 0) return [];
  const st = wd ? s.out : s.in;
  return [[st, st + h * 60]];
}

// inicio + horas de calendario = fin (y reparto por día)
export function addWork(S, start, hours, turno, ops) {
  let [d, m] = split(start); let rem = Math.round(hours * 60); const segs = []; let end = start, guard = 0;
  if (rem <= 0) return { end: start, segs, ok: true, falta: 0 };
  while (rem > 0 && guard++ < 370) {
    for (const [a, b, x] of dayIv(S, d, turno, ops)) {
      const s = Math.max(a, m); if (s >= b) continue;
      const use = Math.min(b - s, rem); rem -= use;
      const last = segs[segs.length - 1];
      const g = last && last.d === d ? last : (segs.push({ d, h: 0, xe: 0, m0: s }), segs[segs.length - 1]); if (x) g.xe += use / 60; else g.h += use / 60;
      end = join(d, s + use);
      if (rem <= 0) break;
    }
    if (rem > 0) { d = addDays(d, 1); m = 0; }
  }
  return { end, segs, ok: rem <= 0, falta: rem / 60 };
}
// inicio + fin = horas de calendario
export function workBetween(S, start, end, turno, ops) {
  if (!start || !end || end <= start) return 0;
  const [d0, m0] = split(start), [d1, m1] = split(end); let tot = 0, d = d0, guard = 0;
  while (d <= d1 && guard++ < 800) {
    for (const [a, b] of dayIv(S, d, turno, ops)) {
      const s = Math.max(a, d === d0 ? m0 : 0), e = Math.min(b, d === d1 ? m1 : 1e9);
      if (e > s) tot += e - s;
    }
    d = addDays(d, 1);
  }
  return tot / 60;
}
// primer instante trabajable en o después de dt
export function normStart(S, dt, turno, ops) {
  let [d, m] = split(dt);
  for (let i = 0; i < 90; i++) {
    for (const [a, b] of dayIv(S, d, turno, ops)) if (m < b) return join(d, Math.max(a, m));
    d = addDays(d, 1); m = 0;
  }
  return dt;
}
// Grupo = solo resume a sus hijos (el ensamblaje general de primer nivel, o una tarea partida en partes).
// Cualquier otra pieza con hijos lleva su propio trabajo (soldar, armar…): tiene horas, operario y avance propios
// y no puede empezar hasta que terminen sus hijos.
export const esGrupo = (S, t) => !!t && (!!t.partes || !!t.agrupa || !t.parentId) && S.tareas.some(x => x.parentId === t.id);
export const hojaReal = (S, id) => !S.tareas.some(x => x.parentId === id);
export const isLeaf = (S, id) => !esGrupo(S, S.tareas.find(x => x.id === id));   // lleva trabajo propio (se programa)
// Proyectos, casos de Post Venta y trabajos de Taller marcados como terminados (11/12): lo que les quedó abierto no ocupa a ningún operario,
// no se reprograma ni suma a los avisos de Producción. Se ve y se cierra desde "Tareas por revisar" (abiertasRevisar).
const _term = new WeakMap(), _vacio = [];
export const idsTerminados = S => { const pr = S.proyectos || _vacio; let s = _term.get(pr); if (!s) { s = new Set(pr.filter(p => p.terminado).map(p => p.id)); _term.set(pr, s); } return s; };
export const deTerminado = (S, t) => !!t && t.tipo !== 'rep' && t.estado !== 'terminada' && idsTerminados(S).has(t.proyId);
// etapa por defecto según el nombre de la operación (se puede cambiar en Configuración → Operaciones)
const ETAPAS = [[/corte|router|oxicorte|plasma/, 1], [/lijad|rebab/, 2], [/plegad|curvad|rolad/, 3], [/torne|mecaniz|fresad|taladr/, 0], [/sold/, 5], [/limpi|pulid|granall/, 6], [/pintur|tratam/, 7], [/ensambl|armad|montaj/, 8]];
export const etapaOp = o => { if (o.etapa !== undefined && o.etapa !== null && o.etapa !== '' && !isNaN(Number(o.etapa))) return Number(o.etapa); const n = (o.nombre || '').toLowerCase(); const m = ETAPAS.find(([r]) => r.test(n)); return m ? m[1] : 9; };
// ---- Etapas de fabricación: en los proyectos que lo activan, cada etapa espera a las anteriores del mismo equipo ----
const _idx = new WeakMap();
function idx(S) {
  let c = _idx.get(S.tareas); if (c && c.ops === S.operaciones && c.pr === S.proyectos) return c;
  const byId = {}, kids = {}; S.tareas.forEach(t => { byId[t.id] = t; (kids[t.parentId || ''] = kids[t.parentId || ''] || []).push(t); });
  const root = t => { let x = t, g = 0; while (x.parentId && byId[x.parentId] && g++ < 50) x = byId[x.parentId]; return x; };
  const et = {}; (S.operaciones || []).forEach(o => { et[o.id] = etapaOp(o); });
  const on = new Set((S.proyectos || []).filter(p => p.etapas).map(p => p.id));
  const porRoot = {}; S.tareas.forEach(t => { if (t.proyId && on.has(t.proyId)) { const k = root(t).id; (porRoot[k] = porRoot[k] || []).push(t); } });
  c = { ops: S.operaciones, pr: S.proyectos, byId, kids, root, et, on, porRoot }; _idx.set(S.tareas, c); return c;
}
export const etapaDe = (S, t) => (t && t.operacionId ? idx(S).et[t.operacionId] : undefined);
const grupoI = (c, x) => !!(c.kids[x.id] && c.kids[x.id].length && (!x.parentId || x.partes || x.agrupa));
const ancestrosI = (c, t) => { const a = new Set(); let x = t, g = 0; while (x.parentId && c.byId[x.parentId] && g++ < 50) { a.add(x.parentId); x = c.byId[x.parentId]; } return a; };
export function etapaPreds(S, t) {
  const c = idx(S); if (!t.proyId || !c.on.has(t.proyId) || t.manual || !t.operacionId || grupoI(c, t)) return [];
  const e = c.et[t.operacionId]; if (e === undefined || isNaN(e) || e <= 0) return [];   // etapa 0 = en paralelo: no espera a nadie
  const an = ancestrosI(c, t);
  return (c.porRoot[c.root(t).id] || []).filter(x => x.id !== t.id && x.operacionId && c.et[x.operacionId] > 0 && c.et[x.operacionId] < e && x.estado !== 'terminada' && !grupoI(c, x) && !an.has(x.id) && !ancestrosI(c, x).has(t.id)).map(x => x.id);
}
export function etapaSucesoras(S, a) {
  const c = idx(S); if (!a.proyId || !c.on.has(a.proyId) || !a.operacionId) return [];
  const e = c.et[a.operacionId]; if (e === undefined || !(e > 0)) return [];
  return (c.porRoot[c.root(a).id] || []).filter(x => x.id !== a.id && !x.manual && x.operacionId && c.et[x.operacionId] > e && !grupoI(c, x) && etapaPreds(S, x).includes(a.id));
}
export const predsDe = (S, t) => { const p = t.preds || []; if (esGrupo(S, t)) return p; const ch = S.tareas.filter(x => x.parentId === t.id).map(x => x.id); const ep = etapaPreds(S, t); const all = ch.length || ep.length ? [...p, ...ch, ...ep] : p; return all.length === p.length ? p : [...new Set(all)]; };
export const calDur = t => t.hh / Math.max(1, t.ops.length);
// Finalizada con fecha de fin real cargada: en el Gantt y el calendario ocupa lo que realmente duró (inicio → fin real)
export const conFinReal = t => !!(t.realFin && t.estado === 'terminada' && t.finReal && t.inicio && t.finReal > t.inicio);
export const durReal = (S, t) => workBetween(S, t.inicio, t.finReal, t.turno, t.ops);
// Fin según lo planificado (sin extender las que se pasaron de hora)
export const finPlan = (S, t) => t.inicio ? addWork(S, t.inicio, calDur(t), t.turno, t.ops).end : null;
// Pieza "en proceso" que ya pasó su hora de fin pero no se finalizó: sigue ocupando el día hasta la próxima hora en punto
// (y de las siguientes, mientras no se finalice). Devuelve ese fin extendido, o null si no corresponde.
// No cuenta si está pausada o frenada (esas no ocupan el día).
export function finSigue(S, t) {
  if (!t || t.estado !== 'en proceso' || !t.inicio || !t.ops.length || t.pausada || t.frenada || conFinReal(t) || esGrupo(S, t)) return null;
  const now = nowDT(), base = finPlan(S, t);
  if (!base || base >= now) return null;
  // se estira solo hasta la próxima hora en punto (sin pasar el fin del tramo de trabajo): cada hora se corre lo de atrás
  const [d0, m0] = split(now); let d = d0;
  for (let i = 0; i < 60; i++, d = addDays(d, 1)) for (const [a, b] of dayIv(S, d, t.turno, t.ops)) {
    if (d === d0 && b <= m0) continue;
    const s = d === d0 ? Math.max(a, m0) : a;
    return join(d, Math.min(b, Math.floor(s / 60) * 60 + 60)); }
  return null;
}
export const durDe = (S, t) => {
  if (conFinReal(t)) { const d = durReal(S, t); if (d > 0) return d; }
  const e = finSigue(S, t); if (e) { const d = workBetween(S, t.inicio, e, t.turno, t.ops); if (d > 0) return d; }
  return calDur(t);
};
export const finOf = (S, t) => {
  if (esGrupo(S, t)) { const fs = S.tareas.filter(x => x.parentId === t.id).map(c => finOf(S, c)).filter(Boolean).sort(); return fs[fs.length - 1] || null; }
  if (conFinReal(t)) return t.finReal;
  return t.inicio ? addWork(S, t.inicio, durDe(S, t), t.turno, t.ops).end : null;
};

// Con qué tramos ocupa una pieza a sus operarios en la grilla de Producción y en el calendario mensual (misma fuente para los dos):
// - sin finalizar: lo planificado (r.segs);
// - finalizada con fin real: lo que realmente duró, de su inicio a su fin real (r.segs ya lo trae: días completos y el último hasta la hora de fin);
// - finalizada sin fin real: sus HH reales seguidas desde el inicio (sin repartirlas en partes iguales entre los días).
export function segsCarga(S, t, r) {
  if (t.estado !== 'terminada' || t.sinFecha || t.tercerizada || conFinReal(t)) return r.segs;
  const real = Math.max(0, Number(t.hhReal) || 0), n = (t.ops || []).length;
  if (!n || !t.inicio) return r.segs;
  return real > 0 ? addWork(S, t.inicio, real / n, t.turno, t.ops).segs : [];   // finalizada sin HH reales ni fin real: no ocupó nada real
}

// ---- Tareas superpuestas de un operario (23/12) ----
// Dos tareas del mismo operario y turno que ocupan las mismas horas de trabajo (hechas, en curso o planificadas), para resaltarlas en los calendarios.
// No cuentan: las operaciones que se pueden solapar entre sí, las frenadas, tercerizadas, sin fecha puntual y las de proyectos terminados.
// Devuelve { de: { idTarea: [{ op, id, ini, fin }] }, dia: { 'op|día': Set de ids } }.
export function superpuestas(S) {
  const de = {}, dia = {}, porOp = {};
  S.tareas.forEach(t => { if (!t.inicio || !(t.ops || []).length || t.tercerizada || t.sinFecha || estaFrenada(t) || deTerminado(S, t) || !isLeafI(S, t)) return;
    const real = conFinReal(t); let fin;
    if (real) fin = t.finReal;
    else { const h = t.estado === 'terminada' ? (Number(t.hhReal) || 0) / t.ops.length : durDe(S, t); if (!(h > 0)) return; fin = addWork(S, t.inicio, h, t.turno, t.ops).end; }   // finalizada sin fin real: sus horas reales desde el inicio, como en la carga
    if (fin > t.inicio) t.ops.forEach(op => (porOp[op] = porOp[op] || []).push({ t, ini: t.inicio, fin, real })); });
  const horas = (x, a, b) => workBetween(S, a, b, x.t.turno, x.t.ops);
  Object.entries(porOp).forEach(([op, l]) => { l.sort((a, b) => a.ini < b.ini ? -1 : a.ini > b.ini ? 1 : 0); let act = [];
    l.forEach(y => { act = act.filter(x => x.fin > y.ini);
      act.forEach(x => { if (!choque(x.t.turno, y.t.turno) || solapan(S, x.t, y.t)) return;
        const a = y.ini, b = x.fin < y.fin ? x.fin : y.fin, w = Math.min(horas(x, a, b), horas(y, a, b)), reloj = !(w > 0) && x.real && y.real;   // las dos hechas fuera del horario: cuenta el reloj
        if ((reloj ? Date.parse(b) - Date.parse(a) : w * 36e5) < 119000) return;   // menos de 2 minutos es redondeo
        (de[x.t.id] = de[x.t.id] || []).push({ op, id: y.t.id, ini: a, fin: b }); (de[y.t.id] = de[y.t.id] || []).push({ op, id: x.t.id, ini: a, fin: b });
        for (let d = a.slice(0, 10), g = 0; d <= b.slice(0, 10) && g++ < 400; d = addDays(d, 1)) { const i = d + 'T00:00' > a ? d + 'T00:00' : a, f = d + 'T23:59' < b ? d + 'T23:59' : b;
          if (reloj ? f > i : Math.min(horas(x, i, f), horas(y, i, f)) > 0) { const k = op + '|' + d, z = dia[k] = dia[k] || new Set(); z.add(x.t.id); z.add(y.t.id); } } });
      act.push(y); }); });
  return { de, dia };
}
const isLeafI = (S, t) => !grupoI(idx(S), t);

// ---- Datos derivados de todas las tareas ----
// Estado de un padre: las piezas de 0 h sin nada cargado no frenan el "terminado" (no tienen trabajo que hacer)
// (si quedan piezas de 0 h sin finalizar, el padre igual se finaliza pero con aviso: sin0 = cuántas son)
const sinTrabajo = c => !(c.hh > 0) && c.estado !== 'terminada';
// Partes sin finalizar de una pieza partida (las de 0 h sin trabajo no cuentan): son las que dejan al padre "en pausa" (30/11).
// id: la pieza partida o cualquiera de sus partes. Devuelve { padre, abiertas } o null si no es una pieza partida.
export function partesAbiertas(S, id) {
  let t = S.tareas.find(x => x.id === id); if (!t) return null;
  if (!t.partes) { const p = t.parentId && S.tareas.find(x => x.id === t.parentId); if (!p || !p.partes) return null; t = p; }
  const hojas = []; const rec = x => { if (esGrupo(S, x)) S.tareas.filter(y => y.parentId === x.id).forEach(rec); else hojas.push(x); };
  // 02/12: si es un ensamblaje con procesos propios, "en pausa" mira solo sus partes (las hijas reales son otras piezas)
  if (conHijasReales(S, t)) S.tareas.filter(y => y.parentId === t.id && y.parte).forEach(rec); else rec(t);
  const ord = hojas.every(x => x.parentId === t.id) ? ordenarPartes(hojas) : hojas;   // se ordena con todas las partes (las finalizadas dan el lugar de cada proceso)
  return { padre: t, abiertas: ord.filter(x => x.estado !== 'terminada' && !sinTrabajo(x)) };   // las que faltan, en el orden en que se cargaron
}
// Sin empezar: pendiente o próximo a realizar (estado 'proximo', 10/11). Para el motor (planificar, calendario, juntar) son lo mismo.
export const esPend = t => !!t && (t.estado === 'pendiente' || t.estado === 'proximo');
export const estadoDe = lst => { const l = lst.filter(c => !sinTrabajo(c)); const b = l.length ? l : lst;
  return b.every(c => c.estado === 'terminada') ? 'terminada' : b.every(esPend) ? 'pendiente' : 'en proceso'; };
export function derive(S) {
  const kids = {}; S.tareas.forEach(t => { (kids[t.parentId || ''] = kids[t.parentId || ''] || []).push(t); });
  const byId = {}; S.tareas.forEach(t => { byId[t.id] = t; });
  const D = {};
  const SUB = {};   // resumen de todo el subárbol (trabajo propio + descendientes)
  const junta = (lst) => { const hh = lst.reduce((a, c) => a + c.hh, 0); const inis = lst.map(c => c.inicio).filter(Boolean).sort(), fins = lst.map(c => c.fin).filter(Boolean).sort();
    return { hh, inicio: inis[0] || null, fin: fins[fins.length - 1] || null, avance: hh ? lst.reduce((a, c) => a + c.hh * c.avance, 0) / hh : (lst.length ? lst.reduce((a, c) => a + c.avance, 0) / lst.length : 0), hhReal: lst.reduce((a, c) => a + c.hhReal, 0),
      estado: estadoDe(lst), ops: [...new Set(lst.flatMap(c => c.ops))], ok: lst.every(c => c.ok), sin0: lst.reduce((a, c) => a + (c.sin0 || 0), 0) }; };
  const calc = t => {
    if (D[t.id]) return D[t.id];
    const ch = kids[t.id] || []; let r;
    const grupo = ch.length > 0 && (!!t.partes || !!t.agrupa || !t.parentId);
    if (grupo) {
      ch.forEach(calc); const sub = junta(ch.map(c => SUB[c.id]));
      r = { parent: true, ...sub, segs: [], durCal: null }; SUB[t.id] = sub;
    } else {
      const real = conFinReal(t), dur = durDe(S, t), sp = !real && !!finSigue(S, t);
      const w = t.inicio ? addWork(S, t.inicio, dur, t.turno, t.ops) : { end: null, segs: [], ok: true };
      if (real) w.ok = true;
      r = { parent: false, conHijos: ch.length > 0, finRealOk: real, hh: Number(t.hh) || 0, inicio: t.inicio, fin: real ? t.finReal : w.end, avance: t.estado === 'terminada' ? 100 : (Number(t.avance) || 0), hhReal: Number(t.hhReal) || 0, estado: t.estado, ops: t.ops, segs: w.segs, durCal: dur, sigueProc: sp, ok: w.ok, falta: w.falta, sin0: !(Number(t.hh) > 0) && t.estado !== 'terminada' && !ch.length ? 1 : 0 };
      ch.forEach(calc);
      SUB[t.id] = ch.length ? junta([r, ...ch.map(c => SUB[c.id])]) : r;
    }
    return D[t.id] = r;
  };
  S.tareas.forEach(calc);
  // carga por celda del calendario
  const load = {};
  S.tareas.forEach(t => {
    const r = D[t.id]; if (r.parent || deTerminado(S, t)) return;   // lo abierto de un proyecto terminado no ocupa a nadie
    const solp = opSolapa(S, t);
    t.ops.forEach(op => segsCarga(S, t, r).forEach(s => {
      const add = (turno, h, sigue) => { if (h <= 0.001) return; const k = `${op}|${s.d}|${turno}`; const c = load[k] = load[k] || { h: 0, items: [] }; c.h += h; c.items.push({ id: t.id, h, sigue, m: s.m0, ...(solp ? { sol: t.operacionId } : {}) }); };
      add(t.turno === 'ambos' ? 'normal' : t.turno, s.h, false);
      if (s.xe > 0 && t.turno === 'ambos') add('extra', s.xe, false);
      else if (s.xe > 0) { const eq = eqSigue(S, s.d, t.ops); add('extra', eq > 0 ? sigueDe(S, op, s.d) * s.xe / eq : 0, true); }
    }));
  });
  // Orden cronológico dentro de cada celda (3/12): arriba la que arranca con el día (o viene del anterior), después las que empiezan más tarde
  Object.values(load).forEach(c => c.items.sort((a, b) => (a.m ?? 0) - (b.m ?? 0)));
  // Solapadas: lo que corre a la vez con otra operación solapable ocupa al operario una sola vez (cuenta la operación que más horas lleva ese día)
  Object.values(load).forEach(c => { const g = {}; c.items.forEach(i => { if (i.sol) g[i.sol] = (g[i.sol] || 0) + i.h; });
    const v = Object.values(g); if (v.length < 2) return; const tot = v.reduce((a, b) => a + b, 0), ahorro = tot - Math.max(...v); if (ahorro > 0.001) { c.h -= ahorro; c.solapado = ahorro; } });
  const rootOf = t => { let x = t, g = 0; while (x && x.parentId && byId[x.parentId] && g++ < 50) x = byId[x.parentId]; return x; };
  let _sup = null;   // se calcula recién cuando un calendario lo pide
  return { D, SUB, kids, byId, load, rootOf, get sup() { return _sup || (_sup = superpuestas(S)); } };
}

const PALETA = ['#5cc8c0', '#e59a57', '#b08cf0', '#e37fa7', '#8fbf5a', '#6f9df5', '#d9c15a', '#d98a8a'];
export function chipOf(S, V, t) {
  if (t.tipo === 'proy') { const p = S.proyectos.find(p => p.id === t.proyId); return { txt: p ? p.ini : '?', color: p ? p.color : '#888' }; }
  const r = V.rootOf(t); const o = r.orden || 'S/N'; let h = 0; for (const c of o) h = (h * 31 + c.charCodeAt(0)) % 997;
  return { txt: o, color: PALETA[h % PALETA.length] };
}

// ---- Empuje: reacomoda lo que choca con la tarea cambiada y lo deja marcado ----
export function reflow(S, id) {
  let tareas = S.tareas; const cur = () => ({ ...S, tareas });
  const leaf = x => !esGrupo({ tareas }, tareas.find(y => y.id === x));
  const queue = [id]; let n = 0;
  const mover = (x, desde) => {
    const ni = normStart(cur(), desde, x.turno, x.ops);
    if (ni <= x.inicio) return finOf(cur(), x);
    tareas = tareas.map(t => t.id === x.id ? { ...t, inicio: ni, empuje: t.empuje || t.inicio } : t);
    queue.push(x.id);
    return finOf(cur(), tareas.find(t => t.id === x.id));
  };
  while (queue.length && n++ < 400) {
    const aid = queue.shift(); const a = tareas.find(t => t.id === aid);
    if (!a || !a.inicio || (a.estado === 'terminada' && !conFinReal(a)) || !leaf(a.id)) continue;
    const fin = finOf(cur(), a);
    tareas.filter(x => (x.preds || []).includes(a.id) && x.inicio && x.estado !== 'terminada' && x.inicio < fin).forEach(x => mover(x, fin));
    etapaSucesoras(cur(), a).forEach(x0 => { const x = tareas.find(t => t.id === x0.id); if (x && x.inicio && x.estado !== 'terminada' && x.inicio < fin) mover(x, fin); });
    { let p = tareas.find(t => t.id === a.parentId), g = 0; while (p && p.partes && g++ < 20) p = tareas.find(t => t.id === p.parentId);   // la pieza padre que la usa espera a que termine
      if (p && p.parentId !== undefined && !esGrupo({ tareas }, p) && p.inicio && p.estado !== 'terminada') { const fp = finOf(cur(), tareas.find(t => t.id === a.parentId)) || fin; if (p.inicio < fp) mover(p, fp); } }
    for (const op of a.ops) {
      const pisadas = tareas.filter(x => x.id !== a.id && choque(x.turno, a.turno) && x.ops.includes(op) && x.inicio && x.estado !== 'terminada' && !deTerminado(S, x) && leaf(x.id) && !solapan(cur(), x, a) && x.inicio >= a.inicio && x.inicio < fin)
        .sort((p, q) => p.inicio < q.inicio ? -1 : 1);
      let cursor = fin;
      for (const x of pisadas) cursor = mover(tareas.find(t => t.id === x.id), cursor) || cursor;
    }
  }
  return { ...S, tareas };
}

// ---- Mutaciones puras ----
export function patchTask(S, id, patch, mover = false) {
  let S2 = { ...S, tareas: S.tareas.map(t => t.id === id ? { ...t, ...patch } : t) };
  if (patch.operacionId !== undefined && patch.nombre === undefined) S2 = { ...S2, tareas: S2.tareas.map(t => t.id === id && t.parte && t.procNom ? { ...t, nombre: nomParte(S2, t) } : t) };   // 22/12: el nombre de un proceso con nombre lleva su operación
  if (!mover) return S2;
  const t = S2.tareas.find(x => x.id === id);
  if (t && t.inicio && isLeaf(S2, id)) {
    let ini = t.inicio;
    predsDe(S2, t).forEach(p => { const pt = S2.tareas.find(x => x.id === p); const f = pt && pt.estado !== 'terminada' ? finOf(S2, pt) : finTerc(pt); if (f && f > ini) ini = f; });
    ini = normStart(S2, ini, t.turno, t.ops);
    if (ini !== t.inicio) S2 = { ...S2, tareas: S2.tareas.map(x => x.id === id ? { ...x, inicio: ini } : x) };
    S2 = reflow(S2, id);
  }
  return S2;
}
export function acomodarEtapas(S, proyId) {
  const c = idx(S); if (!c.on.has(proyId)) return { S, n: 0 };
  const l = S.tareas.filter(t => t.proyId === proyId && t.inicio && t.estado !== 'terminada' && isLeaf(S, t.id) && t.operacionId).sort((a, b) => (c.et[a.operacionId] - c.et[b.operacionId]) || (a.inicio < b.inicio ? -1 : 1));
  let S2 = S, n = 0;
  l.forEach(t0 => { const t = S2.tareas.find(x => x.id === t0.id); const S3 = patchTask(S2, t.id, {}, true); if (S3.tareas.find(x => x.id === t.id).inicio !== t.inicio) n++; S2 = S3; });
  return { S: S2, n };
}
export function descendants(S, id) { const out = []; const go = p => S.tareas.filter(t => t.parentId === p).forEach(t => { out.push(t.id); go(t.id); }); go(id); return out; }
export function delTask(S, id) {
  const ids = new Set([id, ...descendants(S, id)]);
  return { ...S, tareas: S.tareas.filter(t => !ids.has(t.id)).map(t => (t.preds || []).some(p => ids.has(p)) ? { ...t, preds: t.preds.filter(p => !ids.has(p)) } : t) };
}
// ---- Tareas por revisar (11/12): piezas con trabajo propio que siguen abiertas, con de dónde son y por qué podrían estar de más ----
// cerrar = true: debería estar cerrada (su proyecto, caso o trabajo de taller está terminado o ya no existe; quedó suelta sin su pieza padre; o es un repuesto que ya no resta nada).
// Los demás motivos solo informan (sin operario, sin fecha, atrasada, parte de una pieza partida…). Solo mira: no cambia nada.
export function abiertasRevisar(S, now = nowDT()) {
  const byId = new Map(S.tareas.map(t => [t.id, t])), prs = new Map((S.proyectos || []).map(p => [p.id, p]));
  const nh = {}; S.tareas.forEach(t => { if (t.parentId) nh[t.parentId] = (nh[t.parentId] || 0) + 1; });
  const raiz = t => { let x = t, g = 0; while (x.parentId && byId.get(x.parentId) && g++ < 50) x = byId.get(x.parentId); return x; };
  const TIPO = { pv: 'Post Venta', tl: 'Taller', proy: 'Proyecto' }, out = [];
  S.tareas.forEach(t => {
    if (t.estado === 'terminada') return;
    if (nh[t.id] && (t.partes || t.agrupa || !t.parentId)) return;   // grupo: solo resume a sus piezas
    const rep = t.tipo === 'rep', p = rep ? null : prs.get(t.proyId), r0 = raiz(t), padre = t.parentId ? byId.get(t.parentId) : null, mot = [];
    const tipo = rep ? 'Repuesto' : p ? TIPO[claseP(p)] : 'Sin proyecto';
    const origen = rep ? [r0.orden, r0.cliente].filter(Boolean).join(' · ') || 'Sin OV/OC' : p ? p.nombre : '(proyecto que ya no existe)';
    if (!rep && !p) mot.push({ t: 'Su proyecto ya no existe: quedó suelta', c: true });
    if (p && p.terminado) mot.push({ t: `${TIPO[claseP(p)]} terminado${p.terminadoEl ? ' el ' + fD(p.terminadoEl) + '/' + p.terminadoEl.slice(0, 4) : ''}`, c: true });
    if (t.parentId && !padre) mot.push({ t: 'Su pieza padre ya no existe: quedó suelta', c: true });
    if (rep && conRestan(t) && restanDe(t) === 0) mot.push({ t: 'Restan 0, pero sigue abierta', c: true });
    if (t.tercerizada) mot.push({ t: 'tercerizada', c: false });
    if (estaFrenada(t)) mot.push({ t: 'frenada', c: false });
    if (t.parte) mot.push({ t: 'parte de una pieza partida', c: false });
    if (!(t.ops || []).length) mot.push({ t: 'sin operario', c: false });
    if (!t.inicio) mot.push({ t: 'sin fecha planificada', c: false });
    else if ((t.ops || []).length && esPend(t) && t.inicio < now) mot.push({ t: 'debía empezar el ' + fD(t.inicio.slice(0, 10)), c: false });
    out.push({ id: t.id, tipo, origen, pieza: t.nombre, padre: padre ? padre.nombre : '', estado: esProximo(t) ? 'proximo' : t.estado, ops: t.ops || [], inicio: t.inicio || null, creada: t.creada || '', hh: Number(t.hh) || 0, llev: llevado(S, t),
      nHijos: nh[t.id] || 0, motivos: mot, cerrar: mot.some(m => m.c) });
  });
  const ORD = { Proyecto: 0, 'Post Venta': 1, Taller: 2, Repuesto: 3, 'Sin proyecto': 4 };
  return out.sort((a, b) => (b.cerrar - a.cerrar) || (ORD[a.tipo] - ORD[b.tipo]) || a.origen.localeCompare(b.origen, 'es', { numeric: true }) || (a.inicio || '9') .localeCompare(b.inicio || '9'));
}
// Cierra tareas abiertas como "finalizada, sin día puntual" (con las horas que llevaban). Las que nunca se hicieron (sin horas reales) quedan con sinHacer:
// se ven como finalizadas pero no se costean ni entran a ningún promedio.
export function cerrarAbiertas(S, ids) {
  let S2 = S, n = 0;
  ids.forEach(id => { const t = S2.tareas.find(x => x.id === id); if (!t || t.estado === 'terminada') return;
    const hecho = llevado(S2, t) > 0 || Number(t.hhReal) > 0;
    S2 = setEstado(S2, id, 'sinfecha');
    if (!hecho) S2 = { ...S2, tareas: S2.tareas.map(x => x.id === id ? { ...x, sinHacer: true } : x) };
    n++; });
  return { S: S2, n };
}
export const borrarAbiertas = (S, ids) => ids.reduce((a, id) => a.tareas.some(x => x.id === id) ? delTask(a, id) : a, S);
export function dupTask(S, id) {
  const ids = [id, ...descendants(S, id)]; const map = {}; ids.forEach(i => { map[i] = uid(); });
  const copies = S.tareas.filter(t => ids.includes(t.id)).map(t => ({ ...t, id: map[t.id], parentId: t.id === id ? t.parentId : map[t.parentId], nombre: t.id === id ? t.nombre + ' (copia)' : t.nombre, estado: 'pendiente', sinFecha: false, avance: 0, hhReal: 0, finReal: null, empuje: null, preds: (t.preds || []).map(p => map[p]).filter(Boolean) }));
  return { ...S, tareas: [...S.tareas, ...copies] };
}
// Primer momento libre: después de la última tarea sin terminar de CUALQUIERA de los operarios.
// Si una tarea ya tendría que haber terminado (atrasada) y sigue abierta, se cuenta lo que le falta desde ahora.
export function nextFree(S, op, turno, ops, tarea) {   // tarea (opcional): si es solapable, no espera a las solapables de otra operación
  const los = ops && ops.length ? ops : [op]; let c = nowDT(); const ahora = c;
  const cola = S.tareas.filter(t => t.ops.some(o => los.includes(o)) && choque(t.turno, turno) && t.inicio && t.estado !== 'terminada' && !deTerminado(S, t) && isLeaf(S, t.id) && !solapan(S, t, tarea)).sort((a, b) => a.inicio < b.inicio ? -1 : 1);
  cola.forEach(t => { const f = finOf(S, t); if (!f) return;
    if (f > c) { c = f; return; }
    if (f > ahora && opSolapa(S, t)) return;   // corre a la vez con otra solapable: su fin ya está cubierto, no está atrasada
    const falta = Math.max(0, (Number(t.hh) || 0) - llevado(S, t)) / Math.max(1, t.ops.length);   // atrasada: lo que le falta, desde ahora
    if (falta > 0) { const w = addWork(S, normStart(S, c, t.turno, t.ops), falta, t.turno, t.ops); if (w.end && w.end > c) c = w.end; } });
  return normStart(S, c, turno, los);
}
// Dónde va una tarea «pegada a la anterior» (23/12): el primer hueco en que entra entera, sin mover lo ya planificado.
// Se busca desde lo último que el operario hizo o tiene en marcha: lo que está en proceso o atrasado; si no hay, el fin de la última finalizada
// (aunque ya haya pasado: se carga después), pero nunca más de 2 días hábiles atrás; si no hay nada en ese plazo, ahora. Nunca antes de que terminen sus predecesoras.
// Devuelve { ini, tras: la tarea que queda justo antes, chico: { ini, h } = el hueco más grande salteado porque no entraba entera (o null),
// sig: la tarea planificada que queda después (o null: va al final), viejo: fin de la última finalizada si quedó fuera de los 2 días (o null) }.
// desdeAhora (23/12): para recomendar o asignar algo que todavía no se hizo; no busca hacia atrás.
// desde (30/12): fecha y hora desde donde buscar, ya calculada (base de una llamada anterior): la usa pegarLote.
export function pegadoA(S, ops, turno, sinId, tarea, desdeAhora = false, desde = null) {
  const los = (ops || []).filter(Boolean); if (!los.length) return null;
  const tar = tarea || S.tareas.find(x => x.id === sinId), now = nowDT();
  const S2 = sinId ? { ...S, tareas: S.tareas.filter(x => x.id !== sinId) } : S;
  const mias = S2.tareas.filter(t => t.ops.some(o => los.includes(o)) && choque(t.turno, turno) && t.inicio && !deTerminado(S2, t) && isLeaf(S2, t.id) && !solapan(S2, t, tar)).map(t => ({ t, ini: t.inicio, fin: finOf(S2, t) })).filter(x => x.fin);
  const abiertas = mias.filter(x => x.t.estado !== 'terminada'), hechas = mias.filter(x => x.t.estado === 'terminada');
  const marcha = new Set(abiertas.filter(x => x.t.estado === 'en proceso' || x.ini <= now).map(x => x.t.id));
  let lim = now.slice(0, 10); for (let i = 0, g = 0; i < 2 && g++ < 60;) { lim = addDays(lim, -1); if (isWork(S2, lim)) i++; }   // 2 días hábiles atrás
  let base = now, viejo = null;
  if (marcha.size) base = nextFree({ ...S2, tareas: S2.tareas.filter(t => marcha.has(t.id) || !t.ops.some(o => los.includes(o))) }, los[0], turno, los, tar);
  else if (hechas.length) { const f = hechas.reduce((a, x) => x.fin > a ? x.fin : a, ''); if (f < lim + 'T00:00') viejo = f; else base = abiertas.length && f > now ? now : f; }
  if (desdeAhora && base < now) base = now;
  if (desde) base = desde;
  const base0 = base;
  const fp = tar ? finPreds(S2, predHojas(S2, tar)) : null; if (fp && fp > base) base = fp;
  const dur = (Number(tar && tar.hh) || 0) / los.length; let cur = normStart(S2, base, turno, los), chico = null;
  for (let g = 0; g <= abiertas.length; g++) {
    const fin = addWork(S2, cur, dur, turno, los).end, p = abiertas.filter(x => x.ini < fin && x.fin > cur); if (!p.length) break;
    { const h = workBetween(S2, cur, p.reduce((a, x) => x.ini < a ? x.ini : a, fin), turno, los); if (h >= 1 && !(chico && chico.h >= h)) chico = { ini: cur, h }; }
    const ni = normStart(S2, p.reduce((a, x) => x.fin < a ? x.fin : a, p[0].fin), turno, los); if (ni > cur) cur = ni; else { const m = normStart(S2, p.reduce((a, x) => x.fin > a ? x.fin : a, cur), turno, los); if (m <= cur) break; cur = m; }
  }
  const antes = mias.filter(x => x.fin <= cur), desp = abiertas.filter(x => x.ini >= cur);
  return { ini: cur, base: base0, tras: antes.length ? antes.reduce((a, x) => x.fin > a.fin ? x : a).t : null, chico, viejo, sig: desp.length ? desp.reduce((a, x) => x.ini < a.ini ? x : a).t : null };
}
// «Pegar a la anterior» de una tarea ya planificada (31/12, calendarios): la junta con la tarea que tiene justo antes, sin saltar a huecos de días anteriores.
// Si no tiene ninguna antes, o la de antes ya debía haber terminado, busca como siempre (pegadoA).
export function pegarDetras(S, id) {
  const t = S.tareas.find(x => x.id === id); if (!t || !t.ops.length) return null; let f = '';
  if (t.inicio) S.tareas.forEach(x => { if (x.id === id || !x.inicio || !x.ops.some(o => t.ops.includes(o)) || !choque(x.turno, t.turno) || x.sinFecha || deTerminado(S, x) || !isLeaf(S, x.id) || solapan(S, x, t)) return; const fx = finOf(S, x); if (fx && fx <= t.inicio && fx > f) f = fx; });
  return pegadoA(S, t.ops, t.turno, id, t, false, f && f >= nowDT() ? f : null);
}
// Lugares donde puede empezar una tarea en un día del calendario (31/12): al inicio si está libre, en cada hueco y detrás de la última. No mueve nada.
// Cuenta lo planificado y lo ya hecho; hoy, desde ahora y después de lo que está en marcha; nunca antes de que terminen sus predecesoras.
// Devuelve { lugares: [{ ini, fin, h: horas libres desde ahí, entra, tras, ultima, corre: planificadas que se correrían, pisa: hechas o en curso que choca }],
// espera: fin de sus predecesoras si pasa de ese comienzo (o null), prox: si ese día no hay lugar, el próximo donde entra entera (o null) }.
export function lugaresDia(S, ops, turno, sinId, tarea, d) {
  const los = (ops || []).filter(Boolean); if (!los.length) return { lugares: [], espera: null, prox: null };
  const tar = tarea || S.tareas.find(x => x.id === sinId) || null, now = nowDT(), hoy = now.slice(0, 10), MIN = 0.25;
  const S2 = sinId ? { ...S, tareas: S.tareas.filter(x => x.id !== sinId) } : S, dur = (Number(tar && tar.hh) || 0) / los.length;
  const mias = S2.tareas.filter(t => t.ops.some(o => los.includes(o)) && choque(t.turno, turno) && t.inicio && !t.sinFecha && !t.tercerizada && !deTerminado(S2, t) && isLeaf(S2, t.id) && !solapan(S2, t, tar))
    .map(t => ({ t, ini: normStart(S2, t.inicio, turno, los), fin: finOf(S2, t) })).filter(x => x.fin && x.fin > x.ini).sort((a, b) => a.ini < b.ini ? -1 : 1);
  const marcha = pegadoA(S, los, turno, sinId, tar && { ...tar, preds: [] }, true).base, fp = tar ? finPreds(S2, predHojas(S2, tar)) : null;
  let espera = null;
  const delDia = dd => {
    let base = dd + 'T00:00'; if (dd >= hoy && marcha > base) base = marcha;
    if (fp && fp > base) { if (dd === d && fp > normStart(S2, base, turno, los)) espera = fp; base = fp; }
    const cs = [...new Set([base, ...mias.map(x => x.fin).filter(f => f > base && f.slice(0, 10) === dd)].map(x => normStart(S2, x, turno, los)))].filter(x => x.slice(0, 10) === dd).sort();
    return cs.filter(c => !mias.some(x => x.ini <= c && x.fin > c)).map(c => {
      const fin = dur > 0 ? addWork(S2, c, dur, turno, los).end : c, sig = mias.find(x => x.ini > c), tope = sig && sig.ini.slice(0, 10) === dd ? sig.ini : addDays(dd, 1) + 'T00:00', ch = mias.filter(x => x.ini >= c && x.ini < fin), antes = mias.filter(x => x.fin <= c && x.fin.slice(0, 10) === dd);
      return { ini: c, fin, h: workBetween(S2, c, tope, turno, los), entra: !ch.length, tras: antes.length ? antes.reduce((a, x) => x.fin > a.fin ? x : a).t : null, ultima: !(sig && sig.ini.slice(0, 10) === dd),
        corre: ch.filter(x => esPend(x.t)).map(x => x.t), pisa: ch.filter(x => !esPend(x.t)).map(x => x.t) };
    }).filter(x => x.h >= Math.min(MIN, dur || MIN) - 0.005);
  };
  const lugares = delDia(d); let prox = null;
  if (!lugares.length) for (let dd = addDays(d, 1), g = 0; g < 120 && !prox; g++, dd = addDays(dd, 1)) prox = delDia(dd).find(x => x.entra) || null;
  return { lugares, espera, prox };
}
// «Pegar a la anterior» para varias tareas juntas (30/12, Editar en lote). Cada grupo de tareas con los mismos operarios y turno va por su lado:
// seguidas = todo el grupo junto, una detrás de la otra, en el primer hueco donde entra completo; si no, cada tarea al primer hueco donde entra ella.
// Solo ubica tareas sin empezar, con operario y no frenadas; las del lote entre sí respetan sus predecesoras. No mueve lo ya planificado.
// Devuelve { S, ids: las que ubicó, pegs: [{ ops, n, ini, fin, tras, sig, chico, viejo }] }, un dato por grupo.
export function pegarLote(S, ids, seguidas = true) {
  const ts = ids.map(id => S.tareas.find(t => t.id === id)).filter(t => t && t.ops.length && esPend(t) && !estaFrenada(t) && isLeaf(S, t.id));
  if (!ts.length) return { S, ids: [], pegs: [] };
  const del = new Set(ts.map(t => t.id)); let S2 = { ...S, tareas: S.tareas.map(t => del.has(t.id) ? { ...t, inicio: null, empuje: null } : t) };
  const pr = {}; ts.forEach(t => { pr[t.id] = predHojas(S2, t); });
  const orden = [], puestas = new Set(); let faltan = ts.slice();   // en el orden recibido, pero nunca antes que una predecesora del mismo lote
  while (faltan.length) { const t = faltan.find(x => !pr[x.id].some(p => del.has(p) && !puestas.has(p))) || faltan[0]; orden.push(t); puestas.add(t.id); faltan = faltan.filter(x => x !== t); }
  const gs = new Map(); orden.forEach(t => { const k = [...t.ops].sort().join('+') + '|' + (t.turno || 'normal'); if (!gs.has(k)) gs.set(k, []); gs.get(k).push(t); });
  const bloque = l => ({ id: '__lote', ops: l[0].ops, turno: l[0].turno, hh: l.reduce((a, t) => a + (Number(t.hh) || 0), 0), operacionId: new Set(l.map(t => t.operacionId)).size === 1 ? l[0].operacionId : '',
    preds: [...new Set(l.flatMap(t => pr[t.id]))].filter(p => !l.some(t => t.id === p)) });
  const G = [...gs.values()].map(l => ({ l, b: pegadoA(S2, l[0].ops, l[0].turno, null, { ...bloque(l), preds: [] }) })), pegs = [];   // desde dónde buscar: se calcula antes de ubicar nada
  G.forEach(({ l, b }) => {
    const { ops, turno } = l[0], poner = (t, ini) => { S2 = patchTask(S2, t.id, { inicio: ini }, true); return S2.tareas.find(x => x.id === t.id); };
    let pg = null;
    if (seguidas) { pg = pegadoA(S2, ops, turno, null, bloque(l), false, b.base); let cur = pg.ini; l.forEach(t => { cur = finOf(S2, poner(t, cur)) || cur; }); }
    else l.forEach(t => { const p = pegadoA(S2, ops, turno, null, { ...bloque([t]), id: t.id }, false, b.base); if (!pg || p.ini < pg.ini) pg = p; poner(t, p.ini); });
    const fin = l.map(t => S2.tareas.find(x => x.id === t.id)), ini = fin.reduce((a, t) => !a || t.inicio < a ? t.inicio : a, null);
    pegs.push({ ...pg, ops, n: l.length, ini, fin: fin.reduce((a, t) => { const f = finOf(S2, t); return f && f > a ? f : a; }, ''), viejo: b.viejo });
  });
  return { S: S2, ids: orden.map(t => t.id), pegs };
}
// Primer hueco libre desde ahora en que la tarea entra entera (23/12): lo usan los recomendados, «Dar a operario…» y la columna Operarios.
// Sin horas cargadas no se sabe si entra: va al final de la cola, como antes.
export function primerLibre(S, ops, turno, tarea) {
  const pg = tarea && Number(tarea.hh) > 0 ? pegadoA(S, ops, turno, tarea.id, tarea, true) : null;
  return pg ? pg.ini : nextFree(tarea ? { ...S, tareas: S.tareas.filter(x => x.id !== tarea.id) } : S, ops[0], turno, ops, tarea);
}
// Asignar una tarea a un operario; con día = celda del calendario, sin día = primer hueco libre
export function assignTo(S, id, op, d, turno, fromOp) {
  const t = S.tareas.find(x => x.id === id); if (!t) return S;
  let ops = t.ops.filter(o => o !== fromOp); if (!ops.includes(op)) ops = [...ops, op];
  const tu = turno || t.turno || 'normal'; let inicio;
  if (d) {
    let c = `${d}T00:00`;
    S.tareas.forEach(x => { if (x.id !== id && x.ops.includes(op) && choque(x.turno, tu) && x.inicio && x.estado !== 'terminada' && isLeaf(S, x.id) && !solapan(S, x, t)) { const f = finOf(S, x); if (f.slice(0, 10) === d && f > c) c = f; } });
    inicio = normStart(S, c, tu, ops);
    if (inicio.slice(0, 10) !== d) inicio = normStart(S, `${d}T00:00`, tu, ops);
  } else inicio = t.inicio && t.ops.length ? t.inicio : primerLibre(S, ops, tu, t);
  return patchTask(S, id, { ops, turno: tu, inicio }, true);
}
export function unassign(S, id, op) {
  const t = S.tareas.find(x => x.id === id); if (!t) return S;
  const ops = t.ops.filter(o => o !== op);
  return patchTask(S, id, { ops, inicio: ops.length ? t.inicio : null, empuje: ops.length ? t.empuje : null }, false);
}
// Clase de un proyecto: proyecto común, caso de Post Venta (pv) o caso de Taller (tl, trabajos para el propio taller)
export const claseP = p => !p ? 'proy' : p.pv ? 'pv' : p.tl ? 'tl' : 'proy';
export const blankTask = (tipo, proyId, pv) => ({ id: uid(), tipo, proyId: proyId || null, parentId: null, orden: '', cliente: '', entrega: '', creada: today(), codigo: '', nombre: '', cant: 1, prioridad: 'media', operacionId: '', ops: [], turno: 'ambos', inicio: null, hh: 0, estado: 'pendiente', avance: 0, hhReal: 0, finReal: null, preds: [], empuje: null, ...(pv ? { despachar: false, origen: 'fabricada', motivo: '', cantEnv: 0, fechaEnvio: '', remito: '', destinatario: '', remitoOk: false } : {}) });
// Post Venta (04/12): una pieza "se despacha" salvo que tenga despachar: false (los subproductos para armar otra pieza). Las piezas cargadas antes, sin el dato, se despachan.
export const seDespacha = t => t.despachar !== false;

// Habilita horas extra (para trabajo aparte) a los operarios de una tarea en turno extra, día por día desde su inicio, hasta que entre
export function habilitarExtras(S, id, h, soloDias) {
  let S2 = S; const dias = []; const t0 = S.tareas.find(x => x.id === id); if (!t0 || !t0.inicio || !t0.ops.length) return { S, dias };
  let d = t0.inicio.slice(0, 10);
  for (let g = 0; g < 90; g++) {
    const t = S2.tareas.find(x => x.id === id); if (addWork(S2, t.inicio, calDur(t), 'extra', t.ops).ok) break;
    if (isWork(S2, d) && (!soloDias || soloDias.includes(d))) { let cambio = false;
      t.ops.forEach(op => { if (extraDe(S2, op, d) <= 0 && !ausenciaDe(S2, op, d)) { S2 = setExtraDia(S2, op, d, h, 'aparte'); cambio = true; } });
      if (cambio) dias.push(d); }
    d = addDays(d, 1);
  }
  S2 = patchTask(S2, id, {}, true);
  return { S: S2, dias };
}
// Cambia las extras de un operario en un día y arrastra la cola: todo lo que venía detrás de una tarea
// que ahora termina a otra hora se mueve con ella (conserva la separación que tenía y respeta sus predecesoras).
export function setExtraDia(S, op, d, horas, modo) {
  const k = op + '|' + d;
  return arrastrarCola(S, { ...S, extras: { ...S.extras, [k]: Math.max(0, Number(horas) || 0) }, extraModo: { ...(S.extraModo || {}), [k]: modo || modoExtra(S, op, d) } });
}
// Cambia las ausencias: los días en que falta un operario sus tareas no avanzan (terminan más tarde y ese día no suma horas).
// Las pendientes que caían en esos días pasan al primer momento libre y la cola de detrás se corre con ellas.
export function setAusencias(S, ausencias) {
  let S2 = arrastrarCola(S, { ...S, ausencias });
  const cambio = new Set((S.ausencias || []).concat(ausencias).map(a => a.opId));
  S2.tareas.filter(t => t.inicio && t.ops.length && esPend(t) && t.ops.some(o => cambio.has(o)) && isLeaf(S2, t.id)).forEach(t => {
    const ni = normStart(S2, t.inicio, t.turno, t.ops); if (ni !== t.inicio) S2 = patchTask(S2, t.id, { inicio: ni }, true); });
  return S2;
}
// Cambia cuándo está disponible un operario (activo desde / ocasional / días que viene): igual que con una ausencia,
// las pendientes que caían en días sin él pasan al primer momento libre y la cola de detrás se corre con ellas.
export function setDispOp(S, opId, patch) {
  let S2 = arrastrarCola(S, { ...S, operarios: S.operarios.map(o => o.id === opId ? { ...o, ...patch } : o) });
  S2.tareas.filter(t => t.inicio && t.ops.includes(opId) && esPend(t) && isLeaf(S2, t.id)).forEach(t => {
    const ni = normStart(S2, t.inicio, t.turno, t.ops); if (ni !== t.inicio) S2 = patchTask(S2, t.id, { inicio: ni }, true); });
  return S2;
}
// Después de un cambio de calendario (extras, ausencias), lo que venía detrás de una tarea que ahora termina a otra hora se mueve con ella
function arrastrarCola(S, S2) {
  const cls = t => t.turno === 'extra' ? 'extra' : 'normal';
  const vivas = S.tareas.filter(t => t.inicio && t.ops.length && t.estado !== 'terminada' && isLeaf(S, t.id)).sort((a, b) => a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0);
  const finAntes = {}; vivas.forEach(t => { finAntes[t.id] = finOf(S, t); });
  const ult = {}, prevs = {};   // anterior de cada tarea en la cola de cada uno de sus operarios (si la anterior corre a la vez, se salta y se toma la que sigue hacia atrás con las que corrían junto a ella)
  const prevDe = (lst, t) => { let k = lst.length - 1; while (k >= 0 && solapan(S, lst[k], t)) k--; if (k < 0) return []; const h = lst[k], out = [h]; for (let j = k - 1; j >= 0 && solapan(S, lst[j], h); j--) out.push(lst[j]); return out; };
  vivas.forEach(t => { prevs[t.id] = []; t.ops.forEach(o => { const key = o + '|' + cls(t), lst = ult[key] = ult[key] || []; prevDe(lst, t).forEach(p => prevs[t.id].push({ id: p.id, gap: Math.max(0, workBetween(S, finAntes[p.id], t.inicio, t.turno, t.ops)) })); lst.push(t); }); });
  const cambio = new Set(); const get = id => S2.tareas.find(x => x.id === id);
  vivas.forEach(t0 => { let t = get(t0.id);
    const mov = prevs[t.id].filter(p => cambio.has(p.id));
    if (mov.length) {
      let ni = ''; prevs[t.id].forEach(p => { const f = finOf(S2, get(p.id)); const c = p.gap > 0.001 ? addWork(S2, f, p.gap, t.turno, t.ops).end : f; if (c > ni) ni = c; });
      predsDe(S2, t).forEach(pid => { const pt = get(pid); const f = pt && pt.estado !== 'terminada' ? finOf(S2, pt) : finTerc(pt); if (f && f > ni) ni = f; });
      ni = normStart(S2, ni, t.turno, t.ops);
      if (ni !== t.inicio) { S2 = { ...S2, tareas: S2.tareas.map(x => x.id === t.id ? { ...x, inicio: ni, empuje: null } : x) }; t = get(t.id); }
    }
    if (finOf(S2, t) !== finAntes[t.id] || t.inicio !== t0.inicio) cambio.add(t.id);
  });
  return S2;
}

// ---- Cronómetro de la tarea: iniciar, pausar, retomar y finalizar ----
const r2 = h => Math.round(h * 100) / 100;
export const corriendo = t => !!(t.crono && t.crono.desde);
// Horas-hombre hechas hasta ahora (o hasta "hasta", una fecha y hora anterior)
export function llevado(S, t, hasta) {
  const c = t.crono || {}; let h = Number(c.acum) || 0; const fin = hasta || nowDT();
  if (c.desde && c.desde < fin) { let w = workBetween(S, c.desde, fin, t.turno, t.ops); if (w <= 0) w = Math.max(0, (new Date(fin) - new Date(c.desde)) / 36e5); h += w * Math.max(1, t.ops.length); }
  return h;
}
// Parte una tarea en dos: lo hecho hasta ahora (terminado, con su tiempo real) y el resto, que vuelve a la cola.
// La primera vez la tarea original pasa a ser el "resumen" de sus partes; las siguientes suman una parte más.
// corte: fecha y hora en que se cierra lo hecho (por ejemplo, el cierre de ayer si el operario faltó hoy). Sin corte, es ahora.
// inicioReal (21/12): hora en que en realidad arrancó este tramo, cuando en la app se tocó Iniciar más tarde (si no, una pausa
// a una hora anterior a ese Iniciar no tenía horas hechas y la tarea volvía a pendiente sin partirse, perdiendo el tramo).
export function partir(S, id, { ops, correr, turno, desde, corte, fab, inicioReal } = {}) {
  let t = S.tareas.find(x => x.id === id); if (!t || !isLeaf(S, id)) return S;
  const ahora = nowDT(), now = corte && corte < ahora ? corte : ahora, H = Number(t.hh) || 0, av = Number(t.avance) || 0;
  if (inicioReal && inicioReal < now) {
    const ic = { ...t, crono: { acum: t.crono ? Number(t.crono.acum) || 0 : 0, desde: inicioReal }, inicio: !t.inicio || t.inicio > inicioReal ? inicioReal : t.inicio };
    S = { ...S, tareas: S.tareas.map(x => x.id === id ? ic : x) }; t = ic;
  }
  let L = r2(llevado(S, t, now));
  const ultRet = (t.frenoHist || []).length ? t.frenoHist[t.frenoHist.length - 1].retomada : null;   // última retomada (si la tarea estuvo frenada)
  if (corte && L < 0.05 && !t.crono && t.inicio && t.inicio < now && (t.estado === 'en proceso' || (esPend(t) && ultRet && ultRet < now)))   // en proceso, o retomada, sin cronómetro: lo hecho sale del calendario
    L = r2(Math.min(H, workBetween(S, t.inicio, now, t.turno, t.ops) * Math.max(1, t.ops.length)));
  const tu = turno || t.turno, ini0 = desde || ahora;
  if (!hojaReal(S, id)) return { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, ops: ops || x.ops, turno: tu, estado: 'en proceso', pausada: !correr, hhReal: L, crono: { acum: L, desde: correr ? ahora : null }, ...(tu !== t.turno ? { inicio: normStart(S, ini0, tu, ops || x.ops) } : {}) } : x) };   // pieza padre con trabajo propio: se pausa sin partirse
  if (L < 0.05 && av <= 0) return { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, estado: correr ? 'en proceso' : 'pendiente', pausada: !correr, ops: ops || x.ops, crono: correr ? { acum: 0, desde: ahora } : null, ...(tu !== t.turno ? { turno: tu, inicio: normStart(S, ini0, tu, ops || x.ops) } : {}) } : x) };
  const resto = r2(Math.max(0.25, av > 0 ? H * (1 - av / 100) : H - L)), hecho = r2(Math.max(0.05, H - resto));
  const par = t.parentId && S.tareas.find(x => x.id === t.parentId), cont = par && par.partes;
  const base = cont ? par.nombre : t.nombre, k = cont ? S.tareas.filter(x => x.parentId === par.id && x.parte).length : 1;
  const nOps = ops || t.ops, rid = uid();
  const hechaP = { hh: hecho, estado: 'terminada', avance: 100, hhReal: L, finReal: now, crono: { acum: L, desde: null }, pausada: false, empuje: null, parte: true, ...(Number(fab) > 0 ? { cantFab: Math.floor(Number(fab)) } : {}) };   // fab: unidades que se fabricaron en este tramo
  const restoT = { ...t, id: rid, parentId: cont ? par.id : t.id, nombre: `${base}${sufProc(S, t)} (parte ${k + 1})`, hh: resto, estado: correr ? 'en proceso' : 'pendiente', pausada: !correr, crono: correr ? { acum: 0, desde: ahora } : null, avance: 0, hhReal: 0, finReal: null, ops: nOps, turno: tu, inicio: nOps.length ? normStart(S, ini0, tu, nOps) : null, preds: [], empuje: null, parte: true, partes: false, frenada: null, frenoHist: null };
  let tareas;
  if (cont) tareas = S.tareas.map(x => x.id === id ? { ...x, ...hechaP } : x).concat(restoT);
  else tareas = S.tareas.map(x => x.id === id ? { ...x, partes: true, procNom: '', crono: null, pausada: false } : x).concat({ ...t, id: uid(), parentId: t.id, nombre: `${t.nombre}${sufProc(S, t)} (parte 1)`, preds: [], partes: false, ...hechaP }, restoT);
  const S2 = recalcRestan({ ...S, tareas }, cont ? par.id : t.id);
  return restoT.inicio ? reflow(S2, rid) : S2;
}
// Unidades fabricadas por tramo (2/12): cada tramo cerrado puede guardar cuántas unidades se hicieron (cantFab). Con eso:
// - lo que resta (Restan) de los tramos abiertos de un repuesto = cantidad de la pieza − unidades de los tramos cerrados;
// - el promedio por pieza de cada tramo = sus HH reales ÷ sus unidades.
export function recalcRestan(S, padreId) {
  const p = S.tareas.find(x => x.id === padreId); if (!p || !p.partes || p.tipo !== 'rep') return S;
  const hs = S.tareas.filter(x => x.parentId === p.id && x.parte && !x.corte && !x.proceso);
  const hechas = hs.filter(x => x.estado === 'terminada').reduce((a, x) => a + (Number(x.cantFab) > 0 ? Number(x.cantFab) : 0), 0);
  if (hechas <= 0) return S;
  const c = Number(p.cant) || 0, r = Math.max(0, c - hechas);
  return { ...S, tareas: S.tareas.map(x => hs.some(h => h.id === x.id) && x.estado !== 'terminada' ? { ...x, cant: c, restan: r < c ? r : null } : x) };
}
// Corrige las unidades fabricadas de un tramo ya cerrado (n vacío o 0 = se desconoce)
export function ponerCantFab(S, id, n) {
  const t = S.tareas.find(x => x.id === id); if (!t || !t.parte) return S;
  const q = Math.floor(Number(n)); const S1 = { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, cantFab: q > 0 ? q : null } : x) };
  const p = t.parentId && S.tareas.find(x => x.id === t.parentId);
  if (!p || !p.partes || p.tipo !== 'rep') return S1;
  const hs = S1.tareas.filter(x => x.parentId === p.id && x.parte && !x.corte && !x.proceso && x.estado !== 'terminada');   // sin unidades en ningún tramo: los abiertos vuelven a "toda la cantidad"
  const hay = S1.tareas.some(x => x.parentId === p.id && x.parte && !x.corte && !x.proceso && x.estado === 'terminada' && Number(x.cantFab) > 0);
  return hay ? recalcRestan(S1, p.id) : { ...S1, tareas: S1.tareas.map(x => hs.some(h => h.id === x.id) ? { ...x, restan: null } : x) };
}
// Tramos de una pieza partida, en orden, con sus horas, unidades y promedio por pieza (para mostrarlos al abrir la pieza)
export function tramosDe(S, padre) {
  if (!padre || !padre.partes) return null;
  const hs = S.tareas.filter(x => x.parentId === padre.id && x.parte && !x.corte && !x.proceso);
  if (!hs.length) return null;
  const tr = hs.map((x, i) => {
    const cerrado = x.estado === 'terminada', fa = x.frenada || null, hist = x.frenoHist || [], u = Number(x.cantFab) > 0 ? Number(x.cantFab) : 0, h = cerrado ? Number(x.hhReal) || 0 : llevado(S, x);
    const pausa = fa || hist[hist.length - 1] || null;   // la pausa que hubo antes de este tramo
    return { id: x.id, n: i + 1, nombre: x.nombre, estado: x.estado, cerrado, ops: x.ops || [], ini: x.inicio || null, fin: cerrado ? x.finReal || null : null, hh: r2(Number(x.hh) || 0), hhReal: r2(h), unidades: u,
      porPieza: cerrado && u > 0 && h > 0 ? Math.round(h / u * 1e4) / 1e4 : null, frenada: !!fa && x.estado !== 'terminada', motivo: pausa ? pausa.motivo : '', nota: pausa ? pausa.nota || '' : '', desdePausa: pausa ? pausa.desde || '' : '', reparto: !!x.reparto };
  });
  const cant = Number(padre.cant) || 0, cer = tr.filter(x => x.cerrado), uTr = cer.reduce((a, x) => a + x.unidades, 0);
  // Piezas hechas hasta ahora: las unidades cargadas en los tramos o, si no hay, cantidad − Restan (del repuesto o de su tramo abierto)
  const abiertas = hs.filter(x => x.estado !== 'terminada' && conRestan(x));
  const restX = conRestan(padre) ? restanDe(padre) : abiertas.length ? Math.min(...abiertas.map(restanDe)) : null;
  const hechasR = restX != null && cant > 0 ? Math.min(cant, Math.max(0, cant - restX)) : 0;
  const hechas = uTr > 0 ? uTr : hechasR, origen = uTr > 0 ? 'tramos' : hechasR > 0 ? 'restan' : '';
  const hhTodo = r2(tr.reduce((a, x) => a + x.hhReal, 0));   // HH reales de lo cerrado más lo que lleva el tramo en curso
  const conU = cer.filter(x => x.unidades > 0 && x.hhReal > 0);
  const base = origen === 'restan' ? hhTodo : conU.reduce((a, x) => a + x.hhReal, 0), uProm = origen === 'restan' ? hechasR : conU.reduce((a, x) => a + x.unidades, 0);
  return { tramos: tr, hhReal: hhTodo, hhFalta: r2(tr.filter(x => !x.cerrado).reduce((a, x) => a + x.hh, 0)), unidades: hechas, origen, restan: restX, porPieza: uProm > 0 && base > 0 ? Math.round(base / uProm * 1e4) / 1e4 : null, cant };
}
export const pausar = (S, id) => partir(S, id);
// Tareas que están corriendo ahora y comparten algún operario con "ops" (para avisar antes de pisarlas)
// tarea (opcional, para una tarea nueva que todavía no está en S): las solapables de otra operación no cuentan como ocupado
export const enCurso = (S, ops, exceptoId, tarea) => { const t0 = tarea || S.tareas.find(x => x.id === exceptoId); return S.tareas.filter(x => x.id !== exceptoId && corriendo(x) && x.ops.some(o => (ops || []).includes(o)) && !solapan(S, x, t0)); };
// Pausa esas tareas: lo hecho queda cerrado y lo que falta sigue en la cola
export const pausarEnCurso = (S, ops, exceptoId, corte) => enCurso(S, ops, exceptoId).reduce((a, x) => partir(a, x.id, corte ? { corte } : {}), S);   // corte: fecha y hora en que se cierra lo hecho (sin corte, ahora)
// Meter una tarea en medio de otra: las tareas en curso de sus operarios que ya corrían antes de "ini" (ini ya pasó o es ahora)
export const interrumpidas = (S, t, ini) => (!t || !ini || !(t.ops || []).length || ini > nowDT()) ? [] :
  S.tareas.filter(x => x.id !== t.id && x.estado === 'en proceso' && corriendo(x) && !estaFrenada(x) && x.crono.desde < ini && isLeaf(S, x.id) && x.ops.some(o => t.ops.includes(o)) && choque(x.turno, t.turno) && !solapan(S, x, t));
// Las pausa a las "ini" (lo hecho hasta ahí queda cerrado). retoma: fin real de la tarea nueva (ya pasado): lo que falta sigue en curso desde ahí;
// sin retoma, lo que falta queda en la cola y la tarea nueva lo corre detrás de ella al ubicarse.
export function interrumpir(S, t, ini, retoma) {
  const lst = interrumpidas(S, t, ini); if (!lst.length) return S;
  const antes = new Set(S.tareas.map(x => x.id)), ids = new Set(lst.map(x => x.id));
  let S2 = lst.reduce((a, x) => partir(a, x.id, { corte: ini }), S);
  if (!retoma || retoma <= ini || retoma > nowDT()) return S2;
  const restos = S2.tareas.filter(x => (!antes.has(x.id) || ids.has(x.id)) && x.estado === 'pendiente' && x.ops.length && isLeaf(S2, x.id)).map(x => x.id);
  restos.forEach(rid => { S2 = { ...S2, tareas: S2.tareas.map(y => y.id === rid ? { ...y, estado: 'en proceso', pausada: false, proximo: null, crono: { acum: 0, desde: retoma }, inicio: normStart(S2, retoma, y.turno, y.ops) } : y) }; S2 = reflow(S2, rid); });
  return S2;
}
// Uno de los operarios deja la tarea: se parte y el resto sigue en curso con los que quedan
export function salir(S, id, op) {
  const t = S.tareas.find(x => x.id === id); if (!t || t.ops.length < 2 || !t.ops.includes(op)) return S;
  return partir(S, id, { ops: t.ops.filter(o => o !== op), correr: corriendo(t) });
}
// ---- Frenar una tarea por días (otra prioridad, falta de material…) y retomarla después ----
export const MOTIVOS_FRENO = ['Cambio de prioridad', 'Falta de material', 'Máquina', 'Operario'];
export const estaFrenada = t => !!(t && t.frenada && t.estado !== 'terminada');
// ---- Tercerizar: la pieza se hace afuera (por capacidad de planta) ----
// Queda "terminada" para el calendario, el Taller y los padres, pero con la marca tercerizada: no suma horas reales ni entra al promedio de Tiempos.
// fecha (opcional) = cuándo vuelve del proveedor: lo que depende de ella (Predecesoras) no empieza antes.
export const finTerc = t => (t && t.tercerizada && t.tercFecha) ? t.tercFecha + 'T00:00' : null;
export function tercerizar(S, id, { proveedor, fecha, nota, cant } = {}) {
  const t = S.tareas.find(x => x.id === id); if (!t || t.estado === 'terminada' || !isLeaf(S, id)) return { S, n: 0 };
  const cr = conRestan(t), total = cr ? Math.max(1, restanDe(t)) : Math.max(1, Number(t.cant) || 1), q = Math.floor(Number(cant) || total);   // con Restan: se terceriza parte de lo que resta
  const parcial = q >= 1 && q < total && !(Number(t.cantEnv) > 0);   // solo parte de la cantidad: la pieza se divide en dos
  const marca = { estado: 'terminada', avance: 100, proximo: null, hhReal: 0, finReal: nowDT(), realFin: false, crono: { acum: 0, desde: null }, pausada: false, empuje: null, tercerizada: true, proveedor: (proveedor || '').trim(), tercFecha: fecha || null, tercNota: (nota || '').trim() };
  const finPlan = t.inicio && t.ops.length ? finOf(S, t) : null;
  let S1, n = 0, nid = id;
  if (!parcial) {
    S1 = { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, ...marca } : x) };
    if (finPlan && (S.cfg || {}).adelantarCola !== false) { const a = adelantarCola(S1, id, finPlan); S1 = a.S; n = a.n; }   // el lugar que deja libre lo aprovecha lo que venía detrás
  } else {
    const hh = Number(t.hh) || 0, mit = v => hh > 0 ? Math.max(0.5, Math.round(v * 2) / 2) : 0;
    const hhT = mit(hh * q / total), hhR = mit(hh * (total - q) / total); nid = uid();
    const nueva = { ...t, ...marca, id: nid, cant: q, hh: hhT, frenada: null, restan: null, cantFab: null, ...(t.cantEnv !== undefined ? { cantEnv: 0, fechaEnvio: '', remito: '', remitoOk: false } : {}) };
    const tareas = []; S.tareas.forEach(x => { if (x.id === id) { tareas.push({ ...x, ...(cr ? { restan: total - q } : { cant: total - q }), hh: hhR }, nueva); } else tareas.push((x.preds || []).includes(id) ? { ...x, preds: [...x.preds, nid] } : x); });   // lo que dependía de la pieza espera también a la parte tercerizada
    S1 = patchTask({ ...S, tareas }, id, {}, true);
    if (finPlan && (S.cfg || {}).adelantarCola !== false) t.ops.forEach(o => { const c = compactar(S1, o); S1 = c.S; n += c.n; });   // el tiempo que libera la parte tercerizada lo aprovecha lo que venía detrás
  }
  S1.tareas.filter(x => (x.preds || []).includes(nid) && x.inicio && x.estado !== 'terminada').forEach(x => { S1 = patchTask(S1, x.id, {}, true); });   // lo que depende de ella espera a la fecha de retorno
  return { S: S1, n };
}
// ---- Restan (25/11): lo que falta fabricar de un repuesto (entregas parciales) ----
// restan vacío = resta toda la cantidad. Las horas, el material y el promedio por unidad siguen a lo que resta.
const vacioR = v => v === '' || v == null;
export const restanDe = t => vacioR(t.restan) ? Math.max(0, Number(t.cant) || 0) : Math.max(0, Number(t.restan) || 0);
export const conRestan = t => !!t && t.tipo === 'rep' && !vacioR(t.restan);
// unidades que se fabrican en la tarea: las que restaban al finalizarla (cantFab), lo que resta o la cantidad
export const unidadesDe = t => { if (!t) return 1; if (Number(t.cantFab) > 0) return Number(t.cantFab); const r = t.tipo === 'rep' && !vacioR(t.restan) ? Number(t.restan) || 0 : 0; return r > 0 ? r : Math.max(1, Number(t.cant) || 1); };
const mitH = v => Math.max(0.1, r2(v));   // en proporción, con 2 decimales (ida y vuelta no corre las horas)
// Cambia lo que resta (y la cantidad, si viene). Sin empezar: la duración se ajusta en proporción.
// Empezada y se entregó una parte: lo entregado queda como una pieza finalizada aparte (entParcial) con las horas ya hechas, y lo que resta sigue pendiente con las horas en proporción.
export function ponerRestan(S, id, v, { cant } = {}) {
  const t = S.tareas.find(x => x.id === id); if (!t) return { S, sep: 0 };
  const c = cant != null && cant !== '' ? Math.max(0, Number(cant) || 0) : Math.max(0, Number(t.cant) || 0);
  let r = vacioR(v) ? null : Math.max(0, Number(String(v).replace(',', '.')) || 0);
  if (r != null && r >= c) r = null;   // resta todo (o más de lo pedido): queda vacío
  const antes = restanDe(t), desp = r == null ? c : r, base = { cant: c, restan: r };
  if (t.estado === 'terminada' || desp === antes || !isLeaf(S, id)) return { S: patchTask(S, id, base), sep: 0 };
  const hh = Number(t.hh) || 0, hecho = llevado(S, t), empezada = hecho > 0 || t.estado === 'en proceso';
  if (!empezada || desp > antes || antes <= 0) return { S: patchTask(S, id, { ...base, ...(hh > 0 && antes > 0 && desp > 0 ? { hh: mitH(hh * desp / antes) } : {}) }, true), sep: 0 };
  if (desp === 0) return { S: patchTask(S, id, { ...base, cantFab: antes }), sep: 0 };   // empezada y no resta nada: queda para finalizarla; se recuerda cuántas se hicieron
  const q = antes - desp, nid = uid(), now = nowDT(), h = r2(hecho), corre = corriendo(t);
  const ent = { ...t, id: nid, cant: q, restan: null, cantFab: null, entParcial: true, hh: hh > 0 ? mitH(hh * q / antes) : 0, hhReal: h, estado: 'terminada', avance: 100, proximo: null, finReal: now, realFin: !!(t.inicio && t.inicio < now), crono: { acum: h, desde: null }, pausada: false, empuje: null, frenada: null, preds: [] };
  const resto = { ...base, hh: hh > 0 ? mitH(hh * desp / antes) : hh, hhReal: 0, avance: 0, crono: corre ? { acum: 0, desde: now } : null, pausada: false, ...(t.inicio && t.inicio < now ? { inicio: now } : {}) };
  const tareas = []; S.tareas.forEach(x => { tareas.push(x.id === id ? { ...x, ...resto } : x); if (x.id === id) tareas.push(ent); });
  return { S: patchTask({ ...S, tareas }, id, {}, true), sep: q };
}
// Se arrepintieron: la pieza vuelve a planta como pendiente
export function volverAPlanta(S, id) {
  const t = S.tareas.find(x => x.id === id); if (!t || !t.tercerizada) return S;
  const S1 = { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, estado: 'pendiente', avance: 0, hhReal: 0, finReal: null, realFin: false, crono: null, pausada: false, tercerizada: false, proveedor: '', tercFecha: null, tercNota: '' } : x) };
  const r = S1.tareas.find(x => x.id === id);
  if (!r.ops.length) return S1;
  const ini = r.inicio && r.inicio > nowDT() ? r.inicio : nextFree(S1, r.ops[0], r.turno, r.ops, r);
  return patchTask({ ...S1, tareas: S1.tareas.map(x => x.id === id ? { ...x, inicio: ini } : x) }, id, {}, true);
}
// ---- Próximo a realizar: piezas que se marcan para hacer primero (la marca guarda cuándo se puso, para ordenarlas) ----
// Próximo a realizar es un estado propio ('proximo'); "proximo" guarda cuándo se marcó (da el orden de la lista).
// Las marcadas antes del 10/11 (estado 'pendiente' con fecha en "proximo") se siguen tomando como próximo a realizar.
// Al iniciarla o finalizarla deja de serlo sola.
export const esProximo = t => !!t && (t.estado === 'proximo' || (!!t.proximo && t.estado === 'pendiente'));
export function setProximo(S, id, on) { return { ...S, tareas: S.tareas.map(x => x.id === id && esPend(x) ? { ...x, estado: on ? 'proximo' : 'pendiente', proximo: on ? (x.proximo || nowDT()) : null } : x) }; }
// 30/12: al planificar una pieza (se le asigna o cambia el operario, o recibe fecha teniendo operario) pasa sola a Próximo a realizar.
// p = antes, n = después de un cambio. No toca las en proceso, finalizadas, pausadas, frenadas ni los grupos; si después se vuelve a poner Pendiente a mano, queda así.
export const recienPlanificada = (o, t) => !!(t.ops || []).length && (!o || (o.ops || []).join() !== t.ops.join() || (!o.inicio && !!t.inicio));
export function planificadasAProximo(p, n) {
  if (p.tareas === n.tareas) return n;
  const antes = new Map(p.tareas.map(t => [t.id, t])), now = nowDT(); let hay = false;
  const tareas = n.tareas.map(t => { const o = antes.get(t.id);
    if (o === t || t.estado !== 'pendiente' || t.pausada || t.frenada || t.tercerizada || !recienPlanificada(o, t) || !isLeaf(n, t.id)) return t;
    hay = true; return { ...t, estado: 'proximo', proximo: t.proximo || now }; });
  return hay ? { ...n, tareas } : n;
}
// Para las cargadas antes del 30/12: pendientes con operario que todavía no están en Próximo a realizar (sin las de proyectos terminados). Botón en Configuración → Datos.
export const pendConOperario = S => S.tareas.filter(t => t.estado === 'pendiente' && !t.proximo && (t.ops || []).length && !t.pausada && !t.frenada && !t.tercerizada && isLeaf(S, t.id) && !deTerminado(S, t));
export function pasarPlanificadas(S) { const ids = new Set(pendConOperario(S).map(t => t.id)), now = nowDT();
  return { n: ids.size, S: ids.size ? { ...S, tareas: S.tareas.map(t => ids.has(t.id) ? { ...t, estado: 'proximo', proximo: now } : t) } : S }; }
export const proximas = (S, filtro) => S.tareas.filter(t => esProximo(t) && (!filtro || filtro(t))).sort((a, b) => a.proximo < b.proximo ? -1 : a.proximo > b.proximo ? 1 : 0);
const soltarFreno = (x, now) => x.frenada ? (x.frenada.desde && now < x.frenada.desde ? { ...x, frenada: null } : { ...x, frenada: null, frenoHist: [...(x.frenoHist || []), { ...x.frenada, retomada: now }] }) : x;   // retomada anterior a la frenada (corrección): no suma una frenada al historial
// Lo hecho queda cerrado como una parte (si había algo hecho) y lo que falta queda como una tarea nueva, frenada.
// Sin fecha no ocupa el calendario; con fecha queda en el primer hueco desde ese día.
// Lo que venía pegado detrás en el operario se adelanta (si está activado "adelantar las que vienen detrás").
// desde: fecha y hora en que se frenó (puede ser anterior a ahora: lo hecho se cierra ahí y lo de después no cuenta)
export function frenar(S, id, { motivo, nota, hasta, desde, horaHasta, fab, inicioReal } = {}) {
  const t0 = S.tareas.find(x => x.id === id); if (!t0 || t0.estado === 'terminada' || !isLeaf(S, id)) return { S, id, n: 0 };
  const now = nowDT(), corte = desde && desde < now ? desde : now; let S1 = partir(S, id, { corte, fab, inicioReal });
  const nueva = S1.tareas.find(x => !S.tareas.some(y => y.id === x.id) && x.estado !== 'terminada'), rid = nueva ? nueva.id : id;
  const r = S1.tareas.find(x => x.id === rid), ini0 = r.inicio, finPlan = ini0 && r.ops.length ? finOf(S1, r) : null;
  const fr = { motivo: motivo || 'Otro', nota: (nota || '').trim(), desde: corte, hasta: hasta || null, ...(hasta && horaHasta ? { hastaHora: horaHasta } : {}) };
  S1 = { ...S1, tareas: S1.tareas.map(x => x.id === rid ? { ...x, pausada: true, crono: x.crono ? { acum: Number(x.crono.acum) || 0, desde: null } : null, empuje: null, inicio: null, frenada: fr } : x) };
  let n = 0;
  if (finPlan && (S.cfg || {}).adelantarCola !== false) {   // el lugar que deja libre lo aprovecha lo que venía detrás
    const libre = ini0 > now ? ini0 : now;
    const tmp = { ...S1, tareas: S1.tareas.map(x => x.id === rid ? { ...x, inicio: ini0, finReal: libre } : x) };
    const a = adelantarCola(tmp, rid, finPlan); n = a.n;
    if (n) S1 = { ...a.S, tareas: a.S.tareas.map(x => x.id === rid ? { ...x, inicio: null, finReal: r.finReal ?? null } : x) };
  }
  if (hasta && r.ops.length) {
    const t1 = S1.tareas.find(x => x.id === rid);
    const ini = primerHueco(S1, { ...t1, inicio: normStart(S1, hasta + 'T' + (horaHasta || '00:00'), t1.turno, t1.ops) });
    S1 = patchTask(S1, rid, { inicio: ini }, true);
  }
  return { S: S1, id: rid, n };
}
// Fin de la jornada de un día para esa tarea (para frenar "al terminar el último día trabajado"); null si ese día no se trabaja
export function finJornada(S, t, d) {
  const iv = dayIv(S, d, t.turno || 'normal', t.ops || []);
  return iv.length ? join(d, Math.max(...iv.map(v => v[1]))) : null;
}
// Retomar: elige quiénes la siguen y desde cuándo. ya = arranca en esa fecha y corre lo que tengan; si no, va al primer hueco libre.
export function retomar(S, id, { ops, desde, ya, turno, hora, retomada } = {}) {
  const t = S.tareas.find(x => x.id === id); if (!t || !t.frenada) return S;
  const now = nowDT(), nOps = ops && ops.length ? ops : t.ops, tu = turno || t.turno || 'normal';
  const S2 = { ...S, tareas: S.tareas.map(x => x.id === id ? { ...soltarFreno(x, retomada || now), ops: nOps, turno: tu, inicio: null, empuje: null } : x) };
  if (!nOps.length) return S2;
  const hoy = now.slice(0, 10), dia = desde && desde > hoy ? desde : hoy;
  let base = desde && desde > hoy ? desde + 'T00:00' : now;
  if (hora && dia + 'T' + hora > now) base = dia + 'T' + hora;   // con hora elegida: arranca desde esa hora (nunca antes de ahora)
  let ini = normStart(S2, base, tu, nOps);
  if (!ya) ini = primerHueco(S2, { ...S2.tareas.find(x => x.id === id), inicio: ini });
  return patchTask(S2, id, { inicio: ini }, true);
}
// ---- Rearmar tramos desde las frenadas (21/12) ----
// Antes del 21/12, una pausa o frenada a una hora anterior al Iniciar tocado en la app no partía la tarea: quedaba una sola,
// con el historial de frenadas (frenoHist: desde = se frenó, retomada = se retomó) pero sin las partes ni sus horas.
// Con la hora en que empezó el primer tramo se rearman: inicio → 1.ª frenada, 1.ª retomada → 2.ª frenada, … y lo que falta sigue abierto.
export const puedeRearmar = (S, t) => !!t && (t.frenoHist || []).length > 0 && t.estado !== 'terminada' && !t.partes && hojaReal(S, t.id) && isLeaf(S, t.id) && !S.tareas.some(x => x.parte && x.parentId === t.id);
// Frenadas sin repetir (21/12): varias con la misma hora de frenada (correcciones) cuentan una vez, con la última retomada cargada
export function pausasDe(t) {
  const m = new Map(); (t.frenoHist || []).filter(h => h.desde).forEach(h => m.set(h.desde, h));
  return [...m.values()].sort((a, b) => a.desde < b.desde ? -1 : a.desde > b.desde ? 1 : 0);
}
// Propuesta de tramos: inicio → 1.ª frenada, 1.ª retomada → 2.ª frenada, …; desde = cuándo sigue lo que falta
export function propuestaTramos(t, inicio1) {
  const P = pausasDe(t), tramos = []; let ini = inicio1 || '';
  P.forEach(h => { tramos.push({ ini, fin: h.desde, pausa: h }); ini = h.retomada || ''; });
  return { tramos, desde: ini || (t.inicio || '') };
}
// Horas de cada tramo (con su horario laboral) y validación: cada tramo con inicio antes del fin, en orden y sin pisarse,
// y lo que falta no puede arrancar antes del fin del último
export function tramosFrenadas(S, t, lista, desde) {
  if (!puedeRearmar(S, t)) return null;
  const n = Math.max(1, t.ops.length), now = nowDT();
  const tramos = (lista || []).map(x => { const ok = !!(x.ini && x.fin && x.ini < x.fin && x.fin <= now), w = ok ? workBetween(S, x.ini, x.fin, t.turno, t.ops) : 0;
    return { ...x, ok, hh: ok ? r2((w > 0 ? w : (new Date(x.fin) - new Date(x.ini)) / 36e5) * n) : 0 }; });
  const err = [];
  tramos.forEach((x, i) => { if (!x.ini || !x.fin) err.push(`Tramo ${i + 1}: falta el día o la hora`); else if (x.ini >= x.fin) err.push(`Tramo ${i + 1}: el inicio tiene que ser antes del fin`); else if (x.fin > now) err.push(`Tramo ${i + 1}: el fin no puede ser posterior a ahora`);
    else if (i > 0 && tramos[i - 1].fin && x.ini < tramos[i - 1].fin) err.push(`Tramo ${i + 1}: empieza antes de que termine el tramo ${i}`); });
  const ult = tramos.length ? tramos[tramos.length - 1].fin : '';
  if (!tramos.length) err.push('Agregá al menos un tramo');
  if (desde && ult && desde < ult) err.push('Lo que falta no puede seguir antes del fin del último tramo');
  const hecho = r2(tramos.reduce((a, x) => a + x.hh, 0)), H = Number(t.hh) || 0;
  return { tramos, desde: desde || '', hecho, falta: r2(Math.max(0.25, H - hecho)), err, ok: !err.length && hecho > 0 };
}
export function rearmarTramos(S, id, lista, desde) {
  const t = S.tareas.find(x => x.id === id), R = tramosFrenadas(S, t, lista, desde); if (!R || !R.ok) return S;
  const par = t.parentId && S.tareas.find(x => x.id === t.parentId), cont = par && par.partes;
  const base = cont ? par.nombre : t.nombre; let k = cont ? S.tareas.filter(x => x.parentId === par.id && x.parte).length : 0;   // en una pieza con procesos, la propia tarea pasa a ser el primer tramo y las nuevas siguen la numeración
  const P = pausasDe(t), pausaDe = x => x.pausa || P.find(h => h.desde === x.fin) || null;   // la frenada que cerró cada tramo (para mostrar el motivo en la lista de tramos)
  const cerrado = (x, i) => { const pv = i > 0 ? pausaDe(R.tramos[i - 1]) : null;
    return { hh: x.hh, hhReal: x.hh, estado: 'terminada', avance: 100, proximo: null, inicio: x.ini, finReal: x.fin, realFin: true, crono: { acum: x.hh, desde: null }, pausada: false, empuje: null, frenada: null, frenoHist: pv ? [pv] : null, parte: true, partes: false }; };
  const nuevos = [], pid = cont ? par.id : t.id; let tareas = S.tareas;
  R.tramos.forEach((x, i) => {
    if (cont && i === 0) { tareas = tareas.map(y => y.id === id ? { ...y, ...cerrado(x, 0) } : y); return; }
    nuevos.push({ ...t, id: uid(), parentId: pid, nombre: `${base}${sufProc(S, t)} (parte ${++k})`, preds: [], ...cerrado(x, i) });
  });
  const ultP = pausaDe(R.tramos[R.tramos.length - 1]), corre = corriendo(t), d = R.desde;
  const abierta = { ...t, id: uid(), parentId: pid, nombre: `${base}${sufProc(S, t)} (parte ${++k})`, hh: R.falta, hhReal: 0, avance: 0, finReal: null, realFin: false, preds: [], parte: true, partes: false, empuje: null,
    frenoHist: ultP ? [ultP] : null, ...(d && !t.frenada ? { inicio: d } : {}), crono: corre ? { acum: 0, desde: d && d <= nowDT() ? d : t.crono.desde } : null };
  if (!cont) tareas = tareas.map(y => y.id === id ? { ...y, partes: true, procNom: '', crono: null, pausada: false, frenada: null, frenoHist: null, empuje: null } : y);
  if (cont) tareas = tareas.map(y => (y.preds || []).includes(id) && !(y.preds || []).includes(abierta.id) ? { ...y, preds: [...y.preds, abierta.id] } : y);   // lo que esperaba a este proceso espera también lo que falta
  tareas = tareas.concat(nuevos, abierta);
  const S2 = recalcRestan({ ...S, tareas }, pid);
  return abierta.inicio && abierta.ops.length && !abierta.frenada ? reflow(S2, abierta.id) : S2;
}
// Desde un día dado, lo que falta de una tarea sigue en el otro turno: lo programado antes de ese día queda como parte 1
export function partirEnDia(S, id, d, turno) {
  const t = S.tareas.find(x => x.id === id); if (!t || !isLeaf(S, id)) return S;
  const ini = normStart(S, d + 'T00:00', turno, t.ops);
  if (!hojaReal(S, id)) return patchTask(S, id, { turno, inicio: ini, empuje: null }, true);
  const n = Math.max(1, t.ops.length), H = Number(t.hh) || 0;
  let antes = 0;
  if (t.inicio && t.inicio.slice(0, 10) < d) antes = addWork(S, t.inicio, calDur(t), t.turno, t.ops).segs.filter(x => x.d < d).reduce((a, x) => a + x.h + x.xe, 0) * n;
  antes = r2(Math.min(H, Math.max(antes, llevado(S, t))));
  if (antes < 0.05) return patchTask(S, id, { turno, inicio: ini, empuje: null }, true);
  if (antes >= H - 0.05) return S;
  const par = t.parentId && S.tareas.find(x => x.id === t.parentId), cont = par && par.partes;
  const base = cont ? par.nombre : t.nombre, k = cont ? S.tareas.filter(x => x.parentId === par.id && x.parte).length : 1;
  const resto = { ...t, id: uid(), parentId: cont ? par.id : t.id, nombre: `${base}${sufProc(S, t)} (parte ${k + 1})`, hh: r2(H - antes), turno, inicio: ini, estado: 'pendiente', pausada: false, crono: null, avance: 0, hhReal: 0, finReal: null, preds: [], empuje: null, parte: true, partes: false, frenada: null, frenoHist: null };
  const primera = { hh: antes, parte: true, avance: Math.min(100, Math.round((Number(t.avance) || 0) * H / antes)) };
  const tareas = cont ? S.tareas.map(x => x.id === id ? { ...x, ...primera } : x).concat(resto)
    : S.tareas.map(x => x.id === id ? { ...x, partes: true, procNom: '', crono: null, pausada: false } : x).concat({ ...t, id: uid(), parentId: t.id, nombre: `${t.nombre}${sufProc(S, t)} (parte 1)`, preds: [], partes: false, ...primera }, resto);
  return reflow({ ...S, tareas }, resto.id);
}
// ---- Corte de material (24/11): una parte más de la misma pieza, sin código nuevo ----
// La pieza pasa a ser el resumen de sus partes (como al pausarla): lo que tenía queda como "(parte 1)" y se suma "(corte)",
// con su operario, horas y cronómetro propios. No hay dependencia entre las partes: el torno puede arrancar antes de que termine el corte.
// Las horas de la pieza (tiempo estándar y costo) son la suma de las partes; el corte se ve aparte como desglose.
// Si la pieza ya está en partes, se suma una parte de corte más. Una parte elegida suma el corte a su pieza.
// hecho: el corte ya se hizo (finalizado ese día con esas horas reales). restar: descuenta las horas del corte de lo planificado de la pieza.
export const nomBase = n => (n || '').replace(/\s*\((?:parte \d+|corte)\)\s*$/i, '');
// Nombre del proceso (22/12): qué se hizo con la operación (ej. "Chavetero · Fresado"). Se guarda en procNom de la parte y se ve en su nombre:
// "Eje 0031 (Chavetero · Fresado)"; si esa parte se pausa, lo que falta es "Eje 0031 (Chavetero · Fresado) (parte 3)". Sin nombre queda como antes.
export const limpiaProc = s => String(s || '').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60).trim();
export const claveProc = s => limpiaProc(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');   // "Rectificado" y "rectificado" son el mismo proceso
// nombres de proceso ya usados (en tareas y fichas), primero para sugerirlos al escribir: de esa operación o, sin operación, todos
export function nombresProc(S, opId) {
  const m = new Map(), add = (n, o) => { const k = claveProc(n); if (k && (!opId || o === opId) && !m.has(k)) m.set(k, limpiaProc(n)); };
  S.tareas.forEach(t => { if (t.procNom) add(t.procNom, t.operacionId); }); Object.values(S.fichas || {}).forEach(f => (Array.isArray(f.ops) ? f.ops : []).forEach(o => { if (o && o.nom) add(o.nom, o.operacionId); }));
  return [...m.values()].sort((a, b) => a.localeCompare(b));
}
const opNomDe = (S, id) => ((S.operaciones || []).find(o => o.id === id) || {}).nombre || '';
const sufProc = (S, p) => { const n = p.corte ? '' : limpiaProc(p.procNom), o = opNomDe(S, p.operacionId); return n ? ` (${n}${o ? ' · ' + o : ''})` : ''; };
// nombre completo de una parte según su pieza, su proceso y su número (para cuando cambia el nombre del proceso o la operación)
export function nomParte(S, p) {
  const par = p.parentId && S.tareas.find(x => x.id === p.parentId); if (!par || !p.parte || p.corte) return p.nombre;
  const n = nParte(p), suf = sufProc(S, p) || (p.proceso && !n ? ` (${opNomDe(S, p.operacionId) || 'Otro proceso'})` : '');
  return nomBase(par.nombre) + suf + (n ? ` (parte ${n})` : '');
}
export function puedeCorte(S, t) {
  if (!t) return false; if (t.parte) t = S.tareas.find(x => x.id === t.parentId); if (!t || t.tercerizada) return false;
  // 02/12: un ensamblaje (pieza con hijas reales) también puede llevar procesos propios; sus partes conviven con sus hijas
  const ch = S.tareas.filter(x => x.parentId === t.id); return t.partes ? ch.some(x => x.parte) : true;
}
// Ensamblaje con hijas reales (no partes). Si es de primer nivel o un grupo, no tiene trabajo propio: solo suma lo que tiene adentro.
// Secciones que arma la importación de la LDM (30/12): solo agrupan piezas, no llevan trabajo propio
export const esSeccion = nombre => /^(mecanizado|soldado|soldadura|corte manual)$/i.test(String(nombre || '').replace(/^-+\s*/, '').replace(/\s+/g, ' ').trim());
// Secciones ya cargadas con piezas adentro que todavía no están como «solo grupo». con: tienen horas, operario o tramos propios (no se tocan solas)
export function seccionesSinGrupo(S) {
  const padres = new Set(S.tareas.filter(t => t.parentId && !t.parte).map(t => t.parentId)), sin = [], con = [];
  S.tareas.forEach(t => { if (t.tipo !== 'proy' || !t.parentId || t.parte || t.agrupa || !padres.has(t.id) || !esSeccion(t.nombre)) return;
    (t.partes || Number(t.hh) > 0 || Number(t.hhReal) > 0 || Number(t.hhExtra) > 0 || llevado(S, t) > 0 || (t.ops || []).length || t.tercerizada || t.frenada ? con : sin).push(t); });
  return { sin, con };
}
export function marcarSecciones(S) { const ids = new Set(seccionesSinGrupo(S).sin.map(t => t.id));
  return { S: ids.size ? { ...S, tareas: S.tareas.map(t => ids.has(t.id) ? { ...t, agrupa: true } : t) } : S, n: ids.size }; }
export const conHijasReales = (S, t) => !!t && S.tareas.some(x => x.parentId === t.id && !x.parte);
// Orden de las partes de una pieza (09/12): siempre en el orden en que se fueron agregando, sin importar su estado.
// "(parte N)" vale N; un proceso o corte ("(Torno)", "(Fresadora)", "(corte)") va detrás de la parte de la que depende (preds) y,
// si no depende de ninguna, detrás de la parte anterior de la lista. Así parte 1, proceso, parte 3, proceso... salen como se cargaron.
export const nParte = t => t.parte ? Number((String(t.nombre || '').match(/\(parte (\d+)\)\s*$/) || [])[1]) || 0 : 0;
export function rangosPartes(ps) {
  const by = {}, idx = {}; ps.forEach((x, i) => { by[x.id] = x; idx[x.id] = i; });
  const rk = new Map(), vis = new Set();
  const go = t => {
    if (rk.has(t.id)) return rk.get(t.id); if (vis.has(t.id)) return 0; vis.add(t.id);
    const n = nParte(t); let r;
    if (n > 0) r = n;
    else { const pr = (t.preds || []).filter(p => by[p]).map(p => go(by[p])), i = idx[t.id]; r = pr.length ? Math.max(...pr) + 0.5 : (i > 0 ? go(ps[i - 1]) + 0.25 : 0); }
    rk.set(t.id, r); return r; };
  ps.forEach(go); return rk;
}
// Recibe los hermanos de una lista y deja las partes en su orden de carga, ocupando los mismos lugares (lo demás no se mueve)
export function ordenarPartes(l) {
  const ps = l.filter(x => x.parte); if (ps.length < 2) return l;
  const rk = rangosPartes(ps), ord = ps.map((t, i) => [t, i]).sort((a, b) => (rk.get(a[0].id) - rk.get(b[0].id)) || (a[1] - b[1])).map(x => x[0]);
  let k = 0; return l.map(x => x.parte ? ord[k++] : x);
}
export const sinTrabajoPropio = (S, t) => !!t && conHijasReales(S, t) && (!t.parentId || !!t.agrupa);
// horas de corte sugeridas: promedio por unidad de los cortes finalizados de la misma pieza (por código) × cantidad
export function corteSug(S, t) {
  const k = claveCod(nomBase(t.nombre)); if (!k) return null;
  const l = S.tareas.filter(x => x.corte && x.estado === 'terminada' && Number(x.hhReal) > 0 && claveCod(nomBase(x.nombre)) === k);
  if (!l.length) return null;
  const pu = l.reduce((a, x) => a + Number(x.hhReal) / unidadesDe(x), 0) / l.length;
  return { n: l.length, porUnidad: pu, hh: r2(pu * unidadesDe(t)) };
}
export function agregarCorte(S, id, { ops = [], hh = 0, inicio = null, hecho = false, restar = false } = {}) {
  let t = S.tareas.find(x => x.id === id); if (t && t.parte) t = S.tareas.find(x => x.id === t.parentId);
  if (!puedeCorte(S, t) || conHijasReales(S, t)) return S;   // el corte de material es de una pieza, no de un ensamblaje
  const H = r2(Math.max(0, Number(hh) || 0)), turno = t.turno === 'ambos' ? 'normal' : (t.turno || 'normal'), n = Math.max(1, ops.length), cid = uid(), base = nomBase(t.nombre);
  const c = { ...t, id: cid, parentId: t.id, nombre: `${base} (corte)`, procNom: '', ops, turno, hh: H, parte: true, corte: true, partes: false, agrupa: false, preds: [], empuje: null, pausada: false, frenada: null, frenoHist: null,
    tercerizada: false, sinFecha: false, proximo: null, manual: false, realFin: false, opAuto: false, material: '', peso: null, avance: 0, hhReal: 0, finReal: null, crono: null, estado: 'pendiente', inicio: null };
  if (hecho) {
    const ini = ops.length && inicio ? normStart(S, inicio, turno, ops) : inicio || null;
    Object.assign(c, { estado: 'terminada', avance: 100, hhReal: H, crono: { acum: H, desde: null }, inicio: ini, finReal: ini && ops.length ? addWork(S, ini, H / n, turno, ops).end : (ini || nowDT()) });
  } else if (ops.length) {
    if (inicio) c.inicio = normStart(S, inicio, turno, ops);
    else { const pg = pegadoA(S, ops, turno, null, c); c.inicio = pg ? pg.ini : nextFree(S, ops[0], turno, ops, c); }
  }
  let tareas;
  if (t.partes) {
    tareas = S.tareas.concat(c);
    if (restar && H > 0) {   // resta de la parte sin empezar con más horas (que no sea corte)
      const ab = S.tareas.filter(x => x.parentId === t.id && !x.corte && x.estado !== 'terminada' && Number(x.hh) > H).sort((a, b) => b.hh - a.hh)[0];
      if (ab) tareas = tareas.map(x => x.id === ab.id ? { ...x, hh: r2(Number(x.hh) - H) } : x);
    }
  } else {
    const H0 = Number(t.hh) || 0, mec = { ...t, id: uid(), parentId: t.id, nombre: `${base}${sufProc(S, t)} (parte 1)`, preds: [], partes: false, parte: true, ...(restar && t.estado !== 'terminada' && H0 > H ? { hh: r2(H0 - H) } : {}) };
    tareas = S.tareas.map(x => x.id === t.id ? { ...x, partes: true, procNom: '', crono: null, pausada: false, frenada: null, empuje: null } : x).concat(mec, c);
  }
  const S2 = { ...S, tareas };
  return c.inicio && c.estado !== 'terminada' ? reflow(S2, cid) : S2;
}
// Otro proceso (27/11): suma una parte de otra operación a la misma pieza (por ejemplo fresado después de tornería), igual que el corte,
// pero con su operación, sus operarios, sus horas y su tarifa. Arranca después de la parte anterior (preds).
export function agregarProceso(S, id, { operacionId = '', ops = [], hh = 0, inicio = null, hecho = false, nom = '' } = {}) {
  let t = S.tareas.find(x => x.id === id); if (t && t.parte) t = S.tareas.find(x => x.id === t.parentId);
  if (!puedeCorte(S, t) || !operacionId) return S;
  const H = r2(Math.max(0, Number(hh) || 0)), turno = t.turno === 'ambos' ? 'normal' : (t.turno || 'normal'), n = Math.max(1, ops.length), cid = uid(), base = nomBase(t.nombre);
  const opN = (S.operaciones.find(o => o.id === operacionId) || {}).nombre || 'Otro proceso', pn = limpiaProc(nom);
  let S1 = S, prevId = null, prevs = null;   // prevs (31/12): el proceso anterior está partido entre varios operarios: espera a todos
  if (t.partes) { const ps = S.tareas.filter(x => x.parentId === t.id && x.parte && !x.corte); prevId = ps.length ? ps[ps.length - 1].id : null; if (prevId && ps[ps.length - 1].reparto) prevs = ps.filter(x => x.reparto === ps[ps.length - 1].reparto).map(x => x.id); }
  else if (sinTrabajoPropio(S, t)) {   // 02/12: ensamblaje de primer nivel (o grupo): no tiene proceso propio que pasar a parte 1; el nuevo es el primero y arranca libre
    S1 = { ...S, tareas: S.tareas.map(x => x.id === t.id ? { ...x, partes: true, procNom: '', crono: null, pausada: false, frenada: null, empuje: null } : x) };
  } else {   // pieza sin partes: su proceso actual pasa a ser la parte 1 y el nuevo proceso va detrás
    const mec = { ...t, id: uid(), parentId: t.id, nombre: `${base}${sufProc(S, t)} (parte 1)`, preds: [], partes: false, parte: true };
    S1 = { ...S, tareas: S.tareas.map(x => x.id === t.id ? { ...x, partes: true, procNom: '', crono: null, pausada: false, frenada: null, empuje: null } : x).concat(mec) };
    prevId = mec.id;
  }
  const c = { ...t, id: cid, parentId: t.id, nombre: `${base} (${pn ? pn + ' · ' : ''}${opN})`, procNom: pn, operacionId, ops, turno, hh: H, parte: true, proceso: true, corte: false, partes: false, agrupa: false, preds: prevs || (prevId ? [prevId] : []), reparto: null, empuje: null,
    pausada: false, frenada: null, frenoHist: null, tercerizada: false, sinFecha: false, proximo: null, manual: false, realFin: false, opAuto: false, hhCat: null, hhExtra: 0, material: '', peso: null, avance: 0, hhReal: 0, finReal: null, crono: null, estado: 'pendiente', inicio: null };
  if (hecho) {
    const ini = ops.length && inicio ? normStart(S1, inicio, turno, ops) : inicio || null;
    Object.assign(c, { estado: 'terminada', avance: 100, hhReal: H, crono: { acum: H, desde: null }, inicio: ini, finReal: ini && ops.length ? addWork(S1, ini, H / n, turno, ops).end : (ini || nowDT()) });
  } else if (ops.length) {
    if (inicio) c.inicio = normStart(S1, inicio, turno, ops);
    else { const pg = pegadoA(S1, ops, turno, null, c); c.inicio = pg ? pg.ini : nextFree(S1, ops[0], turno, ops, c); }
    // 29/11: nunca antes de que termine la parte anterior
    const fp = finPreds(S1, c.preds.filter(p => { const pv = S1.tareas.find(x => x.id === p); return pv && pv.estado !== 'terminada'; }));
    if (fp && c.inicio && fp > c.inicio) c.inicio = normStart(S1, fp, turno, ops);
  }
  const S2 = { ...S1, tareas: S1.tareas.concat(c) };
  return c.inicio && c.estado !== 'terminada' ? reflow(S2, cid) : S2;
}
// ---- Partir una tarea entre varios operarios (31/12) ----
// Para trabajos largos (ensambles) que se empiezan con un operario y se refuerzan con otro. Cada operario queda con su propia parte (su inicio, sus horas,
// su cronómetro) y todas corren a la vez; la pieza suma las horas de todas. Las partes del mismo reparto comparten "reparto".
// No es para grupos ni para ensamblajes de primer nivel sin trabajo propio (ahí se suma un proceso y se parte ese proceso).
export const puedePartirOps = (S, t) => !!t && t.estado !== 'terminada' && !t.tercerizada && !estaFrenada(t) && isLeaf(S, t.id) && !sinTrabajoPropio(S, t);
// Lo hecho hasta ahora, en total y por cada operario que la viene haciendo (trabajaron a la vez: partes iguales), y lo que falta
export function repartoBase(S, t) {
  const n = Math.max(1, (t.ops || []).length), l = llevado(S, t), h = l > 0 ? l : esPend(t) ? 0 : Number(t.hhReal) || 0;
  return { hecho: r2(h), cu: h / n, falta: r2(Math.max(0, (Number(t.hh) || 0) - h)), empezada: corriendo(t) || h >= 0.05, corre: corriendo(t) };
}
// filas: [{ op, hh, inicio, ya }]. hh = horas que le faltan a ese operario desde ahora; ya = está trabajando desde "inicio" (arranca su cronómetro a esa hora).
// Quien ya la venía haciendo sigue en su parte sin cortarse; si no está en filas, lo que hizo queda cerrado.
export function partirEntre(S, id, filas) {
  const t = S.tareas.find(x => x.id === id); if (!puedePartirOps(S, t)) return S;
  const now = nowDT(), act = t.ops || [], n = Math.max(1, act.length), B = repartoBase(S, t);
  const fs = (filas || []).filter((f, i, l) => f.op && Number(f.hh) > 0 && l.findIndex(y => y.op === f.op) === i);
  const salen = B.empezada && B.cu >= 0.05 ? act.filter(o => !fs.some(f => f.op === o)) : [];
  if (!fs.length || fs.length + salen.length < 2) return S;
  const par = t.parentId && S.tareas.find(x => x.id === t.parentId), cont = !!(par && par.partes && t.parte), pid = cont ? par.id : t.id;
  let k = cont ? S.tareas.filter(x => x.parentId === pid && x.parte).length : 0, usada = false;
  const g = t.reparto || uid(), hijas = !cont ? S.tareas.filter(x => x.parentId === t.id && !x.parte).map(x => x.id) : [];   // un ensamblaje espera a sus piezas: sus partes también
  const bT = { ...t, parentId: pid, parte: true, partes: false, agrupa: false, reparto: g, preds: cont ? t.preds || [] : hijas, lote: null, loteNom: null, empuje: null, finReal: null, realFin: false, opAuto: false };
  const parte = p => {
    if (cont && !usada) { usada = true; return { ...bT, ...p, id: t.id }; }   // ya era una parte: la primera la reemplaza en su lugar
    const x = { ...bT, id: uid(), ...(cont ? { hhExtra: 0, frenoHist: null } : { hhExtra: 0 }), ...p }; k++;
    return { ...x, nombre: `${nomBase(cont ? par.nombre : t.nombre)}${sufProc(S, x)} (parte ${k})` }; };
  const cr = t.crono || null, viejas = [], cerradas = [], nuevas = [];
  act.forEach(o => { const f = fs.find(y => y.op === o); if (!f || !B.empezada) return; const h = r2(B.cu + Number(f.hh));
    viejas.push(parte({ ops: [o], hh: h, hhReal: r2((Number(t.hhReal) || 0) / n), avance: Number(t.avance) > 0 ? Math.min(99, Math.round(B.cu / h * 100)) : 0, crono: cr ? { acum: (Number(cr.acum) || 0) / n, desde: cr.desde || null } : null })); });
  salen.forEach(o => cerradas.push(parte({ ops: [o], hh: r2(B.cu), hhReal: r2(B.cu), estado: 'terminada', avance: 100, proximo: null, pausada: false, finReal: now, crono: { acum: r2(B.cu), desde: null } })));
  fs.filter(f => !(B.empezada && act.includes(f.op))).forEach(f => { nuevas.push({ f, p: parte({ ops: [f.op], hh: r2(Number(f.hh)), hhReal: 0, avance: 0, estado: 'proximo', proximo: now, pausada: false, crono: null, inicio: null }) }); });
  const ps = [...viejas, ...cerradas, ...nuevas.map(x => x.p)], ex = ps.filter(p => p.id !== t.id);
  let tareas = S.tareas;
  if (cont) { const p0 = ps.find(p => p.id === t.id), mas = ex.map(p => p.id);
    tareas = tareas.map(x => x.id === t.id ? p0 : (x.preds || []).includes(t.id) ? { ...x, preds: [...x.preds, ...mas] } : x); }   // lo que esperaba a este proceso espera a todos
  else tareas = tareas.map(x => x.id === t.id ? { ...x, partes: true, procNom: '', crono: null, pausada: false, frenada: null, frenoHist: null, empuje: null, lote: null, loteNom: null } : x);
  let S2 = recalcRestan({ ...S, tareas: tareas.concat(ex) }, pid);
  viejas.forEach(p => { if (p.inicio) S2 = reflow(S2, p.id); });
  nuevas.forEach(({ f, p }) => {
    if (f.ya) { S2 = iniciar(S2, p.id, { desde: f.inicio || now }); return; }
    let ini = f.inicio || primerLibre(S2, p.ops, p.turno, p);   // el inicio elegido se respeta aunque ya haya pasado, como en el editor (Pegar a la anterior)
    const fp = finPreds(S2, predHojas(S2, p)); if (fp && fp > ini) ini = fp;
    S2 = patchTask(S2, p.id, { inicio: normStart(S2, ini, p.turno, p.ops) }, true); });
  return S2;
}
// Al finalizar la parte de un operario: las partes de los demás que siguen abiertas (null si no hay)
export function repartoAbierto(S, id) {
  const t = S.tareas.find(x => x.id === id); if (!t || !t.reparto || t.estado !== 'terminada') return null;
  const otras = S.tareas.filter(x => x.id !== id && x.parentId === t.parentId && x.reparto === t.reparto && x.estado !== 'terminada'); if (!otras.length) return null;
  return { t, padre: S.tareas.find(x => x.id === t.parentId), otras: otras.map(x => ({ t: x, lleva: r2(repartoBase(S, x).hecho) })) };
}
// Se terminó toda la tarea: cierra las partes abiertas de los demás a la hora en que terminó esta, con las horas que llevan.
// La que no tenía nada hecho queda cerrada sin horas ni fecha y libera su lugar en el calendario.
export function cerrarReparto(S, id) {
  const R = repartoAbierto(S, id); if (!R) return S; const ahora = nowDT(), fin = R.t.finReal && R.t.finReal < ahora ? R.t.finReal : ahora;
  return R.otras.reduce((a, { t: o }) => {
    const x = a.tareas.find(y => y.id === o.id), corte = corriendo(x) && x.crono.desde >= fin ? ahora : fin, plan = x.inicio && x.ops.length ? finOf(a, x) : null;
    const l = llevado(a, x, corte), h = r2(l > 0 ? l : esPend(x) ? 0 : Number(x.hhReal) || 0), base = { estado: 'terminada', avance: 100, proximo: null, pausada: false, frenada: null, empuje: null, sinFecha: false, crono: { acum: h, desde: null }, hhReal: h };
    if (h >= 0.02) return trasCerrar({ ...a, tareas: a.tareas.map(y => y.id === x.id ? { ...y, ...base, finReal: corte, realFin: !!(y.inicio && y.inicio < corte) } : y) }, a, x.id, plan).S;
    let b = { ...a, tareas: a.tareas.map(y => y.id === x.id ? { ...y, ...base, hhReal: 0, crono: null, finReal: x.inicio && x.inicio > ahora ? x.inicio : ahora, realFin: false, sinHacer: true } : y) };
    if (plan && (S.cfg || {}).adelantarCola !== false) b = adelantarCola(b, x.id, plan).S;
    return { ...b, tareas: b.tareas.map(y => y.id === x.id ? { ...y, inicio: null, finReal: fin } : y) };
  }, S);
}
// Resumen de horas de una pieza hecha en partes (28/11): el total y las horas de cada proceso. Las partes del mismo proceso se suman
// (por ejemplo, las que salen de una pausa). Devuelve null si la pieza no tiene partes. El orden es el de aparición (tornería, fresado…).
export function procesosDe(S, t) {
  if (!t || !t.partes) return null;
  const ps = S.tareas.filter(x => x.parentId === t.id && x.parte); if (!ps.length) return null;
  const g = [];
  ps.forEach(p => {
    const pn = p.corte ? '' : limpiaProc(p.procNom), k = p.corte ? 'corte' : (p.operacionId || '') + (pn ? '|' + claveProc(pn) : '');   // 22/12: dos fresados con distinto nombre van por separado
    let x = g.find(y => y.k === k);
    if (!x) { x = { k, corto: pn, nombre: p.corte ? 'Corte' : (pn ? pn + ' · ' : '') + ((S.operaciones.find(o => o.id === p.operacionId) || {}).nombre || 'Sin operación'), hh: 0, hhReal: 0, ops: [], abiertas: 0 }; g.push(x); }
    x.hh += Number(p.hh) || 0; x.hhReal += Number(p.hhReal) || 0; if (p.estado !== 'terminada') x.abiertas++;
    (p.ops || []).forEach(o => { if (!x.ops.includes(o)) x.ops.push(o); });
  });
  g.forEach(x => { x.hh = r2(x.hh); x.hhReal = r2(x.hhReal); });
  return { procesos: g, hh: r2(g.reduce((a, x) => a + x.hh, 0)), hhReal: r2(g.reduce((a, x) => a + x.hhReal, 0)) };
}
// Resumen por proceso de un ensamblaje con procesos propios (03/12): suma sus propias partes (por ejemplo soldadura) y todo lo que tienen adentro sus hijas (tornería, corte…).
// Si no es un ensamblaje, es igual que procesosDe.
export function procesosEns(S, t) {
  if (!t || !t.partes || !conHijasReales(S, t)) return procesosDe(S, t);
  const hijos = {}; S.tareas.forEach(x => { if (x.parentId) (hijos[x.parentId] = hijos[x.parentId] || []).push(x); });
  const g = [];
  const suma = p => {
    if (p.tercerizada || !(Number(p.hh) > 0 || Number(p.hhReal) > 0)) return;
    const k = p.corte ? 'corte' : (p.operacionId || ''); let x = g.find(y => y.k === k);
    if (!x) { x = { k, nombre: p.corte ? 'Corte' : ((S.operaciones.find(o => o.id === p.operacionId) || {}).nombre || 'Sin operación'), hh: 0, hhReal: 0, ops: [], abiertas: 0 }; g.push(x); }
    x.hh += Number(p.hh) || 0; x.hhReal += Number(p.hhReal) || 0; if (p.estado !== 'terminada') x.abiertas++;
    (p.ops || []).forEach(o => { if (!x.ops.includes(o)) x.ops.push(o); });
  };
  const rec = x => { const ch = hijos[x.id] || [], ps = ch.filter(y => y.parte), rs = ch.filter(y => !y.parte);
    if (ps.length) ps.forEach(suma); else if (!(rs.length && (x.agrupa || !x.parentId))) suma(x);   // un grupo solo resume a sus hijas
    rs.forEach(rec); };
  rec(t);
  if (!g.length) return null;
  g.forEach(x => { x.hh = r2(x.hh); x.hhReal = r2(x.hhReal); });
  return { procesos: g, hh: r2(g.reduce((a, x) => a + x.hh, 0)), hhReal: r2(g.reduce((a, x) => a + x.hhReal, 0)) };
}
// En qué turno está trabajando ahora ese grupo de operarios (null si están fuera de horario)
export function turnoAhora(S, ops, dt) {
  const [d, m] = split(dt || nowDT());
  for (const tu of ['normal', 'extra']) for (const [a, b] of dayIv(S, d, tu, ops)) if (m >= a && m < b) return tu;   // la extra que "sigue" cuenta como turno normal
  return null;
}
// Sigue una tarea en el otro turno: lo hecho queda cerrado en su turno y el resto pasa al turno elegido
export function pasarTurno(S, id, turno, { correr } = {}) {
  const t = S.tareas.find(x => x.id === id); if (!t || t.turno === turno || !isLeaf(S, id)) return S;
  const S2 = partir(S, id, { turno, correr: correr === undefined ? corriendo(t) : correr });
  const nueva = S2.tareas.find(x => !S.tareas.some(y => y.id === x.id));
  return reflow(S2, nueva ? nueva.id : id);
}
// Tareas abiertas que todavía no usan "Normal + extra" (para pasarlas de una vez)
export const abiertasSinAmbos = S => S.tareas.filter(t => t.estado !== 'terminada' && (t.turno || 'normal') !== 'ambos');
// Pasa las abiertas a "Normal + extra": las que no empezaron cambian directo; las que ya tienen horas hechas se parten
// (lo hecho queda en su turno y lo que falta sigue en normal + extra), igual que al cambiar el turno en la tabla
export function pasarAbiertasAAmbos(S) {
  let n = 0, partidas = 0;
  const S2 = abiertasSinAmbos(S).map(t => t.id).reduce((a, id) => {
    const t = a.tareas.find(x => x.id === id); if (!t || t.estado === 'terminada' || t.turno === 'ambos') return a; n++;
    if (!isLeaf(a, id)) return { ...a, tareas: a.tareas.map(x => x.id === id ? { ...x, turno: 'ambos' } : x) };
    if (llevado(a, t) > 0 || Number(t.avance) > 0) { partidas++; const b = pasarTurno(a, id, 'ambos');   // la original queda como contenedor de sus partes: también pasa a normal + extra
      return { ...b, tareas: b.tareas.map(x => x.id === id && x.estado !== 'terminada' ? { ...x, turno: 'ambos' } : x) }; }
    return patchTask(a, id, { turno: 'ambos' }, true);
  }, S);
  return { S: S2, n, partidas };
}
// desde: fecha y hora pasada en que en realidad arrancó (el cronómetro cuenta desde ahí y lo que el operario tenía en curso se pausa a esa hora)
export function iniciar(S, id, { desde } = {}) {
  const ahora = nowDT(), ref = desde && desde < ahora ? desde : ahora;
  if (S.tareas.some(x => x.id === id && x.frenada)) { const now = ref; S = { ...S, tareas: S.tareas.map(x => x.id === id ? soltarFreno(x, now) : x) }; }   // arrancarla la saca de frenadas
  { const t = S.tareas.find(x => x.id === id), ta = t && t.ops.length ? turnoAhora(S, t.ops, ref) : null;   // si arranca en el otro turno, el resto pasa a ese turno
    if (t && ta && t.turno !== 'ambos' && ta !== t.turno && !corriendo(t) && t.estado !== 'terminada') { const S2 = pasarTurno(S, id, ta); const nueva = S2.tareas.find(x => !S.tareas.some(y => y.id === x.id)); return iniciar(S2, nueva ? nueva.id : id, { desde }); } }
  const t0 = S.tareas.find(x => x.id === id); if (!t0) return S; const now = ref; let S1 = S;
  S1 = pausarEnCurso(S1, t0.ops, id, ref < ahora ? ref : undefined);   // una persona, una tarea a la vez (la app avisa antes de llegar acá)
  const t = S1.tareas.find(x => x.id === id); const ini = t.ops.length ? normStart(S1, now, t.turno, t.ops) : t.inicio;
  S1 = { ...S1, tareas: S1.tareas.map(x => x.id === id ? { ...x, estado: 'en proceso', pausada: false, proximo: null, finReal: null, sinFecha: false, inicio: !x.inicio || x.inicio > now || esPend(x) ? ini : x.inicio, crono: { acum: x.crono ? Number(x.crono.acum) || 0 : Number(x.hhReal) || 0, desde: now } } : x) };
  return t.ops.length ? reflow(S1, id) : S1;
}
// real = se finaliza en el momento (desde el taller): el fin real es ahora y la barra pasa a mostrar lo que duró
export function finalizar(S, id, hh, real = false) { const h = r2(Math.max(0, Number(hh) || 0)); const now = nowDT(); return { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, estado: 'terminada', avance: 100, proximo: null, hhReal: h, finReal: now, realFin: !!(real && x.inicio && x.inicio < now), crono: { acum: h, desde: null }, sinFecha: false } : x) }; }
// Finalizada sin día ni hora puntual (datos migrados de una planilla): queda finalizada y suma sus horas reales al proyecto,
// pero no tiene fin real, no corre ni adelanta lo que viene detrás y no entra al promedio de Tiempos.
export function finalizarSinFecha(S, id, hh) { const h = r2(Math.max(0, Number(hh) || 0));
  return { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, estado: 'terminada', avance: 100, proximo: null, hhReal: h, finReal: null, realFin: false, crono: { acum: h, desde: null }, pausada: false, empuje: null, tercerizada: false, sinFecha: true } : x) }; }
export function setEstado(S, id, e) {
  const t = S.tareas.find(x => x.id === id); if (!t) return S;
  if (e === 'proximo') return setProximo(esPend(t) ? S : setEstado(S, id, 'pendiente'), id, true);
  if (e === 'pendiente' && esPend(t)) return esProximo(t) ? setProximo(S, id, false) : S;
  if (t.estado === e) return S;
  if (e === 'en proceso') return iniciar(S, id);
  if (e === 'sinfecha') { const l = llevado(S, t); return finalizarSinFecha(S, id, l > 0 ? l : t.hhReal); }
  if (e === 'terminada') { const l = llevado(S, t); return finalizarYEncadenar(S, id, l > 0 ? l : t.hhReal).S; }
  return { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, estado: 'pendiente', finReal: null, crono: null, pausada: false, tercerizada: false, sinFecha: false } : x) };
}
// ---- Cadena de un operario: cuando una tarea termina antes, las que venían pegadas detrás se adelantan ----
// Solo mueve pendientes que estaban una detrás de la otra (si había un hueco a propósito o una tarea fijada a mano 📌, la cadena se corta).
export function adelantarCola(S, id, finPlan) {
  const t = S.tareas.find(x => x.id === id); if (!t || !t.finReal || !finPlan || t.finReal >= finPlan) return { S, n: 0 };
  const cls = x => x.turno === 'extra' ? 'extra' : 'normal'; let S2 = S, n = 0;
  const viva = x => x.id !== id && x.inicio && x.ops.length && x.estado !== 'terminada' && isLeaf(S2, x.id);
  for (const op of t.ops) {
    let cursor = t.finReal, finAnt = finPlan;
    const cola = S2.tareas.filter(x => viva(x) && x.ops.includes(op) && cls(x) === cls(t) && !solapan(S2, x, t) && x.inicio >= (t.inicio || '')).sort((a, b) => a.inicio < b.inicio ? -1 : 1);
    for (const x0 of cola) {
      const x = S2.tareas.find(y => y.id === x0.id);
      if (!esPend(x) || x.manual || x.inicio > normStart(S2, finAnt, x.turno, x.ops)) break;
      const finViejo = finOf(S2, x); let ni = cursor;
      predsDe(S2, x).forEach(pid => { const pt = S2.tareas.find(y => y.id === pid); const f = pt && pt.estado !== 'terminada' && pt.inicio ? finOf(S2, pt) : finTerc(pt); if (f && f > ni) ni = f; });
      x.ops.filter(o => o !== op).forEach(o => S2.tareas.forEach(y => { if (viva(y) && y.id !== x.id && y.ops.includes(o) && choque(y.turno, x.turno) && !solapan(S2, y, x) && y.inicio < x.inicio) { const f = finOf(S2, y); if (f > ni) ni = f; } }));   // los otros operarios de la tarea también tienen que estar libres
      ni = normStart(S2, ni, x.turno, x.ops);
      if (ni >= x.inicio) break;
      S2 = { ...S2, tareas: S2.tareas.map(y => y.id === x.id ? { ...y, inicio: ni, empuje: y.empuje === ni ? null : (y.empuje || y.inicio) } : y) }; n++;
      cursor = finOf(S2, S2.tareas.find(y => y.id === x.id)); finAnt = finViejo;
    }
  }
  return { S: S2, n };
}
// Después de cerrar una tarea: si terminó más tarde, corre lo que viene; si terminó antes (y está activado), adelanta la cadena
export function trasCerrar(S, S0, id, finPlan) {
  const t = S.tareas.find(x => x.id === id); if (!t || !finPlan || !t.realFin || !t.finReal) return { S, n: 0, dir: 0 };
  let S2 = S, dir = 0;
  if (t.finReal > finPlan) { S2 = reflow(S, id); dir = 1; }
  else if (t.finReal < finPlan && (S.cfg || {}).adelantarCola !== false) { S2 = adelantarCola(S, id, finPlan).S; dir = -1; }
  const antes = {}; S0.tareas.forEach(x => { antes[x.id] = x.inicio; });
  const n = S2.tareas.filter(x => x.id !== id && antes[x.id] !== undefined && antes[x.id] !== x.inicio).length;
  return { S: S2, n, dir: n ? dir : 0 };
}
// Finalizar y que la cadena siga. vivo = desde el Taller (se cierra en el momento).
// Desde la tabla o el editor solo se toma "ahora" como fin real si es antes de lo planificado: si es después,
// puede ser que la estén marcando tarde, y entonces la barra sigue con lo planificado (el fin real se carga en el editor).
export function finalizarYEncadenar(S, id, hh, vivo = false) {
  const t = S.tareas.find(x => x.id === id); if (!t) return { S, n: 0, dir: 0 };
  const finPlan = t.inicio && isLeaf(S, id) && t.estado !== 'terminada' ? finOf(S, t) : null;
  const real = vivo || (!!finPlan && nowDT() < finPlan);
  return trasCerrar(finalizar(S, id, hh, real), S, id, finPlan);
}
// ---- Con quién se pisa una tarea: mismo operario y turno, en el horario que ocupa ----
export function pisadasDe(S, t) {
  if (!t || !t.inicio || !t.ops.length || t.estado === 'terminada') return [];
  const fin = addWork(S, t.inicio, calDur(t), t.turno, t.ops).end; if (!fin) return [];
  const out = [];
  S.tareas.forEach(x => { if (x.id === t.id || !x.inicio || x.estado === 'terminada' || deTerminado(S, x) || !isLeaf(S, x.id) || !choque(x.turno, t.turno) || solapan(S, x, t)) return;
    const op = t.ops.find(o => x.ops.includes(o)); if (!op) return;
    const fx = finOf(S, x); if (x.inicio < fin && fx > t.inicio) out.push({ op, tarea: x, fin: fx }); });
  return out.sort((a, b) => a.fin < b.fin ? 1 : -1);
}
// Primer horario desde el inicio pedido en el que la tarea entra entera sin pisar a nadie
export function primerHueco(S, t) {
  let cur = t.inicio, g = 0;
  while (g++ < 60) { const p = pisadasDe(S, { ...t, inicio: cur }); if (!p.length) return cur;
    const f = p.reduce((a, x) => x.fin > a ? x.fin : a, cur); const ni = normStart(S, f, t.turno, t.ops); if (ni <= cur) return cur; cur = ni; }
  return cur;
}
// ---- Orden manual de las filas (▲▼ en la tabla, arrastrar en el Gantt) ----
export function ordenarHermanos(S, ids) { const pos = {}; ids.forEach((x, k) => { pos[x] = (k + 1) * 10; });
  return { ...S, tareas: S.tareas.map(x => pos[x.id] !== undefined && x.pos !== pos[x.id] ? { ...x, pos: pos[x.id] } : x) }; }
// ---- Agrupar arrastrando en el Gantt: pasar una tarea a otro padre (o al primer nivel) ----
// Solo dentro del mismo proyecto; las partes de una pieza partida se quedan con su pieza; no se puede meter una tarea dentro de sus propias hijas.
export function puedeMoverA(S, id, padreId) {
  const t = S.tareas.find(x => x.id === id); if (!t) return false;
  if ((t.parentId || null) === (padreId || null)) return true;   // mismo padre: solo cambia el orden
  if (t.parte) return false;
  if (!padreId) return true;
  const p = S.tareas.find(x => x.id === padreId); if (!p || p.id === id) return false;
  if (p.tipo !== t.tipo || p.proyId !== t.proyId || p.parte || p.partes) return false;
  return !descendants(S, id).includes(padreId);
}
// ids = orden final de los hijos del nuevo padre, con la tarea incluida
export function moverTarea(S, id, padreId, ids) {
  if (!puedeMoverA(S, id, padreId || null)) return S;
  const t = S.tareas.find(x => x.id === id);
  const S2 = (t.parentId || null) === (padreId || null) ? S : { ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, parentId: padreId || null } : x) };
  return ordenarHermanos(S2, ids); }
// ---- Juntar tareas: adelanta las pendientes para cerrar huecos, sin pasar por delante de lo que esperan ----
export function compactar(S, op) {
  const now = nowDT(); const cls = t => t.turno === 'extra' ? 'extra' : 'normal';
  const viva = (St, t) => t.inicio && t.ops.length && t.estado !== 'terminada' && isLeaf(St, t.id);
  const orden = S.tareas.filter(t => viva(S, t)).sort((a, b) => a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : 0); const pos = {}; orden.forEach((t, i) => { pos[t.id] = i; });
  let S2 = S, n = 0;
  orden.forEach(t0 => {
    if ((op && !t0.ops.includes(op)) || !esPend(t0)) return;
    const t = S2.tareas.find(x => x.id === t0.id); if (t.inicio <= now) return;
    let ni = now;
    S2.tareas.forEach(x => { if (x.id === t.id || pos[x.id] == null || pos[x.id] > pos[t.id] || cls(x) !== cls(t) || !x.ops.some(o => t.ops.includes(o)) || solapan(S2, x, t)) return; const f = finOf(S2, x); if (f > ni) ni = f; });
    predsDe(S2, t).forEach(pid => { const pt = S2.tareas.find(x => x.id === pid); const f = pt && pt.estado !== 'terminada' && pt.inicio ? finOf(S2, pt) : finTerc(pt); if (f && f > ni) ni = f; });
    ni = normStart(S2, ni, t.turno, t.ops);
    if (ni >= t.inicio || !addWork(S2, ni, Math.min(0.1, calDur(t) || 0.1), t.turno, t.ops).ok) return;
    const marca = t.empuje === ni ? null : (t.empuje || t.inicio);
    S2 = { ...S2, tareas: S2.tareas.map(x => x.id === t.id ? { ...x, inicio: ni, empuje: marca } : x) }; n++;
  });
  return { S: S2, n };
}

// ---- Códigos TPFR / TPFD: los 3 primeros números indican la operación ----
export function codOp(S, nombre) {
  const m = /TPF[RD]\s*[-_. ]?\s*(\d{3})/i.exec(nombre || ''); if (!m) return null;
  const c = (S.codigos || []).find(x => String(x.num).trim() === m[1]);
  return { num: m[1], operacionId: c ? c.operacionId : null };
}
// clave para reconocer la misma pieza en otras órdenes: el código completo, o el nombre si no tiene código
// también reconoce los códigos TPF-XXXX-0000 (TPF-AMCL, TPF-FP, TPF-PF…), que van a la sub-pestaña "Otros"
export const claveCod = nombre => { const m = /TPF(?:[RD]|-[A-Z]{2,})[\w\-./]*/i.exec(nombre || ''); return m ? m[0].toUpperCase().replace(/\.SLDPRT$/, '').replace(/[-./]+$/, '') : (nombre || '').replace(/\s*\((?:parte \d+|corte)\)\s*$/i, '').trim().toLowerCase(); };
// Hacer seguidas las piezas iguales (09/12): al poner una pieza "en proceso" o "próximo a realizar", busca el mismo código pendiente en otro lugar
// (Repuestos: otras OV/OC; Proyectos, Post Venta y Taller: otros equipos o proyectos) para recomendar fabricarlas una detrás de la otra.
export function seguidasDe(S, t) {
  if (!t || (t.tipo !== 'rep' && t.tipo !== 'proy') || t.estado === 'terminada') return null;
  const k = claveCod(t.nombre); if (!k) return null;
  const byId = {}; S.tareas.forEach(x => { byId[x.id] = x; });
  const raiz = x => { let a = x, g = 0; while (a.parentId && byId[a.parentId] && g++ < 30) a = byId[a.parentId]; return a; };
  const hijas = {}; S.tareas.forEach(x => { if (x.parentId) hijas[x.parentId] = (hijas[x.parentId] || 0) + 1; });
  const mi = raiz(t), base = t.parte && t.parentId && byId[t.parentId] ? byId[t.parentId] : t;
  const otras = S.tareas.filter(o => {
    if (o.id === t.id || o.tipo !== t.tipo || o.tercerizada || o.parte || o.agrupa || o.estado === 'terminada' || !(o.estado === 'pendiente' || o.estado === 'proximo')) return false;
    if (hijas[o.id] && !o.partes) return false;            // solo piezas con trabajo propio (o partidas), no ensamblajes con hijas
    if (claveCod(o.nombre) !== k || o.id === base.id) return false;
    return t.tipo === 'rep' ? raiz(o).id !== mi.id : o.parentId !== base.parentId || o.proyId !== base.proyId; });
  if (!otras.length) return null;
  const mult = x => { let m = 1, a = x.parentId && byId[x.parentId], g = 0; while (a && g++ < 30) { m *= Math.max(1, Number(a.cant) || 1); a = a.parentId && byId[a.parentId]; } return m; };   // cantidad total: la de la pieza por la de sus padres
  const cantDe = x => x.tipo === 'rep' ? restanDe(x) : Math.max(1, Number(x.cant) || 1) * mult(x);
  const empezada = x => x.estado === 'en proceso' || Number(x.hhReal) > 0 || Number(x.avance) > 0 || (!!x.partes && S.tareas.some(y => y.parentId === x.id && y.parte && y.estado === 'terminada'));
  const lugar = o => { const r = raiz(o); if (o.tipo === 'rep') return `${r.orden || 'sin OV/OC'}${r.cliente ? ' · ' + r.cliente : ''}`;
    const pr = (S.proyectos || []).find(x => x.id === o.proyId), pa = o.parentId && byId[o.parentId]; return `${pr ? pr.nombre : 'Proyecto'}${pa ? ' › ' + nomBase(pa.nombre) : ''}`; };
  const lista = otras.map(o => ({ id: o.id, lugar: lugar(o), cant: cantDe(o), prox: esProximo(o), emp: empezada(o) })).sort((a, b) => (b.emp - a.emp));   // las ya empezadas primero
  return { k, nombre: nomBase(t.nombre), cant: cantDe(base), otras: lista, total: lista.reduce((a, x) => a + x.cant, 0) + cantDe(base), rep: t.tipo === 'rep' };
}
// Seguir con… (17/12): al finalizar una tarea, por cada operario que la hacía: su próxima tarea programada (la de inicio más temprano)
// o, si no tiene ninguna, sugerencias de tareas SIN operario de su operación principal (nivel 1), después de la secundaria (nivel 2) y de la terciaria (nivel 3),
// separadas en Repuestos / Proyectos / Post Venta / Taller. Quedan afuera: grupos, tercerizadas, frenadas, de proyectos terminados
// y las que esperan a otra pieza sin terminar.
export const CLASES_SIG = [['rep', 'Repuestos'], ['proy', 'Proyectos'], ['pv', 'Post Venta'], ['tl', 'Taller']];
export function siguienteDe(S, tId) {
  const t = S.tareas.find(x => x.id === tId); if (!t || t.estado !== 'terminada' || !(t.ops || []).length) return null;
  const byId = {}; S.tareas.forEach(x => { byId[x.id] = x; });
  const raiz = x => { let a = x, g = 0; while (a.parentId && byId[a.parentId] && g++ < 30) a = byId[a.parentId]; return a; };
  const claseDe = x => x.tipo === 'rep' ? 'rep' : claseP((S.proyectos || []).find(p => p.id === x.proyId) || (x.tipo === 'pv' ? { pv: 1 } : x.tipo === 'tl' ? { tl: 1 } : null));
  const lugar = x => { if (x.tipo === 'rep') { const r = raiz(x); return `${r.orden || 'sin OV/OC'}${r.cliente ? ' · ' + r.cliente : ''}`; }
    const pr = (S.proyectos || []).find(p => p.id === x.proyId), pa = x.parentId && byId[x.parentId], pa2 = pa && pa.partes && pa.parentId && byId[pa.parentId];
    return `${pr ? pr.nombre : 'Sin proyecto'}${pa2 ? ' › ' + nomBase(pa2.nombre) : pa && !pa.partes ? ' › ' + nomBase(pa.nombre) : ''}`; };
  const libre = x => x.estado !== 'terminada' && !x.tercerizada && !x.frenada && !x.agrupa && isLeaf(S, x.id) && !deTerminado(S, x)
    && predsDe(S, x).every(p => { const pt = byId[p]; return !pt || pt.estado === 'terminada' || pt.tercerizada; });
  const mult = x => { let m = 1, a = x.parentId && byId[x.parentId], g = 0; while (a && g++ < 30) { if (!a.partes) m *= Math.max(1, Number(a.cant) || 1); a = a.parentId && byId[a.parentId]; } return m; };
  const cantDe = x => { const b = x.parte && x.parentId && byId[x.parentId] ? byId[x.parentId] : x; return x.tipo === 'rep' ? restanDe(b) : Math.max(1, Number(b.cant) || 1) * mult(b); };
  // grupo de la sugerencia (17/12): en Repuestos el producto armado de la OV/OC (su pieza de arriba); en los demás, el proyecto o caso.
  // «dentro»: dónde está la pieza adentro del grupo (su padre, sin repetir el nombre del grupo).
  // Un repuesto que es una pieza sola (la OV/OC no tiene producto armado arriba) va al grupo «Piezas sueltas».
  const sinCod = n => nomBase(n).replace(/^TPF(?:[RD]|-[A-Z]{2,})[\w\-./]*\s*/i, '') || nomBase(n);
  const ovDe = r => `${r.orden || 'sin OV/OC'}${r.cliente ? ' · ' + r.cliente : ''}`;
  const suelta = x => { const r = raiz(x); return r.id === x.id || (!!r.partes && x.parentId === r.id); };
  const grupoDe = x => { if (x.tipo === 'rep') { const r = raiz(x); return suelta(x) ? { gk: '_sueltas', gnom: 'Piezas sueltas (sin producto armado)', gsub: '' } : { gk: r.id, gnom: nomBase(r.nombre), gsub: ovDe(r) }; }
    const pr = (S.proyectos || []).find(p => p.id === x.proyId); return { gk: x.proyId || '?', gnom: pr ? pr.nombre : 'Sin proyecto', gsub: '' }; };
  const dentroDe = x => { if (x.tipo === 'rep' && suelta(x)) return ovDe(raiz(x));
    let pa = x.parentId && byId[x.parentId]; if (pa && pa.partes) pa = pa.parentId && byId[pa.parentId]; return pa && (x.tipo !== 'rep' || pa.parentId) ? 'en ' + nomBase(pa.nombre) : ''; };
  // texto corto del lugar, para la lista de piezas repetidas
  const cortoDe = x => { if (x.tipo === 'rep') { const r = raiz(x); return suelta(x) ? ovDe(r) : `${r.orden || 'sin OV/OC'} · ${sinCod(r.nombre)}`; }
    const pr = (S.proyectos || []).find(p => p.id === x.proyId), d = dentroDe(x); return `${pr ? pr.nombre : 'Sin proyecto'}${d ? ' › ' + d.replace(/^en /, '') : ''}`; };
  const item = x => ({ id: x.id, nombre: nomBase(x.nombre), lugar: lugar(x), clase: claseDe(x), inicio: x.inicio || null, hh: Number(x.hh) || 0, prox: esProximo(x), estado: x.estado, operacionId: x.operacionId || null,
    k: claveCod(x.nombre), cant: cantDe(x), dentro: dentroDe(x), corto: cortoDe(x), ...grupoDe(x) });
  const ord = (a, b) => (b.prox - a.prox) || ((a.inicio || '9') < (b.inicio || '9') ? -1 : (a.inicio || '9') > (b.inicio || '9') ? 1 : 0);
  const agrupar = l => { const G = new Map(); l.forEach(it => { if (!G.has(it.gk)) G.set(it.gk, { k: it.gk, nom: it.gnom, sub: it.gsub, l: [] }); G.get(it.gk).l.push(it); });
    return [...G.values()].map(g => ({ ...g, l: g.l.sort(ord) })).sort((a, b) => ((a.k === '_sueltas') - (b.k === '_sueltas')) || ord(a.l[0], b.l[0]) || a.nom.localeCompare(b.nom, 'es', { numeric: true })); };
  // la misma pieza (mismo código) pendiente en 2 o más lugares de este nivel: se sugiere hacerlas todas, una detrás de la otra
  const repetidas = l => { const G = new Map(); l.forEach(it => { if (!it.k) return; if (!G.has(it.k)) G.set(it.k, []); G.get(it.k).push(it); });
    return [...G.values()].filter(g => g.length > 1).map(g => { g.sort(ord); return { k: g[0].k, nombre: g[0].nombre, total: g.reduce((a, x) => a + x.cant, 0), hh: g.reduce((a, x) => a + x.hh, 0), l: g }; })
      .sort((a, b) => ord(a.l[0], b.l[0])); };
  const res = t.ops.map(op => {
    const o = (S.operarios || []).find(x => x.id === op); if (!o) return null;
    const mias = S.tareas.filter(x => x.id !== t.id && (x.ops || []).includes(op) && x.estado !== 'terminada' && !x.tercerizada && !x.agrupa && isLeaf(S, x.id) && !deTerminado(S, x));
    if (mias.some(x => corriendo(x))) return null;   // ya tiene otra corriendo: no hace falta decirle nada
    const prox = mias.filter(x => !x.frenada).sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : (a.inicio || '9') > (b.inicio || '9') ? 1 : 0);
    if (prox.length) return { op, nombre: o.nombre, sigue: item(prox[0]), luego: prox.slice(1, 3).map(item), sug: null };
    const sinOp = S.tareas.filter(x => !(x.ops || []).length && esPend(x) && x.operacionId && libre(x));
    const sug = opsDeOp(o).map(opId => {
      const todas = sinOp.filter(x => x.operacionId === opId).map(item), rep = repetidas(todas), veces = {}; rep.forEach(r => { veces[r.k] = r.l.length; });
      todas.forEach(it => { it.veces = veces[it.k] || 0; });
      return { nivel: nivelOp(o, opId), operacionId: opId, rep,
        clases: CLASES_SIG.map(([k, nom]) => { const l = todas.filter(x => x.clase === k).sort(ord); return { k, nom, n: l.length, l, grupos: agrupar(l) }; }).filter(c => c.l.length) }; }).filter(Boolean);
    return { op, nombre: o.nombre, sigue: null, luego: [], sug, sinOps: !opsDeOp(o).length };
  }).filter(Boolean);
  return res.length ? { tId: t.id, tNombre: nomBase(t.nombre), fin: t.finReal || null, ops: res } : null;
}
// Empezar la tarea elegida en el cartel «Seguir con…»: la asigna al operario si no tenía a nadie y la pone en proceso
// desde el fin de la que terminó (si fue antes de ahora).
export function seguirCon(S, id, op, desde) {
  const t = S.tareas.find(x => x.id === id); if (!t || t.estado === 'terminada') return S;
  let S1 = (t.ops || []).length ? S : patchTask(S, id, { ops: [op] });
  return iniciar(S1, id, desde ? { desde } : {});
}
// «Empezar todas» (17/12): la misma pieza en varios lugares. Empieza la primera y le asigna las demás al mismo operario,
// en fila detrás de ella (primer hueco libre). Las que ya tienen operario o ya no están pendientes se saltean.
export function seguirConTodas(S, ids, op, desde) {
  const vivas = ids.filter(id => { const t = S.tareas.find(x => x.id === id); return t && t.estado !== 'terminada'; });
  if (!vivas.length) return S;
  let S2 = seguirCon(S, vivas[0], op, desde);
  vivas.slice(1).forEach(id => { const t = S2.tareas.find(x => x.id === id); if (t && esPend(t) && !(t.ops || []).length) S2 = assignTo(S2, id, op); });
  return S2;
}
// serie del código (TPFR, TPFD u Otros) y número único de pieza: los últimos dígitos de TPFR-111-222-333-4444
export const serieCod = k => { const m = /^TPF([RD])/i.exec(k || ''); return m ? 'TPF' + m[1].toUpperCase() : /^TPF-/i.test(k || '') ? 'Otros' : ''; };
// número correlativo único: el último grupo de números pegado al TPFR / TPFD (TPFR-111-222-3333 → 3333); lo que venga después (-B2, rev 3…) no cuenta
export const numPieza = k => { const se = serieCod(k); if (!se) return null; const m = se === 'Otros' ? /(\d+)\D*$/.exec(k) : /^TPF[RD]((?:[-./ ]*\d+)+)/i.exec(k); if (!m) return null; const g = m[1].match(/\d+/g); return Number(g[g.length - 1]); };
// tiempo estándar de una pieza: promedio de horas reales por unidad de las veces que se fabricó (sin las descartadas)
// Si la pieza es de una familia de tiempo, el estándar es el de la familia (todas sus piezas juntas); "propio" es el de la pieza sola, para comparar.
export function historial(S, nombre) {
  const k = claveCod(nombre); if (!k) return null;
  const fam = familiaDe(S, k), ks = new Set(fam ? codsFamilia(S, fam.id) : [k]); ks.add(k);
  if (porUnion(fam)) {   // familia por unión (25/11): estándar = horas por unión de la familia × uniones de esta pieza
    const fu = famUnion(S, fam), un = unionesDe(S, k); if (!fu || !(un > 0)) return null;
    const lp = fu.l.filter(f => f.k === k);
    return { n: fu.n, porUnidad: fu.porUnion * un, porUnion: fu.porUnion, uniones: un, base: fu.base, basePeso: fu.basePeso, sinUn: fu.sinUn, operacionId: fu.operacionId, fam, nPiezas: fu.nPiezas, nPropio: lp.length,
      propio: lp.length ? lp.reduce((a, f) => a + f.hu, 0) / lp.length : null };
  }
  const l = fabricaciones(S).filter(f => ks.has(f.k) && !f.fuera && !f.sinF);
  if (!l.length) return null;
  const pu = l.reduce((a, f) => a + f.hu, 0) / l.length, lp = l.filter(f => f.k === k);
  const cnt = {}; l.forEach(f => { if (f.operacionId) cnt[f.operacionId] = (cnt[f.operacionId] || 0) + 1; });
  return { n: l.length, porUnidad: pu, operacionId: Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || null,
    ...(fam ? { fam, nPiezas: new Set(l.map(f => f.k)).size, nPropio: lp.length, propio: lp.length ? lp.reduce((a, f) => a + f.hu, 0) / lp.length : null } : {}) };
}

// ===== Tiempos y costos =====
// Cada vez que se fabricó una pieza: tareas finalizadas con horas reales. Si la tarea se partió en partes, cuenta la pieza entera (suma de las partes).
// 03/12: pieza finalizada "sin fecha" sin HH reales (por ejemplo corte láser, que siempre se estima): se costea con sus horas-hombre planificadas como estimación
const hhEst = t => !!t && t.sinFecha && t.estado === 'terminada' && !t.tercerizada && !t.sinHacer && !(Number(t.hhReal) > 0) && Number(t.hh) > 0;   // sinHacer (11/12): cerrada desde "Tareas por revisar" sin haberse fabricado: no se costea
// Horas reales por proceso de una pieza hecha en partes (11/12): las partes de la misma operación se suman (por ejemplo las que salen de una pausa); el corte va aparte.
const procsPartes = ps => { const g = [];
  ps.forEach(p => { const h = Number(p.hhReal) || 0; if (!(h > 0)) return; const k = p.corte ? 'corte' : 'op:' + (p.operacionId || ''); let x = g.find(y => y.k === k); if (!x) { x = { k, hh: 0, ops: [], opId: p.operacionId || '' }; g.push(x); }
    x.hh += h; (p.ops || []).forEach(o => { if (!x.ops.includes(o)) x.ops.push(o); });
    if (!p.corte) { const c = claveProc(p.procNom); x.det = x.det || []; let d = x.det.find(y => y.c === c); if (!d) { d = { c, nom: limpiaProc(p.procNom), hh: 0, ops: [] }; x.det.push(d); }   // 22/12: horas de cada proceso con nombre dentro de la operación
      d.hh += h; (p.ops || []).forEach(o => { if (!d.ops.includes(o)) d.ops.push(o); }); } });
  g.forEach(x => { x.hh = r2(x.hh); (x.det || []).forEach(d => { d.hh = r2(d.hh); }); }); return g; };
const _fab = new WeakMap();
export function fabricaciones(S) {
  let c0 = _fab.get(S.tareas); if (c0 && c0.h === S.historico) return c0.l;
  let c;
  const hijos = {}; S.tareas.forEach(t => { if (t.parentId) (hijos[t.parentId] = hijos[t.parentId] || []).push(t); });
  c = [];
  // trabajo propio de una pieza hija: las horas reales (o la suma de sus partes si se hizo en partes)
  const hhProp = t => { const ps = t.partes ? (hijos[t.id] || []).filter(x => x.parte) : null; return ps && ps.length ? ps.reduce((a, x) => a + (Number(x.hhReal) || 0), 0) : Number(t.hhReal) || (hhEst(t) ? Number(t.hh) : 0); };
  const desglose = (t, nivel, out) => (hijos[t.id] || []).filter(x => !x.parte).forEach(x => {
    const h = hhProp(x), hoja = !(hijos[x.id] || []).some(y => !y.parte);
    const ex = x.tercerizada ? 0 : Number(x.hhExtra) || 0;   // horas adicionales de la hija (26/11): también cuentan en su costo
    if (h > 0 || ex > 0 || x.tercerizada || (hoja && !x.agrupa)) out.push({ id: x.id, k: claveCod(x.nombre), nombre: x.nombre.replace(/\s*\(parte \d+\)\s*$/i, ''), nivel, cant: Math.max(1, Number(x.cant) || 1), est: hhEst(x), hh: x.tercerizada ? 0 : h, hhExtra: ex,
      operacionId: x.operacionId, material: x.material || '', peso: x.peso, terc: !!x.tercerizada, estado: x.estado });
    desglose(x, nivel + 1, out); });
  S.tareas.forEach(t => {
    if (t.parte || t.sva) return;   // sva (23/12): tareas sin valor agregado (orden y limpieza…): no son piezas, no entran a Tiempos y Costos
    const ps = t.partes ? (hijos[t.id] || []).filter(x => x.parte) : null;
    if (ps && ps.length) {   // pieza hecha en partes
      const ensP = (hijos[t.id] || []).some(x => !x.parte);   // 02/12: ensamblaje con procesos propios (sus partes) además de sus hijas
      // 03/12: un ensamblaje de primer nivel con procesos propios ya hechos también se registra (antes se salteaba)
      if (!ps.every(x => x.estado === 'terminada')) return;
      const hh = ps.reduce((a, x) => a + (Number(x.hhReal) || 0), 0); if (!(hh > 0)) return;
      const fin = ps.map(x => x.finReal || x.inicio || '').sort().pop();
      const hc = ps.filter(x => x.corte).reduce((a, x) => a + (Number(x.hhReal) || 0), 0);   // de esas horas, las del corte de material (24/11)
      const rP = { ...regFab(t, hh, fin, [...new Set(ps.flatMap(x => x.ops || []))]), ...(hc > 0 ? { hc } : {}), procs: procsPartes(ps) };   // 11/12: horas reales por proceso (Torno, Centro…)
      if (ensP) { const out = []; desglose(t, 1, out); rP.ens = true; rP.desg = out; }   // el costo suma el de todas sus hijas
      c.push(rP);
      return;
    }
    // ensamblaje (por ejemplo una pieza soldada): pieza con trabajo propio que tiene piezas hijas; su costo suma el de todas sus hijas
    const ens = !!t.parentId && !t.agrupa && !t.partes && (hijos[t.id] || []).some(x => !x.parte);
    const stk = !!t.stock && !t.parentId;   // pieza de stock (26/11): costea sus horas manuales, sin horas reales ni fecha puntual, y no entra al promedio de Tiempos
    if (t.estado !== 'terminada' || t.tercerizada || !(Number(t.hhReal) > 0 || (stk && Number(t.hhExtra) > 0) || hhEst(t)) || (hijos[t.id] && !ens)) return;   // las tercerizadas no se fabricaron en planta: no entran al promedio ni al costo
    const r = regFab(t, Number(t.hhReal) || (hhEst(t) ? Number(t.hh) : 0), t.finReal || t.inicio || t.creada, t.ops || []); if (stk) r.stock = true; if (t.sinFecha && !stk) r.sinF = true; if (hhEst(t)) r.est = true; if (r.hh > 0) r.procs = [{ k: 'op:' + (t.operacionId || ''), hh: r.hh, ops: t.ops || [], ...(t.procNom ? { opId: t.operacionId || '', det: [{ c: claveProc(t.procNom), nom: limpiaProc(t.procNom), hh: r.hh, ops: t.ops || [] }] } : {}) }];   // 03/12: finalizada sin fecha (horas estimadas, ej. corte láser): se ve y se costea, pero no entra a ningún promedio
    if (ens) { const out = []; desglose(t, 1, out); r.ens = true; r.desg = out; }
    c.push(r);
  });
  // historial importado de la planilla de tiempos: cuenta en el promedio igual que una tarea finalizada
  (S.historico || []).forEach(h => { const hh = Number(h.hh) || 0; if (!(hh > 0)) return; const cant = Math.max(1, Number(h.cant) || 1);
    c.push({ id: h.id, k: claveCod(h.nombre), nombre: h.nombre, tipo: 'hist', hist: true, fila: h.fila, operacionId: h.operacionId || '', cant, hh, hu: hh / cant, plan: 0, fecha: h.fecha || '',
      ops: [], opsTxt: h.opsTxt || '', material: h.material || '', peso: h.peso, hhCat: h.hhCat || null, det: h.det || '', obs: h.obs || '', fuera: !!h.tiempoFuera,
      procs: h.hhCat && Object.keys(h.hhCat).length ? Object.entries(h.hhCat).filter(([, v]) => Number(v) > 0).map(([id, v]) => ({ k: 'cat:' + id, hh: Number(v), ops: [] })) : [{ k: 'op:' + (h.operacionId || ''), hh, ops: [] }] }); });
  _fab.set(S.tareas, { h: S.historico, l: c }); return c;
}
// Piezas finalizadas que NO entran a Tiempos y Costos, con el motivo (03/12): sirve para entender por qué una pieza no aparece.
// Espeja las condiciones de fabricaciones(); los grupos y ensamblajes de primer nivel sin trabajo propio no se listan (solo suman a sus hijas).
export function noEntran(S) {
  const hijos = {}; S.tareas.forEach(t => { if (t.parentId) (hijos[t.parentId] = hijos[t.parentId] || []).push(t); });
  const entran = new Set(fabricaciones(S).map(f => f.id)), out = [];
  S.tareas.forEach(t => {
    if (t.parte || t.sva || t.estado !== 'terminada' || entran.has(t.id)) return;
    const hs = hijos[t.id] || [], ps = t.partes ? hs.filter(x => x.parte) : [], hijasReales = hs.some(x => !x.parte);
    if (!ps.length && hijasReales && (!t.parentId || t.agrupa)) return;   // grupo o ensamblaje de primer nivel: no tiene trabajo propio
    const M = [];
    if (t.tercerizada) M.push('está marcada como tercerizada (no se fabricó en planta)');
    if (ps.length && !ps.every(x => x.estado === 'terminada')) M.push('es una pieza partida y alguna de sus partes no está finalizada');
    else if (ps.length && !(ps.reduce((a, x) => a + (Number(x.hhReal) || 0), 0) > 0)) M.push('es una pieza partida y sus partes no tienen HH reales cargadas');
    if (!ps.length && !(Number(t.hhReal) > 0) && !hhEst(t)) M.push('no tiene HH reales cargadas');
    if (!M.length && hs.length && !(t.parentId && !t.agrupa && !t.partes && hijasReales)) M.push('tiene partes u hojas propias pero no está marcada como pieza partida');
    const motivo = M.length ? M.join(' y ') : 'no cumple las condiciones de una fabricación';
    out.push({ id: t.id, nombre: nomBase(t.nombre), k: claveCod(t.nombre), serie: serieCod(claveCod(t.nombre)), motivo });
  });
  return out.sort((a, b) => a.k.localeCompare(b.k));
}
const regFab = (t, hh, fecha, ops) => { const cant = unidadesDe(t);
  return { id: t.id, k: claveCod(t.nombre), nombre: t.nombre.replace(/\s*\(parte \d+\)\s*$/i, ''), tipo: t.tipo, proyId: t.proyId, parentId: t.parentId, orden: t.orden, cliente: t.cliente,
    operacionId: t.operacionId, cant, hh, hu: hh / cant, plan: Number(t.hh) || 0, fecha: (fecha || '').slice(0, 10), ops, material: t.material || '', peso: t.peso, fuera: !!t.tiempoFuera, hhExtra: Number(t.hhExtra) || 0 }; };

// ---- Costos en USD ----
// Tarifas de mano de obra por categoría (Mecanizado, Corte Láser, Armado y Soldado, Ensamble): cada operación se asocia a una tarifa
export const tarifaDe = (S, id) => (S.tarifas || []).find(x => x.id === id) || null;
const vhDe = x => x && Number(x.valor) > 0 ? { valor: Number(x.valor), fecha: x.fecha || '', nombre: x.nombre, id: x.id } : null;
// valor hora de la operación de la pieza (la cargada o la que sale del código)
export function valorHora(S, nombre, operacionId) {
  const op = operacionId || (codOp(S, nombre) || {}).operacionId; const o = op && (S.operaciones || []).find(x => x.id === op);
  return vhDe(o && tarifaDe(S, o.tarifaId));
}
export const materialDe = (S, id) => (S.materiales || []).find(m => m.id === id) || null;
// Ficha de la pieza: material y peso por unidad, cargados una sola vez por código (S.fichas[código]).
// Todas sus fabricaciones y cotizaciones los heredan; si una tiene su propio material o peso total, ese manda.
// Familias de tiempo (24/11): piezas que se fabrican igual y llevan el mismo tiempo (por ejemplo el eje motor de una cinta de 400 y el de 500 mm).
// S.familias = [{ id, nombre, ficha: { stockId, chapa, noMat, material, corteU } }]; cada pieza dice a qué familia va en su ficha (S.fichas[código].familia).
// El tiempo estándar es el promedio por unidad de todas las fabricaciones de la familia. La ficha de la pieza hereda el material de la familia
// mientras no tenga material propio (ítem de StockApp, chapa o "no consume"); el largo y el peso son siempre de cada pieza.
export const fichaPropia = (S, k) => (S.fichas || {})[k] || null;
export const familiaDe = (S, k) => { const f = fichaPropia(S, k), id = f && f.familia; return id ? (S.familias || []).find(x => x.id === id) || null : null; };
export const codsFamilia = (S, id) => Object.keys(S.fichas || {}).filter(k => (S.fichas[k] || {}).familia === id);
export const matPropio = f => !!(f && (f.stockId || f.chapa || f.noMat));
// Familias por unión (25/11): por ejemplo bastidores soldados de distinto largo, donde el tiempo lo marcan las uniones soldadas.
// La familia lleva tipo: 'union'; cada pieza carga sus uniones en la ficha (S.fichas[código].uniones). Todas las uniones de la familia valen lo mismo.
// Horas por unión = promedio, entre las fabricaciones de la familia, de (horas reales por unidad ÷ uniones de esa pieza). En las piezas soldadas con hijas
// las horas son el trabajo propio del padre (el soldado); el corte de las barras queda en las hijas. Las piezas sin uniones cargadas no cuentan.
export const porUnion = fam => !!(fam && fam.tipo === 'union');
export const unionesDe = (S, k) => Number((fichaPropia(S, k) || {}).uniones) || 0;
export const baseUn = fam => Number(fam && fam.base) > 0 ? Number(fam.base) : 0;
export const basePesoDe = fam => Number(fam && fam.basePeso) > 0 ? Number(fam.basePeso) : 3;
export function famUnion(S, fam) {
  if (!porUnion(fam)) return null; const ks = new Set(codsFamilia(S, fam.id));
  const todas = fabricaciones(S).filter(f => ks.has(f.k) && !f.fuera && !f.sinF), l = todas.filter(f => unionesDe(S, f.k) > 0);
  const sinK = [...ks].filter(k => !(unionesDe(S, k) > 0));
  // base medida (25/11): h por unión que cargás en la familia; cuenta como `basePeso` fabricaciones (3 si no se carga) y lo medido la va corrigiendo
  const b = baseUn(fam), w = b ? basePesoDe(fam) : 0, sum = l.reduce((a, f) => a + f.hu / unionesDe(S, f.k), 0), med = l.length ? sum / l.length : null;
  if (!l.length && !b) return { n: 0, porUnion: null, l, sinUn: todas.length, sinK, nPiezas: 0 };
  const cnt = {}; l.forEach(f => { if (f.operacionId) cnt[f.operacionId] = (cnt[f.operacionId] || 0) + 1; });
  return { n: l.length, porUnion: (b * w + sum) / (w + l.length), medido: med, base: b || null, basePeso: w, l, sinUn: todas.length - l.length, sinK,
    nPiezas: new Set(l.map(f => f.k)).size, operacionId: Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0] || null };
}
export function fichaDe(S, k) {
  const f = fichaPropia(S, k), fam = familiaDe(S, k), b = fam && fam.ficha; if (!b) return f;
  const r = { ...f };
  if (!matPropio(f) && (b.stockId || b.chapa || b.noMat)) { ['stockId', 'chapa', 'noMat'].forEach(x => { if (b[x]) r[x] = b[x]; }); r.deFam = true; if (r.corteU == null && b.corteU != null) r.corteU = b.corteU; }
  if (!r.material && b.material) r.material = b.material;
  return r;
}
// Marca de planificación del Gantt (11/12): una pieza está "planificada" cuando tiene horas planificadas (H), material (M: ítem, chapa o
// "no consume"), familia de tiempo (F) y al menos un operario. Un ensamblaje o grupo se evalúa por sus piezas hoja que todavía no terminaron.
// Devuelve null si no hay nada que marcar (finalizada, grupo vacío o ensamblaje con todo terminado).
export function planifDe(S, V, t) {
  const hojas = [], rec = x => { const ch = V.kids[x.id] || []; if (ch.length) ch.forEach(rec); else if (!x.agrupa && x.estado !== 'terminada') hojas.push(x); };
  rec(t); if (!hojas.length) return null;
  const ev = x => { const k = claveCod(x.nombre), f = fichaDe(S, k) || {};
    return { h: Number(x.hh) > 0, m: !!(f.stockId || f.chapa || f.noMat), f: !!familiaDe(S, k), o: (x.ops || []).length > 0 }; };
  const l = hojas.map(ev), todos = c => l.every(x => x[c]), ops = [];
  hojas.forEach(x => (x.ops || []).forEach(id => { if (!ops.includes(id)) ops.push(id); }));
  const r = { h: todos('h'), m: todos('m'), f: todos('f'), o: todos('o'), ops, n: hojas.length, nOk: l.filter(x => x.h && x.m && x.f && x.o).length };
  r.ok = r.h && r.m && r.f && r.o; return r;
}
// Sugerir familia para una pieza sin familia: misma serie, proceso y material del código (TPFD-004-001-…) y descripción parecida, sin contar números ni medidas
const descPalabras = n => new Set(String(n || '').replace(/^TPF[\w\-./]*\s*/i, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .split(/[^a-z0-9ø]+/).filter(w => w && !/\d/.test(w) && !['mm', 'x', 'de', 'del', 'para', 'la', 'el', 'los', 'las', 'con', 'y', 'en', 'a', 'o', 'ø'].includes(w)));
const prefCod = k => { const m = /^(TPF[RD][-_. ]*\d{3}[-_. ]*\d{3})/i.exec(k || ''); return m ? m[1].toUpperCase().replace(/[_. ]/g, '-') : ''; };
export function nombresPiezas(S) {   // código → último nombre conocido (tareas, historial importado y cotizaciones)
  const m = {}; [...(S.historico || []), ...(S.cotizaciones || []), ...(S.cotizaciones || []).flatMap(q => desgPlano(q.desg)), ...S.tareas].forEach(x => { if (x && x.nombre && !x.parte) { const k = claveCod(x.nombre); if (k) m[k] = x.nombre.replace(/\s*\((?:parte \d+|corte)\)\s*$/i, ''); } }); return m;
}
export function sugerirFamilia(S, k, nombre, NOM) {
  if (!k || familiaDe(S, k) || !(S.familias || []).length) return null;
  NOM = NOM || nombresPiezas(S); const w = descPalabras(nombre || NOM[k]), pk = prefCod(k); if (!w.size) return null;
  let best = null;
  (S.familias || []).forEach(fam => codsFamilia(S, fam.id).forEach(c => { if (c === k) return;
    const w2 = descPalabras(NOM[c] || ''), mismo = pk && pk === prefCod(c); if (!w2.size) return;
    const inter = [...w].filter(x => w2.has(x)).length, j = inter / (w.size + w2.size - inter), sc = j + (mismo ? 0.2 : 0);
    if (j >= 0.5 && (mismo || j >= 0.8) && (!best || sc > best.sc)) best = { fam, sc, como: c }; }));
  return best;
}
// ---- Precio del material desde StockApp (24/11) ----
// stk = { items: Map(id → ítem), dolar } (lo arma stkIdx con lo que llega de StockApp). El precio es el `costo` del ítem, por unidad de stock
// (por m, kg, barra o unidad); lo escribe ComprasApp al emitir cada OC, siempre en USD. Si está en $ (cargado a mano en StockApp),
// se pasa a USD con el dólar de la configuración de StockApp; sin dólar, ese ítem queda sin precio.
export function stkIdx(stock) { if (!stock || !stock.items) return null; return { items: new Map(stock.items.map(i => [i.id, i])), dolar: Number(stock.dolar) || 0 }; }
const esARS = m => /^(ars|\$|pesos?)$/i.test(String(m || '').trim());
export function precioIt(it, stk) {
  const c = Number(it && it.costo) || 0; if (!(c > 0)) return null;
  const ci = it.costoInfo || {}, info = { fecha: ci.fecha || it.actualizado || null, oc: ci.origen === 'ComprasApp' ? ci.oc || '' : '', mano: ci.origen === 'StockApp' };
  if (!esARS(it.moneda)) return { usd: c, ...info };
  const d = stk ? stk.dolar : 0; return d > 0 ? { usd: c / d, ars: c, dolar: d, ...info } : { usd: null, ars: c, ...info };
}
// Peso por unidad: el escrito a mano en la ficha o, si el ítem de StockApp tiene kg/m (kgm), kgm × (largo + corte) / 1000.
export function pesoUDe(S, f, it) {
  if (f && Number(f.pesoU) > 0) return { kg: Number(f.pesoU), auto: false };
  if (!f || !it || f.chapa || f.noMat || !(Number(it.kgm) > 0)) return null;
  const c = consumoU(S, f, it), kgm = Number(it.kgm); if (!c) return null;
  if (c.modo === 'm' || (c.modo === 'man' && (it.unidad || '').toLowerCase() === 'm')) return { kg: kgm * c.q, auto: true, kgm };
  if (c.modo === 'barra') return { kg: kgm * (c.L + c.c) / 1000, auto: true, kgm };
  return null;
}
// Chapa por rectángulo de corte (03/12): la ficha guarda los dos lados del rectángulo (rectA × rectB, mm) que ya contempla el desperdicio de la pieza.
// Fracción de chapa = (rectA × rectB) ÷ (ancho × largo de la chapa de StockApp) × (1 + sobrante de Configuración ÷ 100); costo = fracción × precio de la chapa.
// Sin rectángulo cargado devuelve null y el costo sigue saliendo del peso por unidad. `entra` avisa si el rectángulo no cabe en la chapa.
export const esKgU = u => /^(kg|kilo|kilos)$/.test(String(u || '').trim().toLowerCase());
export const sobranteChapa = S => Math.max(0, Number((S.cfg || {}).chapaSobrante) || 0);
export function chapaFrac(S, f, it) {
  const a = Number(f && f.rectA) || 0, b = Number(f && f.rectB) || 0; if (!it || !(a > 0 && b > 0)) return null;
  const m = it.medidas || {}, A = Number(m.ancho) || 0, L = Number(m.largo) || 0; if (!(A > 0 && L > 0)) return { falta: 'ancho y largo de la chapa en StockApp' };
  const sob = sobranteChapa(S), base = (a * b) / (A * L), entra = (a <= A && b <= L) || (a <= L && b <= A);
  return { a, b, A, L, sob, base, frac: base * (1 + sob / 100), entra };
}
// Material por unidad con el precio de StockApp: consumo por unidad × precio del ítem. En chapas (sale de chapa) el consumo es el peso
// por unidad; si la chapa se cuenta por unidad, el precio por kg sale del costo ÷ kg por chapa (kgUn).
export function matStock(S, f, stk) {
  const it = f && f.stockId && stk ? stk.items.get(f.stockId) : null; if (!it) return null;
  const pr = precioIt(it, stk), u = (it.unidad || '').toLowerCase();
  if (!pr) return { it, falta: 'precio en StockApp' };
  if (pr.usd == null) return { it, pr, falta: 'dólar de StockApp' };
  if (f.chapa) {
    // chapa por unidad (03/12): si la ficha tiene el rectángulo de corte, el costo es la fracción de chapa que ocupa × el precio de la chapa
    const ch = chapaFrac(S, f, it); if (ch && !esKgU(u)) return ch.falta ? { it, pr, falta: ch.falta } : { it, pr, ch, q: ch.frac, u: 'chapa', pu: pr.usd, usdU: ch.frac * pr.usd };
    const kg = Number(f.pesoU) || 0; if (!(kg > 0)) return { it, pr, falta: 'peso' };
    const pkg = u === 'kg' ? pr.usd : Number(it.kgUn) > 0 ? pr.usd / Number(it.kgUn) : null; if (pkg == null) return { it, pr, falta: 'kg por chapa en StockApp' };
    return { it, pr, q: kg, u: 'kg', pu: pkg, usdU: kg * pkg }; }
  const c = consumoU(S, f, it); if (!c) return { it, pr, falta: u === 'kg' ? 'peso' : 'largo' };
  return { it, pr, c, q: c.q, u: it.unidad || 'un', pu: pr.usd, usdU: c.q * pr.usd };
}
// costo de una fabricación o cotización: material + mano de obra, con los precios y tarifas vigentes (se recalcula al mostrarlo).
// Material: 1) el ítem de StockApp de la ficha, con su precio (consumo × precio); 2) respaldo mientras la pieza no tenga ítem con precio:
// el material genérico de Configuración × peso (marcado "precio genérico"); 3) "no consume material de stock": sin costo de material.
// Mano de obra: si viene el detalle por tarifa (historial importado), suma cada parte × su tarifa; si no, HH × la tarifa de la operación.
function costoProp(S, r, stk) {
  const f = fichaDe(S, r.k || claveCod(r.nombre)), cant = Math.max(1, Number(r.cant) || 1);
  const matId = r.material || (f && f.material) || '', m = materialDe(S, matId), hh = (Number(r.hh) || 0) + (Number(r.hhExtra) || 0);
  const ms = f && !f.noMat ? matStock(S, f, stk) : null, pU = f ? pesoUDe(S, f, ms && ms.it) : null;
  const pesoProp = Number(r.peso) || 0, pesoFicha = pU ? pU.kg * cant : 0, peso = pesoProp > 0 ? pesoProp : pesoFicha;
  let mo = 0, vh = null, det = null; const falta = [];
  const fo = r.cot && !(r.hhCat && Object.keys(r.hhCat).length) ? fichaOps(S, r.k || claveCod(r.nombre)) : [];
  if (fo.length > 1 && fo.every(o => Number(o.hhU) > 0) && hh > 0) {   // 17/12: cotización de una pieza con varias operaciones en su ficha: las horas se reparten como en la ficha, cada una con su tarifa
    const tot = fo.reduce((a, o) => a + Number(o.hhU), 0);
    det = fo.map(o => { const t = valorHora(S, r.nombre, o.operacionId); return { id: o.operacionId, h: hh * Number(o.hhU) / tot, t, nombre: ((S.operaciones || []).find(x => x.id === o.operacionId) || {}).nombre || '?' }; });
    if (det.some(d => !d.t)) falta.push('tarifa'); mo = det.reduce((a, d) => a + (d.t ? d.h * d.t.valor : 0), 0); vh = det.find(d => d.t) ? det.find(d => d.t).t : null;
  } else if (r.hhCat && Object.keys(r.hhCat).length) {
    det = Object.entries(r.hhCat).map(([id, h]) => { const t = vhDe(tarifaDe(S, id)); return { id, h: Number(h) || 0, t, nombre: (tarifaDe(S, id) || {}).nombre || '?' }; });
    if (det.some(d => !d.t)) falta.push('tarifa'); mo = det.reduce((a, d) => a + (d.t ? d.h * d.t.valor : 0), 0); vh = det.find(d => d.t) ? det.find(d => d.t).t : null;
  } else { vh = valorHora(S, r.nombre, r.operacionId); if (vh) mo = hh * vh.valor; else falta.push('tarifa'); }
  let mat = 0, fuente = '';
  if (f && f.noMat) fuente = 'nomat';
  else if (ms && ms.usdU != null) { mat = ms.usdU * cant; fuente = 'stock'; }
  else if (m && peso > 0 && Number(m.precio) > 0) { mat = peso * Number(m.precio); fuente = 'generico'; }
  else if (ms) falta.push(ms.falta);
  else if (!m) falta.push('material'); else if (!(peso > 0)) falta.push('peso'); else falta.push('precio del material');
  const total = mo + mat;
  return { mo, mat, total, unit: total / cant, vh, det, m: fuente === 'generico' ? m : (fuente ? null : m), peso, falta, fuente, ms, pU,
    matNom: fuente === 'stock' ? (ms.it.codigo ? ms.it.codigo + ' · ' : '') + (ms.it.descripcion || '') : fuente === 'generico' ? m.nombre : fuente === 'nomat' ? 'no consume material' : '',
    deFicha: { material: !r.material && !!(f && f.material), peso: !(pesoProp > 0) && pesoFicha > 0 } };
}
// Costo de una fabricación. Un ensamblaje (pieza con hijas, por ejemplo soldada) suma su trabajo propio más el costo de todas sus hijas,
// con el desglose en `hijas`; su propio material es opcional (normalmente está en las hijas).
export function costo(S, r, stk) {
  const c = costoProp(S, r, stk); if (!r.desg || !r.desg.length) return c;
  const propio = { mo: c.mo, mat: c.mat, total: c.total, falta: c.falta.filter(x => x !== 'material' || c.m) };   // un ensamblaje sin material propio no avisa
  const hijas = r.desg.map(d => { const x = costoProp(S, d, stk); if (d.conHijas) x.falta = x.falta.filter(f => f === 'tarifa' && Number(d.hh) > 0);   // 17/12: un subconjunto de la cotización no necesita material ni horas propias
    else if (!d.terc && !(Number(d.hh) > 0) && !(Number(d.hhExtra) > 0)) x.falta = [...x.falta, 'horas']; if (d.terc) x.falta = []; return { ...d, c: x }; });
  const mo = c.mo + hijas.reduce((a, h) => a + h.c.mo, 0), mat = c.mat + hijas.reduce((a, h) => a + h.c.mat, 0), total = mo + mat, cant = Math.max(1, Number(r.cant) || 1);
  const faltaH = [...new Set(hijas.flatMap(h => h.c.falta))].map(x => x + ' de las hijas');
  return { ...c, mo, mat, total, unit: total / cant, falta: [...propio.falta, ...faltaH], propio, hijas };
}
// costo por unidad de una pieza (grupo de Tiempos): promedio de sus fabricaciones con costo completo;
// si ninguna está completa, el promedio de lo que se pudo calcular, marcado como parcial con lo que falta
export function costoGrupo(S, g, stk) {
  const cs = g.regs.filter(r => !r.cot && !r.fuera).map(r => costo(S, r, stk)), ok = cs.filter(c => !c.falta.length);
  const base = ok.length ? ok : cs.filter(c => c.total > 0);
  if (!base.length) return { cu: null, parcial: false, falta: [...new Set(cs.flatMap(c => c.falta))] };
  return { cu: base.reduce((a, c) => a + c.unit, 0) / base.length, parcial: !ok.length, falta: ok.length ? [] : [...new Set(base.flatMap(c => c.falta))] };
}
// Propone fichas (material y peso por unidad) a partir del historial importado de la planilla (Costeador) y de las tareas de la app:
// material = el más usado en las fabricaciones de la pieza; peso por unidad = la mediana de kg ÷ cantidad.
// "varia" marca las piezas cuyas fabricaciones tienen pesos por unidad muy distintos (más de 15 % de la mediana) o más de un material.
export function fichasDesdeHist(S) {
  const G = new Map();
  fabricaciones(S).forEach(f => { if (f.fuera || !f.k) return; const peso = Number(f.peso) || 0;
    if (!f.material && !(peso > 0)) return;
    let g = G.get(f.k); if (!g) { g = { k: f.k, nombre: f.nombre, mats: {}, pus: [], n: 0 }; G.set(f.k, g); }
    g.n++; if (f.material) g.mats[f.material] = (g.mats[f.material] || 0) + 1; if (peso > 0) g.pus.push(peso / Math.max(1, Number(f.cant) || 1)); });
  const med = a => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  return [...G.values()].map(g => {
    const mats = Object.keys(g.mats).sort((a, b) => g.mats[b] - g.mats[a]), pu = g.pus.length ? Math.round(med(g.pus) * 1000) / 1000 : null;
    const varia = mats.length > 1 || (pu > 0 && g.pus.some(x => Math.abs(x - pu) / pu > 0.15));
    const actual = fichaDe(S, g.k);
    return { k: g.k, nombre: g.nombre, n: g.n, material: mats[0] || '', pesoU: pu, min: g.pus.length ? Math.min(...g.pus) : null, max: g.pus.length ? Math.max(...g.pus) : null, varia, actual };
  }).filter(x => x.material || x.pesoU > 0).sort((a, b) => a.k.localeCompare(b.k));
}
// ===== Material para lo planificado (cruce con StockApp) =====
// La ficha de la pieza (S.fichas[código]) suma: stockId (ítem de StockApp), largoU (largo del plano, mm), corteU (corte propio, mm; vacío = el de Configuración),
// chapa (sale de chapa: se controla con el nesting y no entra al aviso), noMat (no consume material de stock: plegado, pulido, armado…) y consumoU (consumo por unidad escrito a mano, en la unidad del ítem).
// Lo que se lleva el serrucho: S.cfg.corte = { def: mm, rangos: [{ hasta: medida mm, mm }] } según el diámetro (o el ancho o espesor) del ítem.
export const medidaIt = it => { const m = (it && it.medidas) || {}; return Number(m.diametro) || Number(m.ancho) || Number(m.espesor) || 0; };
export function corteDe(S, it) {
  const c = (S.cfg || {}).corte || {}, d = medidaIt(it);
  const r = d > 0 && (c.rangos || []).filter(x => Number(x.hasta) > 0).sort((a, b) => a.hasta - b.hasta).find(x => d <= Number(x.hasta));
  return r ? Number(r.mm) || 0 : Number(c.def) || 0;
}
export const esChapaIt = it => /chapa/i.test((it && it.formato) || '');
// consumo de una unidad de la pieza, en la unidad del ítem: m, cm o mm (largo + corte), kg (peso por unidad), un (barras enteras: fracción de barra; si no, piezas por unidad)
export function consumoU(S, f, it) {
  if (!f || !it) return null;
  if (Number(f.consumoU) > 0) return { q: Number(f.consumoU), modo: 'man' };
  const u = (it.unidad || '').toLowerCase(), L = Number(f.largoU) || 0, c = f.corteU != null && f.corteU !== '' ? Number(f.corteU) || 0 : corteDe(S, it);
  if (u === 'm') return L > 0 ? { q: (L + c) / 1000, modo: 'm', L, c } : null;
  if (u === 'mm') return L > 0 ? { q: L + c, modo: 'mm', L, c } : null;
  if (u === 'cm') return L > 0 ? { q: (L + c) / 10, modo: 'cm', L, c } : null;
  if (u === 'kg') return Number(f.pesoU) > 0 ? { q: Number(f.pesoU), modo: 'kg' } : null;
  const lb = Number((it.medidas || {}).largo) || 0;
  if (L > 0 && lb > 0) return { q: (L + c) / lb, modo: 'barra', L, c, lb };
  return { q: 1, modo: 'un' };
}
// Necesidades de material de lo que falta fabricar contra el stock de StockApp (solo lectura).
// Cuenta las piezas pendientes y próximas a realizar (cantidad × consumo por unidad). Cuando una pieza pasa a En proceso, se toma que su
// material ya salió del depósito (el egreso se carga a mano en StockApp) y deja de sumar. No entran tercerizadas ni proyectos terminados.
// Semáforo: ok = alcanza con lo libre (stock − reservado); res = alcanza solo usando material reservado; falta = no alcanza.
export function necesidades(S, items) {
  const IT = new Map((items || []).map(i => [i.id, i]));
  const hijos = {}; S.tareas.forEach(t => { if (t.parentId) (hijos[t.parentId] = hijos[t.parentId] || []).push(t); });
  const term = new Set((S.proyectos || []).filter(p => p.terminado).map(p => p.id));
  const R = new Map(), sinFicha = [], sinConsumo = [], chapa = [], noIt = []; let enCurso = 0, noMat = 0;
  S.tareas.forEach(t => {
    if (t.parte || t.sva || t.tercerizada || (t.tipo !== 'rep' && term.has(t.proyId))) return;
    const hs = hijos[t.id] || [], ps = t.partes ? hs.filter(x => x.parte) : [];
    let pend;
    if (ps.length && sinTrabajoPropio(S, t)) return;   // ensamblaje de primer nivel con procesos propios: no consume material, solo resume
    if (ps.length) pend = ps.every(esPend);   // pieza hecha en partes: el material se retira una vez
    else { if ((t.agrupa || !t.parentId) && hs.length) return; pend = esPend(t); }   // grupo: solo resume a sus hijos
    if (!pend) { if (t.estado !== 'terminada') enCurso++; return; }
    const k = claveCod(t.nombre), f = fichaDe(S, k), cant = conRestan(t) ? restanDe(t) : Math.max(1, Number(t.cant) || 1), hoja = !hs.some(x => !x.parte);
    if (!(cant > 0)) return;   // repuesto que ya no resta fabricar
    const p = { id: t.id, k, nombre: t.nombre.replace(/\s*\(parte \d+\)\s*$/i, ''), cant, tipo: t.tipo, proyId: t.proyId, estado: t.estado };
    if (f && f.chapa) { chapa.push(p); return; }
    if (f && f.noMat) { noMat++; return; }   // no consume material de stock (plegado, pulido, armado, un servicio…)
    if (!f || !f.stockId) { if (hoja) sinFicha.push(p); return; }   // un ensamblaje sin ítem no avisa: su material está en las hijas
    const it = IT.get(f.stockId); if (!it) { noIt.push(p); return; }
    const c = consumoU(S, f, it); if (!c) { sinConsumo.push({ ...p, it }); return; }
    let r = R.get(it.id); if (!r) { r = { it, nec: 0, piezas: [] }; R.set(it.id, r); }
    r.nec += c.q * cant; r.piezas.push({ ...p, c, tot: c.q * cant });
  });
  const r3 = x => Math.round(x * 1000) / 1000, ORD = { falta: 0, res: 1, ok: 2 };
  const L = [...R.values()].map(r => {
    const stock = Number(r.it.stock) || 0, res = (r.it.reservas || []).reduce((a, x) => a + (Number(x.cantidad) || 0), 0), libre = stock - res, nec = r3(r.nec);
    const est = nec <= libre + 1e-9 ? 'ok' : nec <= stock + 1e-9 ? 'res' : 'falta';
    return { ...r, nec, stock, res, libre: r3(libre), dif: r3(libre - nec), est, ped: !!r.it.pedidoCurso };
  }).sort((a, b) => ORD[a.est] - ORD[b.est] || (a.it.codigo || '').localeCompare(b.it.codigo || ''));
  const n = { falta: L.filter(x => x.est === 'falta').length, res: L.filter(x => x.est === 'res').length, ok: L.filter(x => x.est === 'ok').length };
  return { L, n, sinFicha, sinConsumo, chapa, noIt, enCurso, noMat };
}
// a qué tarifa corresponde una operación por su nombre (para vincular solas las operaciones al importar)
export function tarifaSugerida(S, nombreOp) {
  const n = (nombreOp || '').toLowerCase(), T = S.tarifas || [], f = re => T.find(t => re.test(t.nombre.toLowerCase()));
  if (/l[aá]ser/.test(n)) return f(/l[aá]ser/); if (/sold|armad/.test(n)) return f(/sold|armad/); if (/ensam|mont/.test(n)) return f(/ensam/);
  if (/torn|fres|router|centro|mecan|cnc|rectif/.test(n)) return f(/mecan/); return null;
}
// Subítems de una cotización (un nivel): cada uno con su operación, material, peso y horas del lote; el costo del conjunto suma el trabajo propio más el de todos (costo)
// Dos formas de guardar una cotización: sin "v" (hasta el 10/12 a la tarde) la cantidad y las horas de cada subítem son las del lote completo;
// con v = 2 la cantidad de cada subítem es POR 1 CONJUNTO (la app multiplica por la cantidad del lote) y las horas pueden ser por unidad (hhPor = 'unidad') o del lote.
export const cotCant = q => Math.max(1, Number(q && q.cant) || 1);
export const cotModo = q => { const v2 = !!q && q.v === 2; return { v2, porU: v2 && q.hhPor === 'unidad' }; };
export const cotHH = q => (Number(q && q.hh) || 0) * (cotModo(q).porU ? cotCant(q) : 1);
// 17/12: los subítems pueden tener sus propios subítems (items), en varios niveles. En v2 la cantidad de cada uno es por 1 unidad de su padre
// (por 1 conjunto en el primer nivel) y las horas son las de ese subítem dentro de 1 conjunto (o del lote): se devuelven aplanados, con su nivel.
export const desgPlano = l => (l || []).flatMap(h => h ? [h, ...desgPlano(h.items)] : []);
export function cotDesg(S, desg, q) {
  const m = cotModo(q), f = m.v2 ? cotCant(q) : 1, fh = m.porU ? f : 1, out = [];
  const rec = (l, nivel, mult) => (l || []).filter(h => h && String(h.nombre || '').trim()).forEach(h => { const cod = codOp(S, h.nombre), c = (Number(h.cant) > 0 ? Number(h.cant) : 1) * mult;
    out.push({ id: h.id, k: claveCod(h.nombre), nombre: String(h.nombre).trim(), nivel, cant: c * f, hh: (Number(h.hh) || 0) * fh, hhExtra: 0, est: true, terc: false, conHijas: (h.items || []).some(x => x && String(x.nombre || '').trim()),
      operacionId: h.operacionId || (cod && cod.operacionId) || '', material: h.material || '', peso: h.peso === '' || h.peso == null ? null : Number(h.peso) * f });
    rec(h.items, nivel + 1, m.v2 ? c : 1); });
  rec(desg, 1, 1); return out;
}
// Estimación de una cotización para un código: la más reciente (la del conjunto o la de un subítem). Solo sirve mientras no haya fabricaciones reales.
export function cotDe(S, k) {
  if (!k) return null; let m = null;
  (S.cotizaciones || []).forEach(q => { const f = q.fecha || '';
    if (claveCod(q.nombre) === k && cotHH(q) > 0) { if (!m || f >= m.fecha) m = { k, nombre: q.nombre, fecha: f, hu: cotHH(q) / cotCant(q), operacionId: q.operacionId || '' }; }
    cotDesg(S, q.desg, q).forEach(h => { if (h.k === k && h.hh > 0 && (!m || f >= m.fecha)) m = { k, nombre: h.nombre, fecha: f, hu: h.hh / h.cant, operacionId: h.operacionId, deConjunto: q.nombre }; }); });
  return m;
}
// todas las piezas con su historial y sus cotizaciones, agrupadas por código (padre) con cada vez que se hizo (hijos)
export function tiempos(S) {
  const G = new Map();
  const g = (k, nombre) => { let x = G.get(k); if (!x) { x = { k, nombre, regs: [] }; G.set(k, x); } return x; };
  fabricaciones(S).forEach(f => { g(f.k, f.nombre).regs.push({ ...f, cot: false }); });
  (S.cotizaciones || []).forEach(q => { const k = claveCod(q.nombre); if (!k) return; const cant = cotCant(q), hh = cotHH(q), desg = cotDesg(S, q.desg, q);
    g(k, q.nombre).regs.push({ ...q, k, cot: true, cant, hh, hhIn: q.hh, hu: hh / cant, fecha: q.fecha || '', ops: [], ...(desg.length ? { ens: true, desg } : {}) });
    // 10/12: cada subítem de la cotización también figura como ítem propio (con su código), para consultarlo y sugerir sus horas al fabricarlo
    desg.forEach(h => { if (!h.k) return; g(h.k, h.nombre).regs.push({ ...h, id: q.id + ':' + h.id, hid: h.id, hijaDe: q.id, padreNom: q.nombre, cot: true, hu: h.hh / h.cant, fecha: q.fecha || '', ops: [], est: false }); }); });
  // 17/12: el producto de cada receta y sus piezas figuran aunque nunca se hayan fabricado (con el costo estimado por la receta)
  (S.recetas || []).forEach(rc => { g(rc.k, rc.nombre).rec = rc; const rec = (l, de) => (l || []).forEach(n => { const k = claveCod(n.nombre); if (!k) return; const x = g(k, n.nombre); (x.enRec = x.enRec || []).includes(de) || x.enRec.push(de); rec(n.items, de); }); rec(rc.items, rc.nombre); });
  return [...G.values()].map(x => {
    x.regs.sort((a, b) => (b.fecha || '').localeCompare(a.fecha || ''));
    const v = x.regs.filter(r => !r.cot && !r.fuera && !r.stock && !r.sinF), ult = x.regs.find(r => !r.cot) || x.regs[0] || { nombre: x.nombre };
    x.nombre = ult.nombre; x.operacionId = (v[0] || ult).operacionId || (codOp(S, x.nombre) || {}).operacionId || '';
    x.n = v.length; x.nCot = x.regs.filter(r => r.cot).length; x.prom = v.length ? v.reduce((a, r) => a + r.hu, 0) / v.length : null;
    x.ult = (x.regs.find(r => !r.cot) || {}).fecha || ''; x.serie = serieCod(x.k); x.num = numPieza(x.k);
    const fm = familiaDe(S, x.k), h = fm && historial(S, x.nombre); if (h && h.fam) x.fh = h;   // estándar de su familia de tiempo
    if (porUnion(fm) && !(unionesDe(S, x.k) > 0)) x.sinUn = fm;   // familia por unión sin las uniones de esta pieza cargadas
    return x;
  }).sort((a, b) => (a.num == null) - (b.num == null) || (a.num || 0) - (b.num || 0) || a.k.localeCompare(b.k));
}
// Desglose por proceso de una pieza de Tiempos y Costos (11/12): una fila por proceso con el tiempo promedio por unidad y, adentro, cada vez que se hizo (por fecha).
// El promedio usa las mismas fabricaciones que el promedio de la pieza (sin las descartadas, de stock ni "sin fecha"); las demás se listan marcadas "no cuenta".
// 28/12: lo cargado de la planilla vieja viene por tarifa («Mecanizado»), sin operación. Si la pieza se hizo en la app con UNA sola operación de esa tarifa (Torno),
// se cuenta como esa operación, en la misma fila. Con dos o más (Torno y Fresado) no se puede saber a cuál va: queda aparte como «(planilla)».
const opDePlanilla = (S, g) => {
  const ids = [...new Set(g.regs.filter(r => !r.cot && !r.hist).flatMap(r => (r.procs || []).map(p => p.k)).filter(k => k.startsWith('op:') && k.length > 3).map(k => k.slice(3)))];
  const ops = ids.map(id => (S.operaciones || []).find(o => o.id === id)).filter(Boolean);
  const va = (o, cat) => { if (o.tarifaId === cat) return true; const s = tarifaSugerida(S, o.nombre), a = tarifaDe(S, o.tarifaId);   // otra tarifa del mismo rubro: solo si vale lo mismo, para no cambiar ningún costo
    return !!s && s.id === cat && !!a && Number(a.valor) === Number(s.valor); };
  return k => { if (!k.startsWith('cat:')) return k; const l = ops.filter(o => va(o, k.slice(4))); return l.length === 1 ? 'op:' + l[0].id : k; };
};
export function procesosGrupo(S, g) {
  const aOp = opDePlanilla(S, g);
  const nom = k => k === 'corte' ? 'Corte' : k.startsWith('cat:') ? ((tarifaDe(S, k.slice(4)) || {}).nombre || 'Sin tarifa') + ' (planilla)' : ((S.operaciones || []).find(o => o.id === k.slice(3)) || {}).nombre || 'Sin operación';
  const P = new Map();
  [...g.regs].filter(r => !r.cot && r.procs && r.procs.length).reverse().forEach(r => {   // del más viejo al más nuevo: el orden de los procesos es el de aparición (tornería, fresado…)
    const cuenta = !r.fuera && !r.stock && !r.sinF;
    r.procs.forEach(p => { const k = aOp(p.k); let x = P.get(k); if (!x) { x = { k, nombre: nom(k), opId: p.opId || '', regs: [] }; P.set(k, x); }
      if (!x.opId && k !== p.k) x.opId = k.slice(3);
      x.regs.push({ r, id: r.id, fecha: r.fecha || '', cant: r.cant, hh: p.hh, hu: p.hh / Math.max(1, Number(r.cant) || 1), ops: p.ops || [], det: p.det || null, cuenta }); }); });
  // El promedio de cada proceso se reparte entre TODAS las veces que cuentan (si en una vez no hubo ese proceso, aporta 0): así los procesos suman el promedio de la pieza.
  const nTot = new Set([...P.values()].flatMap(x => x.regs.filter(y => y.cuenta).map(y => y.id))).size;
  return [...P.values()].map(x => { const c = x.regs.filter(y => y.cuenta);
    x.regs.sort((a, b) => b.fecha.localeCompare(a.fecha));
    // 22/12: por nombre de proceso (Rectificado, Agujereado…): promedio de las veces que se hizo ese proceso. Solo si alguno tiene nombre.
    const N = new Map(); c.forEach(y => (y.det || [{ c: '', nom: '', hh: y.hh }]).forEach(d => { const z = N.get(d.c) || { c: d.c, nom: d.nom, hus: [] }; z.hus.push(d.hh / Math.max(1, Number(y.cant) || 1)); N.set(d.c, z); }));
    const det = [...N.values()].some(z => z.c) ? [...N.values()].sort((a, b) => !a.c - !b.c).map(z => ({ c: z.c, nom: z.nom, n: z.hus.length, prom: z.hus.reduce((a, h) => a + h, 0) / z.hus.length })) : [];
    return { ...x, det, n: c.length, nTot, prom: c.length ? c.reduce((a, y) => a + y.hu, 0) / nTot : null, ops: [...new Set(c.flatMap(y => y.ops))] }; });
}
// Tiempos por proceso de todas las piezas (22/12): por operación y, adentro, por nombre (Fresado → Rectificado, Agujereado…), con las piezas en que se hizo.
// Usa las mismas fabricaciones que los promedios (terminadas, sin descartadas, de stock ni "sin fecha"). Lo de la planilla sin operación (por tarifa) no entra.
export function tiemposProceso(S) {
  const O = new Map(), prom = l => l.reduce((a, h) => a + h, 0) / l.length;
  fabricaciones(S).forEach(f => { if (f.fuera || f.stock || f.sinF) return;
    (f.procs || []).forEach(p => { if (p.k.startsWith('cat:')) return; const op = p.k === 'corte' ? 'corte' : p.k.slice(3); if (!op) return;
      const o = O.get(op) || { op, nombre: op === 'corte' ? 'Corte de material' : opNomDe(S, op) || 'Sin operación', hh: 0, N: new Map() }; O.set(op, o);
      (p.det || [{ c: '', nom: '', hh: p.hh, ops: p.ops || [] }]).forEach(d => { const x = o.N.get(d.c) || { c: d.c, nom: d.nom, hh: 0, regs: [] }; o.N.set(d.c, x);
        o.hh += d.hh; x.hh += d.hh; x.regs.push({ k: f.k, nombre: nomBase(f.nombre), fecha: f.fecha || '', cant: f.cant, hh: d.hh, hu: d.hh / Math.max(1, Number(f.cant) || 1), ops: d.ops || [] }); }); }); });
  const res = l => { const h = l.map(r => r.hu); return { n: l.length, prom: prom(h), min: Math.min(...h), max: Math.max(...h), hh: r2(l.reduce((a, r) => a + r.hh, 0)), ult: l.reduce((a, r) => r.fecha > a ? r.fecha : a, '') }; };
  const orden = (S.operaciones || []).map(o => o.id), pos = o => { const i = orden.indexOf(o.op); return i < 0 ? 999 : i; };
  return [...O.values()].sort((a, b) => pos(a) - pos(b)).map(o => ({ op: o.op, nombre: o.nombre, hh: r2(o.hh), procesos: [...o.N.values()].sort((a, b) => (!a.c - !b.c) || b.hh - a.hh).map(x => {
    const P = new Map(); x.regs.forEach(r => { const y = P.get(r.k) || { k: r.k, nombre: r.nombre, regs: [] }; y.regs.push(r); P.set(r.k, y); });
    return { c: x.c, nom: x.nom, ops: [...new Set(x.regs.flatMap(r => r.ops))], ...res(x.regs), piezas: [...P.values()].map(y => ({ k: y.k, nombre: y.nombre, ...res(y.regs) })).sort((a, b) => b.prom - a.prom) }; }) }));
}
// Tabla de costo por unidad de una pieza (11/12): materiales (ítem, cantidad y costo), cada proceso (tiempo promedio por unidad × tarifa) y el total.
// Materiales y tarifas con los precios de hoy; los tiempos son el promedio de las veces que se fabricó; el material sale de la última fabricación que cuenta.
// Un ensamblaje suma, además, el material y el trabajo de sus hijas (según esa última vez).
export function costoDesglose(S, g, stk) {
  const r0 = g.regs.find(r => !r.cot && !r.fuera && !r.stock && !r.sinF); if (!r0) return null;
  const c = costo(S, r0, stk), cant = Math.max(1, Number(r0.cant) || 1), falta = [...c.falta];
  const mats = [];
  const addMat = (cx, f, de) => {   // f: cantidad de la pieza respecto de una unidad de la pieza principal
    if (cx.fuente === 'stock') { const ms = cx.ms; mats.push({ nombre: cx.matNom, q: ms.q * f, u: ms.u, ch: !!ms.ch, usd: cx.mat / cant, de }); }
    else if (cx.fuente === 'generico') mats.push({ nombre: cx.m.nombre, q: cx.peso / cant, u: 'kg', generico: true, usd: cx.mat / cant, de }); };
  addMat(c, 1, '');
  const vhDeProc = x => x.k.startsWith('cat:') ? vhDe(tarifaDe(S, x.k.slice(4))) : valorHora(S, g.nombre, x.opId || r0.operacionId);
  const procs = procesosGrupo(S, g).map(x => { const vh = x.prom != null ? vhDeProc(x) : null;
    if (x.prom != null && !vh) falta.push('tarifa de ' + x.nombre);
    return { k: x.k, nombre: x.nombre, det: x.det, regs: x.regs, n: x.n, nTot: x.nTot, ops: x.ops, hu: x.prom, vh, usd: x.prom != null && vh ? x.prom * vh.valor : null }; });
  const hijas = (c.hijas || []).map(h => { addMat(h.c, (Number(h.cant) || 1) / cant, h.nombre);
    return { nombre: h.nombre, hu: ((Number(h.hh) || 0) + (Number(h.hhExtra) || 0)) / cant, usd: h.c.mo / cant, terc: !!h.terc }; });
  const tiempo = procs.reduce((a, x) => a + (x.hu || 0), 0) + hijas.reduce((a, h) => a + h.hu, 0);
  const mo = procs.reduce((a, x) => a + (x.usd || 0), 0) + hijas.reduce((a, h) => a + h.usd, 0), mat = mats.reduce((a, m) => a + m.usd, 0);
  return { mats, procs, hijas, tiempo, mo, mat, total: mo + mat, falta: [...new Set(falta)], cant };
}
// completa operación (por código o historial) y, si se pide, las horas según lo que llevó antes
export function autoCompletar(S, t, conHoras) {
  const r = {}; const c = codOp(S, t.nombre);
  if (c && c.operacionId && (!t.operacionId || t.opAuto)) { r.operacionId = c.operacionId; r.opAuto = true; }
  const h = historial(S, t.nombre);
  if (h) {
    if (conHoras) r.hh = Math.max(0.5, Math.round(h.porUnidad * unidadesDe(t) * 2) / 2);
    if (!r.operacionId && !t.operacionId && h.operacionId) { r.operacionId = h.operacionId; r.opAuto = true; }
  }
  return r;
}
// 29/12: cada operario puede tener hasta tres operaciones: Principal (op1), Secundaria (op2) y Terciaria (op3)
export const opsDeOp = o => [...new Set([o.op1, o.op2, o.op3].filter(Boolean))];
export const nivelOp = (o, opId) => !opId ? 0 : o.op1 === opId ? 1 : o.op2 === opId ? 2 : o.op3 === opId ? 3 : 0;   // 0 = no la hace
// a quién darle la tarea: operarios con esa operación como principal, secundaria o terciaria, y desde cuándo podrían
export function recomendar(S, t) {
  if (!t.operacionId) return [];
  const sin = { ...S, tareas: S.tareas.filter(x => x.id !== t.id) }, tu = t.turno || 'normal', out = [];
  S.operarios.filter(o => o.activo).forEach(o => {
    const nivel = nivelOp(o, t.operacionId); if (!nivel) return;
    const ini = primerLibre(sin, [o.id], tu, t); const w = addWork(S, ini, Number(t.hh) || 0, tu, [o.id]);
    out.push({ op: o.id, nombre: o.nombre, nivel, ini, fin: w.ok ? w.end : null });
  });
  return out.sort((a, b) => a.nivel - b.nivel || (a.ini < b.ini ? -1 : a.ini > b.ini ? 1 : 0));
}
export const darA = (S, id, op, ini) => patchTask(S, id, { ops: [op], inicio: ini }, true);
// ---- Reprogramar lo atrasado desde ahora, respetando la cola de cada operario ----
export function reprogramar(S) {
  const now = nowDT(); let S2 = S, n = 0; const cls = t => t.turno === 'extra' ? 'extra' : 'normal';
  const hojas = St => St.tareas.filter(t => t.inicio && t.ops.length && t.estado !== 'terminada' && !deTerminado(St, t) && isLeaf(St, t.id));
  // 1) en proceso que ya debían haber terminado: se parte (lo hecho queda cerrado, el resto arranca ahora)
  hojas(S).filter(t => t.estado === 'en proceso' && (finPlan(S, t) || '') < now).forEach(t => {
    if (llevado(S2, t) >= 0.05 || Number(t.avance) > 0) { S2 = partir(S2, t.id, { correr: corriendo(t) }); n++; }
  });
  // 2) pendientes (y restos en pausa) que ya debían haber empezado
  const venc = hojas(S2).filter(t => t.estado !== 'en proceso' && t.inicio < now).sort((a, b) => a.inicio < b.inicio ? -1 : 1);
  if (!venc.length) return { S: S2, n };
  const cur = {}; hojas(S2).filter(t => t.estado === 'en proceso').forEach(t => { const f = finOf(S2, t); t.ops.forEach(o => { const k = o + '|' + cls(t); if (f > (cur[k] || '')) cur[k] = f; }); });
  venc.forEach(t0 => {
    const t = S2.tareas.find(x => x.id === t0.id); let c = now;
    t.ops.forEach(o => { const k = o + '|' + cls(t); if (cur[k] && cur[k] > c) c = cur[k]; });
    predsDe(S2, t).forEach(pid => { const pt = S2.tareas.find(x => x.id === pid); const f = pt && pt.estado !== 'terminada' && pt.inicio ? finOf(S2, pt) : finTerc(pt); if (f && f > c) c = f; });
    const ni = normStart(S2, c, t.turno, t.ops);
    S2 = { ...S2, tareas: S2.tareas.map(x => x.id === t.id ? { ...x, inicio: ni, empuje: x.empuje || x.inicio } : x) }; n++;
    const f = finOf(S2, S2.tareas.find(x => x.id === t.id)); t.ops.forEach(o => { cur[o + '|' + cls(t)] = f; });
  });
  venc.forEach(t => { S2 = reflow(S2, t.id); });
  return { S: S2, n };
}

// ---- Pieza en proceso que se pasó de hora: sigue ocupando el día y empuja lo que viene detrás ----
// Pura: devuelve { S, n } con n = tareas que se corrieron. Se llama sola cada tanto (no pasa por el historial de deshacer).
export function sostener(S) {
  let S2 = S, n = 0;
  S.tareas.filter(t => !deTerminado(S, t) && isLeaf(S, t.id) && finSigue(S, t)).forEach(t => {
    const S3 = reflow(S2, t.id);
    S3.tareas.forEach((x, i) => { if (x.inicio !== S2.tareas[i].inicio) n++; });
    S2 = S3;
  });
  return { S: n ? S2 : S, n };
}

// Predecesoras de una tarea llevadas a piezas reales (29/11): si depende de un grupo o de una pieza partida en procesos,
// espera a todas sus partes (no al padre, que no se planifica).
export function predHojas(S, t) {
  const out = [], vis = new Set();
  const go = id => { if (vis.has(id)) return; vis.add(id); if (isLeaf(S, id)) { out.push(id); return; } S.tareas.filter(x => x.parentId === id).forEach(x => go(x.id)); };
  predsDe(S, t).forEach(go);
  // una parte también espera a lo que espera su pieza (las dependencias se cargan en la pieza, no en cada parte)
  let x = t; while (x && x.parte && x.parentId) { const pa = S.tareas.find(y => y.id === x.parentId); if (!pa) break; (pa.preds || []).forEach(go); x = pa; }
  return out.filter(id => id !== t.id);
}
// Hasta cuándo hay que esperar a las predecesoras (null si no hay que esperar)
const finPreds = (S, ids) => ids.reduce((a, p) => { const pt = S.tareas.find(x => x.id === p); if (!pt) return a; const f = pt.estado !== 'terminada' ? (pt.inicio ? finOf(S, pt) : null) : finTerc(pt); return f && (!a || f > a) ? f : a; }, null);
// ---- Planificar un proyecto completo ----
// Toma las piezas pendientes del proyecto, respeta las dependencias (preds, etapas y piezas hijas) y le da cada una
// al operario (con esa operación como principal, secundaria o terciaria) que la termine antes, detrás de lo que ya tiene en marcha.
// Horas: las cargadas en la ventana o las de la pieza; si no tiene, no la planifica y la pide en "faltan" (el resto se planifica igual).
// horas = { idTarea: horas } con lo que el usuario cargó para las piezas nuevas.
// Por defecto solo planifica las pendientes que todavía no tienen día ni operario (las ya planificadas quedan donde están);
// con opts.todas = true vuelve a planificar también las ya planificadas.
export const planificarProyecto = (S, proyId, horas, opts) => planificarGrupo(S, t => t.proyId === proyId, horas, opts);
export const planificarRepuestos = (S, horas, opts) => planificarGrupo(S, t => t.tipo === 'rep', horas, opts);
export const planificarPV = (S, horas, opts) => { const ids = new Set((S.proyectos || []).filter(p => p.pv).map(p => p.id)); return planificarGrupo(S, t => t.tipo === 'proy' && ids.has(t.proyId), horas, opts); };
export const planificarTL = (S, horas, opts) => { const ids = new Set((S.proyectos || []).filter(p => p.tl).map(p => p.id)); return planificarGrupo(S, t => t.tipo === 'proy' && ids.has(t.proyId), horas, opts); };
// Planificar todo (repuestos, proyectos, post venta y taller) y una selección: repuestos (sel.rep) y los proyectos de sel.proyIds (27/11)
export const planificarTodo = (S, horas, opts) => planificarGrupo(S, t => t.tipo === 'rep' || t.tipo === 'proy', horas, opts);
export const planificarSeleccion = (S, sel, horas, opts) => planificarGrupo(S, t => (sel.rep && t.tipo === 'rep') || (t.tipo === 'proy' && (sel.proyIds || []).includes(t.proyId)), horas, opts);
export function planificarGrupo(S, filtro, horas = {}, opts = {}) {
  const c = idx(S), nomOp = id => (S.operaciones.find(o => o.id === id) || {}).nombre || '?';
  const opDeT = t => t.operacionId || autoCompletar(S, t, false).operacionId || '';
  // opts.op: si viene una operación, solo se planifican las piezas de esa operación (las demás no estorban)
  // opts.operarios (27/11): solo entran las piezas que alguno de los operarios elegidos puede hacer (su operación principal, secundaria o terciaria)
  const capaz = t => !(opts.operarios && opts.operarios.length) || S.operarios.some(o => opts.operarios.includes(o.id) && o.activo && nivelOp(o, opDeT(t)) > 0);
  const pend = S.tareas.filter(t => filtro(t) && isLeaf(S, t.id) && esPend(t) && !t.tercerizada && !estaFrenada(t) && !t.sinFecha && (opts.todas || !t.inicio || !t.ops.length) && (!opts.op || opDeT(t) === opts.op) && capaz(t));
  const faltan = [], noPudo = [], hhDe = {}, opDe = {}, origen = {}, elig = {};
  // 15/12: opts.excluir = piezas que el usuario destildó: no se planifican (quedan en "excluidas" para volver a tildarlas)
  const exc = new Set(opts.excluir || []), excluidas = pend.filter(t => exc.has(t.id)).map(t => ({ id: t.id, nombre: t.nombre, cant: t.cant || 1, hh: Number(t.hh) || 0 }));
  pend.filter(t => !exc.has(t.id)).forEach(t => {
    let h = Number(horas[t.id]); origen[t.id] = 'cargada';
    if (!(h > 0)) { h = Number(t.hh) || 0; origen[t.id] = 'manual'; }
    if (!(h > 0)) { faltan.push({ id: t.id, nombre: t.nombre, cant: t.cant || 1 }); return; }
    hhDe[t.id] = h;
    const op = t.operacionId || autoCompletar(S, t, false).operacionId || '';
    opDe[t.id] = op;
    elig[t.id] = op ? S.operarios.filter(o => o.activo && nivelOp(o, op) > 0).map(o => ({ o, nivel: nivelOp(o, op) })) : [];
    // opts.forzar: { idPieza: idOperario } fija el operario elegido a mano (aunque no tenga esa operación); el resto se recalcula alrededor
    const fz = opts.forzar && opts.forzar[t.id], of = fz && S.operarios.find(o => o.id === fz && o.activo);
    if (of) elig[t.id] = [{ o: of, nivel: nivelOp(of, op) || 4 }];
    // opts.operarios (27/11): solo se usan los operarios elegidos (si no hay un operario forzado a mano)
    if (opts.operarios && opts.operarios.length && !of) elig[t.id] = elig[t.id].filter(e => opts.operarios.includes(e.o.id));
    if (!elig[t.id].length) noPudo.push({ id: t.id, nombre: t.nombre, motivo: op ? `nadie tiene "${nomOp(op)}" como operación` : 'no tiene operación' });
  });
  // 15/12: las piezas sin horas ya no frenan el plan: quedan en "faltan" (se cargan ahí mismo) y el resto se planifica igual
  // las piezas sin operación (o sin operario que la tenga) ya no bloquean el resto: quedan avisadas y no se planifican
  const bloq = new Set(noPudo.map(x => x.id));
  const ids = new Set(pend.filter(t => t.id in hhDe && !bloq.has(t.id)).map(t => t.id));
  let W = { ...S, tareas: S.tareas.map(t => ids.has(t.id) ? { ...t, ops: [], inicio: null, empuje: null, hh: hhDe[t.id], operacionId: opDe[t.id] } : t) };
  const PR = {}; pend.filter(t => ids.has(t.id)).forEach(t => { PR[t.id] = predHojas(W, W.tareas.find(x => x.id === t.id)); });
  const rest = new Set(ids), plan = [], avisos = [];
  const clave = t => `${c.root(t).entrega || '9999-99-99'}|${String(c.et[opDe[t.id]] || 0).padStart(3, '0')}|${t.nombre}`;
  while (rest.size) {
    const listos = [...rest].filter(id => PR[id].every(p => !rest.has(p) && !bloq.has(p))).map(id => W.tareas.find(x => x.id === id)).sort((a, b) => clave(a) < clave(b) ? -1 : 1);
    if (!listos.length) break;
    const t = listos[0], tu = t.turno || 'normal', h = hhDe[t.id];
    let minIni = nowDT();
    const fp = finPreds(W, PR[t.id]); if (fp && fp > minIni) minIni = fp;
    let best = null;
    elig[t.id].forEach(({ o, nivel }) => {
      let ini = nextFree(W, o.id, tu, [o.id], t); if (minIni > ini) ini = normStart(W, minIni, tu, [o.id]);
      const w = addWork(W, ini, h, tu, [o.id]); if (!w.ok) return;
      if (!best || w.end < best.fin || (w.end === best.fin && nivel < best.nivel)) best = { o, nivel, ini, fin: w.end };
    });
    rest.delete(t.id);
    // predecesora pendiente que no se está planificando ahora (otra operación): el plan no la espera, se avisa
    PR[t.id].forEach(p => { const pt = W.tareas.find(x => x.id === p); if (pt && pt.estado !== 'terminada' && !pt.tercerizada && !pt.inicio && !ids.has(p) && !bloq.has(p)) avisos.push({ id: t.id, nombre: t.nombre, pred: pt.nombre }); });
    if (!best) { noPudo.push({ id: t.id, nombre: t.nombre, motivo: 'no entra en el calendario (¿turno extra sin horas?)' }); continue; }
    W = { ...W, tareas: W.tareas.map(x => x.id === t.id ? { ...x, ops: [best.o.id], inicio: best.ini } : x) };
    const ant = S.tareas.find(x => x.id === t.id);
    plan.push({ id: t.id, nombre: t.nombre, opId: opDe[t.id], op: best.o.id, opNombre: best.o.nombre, nivel: best.nivel, ini: best.ini, fin: best.fin, hh: h, origen: origen[t.id], antes: ant.inicio ? { ops: ant.ops, inicio: ant.inicio } : null });
  }
  rest.forEach(id => { const t = S.tareas.find(x => x.id === id); noPudo.push({ id, nombre: t.nombre, motivo: 'depende de una pieza que no se pudo planificar (o hay un ciclo de dependencias)' }); });
  const fin = plan.reduce((a, x) => x.fin > a ? x.fin : a, '') || null;
  return { ok: !noPudo.length && !faltan.length, S: W, plan, faltan, excluidas, noPudo, avisos, fin };
}

// ---- Sugerencia de horas (27/11): solo propone; la aplica el usuario ----
// Promedio de las piezas ya hechas de la misma familia de producto (historial), por la cantidad de la pieza.
export function sugerirHoras(S, t) {
  if (!t) return null; const hi = historial(S, t.nombre);
  if (!hi || !(hi.porUnidad > 0)) {   // 10/12: sin fabricaciones reales, la estimación de la cotización (tentativa); con la primera fabricación real pasa a mandar el promedio
    const q = cotDe(S, claveCod(t.nombre)); return q ? { hh: Math.max(0.5, Math.round(q.hu * unidadesDe(t) * 2) / 2), fuente: 'cotizacion' } : null; }
  return { hh: Math.max(0.5, Math.round(hi.porUnidad * unidadesDe(t) * 2) / 2), fuente: hi.fam ? 'familia' : 'promedio' };
}
// ---- Programar operarios (27/11): reparte las tareas elegidas entre los operarios elegidos, una detrás de otra ----
// Cada tarea va al operario que la termina antes (detrás de lo que ya tiene abierto). Una tarea sin horas no se programa.
export function programarOperarios(S, ids, opIds, turno) {
  const ops = (opIds || []).filter(o => S.operarios.some(x => x.id === o && x.activo));
  const plan = [], noPudo = [], avisos = []; let W = S;
  if (!ops.length) return { ok: false, S, plan, noPudo: [{ id: null, nombre: '', motivo: 'Elegí al menos un operario' }], avisos, fin: null };
  const ok = [];
  (ids || []).forEach(id => {
    const t0 = W.tareas.find(x => x.id === id); if (!t0) return;
    if (!isLeaf(W, id) || !esPend(t0) || t0.tercerizada || estaFrenada(t0)) { noPudo.push({ id, nombre: t0.nombre, motivo: 'no está pendiente o es un grupo' }); return; }
    if (!((Number(t0.hh) || 0) > 0)) { noPudo.push({ id, nombre: t0.nombre, motivo: 'no tiene horas: cargalas o aplicá la sugerencia' }); return; }
    ok.push(id);
  });
  // Dependencias (29/11): una tarea espera a que terminen sus predecesoras (y, si son piezas partidas, todas sus partes).
  // Si la predecesora también se programa ahora, va primero; si no tiene fecha y no se programa, se avisa.
  const rest = new Set(ok), PR = {}; ok.forEach(id => { PR[id] = predHojas(W, W.tareas.find(x => x.id === id)); });
  const orden = id => ok.indexOf(id);
  while (rest.size) {
    const listos = [...rest].filter(id => PR[id].every(p => !rest.has(p))).sort((a, b) => orden(a) - orden(b));
    if (!listos.length) { rest.forEach(id => noPudo.push({ id, nombre: W.tareas.find(x => x.id === id).nombre, motivo: 'hay un ciclo de dependencias' })); break; }
    const id = listos[0]; rest.delete(id);
    const t0 = W.tareas.find(x => x.id === id), h = Number(t0.hh) || 0, tu = turno || t0.turno || 'normal';
    PR[id].forEach(p => { const pt = W.tareas.find(x => x.id === p); if (pt && pt.estado !== 'terminada' && !pt.tercerizada && !pt.inicio) avisos.push({ id, nombre: t0.nombre, pred: pt.nombre }); });
    const fp = finPreds(W, PR[id]); let best = null;
    ops.forEach(o => { let ini = nextFree(W, o, tu, [o], t0); if (fp && fp > ini) ini = normStart(W, fp, tu, [o]); const w = addWork(W, ini, h, tu, [o]); if (!w.ok) return; if (!best || w.end < best.fin) best = { o, ini, fin: w.end }; });
    if (!best) { noPudo.push({ id, nombre: t0.nombre, motivo: 'no entra en el calendario de esos operarios' }); continue; }
    W = { ...W, tareas: W.tareas.map(x => x.id === id ? { ...x, ops: [best.o], inicio: best.ini, turno: tu } : x) };
    plan.push({ id, nombre: t0.nombre, op: best.o, opNombre: (S.operarios.find(x => x.id === best.o) || {}).nombre || '', ini: best.ini, fin: best.fin, hh: h, espera: !!(fp && fp > nowDT()) });
  }
  const fin = plan.reduce((a, x) => x.fin > a ? x.fin : a, '') || null;
  return { ok: !noPudo.length, S: W, plan, noPudo, avisos, fin };
}

// ---- Métricas ----
export const usuariosEjemplo = () => [{ id: 'u1', nombre: 'Dueño', email: '', admin: true, rep: 'editar', proy: 'editar' }, { id: 'u2', nombre: 'Carga de repuestos', email: 'repuestos@ejemplo.com', admin: false, rep: 'editar', proy: 'ver' }, { id: 'u3', nombre: 'Oficina técnica', email: 'tecnica@ejemplo.com', admin: false, rep: 'ver', proy: 'editar' }, { id: 'u4', nombre: 'Solo consulta', email: 'consulta@ejemplo.com', admin: false, rep: 'ver', proy: 'ver' }];
// ===== Datos de ejemplo =====
export function sample() {
  const t0 = today(); const g = dow(t0);
  const B = g === 6 ? addDays(t0, 2) : g === 0 ? addDays(t0, 1) : monday(t0);
  const day = n => addDays(B, n + (n >= 5 ? 2 : 0) + (n >= 10 ? 2 : 0));
  const nombres = ['Raúl', 'Matías', 'Hugo', 'Diego', 'Sergio', 'Nahuel', 'Lucas', 'Emanuel', 'Walter', 'Brian'];
  const opers = ['Corte láser', 'Plegado', 'Torneado', 'Fresado', 'Soldadura TIG', 'Armado', 'Pulido'];
  let S = {
    v: 1, ejemplo: true,
    cfg: { accent: '#4fb0ff', temporadas: [{ desde: '2026-01-01', t: 'invierno' }],
      horarios: { invierno: { entrada: '07:00', salida: '17:00', descansoIni: '12:00', descansoMin: 60 }, verano: { entrada: '06:00', salida: '15:30', descansoIni: '10:30', descansoMin: 30 } } },
    operarios: nombres.map((n, i) => ({ id: 'o' + (i + 1), nombre: n, activo: true, op1: ['k5', 'k5', 'k3', 'k1', 'k2', 'k6', 'k7', 'k5', 'k3', 'k4'][i], op2: ['k6', 'k2', 'k4', 'k2', 'k1', 'k5', 'k6', 'k6', 'k4', 'k3'][i] })),
    operaciones: opers.map((n, i) => ({ id: 'k' + (i + 1), nombre: n, tarifaId: ['tf2', 'tf3', 'tf1', 'tf1', 'tf3', 'tf3', 'tf4'][i] })),
    codigos: [['110', 'k1'], ['120', 'k2'], ['200', 'k3'], ['210', 'k4'], ['300', 'k5'], ['400', 'k6'], ['500', 'k7']].map(([num, operacionId], i) => ({ id: 'c' + i, num, operacionId })),
    tarifas: [{ id: 'tf1', nombre: 'Mecanizado', valor: 28, fecha: '2026-10-01' }, { id: 'tf2', nombre: 'Corte Láser', valor: 28, fecha: '2026-10-01' }, { id: 'tf3', nombre: 'Armado y Soldado', valor: 13, fecha: '2026-10-01' }, { id: 'tf4', nombre: 'Ensamble', valor: 9.5, fecha: '2026-10-01' }],
    materiales: [{ id: 'm1', nombre: 'Macizo AISI 304', precio: 4.4, fecha: '2026-10-01' }, { id: 'm2', nombre: 'Macizo SAE 1045', precio: 1.9, fecha: '2026-10-01' }, { id: 'm3', nombre: 'Buje Bronce SAE 64', precio: 29, fecha: '2026-10-01' }, { id: 'm4', nombre: 'Placa UMHW', precio: 10.19, fecha: '2026-10-01' }],
    cotizaciones: [], historico: [],
    feriados: [{ fecha: '2026-10-12', nombre: 'Diversidad Cultural' }, { fecha: '2026-12-08', nombre: 'Inmaculada Concepción' }, { fecha: '2026-12-25', nombre: 'Navidad' }],
    ausencias: [{ id: 'a1', opId: 'o10', desde: day(3), hasta: day(4), motivo: 'Vacaciones' }],
    extras: {}, extraModo: {},
    usuarios: usuariosEjemplo(),
    proyectos: [{ id: 'p1', nombre: 'Escaldadora 6000 aves/h', ini: 'ESC', color: '#e59a57', entrega: day(13) }, { id: 'p2', nombre: 'Transportador aéreo 120 m', ini: 'TRA', color: '#b08cf0', entrega: day(11) }, { id: 'p3', nombre: 'Mantenimiento de la plegadora', ini: 'TL', color: '#3fb5a5', entrega: '', tl: true }],
    tareas: []
  };
  ['o8', 'o9'].forEach(o => [0, 1, 2, 3].forEach(n => { S.extras[o + '|' + day(n)] = 2; }));
  S.extras['o8|' + addDays(B, 5)] = 4;
  S.extras['o1|' + day(3)] = 2; S.extraModo['o1|' + day(3)] = 'sigue';
  const T = [];
  const mk = (id, base, x) => { T.push({ ...blankTask(base.tipo, base.proyId), turno: 'normal', id, ...x }); };
  const at = (n, h = '07:00') => `${day(n)}T${h}`;
  const P1 = { tipo: 'proy', proyId: 'p1' }, P2 = { tipo: 'proy', proyId: 'p2' }, R = { tipo: 'rep' };
  // Proyecto ESC
  mk('e1', P1, { codigo: 'ESC-100', nombre: 'Estructura', cant: 1, prioridad: 'alta' });
  mk('e11', P1, { parentId: 'e1', codigo: 'ESC-110', nombre: 'Bastidor inox 304', cant: 1, operacionId: 'k5', ops: ['o1', 'o2'], inicio: at(0), hh: 36, estado: 'en proceso', avance: 35, hhReal: 14, prioridad: 'alta' });
  mk('e12', P1, { parentId: 'e1', codigo: 'ESC-120', nombre: 'Patas regulables', cant: 6, operacionId: 'k3', ops: ['o3'], inicio: at(0), hh: 14, estado: 'en proceso', avance: 20, hhReal: 3 });
  mk('e13', P1, { parentId: 'e1', codigo: 'ESC-130', nombre: 'Soporte de motor soldado', cant: 2, operacionId: 'k5', hh: 6 });
  mk('e131', P1, { parentId: 'e13', codigo: 'ESC-131', nombre: 'Eje torneado', cant: 2, operacionId: 'k3', ops: ['o3'], inicio: at(2), hh: 4 });
  mk('e132', P1, { parentId: 'e13', codigo: 'ESC-132', nombre: 'Buje torneado', cant: 4, operacionId: 'k3', ops: ['o3'], inicio: at(2, '11:00'), hh: 3, preds: ['e131'] });
  mk('e2', P1, { codigo: 'ESC-200', nombre: 'Batea de escaldado', cant: 1, prioridad: 'alta' });
  mk('e21', P1, { parentId: 'e2', codigo: 'ESC-210', nombre: 'Corte de chapas laterales', cant: 4, operacionId: 'k1', ops: ['o4'], inicio: at(0), hh: 9 });
  mk('e22', P1, { parentId: 'e2', codigo: 'ESC-220', nombre: 'Plegado de laterales', cant: 4, operacionId: 'k2', ops: ['o5'], inicio: at(1), hh: 12, preds: ['e21'] });
  mk('e23', P1, { parentId: 'e2', codigo: 'ESC-230', nombre: 'Soldadura de batea', cant: 1, operacionId: 'k5', ops: ['o1', 'o2'], inicio: at(2), hh: 40, preds: ['e22', 'e11'], prioridad: 'alta' });
  mk('e24', P1, { parentId: 'e2', codigo: 'ESC-132', nombre: 'Buje torneado', cant: 6, operacionId: 'k3', hh: 4 });
  mk('e3', P1, { codigo: 'ESC-300', nombre: 'Sistema de agitación', cant: 1, operacionId: 'k6', ops: ['o6'], inicio: at(1), hh: 27 });
  mk('e4', P1, { codigo: 'ESC-400', nombre: 'Armado final y prueba de estanqueidad', cant: 1, operacionId: 'k6', ops: ['o6', 'o7'], inicio: at(6), hh: 36, preds: ['e23', 'e3'] });
  // Proyecto TRA (lo habitual: en horas extra)
  // Árbol como lo arma la importación: padre > sección (Mecanizado / Soldado) > pieza; el "Dónde está" de las piezas sumadas tiene que mostrar el padre, no la sección
  mk('s1', P1, { codigo: 'ESC-900', nombre: 'Conjunto de transmisión', cant: 2 });
  mk('s11', P1, { parentId: 's1', nombre: 'Mecanizado', cant: 1 });
  mk('s12', P1, { parentId: 's1', nombre: 'Soldado', cant: 1 });
  mk('s111', P1, { parentId: 's11', codigo: 'ESC-132', nombre: 'Buje torneado', cant: 3, operacionId: 'k3', hh: 2 });
  mk('s112', P1, { parentId: 's11', codigo: 'ESC-140', nombre: 'Polea mecanizada', cant: 1, operacionId: 'k3', hh: 5 });
  mk('s121', P1, { parentId: 's12', codigo: 'ESC-132', nombre: 'Buje torneado', cant: 1, operacionId: 'k5', hh: 1 });
  mk('t1', P2, { codigo: 'TRA-010', nombre: 'Soportes de riel', cant: 40, operacionId: 'k5', ops: ['o8'], turno: 'extra', inicio: at(0, '17:00'), hh: 8, estado: 'en proceso', avance: 25, hhReal: 2 });
  mk('t2', P2, { codigo: 'TRA-020', nombre: 'Curvas de riel 90°', cant: 8, operacionId: 'k2', ops: ['o9'], turno: 'extra', inicio: at(0, '17:00'), hh: 6 });
  mk('t3', P2, { codigo: 'TRA-030', nombre: 'Ganchos de colgado', cant: 600 });
  mk('t31', P2, { parentId: 't3', codigo: 'TRA-031', nombre: 'Corte de varilla Ø8', cant: 600, operacionId: 'k1', ops: ['o10'], inicio: at(5), hh: 9 });
  mk('t32', P2, { parentId: 't3', codigo: 'TRA-032', nombre: 'Doblado y pulido', cant: 600, operacionId: 'k7', hh: 18, preds: ['t31'] });
  // Repuestos
  mk('r1', R, { orden: 'OV-4512', cliente: 'Avícola del Litoral', nombre: 'Porta dedos desplumadores', cant: 200, prioridad: 'alta', entrega: day(3) });
  mk('r11', R, { parentId: 'r1', nombre: 'Corte láser', operacionId: 'k1', ops: ['o4'], inicio: at(1), hh: 6, prioridad: 'alta', cant: 200 });
  mk('r12', R, { parentId: 'r1', nombre: 'Plegado', operacionId: 'k2', ops: ['o5'], inicio: at(2, '13:00'), hh: 5, prioridad: 'alta', cant: 200, preds: ['r11'] });
  mk('r13', R, { parentId: 'r1', nombre: 'Pulido', operacionId: 'k7', ops: ['o7'], inicio: at(3), hh: 14, prioridad: 'alta', cant: 200, preds: ['r12'] });
  mk('r2', R, { orden: 'OV-4512', cliente: 'Avícola del Litoral', nombre: 'TPFR-200-110-020-0015 Eje pelador de mollejas', cant: 4, operacionId: 'k3', ops: ['o3'], inicio: at(1, '14:00'), hh: 12, prioridad: 'media', entrega: day(4) });
  mk('r3', R, { orden: 'OV-4520', cliente: 'Granja San Benito', nombre: 'TPFD-200-140-030-0022 Cuchilla circular Ø150', cant: 30, operacionId: 'k3', ops: ['o9'], inicio: at(0), hh: 18, estado: 'en proceso', avance: 50, hhReal: 10, prioridad: 'media', entrega: day(6) });
  mk('r4', R, { orden: 'OC-0231', cliente: 'Stock', nombre: 'TPFR-210-130-010-0008 Piñón Z18 de transportador', cant: 20, operacionId: 'k4', hh: 16, prioridad: 'baja' });
  mk('r5', R, { orden: 'OC-0232', cliente: 'Stock', nombre: 'TPFR-200-110-020-0040 Buje de bronce Ø40', cant: 50, operacionId: 'k3', hh: 9, prioridad: 'baja' });
  mk('r6', R, { orden: 'OV-4521', cliente: 'Frigorífico El Ceibo', nombre: 'TPFR-120-150-010-0031 Guía de cuello inox', cant: 12, operacionId: 'k2', hh: 7, prioridad: 'alta', entrega: day(5) });
  mk('r7', R, { orden: 'OV-4498', cliente: 'Frigorífico El Ceibo', nombre: 'Tolva de descarga inox', cant: 1, operacionId: 'k5', ops: ['o8'], inicio: `${addDays(B, -5)}T07:00`, hh: 18, estado: 'terminada', avance: 100, hhReal: 21, finReal: `${addDays(B, -4)}T17:00`, entrega: addDays(B, -3) });
  mk('r8', R, { orden: 'OC-0229', cliente: 'Stock', nombre: 'TPFR-200-110-020-0040 Buje de bronce Ø40', cant: 50, operacionId: 'k3', ops: ['o10'], inicio: `${addDays(B, -4)}T07:00`, hh: 9, estado: 'terminada', avance: 100, hhReal: 8, finReal: `${addDays(B, -4)}T16:00` });
  mk('r10', R, { orden: 'OV-4521', cliente: 'Frigorífico El Ceibo', nombre: 'TPFR-200-110-020-0040 Buje de bronce Ø40', cant: 8, operacionId: 'k3', hh: 3, prioridad: 'media', entrega: day(5) });
  mk('t4', P2, { codigo: 'TPFR-200-110-020-0040', nombre: 'Buje de bronce Ø40', cant: 16, operacionId: 'k3', hh: 4 });
  mk('r9', R, { orden: 'OC-0229', cliente: 'Stock', nombre: 'TPFR-210-130-010-0008 Piñón Z18 de transportador', cant: 20, operacionId: 'k4', ops: ['o10'], inicio: `${addDays(B, -3)}T07:00`, hh: 16, estado: 'terminada', avance: 100, hhReal: 19, finReal: `${addDays(B, -2)}T15:00` });
  // historial de meses anteriores, para que las métricas tengan qué mostrar
  const prods = [['TPFR-500-160-010-0112 Dedo desplumador de goma', 'k7', 'm4', 0.08], ['TPFR-200-110-020-0031 Eje de transportador', 'k3', 'm2', 2.4], ['TPFD-210-140-030-0017 Cuchilla de corte de cloaca', 'k4', 'm1', 0.6], ['TPFR-120-150-010-0044 Guía de patas inox', 'k2', 'm1', 1.1], ['TPFD-200-140-030-0052 Rodillo tensor', 'k3', 'm2', 3.2], ['TPFR-300-170-010-0009 Bandeja de goteo', 'k5', 'm1', 4.5]];
  const clis = ['Avícola del Litoral', 'Granja San Benito', 'Frigorífico El Ceibo'];
  let nro = 4400, nst = 200;
  [[5, 3], [4, 5], [3, 4], [2, 6], [1, 5]].forEach(([atras, n]) => { const b = pd(B); const m0 = ds(new Date(b.getFullYear(), b.getMonth() - atras, 1));
    for (let i = 0; i < n; i++) { const oc = i % 3 === 2, c = addDays(m0, 2 + i * 4), [nom, k, mat, kg] = prods[(atras + i) % prods.length], hh = 6 + ((atras * 3 + i * 5) % 13), f = addDays(c, 6 + ((atras + i * 3) % 5) * 6);
      mk('h' + atras + i, R, { orden: oc ? 'OC-0' + (nst++) : 'OV-' + (nro++), cliente: oc ? 'Stock' : clis[(atras + i) % 3], nombre: nom, cant: 5 + i * 10, operacionId: k, ops: ['o' + (1 + (atras + i) % 10)], inicio: `${addDays(c, 1)}T07:00`, hh, estado: 'terminada', avance: 100, hhReal: Math.round(hh * (0.85 + ((atras + i) % 4) * 0.12) * 2) / 2, finReal: `${f}T15:00`, creada: c, material: mat, peso: Math.round(kg * (5 + i * 10) * 10) / 10 }); } });
  // Taller: trabajos para el propio taller
  mk('l1', { tipo: 'proy', proyId: 'p3' }, { nombre: 'Cambio de cilindro hidráulico', operacionId: 'k6', ops: ['o5'], inicio: `${addDays(B, -6)}T07:00`, hh: 6, estado: 'terminada', avance: 100, hhReal: 7, finReal: `${addDays(B, -6)}T15:00` });
  mk('l2', { tipo: 'proy', proyId: 'p3' }, { nombre: 'Engrase y ajuste de guías', operacionId: 'k6', hh: 4 });
  T.forEach(t => { if (!t.id.startsWith('h')) t.creada = t.estado === 'terminada' ? addDays(B, -7) : t.tipo === 'rep' ? addDays(B, -(2 + T.indexOf(t) % 5)) : addDays(B, -10); });
  T.forEach(t => { if (t.codigo) { t.nombre = `${t.codigo} ${t.nombre}`; t.codigo = ''; } });
  S.tareas = T;
  { const b = pd(B), m1 = ds(new Date(b.getFullYear(), b.getMonth() - 1, 3));   // una carga global de ejemplo (el mes pasado, mientras el jefe estaba de viaje)
    S.asignaciones = [{ id: 'g1', opId: 'o1', desde: m1, hasta: addDays(m1, 9), destino: 'p:p1', horas: 35, nota: 'Viaje: armado de la escaldadora' }, { id: 'g2', opId: 'o1', desde: m1, hasta: addDays(m1, 9), destino: 'tl', horas: 10, nota: 'Orden del depósito' }]; }
  // acomodar el ejemplo sin choques y dejar un empuje a la vista
  [...T].filter(t => t.inicio && t.estado !== 'terminada').sort((a, b) => a.inicio < b.inicio ? -1 : 1).forEach(t => { S = patchTask(S, t.id, {}, true); });
  S.tareas = S.tareas.map(t => ({ ...t, empuje: null }));
  S = patchTask(S, 'e21', { hh: 14 }, true);
  S.tareas = S.tareas.map(t => t.estado === 'en proceso' ? { ...t, crono: { acum: Number(t.hhReal) || 0, desde: nowDT() } } : t);
  return S;
}

// ---- Horas disponibles y horas cargadas por operario y por día ----
// Disponible = jornada normal + horas extra habilitadas (0 si falta, es feriado, aún no ingresó o no viene ese día)
// Las salidas a Post Venta no restan: esas horas cuentan como disponibles del operario y se cargan a Post Venta (ver salidasComoCargas)
export const dispDia = (S, op, d) => {
  const f = ausenciaDe(S, op, d); if (f && !f.destino) return 0;
  const s = schedAt(S, d), base = isWork(S, d) ? Math.max(0, (s.out - s.in - s.bm - minFuera(S, op, d, false)) / 60) : 0;
  return base + (f ? 0 : extraDe(S, op, d));
};
// Cada salida a Post Venta suma, día por día, las horas de jornada que el operario estuvo fuera (sin seguimiento fino de horas)
export function salidasComoCargas(S) {
  const out = [];
  (S.ausencias || []).forEach(a => { if (!a.destino || !a.opId || !a.desde) return;
    for (let d = a.desde, i = 0; d <= a.hasta && i < 400; d = addDays(d, 1), i++) { if (noDispDe(S, a.opId, d)) continue;
      const h = solape(jornadaIv(S, d), tramoAus(a, d)) / 60; if (h > 0.001) out.push({ id: 'sal:' + a.id + ':' + d, opId: a.opId, desde: d, hasta: d, destino: a.destino, horas: h, nota: 'Salida a Post Venta', salida: a.id }); } });
  return out;
}
export const cargasTodas = S => (S.asignaciones || []).concat(salidasComoCargas(S));
export const mesSig = k => { let [y, m] = k.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return `${y}-${pad(m)}`; };
// Días en que se reparten las HH reales de una pieza: días hábiles entre su inicio y su fin (real o planificado); si no hay ninguno, el de inicio
export function diasPieza(S, t, r) {
  const ini = t.inicio && t.inicio.slice(0, 10); if (!ini) return [];
  const fin = (t.finReal || (r && r.fin) || t.inicio || '').slice(0, 10);
  const fuera = d => (t.ops || []).some(o => { const a = ausenciaDe(S, o, d); return a && a.destino; });   // día entero en Post Venta: sus horas ya están cargadas ahí
  const out = []; let d = ini; for (let i = 0; i < 400 && d <= (fin >= ini ? fin : ini); i++, d = addDays(d, 1)) if (isWork(S, d) && !fuera(d)) out.push(d);
  return out.length ? out : [ini];
}
// ---- Carga global: horas que se asignan a mano a un operario en un rango de fechas (viajes, vacaciones, datos sin cargar) ----
// destino: 'rep' (Repuestos en general), 'pv' (Post Venta en general), 'tl' (Taller en general) o 'p:<id>' (un proyecto o caso)
export const destinoProy = (S, dst) => String(dst || '').startsWith('p:') ? (S.proyectos || []).find(p => p.id === dst.slice(2)) || null : null;
export const destinoTipo = (S, dst) => dst === 'rep' || dst === 'pv' || dst === 'tl' ? dst : claseP(destinoProy(S, dst));
export const destinoNom = (S, dst) => dst === 'rep' ? 'Repuestos (en general)' : dst === 'pv' ? 'Post Venta (en general)' : dst === 'tl' ? 'Taller (en general)' : (destinoProy(S, dst) || { nombre: 'Proyecto borrado' }).nombre;
// Días entre los que se reparte una carga global: los que el operario tenía horas disponibles; si no tenía ninguno, los hábiles; si tampoco, el primero
export function diasAsig(S, a) {
  const out = [], hab = []; for (let d = a.desde, i = 0; d <= a.hasta && i < 400; d = addDays(d, 1), i++) { if (dispDia(S, a.opId, d) > 0) out.push(d); if (isWork(S, d)) hab.push(d); }
  return out.length ? out : hab.length ? hab : [a.desde];
}
// Lo cargado a cada operario día por día (clave "op|día"): HH reales de las piezas y cargas globales, separado por tipo.
// Las piezas finalizadas ocupan lo que realmente duraron (inicio → fin real; sin fin real, sus HH reales seguidas desde el inicio), tomado de V.load:
// no se reparten en partes iguales entre los días. Lo que todavía no se finalizó (HH reales en curso) sí se reparte entre sus días hábiles.
// Una pieza de varios operarios cuenta lo mismo para cada uno.
// No entran: tercerizadas, finalizadas sin día puntual, piezas sin operario y el cronómetro que todavía corre.
// soloFin: solo las piezas finalizadas (el calendario mensual muestra las demás con lo planificado, ver planDiaria).
export function cargaDiaria(S, V, soloFin = false) {
  const R = {}; const C = (op, d) => R[op + '|' + d] = R[op + '|' + d] || { proy: 0, rep: 0, pv: 0, tl: 0, total: 0, glob: 0, items: [] };
  const prs = new Map((S.proyectos || []).map(p => [p.id, p]));
  S.tareas.forEach(t => { const r = V.D[t.id]; if (!r || r.parent || t.tercerizada || t.sinFecha || (soloFin && t.estado !== 'terminada')) return;
    const real = Math.max(0, Number(t.hhReal) || 0), os = t.ops || []; if (!(real > 0) || !os.length) return;
    if (t.estado === 'terminada') return;   // las finalizadas se toman de V.load (más abajo): ocupan lo que realmente duraron
    const ds_ = diasPieza(S, t, r); if (!ds_.length) return;
    const tipo = t.tipo === 'proy' ? claseP(prs.get(t.proyId)) : 'rep', h = real / ds_.length / os.length;
    const sol = opSolapa(S, t) ? t.operacionId : null;
    os.forEach(o => ds_.forEach(d => { const c = C(o, d); c[tipo] += h; c.total += h; c.items.push({ t: t.id, tipo, h, dias: ds_.length, real, ...(sol ? { sol } : {}) }); })); });
  // Finalizadas: lo que realmente ocuparon (inicio → fin real, o sus HH reales seguidas desde el inicio si no tienen fin real), sin repartir en partes iguales.
  // Sale de la misma carga que dibuja la grilla de Producción (V.load), así las dos pantallas muestran lo mismo.
  const diasDe = {}; Object.keys(V.load || {}).forEach(k => { const [op, d] = k.split('|'); (V.load[k].items || []).forEach(i => { (diasDe[i.id + '|' + op] = diasDe[i.id + '|' + op] || new Set()).add(d); }); });
  Object.entries(V.load || {}).forEach(([k, lc]) => { const [op, d] = k.split('|');
    (lc.items || []).forEach(i => { const t = V.byId[i.id]; if (!t || t.estado !== 'terminada' || t.tercerizada || t.sinFecha) return;
      const real = Math.max(0, Number(t.hhReal) || 0); if (!(real > 0) && !conFinReal(t)) return;
      const tipo = t.tipo === 'proy' ? claseP(prs.get(t.proyId)) : 'rep', c = C(op, d); c[tipo] += i.h; c.total += i.h;
      const ya = c.items.find(z => z.t === t.id);
      if (ya) ya.h += i.h; else c.items.push({ t: t.id, tipo, h: i.h, dias: diasDe[t.id + '|' + op].size, real, ventana: true, sinFin: !conFinReal(t), ...(i.sol ? { sol: i.sol } : {}) }); }); });
  cargasTodas(S).forEach(a => { const h0 = Math.max(0, Number(a.horas) || 0); if (!(h0 > 0) || !a.opId || !a.desde) return;
    const ds_ = diasAsig(S, a), tipo = destinoTipo(S, a.destino), h = h0 / ds_.length;
      ds_.forEach(d => { const c = C(a.opId, d); c[tipo] += h; c.total += h; c.glob += h; c.items.push({ a: a.id, tipo, h, ...(a.salida ? { sal: a.salida } : {}) }); }); });
  // Solapadas: si en un día el operario llevó piezas de dos operaciones solapables (centro de mecanizado y router), esas horas corrieron a la vez:
  // al operario se le cuenta una sola vez (la operación que más horas llevó) y se achican parejo las horas de esas piezas ese día.
  // Las HH de cada pieza (Tiempos y Costos, tablas de proyectos y Estadísticas por proyecto) no se tocan: conservan su tiempo completo.
  Object.values(R).forEach(c => { const g = {}; c.items.forEach(i => { if (i.sol) g[i.sol] = (g[i.sol] || 0) + i.h; });
    const v = Object.values(g); if (v.length < 2) return; const tot = v.reduce((a, b) => a + b, 0), keep = Math.max(...v); if (!(tot - keep > 0.001)) return; const f = keep / tot;
    c.items.forEach(i => { if (!i.sol) return; const nh = i.h * f, dif = i.h - nh; c[i.tipo] -= dif; c.total -= dif; i.hCompleta = i.h; i.h = nh; }); c.solapado = tot - keep; });
  return R;
}

// Lo planificado a cada operario día por día (clave "op|día"), tomado de la misma carga que la Semana de Producción (V.load).
// Solo piezas sin finalizar: mientras no se finaliza, una pieza cuenta con sus horas planificadas en los días que ocupa;
// al finalizarla pasa a contar con sus HH reales (cargaDiaria con soloFin). No entran tercerizadas ni finalizadas sin día puntual.
export function planDiaria(S, V) {
  const R = {}; const prs = new Map((S.proyectos || []).map(p => [p.id, p]));
  Object.entries(V.load || {}).forEach(([k, c]) => { const [op, d] = k.split('|');
    (c.items || []).forEach(i => { const t = V.byId[i.id]; if (!t || t.estado === 'terminada' || t.tercerizada || t.sinFecha || !(i.h > 0.001)) return;
      const tipo = t.tipo === 'proy' ? claseP(prs.get(t.proyId)) : 'rep', h = i.h;
      const x = R[op + '|' + d] = R[op + '|' + d] || { proy: 0, rep: 0, pv: 0, tl: 0, total: 0, items: [] };
      x[tipo] += h; x.total += h;
      const ya = x.items.find(z => z.t === t.id); if (ya) ya.h += h; else x.items.push({ t: t.id, tipo, h, plan: true }); }); });
  // Solapadas: igual que en la Semana, el operario cuenta una sola vez lo que corre a la vez
  Object.entries(R).forEach(([k, x]) => { const [op, d] = k.split('|'); let sol = 0; ['normal', 'extra'].forEach(tu => { sol += (V.load[`${op}|${d}|${tu}`] || {}).solapado || 0; });
    if (sol > 0.001) { const f = Math.max(0, x.total - sol) / x.total; TIPOS_C.forEach(tp => { x[tp] *= f; }); x.total *= f; } });
  return R;
}
const TIPOS_C = ['proy', 'rep', 'pv', 'tl'];

// ---- Estadísticas de horas-hombre (pestaña Estadísticas) ----
// Reparte las HH reales de cada pieza entre los días hábiles que duró (inicio → fin real, o fin planificado) y de ahí saca meses, % y totales.
// Quedan aparte, sin mes: las "HH reales previas" de los proyectos y las piezas finalizadas sin día puntual. Las tercerizadas no cuentan.
// Las cargas globales suman a su destino como si fueran horas reales (repartidas entre los días con horas disponibles del operario).
// Tipos: rep (Repuestos), proy (Proyectos), pv (Post Venta), tl (Taller).
export function estadisticas(S, V, hoy = today()) {
  const G = {}, dia = {}, ops = {}, opers = {};
  const prs = new Map((S.proyectos || []).map(p => [p.id, p]));
  const grupo = t => {
    if (t.tipo !== 'proy') return { k: 'rep', nombre: 'Repuestos', tipo: 'rep' };
    const p = prs.get(t.proyId);
    return { k: t.proyId || '?', nombre: p ? p.nombre : 'Sin proyecto', tipo: claseP(p) };
  };
  const nuevo = g => ({ ...g, hh: 0, plan: 0, previas: 0, sinFecha: 0, glob: 0, ini: null, fin: null, costo: 0, sinTarifa: 0, planCerr: 0, realCerr: 0, ops: {}, opers: {}, dias: {} });
  (S.proyectos || []).forEach(p => { G[p.id] = nuevo({ k: p.id, nombre: p.nombre, tipo: claseP(p) }); G[p.id].previas = Math.max(0, Number(p.hhPrevias) || 0); });
  S.tareas.forEach(t => {
    const r = V.D[t.id]; if (!r || r.parent || t.tercerizada) return;
    const g0 = grupo(t); const g = G[g0.k] = G[g0.k] || nuevo(g0);
    const real = Math.max(0, Number(t.hhReal) || 0), plan = Math.max(0, Number(t.hh) || 0);
    g.plan += plan;
    if (t.estado === 'terminada' && !t.sinFecha && real > 0 && plan > 0) { g.planCerr += plan; g.realCerr += real; }
    const ini = t.inicio && t.inicio.slice(0, 10), fin = (t.finReal || r.fin || t.inicio || '').slice(0, 10);
    if (ini && (!g.ini || ini < g.ini)) g.ini = ini;
    if (fin && (!g.fin || fin > g.fin)) g.fin = fin;
    if (!(real > 0)) return;
    g.hh += real;
    const vh = valorHora(S, t.nombre, t.operacionId);
    if (vh) g.costo += real * vh.valor; else g.sinTarifa += real;
    const ok = t.operacionId || '_'; g.ops[ok] = (g.ops[ok] || 0) + real; ops[ok] = (ops[ok] || 0) + real;
    const os = (t.ops || []); os.forEach(o => { g.opers[o] = (g.opers[o] || 0) + real / os.length; opers[o] = (opers[o] || 0) + real / os.length; });
    if (t.sinFecha || !ini) { g.sinFecha += real; return; }
    const ds_ = diasPieza(S, t, r);
    ds_.forEach(x => { const h = real / ds_.length; g.dias[x] = (g.dias[x] || 0) + h; });
  });
  // cargas globales (y salidas a Post Venta)
  cargasTodas(S).forEach(a => {
    const h = Math.max(0, Number(a.horas) || 0); if (!(h > 0) || !a.opId || !a.desde) return;
    const pr = destinoProy(S, a.destino), tipo = destinoTipo(S, a.destino);
    const k = String(a.destino).startsWith('p:') ? a.destino.slice(2) : a.destino === 'rep' ? 'rep' : a.destino + '-gral';
    const g = G[k] = G[k] || nuevo({ k, nombre: pr ? pr.nombre : String(a.destino).startsWith('p:') ? 'Proyecto borrado' : destinoNom(S, a.destino), tipo });
    g.glob += h; g.hh += h;
    g.ops._glob = (g.ops._glob || 0) + h; ops._glob = (ops._glob || 0) + h;
    g.opers[a.opId] = (g.opers[a.opId] || 0) + h; opers[a.opId] = (opers[a.opId] || 0) + h;
    const ds_ = diasAsig(S, a); ds_.forEach(d => { g.dias[d] = (g.dias[d] || 0) + h / ds_.length; });
    if (!g.ini || a.desde < g.ini) g.ini = a.desde; const af = a.hasta || a.desde; if (!g.fin || af > g.fin) g.fin = af;
  });
  // costo de las horas de carga global: el costo medio por HH de las piezas del mismo grupo (si no tiene, quedan sin tarifa)
  Object.values(G).forEach(g => { if (!(g.glob > 0)) return; const hT = g.hh - g.glob - g.sinTarifa, vm = hT > 0 ? g.costo / hT : 0; if (vm > 0) g.costo += g.glob * vm; else g.sinTarifa += g.glob; });
  // meses y totales de planta
  const mes = {}; const M = (k) => mes[k] = mes[k] || { rep: 0, proy: 0, pv: 0, tl: 0, total: 0, costo: 0, disp: 0, sinCargar: 0, exceso: 0, glob: 0 };
  Object.values(G).forEach(g => {
    const vhMed = g.hh - g.sinTarifa > 0 ? g.costo / (g.hh - g.sinTarifa) : 0;   // costo medio por HH de este grupo, para repartir por mes
    Object.entries(g.dias).forEach(([d, h]) => { const m = M(d.slice(0, 7)); m[g.tipo] += h; m.total += h; m.costo += h * vhMed; dia[d] = (dia[d] || 0) + h; });
  });
  cargasTodas(S).forEach(a => { const h = Math.max(0, Number(a.horas) || 0); if (!(h > 0) || !a.opId || !a.desde) return; const ds_ = diasAsig(S, a); ds_.forEach(d => { M(d.slice(0, 7)).glob += h / ds_.length; }); });
  // horas disponibles, sin cargar y cargadas de más (operarios activos, día por día, solo hasta hoy). Se cuentan también los meses sin horas cargadas.
  const ult = hoy.slice(0, 7), m0 = Object.keys(mes).sort()[0];
  if (m0) for (let k = m0, i = 0; k <= ult && i < 240; k = mesSig(k), i++) M(k);
  const meses = Object.keys(mes).sort();
  // por operario y por mes: lo cargado en cada tipo (mismo reparto que el calendario mensual de Operarios), lo disponible, lo sin cargar y lo cargado de más
  const opMes = {}; const OM = (o, k) => { const a = opMes[o] = opMes[o] || {}; return a[k] = a[k] || { rep: 0, proy: 0, pv: 0, tl: 0, total: 0, disp: 0, sinCargar: 0, exceso: 0 }; };
  if (meses.length) {
    const CD = cargaDiaria(S, V), act = (S.operarios || []).filter(o => o.activo !== false);
    Object.entries(CD).forEach(([key, c]) => { const i = key.lastIndexOf('|'), om = OM(key.slice(0, i), key.slice(i + 1, i + 8)); om.rep += c.rep; om.proy += c.proy; om.pv += c.pv; om.tl += c.tl; om.total += c.total; });
    meses.forEach(k => { if (k > ult) return;
      for (let d = `${k}-01`; d.slice(0, 7) === k && d <= hoy; d = addDays(d, 1)) act.forEach(o => { const dp = dispDia(S, o.id, d), c = CD[o.id + '|' + d], cg = c ? c.total : 0; mes[k].disp += dp; mes[k].sinCargar += Math.max(0, dp - cg); mes[k].exceso += Math.max(0, cg - dp);
        const om = OM(o.id, k); om.disp += dp; om.sinCargar += Math.max(0, dp - cg); om.exceso += Math.max(0, cg - dp); }); });
  }
  // ventana de cada proyecto: del primer inicio al último fin, qué % de las HH de toda la planta fue para él
  const grupos = Object.values(G).filter(g => g.hh > 0 || g.previas > 0 || g.plan > 0).map(g => {
    let vent = 0, propio = 0;
    if (g.tipo !== 'rep' && g.ini && g.fin) { Object.entries(dia).forEach(([d, h]) => { if (d >= g.ini && d <= g.fin) vent += h; }); Object.entries(g.dias).forEach(([d, h]) => { if (d >= g.ini && d <= g.fin) propio += h; }); }
    const { dias, ...r } = g; return { ...r, total: g.hh + g.previas, ventana: vent, propio, pct: vent > 0 ? propio / vent * 100 : null, desvio: g.planCerr > 0 ? (g.realCerr - g.planCerr) / g.planCerr * 100 : null };
  }).sort((a, b) => b.total - a.total);
  const sumT = k => grupos.filter(g => g.tipo === k).reduce((a, g) => a + g.total, 0);
  return { meses, mes, opMes, grupos, ops, opers, totales: { rep: sumT('rep'), proy: sumT('proy'), pv: sumT('pv'), tl: sumT('tl') }, sinFecha: grupos.reduce((a, g) => a + g.sinFecha + g.previas, 0) };
}

// ---- Recetas (17/12): un producto final (código) y las piezas que lo forman, en varios niveles, como el árbol de un proyecto ----
// S.recetas = [{ id, k: claveCod del producto, nombre, op: operación del trabajo propio del producto ('' = sin trabajo propio), items: [nodo] }]
// nodo = { id, nombre, cant: por 1 unidad de su padre, op: operación ('' = la del historial; en un nodo con hijas, '' = sin trabajo propio), items: [nodo] }
// Al cargar un repuesto (+ Repuesto o Importar repuestos) cuyo código tiene receta, se arma solo el árbol. En Repuestos las cantidades son totales:
// cada hija lleva su cantidad por unidad × la cantidad de su padre (la de la OV/OC, o lo que Restan si se cargó).
export const recetaDe = (S, nombre) => { const k = claveCod(nombre); return k ? (S.recetas || []).find(r => r.k === k) || null : null; };
export const recetaN = l => (l || []).reduce((a, x) => a + 1 + recetaN(x.items), 0);   // cuántas piezas tiene (todos los niveles)
export const recetaNiv = l => (l || []).reduce((a, x) => Math.max(a, 1 + recetaNiv(x.items)), 0);
const cantRec = (c, m) => Math.round((Number(c) || 1) * m * 1000) / 1000;
// tareas nuevas de un nodo y sus hijas (base: datos de la OV/OC que heredan)
function nodoTareas(S, n, parentId, mult, rec, base, out) {
  const conHijas = (n.items || []).length > 0;
  const t = { ...blankTask('rep'), ...base, parentId, nombre: n.nombre, cant: cantRec(n.cant, mult), operacionId: n.op || '', receta: rec.id, rid: n.id };
  if (!conHijas || n.op) Object.assign(t, autoCompletar(S, t, true)); else t.hh = 0;
  out.push(t); (n.items || []).forEach(h => nodoTareas(S, h, t.id, t.cant, rec, base, out));
  return t;
}
const baseOV = r => ({ orden: r.orden || '', cliente: r.cliente || '', entrega: r.entrega || '', prioridad: r.prioridad || 'media', creada: r.creada || today(), turno: r.turno || 'ambos' });
const multOV = r => { const c = Math.max(1, Number(r.cant) || 1), q = restanDe(r); return q > 0 && q < c ? q : c; };
// Desglosa un repuesto recién cargado. No toca uno que ya tiene hijas. Si el producto tiene trabajo propio, va en una hija con su nombre (la OV/OC queda como grupo).
export function desglosar(S, rootId) {
  const r = S.tareas.find(x => x.id === rootId), rec = r && r.tipo === 'rep' && !r.parentId ? recetaDe(S, r.nombre) : null;
  if (!rec || !(rec.items || []).length || S.tareas.some(x => x.parentId === rootId)) return { S, n: 0 };
  const out = [], base = baseOV(r), m = multOV(r);
  let pid = r.id;
  if (rec.op) { const a = { ...blankTask('rep'), ...base, parentId: r.id, nombre: r.nombre, cant: m, operacionId: rec.op, receta: rec.id, rid: 'raiz' }; Object.assign(a, autoCompletar(S, a, true)); out.push(a); pid = a.id; }
  rec.items.forEach(n => nodoTareas(S, n, pid, m, rec, base, out));
  const rr = { ...r, receta: rec.id, hh: 0, ops: [], inicio: null, operacionId: '', opAuto: false };   // la OV/OC pasa a ser el grupo: las horas van en sus piezas
  return { S: conOpsFicha({ ...S, tareas: [...S.tareas.map(x => x.id === r.id ? rr : x), ...out] }, out.map(t => t.id)), n: out.length };
}
// Arma una receta a partir de un repuesto ya cargado con sus hijas (cantidades por unidad de su padre)
export function recetaDesdeTarea(S, rootId) {
  const r = S.tareas.find(x => x.id === rootId); if (!r) return null;
  const kids = id => S.tareas.filter(x => x.parentId === id && !x.parte && !x.corte);
  const nodo = (t, cantPadre) => { const hs = kids(t.id); return { id: uid(), nombre: nomBase(t.nombre), cant: Math.round((Number(t.cant) || 1) / Math.max(1, cantPadre) * 1000) / 1000 || 1, op: hs.length ? (Number(t.hh) > 0 ? t.operacionId || '' : '') : t.operacionId || '', items: hs.map(h => nodo(h, Number(t.cant) || 1)) }; };
  let hs = kids(r.id), op = '', cp = Number(r.cant) || 1;
  if (hs.length === 1 && claveCod(hs[0].nombre) === claveCod(r.nombre)) { op = Number(hs[0].hh) > 0 ? hs[0].operacionId || '' : ''; cp = Number(hs[0].cant) || cp; hs = kids(hs[0].id); }   // trabajo propio del producto en una hija con su mismo código
  return { id: uid(), k: claveCod(r.nombre), nombre: nomBase(r.nombre), op, items: hs.map(h => nodo(h, cp)) };
}
// Lleva el cambio de una receta a los repuestos sin finalizar que se armaron con ella. Lo empezado (en proceso, con horas, finalizado) no se toca: se lista.
const empezadaR = (S, t) => !esPend(t) || Number(t.hhReal) > 0 || llevado(S, t) > 0 || !!t.partes;
export function aplicarReceta(S, rec) {
  const ovs = []; let W = S;
  const roots = S.tareas.filter(r => r.tipo === 'rep' && !r.parentId && r.receta === rec.id);
  roots.forEach(r0 => {
    const r = W.tareas.find(x => x.id === r0.id); if (!r) return;
    const desc = id => W.tareas.filter(x => x.parentId === id);
    const subEmp = t => empezadaR(W, t) || desc(t.id).some(subEmp);
    const arbol = W.tareas.filter(x => x.id !== r.id && V_raiz(W, x) === r.id);
    if (!arbol.length || arbol.every(x => x.estado === 'terminada')) return;   // ya está todo finalizado: no se toca
    const res = { id: r.id, orden: r.orden, cliente: r.cliente, nombre: r.nombre, nuevas: 0, cambiadas: 0, borradas: 0, noTocadas: [] };
    const base = baseOV(r), m = multOV(r);
    let pid = r.id; const raiz = desc(r.id).find(x => x.rid === 'raiz');
    if (raiz) { pid = raiz.id; if (!empezadaR(W, raiz) && raiz.operacionId !== (rec.op || '')) { W = patchSimple(W, raiz.id, { operacionId: rec.op || '' }); res.cambiadas++; } }
    const sync = (items, parentId, mult) => {
      const ex = desc(parentId).filter(x => x.receta === rec.id && x.rid && x.rid !== 'raiz');
      (items || []).forEach(n => {
        const t = ex.find(x => x.rid === n.id);
        if (!t) { const out = []; nodoTareas(W, n, parentId, mult, rec, base, out); W = conOpsFicha({ ...W, tareas: [...W.tareas, ...out] }, out.map(x => x.id)); res.nuevas += out.length; return; }
        const c = cantRec(n.cant, mult), patch = {};
        if (Number(t.cant) !== c) patch.cant = c; if (nomBase(t.nombre) !== n.nombre) patch.nombre = n.nombre; if ((n.op || '') && t.operacionId !== n.op) patch.operacionId = n.op;
        if (Object.keys(patch).length) { if (empezadaR(W, t)) res.noTocadas.push(t.nombre + ' (ya empezada: no se cambió)'); else { const nt = { ...t, ...patch }; if (patch.cant || patch.operacionId) Object.assign(patch, autoCompletar(W, nt, true)); W = patchSimple(W, t.id, patch); res.cambiadas++; } }
        sync(n.items, t.id, empezadaR(W, t) ? Number(t.cant) || 1 : c);
      });
      ex.filter(x => !(items || []).some(n => n.id === x.rid)).forEach(x => { if (subEmp(x)) res.noTocadas.push(x.nombre + ' (ya no va en la receta, pero está empezada: no se borró)'); else { const n0 = W.tareas.length; W = delTask(W, x.id); res.borradas += n0 - W.tareas.length; } });
    };
    sync(rec.items, pid, raiz ? Number(raiz.cant) || m : m);
    if (rec.op && !raiz) res.noTocadas.push('El trabajo propio del producto no se agregó: esta OV/OC se armó sin él');
    if (res.nuevas || res.cambiadas || res.borradas || res.noTocadas.length) ovs.push(res);
  });
  return { S: W, ovs };
}
const V_raiz = (S, t) => { let x = t, n = 0; while (x && x.parentId && n++ < 50) x = S.tareas.find(y => y.id === x.parentId); return x ? x.id : null; };
const patchSimple = (S, id, p) => ({ ...S, tareas: S.tareas.map(x => x.id === id ? { ...x, ...p } : x) });

// Costo estimado de una receta (17/12): cada pieza con su tiempo por unidad (promedio real o de su familia → cotización) y su material de la ficha.
// Devuelve el árbol con lo de cada pieza (por 1 unidad de esa pieza) y el total por 1 unidad del producto; falta: lo que no se pudo estimar.
export function estimarPieza(S, nombre, op, stk) {
  const k = claveCod(nombre), hi = historial(S, nombre), q = hi && hi.porUnidad > 0 ? null : cotDe(S, k), fo = fichaOps(S, k);
  const opId = op || (fo.length ? fo[0].operacionId : '') || (hi && hi.operacionId) || (q && q.operacionId) || (codOp(S, nombre) || {}).operacionId || '';
  let hu = hi && hi.porUnidad > 0 ? hi.porUnidad : q ? q.hu : null, fuente = hi && hi.porUnidad > 0 ? (hi.fam ? 'familia' : 'promedio') : q ? 'cotización' : '';
  let mo = null; const falta = [];
  if (hu == null && fo.length && fo.every(o => Number(o.hhU) > 0)) { hu = fo.reduce((a, o) => a + Number(o.hhU), 0); fuente = 'ficha'; }   // tiempos por operación cargados en la ficha
  if (fuente === 'ficha') { let ok = true; mo = fo.reduce((a, o) => { const v = valorHora(S, nombre, o.operacionId); if (!v) ok = false; return a + (v ? Number(o.hhU) * v.valor : 0); }, 0); if (!ok) falta.push('tarifa'); }
  const c = costoProp(S, { k, nombre, cant: 1, hh: hu || 0, operacionId: opId }, stk);
  if (mo == null) mo = hu != null ? c.mo : 0;
  if (hu == null) falta.push('horas'); else if (fuente !== 'ficha') falta.push(...c.falta.filter(x => x === 'tarifa'));
  falta.push(...c.falta.filter(x => x !== 'tarifa'));
  return { k, hu, fuente, opId, mo, mat: c.mat, matNom: c.matNom, unit: mo + c.mat, falta: [...new Set(falta)] };
}
export function estimarReceta(S, rc, stk) {
  const nodo = (n, mult) => { const conH = (n.items || []).length > 0, e = conH && !n.op ? { k: claveCod(n.nombre), hu: 0, mo: 0, mat: 0, unit: 0, falta: [], fuente: 'agrupa', opId: '' } : estimarPieza(S, n.nombre, n.op, stk);
    if (conH && n.op && e.fuente !== 'ficha' && e.fuente !== 'cotización') { e.hu = null; e.mo = 0; e.unit = e.mat; e.falta = [...new Set(['horas propias', ...e.falta.filter(x => x !== 'horas')])]; e.fuente = ''; }   // el promedio de un ensamblaje ya incluye a sus hijas: su trabajo propio se estima aparte
    if (conH) e.falta = e.falta.filter(x => x === 'horas propias' || x === 'tarifa');   // un ensamblaje no necesita material propio (lo traen sus hijas)
    const items = (n.items || []).map(h => nodo(h, Number(h.cant) || 1));
    const huT = (e.hu || 0) + items.reduce((a, h) => a + h.huT * h.cant, 0), unitT = e.unit + items.reduce((a, h) => a + h.unitT * h.cant, 0);
    return { ...e, id: n.id, nombre: n.nombre, cant: Number(n.cant) || 1, items, huT, unitT, faltaT: [...new Set([...e.falta, ...items.flatMap(h => h.faltaT.length ? [h.nombre] : [])])], faltaN: (e.falta.length ? 1 : 0) + items.reduce((a, h) => a + h.faltaN, 0) };
  };
  const raiz = nodo({ id: 'raiz', nombre: rc.nombre, cant: 1, op: rc.op, items: rc.items }, 1);
  return raiz;
}
// Operaciones por defecto de una pieza (17/12): [{ operacionId, hhU }] en su ficha (hhU = horas estimadas por unidad, opcional)
export const fichaOps = (S, k) => { const f = k ? fichaDe(S, k) : null; return (f && Array.isArray(f.ops) ? f.ops : []).filter(o => o && o.operacionId); };
// Vincula una OV/OC ya cargada a la receta de su código (17/12): sin hijas, la desglosa; con hijas, empareja por código cada nivel, marca las coincidentes
// y agrega las piezas de la receta que falten. Lo que no está en la receta queda como está.
export function vincularReceta(S, rootId) {
  const r = S.tareas.find(x => x.id === rootId), rc = r && r.tipo === 'rep' && !r.parentId ? recetaDe(S, r.nombre) : null;
  if (!rc) return { S, ok: false };
  const kids = id => S.tareas.filter(x => x.parentId === id && !x.parte && !x.corte);
  if (!kids(r.id).length) { const d = desglosar(S, rootId); return { S: d.S, ok: true, desglose: true, nuevas: d.n, vinc: 0, sueltas: [] }; }
  let W = S; const marcas = {}, out = [], sueltas = [], base = baseOV(r), m = multOV(r);
  let pid = r.id, multP = m; const ks = kids(r.id);
  if (rc.op) { const a = ks.length === 1 && claveCod(ks[0].nombre) === claveCod(r.nombre) ? ks[0] : null; if (a) { marcas[a.id] = 'raiz'; pid = a.id; multP = Number(a.cant) || m; } }
  const sync = (items, parentId, mult) => { const ex = kids(parentId).filter(x => !marcas[x.id]), usados = new Set();
    (items || []).forEach(n => { const t = ex.find(x => !usados.has(x.id) && claveCod(x.nombre) === claveCod(n.nombre));
      if (t) { usados.add(t.id); marcas[t.id] = n.id; sync(n.items, t.id, Number(t.cant) || cantRec(n.cant, mult)); }
      else nodoTareas(W, n, parentId, mult, rc, base, out); });
    ex.filter(x => !usados.has(x.id)).forEach(x => sueltas.push(x.nombre)); };
  sync(rc.items, pid, multP);
  W = conOpsFicha({ ...W, tareas: [...W.tareas.map(x => x.id === r.id ? { ...x, receta: rc.id } : marcas[x.id] ? { ...x, receta: rc.id, rid: marcas[x.id] } : x), ...out] }, out.map(x => x.id));
  return { S: W, ok: true, desglose: false, nuevas: out.length, vinc: Object.keys(marcas).length, sueltas };
}

// Piezas nuevas con varias operaciones por defecto en su ficha (17/12): la primera queda como la operación de la pieza y las demás se suman como procesos
// (partes que arrancan cuando termina la anterior), con las horas por unidad de la ficha si están cargadas. Solo piezas pendientes, sin hijas ni procesos.
export function conOpsFicha(S, ids) {
  let W = S;
  (ids || []).forEach(id => {
    const t = W.tareas.find(x => x.id === id); if (!t || t.parte || t.partes || t.corte || !esPend(t) || W.tareas.some(x => x.parentId === id)) return;
    const fo = fichaOps(W, claveCod(t.nombre)); if (!fo.length) return;
    const u = unidadesDe(t), hu = o => Number(o.hhU) > 0 ? Math.round(Number(o.hhU) * u * 100) / 100 : 0;
    const p = { operacionId: fo[0].operacionId, opAuto: false, ...(fo[0].nom ? { procNom: fo[0].nom } : {}) }; if (hu(fo[0]) > 0 && fo.length > 1) p.hh = hu(fo[0]); else if (hu(fo[0]) > 0 && !(Number(t.hh) > 0)) p.hh = hu(fo[0]);
    W = { ...W, tareas: W.tareas.map(x => x.id === id ? { ...x, ...p } : x) };
    fo.slice(1).forEach(o => { W = agregarProceso(W, id, { operacionId: o.operacionId, hh: hu(o), nom: o.nom }); });
  });
  return W;
}
// Borrador de cotización a partir de una receta (17/12): el producto con su trabajo propio y sus piezas como subítems en varios niveles,
// horas por 1 conjunto con lo estimado de cada pieza (promedio real, familia, cotización o ficha).
export function cotDesdeReceta(S, rc, stk) {
  const e = estimarReceta(S, rc, stk), r2_ = x => Math.round(x * 100) / 100;
  const nodo = (n, en, abs) => ({ id: uid(), nombre: n.nombre, cant: Number(n.cant) || 1, operacionId: n.op || en.opId || '', material: '', peso: '', hh: en.hu > 0 ? r2_(en.hu * abs) : '', items: (n.items || []).map((h, i) => nodo(h, en.items[i], abs * (Number(h.cant) || 1))) });
  return { v: 2, hhPor: 'unidad', nombre: rc.nombre, cant: 1, operacionId: rc.op || '', material: '', peso: '', hh: e.hu > 0 ? r2_(e.hu) : '', desg: (rc.items || []).map((n, i) => nodo(n, e.items[i], Number(n.cant) || 1)) };
}

// ---- Cerrar en lote con piezas encadenadas (18/12) ----
// Reparto de las horas reales totales T entre las piezas del lote. base: 'fam' (estimación de la familia), 'cant', 'plan' o 'igual'.
// T = null: cada pieza queda con lo que ya lleva.
export function repartoLote(S, lista, T, base) {
  const n2 = v => Math.round(v * 100) / 100;
  const llev = t => { const l = llevado(S, t); return l > 0 ? l : Number(t.hhReal) || 0; };
  if (T === null || T === undefined) return lista.map(llev);
  const estFam = t => { const hi = historial(S, t.nombre); return hi && hi.fam && hi.porUnidad > 0 ? hi.porUnidad * unidadesDe(t) : Number(t.hh) || 0; };
  const w = t => base === 'cant' ? Math.max(1, Number(t.cant) || 1) : base === 'plan' ? Number(t.hh) || 0 : base === 'fam' ? estFam(t) : 1;
  const ws = lista.map(w), W = ws.reduce((a, x) => a + x, 0); let acum = 0;
  return lista.map((t, i) => { const v = i === lista.length - 1 ? n2(T - acum) : n2(W > 0 ? T * ws[i] / W : T / lista.length); acum += v; return v; });
}
const _mi = dt => Date.parse(dt + ':00Z') / 60000, _dm = m => new Date(m * 60000).toISOString().slice(0, 16);
// Primer momento desde el que entran "horas" de trabajo antes de "fin" (busca hacia atrás)
function inicioParaTerminar(S, fin, horas, turno, ops) {
  if (!(horas > 0)) return fin;
  let lo = _mi(fin) - 400 * 1440, hi = _mi(fin);
  for (let i = 0; i < 40 && hi - lo > 1; i++) { const m = Math.floor((lo + hi) / 2); if (workBetween(S, _dm(m), fin, turno, ops) >= horas - 1 / 120) lo = m; else hi = m; }
  return normStart(S, _dm(lo), turno, ops);
}
// Grupos de la cadena: un operario (o los mismos operarios) y turno
const claveGrupoLote = t => (t.turno === 'extra' ? 'x' : 'n') + '|' + [...(t.ops || [])].sort().join(',');
// Cuándo arrancó cada grupo del lote y cuántas horas de trabajo hay desde ahí hasta el cierre (23/12). inicio (opcional): el inicio real
// que puso el usuario, vale para todos; si no, el primer inicio de cada grupo. cap = horas de calendario según el horario laboral
// (sin descansos); si todo cayó fuera del horario, las del reloj (reloj: true). ini = null si no hay inicio o es posterior al cierre.
export function ventanasLote(S, lista, cierre, inicio) {
  const grupos = new Map();
  lista.forEach(t => { const k = claveGrupoLote(t); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(t); });
  return [...grupos].map(([k, ts]) => { const ops = ts[0].ops || [], turno = ts[0].turno, p = inicio || ts.map(t => t.inicio).filter(Boolean).sort()[0] || null;
    if (!p || !cierre || p >= cierre) return { k, ts, ini: null, cap: 0, nOp: Math.max(1, ops.length) };
    const w = workBetween(S, p, cierre, turno, ops), reloj = !(w > 0);
    return { k, ts, ini: p, cap: reloj ? (_mi(cierre) - _mi(p)) / 60 : w, reloj, nOp: Math.max(1, ops.length) }; });
}
// Horas reales de cada pieza cuando no se escribe el total (23/12): si todas ya llevan horas y entran entre el inicio y el cierre, quedan esas;
// si no, se reparte lo que hay entre el inicio y el cierre. Devuelve { hs, ventana: true si salen del inicio y el cierre }.
export function horasLote(S, lista, cierre, inicio, base) {
  const ll = repartoLote(S, lista, null, base), vs = ventanasLote(S, lista, cierre, inicio);
  if (vs.some(v => !v.ini)) return { hs: ll, ventana: false };
  const entra = lista.every((t, i) => ll[i] > 0) && vs.every(v => v.ts.reduce((a, t) => a + ll[lista.indexOf(t)], 0) <= v.cap * v.nOp + 0.02);
  if (entra) return { hs: ll, ventana: false };
  const hs = lista.map(() => 0);
  vs.forEach(v => repartoLote(S, v.ts, r2(v.cap * v.nOp), base).forEach((h, i) => { hs[lista.indexOf(v.ts[i])] = h; }));
  return { hs, ventana: true };
}
// Ubica las piezas una detrás de la otra: por operario (y turno), en el orden del inicio planificado, desde el inicio de la primera
// (o desde "inicio", el inicio real que puso el usuario), cada una con sus horas reales (sin horas reales, sus horas planificadas).
// 23/12: el lote nunca sale de entre el inicio y el cierre. Si las horas no entran, se achica lo que ocupa cada una en proporción
// (apretada: true); antes la cadena se corría entera hacia atrás, cambiaba el inicio y pisaba lo anterior del operario.
// hastaCierre: la última termina justo en el cierre (el usuario puso la hora de fin). Solo si no hay un inicio anterior al cierre
// se ubica hacia atrás desde el cierre (corrida: true).
// items: [{ id, h }]. Devuelve [{ id, ini, fin, h, corrida, apretada }] en el orden de la cadena.
export function cadenaLote(S, items, cierre, { inicio, hastaCierre } = {}) {
  const ts = items.map((it, k) => ({ it, k, t: S.tareas.find(x => x.id === it.id) })).filter(z => z.t);
  const out = [];
  for (const v of ventanasLote(S, ts.map(z => z.t), cierre, inicio)) {
    const g = v.ts.map(t => ts.find(z => z.t === t));
    g.sort((a, b) => (a.t.inicio || '9999') < (b.t.inicio || '9999') ? -1 : (a.t.inicio || '9999') > (b.t.inicio || '9999') ? 1 : a.k - b.k);
    const t0 = g[0].t, ops = t0.ops || [], turno = t0.turno;
    const dur = z => { const h = Number(z.it.h) || 0; return (h > 0 ? h : Number(z.t.hh) || 0) / v.nOp; };
    let ds_ = g.map(dur), tot = ds_.reduce((a, x) => a + x, 0), ini = v.ini, corrida = false, apretada = false, fijo = false;
    if (ini) {
      apretada = tot > v.cap + 0.02; fijo = apretada || !!hastaCierre || tot > v.cap - 0.02;
      if (!(tot > 0)) { ds_ = g.map(() => 1); tot = g.length; fijo = true; }
      if (fijo) { ds_ = ds_.map(x => x * v.cap / tot); tot = v.cap; }
    } else { ini = cierre ? inicioParaTerminar(S, cierre, tot, turno, ops) : null; corrida = true; fijo = true; }
    if (!ini) { g.forEach(z => out.push({ id: z.t.id, ini: z.t.inicio, fin: cierre, h: z.it.h, corrida: false, apretada: false })); continue; }
    // cada corte se calcula desde el inicio (no sumando redondeos de a un minuto)
    const en = h => v.reloj ? _dm(_mi(ini) + Math.round(h * 60)) : h > 0 ? addWork(S, ini, h, turno, ops).end : ini;
    let acum = 0, cur = ini;
    g.forEach((z, i) => { acum += ds_[i]; let f = i === g.length - 1 && fijo ? cierre : en(acum); if (f > cierre) f = cierre;
      let a = i === 0 || v.reloj ? cur : normStart(S, cur, turno, ops); if (a > f) a = f;
      out.push({ id: z.t.id, ini: a, fin: f, h: z.it.h, corrida, apretada }); cur = f; });
  }
  return out;
}
// Lo que ya se hizo o está en curso con los mismos operarios y se pisa con el lote (23/12): para avisar antes de cerrarlo.
// Lo pendiente no cuenta: se corre solo. Devuelve [{ op, tarea, ini, fin }].
export function pisadasLote(S, cad) {
  const ids = new Set(cad.map(c => c.id)), ahora = nowDT(), out = new Map();
  cad.forEach(c => { const t = S.tareas.find(x => x.id === c.id); if (!t || !c.ini || !c.fin) return;
    S.tareas.forEach(x => { if (ids.has(x.id) || out.has(x.id) || !x.inicio || x.tercerizada || !isLeaf(S, x.id) || !choque(x.turno, t.turno) || solapan(S, x, t)) return;
      const hecha = conFinReal(x); if (!hecha && !corriendo(x)) return;
      const op = (t.ops || []).find(o => (x.ops || []).includes(o)); if (!op) return;
      const fin = hecha ? x.finReal : ahora; if (x.inicio < c.fin && fin > c.ini) out.set(x.id, { op, tarea: x, ini: x.inicio, fin: hecha ? fin : null }); }); });
  return [...out.values()].sort((a, b) => a.ini < b.ini ? -1 : 1);
}
// Cierra las piezas del lote. modo: 'hoy' (cierre = ahora), 'otra' (cierre = fecha) o 'sin' (sin fecha puntual, no se encadenan).
// inicio (opcional): inicio real del lote.
export function cerrarLote(S, items, modo, fecha, inicio) {
  const marcar = s => ({ ...s, tareas: s.tareas.map(x => items.some(it => it.id === x.id) && x.lote ? { ...x, loteCerrado: true } : x) });
  if (modo === 'sin') return marcar(items.reduce((a, it) => finalizarSinFecha(a, it.id, it.h), S));
  const cierre = modo === 'hoy' ? nowDT() : fecha, S0 = S;
  const plan = {}; items.forEach(it => { const t = S.tareas.find(x => x.id === it.id); plan[it.id] = t && t.inicio && t.estado !== 'terminada' && isLeaf(S, t.id) ? finOf(S, t) : null; });
  const cad = cadenaLote(S, items, cierre, { inicio, hastaCierre: modo === 'otra' }); let S1 = S;
  cad.forEach(c => { S1 = finalizar(S1, c.id, c.h); S1 = { ...S1, tareas: S1.tareas.map(x => x.id === c.id ? { ...x, inicio: c.ini || x.inicio, finReal: c.fin, realFin: !!(c.ini && c.fin && c.ini < c.fin), empuje: null } : x) }; });
  // lo que venía detrás de cada operario se corre o se adelanta según el fin de su última pieza del lote (con otra fecha, solo se corre lo que quedaría pisado)
  const ult = new Map(); cad.forEach(c => { const t = S1.tareas.find(x => x.id === c.id), key = claveGrupoLote(t), g = ult.get(key) || { fp: null }; ult.set(key, { c, fp: plan[c.id] && (!g.fp || plan[c.id] > g.fp) ? plan[c.id] : g.fp }); });
  for (const { c, fp } of ult.values()) if (fp && (modo === 'hoy' || c.fin > fp)) S1 = trasCerrar(S1, S0, c.id, fp).S;
  { const enCurso = new Map(S0.tareas.filter(corriendo).map(t => [t.id, t]));   // lo que está corriendo ya empezó: su hora de inicio no se toca (23/12)
    S1 = { ...S1, tareas: S1.tareas.map(x => { const o = enCurso.get(x.id); return o && corriendo(x) && x.inicio !== o.inicio ? { ...x, inicio: o.inicio, empuje: o.empuje } : x; }) }; }
  return marcar(S1);
}
// Cierre automático: si ya no queda ninguna pieza abierta del lote, reparte el total de horas reales (según la familia o, si no todas
// tienen, según la cantidad) y las encadena entre el inicio de la primera y el fin real de la última, sin salirse de ahí. Devuelve null si no corresponde.
export function cerrarLoteAuto(S, loteId) {
  const ts = S.tareas.filter(t => t.lote === loteId && !t.tercerizada && hojaReal(S, t.id));
  if (ts.length < 2 || ts.some(t => t.estado !== 'terminada') || ts.some(t => t.loteCerrado)) return null;
  const lista = ts.filter(t => !t.sinFecha && t.finReal); if (lista.length < 2) return null;
  const T = r2(lista.reduce((a, t) => a + (Number(t.hhReal) || 0), 0));
  const kf = t => claveCod((t.nombre || '').replace(/\s*\(parte \d+\)\s*$/i, ''));
  const base = lista.every(t => familiaDe(S, kf(t))) ? 'fam' : 'cant';
  const hs = repartoLote(S, lista, T, base), cierre = lista.map(t => t.finReal).sort().pop();
  const cad = cadenaLote(S, lista.map((t, i) => ({ id: t.id, h: hs[i] })), cierre);
  const S1 = { ...S, tareas: S.tareas.map(x => { const c = cad.find(y => y.id === x.id); return c ? { ...x, hhReal: c.h, crono: { acum: c.h, desde: null }, inicio: c.ini || x.inicio, finReal: c.fin, realFin: !!(c.ini && c.fin && c.ini < c.fin), empuje: null, loteCerrado: true } : x.lote === loteId ? { ...x, loteCerrado: true } : x; }) };
  return { S: S1, n: lista.length, T, base, apretada: cad.some(c => c.apretada), nom: (ts[0].loteNom || 'Lote') };
}
// De dónde viene una tarea (18/12): tipo (Proyecto / Post Venta / Taller / Repuesto) y origen (nombre del proyecto o caso, u OV/OC · cliente)
export function origenDe(S, t) {
  if (!t) return { tipo: '', origen: '' };
  const byId = id => S.tareas.find(x => x.id === id); let r = t, g = 0; while (r.parentId && byId(r.parentId) && g++ < 50) r = byId(r.parentId);
  if (t.tipo === 'rep') return { tipo: 'Repuesto', origen: [r.orden, r.cliente].filter(Boolean).join(' · ') || 'Sin OV/OC' };
  const p = (S.proyectos || []).find(x => x.id === t.proyId), TIPO = { pv: 'Post Venta', tl: 'Taller', proy: 'Proyecto' };
  return p ? { tipo: TIPO[claseP(p)], origen: p.nombre } : { tipo: 'Sin proyecto', origen: '(proyecto que ya no existe)' };
}
// La misma pieza (por código) pendiente en otros lugares, fuera de "ids": para sugerir sumarla a un lote (18/12)
export function mismasPiezasFuera(S, ids) {
  const set = new Set(ids), kk = t => claveCod((t.nombre || '').replace(/\s*\(parte \d+\)\s*$/i, ''));
  const cods = new Set(ids.map(id => S.tareas.find(x => x.id === id)).filter(Boolean).map(kk));
  return S.tareas.filter(t => !set.has(t.id) && t.estado !== 'terminada' && !t.tercerizada && !estaFrenada(t) && !deTerminado(S, t) && isLeaf(S, t.id) && cods.has(kk(t)));
}
// Cerrar un lote sin terminar todas las piezas (18/12). sel: { [id]: 'hecha' | 'no' | número de unidades hechas (parcial) }.
// 'no': sale del lote y pasa a Próximo a realizar, sin operario ni fecha. Parcial: se parte como al pausar: lo hecho queda como
// una parte (con sus unidades) que se cierra con el lote, y lo que falta como una parte nueva Próxima a realizar, sin operario ni fecha.
// Devuelve { S, ids: piezas a cerrar (los ids de lo hecho), mapa: id original → id de lo hecho, sacadas, partidas, padres }.
export function prepararCierreParcial(S, sel) {
  const now = nowDT(), ids = [], padres = [], mapa = {}; let sacadas = 0, partidas = 0;
  const libre = x => ({ ...x, estado: 'proximo', proximo: now, ops: [], inicio: null, lote: null, loteNom: null, loteCerrado: null, crono: null, pausada: false, empuje: null, preds: [] });
  let tareas = S.tareas.slice();
  for (const [id, v] of Object.entries(sel)) {
    const t = tareas.find(x => x.id === id); if (!t) continue;
    if (v === 'hecha' || v === true) { ids.push(id); mapa[id] = id; continue; }
    if (v === 'no' || v === false || !(Number(v) > 0)) { tareas = tareas.map(x => x.id === id ? libre({ ...x, hhReal: 0 }) : x); sacadas++; continue; }
    const u = unidadesDe(t), fab = Math.floor(Number(v));
    if (fab >= u) { ids.push(id); mapa[id] = id; continue; }
    const H = Number(t.hh) || 0, hhH = r2(H * fab / u), hhR = r2(Math.max(0.25, H - hhH));
    const par = t.parte && t.parentId && tareas.find(x => x.id === t.parentId && x.partes);
    const rid = uid(), base = par ? par.nombre : t.nombre, k = par ? tareas.filter(x => x.parentId === par.id && x.parte).length : 1;
    const resto = libre({ ...t, id: rid, parentId: par ? par.id : t.id, nombre: `${base}${sufProc(S, t)} (parte ${k + 1})`, hh: hhR, hhReal: 0, avance: 0, finReal: null, realFin: false, cantFab: null, parte: true, partes: false, restan: t.tipo === 'rep' ? u - fab : t.restan });
    if (par) { tareas = tareas.map(x => x.id === id ? { ...x, hh: hhH, cantFab: fab } : x).concat(resto); ids.push(id); mapa[id] = id; padres.push(par.id); }
    else { const did = uid();
      tareas = tareas.map(x => x.id === id ? { ...x, partes: true, procNom: '', crono: null, pausada: false, lote: null, loteNom: null } : x)
        .concat({ ...t, id: did, parentId: t.id, nombre: `${t.nombre}${sufProc(S, t)} (parte 1)`, preds: [], partes: false, parte: true, hh: hhH, cantFab: fab }, resto);
      ids.push(did); mapa[id] = did; padres.push(t.id); }
    partidas++;
  }
  return { S: { ...S, tareas }, ids, mapa, sacadas, partidas, padres };
}

// ===== Taller como lista única, tareas prearmadas y huecos (23/12) =====
// Las tareas de Taller nuevas van todas a un mismo «proyecto» de Taller (general), que se crea solo la primera vez. Los casos viejos se conservan:
// sus tareas se ven en la misma lista con el nombre del caso como dato. Así Estadísticas, calendarios y Material siguen contando igual.
export const TALLER_GRAL = 'tl-general';
export const conTaller = S => (S.proyectos || []).some(p => p.id === TALLER_GRAL) ? S : { ...S, proyectos: [...(S.proyectos || []), { id: TALLER_GRAL, nombre: 'Taller', ini: 'TL', color: '#8fbf5a', entrega: '', tl: true, general: true }] };
// Prearmadas: tareas que se repiten y no agregan valor. S.prearmadas = [{ id, nombre, hh: horas habituales por persona }]; si nunca se editó, la lista base.
export const PREARM_BASE = [{ id: 'pa-orden', nombre: 'Orden y limpieza', hh: 1 }, { id: 'pa-basural', nombre: 'Basural', hh: 1 }];
export const prearmadas = S => Array.isArray(S.prearmadas) ? S.prearmadas : PREARM_BASE;
// Crea una tarea a partir de una prearmada, una sola para todos los operarios (horas-hombre = horas × operarios).
// modo: 'ahora' = queda en proceso desde ini (pausa lo que tengan corriendo); 'hecha' = finalizada de ini a fin; 'plan' = pendiente de ini a fin.
export function cargarPrearmada(S, pre, { ops, modo, ini, fin }) {
  const n = Math.max(1, ops.length), S1 = conTaller(S), id = uid();
  const t = { ...blankTask('proy', TALLER_GRAL), id, nombre: pre.nombre, prearm: pre.id, sva: true, ops, inicio: ini, hh: r2((Number(pre.hh) || 1) * n) };
  const con = x => ({ ...S1, tareas: [...S1.tareas, x] });
  if (modo === 'ahora') return iniciar(con({ ...t, inicio: null }), id, { desde: ini });
  const hh = r2(workBetween(S1, ini, fin, 'ambos', ops) * n);
  if (modo === 'hecha') return con({ ...t, hh, hhReal: hh, estado: 'terminada', avance: 100, finReal: fin, realFin: true, crono: { acum: hh, desde: null } });
  return patchTask(con({ ...t, hh }), id, {}, true);
}
// Todo lo que ocupa a un operario, con hora de inicio y de fin (hecho, en curso o planificado)
function ocupacion(S, op, desde) {
  const c = idx(S), out = [];
  S.tareas.forEach(t => { if (!t.inicio || !(t.ops || []).includes(op) || t.tercerizada || t.sinFecha || deTerminado(S, t) || grupoI(c, t)) return;
    const real = conFinReal(t); if (real && desde && t.finReal < desde) return;
    let fin; if (real) fin = t.finReal; else if (t.estado === 'terminada') { const h = (Number(t.hhReal) || 0) / t.ops.length; if (!(h > 0)) return; fin = addWork(S, t.inicio, h, t.turno, t.ops).end; } else fin = finOf(S, t);
    if (fin && fin > t.inicio && !(desde && fin < desde)) out.push({ t, ini: t.inicio, fin, real }); });
  return out;
}
// Minutos del día d que ocupa una de esas tareas: la de un solo día con fin real, por reloj; las demás, dentro de su horario de trabajo
function ocupaDia(S, x, d) {
  const a = x.ini.slice(0, 10), b = x.fin.slice(0, 10); if (d < a || d > b) return [];
  const m0 = d === a ? split(x.ini)[1] : 0, m1 = d === b ? split(x.fin)[1] : 1440;
  if (x.real && a === b) return [[m0, m1]];
  return dayIv(S, d, x.t.turno, x.t.ops).map(([i, f]) => [Math.max(i, m0), Math.min(f, m1)]).filter(([i, f]) => f > i);
}
// Con qué se pisa un horario de un operario (hecho o planificado): la primera tarea que lo ocupa 2 minutos o más, o null
export function ocupadoEn(S, op, ini, fin, sinId) {
  if (!ini || !fin || fin <= ini) return null; const d0 = ini.slice(0, 10), d1 = fin.slice(0, 10);
  for (const x of ocupacion(S, op, ini)) { if (x.t.id === sinId || x.ini >= fin) continue; let m = 0;
    for (let d = d0, g = 0; d <= d1 && g++ < 60; d = addDays(d, 1)) m += solape(ocupaDia(S, x, d), [d === d0 ? split(ini)[1] : 0, d === d1 ? split(fin)[1] : 1440]);
    if (m >= 2) return x.t; }
  return null;
}
// Huecos de los operarios: tramos de su horario (jornada y extras habilitadas, sin descansos, ausencias ni feriados) sin ninguna tarea.
// Devuelve [{ op, d, ini, fin, h, fut, entero, glob, antes, despues }]. fut = todavía no pasó. El día de hoy se corta en este momento.
// Las cargas globales no tienen hora: si cubren lo que falta, ese día no sale; si cubren una parte, glob dice cuántas horas hay ya cargadas así.
export function huecos(S, { ops, desde, hasta, min = 0.5 }) {
  const now = nowDT(), hoy = now.slice(0, 10), out = [];
  ops.forEach(op => { const oc = ocupacion(S, op, desde + 'T00:00'), gl = {};
    (S.asignaciones || []).filter(a => a.opId === op && a.desde <= hasta && (a.hasta || a.desde) >= desde).forEach(a => { const l = diasAsig(S, { ...a, hasta: a.hasta || a.desde }); l.forEach(d => { gl[d] = (gl[d] || 0) + (Number(a.horas) || 0) / l.length; }); });
    for (let d = desde, g = 0; d <= hasta && g++ < 120; d = addDays(d, 1)) {
      const iv = dayIv(S, d, 'ambos', [op]).map(([a, b]) => [a, b]); if (!iv.length) continue;
      const del = oc.filter(x => x.ini.slice(0, 10) <= d && x.fin.slice(0, 10) >= d);
      let libres = restar(iv, del.flatMap(x => ocupaDia(S, x, d)));
      libres = libres.reduce((l, [a, b]) => { const u = l[l.length - 1];   // mismo hueco con el descanso en el medio
        if (u && iv.some((v, i) => v[1] === u[1] && iv[i + 1] && iv[i + 1][0] === a)) u[1] = b; else l.push([a, b]); return l; }, []);
      if (d === hoy) { const m = split(now)[1]; libres = libres.flatMap(([a, b]) => a < m && m < b ? [[a, m], [m, b]] : [[a, b]]); }
      const conH = libres.map(([a, b]) => ({ a, b, h: solape(iv, [a, b]) / 60 })).filter(x => x.h > 0.01), pasado = x => join(d, x.a) < now;
      const G = gl[d] || 0, falta = conH.filter(pasado).reduce((s, x) => s + x.h, 0) - G;
      conH.forEach(x => { if (x.h < min - 0.005) return; const fut = !pasado(x); if (!fut && G > 0 && falta < min) return;
        const ini = join(d, x.a), fin = join(d, x.b), ant = del.filter(y => y.fin <= ini), des = del.filter(y => y.ini >= fin);
        out.push({ op, d, ini, fin, h: x.h, fut, entero: !del.length && libres.length === 1, glob: fut ? 0 : G,
          antes: ant.length ? ant.reduce((p, y) => y.fin > p.fin ? y : p).t : null, despues: des.length ? des.reduce((p, y) => y.ini < p.ini ? y : p).t : null }); }); } });
  return out;
}
// Llenar un hueco con una tarea que ya estaba cargada y sin empezar.
// 'plan' = se planifica ahí; 'hecha' = la hizo y la terminó en ese horario; 'parte' = hizo una parte: lo hecho se cierra y lo que falta va al primer hueco libre.
export function llenarHueco(S, id, op, modo, ini, fin) {
  const t = S.tareas.find(x => x.id === id); if (!t) return S;
  if (modo === 'plan') return patchTask(S, id, { ops: [op], inicio: ini }, true);
  const h = r2(workBetween(S, ini, fin, 'ambos', [op])), base = { ops: [op], turno: 'ambos', inicio: ini, proximo: null, empuje: null, sinFecha: false, pausada: false };
  const con = x => ({ ...S, tareas: S.tareas.map(y => y.id === id ? { ...y, ...base, ...x } : y) });
  if (modo === 'hecha') { const hr = r2((Number(t.hhReal) || 0) + h), S2 = con({ estado: 'terminada', avance: 100, hhReal: hr, finReal: fin, realFin: true, crono: { acum: hr, desde: null } }); return t.parte ? recalcRestan(S2, t.parentId) : S2; }
  const falta = Math.max(0.25, r2((Number(t.hh) || 0) - h));
  const S1 = con({ estado: 'en proceso', avance: 0, crono: { acum: 0, desde: ini } });
  return partir(S1, id, { corte: fin, desde: primerLibre(S1, [op], 'ambos', { ...t, hh: falta }) });
}

// ---- Repuestos repetidos (30/12) ----
// OV/OC sin distinguir mayúsculas, espacios ni «OV-2» de «OV 2»
export const claveOrden = o => String(o || '').toLowerCase().replace(/[\s.º°]+/g, '').replace(/^(ov|oc)[-:]+/, '$1');
// La pieza de un repuesto: su código TPF, o el nombre sin acentos, signos ni el «0» que trae la planilla cuando no hay código
export const clavePieza = nombre => { const k = claveCod(nombre); return /^TPF/.test(k) ? k : k.replace(/^-+\s*/, '').replace(/^0\s+/, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); };
const repArriba = S => S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && !t.entParcial && clavePieza(t.nombre));   // las entregas parciales son parte de la misma orden, no una repetida
// Ya hay una carga de esta misma pieza en esta misma OV/OC (abierta o finalizada)
export const yaCargado = (S, t) => { const o = claveOrden(t.orden), k = clavePieza(t.nombre); return o && k ? repArriba(S).find(x => x.id !== t.id && claveOrden(x.orden) === o && clavePieza(x.nombre) === k) || null : null; };
// dobles: la misma pieza cargada más de una vez en la misma OV/OC, con alguna abierta. otras: la misma pieza abierta en distintas OV/OC. Solo mira: no cambia nada.
export function repetidosRep(S) {
  const hijos = id => descendants(S, id).map(i => S.tareas.find(x => x.id === i)).filter(Boolean);
  const fila = t => { const l = [t, ...hijos(t.id)], hh = l.reduce((a, x) => a + (Number(x.hhReal) || 0) + (x.estado === 'en proceso' && x.crono ? Number(x.crono.acum) || 0 : 0), 0);
    const hecha = l.some(x => x.estado === 'terminada' || x.estado === 'en proceso' || x.frenada) || hh > 0;
    return { id: t.id, t, hecha, puntos: (t.estado === 'terminada' ? 1000 : 0) + (hecha ? 500 : 0) + (l.length > 1 ? 50 : 0) + (t.ops.length ? 20 : 0) + (t.inicio ? 10 : 0) + (t.fechaVenta ? 5 : 0) + (t.cliente ? 2 : 0) }; };
  const juntar = (l, kk) => { const m = new Map(); l.forEach(t => { const k = kk(t); if (!m.has(k)) m.set(k, []); m.get(k).push(t); }); return [...m.entries()]; };
  const todos = repArriba(S), abierta = t => t.estado !== 'terminada';
  const dobles = juntar(todos.filter(t => claveOrden(t.orden)), t => claveOrden(t.orden) + '|' + clavePieza(t.nombre)).filter(([, l]) => l.length > 1 && l.some(abierta))
    .map(([k, l]) => { const filas = l.map(fila).sort((a, b) => b.puntos - a.puntos); return { k, filas, distinta: new Set(l.map(t => Number(t.cant) || 0)).size > 1 }; });   // la primera es la más avanzada o la más completa
  const otras = juntar(todos.filter(abierta), t => clavePieza(t.nombre)).filter(([, l]) => new Set(l.map(t => claveOrden(t.orden) || t.id)).size > 1)
    .map(([k, l]) => ({ k, filas: l.map(fila), total: l.reduce((a, t) => a + (restanDe(t) || 0), 0) })).sort((a, b) => b.filas.length - a.filas.length);
  return { dobles, otras };
}
// Iguales a la vista (30/12): piezas sin finalizar con el mismo código en dos o más OV/OC (también las de adentro de un producto).
// Devuelve { id de la tarea: { k, color, n: cantidad de OV/OC, ordenes, u: unidades que faltan, nombres } }. Se calcula una vez por cada cambio de datos (lo comparten todas las tablas).
const IGUALES = new WeakMap(), PAL_IG = ['#f2c14e', '#ff7eb6', '#56c7f2', '#9be15d', '#ff9a4d', '#b79bff', '#3fd6b0', '#ff7b72', '#d6e04a', '#8fa8ff'];
export function igualesRep(S) {
  if (IGUALES.has(S.tareas)) return IGUALES.get(S.tareas);
  const byId = new Map(S.tareas.map(t => [t.id, t])), m = new Map(), out = {};
  const arriba = t => { let r = t, g = 0; while (r.parentId && byId.get(r.parentId) && g++ < 50) r = byId.get(r.parentId); return r; };
  S.tareas.forEach(t => { if (t.tipo !== 'rep' || t.parte || t.estado === 'terminada' || t.tercerizada) return; const k = clavePieza((t.nombre || '').replace(/\s*\((?:parte \d+|corte)\)\s*$/i, '')); if (!k) return;
    if (!m.has(k)) m.set(k, []); m.get(k).push({ t, o: arriba(t) }); });
  let i = 0;
  [...m.keys()].sort().forEach(k => { const l = m.get(k), ord = new Map(l.map(x => [claveOrden(x.o.orden) || x.o.id, x.o.orden || 'Sin OV/OC'])); if (ord.size < 2) return;
    const d = { k, color: PAL_IG[i++ % PAL_IG.length], n: ord.size, ordenes: [...ord.values()], u: l.reduce((a, x) => a + restanDe(x.t), 0), nombres: [...new Set(l.map(x => x.t.nombre))] };
    l.forEach(x => { out[x.t.id] = d; }); });
  IGUALES.set(S.tareas, out); return out;
}

// ===== Planificación para el equipo (30/12) =====
// Lo que tiene que hacer cada operario entre dos fechas, para imprimir o pasar a Excel y dejarlo cuando no está quien planifica. Solo lee: no cambia nada.
// Sale de la misma carga que la Semana de Producción (V.load). Devuelve:
// ops: [{ id, nombre, plan, cap, antes: [], dias: [{ d, cap, aus, feriado, red, items }], sigue: [], sug: [] }]
//   antes = lo que debía terminar antes de «desde» y sigue abierto; sigue = lo suyo sin fecha o para después de «hasta»;
//   sug = pendientes sin operario de sus operaciones (cada una se le sugiere a uno solo, para que no la empiecen dos).
// entregas, frenadas, sinOp (con fecha en el período pero sin operario) y mat (null si no hay stock de StockApp).
export function planEquipo(S, V, { desde, hasta, ids, items, maxSug = 6 }) {
  const dias = []; for (let d = desde, i = 0; d <= hasta && i < 100; d = addDays(d, 1), i++) dias.push(d);
  const quien = (S.operarios || []).filter(o => ids.includes(o.id)), nomOp = id => ((S.operarios || []).find(o => o.id === id) || {}).nombre || '';
  const NE = items ? necesidades(S, items) : null, matDe = {};
  if (NE) NE.L.forEach(r => r.piezas.forEach(p => { matDe[p.id] = { it: r.it, tot: p.tot }; }));
  const abierta = t => t.estado !== 'terminada' && !t.tercerizada && !t.sinFecha && !V.D[t.id].parent && !deTerminado(S, t);
  const mult = t => { let m = 1, a = t.parentId && V.byId[t.parentId], g = 0; while (a && g++ < 30) { if (!a.partes) m *= Math.max(1, Number(a.cant) || 1); a = a.parentId && V.byId[a.parentId]; } return m; };
  const ficha = t => { const r = V.D[t.id], pa = t.parentId && V.byId[t.parentId], b = t.parte && pa ? pa : t, sup = b.parentId && V.byId[b.parentId];
    const esp = predsDe(S, t).map(id => V.byId[id]).filter(x => x && x.estado !== 'terminada' && !x.tercerizada);
    const m = matDe[t.id] || (t.parte ? matDe[b.id] : null);
    return { id: t.id, nombre: nomBase(t.nombre), ...origenDe(S, t), dentro: sup ? nomBase(sup.nombre) : '', cant: conRestan(b) ? restanDe(b) : Math.max(1, Number(b.cant) || 1) * (t.tipo === 'rep' ? 1 : mult(b)),
      op: ((S.operaciones || []).find(o => o.id === t.operacionId) || {}).nombre || '', opId: t.operacionId || '', proc: t.procNom || '', hh: Number(t.hh) || 0, inicio: r.inicio || null, fin: r.fin || null, prioridad: t.prioridad, obs: String(t.obs || '').trim(),
      con: (t.ops || []).map(nomOp).filter(Boolean), opIds: t.ops || [], frenada: estaFrenada(t) ? t.frenada : null, enCurso: t.estado === 'en proceso', espera: esp.slice(0, 3).map(x => nomBase(x.nombre) + ((x.ops || []).length ? ` (${x.ops.map(nomOp).join(', ')})` : '')), mat: m || null }; };
  const vivas = S.tareas.filter(abierta), porIni = (a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : (a.inicio || '9') > (b.inicio || '9') ? 1 : 0;
  const ops = quien.map(o => {
    const mias = vivas.filter(t => (t.ops || []).includes(o.id)), puestas = new Set(); let plan = 0, cap = 0;
    const ld = dias.map(d => { const it = {};
      ['normal', 'extra'].forEach(tu => ((V.load[`${o.id}|${d}|${tu}`] || {}).items || []).forEach(i => { const t = V.byId[i.id]; if (!t || !abierta(t)) return;
        const x = it[t.id] = it[t.id] || { t, h: 0, m: i.m, extra: false }; x.h += i.h; if (tu === 'extra') x.extra = true; }));
      mias.forEach(t => { const r = V.D[t.id]; if (!it[t.id] && r.inicio && r.inicio.slice(0, 10) === d && !(r.segs || []).length) it[t.id] = { t, h: 0, m: Number(r.inicio.slice(11, 13)) * 60 + Number(r.inicio.slice(14, 16)), extra: false }; });   // sin horas cargadas no están en V.load
      const l = Object.values(it).sort((a, b) => (a.m ?? 0) - (b.m ?? 0)).map(x => { const f = ficha(x.t); puestas.add(x.t.id); return { ...f, h: x.h, extra: x.extra, empieza: (f.inicio || '').slice(0, 10) === d, termina: !f.fin || f.fin.slice(0, 10) <= d }; });
      const aus = ausenciaDe(S, o.id, d), c = capN(S, o.id, d) + (aus ? 0 : extraDe(S, o.id, d)); cap += c; plan += l.reduce((a, x) => a + x.h, 0);
      return { d, cap: c, aus: aus ? aus.motivo || 'Ausente' : '', feriado: (feriadoDe(S, d) || {}).nombre || '', red: reducidaDe(S, d), items: l }; });
    const resto = mias.filter(t => !puestas.has(t.id) && !estaFrenada(t)).sort(porIni);
    const vieja = t => { const r = V.D[t.id]; return !!r.inicio && r.inicio.slice(0, 10) < desde; };
    return { id: o.id, nombre: o.nombre, o, plan, cap, dias: ld, antes: resto.filter(vieja).map(ficha), sigue: resto.filter(t => !vieja(t)).slice(0, maxSug).map(ficha), sug: [] }; });
  // pendientes sin operario que ya se pueden empezar, repartidas de a una: primero la operación principal de cada uno
  const orden = t => [esProximo(t) ? 0 : 1, t.prioridad === 'alta' ? 0 : t.prioridad === 'baja' ? 2 : 1, t.inicio || '9'];
  const cola = vivas.filter(t => !(t.ops || []).length && esPend(t) && t.operacionId && !t.sva && !estaFrenada(t) && predsDe(S, t).every(id => { const p = V.byId[id]; return !p || p.estado === 'terminada' || p.tercerizada; }))
    .map(t => ({ t, k: orden(t) })).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || (a.k[2] < b.k[2] ? -1 : a.k[2] > b.k[2] ? 1 : 0)).map(x => x.t);
  const dadas = new Set();
  for (let n = 0; n < maxSug; n++) ops.forEach(x => { for (const op of opsDeOp(x.o)) { const t = cola.find(y => !dadas.has(y.id) && y.operacionId === op); if (t) { dadas.add(t.id); x.sug.push(ficha(t)); return; } } });
  // entregas comprometidas hasta el último día (también las vencidas) que todavía tienen algo abierto
  const finDe = l => l.map(t => V.D[t.id].fin).filter(Boolean).sort().pop() || null, entregas = [];
  const sumaE = (nom, tipo, entrega, l) => { const ab = l.filter(t => t.estado !== 'terminada' && !V.D[t.id].parent); if (!ab.length) return; const fin = finDe(ab);
    entregas.push({ nom, tipo, entrega, fin, faltan: ab.length, sinFecha: ab.filter(t => !V.D[t.id].fin && !t.tercerizada).length, tarde: !!fin && fin.slice(0, 10) > entrega }); };
  S.tareas.forEach(t => { if (t.tipo === 'rep' && !t.parentId && t.entrega && t.entrega <= hasta) sumaE(`${origenDe(S, t).origen} · ${nomBase(t.nombre)}`, 'Repuesto', t.entrega, [t.id, ...descendants(S, t.id)].map(i => V.byId[i])); });
  (S.proyectos || []).forEach(p => { if (p.entrega && !p.terminado && p.entrega <= hasta) sumaE(p.nombre, { pv: 'Post Venta', tl: 'Taller', proy: 'Proyecto' }[claseP(p)], p.entrega, S.tareas.filter(t => t.proyId === p.id)); });
  entregas.sort((a, b) => a.entrega < b.entrega ? -1 : a.entrega > b.entrega ? 1 : 0);
  // material: lo que necesitan las piezas planificadas hasta el último día, contra el stock
  let mat = null;
  if (NE) { const enPlan = p => { const l = [V.byId[p.id], ...(V.kids[p.id] || []).filter(x => x.parte)]; return l.some(t => t && t.estado !== 'terminada' && (t.ops || []).length && t.inicio && t.inicio.slice(0, 10) <= hasta); };
    const r3 = x => Math.round(x * 1000) / 1000;
    const L = NE.L.map(r => { const ps = r.piezas.filter(enPlan), nec = r3(ps.reduce((a, p) => a + p.tot, 0)); return { it: r.it, ped: r.ped, stock: r.stock, libre: r.libre, nec, piezas: ps, est: nec <= r.libre + 1e-9 ? 'ok' : nec <= r.stock + 1e-9 ? 'res' : 'falta' }; }).filter(r => r.piezas.length);
    mat = { L: L.filter(r => r.est !== 'ok').sort((a, b) => (a.est === 'falta' ? 0 : 1) - (b.est === 'falta' ? 0 : 1)), nOk: L.filter(r => r.est === 'ok').length, sinDatos: [...NE.sinFicha, ...NE.sinConsumo, ...NE.noIt].filter(enPlan), chapa: NE.chapa.filter(enPlan) };
    const falta = new Set(mat.L.filter(r => r.est === 'falta').map(r => r.it.id)); ops.forEach(o => [...o.antes, ...o.dias.flatMap(x => x.items)].forEach(f => { if (f.mat && falta.has(f.mat.it.id)) f.matFalta = true; })); }
  return { desde, hasta, dias, ops, entregas, mat, frenadas: S.tareas.filter(t => estaFrenada(t) && !V.D[t.id].parent && !deTerminado(S, t)).map(ficha),
    sinOp: vivas.filter(t => !(t.ops || []).length && t.inicio && t.inicio.slice(0, 10) >= desde && t.inicio.slice(0, 10) <= hasta).map(ficha) };
}

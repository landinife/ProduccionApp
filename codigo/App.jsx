import React, { useState, useMemo, useEffect, useRef, useCallback, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';
import * as E from './engine.js';
const { fD, fDT, fDia, fH } = E;
const fN = h => (Math.round(h * 100) / 100).toLocaleString('es-AR');   // horas con hasta dos decimales (3/12): 30,32 h ya no se ve como 30,3

const Ctx = createContext(null);
const useApp = () => useContext(Ctx);
const KEY = 'produccionapp-preview-v2';
const PRI = { alta: 0, media: 1, baja: 2 };
/* tema claro u oscuro: se recuerda en este navegador y se aplica antes de dibujar, así la pantalla de carga ya sale con el tema elegido */
const TEMA_K = 'produccionapp-tema';
const leerTema = () => { try { return localStorage.getItem(TEMA_K) === 'claro' ? 'claro' : 'oscuro'; } catch (e) { return 'oscuro'; } };
const ponerTema = t => { try { document.documentElement.dataset.theme = t === 'claro' ? 'light' : 'glass'; /* glass = tema oscuro de vidrio (sección 8 de styles.css) */ const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = t === 'claro' ? '#eef2f6' : '#0f1319'; } catch (e) { } };
ponerTema(leerTema());
const ACCENTS = ['#4fb0ff', '#5cc8c0', '#f08a4b', '#b08cf0', '#e37fa7', '#9bd05a'];
export const loadState = () => { try { const r = JSON.parse(localStorage.getItem(KEY)); if (r && r.v === 1 && r.tareas) return { ...r, tareas: r.tareas.map(t => t.codigo ? { ...t, nombre: `${t.codigo} ${t.nombre}`.trim(), codigo: '' } : t).map(t => t.estado === 'en proceso' && !t.crono ? { ...t, crono: { acum: Number(t.hhReal) || 0, desde: E.nowDT() } } : t), usuarios: r.usuarios || E.usuariosEjemplo() }; } catch (e) { } return E.sample(); };
const semOf = (h, cap) => h <= 0.01 ? 'n' : h > cap + 0.01 ? 'r' : h >= cap - 0.01 ? 'y' : 'g';
const opName = (S, id) => { const o = S.operarios.find(o => o.id === id); return (o && nomApe(o)) || '¿?'; };
// Iniciales del operario (las dos primeras palabras del nombre): "Lucas Domínguez" → "LD"
const opIni = (S, id) => opName(S, id).split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('') || '?';
// Marca de planificación del Gantt: H horas, M material, F familia (verde = cargado, gris tachado = falta) y las iniciales de los operarios (en blanco si no hay)
function PlanMarca({ t }) {
  const { S, V } = useApp(); const p = E.planifDe(S, V, t); if (!p) return <span className="g-pl" aria-hidden="true" />;
  const ini = p.ops.map(id => opIni(S, id)), nom = p.ops.map(id => opName(S, id)), cada = p.n > 1;
  const falta = [!p.h && 'horas', !p.m && 'material', !p.f && 'familia', !p.o && 'operario'].filter(Boolean);
  const tit = (cada ? `${p.nOk} de ${p.n} piezas sin terminar están planificadas. ` : '') + (p.ok ? 'Planificada: horas, material, familia y operario cargados' : 'Falta' + (cada ? ' en alguna' : '') + ': ' + falta.join(', ')) + (nom.length ? ' · Operarios: ' + nom.join(', ') : '');
  const mas = ini.length > 2 ? '+' + (ini.length - 2) : '';
  return <span className={'g-pl' + (p.ok ? ' ok' : '')} title={tit}>{[['H', p.h], ['M', p.m], ['F', p.f]].map(([l, v]) => <b key={l} className={v ? 's' : 'n'}>{l}</b>)}{ini.length > 0 && <em className={p.o ? 's' : 'n'}>{ini.slice(0, 2).join(',') + mas}</em>}</span>;
}
const operName = (S, id) => (S.operaciones.find(o => o.id === id) || {}).nombre || '—';

async function saveFile(filename, data, toast) {
  try {
    const dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null;
    if (!dl) { const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); const a = document.createElement('a'); a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); toast('Archivo descargado'); return; }
    await dl.save({ filename, data }); toast('Archivo guardado');
  } catch (e) { if (!e || e.code !== 'declined') toast('No se pudo guardar el archivo'); }
}

function Chip({ t, small }) {
  const { S, V } = useApp(); const c = E.chipOf(S, V, t);
  return <span className={'chip' + (small ? ' sm' : '')} style={{ '--c': c.color }}>{c.txt}</span>;
}
const estTxt = e => e === 'terminada' ? 'finalizada' : e === 'proximo' ? 'próximo a realizar' : e;
const estDe = t => E.esProximo(t) ? 'proximo' : t.estado;   // estado a mostrar (las marcadas antes del 10/11 son 'pendiente' con fecha de próximo)
// Secciones por estado (Producción, Repuestos, Proyectos, Post Venta y Taller): en proceso = con el cronómetro corriendo;
// en pausa = empezada y parada, pausada o frenada; después próximo a realizar y pendientes.
const SECC = [['curso', 'En proceso', 'var(--accent)'], ['pausa', 'En pausa', 'var(--warn)'], ['proximo', 'Próximo a realizar', 'var(--prox)'], ['pendiente', 'Pendientes', 'var(--mut)']];
const claseT = t => t.estado === 'terminada' ? 'terminada' : E.corriendo(t) ? 'curso' : (t.pausada || t.estado === 'en proceso' || E.estaFrenada(t)) ? 'pausa' : E.esProximo(t) ? 'proximo' : 'pendiente';
// ---- Piezas compartidas por Producción, Repuestos, Proyectos, Post Venta y Taller: secciones por estado y tablero por proceso ----
const ORD_CLASE = { curso: 0, pausa: 1, proximo: 2, pendiente: 3 };
// Piezas con trabajo propio (hojas) y sin finalizar de un conjunto de raíces, respetando el filtro vis
function hojasActivas(V, roots, vis) { const h = []; const junta = t => { if (!vis || vis(t)) { if (!V.D[t.id].parent && t.estado !== 'terminada') h.push(t); (V.kids[t.id] || []).forEach(junta); } }; roots.forEach(junta); return h; }
// Plegado de los grupos de estado; se recuerda en este equipo con la clave de cada pestaña
function usePlegados(clave, inicial = {}) { const [plg, setPlg] = useState(() => prefG(clave, inicial)); const tog = k => { const n = { ...plg, [k]: !plg[k] }; setPlg(n); guardaG(clave, n); }; return [plg, tog, n => { setPlg(n); guardaG(clave, n); }]; }
// Un grupo plegable de estado (En proceso, En pausa, Próximo a realizar, Pendientes...)
function GrupoEstado({ k, l, c, n, plg, tog, nota, children }) {
  return <div className={'repg' + (plg[k] ? '' : ' on')} style={{ '--c': c }}>
    <button className="dgrp-t repg-t" onClick={() => tog(k)}><span className="car">{plg[k] ? '▸' : '▾'}</span><b>{l}</b><span className="cnt">{n}</span>{nota}</button>
    {!plg[k] && children}</div>;
}
// Vista por proceso (25/11): un grupo plegable por operación (más "Sin operación"), con el mismo aspecto que la vista por estado.
// render(lista, k) dibuja lo de adentro de cada grupo (la tabla o las tarjetas de cada pestaña).
const opOkS = (S, id) => id && S.operaciones.some(o => o.id === id) ? id : '_';
const colOpS = (S, id) => { const i = S.operaciones.findIndex(o => o.id === id); return id === '_' || i < 0 ? 'var(--mut)' : PP_PAL[i % PP_PAL.length]; };
function GruposProc({ hojas, render, vacio }) {
  const { S } = useApp(); const [plg, tog] = usePlegados('proc-grupos'); const g = {};
  hojas.forEach(t => { const k = opOkS(S, t.operacionId); (g[k] = g[k] || []).push(t); });
  const cols = [...S.operaciones.map(o => [o.id, o.nombre]), ['_', 'Sin operación']].filter(([k]) => g[k]);
  if (!cols.length) return vacio;
  const LBL = Object.fromEntries(SECC.map(x => [x[0], x[1]]));
  return cols.map(([k, nom]) => { const l = g[k], cnt = {}; l.forEach(t => { const c = claseT(t); cnt[c] = (cnt[c] || 0) + 1; });
    return <GrupoEstado key={k} k={k} l={nom} c={colOpS(S, k)} n={l.length} plg={plg} tog={tog} nota={<span className="mut">{fH(l.reduce((a, t) => a + (Number(t.hh) || 0), 0))} plan · {SECC.filter(x => cnt[x[0]]).map(x => `${cnt[x[0]]} ${LBL[x[0]].toLowerCase()}`).join(' · ')}</span>}>
      {render(l, k)}</GrupoEstado>; });
}
// Filtro para una tabla: se ven las piezas del conjunto ids y los padres que las contienen (respetando vis)
const visEn = (V, ids, vis) => { const memo = new Map(); const ok = t => { if (memo.has(t.id)) return memo.get(t.id); const ch = V.kids[t.id] || [];
  const r = (!vis || vis(t)) && (ch.length ? ch.some(ok) : ids.has(t.id)); memo.set(t.id, r); return r; }; return ok; };
// Tercerizada: pieza hecha por un proveedor (capacidad de planta). Cuenta como finalizada pero no ocupa operarios ni horas de planta.
const esTerc = t => !!(t && t.tercerizada && t.estado === 'terminada');
// Finalizada sin día ni hora puntual (datos migrados de una planilla): tilde verde + signo de admiración amarillo
const sinF = t => !!(t && t.sinFecha && t.estado === 'terminada');
const SINF_TXT = 'Finalizada sin día ni hora puntual (dato cargado de una planilla)';
// Día y hora reales en que se finalizó (3/12): la pieza usa su fin real; un padre finalizado, la última de lo que tiene adentro. Sin fecha puntual o tercerizada: null.
const finDe = (S, V, t) => { const r = V.D[t.id]; if (!r || r.estado !== 'terminada' || esTerc(t)) return null;
  return [t.id, ...E.descendants(S, t.id)].map(id => V.byId[id]).filter(x => x && x.estado === 'terminada' && !sinF(x) && !esTerc(x) && x.finReal).map(x => x.finReal).sort().pop() || null; };
const tercTxt = t => '↗ Tercerizada' + (t.proveedor ? ' · ' + t.proveedor : '') + (t.tercFecha ? ' · vuelve ' + fD(t.tercFecha) : '');
const aviso0 = r => `Finalizada, pero adentro ${r.sin0 === 1 ? 'queda 1 pieza' : `quedan ${r.sin0} piezas`} sin tiempo cargado (0 h) y sin finalizar`;
const Pri = ({ p }) => <span className={'pri pri-' + p}>{p}</span>;
/* lista vacía: ícono + mensaje + pista, en vez de un texto gris suelto */
const ICV = { ok: 'M5 12.5l4.5 4.5L19 7.5', reloj: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', caja: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8', gente: 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 010 6.5M18 14c2 .6 3.5 2.8 3.5 6', buscar: 'M11 18a7 7 0 100-14 7 7 0 000 14zM20 20l-4-4' };
export function Vacio({ ic = 'caja', t, children, chico }) {
  return <div className={'evacio' + (chico ? ' chico' : '')} role="status"><svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICV[ic] || ICV.caja} /></svg><div><b>{t}</b>{children && <span>{children}</span>}</div></div>;
}
/* pantalla de carga con la forma de la app (barra, indicadores y filas) mientras llegan los datos */
export function Cargando({ txt = 'Cargando datos…' }) {
  return <div className="app esq-app" aria-busy="true" aria-label={txt}>
    <header className="top"><h1><Logo />Producción<span>App</span></h1><nav className="tabs">{[0, 1, 2, 3, 4].map(i => <span key={i} className="esq esq-tab" />)}</nav></header>
    <main><div className="view"><section><span className="esq esq-h" /><div className="kpis">{[0, 1, 2, 3].map(i => <span key={i} className="esq esq-kpi" />)}</div></section>
      <section><span className="esq esq-h" />{[0, 1, 2, 3, 4, 5].map(i => <span key={i} className="esq esq-fila" style={{ width: (96 - i * 7) + '%' }} />)}</section>
      <p className="mut esq-txt">{txt}</p></div></main></div>;
}
// Parte ya finalizada de una pieza partida que todavía tiene partes abiertas: se sigue viendo debajo del padre (2/12)
function parteDePiezaAbierta(S, t) { if (!t.parte || t.estado !== 'terminada') return false; const pa = E.partesAbiertas(S, t.id); return !!pa && pa.abiertas.length > 0; }
function etiqueta(V, t) { const p = t.parentId && V.byId[t.parentId]; return p && !p.partes ? `${t.nombre} · ${p.nombre}` : t.nombre; }
// Enter en una ventana = el botón principal del pie (Guardar, Aplicar, Agregar…): el que tiene data-enter o, si no, el último pri-b / terc-b / warn-b habilitado.
// También desde una lista (por ejemplo el ítem de StockApp en la ficha). No actúa en textos de varias líneas, botones, tablas ni cuando otro control ya usó el Enter.
function enterGuarda(e) {
  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented || e.nativeEvent.isComposing) return;
  const el = e.target; if (!el || !el.closest || el.closest('textarea, button, a, table, [contenteditable="true"]')) return;
  const m = e.currentTarget, f = m.querySelector(':scope > footer'); if (!f) return;
  const b = f.querySelector('button[data-enter]:not(:disabled)') || [...f.querySelectorAll('button.pri-b:not(:disabled), button.terc-b:not(:disabled), button.warn-b:not(:disabled)')].pop();
  if (!b) return; e.preventDefault(); e.stopPropagation(); if (el.blur) el.blur(); setTimeout(() => b.click(), 0);   // blur primero: los campos que guardan al salir llegan a guardar
}
function Modal({ title, onClose, children, wide, full, foot, arriba, footCls, ayuda, sinAyuda }) {   // 14/12: ninguna ventana se cierra al hacer clic fuera del recuadro (solo con «Cerrar», Cancelar, Esc o su botón)
  // arriba: ventana que se abre encima de otra (por ejemplo la ficha sobre el editor); Esc cierra solo esta
  useEffect(() => { const k = e => { if (e.key === 'Escape') { if (!sinAyuda && AYUDA_ABIERTAS.n > 0) return; if (arriba) e.stopImmediatePropagation(); onClose(); } }; window.addEventListener('keydown', k, !!arriba); return () => window.removeEventListener('keydown', k, !!arriba); }, [onClose]);
  const ay = sinAyuda || ayuda === false ? null : ayudaDe(title);   // botón "?" (ver AYUDA)
  return <div className={'ovl' + (arriba ? ' ovl-arriba' : '') + (sinAyuda ? ' ovl-ayuda' : '')} onMouseDown={e => { if (e.target === e.currentTarget) e.preventDefault(); }}>
    <div className={'modal' + (wide ? ' wide' : '') + (full ? ' full' : '')} role="dialog" aria-label={title} onKeyDown={enterGuarda}>
      <header><h2>{title}</h2><span className="hd-b">{ay && <AyudaBtn a={ay} titulo={title} />}<button className="btn ghost" onClick={onClose} aria-label="Cerrar">Cerrar</button></span></header>
      <div className="modal-b">{children}</div>
      {foot && <footer className={footCls}>{foot}</footer>}
    </div>
  </div>;
}
/* ===== Ayuda "?" en cada ventana y sección de carga de datos (10/12) =====
   Botón redondo "?" junto a "Cerrar" de cada ventana (Modal) y junto al título de cada sección de Configuración (PL.h).
   Abre un instructivo con tres bloques: Para qué sirve, Cómo se carga y Ojo con. Cada entrada se busca por el comienzo del título (k).
   Para sumar ayuda a una ventana nueva: agregar una entrada acá con el comienzo de su título; no hay que tocar la ventana.
   Para apagarla en una ventana puntual: <Modal ayuda={false} ...>. */
const AYUDA = [
  { k: ['Cargar tarea prearmada'], sirve: 'Pone en marcha de un toque las tareas que se repiten y no agregan valor (orden y limpieza, basural…), sin escribir todo de nuevo.',
    pasos: ['Elegí la tarea.', 'Tocá los operarios que la hacen: si son varios, queda una sola tarea para todos.', 'Revisá la hora en que empezaron (por defecto, ahora) y las horas por persona.', 'Tocá «Empezar ahora». Se finaliza como cualquier otra, desde Operarios o Taller.'],
    ojo: ['Si alguno tiene otra tarea en curso, te pregunta antes de pausarla.', 'Las horas-hombre son horas por persona × operarios.', 'Suman como Taller en Estadísticas y en el calendario; no entran a Tiempos y Costos ni piden material.'] },
  { k: ['Tareas prearmadas'], sirve: 'La lista de tareas que se cargan de un toque desde Taller o desde un hueco.',
    pasos: ['Cambiá el nombre o las horas habituales por persona.', 'Con «+ Agregar» sumás otra; con 🗑 la sacás.', 'Guardá.'],
    ojo: ['Borrar una prearmada no borra las tareas ya cargadas con ella.', 'Solo un administrador cambia la lista.'] },
  { k: ['Buscar huecos'], sirve: 'Muestra en qué horarios un operario no tiene ninguna tarea: lo que faltó cargar (ya pasó) y lo que está libre (por venir).',
    pasos: ['Elegí las fechas y, si querés, un solo operario.', '«Desde» qué duración te interesa: los huecos más cortos no se muestran.', 'Tocá un operario para ver sus huecos y «Llenar» para cargar algo en ese horario.'],
    ojo: ['No cuentan los descansos, feriados, ausencias, salidas a Post Venta ni las horas extra sin habilitar.', 'Una tarea planificada que ya debía empezar ocupa su horario, aunque nadie la haya iniciado: se ve en «Tareas atrasadas».', 'Las cargas globales no tienen hora: si cubren lo que falta, el día no aparece.', 'Las mismas franjas (de 15 minutos o más) se ven en la Semana de Producción y en los calendarios: amarillo si faltó cargar, verde si está libre. Tocá una para llenarla.', 'Las horas «Sin asig.» del calendario mensual comparan horas y las franjas comparan horarios: pueden no coincidir si una pieza tiene menos horas reales que el tiempo entre su inicio y su fin.'] },
  { k: ['Llenar hueco'], sirve: 'Carga una tarea en el horario que quedó sin asignar.',
    pasos: ['Ajustá la hora de inicio y de fin si no fue todo el hueco.', 'Elegí una prearmada, una tarea que ya estaba pendiente o cargá una nueva.', 'En «Tarea nueva», al elegir un proyecto (o Repuestos, Taller, Post Venta) aparecen sus tareas pendientes: buscá la que hizo y tocala, o seguí con «Seguir con los datos» si no estaba cargada.', 'Si el hueco ya pasó, decí si la tarea pendiente se terminó en ese horario o si se hizo solo una parte.'],
    ojo: ['En un hueco que ya pasó, la tarea queda finalizada con las horas reales de ese horario.', '«Hizo una parte» cierra lo hecho y deja lo que falta en el primer hueco libre del operario.', 'Se deshace con ↶.'] },
  { k: ['Recetas'], sirve: 'Guarda qué piezas forman cada producto final que piden por OV/OC. Al cargar una OV/OC de ese código, la app arma sola el árbol de piezas (padre e hijas), con las cantidades multiplicadas.',
    pasos: ['Tocá «+ Nueva receta» y armala a mano, o «Desde un repuesto» para copiar el árbol de una OV/OC que ya desglosaste.', 'Revisá la receta y guardala.', 'Cargá la OV/OC como siempre, con «+ Repuesto» o «Importar repuestos»: si el código tiene receta, se desglosa sola y te avisa cuántas piezas armó.', 'Para cambiar una receta tocá «✎ Editar». Al guardar, si hay OV/OC sin finalizar armadas con ella, te pregunta si les llevás el cambio.'],
    ojo: ['La receta se reconoce por el código del producto (por ejemplo TPFR-400-100-010-0200): tiene que coincidir con el de la OV/OC.', 'Solo se desglosa una OV/OC que se carga después de crear la receta y que todavía no tiene hijas.', 'Al llevar un cambio a las OV/OC nunca se toca lo empezado o finalizado: se lista aparte.', 'Solo un administrador crea, cambia o borra recetas.'] },
  { k: ['Nueva receta', 'Editar receta'], sirve: 'Arma el árbol de un producto final: sus piezas, sus subconjuntos y cuántas lleva cada uno.',
    pasos: ['Escribí el producto final con su código y descripción, como viene en la OV/OC (la lista sugiere las piezas que ya conoce la app).', 'Si el producto tiene trabajo propio (por ejemplo armado o soldadura final), elegí la operación; si solo agrupa piezas, dejalo «sin trabajo propio».', 'Agregá cada pieza con «+ Pieza»: código y descripción, cantidad por 1 unidad del producto y, si querés, la operación.', 'Para un subconjunto, tocá «＋ Hija» en esa pieza y cargá las de adentro (la cantidad es por 1 unidad del subconjunto). Elegí su operación solo si tiene trabajo propio.', 'Guardá. Si la receta ya se usó en OV/OC sin finalizar, te pregunta si les llevás el cambio.'],
    ojo: ['Si no elegís la operación de una pieza, al desglosar se toma la de su historial, igual que las horas sugeridas.', 'Las cantidades de la OV/OC se calculan solas: pieza × producto (o lo que Restan, si se cargó).', 'Las piezas sin nombre se descartan al guardar.'] },
  { k: ['Tiempos por proceso'], sirve: 'Muestra cuánto suele llevar cada proceso con nombre dentro de su operación (por ejemplo, en Fresado: Rectificado y Agujereado) y en qué piezas se hizo, para ver dónde conviene mejorar.',
    pasos: ['Filtrá por operación o buscá un proceso.', 'Mirá «Por unidad» (promedio de las veces que se hizo), «De … a …» (la vez más rápida y la más lenta) y «HH totales» (cuántas horas se llevó en total).', 'Tocá un proceso para ver sus piezas, de la que más tarda por unidad a la que menos.'],
    ojo: ['Solo entran las piezas terminadas del todo, con horas reales: si a una pieza le falta un proceso, todavía no figura.', 'Lo que se cargó sin nombre queda en «Sin nombre»; podés abrir esas tareas y ponérselo.', 'El promedio junta piezas distintas: compará también dentro de cada pieza.', 'No cuentan las fabricaciones descartadas, de stock ni sin fecha.'] },
  { k: ['Tiempos y Costos'], sirve: 'Junta cada pieza con todas las veces que se fabricó (tareas de la app, planilla vieja y cotizaciones) para sacar el tiempo promedio por unidad y el costo por unidad. Ese promedio es el que se sugiere al cargar la pieza de nuevo.',
    pasos: ['Elegí arriba la serie: TPFR (repuestos), TPFD (proyectos), Otros o Sin código. Las piezas van ordenadas por el número correlativo (la última parte del código: 0001, 0002…); con «Orden» se ordenan por costo.', 'Buscá por código o nombre (Ctrl + B) o filtrá por operación o por «Costo incompleto».', 'Tocá una fila para abrir la pieza: arriba la ficha (material de StockApp, peso), después el costo por unidad por proceso y abajo cada fabricación por fecha.', 'En la ficha elegí el ítem de StockApp: el material por unidad sale de consumo × precio del ítem (el último que cargó ComprasApp; si está en $, se pasa a USD con el dólar de StockApp).', 'Para que varias piezas compartan el tiempo estándar, tildalas y tocá «Agrupar en familia», o manejalas desde «Familias».', 'Con «Procesos» ves cuánto suele llevar cada proceso con nombre (Rectificado, Agujereado…) en todas las piezas.', '«Completar fichas desde el historial» propone material y peso por unidad de lo ya fabricado; «+ Cotizar» carga una estimación que no cuenta como tiempo real.'],
    ojo: ['Los costos se calculan con las tarifas de Configuración y los precios de hoy: al cambiar, se actualizan solos.', 'Las piezas sin ítem con precio usan, por ahora, el material genérico de Configuración × peso («precio genérico»).', 'En las piezas con hijas (por ejemplo soldadas) el costo suma el trabajo propio más el de todas sus hijas, con el desglose.', 'Con 1 o 2 fabricaciones el promedio sale marcado «pocos datos». Una fabricación descartada, de stock o sin fecha puntual no entra al promedio.'] },
  { k: ['Tercerizar'], sirve: 'Marca una o varias piezas como tercerizadas: las hace un proveedor externo y no la planta.',
    pasos: ['Escribí el proveedor (opcional).', 'Si sabés cuándo vuelve, elegí la fecha en «Vuelve el» (opcional).', 'Agregá una nota si hace falta (opcional).', 'Confirmá con el botón de abajo.'],
    ojo: ['Para traerla de vuelta, abrí la pieza y tocá «↩ Volver a planta».'] },
  { k: ['Cerrar en lote'], sirve: 'Finaliza juntas varias piezas iguales o de la misma familia y reparte entre ellas las horas reales del lote.',
    pasos: ['Escribí las «Horas reales totales del lote», o dejalo vacío: la app reparte las horas trabajadas entre el inicio y el fin, sin contar los descansos (si todas las piezas ya llevan horas y entran en ese horario, conserva esas).', 'Elegí «Repartir según»: estimación de la familia (por unión o por pieza), cantidad de unidades, horas planificadas o partes iguales.', 'Elegí cuándo terminó: ahora, antes (otra hora o día) o sin fecha puntual, y revisá «Empezó».', 'Revisá la tabla (HH plan, HH real hoy, HH real final y «Queda de → a») y confirmá.'],
    ojo: ['La última pieza absorbe el redondeo para que la suma dé exacta.', 'Las piezas quedan una detrás de la otra: cada operario por su lado, en el orden del inicio planificado, siempre entre «Empezó» y «Terminó». Si las horas no entran, se acomodan dentro de ese horario; el inicio no se mueve.', 'Si el horario se pisa con algo ya hecho o en curso del mismo operario, aparece un aviso en rojo.', 'Si no se terminó todo (por ejemplo, por falta de material), en «¿Se hizo?» elegí Parcial con las unidades hechas, o No se hizo: lo que falta sale del lote y pasa a Próximas a realizar, sin operario ni fecha. Una parcial se parte como al pausar (lo hecho queda como una parte cerrada con sus unidades). Las horas se reparten solo entre lo hecho.', 'Un lote de «Lotes planificados» se cierra solo cuando se finaliza su última pieza: reparte el total de horas reales (según la familia o, si no todas tienen, la cantidad) y las encadena.', 'Avisa si las piezas no son de la misma familia o si alguna quedó partida en pausa.', 'Se deshace con ↶ (Deshacer).'] },
  { k: ['Lotes planificados'], sirve: 'Muestra los lotes armados en «Editar en lote» que todavía tienen piezas sin cerrar, con cada pieza: código, cantidad, inicio, fin, de dónde viene (proyecto, OV/OC, caso de Post Venta o taller), operario y estado.',
    pasos: ['Tocá el nombre de un lote para abrir o cerrar su lista de piezas.', 'Tocá el código de una pieza para abrir su editor.', '«✔ Cerrar lote» abre la ventana para finalizarlas juntas; «Deshacer lote» solo saca la marca de lote.'],
    ojo: ['Un lote se arma al aplicar «Editar en lote» con fecha de inicio y 2 o más piezas.', 'Al finalizar la última pieza el lote se cierra solo y desaparece de esta lista.', 'Las piezas finalizadas del lote figuran atenuadas.'] },
  { k: ['Repuestos repetidos'], sirve: 'Encuentra repuestos cargados dos veces, para no fabricarlos de más, y piezas iguales pedidas en varias OV/OC, para fabricarlas juntas.',
    pasos: ['En «Cargados dos veces» revisá cada grupo: arriba queda la más avanzada o la más completa.', 'Tildá las que sobran, o tocá «Tildar las que sobran».', 'Tocá «Borrar las elegidas» y confirmá.', 'En «Misma pieza en otras OV/OC» podés tocar «Editar en lote» para planificarlas juntas.'],
    ojo: ['Compara el código TPF; si la pieza no tiene código, el nombre.', 'Las empezadas o finalizadas no se borran desde acá: abrilas con ✎.', 'Si las cantidades son distintas no se tilda sola: puede ser un pedido aparte.', 'Solo compara la pieza de arriba de cada OV/OC, no las piezas de adentro.'] },
  { k: ['Tareas por revisar'], sirve: 'Muestra las piezas que siguen abiertas y que probablemente deberían estar cerradas, con el proyecto, caso, taller u OV/OC al que pertenecen, para cerrarlas o borrarlas de una vez.',
    pasos: ['Arriba elegí «Deberían estar cerradas» (las que el sistema marca) o «Todas las abiertas». Podés filtrar por tipo o buscar por nombre.', 'La columna «Motivo» dice por qué aparece: proyecto terminado o borrado, pieza padre borrada, «Restan 0», sin operario, sin fecha…', 'Tildá las que quieras y tocá «Cerrar las elegidas» (quedan finalizadas, sin día puntual) o «Borrar las elegidas».', 'El lápiz ✎ abre la pieza para revisarla antes de decidir.'],
    ojo: ['Las que se cierran sin haberse fabricado (sin horas reales) no se costean ni entran a ningún promedio.', 'Borrar no está disponible para piezas con hijas: abrilas y borralas desde su editor.', 'Lo abierto de un proyecto terminado no ocupa operarios ni se reprograma, pero sigue figurando acá hasta que lo cierres.', 'Se deshace con ↶ (Deshacer).'] },
  { k: ['¿Cuándo se finaliz'], sirve: 'Deja registrado el día y la hora reales en que terminó la pieza (se ve en la columna Fin).',
    pasos: ['Elegí «Hoy (ahora)», «Otra fecha» (y cargá día y hora) o «Dejar sin fecha».', 'Confirmá.'],
    ojo: ['Una pieza finalizada sin día puntual aparece en Tiempos y Costos con su costo, pero nunca entra a un promedio. Si querés que cuente, ponele la fecha después desde la columna Fin.'] },
  { k: ['¿Meterla en medio?'], sirve: 'Aparece cuando asignás una tarea a un operario que ya tenía otra en curso ese día. Elegís si la nueva entra a una hora puntual o va al final del día.',
    pasos: ['Escribí a qué hora empezó la tarea nueva (tiene que ser ahora o antes).', 'Tocá el botón para pausar la que estaba en curso y meter la nueva, o «Ponerla al final del día» para no tocar nada.'],
    ojo: ['Lo hecho hasta esa hora queda registrado y lo que falta sigue detrás.', 'Si el operario figura ausente ese día, avisa que la tarea se correría.'] },
  { k: ['Frenar ·', 'Pausar ·'], sirve: 'Detiene una pieza que está en proceso y deja registrado lo hecho hasta ese momento.',
    pasos: ['Elegí el último día y hora trabajados («Hoy (ahora)» o una fecha anterior).', 'Si querés, cargá las unidades fabricadas en este tramo.', 'Elegí «¿Cómo sigue?»: sigue en la cola (pausa corta), frenada hasta una fecha o frenada sin fecha.', 'Anotá el motivo y las notas (opcional) y confirmá.'],
    ojo: ['Lo hecho queda como una parte finalizada (parte 1, 2…) y se crea una parte nueva sin realizar.', 'Si la hora de la pausa queda antes de cuando se tocó Iniciar en la app, pide «¿A qué hora había empezado?»: sin eso lo hecho no tendría horas y el tramo se perdería.', '«Frenada sin fecha» no ocupa el calendario hasta que la retomes.'] },
  { k: ['Iniciar ·'], sirve: 'Pone en curso una pieza, desde ahora o desde la hora en que en realidad empezó.',
    pasos: ['Si empezó en este momento, tocá «Iniciar ahora».', 'Si empezó antes, elegí el día y la hora y tocá «Iniciar desde esa hora».'],
    ojo: ['No puede ser después de ahora.', 'Si el operario tiene otra tarea en curso, se pausa a la hora elegida y lo que le falta sigue en la cola. Si esa tarea arrancó después de la hora elegida, no deja: se perderían sus horas.'] },
  { k: ['Reanudar ·'], sirve: 'Vuelve a poner en curso una pieza en pausa, desde ahora o desde la hora en que en realidad se retomó.',
    pasos: ['Elegí el día y la hora en que se retomó («Ahora» si es en este momento).', 'Tocá «Reanudar».'],
    ojo: ['No puede ser antes de la pausa ni después de ahora.', 'Si el operario tiene otra tarea en curso, se pausa a la hora elegida y lo que le falta sigue en la cola.'] },
  { k: ['Rearmar tramos ·'], sirve: 'Arma las partes de una tarea que se frenó antes del 21/12 y no quedó partida (se perdieron las horas hechas antes de cada frenada).',
    pasos: ['Completá el inicio del primer tramo.', 'Revisá la tabla: cada tramo va de una retomada a la frenada siguiente. Corregí el día y la hora de cualquiera, borralo con 🗑 o sumá otro con «＋ Agregar tramo».', 'Revisá desde cuándo sigue lo que falta y tocá «Rearmar tramos».'],
    ojo: ['Las horas salen del horario laboral entre esas horas; si el operario hizo otra cosa en el medio, corregí las horas reales en el editor de cada parte.', 'Las frenadas repetidas (misma hora) se juntan en una. «Volver a la propuesta» descarta los cambios de la tabla.', 'Solo aparece en tareas frenadas sin partes. Se deshace con ↶.'] },
  { k: ['Retomar ·'], sirve: 'Vuelve a poner en marcha una pieza frenada o pausada.',
    pasos: ['Elegí quiénes la retoman.', 'Si ya tienen otra en curso, decidí: que siga con esa (esta va a la cola) o pausar esa y arrancar esta ahora.', 'Elegí desde cuándo: ya retomó a esa hora, solo programarla (desde ahora), en el primer hueco libre o un día puntual.'],
    ojo: ['Se puede retomar desde una hora anterior a la frenada actual.', '«Solo programarla» no cuenta horas trabajadas: la deja en la cola desde ahora.'] },
  { k: ['Partir entre operarios'], sirve: 'Reparte una tarea larga (por ejemplo un ensamble) entre dos o más operarios, a la vez o en distintos momentos. La tarea suma las horas de todos.',
    pasos: ['Con «Sumar operario» elegí a quién agregás.', 'Poné las horas de cada uno: son las que le faltan desde ahora.', 'Elegí cuándo empieza cada operario nuevo. Por defecto va a su primer hueco libre; con «Pegar a la anterior» queda detrás de lo que está haciendo o de lo último que terminó; si ya está trabajando, marcá la casilla y poné la hora real.', 'Tocá «Partir». Cada operario queda con su parte, con su propio Iniciar, Pausar y Finalizar.'],
    ojo: ['El que ya la venía haciendo sigue sin cortarse, con las horas que lleva. Con ✕ deja la tarea y lo hecho queda cerrado.', 'Al finalizar una parte, la app pregunta si se terminó toda la tarea: si decís que sí, cierra las demás con las horas que llevan.', 'Para sumar un tercero, partí cualquiera de las partes abiertas. Una tarea frenada hay que retomarla antes.', 'Si estaba en un lote planificado, sale del lote. Se deshace con ↶.'] },
  { k: ['⚙ Nuevo proceso'], sirve: 'Agrega a una pieza otro proceso (por ejemplo soldadura o corte) con su propio operario y su propio tiempo.',
    pasos: ['Elegí el proceso.', 'Ponele un nombre (opcional) para saber qué se hace con esa operación: por ejemplo «Chavetero» en un Fresado. Se ve en la tarea como «Chavetero · Fresado».', 'Elegí el operario (opcional). Con «📅 Ver calendario» ves sus horas libres.', 'Marcá si está «Por hacer» o «Ya se hizo».', 'Confirmá con «⚙ Agregar proceso».'],
    ojo: ['Si ningún operario tiene ese proceso cargado, la lista muestra a todos.', 'El nombre se puede poner o cambiar después: abrí la tarea del proceso y completá «Nombre del proceso».'] },
  { k: ['Editar tarea', 'Nueva pieza', 'Nueva tarea de taller', 'Nuevo repuesto', 'Nueva tarea hija'], sirve: 'Es la ficha de una pieza o repuesto: acá se cargan sus datos y desde acá también se la puede frenar, retomar, tercerizar, duplicar o borrar.',
    pasos: ['Completá el nombre (Pieza), la Cantidad y, en repuestos, cuántas Restan.', 'Si corresponde, cargá Cliente, Entrega comprometida y la fecha de carga de la orden.', 'Elegí la Prioridad (alta, media o baja), la Operación y el Turno.', 'Cargá las horas-hombre planificadas. Si la pieza ya se fabricó antes, el botón «Sugerir» propone el tiempo según el historial.', 'Tocá «Guardar».'],
    ojo: ['«Es solo un grupo» es para pasos sin trabajo propio: suman lo que tienen adentro.', '«Fecha fijada a mano 📌»: la tarea no se corre cuando cambian las etapas anteriores.', 'Las horas adicionales cuentan solo para el costo.', '«Pegar a la anterior» (o dejar el Inicio vacío) usa el primer hueco libre del operario donde la tarea entra entera, sin mover lo planificado, y avisa dónde quedó. Mira desde lo último que terminó, hasta 2 días hábiles atrás; si es más viejo, empieza desde ahora. Cargá antes las horas: si no entra en un hueco, pasa al siguiente.'] },
  { k: ['Editar en lote'], sirve: 'Cambia de una sola vez varias piezas seleccionadas: estado, operación, prioridad, turno, horas, inicio y familia de tiempo.',
    pasos: ['Tildá las piezas en la tabla y tocá «✎ Editar en lote».', 'En «Horas-hombre planificadas» elegí el modo: según la familia o el promedio (estimación de cada pieza), las mismas horas a cada pieza, horas por unidad (× cantidad de cada pieza) o total del lote (se reparte según la cantidad).', 'Elegí la «Familia de tiempo» si querés agruparlas (solo administradores): si no escribiste horas, el modo pasa solo a «Según la familia» y cada pieza muestra su tiempo estimado (en una familia por unión: sus uniones × las horas por unión).', 'Lo que dejás en «— no cambiar —» no se toca. La tabla muestra «antes → después».', 'Para que siga con la planificación, elegí el operario y tocá «Pegar a la anterior» al lado del Inicio: van juntas, una detrás de la otra, al primer hueco donde entran todas. Si destildás «Todas juntas», cada una va al primer hueco donde entra. La columna Inicio muestra dónde queda cada pieza antes de aplicar.', 'Si cargás un inicio (o las pegás a la anterior) y hay 2 o más piezas, queda armado un lote que aparece en «Lotes planificados» en Producción.'],
    ojo: ['Toma solo piezas con trabajo propio (no ensamblajes).', '«Pegar a la anterior» no mueve lo ya planificado ni lo que ya empezó; las piezas sin horas no reservan lugar.', 'Si la misma pieza (mismo código) está pendiente en otro proyecto, OV/OC, caso o taller, aparece el recuadro «La misma pieza está en otros lugares»: con «＋ Sumar» entra a este lote y se edita junto con las demás.', 'Según la familia o el promedio: una pieza sin familia usa el promedio de las veces que ya se fabricó; si nunca se fabricó, si es de una familia por unión sin uniones cargadas o de una familia sin tiempos medidos, no tiene estimación y conserva sus horas.', 'Desde acá también podés tocar «✔ Cerrar en lote…».'] },
  { k: ['Faltan horas extra habilitadas'], sirve: 'Avisa que una tarea cae en horas extra de un día en que el operario no las tiene habilitadas.',
    pasos: ['«Habilitar extras»: indicá las horas extra por día.', '«Pasar a turno normal»: la tarea vuelve al horario normal.', '«Dejar así»: no cambia nada.'], ojo: [] },
  { k: ['Asignar a'], sirve: 'Elegís qué tarea hace un operario en un día y turno determinados.',
    pasos: ['Buscá la pieza por nombre, OV/OC o proyecto.', 'Tocá la tarea: queda asignada a ese operario, ese día y ese turno.'],
    ojo: ['Si la tarea ya tiene a otro operario, se suma (la hacen entre los dos).', 'Si el operario tiene tareas en el otro turno, arriba aparecen para seguirlas acá desde ese día.'] },
  { k: ['Parte del día'], sirve: 'Muestra el parte del día de los operarios, listo para guardar o pegar en un mensaje.',
    pasos: ['Revisá el parte.', 'Tocá «Copiar texto» para pegarlo donde quieras o «Guardar .txt» para bajarlo como archivo.'], ojo: [] },
  { k: ['Exportar planificación'], sirve: 'Arma hojas para imprimir (o guardar como PDF) y un Excel con lo que tiene que hacer cada operario, día por día, para que el taller se guíe cuando no estás.',
    pasos: ['Elegí el primer y el último día.', 'Tildá las hojas que querés: «Calendario por operario» (cada tarea es una barra sobre los días en que se hace), «Lista por operario» y «Lista por operación» (una tarea debajo de la otra).', 'Si tildás el calendario y la lista por operario, el detalle para anotar va solo en la lista.', 'Elegí qué operarios y qué más incluir.', 'Escribí las indicaciones para el equipo (quién decide, a quién llamar): salen en la primera hoja.', 'Mirá los avisos: horas sin planificar, piezas sin horas o sin operario.', 'Tocá «Imprimir / PDF» y, en Destino (Destination), elegí la impresora o «Guardar como PDF» (Save as PDF). «Excel» baja el mismo plan en una planilla.'],
    ojo: ['De dónde salen los datos: cantidad, horas, operación, prioridad y observaciones, del editor de cada tarea; las entregas, del campo «Entrega comprometida» de la OV/OC o del proyecto; las frenadas, del botón Frenar; el material, de la ficha de cada pieza y el stock de StockApp.', '«Hecho», «Horas reales» y «Notas» salen vacíos: se completan a mano en el papel.', 'Es una foto de este momento: si después cambiás el plan, volvé a exportarlo.', 'No lleva costos ni tarifas.', '«Si te sobra tiempo» le da cada pieza sin operario a uno solo, para que no la empiecen dos. No la asigna en la app.', 'Lo que anoten en papel hay que cargarlo a la vuelta.'] },
  { k: ['Programar operarios'], sirve: 'Programa las tareas pendientes entre los operarios que elijas, respetando turnos y dependencias.',
    pasos: ['Elegí los Operarios.', 'Elegí el Turno: Normal, Horas extra o Normal + extras.', 'Con «📅 Ver calendario» mirás sus horas libres.', 'Revisá la lista (las que están «sin horas» no se programan) y confirmá.'],
    ojo: ['«Ojo con las dependencias»: si una predecesora no tiene fecha y no está en la lista, avisa pero no la espera.'] },
  { k: ['Calendario de operarios'], sirve: 'Muestra las horas libres y ocupadas de cada operario, día por día. Desde una tarea, también sirve para elegir en qué hueco empieza.',
    pasos: ['Tocá un día para ver sus horas.', 'Si lo abriste para darle fecha a una tarea, abajo aparece «¿Dónde empieza?», con un renglón por cada hueco del día y otro detrás de la última tarea: tocá «Empieza acá» en el que quieras.', 'Con «Pegar» la ponés detrás de lo anterior del operario sin elegir el día.', 'Abajo, cada tarea del día muestra su ficha: código, cantidad, cliente o proyecto, OV/OC, tiempo total y por unidad, inicio y fin.'], ojo: ['«Pegar a la anterior» en una tarea ya cargada la mueve en el momento (se deshace con ↶); no aparece en las que están en curso, frenadas o finalizadas.', 'Cada renglón dice a qué hora empieza, cuánto lugar hay y cuándo termina.', 'Si no entra entera, avisa qué tarea se va a correr al guardar.', 'Con la tarea sin horas cargadas no se puede saber si entra: cargalas antes.', 'Desde «+ Otro proceso» y «Programar operarios» es solo para mirar.'] },
  { k: ['Carga global de horas', 'Editar carga global'], sirve: 'Carga de una vez las horas de un operario en un período, para los períodos que no tienen datos pieza por pieza.',
    pasos: ['Elegí el Operario y «A qué se dedicó» (un proyecto o Repuestos, Post Venta o Taller en general).', 'Cargá Desde, Hasta y las Horas-hombre del período.', 'Agregá una nota (opcional) y guardá.'],
    ojo: ['La ventana avisa cuántas horas le quedan libres en el período.'] },
  { k: ['Retiro antes o salida parcial'], sirve: 'Registra que un operario se retira antes o falta unas horas en un día, para que sus tareas se corran solo por esas horas.',
    pasos: ['Elegí el Operario y el Día.', 'Poné la hora en que sale (y, si vuelve, a qué hora regresa).', 'Elegí el Motivo, agregá una nota (opcional) y guardá.'],
    ojo: ['Avisa si el día no es laborable o si la hora de regreso es anterior a la de salida.', 'Al volver, retomá su tarea con «Retomar» y la hora de regreso.'] },
  { k: ['Salida de operario', 'Editar salida a Post Venta'], sirve: 'Registra que un operario sale de la planta para atender un caso de Post Venta.',
    pasos: ['Elegí el Operario y el Caso de Post Venta (o «Post Venta (en general)»).', 'Cargá «Sale el» y, si querés, la hora de salida; después «Vuelve el» y la hora de regreso.', 'Agregá una nota (opcional) y guardá.'], ojo: [] },
  { k: ['Importar repuestos', 'Importar árbol de piezas'], sirve: 'Carga muchas piezas de una vez desde una planilla de Excel: repuestos con su OV/OC, o el árbol de piezas de un equipo.',
    pasos: ['Elegí el archivo .xlsx o pegá las celdas copiadas desde Excel y tocá «Usar lo pegado».', 'Indicá a qué campo corresponde cada columna de tu planilla («No usar» para las que sobran).', 'Marcá si la primera fila tiene los títulos y poné la fecha de carga de las órdenes.', 'Revisá la tabla: cada fila dice si es Nueva, Repetida o Ya cargada. Tildá o destildá las que querés (Todas / Ninguna).', 'Tocá «Importar».'],
    ojo: ['Repuestos: la columna «Fecha de venta» también completa la de los repuestos ya cargados, si dejás tildada esa casilla. La «Fecha de carga» es otra cosa: el día en que los pasás a la app.', 'Árbol: las secciones Mecanizado, Soldado y Corte Manual se cargan como «solo grupo» (sin trabajo propio).', 'Una pieza se considera repetida solo si coincide su ruta completa (equipo > sección > pieza). Al reimportar con «Saltear» se cargan solo las que faltan.', 'Para cargar también las fichas de material, tildá la casilla correspondiente (hoja Fichas del mismo archivo).', 'Árbol: abajo se listan las piezas del proyecto que no vienen en la LDM (obsoletas por un rediseño o de otro equipo). Para cada una elegís Dejar, Cerrar sin fabricar o Borrar (con sus hijas); se aplica al importar y se deshace con ↶. Las ya empezadas o finalizadas se eligen una por una.'] },
  { k: ['Importar historial de tiempos'], sirve: 'Carga desde una planilla las fabricaciones pasadas (piezas y horas) para que Tiempos y Costos tenga promedios desde el primer día.',
    pasos: ['Revisá el resumen: fabricaciones, piezas (códigos distintos) y horas en total, de las filas con Estado = Importar.', 'Tocá «Importar».'],
    ojo: ['La planilla tiene las hojas Importar, Tarifas y Materiales. Se elige en Configuración → Datos.'] },
  { k: ['Material para lo que falta fabricar'], sirve: 'Compara el material que necesitan las piezas pendientes con lo que hay en StockApp.',
    pasos: ['Revisá cada material: «No alcanza» en rojo, «Usa material reservado» en amarillo.', 'Con «Ordenar por: Material» cada renglón es un ítem de StockApp; al desplegarlo, sus piezas salen agrupadas por proyecto, caso de Post Venta, Taller y Repuestos.', 'Con «Ordenar por: Proyecto» cada renglón es un proyecto (o Repuestos, o Taller) con todos los materiales que le faltan; al desplegar un material ves sus piezas.', 'Todo arranca cerrado: tocá un renglón o un grupo para abrirlo.'],
    ojo: ['Para que el cálculo sea correcto, cada pieza necesita su ficha de material.', 'En «Ordenar por: Proyecto», el estado de cada material es el general: compara todo lo cargado (de todos los proyectos y repuestos) con el stock. «Necesita acá» es solo lo de ese proyecto.'] },
  { k: ['Importar fichas de material'], sirve: 'Carga de una vez las fichas de muchas piezas: ítem de StockApp, largo del plano, corte, chapa o sin material.',
    pasos: ['Revisá la tabla por código de pieza.', 'Las filas que dicen «reemplaza» pisan una ficha ya cargada.', 'Tocá «Importar».'], ojo: [] },
  { k: ['Piezas nuevas sin ficha'], sirve: 'Lista las piezas que acabás de cargar (importadas, desglosadas por receta o vinculadas) que no tienen material en su ficha, para que no queden fuera del control de material.',
    pasos: ['Las piezas van agrupadas por proyecto, caso de Post Venta, Taller o Repuestos; tocá un grupo para abrirlo.', 'Tocá «✎ Cargar ficha» y elegí el ítem de StockApp, «Sale de chapa (nesting)» o «No consume material de stock». Al guardar, la pieza queda marcada «✓ Material cargado».', 'Cuando termines tocá «Listo», o «Más tarde» para seguir después.'],
    ojo: ['Una pieza aparece una sola vez por código, con la cantidad sumada.', 'Las que quedan sin material siguen en Material → «Piezas sin ficha de material».', 'Solo los administradores pueden cargar la ficha.'] },
  { k: ['Ficha de '], sirve: 'La ficha guarda, por código de pieza, cómo se fabrica: su familia de tiempo y el material que consume. Vale para todas las veces que se fabrica.',
    pasos: ['Elegí la «Familia de tiempo» (piezas que se fabrican igual y llevan el mismo tiempo) o «Sin familia (tiempo propio)». Si es por unión, cargá las uniones soldadas.', 'En «Material de la pieza» elegí el ítem de StockApp, «Sale de chapa (nesting)», «No consume material de stock» o el de la familia.', 'Cargá el largo del plano (mm) y el corte de serrucho (mm) si es distinto del general.', 'Si es chapa, cargá el rectángulo de corte (lado 1 y lado 2, en mm).', 'En «Operaciones por defecto» cargá, en orden, las operaciones que lleva la pieza (por ejemplo Torneado y después Fresado) y, si querés, el nombre de lo que se hace (por ejemplo «Chavetero») y las horas por unidad de cada una.', 'Tocá «Guardar».'],
    ojo: ['Mientras no tenga material elegido aparece un aviso amarillo.', 'Una chapa que se cuenta en kg se cuesta por el peso por unidad.', 'Con 2 o más operaciones, al volver a cargar la pieza (a mano, importada o por receta) la app le arma los procesos: la primera es la operación de la pieza y las demás quedan como partes que arrancan cuando termina la anterior.', 'Las horas por unidad de la ficha son una estimación: sirven para cotizar y para las recetas mientras no haya registros reales.'] },
  { k: ['Agrupar en familia de tiempo'], sirve: 'Junta varias piezas en una familia de tiempo para estimar y repartir sus horas.',
    pasos: ['Elegí una familia existente o «+ Nueva familia» (con nombre).', 'Si es por unión, cargá las uniones de cada pieza: la ventana muestra las medidas juntas y el valor por unión.', 'Tocá «Agrupar».'],
    ojo: ['Se muestra la base medida (h por unión) y a cuántas fabricaciones equivale.'] },
  { k: ['Familias de tiempo'], sirve: 'Lista las familias de tiempo, ordenadas por tipo (operación) y por nombre, y te deja crearlas, editarlas y borrarlas.',
    pasos: ['Cada tipo es un desplegable (arranca cerrado): tocá su título para ver las familias que tiene.', '«+ Nueva familia» crea una vacía (nombre, tipo y por pieza / por unión); «✎ Editar» cambia el nombre, el tipo o la borra: antes de guardar o borrar pide confirmación.', 'En las familias por unión ves la base medida (h por unión) y las uniones de cada pieza; «sacar» la quita de la familia y «ficha» abre su ficha.', 'Cerrá con «Listo».'], ojo: [] },
  { k: ['Nueva familia de tiempo', 'Editar familia de tiempo'], sirve: 'Crea una familia de tiempo vacía o cambia una existente, sin elegir piezas antes.',
    pasos: ['Escribí el nombre y elegí el tipo (una de las operaciones de Configuración).', 'Elegí si es por pieza o por unión (en por unión podés poner la base medida al crearla).', 'Tocá «Crear» o «Guardar»; al editar y al borrar la app pide confirmación.'], ojo: ['Las familias sin tipo van al final, en «Sin tipo».', 'Una familia nueva queda sin piezas hasta que se las sumás.'] },
  { k: ['Completar fichas desde el historial'], sirve: 'Arma las fichas de piezas ya fabricadas con el material y el peso que se cargaron en sus fabricaciones.',
    pasos: ['Revisá por pieza el material y el peso por unidad (kg) que salen del historial.', 'Confirmá con el botón de abajo para crear las fichas que faltan.'], ojo: [] },
  { k: ['Cotizar', 'Editar cotización'], sirve: 'Estima el costo de algo que todavía no fabricaste (un ítem o un conjunto con sus piezas hijas), sin que cuente como tiempo de referencia.',
    pasos: ['Escribí el ítem (código - descripción).', 'Arriba elegí «Las horas que cargo son»: por 1 unidad o del lote completo.', 'Cargá la operación y las horas-hombre propias del conjunto (solo armado y soldadura).', 'Con «+ Subítem (Add subitem)» sumá cada pieza hija: código, cantidad por conjunto, horas, operación y material. Con «＋ Adentro» armás un subconjunto con sus propias piezas (cantidad por 1 unidad de lo de arriba).', 'Desde una receta (Tiempos y Costos → abrir el producto → «Cotizar») el árbol y las horas estimadas ya vienen cargados.', 'Con «✎ Editar ficha» elegí el ítem real de StockApp para que el material salga por consumo.', 'Revisá Material, Mano de obra y Costo total, y tocá «Guardar».'],
    ojo: ['No entra al promedio de tiempos: cuando fabriques la pieza aparece como «Sugerir N h (cotización, tentativo)» y lo aplicás vos.', 'Las horas de cada subítem son las de ese subítem dentro de 1 conjunto (o del lote, según el selector), en cualquier nivel.', 'Si la ficha de una pieza tiene varias operaciones con sus horas, el costo reparte las horas como en la ficha, cada una con su tarifa.', 'El material genérico por peso es solo un respaldo.'] },
  { k: ['Planificar'], sirve: 'Arma el plan de producción: le pone día y operario a las piezas según operaciones, turnos y dependencias.',
    pasos: ['Elegí, si querés, una operación (o «Todas las operaciones»).', 'Destildá las piezas que no querés planificar ahora (quedan en «No incluidas» para volver a tildarlas).', 'A las piezas sin horas cargales ahí mismo las horas (o «Usar N h» si hay sugerencia), la familia y la ficha de material.', 'Elegí los operarios; al elegir uno ves su calendario.', 'Para rehacer también lo ya planificado, tildá «Volver a planificar también las piezas que ya tienen día y operario».', 'Revisá el plan y tocá «Aplicar plan».'],
    ojo: ['Las piezas sin horas no frenan el plan: quedan afuera hasta que les cargues horas.', 'La familia y la ficha de material se guardan en el momento, aunque después canceles el plan; las horas se guardan al aplicar.', 'Si cambiás el operario de una pieza, el resto se recalcula.', '«Volver a lo que sugiere el plan» deshace los cambios hechos a mano.'] },
  // ----- Configuración -----
  { k: ['Operarios'], sirve: 'La lista de personas de planta. Las tareas se asignan a estos operarios.',
    pasos: ['Tocá «+ Operario» y cargá Apellido y Nombre.', 'Elegí su operación Principal y, si hace otras, la Secundaria y la Terciaria: la app las sugiere en ese orden.', 'Dejá tildado «Activo» mientras trabaje; «Activo desde» indica desde qué día cuenta.', 'Si no viene todos los días, tildá «Ocasional» y cargá sus días en «Días que viene (ocasionales)».'],
    ojo: ['Borrar un operario también borra sus ausencias y lo saca de las tareas donde figuraba.'] },
  { k: ['Días que viene (ocasionales)'], sirve: 'Para los operarios marcados como «Ocasional»: indicás los días en que sí viene.',
    pasos: ['Elegí el operario.', 'Tocá cada día en que viene (azul = viene). Tocalo de nuevo para sacarlo.', 'Cambiá de mes con ◀ ▶.'],
    ojo: ['Los demás días no suma horas ni se le asigna trabajo.', 'Si no hay ocasionales, primero marcalos en la sección Operarios.'] },
  { k: ['Cargar ausencias (calendario)'], sirve: 'Carga una ausencia marcando los días en un calendario.',
    pasos: ['Elegí el operario y el motivo («Otro» te deja escribir uno nuevo).', 'Hacé clic en el primer día y después en el último (para un solo día, agregá solo ese).', 'Tocá «Agregar ausencia» («Limpiar» empieza de nuevo).'],
    ojo: ['En los días de ausencia las tareas del operario no avanzan: terminan más tarde y ese día no suma horas.'] },
  { k: ['Calendario de ausencias'], sirve: 'Muestra en un calendario todas las ausencias cargadas.',
    pasos: ['Es solo para mirar. Las ausencias se cargan en «Cargar ausencias (calendario)» o en la lista «Ausencias».'], ojo: [] },
  { k: ['Motivos de ausencia'], sirve: 'Los motivos que se pueden elegir al cargar una ausencia, y el color con que se ve cada uno en los calendarios.',
    pasos: ['Tocá «+ Motivo».', 'Escribí el nombre y elegí el color.', 'Borrá los que no uses.'],
    ojo: ['Si cambiás un nombre, las ausencias ya cargadas se renombran solas.', 'Un motivo que no está en la lista se ve en amarillo.'] },
  { k: ['Ausencias'], sirve: 'La lista de ausencias por operario. En esos días sus tareas no avanzan.',
    pasos: ['Tocá «+ Ausencia».', 'Elegí el operario, Desde y Hasta.', 'Con «Sale a las» (primer día) o «Vuelve a las» (último día) se descuentan solo esas horas: sirve para un retiro, una salida parcial o una llegada tarde.', 'Elegí el Motivo.'],
    ojo: ['A la derecha ves cuántos días hábiles cubre y si incluye hoy.'] },
  { k: ['Operaciones'], sirve: 'Los tipos de trabajo de la planta (por ejemplo Tornería, Corte láser o Soldadura), con su etapa y su tarifa.',
    pasos: ['Tocá «+ Operación» y escribí el nombre.', 'Etapa: el orden de fabricación. Las de etapa menor se hacen primero; 0 = en paralelo (no espera ni frena a otras).', 'Tarifa: con cuál tarifa de mano de obra se calcula su costo.', 'Tildá «Se puede solapar» solo en máquinas automáticas (centro de mecanizado, router).'], ojo: [] },
  { k: ['Códigos de operación'], sirve: 'Relaciona los 3 primeros números de un código TPFR o TPFD con una operación, para que se complete sola al cargar o importar una pieza.',
    pasos: ['Tocá «+ Código», escribí el número (3 cifras) y elegí la operación.', 'Probalo en «Probar un código» (por ejemplo TPFR-120-045-01).', '«Aplicar a las piezas cargadas» completa la operación de las piezas que ya están.'],
    ojo: ['Si un número está repetido aparece «número repetido».'] },
  { k: ['Tarifas de mano de obra'], sirve: 'El costo de la hora de cada tipo de trabajo, en USD.',
    pasos: ['Tocá «+ Tarifa», escribí el nombre y el valor en USD/h.', 'Después asociá cada tarifa a su operación en la sección Operaciones.'],
    ojo: ['Al cambiar un valor queda anotada la fecha.'] },
  { k: ['Materiales'], sirve: 'Precio por kg de respaldo para el costo de material.',
    pasos: ['Tocá «+ Material», escribí el nombre y el precio por kg en USD.'],
    ojo: ['Es solo un respaldo: el costo sale del precio de cada ítem de StockApp. Estos se usan mientras una pieza no tenga ítem de StockApp con precio.'] },
  { k: ['Corte de serrucho'], sirve: 'Cuánto material se lleva el serrucho en cada corte, para calcular cuánto consume cada pieza.',
    pasos: ['Cargá el «Corte por defecto (mm)».', 'Con «+ Rango» definí cortes distintos según el diámetro: «Hasta Ø (mm)» y «Corte (mm)».'],
    ojo: ['La medida es el diámetro del ítem de StockApp (o el ancho o espesor si no tiene diámetro).', 'En la ficha de una pieza se puede poner otro valor.'] },
  { k: ['Sobrante de chapa'], sirve: 'Un porcentaje extra que se suma al costo de la chapa por lo que no se aprovecha (bordes y restos entre rectángulos).',
    pasos: ['Escribí el Sobrante (%). Con 0 o vacío no se suma nada.'],
    ojo: ['Se suma sobre la fracción de chapa del rectángulo de corte de cada pieza.'] },
  { k: ['Horarios laborales'], sirve: 'La jornada de invierno y de verano, que la app usa para calcular horas y fechas de fin.',
    pasos: ['Cargá Entrada, Salida, Descanso desde y Minutos de descanso de cada temporada.', 'Para cambiar de temporada tocá «Pasar a horario de verano» (o de invierno): rige desde hoy.'],
    ojo: ['La jornada neta tiene que dar 9 h; si no, aparece en rojo.'] },
  { k: ['Feriados'], sirve: 'Los días en que no se trabaja: la app no los cuenta como hábiles.',
    pasos: ['Con «+ Feriado» cargás la fecha y el nombre.', '«Nacionales 2026» y «No laborables 2026» cargan las listas de una vez, sin repetir las que ya están.'], ojo: [] },
  { k: ['Jornadas reducidas'], sirve: 'Días hábiles en que se trabaja menos horas, por ejemplo media jornada el 24 y el 31 de diciembre.',
    pasos: ['Tocá «+ Jornada reducida» y elegí la fecha y el motivo.', 'La entrada y la salida vienen con media jornada: corregilas si hace falta.', 'Si el descanso cae dentro del horario, destildalo cuando ese día no lo hacen.', 'Al guardar, si hay tareas planificadas que chocan, la app dice cuántas y pregunta si las corre.'],
    ojo: ['Vale para todos los operarios. Si sale antes uno solo, usá Ausencias.', 'Las horas extra de ese día arrancan desde la salida reducida.', 'No sirve para sábados, domingos ni feriados: esos días se cargan con horas extra.', 'Al borrarla, las tareas que se corrieron no vuelven solas a su lugar (se deshace con ↶).'] },
  { k: ['Usuarios y permisos'], sirve: 'Quiénes pueden entrar a la app y qué pueden hacer.',
    pasos: ['Cargá el mail del usuario en «Nuevo usuario».', 'Elegí por separado si ve o edita «Repuestos y Producción» y «Proyectos».', 'Tildá «Administrador» para darle todos los permisos.', '«Mail para cambiar contraseña» le manda un mail para elegir una nueva.'],
    ojo: ['Solo entran los mails de esta lista.', 'Cargá a cada operario con contraseña.'] },
  { k: ['Datos'], sirve: 'Exportar, copiar y volver a cargar los datos de la app.',
    pasos: ['«Exportar repuestos y proyectos a .xlsx» baja todo a Excel.', '«Guardar copia de seguridad» baja un archivo; «Restaurar una copia» lo vuelve a cargar.', '«Importar historial de tiempos (.xlsx)» carga fabricaciones desde una planilla.', 'Si sos el dueño, activá la «Copia automática a Google Drive» una vez en cada equipo.', '«Pasar las tareas abiertas a Normal + extra» cambia de una vez el turno de las que ya estaban cargadas (las nuevas ya arrancan así).', '«Marcar secciones como solo grupo» pasa de una vez las secciones Mecanizado, Soldado y Corte Manual que ya estaban cargadas.', '«Pasar las planificadas a Próximo a realizar» cambia de una vez el estado de las pendientes que ya tenían operario (las nuevas pasan solas al asignarlo).'],
    ojo: ['«Empezar en blanco con mis datos» borra tareas, proyectos, operarios, ausencias y horas extra (quedan operaciones, horarios, feriados y usuarios).', 'Bajá una copia de seguridad cada tanto.'] },
];
const ayudaDe = t => { const s = String(t || ''); return AYUDA.find(a => a.k.some(p => s.startsWith(p))) || null; };
const AYUDA_ABIERTAS = { n: 0 };   // mientras hay una ayuda abierta, Esc cierra solo esa y no la ventana de abajo
function AyudaDlg({ a, titulo, onClose }) {
  useEffect(() => { AYUDA_ABIERTAS.n++; return () => { AYUDA_ABIERTAS.n--; }; }, []);
  return <Modal title={'Ayuda · ' + String(titulo || a.k[0]).split(' · ')[0].trim()} onClose={onClose} arriba sinAyuda foot={<><span className="sp" /><button className="btn pri-b" autoFocus onClick={onClose}>Entendido</button></>}>
    <div className="ayuda-b">
      <h3>Para qué sirve</h3><p>{a.sirve}</p>
      <h3>Cómo se carga</h3><ol>{a.pasos.map((p, i) => <li key={i}>{p}</li>)}</ol>
      {a.ojo && a.ojo.length > 0 && <><h3>Ojo con…</h3><ul className="ojo">{a.ojo.map((p, i) => <li key={i}>{p}</li>)}</ul></>}
    </div>
  </Modal>;
}
function AyudaBtn({ a, titulo }) {
  const [ab, setAb] = useState(false);
  return <>
    <button type="button" className="ayuda-btn" aria-label="Ayuda: cómo se carga esto" title="Ayuda: cómo se carga esto" onClick={e => { e.stopPropagation(); setAb(true); }}>?</button>
    {ab && createPortal(<div onKeyDown={e => e.stopPropagation()} onMouseDown={e => e.stopPropagation()}><AyudaDlg a={a} titulo={titulo} onClose={() => setAb(false)} /></div>, document.body)}
  </>;
}
function ConfirmarDlg({ titulo, texto, si = 'Sí', peligro, fecha, onSi, no, onNo, onClose }) {   // no + onNo: segunda opción (por ejemplo "No, solo guardar")
  const [f, setF] = useState(fecha || '');
  useEffect(() => { const k = e => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } }; window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, [onClose]);
  return <div className="ovl ovl-conf">
    <div className="modal conf" role="alertdialog" aria-label={titulo}>
      <header><h2>{titulo}</h2></header>
      <div className="modal-b"><p>{texto}</p>{fecha !== undefined && <label className="fld">¿Qué día terminó?<input type="date" value={f} max={E.today()} onChange={e => setF(e.target.value)} /></label>}</div>
      <footer><button className="btn canc-b" autoFocus={!!peligro} onClick={onClose}>Cancelar</button>{no && <button className="btn" onClick={() => { onClose(); onNo(); }}>{no}</button>}<button className={'btn ' + (peligro ? 'danger' : 'ok-b')} autoFocus={!peligro} onClick={() => { onClose(); onSi(fecha !== undefined ? (f || E.today()) : undefined); }}>{si}</button></footer>
    </div>
  </div>;
}
function Bar({ v, color }) { return <span className="pbar"><i style={{ width: Math.min(100, Math.max(0, v)) + '%', background: color || 'var(--accent)' }} /></span>; }
const fHM = h => { const tm = Math.round((Number(h) || 0) * 60); return tm < 60 ? `${tm} min` : `${Math.floor(tm / 60)} h${tm % 60 ? ` ${tm % 60} min` : ''}`; };
// importes en dólares (USD), con 2 decimales
const fPlata = n => 'US$ ' + (Number(n) || 0).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fFecha = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}` : '—';
function HM({ value, onChange, cant, titulo }) { const tm = Math.round((Number(value) || 0) * 60), h = Math.floor(tm / 60), m = tm % 60;
  return <span className="hm"><input type="number" min="0" value={h} aria-label="Horas" onChange={e => onChange(Math.max(0, Math.floor(Number(e.target.value) || 0)) + m / 60)} /><small>h</small>
    <input type="number" min="0" max="59" value={m} aria-label="Minutos" onChange={e => onChange(h + Math.min(59, Math.max(0, Math.round(Number(e.target.value) || 0))) / 60)} /><small>min</small><CalcBtn cant={cant} titulo={titulo} onUse={onChange} /></span>; }
/* ===== Calculadora para los campos de horas ===== */
// Evalúa + − × ÷ y paréntesis respetando el orden de las operaciones (sin eval)
function calcular(ex) {
  const s = String(ex).replace(/,/g, '.').replace(/×|x/gi, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/\s/g, ''); let i = 0;
  const num = () => { const m = /^\d*\.?\d+|^\d+\./.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; return Number(m[0]); };
  const fac = () => { if (s[i] === '-') { i++; return -fac(); } if (s[i] === '(') { i++; const v = sum(); if (s[i] === ')') i++; return v; } return num(); };
  const prod = () => { let v = fac(); while (s[i] === '*' || s[i] === '/') { const o = s[i++]; if (i >= s.length) break; const w = fac(); v = o === '*' ? v * w : v / w; } return v; };
  const sum = () => { let v = prod(); while (s[i] === '+' || s[i] === '-') { const o = s[i++]; if (i >= s.length) break; const w = prod(); v = o === '+' ? v + w : v - w; } return v; };
  if (!s) return null; try { const v = sum(); return isFinite(v) ? v : null; } catch (e) { return null; }
}
let calcUnidad = (() => { try { return localStorage.getItem('calc-unidad') || 'h'; } catch (e) { return 'h'; } })();
function Calculadora({ cant, titulo, onUse, onClose }) {
  const [ex, setEx] = useState(''); const [un, setUn] = useState(calcUnidad); const [hist, setHist] = useState(null);
  const v = calcular(ex); const horas = v === null ? null : Math.max(0, un === 'min' ? v / 60 : v);
  const cambiarU = u => { setUn(u); calcUnidad = u; try { localStorage.setItem('calc-unidad', u); } catch (e) { } };
  const tecla = k => setEx(e => { if (k === 'C') return ''; if (k === '⌫') return e.slice(0, -1); if (k === '=') { const r = calcular(e); if (r === null) return e; setHist(e); return String(Math.round(r * 10000) / 10000).replace('.', ','); }
    const op = '+−×÷'.includes(k); if (op && !e && k !== '−') return e; if (op && '+−×÷'.includes(e.slice(-1))) return e.slice(0, -1) + k; if (k === ',' && e.split(/[+−×÷()]/).pop().includes(',')) return e; return e + k; });
  const usar = () => { if (horas === null) return; onUse(Math.round(horas * 10000) / 10000); onClose(); };
  const ref = useRef({}); ref.current = { tecla, usar, onClose };
  useEffect(() => { const k = e => { const r = ref.current; let t = null;
      if (/^[0-9]$/.test(e.key)) t = e.key; else if (e.key === ',' || e.key === '.') t = ','; else if (e.key === '+') t = '+'; else if (e.key === '-') t = '−'; else if (e.key === '*' || e.key === 'x') t = '×'; else if (e.key === '/') t = '÷';
      else if (e.key === '(' || e.key === ')') t = e.key; else if (e.key === 'Backspace') t = '⌫'; else if (e.key === 'Delete') t = 'C'; else if (e.key === '=') t = '=';
      else if (e.key === 'Enter') { e.preventDefault(); e.stopImmediatePropagation(); r.usar(); return; } else if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); r.onClose(); return; }
      if (t !== null && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); e.stopImmediatePropagation(); r.tecla(t); } };
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true); }, []);
  const teclas = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', ',', '⌫', '='];
  return createPortal(<div className="calc-ovl" onMouseDown={e => e.stopPropagation()} onClick={e => e.stopPropagation()}>
    <div className="calc" role="dialog" aria-label="Calculadora">
      <div className="calc-h"><b>🧮 Calculadora</b>{titulo && <span className="mut">{titulo}</span>}<button className="btn ghost sm" onClick={onClose} aria-label="Cerrar">✕</button></div>
      <div className="calc-d"><small className="mut">{hist ? hist + ' =' : ' '}</small><div className="calc-ex">{ex || '0'}</div>
        <small className={horas === null && ex ? 'c-bad' : 'mut'}>{horas === null ? (ex ? 'Cuenta incompleta' : 'Escribí la cuenta, por ejemplo 0,75 × ' + (cant || 12)) : '= ' + fHM(horas) + (un === 'min' ? ` (${fN(Math.round(horas * 100) / 100)} h)` : '')}</small></div>
      <div className="calc-u"><span className="mut">La cuenta da</span><div className="seg"><button className={un === 'h' ? 'on' : ''} onClick={() => cambiarU('h')}>horas</button><button className={un === 'min' ? 'on' : ''} onClick={() => cambiarU('min')}>minutos</button></div></div>
      {cant > 1 && <button className="btn sm calc-cant" onClick={() => setEx(e => { const b = e && !'+−×÷('.includes(e.slice(-1)) ? e : e.replace(/[+−×÷]$/, ''); return b ? (/[+−]/.test(b) ? '(' + b + ')' : b) + '×' + cant : e; })} disabled={!ex}>× cantidad de la pieza ({cant})</button>}
      <div className="calc-k">{teclas.map(k => <button key={k} className={'ck' + ('÷×−+'.includes(k) ? ' op' : k === '=' ? ' eq' : k === 'C' || k === '⌫' ? ' fn' : '')} onClick={() => tecla(k)}>{k}</button>)}</div>
      <div className="calc-f"><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={horas === null} onClick={usar}>Usar {horas === null ? '' : fHM(horas)}</button></div>
      <small className="mut calc-tip">Podés usar el teclado: números, + − * /, Enter para usar el resultado, Esc para cerrar.</small>
    </div></div>, document.body);
}
function CalcBtn({ onUse, cant, titulo, className = '' }) {
  const [ab, setAb] = useState(false);
  return <><button type="button" className={'calcb ' + className} title="Calculadora (por ejemplo tiempo unitario × cantidad)" aria-label="Abrir calculadora" onClick={e => { e.preventDefault(); e.stopPropagation(); setAb(true); }}>🧮</button>
    {ab && <Calculadora cant={cant} titulo={titulo} onUse={onUse} onClose={() => setAb(false)} />}</>;
}
function Desvio({ real, plan }) { const d = real - plan; if (!(plan > 0)) return null; return <span className={Math.abs(d) < 0.02 ? 'mut' : d > 0 ? 'c-bad' : 'c-ok'}>{Math.abs(d) < 0.02 ? 'igual a lo proyectado' : `${d > 0 ? '+' : '−'}${fHM(Math.abs(d))} (${d > 0 ? '+' : '−'}${Math.round(Math.abs(d) / plan * 100)}%)`}</span>; }
// Qué puede cambiar cada usuario. Las mismas reglas están también en Firebase (codigo/reglas-produccionapp.txt).
function permiso(p, n, pm) {
  if (pm.admin) return null;
  if (['cfg', 'operarios', 'operaciones', 'feriados', 'usuarios', 'codigos', 'materiales', 'cotizaciones', 'tarifas', 'historico', 'fichas', 'motivosAus', 'prearmadas'].some(k => p[k] !== n[k])) return 'Solo un administrador puede cambiar la configuración.';
  if (p.asignaciones !== n.asignaciones) return 'Solo un administrador puede cargar horas globales.';
  const DEF = ['nombre', 'cant', 'prioridad', 'operacionId', 'hh', 'preds', 'parentId', 'entrega', 'proyId'];
  const old = Object.fromEntries(p.tareas.map(t => [t.id, t])); const seen = new Set(); let rep = false, proyDef = p.proyectos !== n.proyectos, proyProg = false;
  n.tareas.forEach(t => { seen.add(t.id); const o = old[t.id]; if (o === t) return;
    if (t.tipo === 'rep') { rep = true; return; }
    if (!o) { if (t.parte) proyProg = true; else proyDef = true; return; }
    if (!t.parte && DEF.some(k => JSON.stringify(o[k]) !== JSON.stringify(t[k]))) proyDef = true; else proyProg = true; });
  p.tareas.forEach(t => { if (!seen.has(t.id)) { if (t.tipo === 'rep') rep = true; else proyDef = true; } });
  if (p.extras !== n.extras || p.extraModo !== n.extraModo || p.ausencias !== n.ausencias) rep = true;
  if (rep && !pm.rep) return 'Este usuario no puede editar Repuestos ni Producción.';
  if (proyDef && !pm.proy) return 'Este usuario no puede editar Proyectos.';
  if (proyProg && !pm.rep && !pm.proy) return 'Este usuario es solo de consulta.';
  return null;
}
const CAMPOS = { nombre: 'pieza', cant: 'cantidad', restan: 'lo que resta', material: 'material', peso: 'peso', tiempoFuera: 'descartada del promedio', prioridad: 'prioridad', estado: 'estado', operacionId: 'operación', ops: 'operarios', turno: 'turno', inicio: 'inicio', hh: 'duración', hhReal: 'horas reales', avance: 'avance', entrega: 'entrega', orden: 'OV/OC', cliente: 'cliente', creada: 'fecha de carga', fechaVenta: 'fecha de venta', parentId: 'grupo', frenada: 'freno', despachar: 'pieza para despachar', origen: 'origen', motivo: 'motivo', cantEnv: 'cantidad enviada', fechaEnvio: 'fecha de envío', remito: 'N° de remito', destinatario: 'destinatario', remitoOk: 'remito verificado' };
const FER2026 = [['01-01', 'Año Nuevo'], ['02-16', 'Carnaval'], ['02-17', 'Carnaval'], ['03-24', 'Día de la Memoria'], ['04-02', 'Veteranos y Caídos en Malvinas'], ['04-03', 'Viernes Santo'], ['05-01', 'Día del Trabajador'], ['05-25', 'Revolución de Mayo'], ['06-15', 'Paso a la Inmortalidad de Güemes'], ['06-20', 'Paso a la Inmortalidad de Belgrano'], ['07-09', 'Día de la Independencia'], ['08-17', 'Paso a la Inmortalidad de San Martín'], ['10-12', 'Respeto a la Diversidad Cultural'], ['11-23', 'Soberanía Nacional'], ['12-08', 'Inmaculada Concepción'], ['12-25', 'Navidad']];
const NOLAB2026 = [['03-23', 'Día no laborable'], ['07-10', 'Día no laborable'], ['12-07', 'Día no laborable']];
function describir(p, n) {
  const out = []; let k = '';
  const val = (S, f, v) => f === 'turno' ? ({ normal: 'normal', extra: 'horas extra', ambos: 'normal + extra' }[v] || v) : f === 'ops' ? ((v || []).map(o => opName(S, o)).join(', ') || 'sin asignar') : f === 'operacionId' ? operName(S, v) : f === 'inicio' ? fDT(v) : f === 'avance' ? `${Math.round(v || 0)}%` : f === 'frenada' ? (v ? `frenada (${v.motivo})` : 'sin frenar') : f === 'parentId' ? (v ? ((S.tareas.find(x => x.id === v) || {}).nombre || '—') : 'primer nivel') : (v === '' || v == null ? '—' : String(v));
  const dif = (o, t) => Object.keys(CAMPOS).filter(f => JSON.stringify(o[f]) !== JSON.stringify(t[f]));
  if (p.tareas !== n.tareas) { const old = Object.fromEntries(p.tareas.map(t => [t.id, t])), neu = new Set(n.tareas.map(t => t.id));
    const add = n.tareas.filter(t => !old[t.id]), del = p.tareas.filter(t => !neu.has(t.id)), chg = n.tareas.filter(t => old[t.id] && old[t.id] !== t && dif(old[t.id], t).length);
    const lista = l => l.length > 3 ? `${l.length} tareas` : l.map(t => `"${t.nombre}"`).join(', ');
    if (add.length) out.push('Agregó ' + lista(add)); if (del.length) out.push('Borró ' + lista(del));
    if (chg.length) out.push(chg.slice(0, 3).map(t => `"${t.nombre}": ${dif(old[t.id], t).map(f => `${CAMPOS[f]} ${val(p, f, old[t.id][f])} → ${val(n, f, t[f])}`).join(', ')}`).join(' · ') + (chg.length > 3 ? ` · y ${chg.length - 3} tareas más` : ''));
    if (out.length) k = 't:' + [...add, ...del, ...chg].slice(0, 4).map(t => t.id).join() + ':' + (chg[0] ? dif(old[chg[0].id], chg[0]).join() : ''); }
  [['proyectos', 'Cambió proyectos'], ['prearmadas', 'Cambió tareas prearmadas'], ['asignaciones', 'Cambió cargas globales de horas'], ['extras', 'Cambió horas extra'], ['extraModo', 'Cambió el uso de una extra'], ['ausencias', 'Cambió ausencias'], ['motivosAus', 'Cambió motivos de ausencia'], ['operarios', 'Cambió operarios'], ['operaciones', 'Cambió operaciones'], ['codigos', 'Cambió códigos de operación'], ['materiales', 'Cambió materiales'], ['tarifas', 'Cambió tarifas de mano de obra'], ['historico', 'Cambió el historial importado'], ['fichas', 'Cambió la ficha de una pieza (material y peso)'], ['cotizaciones', 'Cambió cotizaciones'], ['feriados', 'Cambió feriados'], ['usuarios', 'Cambió usuarios o permisos'], ['cfg', (p.cfg || {}).reducidas !== (n.cfg || {}).reducidas ? 'Cambió las jornadas reducidas' : 'Cambió horarios o apariencia']]
    .forEach(([key, txt]) => { if (p[key] !== n[key] && !(key === 'extraModo' && p.extras !== n.extras)) { out.push(txt); k += '|' + key; } });
  return out.length ? { k, txt: out.join(' · ') } : null;
}
function espera(S, V, t) { const pr = E.predsDe(S, t); if (t.estado === 'terminada' || !pr.length) return null; let best = null;
  pr.forEach(pid => { const p = V.byId[pid], r = p && V.D[pid]; if (!p) return; if (r.estado === 'terminada') { const f = E.finTerc(p); if (f && f > E.nowDT() && (!best || f > (best.fin || ''))) best = { nombre: p.nombre + ' (tercerizada, vuelve ' + fD(p.tercFecha) + ')', fin: f }; return; } if (!best || (r.fin || '') > (best.fin || '')) best = { nombre: p.nombre, fin: r.fin }; }); return best; }
function juntar(up, ui, op, nombre) { let n = 0; up(s => { const r = E.compactar(s, op); n = r.n; return r.n ? r.S : s; });
  ui.toast(n ? `${n} ${n === 1 ? 'tarea adelantada' : 'tareas adelantadas'}${nombre ? ' de ' + nombre : ''}. Quedan marcadas en el cartel de Producción.` : 'No hay huecos para cerrar: las tareas ya están juntas o esperan a otra.'); }
// Avisa cómo se movió la cadena del operario al cerrar una tarea
const avisoCadena = r => r && r.n ? (r.dir < 0
  ? `Terminó antes de lo planificado: ${r.n === 1 ? 'la tarea que venía detrás se adelantó' : r.n + ' tareas que venían detrás se adelantaron'}. Quedan marcadas en el cartel de Producción.`
  : `Terminó después de lo planificado: ${r.n === 1 ? 'la tarea que venía detrás se corrió' : r.n + ' tareas que venían detrás se corrieron'}. Quedan marcadas en el cartel de Producción.`) : '';
// Finalizar una tarea y que la cadena siga (vivo = desde el Taller, en el momento)
function cerrarTarea(up, ui, id, hh, vivo, msg) { let r = null;
  up(s => { const t = s.tareas.find(x => x.id === id); if (!t) return s; const l = E.llevado(s, t); r = E.finalizarYEncadenar(s, id, hh !== undefined ? hh : (l > 0 ? l : t.hhReal), vivo); return r.S; });
  // Si era una parte de una pieza partida y quedan otras partes sin finalizar, avisa que el padre sigue en pausa y cuáles faltan (30/11)
  const pa = r && E.partesAbiertas(r.S, id), falta = pa && pa.abiertas.length ? `"${pa.padre.nombre}" sigue ${pa.abiertas.some(E.corriendo) ? 'en curso' : 'en pausa'}: falta finalizar ${pa.abiertas.map(x => x.nombre).join(', ')}.` : '';
  const a = avisoCadena(r), txt = [a || msg, falta].filter(Boolean).join(' '); if (txt) ui.toast(txt); }
// ---- Frenar y retomar (trabajos que se paran por días) ----
const diasFrenada = t => Math.max(0, E.diffDays((t.frenada.desde || '').slice(0, 10), E.today()));
const txtFreno = t => { const f = t.frenada, d = diasFrenada(t); return `${f.motivo}${f.hasta ? ` · hasta el ${fD(f.hasta)}${f.hastaHora ? ' ' + f.hastaHora : ''}` : ' · sin fecha'} · ${d === 0 ? 'desde hoy' : `hace ${d} ${d === 1 ? 'día' : 'días'}`}`; };
function FrenoTag({ t }) { if (!E.estaFrenada(t)) return null;
  return <><span className="tag fren">⏸ Frenada · {txtFreno(t)}</span>{t.frenada.nota && <span className="fren-nota">{t.frenada.nota}</span>}</>; }
// Pausar o frenar: "sigue en la cola" es la pausa de siempre; frenar deja lo que falta afuera del calendario (o desde una fecha)
function TercerizarDlg({ id, ids, onClose }) {
  const { S, up, ui } = useApp();
  const lista = (ids || [id]).filter(i => { const x = S.tareas.find(y => y.id === i); return x && x.estado !== 'terminada' && !S.tareas.some(c => c.parentId === i); });   // solo piezas sin hijos y sin finalizar
  const multi = lista.length > 1, t = S.tareas.find(x => x.id === lista[0]);
  const [prov, setProv] = useState(''); const [fecha, setFecha] = useState(''); const [nota, setNota] = useState(''); const [q, setQ] = useState(() => String(Math.max(1, Number(t && t.cant) || 1)));
  if (!t) return null;
  const total = Math.max(1, Number(t.cant) || 1), elige = !multi && total > 1 && !(Number(t.cantEnv) > 0), c = elige ? Math.min(total, Math.max(1, Math.floor(Number(q)) || total)) : total;
  const ok = () => { let n = 0; up(s => { let S2 = s; lista.forEach(i => { const r = E.tercerizar(S2, i, { proveedor: prov, fecha, nota, cant: multi ? undefined : c }); S2 = r.S; n += r.n; }); return S2; });
    ui.toast((multi ? `${lista.length} piezas tercerizadas` : c < total ? `${c} de ${total} unidades tercerizadas` : 'Tercerizada') + (prov.trim() ? ' en ' + prov.trim() : '') + (fecha ? ` · vuelve el ${fD(fecha)}` : '') + (n ? `. ${n === 1 ? 'La tarea que venía detrás se adelantó' : n + ' tareas que venían detrás se adelantaron'}.` : '.')); onClose(); };
  return createPortal(<Modal title={multi ? `Tercerizar · ${lista.length} piezas` : 'Tercerizar · ' + t.nombre} onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn terc-b" onClick={ok}>↗ Tercerizar{multi ? ` (${lista.length})` : ''}</button></>}>
    {multi && <p className="mut">{lista.map(i => S.tareas.find(x => x.id === i).nombre).join(' · ')}</p>}
    {elige && <label className="fld">Cantidad a tercerizar (de {total})<input type="number" min="1" max={total} step="1" value={q} onChange={e => setQ(e.target.value)} />{c < total && <small className="hint">Se divide la pieza: {c} {c === 1 ? 'unidad queda' : 'unidades quedan'} tercerizadas y {total - c} siguen en planta (con las horas repartidas en proporción).</small>}</label>}
    <label className="fld">Proveedor (opcional)<input type="text" value={prov} placeholder="Ej.: Plegados Rossi" onChange={e => setProv(e.target.value)} /></label>
    <label className="fld">Vuelve el (opcional)<input type="date" value={fecha} onChange={e => setFecha(e.target.value)} /></label>
    <label className="fld">Notas (opcional)<textarea rows="2" value={nota} placeholder="Ej.: se retira el lunes con el plano rev. B" onChange={e => setNota(e.target.value)} /></label>
    <p className="mut">{multi ? 'Las piezas quedan' : 'La pieza queda'} como finalizada{multi ? 's' : ''} y tercerizada{multi ? 's' : ''}: no ocupan operarios ni horas de planta. Si cargás la fecha de regreso, las tareas que dependen de {multi ? 'ellas' : 'ella'} (Predecesoras) esperan hasta ese día. Después podés usar "Volver a planta" en cada una.</p>
  </Modal>, document.body);
}
// Pasar una pieza a "finalizada, sin fecha" (o ponerle fecha a una que no la tiene): pregunta cuándo se finalizó; por defecto, hoy (3/12)
// 08/12: avisa si al finalizar estas piezas queda alguna pieza partida en pausa (faltan otras partes). Mira el estado ya finalizado (S2).
const avisoPausa = (S2, ids) => { const vistos = new Set();
  return ids.map(id => { const pa = E.partesAbiertas(S2, id); if (!pa || !pa.abiertas.length || vistos.has(pa.padre.id)) return ''; vistos.add(pa.padre.id);
    return `"${pa.padre.nombre}" sigue ${pa.abiertas.some(E.corriendo) ? 'en curso' : 'en pausa'}: falta finalizar ${pa.abiertas.map(x => x.nombre).join(', ')}.`; }).filter(Boolean).join(' '); };
// Cerrar en lote (10/12): finalizar juntas varias piezas iguales o de la misma familia (aunque estén en padres distintos) y repartir las horas reales entre ellas.
function CierreLoteDlg({ ids, onClose }) {
  const { S, V, up, ui } = useApp();
  const lista = ids.map(i => S.tareas.find(x => x.id === i)).filter(t => t && (t.estado !== 'terminada' || t.sinFecha) && !t.tercerizada && !S.tareas.some(c => c.parentId === t.id));
  const kF0 = t => E.claveCod((t.nombre || '').replace(/\s*\(parte \d+\)\s*$/i, ''));
  const [tot, setTot] = useState(''); const [base, setBase] = useState(() => lista.length && lista.every(t => E.familiaDe(S, kF0(t))) ? 'fam' : 'cant'); const [modo, setModo] = useState('hoy'); const [fecha, setFecha] = useState(() => E.nowDT().slice(0, 16));
  // 18/12: cada pieza Hecha, Parcial (unidades hechas) o No se hizo (sale del lote y pasa a Próxima a realizar, sin operario ni fecha)
  const [sel, setSel] = useState({}), [fabU, setFabU] = useState({}), [iniR, setIniR] = useState('');
  if (!lista.length) return null;
  const est = t => sel[t.id] || 'hecha', uDe = t => E.unidadesDe(t), fabDe = t => Math.floor(Number(fabU[t.id]) || 0);
  const parcOk = t => fabDe(t) > 0 && fabDe(t) < uDe(t);
  const activos = lista.filter(t => est(t) !== 'no' && !(est(t) === 'parcial' && fabDe(t) <= 0)), nNo = lista.length - activos.length, nPar = activos.filter(t => est(t) === 'parcial').length;
  const ajust = activos.map(t => est(t) === 'parcial' && parcOk(t) ? { ...t, cant: fabDe(t), cantFab: fabDe(t), restan: null, hh: (Number(t.hh) || 0) * fabDe(t) / uDe(t) } : t);
  const n2 = v => Math.round(v * 100) / 100, kF = t => E.claveCod((t.nombre || '').replace(/\s*\(parte \d+\)\s*$/i, ''));
  // 'fam': estimación de la familia de cada pieza (por unión: sus uniones × horas por unión; por pieza: horas por unidad × cantidad); sin estimación, sus horas planificadas
  const T = tot === '' ? null : Math.max(0, Number(tot) || 0);
  const llev = t => { const l = E.llevado(S, t); return l > 0 ? l : Number(t.hhReal) || 0; };
  const cierre = modo === 'hoy' ? E.nowDT() : modo === 'otra' ? fecha : null;
  // 23/12: inicio real del lote (por defecto, el de la primera pieza); el lote queda siempre entre ese inicio y el cierre
  const iniPlan = activos.map(t => t.inicio).filter(Boolean).sort()[0] || '', iniMal = modo !== 'sin' && !!cierre && activos.length > 0 && E.ventanasLote(S, activos, cierre, iniR || undefined).some(v => !v.ini);
  const auto = T === null && modo !== 'sin' && cierre && !iniMal ? E.horasLote(S, ajust, cierre, iniR || undefined, base) : null;
  const nuevoA = auto ? auto.hs : E.repartoLote(S, ajust, T, base), nuevo = lista.map(t => { const k = activos.indexOf(t); return k < 0 ? 0 : nuevoA[k]; });
  // 18/12: se ubican una detrás de la otra (por operario, en el orden planificado, desde el inicio de la primera)
  const items = activos.map((t, i) => ({ id: t.id, h: nuevoA[i] }));
  const cad = modo === 'sin' || !cierre || iniMal ? [] : E.cadenaLote(S, items, cierre, { inicio: iniR || undefined, hastaCierre: modo === 'otra' }), cadDe = {}; cad.forEach((c, k) => { cadDe[c.id] = { ...c, k }; });
  const orden = cad.length ? [...lista].sort((a, b) => (cadDe[a.id] ? cadDe[a.id].k : 1e9) - (cadDe[b.id] ? cadDe[b.id].k : 1e9)) : lista, apretada = cad.some(c => c.apretada), pisa = E.pisadasLote(S, cad);
  const hVent = iniMal || !cierre ? 0 : E.ventanasLote(S, activos, cierre, iniR || undefined).reduce((a, v) => a + v.cap * v.nOp, 0);
  const hhAct = lista.reduce((a, t) => a + llev(t), 0), hhPlan = lista.reduce((a, t) => a + (Number(t.hh) || 0), 0), cantT = lista.reduce((a, t) => a + Math.max(1, Number(t.cant) || 1), 0);
  const fams = lista.map(t => E.familiaDe(S, kF(t))), nCod = new Set(lista.map(claveP)).size;
  const mezcla = nCod > 1 && (fams.some(f => !f) || new Set(fams.map(f => f && f.id)).size > 1);
  const finalizar = () => {
    if (modo === 'otra' && (!fecha || fecha > E.nowDT().slice(0, 16))) { ui.toast(!fecha ? 'Elegí el día y la hora' : 'La fecha no puede ser posterior a ahora'); return; }
    if (iniMal) { ui.toast('Cargá a qué hora empezó el lote: tiene que ser antes de la hora en que terminó'); return; }
    if (!activos.length) { ui.toast('No hay ninguna pieza hecha: marcá al menos una como Hecha o Parcial'); return; }
    const mal = lista.find(t => est(t) === 'parcial' && fabDe(t) >= uDe(t)); if (mal) { ui.toast(`«${mal.nombre}»: las unidades hechas tienen que ser menos de ${uDe(mal)} (si se hicieron todas, marcala Hecha)`); return; }
    let ns = null, pr = null;
    up(s0 => { const sm = {}; lista.forEach(t => { if (!s0.tareas.some(x => x.id === t.id)) return; sm[t.id] = est(t) === 'hecha' ? 'hecha' : est(t) === 'no' ? 'no' : fabDe(t) > 0 ? fabDe(t) : 'no'; });
      pr = E.prepararCierreParcial(s0, sm);
      ns = E.cerrarLote(pr.S, items.map(it => ({ id: pr.mapa[it.id], h: it.h })).filter(it => it.id), modo, fecha, iniR || undefined);
      ns = pr.padres.reduce((a, p) => E.recalcRestan(a, p), ns); return ns; });
    const falta = ns ? avisoPausa(ns, activos.map(t => (pr && pr.mapa[t.id]) || t.id).filter(id => { const x = ns.tareas.find(y => y.id === id); return !(x && pr && pr.padres.includes(x.parentId)); })) : '';   // lo partido acá ya se avisa en el mensaje
    ui.toast(`${activos.length} ${activos.length === 1 ? 'pieza finalizada' : 'piezas finalizadas'}${T !== null ? ` · ${n2(T).toLocaleString('es-AR')} h repartidas` : auto && auto.ventana ? ` · ${n2(hVent).toLocaleString('es-AR')} h repartidas` : ''}${pr && pr.partidas ? ` · ${pr.partidas} ${pr.partidas === 1 ? 'partida' : 'partidas'} (lo que falta, en una parte nueva)` : ''}${pr && pr.sacadas ? ` · ${pr.sacadas} sin hacer` : ''}${pr && (pr.partidas || pr.sacadas) ? ': pasan a Próximas a realizar, sin operario ni fecha' : ''}. Podés deshacerlo arriba.${falta ? ' ' + falta : ''}`); onClose(); };
  return createPortal(<Modal title={`Cerrar en lote · ${lista.length} ${lista.length === 1 ? 'pieza' : 'piezas'}`} onClose={onClose} wide foot={<><span className="mut">{fN(cantT)} unidades en total</span><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" data-enter onClick={finalizar}>{activos.length === lista.length && !nPar ? `Finalizar las ${lista.length}` : `Finalizar ${activos.length} de ${lista.length}`}</button></>}>
    <p className="mut">Poné a qué hora empezó y terminó el lote: las piezas quedan una detrás de la otra dentro de ese horario, sin tocar lo de antes. Si dejás vacío el total, la app reparte las horas trabajadas entre el inicio y el fin (sin contar los descansos).</p>
    <p className="mut">¿Faltó algo, por ejemplo material? En cada pieza elegí <b>Parcial</b> (y cuántas unidades se hicieron) o <b>No se hizo</b>: lo que falta sale del lote y pasa a Próximas a realizar, sin operario ni fecha, para planificarlo después.</p>
    {(nNo > 0 || nPar > 0) && <p className="note">{activos.length} {activos.length === 1 ? 'pieza se finaliza' : 'piezas se finalizan'}{nPar ? ` (${nPar} parcial${nPar === 1 ? '' : 'es'}: lo hecho se cierra y lo que falta queda en una parte nueva)` : ''}{nNo ? ` · ${nNo} ${nNo === 1 ? 'no se hizo' : 'no se hicieron'}` : ''}. Las horas se reparten solo entre lo hecho.</p>}
    {mezcla && <p className="note">Ojo: no todas son de la misma familia de tiempo. Revisá que de verdad se hayan fabricado juntas.</p>}
    <div className="form lote">
      <label>Horas reales totales del lote<span className="incalc"><input type="number" min="0" step="0.25" placeholder={(auto ? 'automático: ' + n2(nuevoA.reduce((a, h) => a + h, 0)).toLocaleString('es-AR') : 'hoy suman ' + fN(hhAct)) + (hhPlan ? ' · plan ' + fN(hhPlan) : '')} value={tot} onChange={e => setTot(e.target.value)} /><CalcBtn cant={cantT} titulo="Horas reales totales del lote" onUse={v => setTot(String(n2(v)))} /></span></label>
      <label>Repartir según<select value={base} onChange={e => setBase(e.target.value)}><option value="fam">Estimación de la familia (por unión o por pieza)</option><option value="cant">Cantidad de unidades de cada pieza</option><option value="plan">Horas planificadas de cada pieza</option><option value="igual">Partes iguales</option></select></label>
    </div>
    <div className="row wrap"><label className="chk"><input type="radio" name="cl-modo" checked={modo === 'hoy'} onChange={() => setModo('hoy')} /> Terminó ahora</label>
      <label className="chk"><input type="radio" name="cl-modo" checked={modo === 'otra'} onChange={() => setModo('otra')} /> Terminó antes (otra hora o día)</label>
      <label className="chk"><input type="radio" name="cl-modo" checked={modo === 'sin'} onChange={() => setModo('sin')} /> Sin fecha puntual</label></div>
    {modo !== 'sin' && <div className="form lote">
      <label>Empezó<input type="datetime-local" id="cl-ini" value={iniR || iniPlan.slice(0, 16)} max={(cierre || E.nowDT()).slice(0, 16)} onChange={e => setIniR(e.target.value)} /></label>
      <label>Terminó{modo === 'otra' ? <input type="datetime-local" id="cl-fin" value={fecha} max={E.nowDT().slice(0, 16)} onChange={e => setFecha(e.target.value)} /> : <input type="datetime-local" value={cierre.slice(0, 16)} disabled />}</label>
    </div>}
    {iniMal && <p className="note bad">{iniR || iniPlan ? 'El inicio no es anterior a la hora en que terminó' : 'El lote no tiene hora de inicio'}: cargá en «Empezó» a qué hora arrancó de verdad.</p>}
    {apretada && T !== null && <p className="note">Entre el inicio y el fin hay {n2(hVent).toLocaleString('es-AR')} h de trabajo (sin descansos) y cargaste {n2(T).toLocaleString('es-AR')} h. Las horas quedan como las cargaste y las piezas se acomodan dentro de ese horario; si no es así, corregí el inicio, el fin o el total.</p>}
    {auto && auto.ventana && hhPlan > 0 && hVent > hhPlan * 1.5 && <p className="note">Entre el inicio y el fin hay {n2(hVent).toLocaleString('es-AR')} h de trabajo y lo planificado eran {fN(hhPlan)} h. Revisá la hora de inicio y de fin, o escribí el total.</p>}
    {pisa.length > 0 && <p className="note bad">Ojo, se pisa con otra tarea del mismo operario: {pisa.slice(0, 3).map(x => `«${x.tarea.nombre}» (${opName(S, x.op)}, ${fDT(x.ini)} → ${x.fin ? fDT(x.fin) : 'en curso'})`).join('; ')}{pisa.length > 3 ? ` y ${pisa.length - 3} más` : ''}. Revisá «Empezó» y «Terminó».</p>}
    <div className="scroll"><table className="tt lote-t"><thead><tr><th>¿Se hizo?</th><th>Pieza</th>{cad.length > 0 && <th>Queda de → a</th>}<th>Equipo / padre</th><th className="num">Cant.</th><th>Familia</th><th className="num">HH plan</th><th className="num">HH real hoy</th><th className="num">HH real final</th></tr></thead>
      <tbody>{[...orden.filter(t => activos.includes(t)), ...lista.filter(t => !activos.includes(t))].map(t => { const i = lista.indexOf(t), c = cadDe[t.id], rt = V.rootOf(t), pa = t.parentId && V.byId[t.parentId], h0 = llev(t), h1 = nuevo[i];
        const e = est(t);
        return <tr key={t.id} className={activos.includes(t) ? '' : 'lotec-fin'}><td style={{ whiteSpace: 'nowrap' }}><select aria-label="¿Se hizo?" value={e} onChange={ev => setSel(p => ({ ...p, [t.id]: ev.target.value }))}><option value="hecha">Hecha</option><option value="parcial">Parcial</option><option value="no">No se hizo</option></select>
          {e === 'parcial' && <span className="lote-par"><input type="number" min="1" max={uDe(t) - 1} step="1" style={{ width: 58 }} aria-label="Unidades hechas" placeholder="0" value={fabU[t.id] || ''} onChange={ev => setFabU(p => ({ ...p, [t.id]: ev.target.value }))} /> <small className="mut">de {uDe(t)} u</small>{fabDe(t) >= uDe(t) && <small className="c-bad" style={{ display: 'block' }}>menos de {uDe(t)}</small>}{fabDe(t) <= 0 && <small className="mut" style={{ display: 'block' }}>¿cuántas se hicieron?</small>}</span>}</td><td>{t.nombre}</td>{cad.length > 0 && <td style={{ whiteSpace: 'nowrap' }}>{c && c.ini ? fDT(c.ini) + ' → ' + fDT(c.fin) : '—'}{c && t.ops.length ? <small className="mut" style={{ display: 'block' }}>{t.ops.map(o => opName(S, o)).join(', ')}</small> : null}</td>}<td>{rt.id === t.id ? '—' : rt.nombre + (pa && pa.id !== rt.id ? ' › ' + pa.nombre : '')}</td><td className="num">{t.cant}</td><td>{fams[i] ? fams[i].nombre : '—'}</td><td className="num">{fN(Number(t.hh) || 0)}</td>
          <td className="num">{h0 ? fN(h0) : '—'}</td><td className="num">{Math.abs(h1 - h0) > 0.004 ? <b>{fN(h1)}</b> : fN(h1)}</td></tr>; })}</tbody></table></div>
    <p className="mut">Con fecha ("hoy" u otra), las piezas entran a Tiempos y Costos y a los promedios. "Sin fecha puntual" las deja finalizadas sin entrar a los promedios.</p>
  </Modal>, document.body);
}
/* Tareas por revisar (11/12): piezas abiertas que probablemente deberían estar cerradas (E.abiertasRevisar), con su origen y el motivo; se cierran o borran en lote */
function AbiertasDlg({ onClose }) {
  const { S, up, ui } = useApp();
  const todas = useMemo(() => E.abiertasRevisar(S), [S.tareas, S.proyectos]);
  const nC = todas.filter(x => x.cerrar).length;
  const [ver, setVer] = useState(nC ? 'cerrar' : 'todas'); const [tipo, setTipo] = useState(''); const [q, setQ] = useState(''); const [sel, setSel] = useState(() => new Set());
  const ql = q.trim().toLowerCase();
  const lista = todas.filter(x => (ver === 'todas' || x.cerrar) && (!tipo || x.tipo === tipo) && (!ql || `${x.pieza} ${x.origen} ${x.padre}`.toLowerCase().includes(ql)));
  const eleg = lista.filter(x => sel.has(x.id)), todasSel = lista.length > 0 && eleg.length === lista.length;
  const tipos = [...new Set(todas.map(x => x.tipo))];
  const tog = id => setSel(a => { const b = new Set(a); if (b.has(id)) b.delete(id); else b.add(id); return b; });
  const togTodas = () => setSel(a => { const b = new Set(a); if (todasSel) lista.forEach(x => b.delete(x.id)); else lista.forEach(x => b.add(x.id)); return b; });
  const cerrar = () => { const ids = eleg.map(x => x.id), sinHacer = eleg.filter(x => !(x.llev > 0)).length;
    ui.confirmar({ titulo: `¿Cerrar ${ids.length} ${ids.length === 1 ? 'tarea' : 'tareas'}?`, si: 'Sí, cerrar',
      texto: `Pasan a finalizadas, sin día puntual, con las horas que ya llevaban.${sinHacer ? ` ${sinHacer === 1 ? 'Una nunca se hizo (sin horas)' : sinHacer + ' nunca se hicieron (sin horas)'}: ${sinHacer === 1 ? 'no se costea' : 'no se costean'} ni ${sinHacer === 1 ? 'entra' : 'entran'} a los promedios.` : ''} Podés deshacerlo con ↶.`,
      onSi: () => { let n = 0; up(s => { const r = E.cerrarAbiertas(s, ids); n = r.n; return r.n ? r.S : s; }); setSel(new Set()); ui.toast(`${n} ${n === 1 ? 'tarea cerrada' : 'tareas cerradas'}. Podés deshacerlo arriba.`); } }); };
  const borrar = () => { const ids = eleg.filter(x => !x.nHijos).map(x => x.id), salt = eleg.length - ids.length; if (!ids.length) { ui.toast('Las elegidas tienen piezas hijas: abrilas y borralas desde su editor'); return; }
    ui.confirmar({ titulo: `¿Borrar ${ids.length} ${ids.length === 1 ? 'tarea' : 'tareas'}?`, si: 'Sí, borrar', peligro: true,
      texto: `Se borran del sistema, con sus horas y su historial.${salt ? ` ${salt} con piezas hijas ${salt === 1 ? 'no se borra' : 'no se borran'}.` : ''} Si ya se fabricaron, mejor cerrarlas. Podés deshacerlo con ↶.`,
      onSi: () => { up(s => E.borrarAbiertas(s, ids)); setSel(new Set()); ui.toast(`${ids.length} ${ids.length === 1 ? 'tarea borrada' : 'tareas borradas'}. Podés deshacerlo arriba.`); } }); };
  return createPortal(<Modal title="Tareas por revisar" wide onClose={onClose} foot={<><span className="mut">{eleg.length ? `${eleg.length} ${eleg.length === 1 ? 'elegida' : 'elegidas'}` : 'Tildá las que quieras cerrar o borrar'}</span><span className="sp" />
    <button className="btn danger" disabled={!eleg.length} onClick={borrar}>Borrar las elegidas</button><button className="btn pri-b" disabled={!eleg.length} onClick={cerrar}>Cerrar las elegidas</button></>}>
    <p className="mut">Piezas que siguen abiertas, con el proyecto, caso, taller u OV/OC al que pertenecen. Solo mira: no cambia nada hasta que cerrés o borrés las que tildes.</p>
    <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
      <div className="seg"><button className={ver === 'cerrar' ? 'on' : ''} onClick={() => setVer('cerrar')}>Deberían estar cerradas ({nC})</button><button className={ver === 'todas' ? 'on' : ''} onClick={() => setVer('todas')}>Todas las abiertas ({todas.length})</button></div>
      <select value={tipo} onChange={e => setTipo(e.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{tipos.map(t => <option key={t} value={t}>{t}</option>)}</select>
      <input type="search" placeholder="Buscar pieza, proyecto u OV/OC…" value={q} onChange={e => setQ(e.target.value)} style={{ minWidth: 200 }} /></div>
    {!lista.length ? <p className="mut" style={{ marginTop: 12 }}>{ver === 'cerrar' ? 'No hay tareas abiertas que deban estar cerradas con estos filtros.' : 'No hay tareas abiertas con estos filtros.'}</p> :
      <div className="scroll" style={{ marginTop: 10 }}><table className="tt"><thead><tr><th><input type="checkbox" className="selc" aria-label="Elegir todas las de la lista" checked={todasSel} onChange={togTodas} /></th><th>De dónde</th><th>Pieza</th><th>Estado</th><th>Planificada</th><th>Motivo</th><th /></tr></thead>
        <tbody>{lista.map(x => <tr key={x.id}>
          <td><input type="checkbox" className="selc" aria-label="Elegir" checked={sel.has(x.id)} onChange={() => tog(x.id)} /></td>
          <td style={{ whiteSpace: 'normal', minWidth: 130 }}><b>{x.origen}</b><small className="mut" style={{ display: 'block' }}>{x.tipo}</small></td>
          <td style={{ whiteSpace: 'normal', minWidth: 130 }}><b>{x.pieza}</b>{x.padre && <small className="mut" style={{ display: 'block' }}>en {x.padre}</small>}</td>
          <td style={{ whiteSpace: 'normal' }}>{estTxt(x.estado)}<small className="mut" style={{ display: 'block' }}>{x.ops.length ? x.ops.map(o => opName(S, o)).join(', ') : 'sin operario'}</small></td>
          <td style={{ whiteSpace: 'normal' }}>{x.inicio ? fDT(x.inicio) : <span className="mut">sin fecha</span>}<small className="mut" style={{ display: 'block' }}>creada {x.creada ? x.creada.slice(0, 10).split('-').reverse().join('/') : '—'}</small></td>
          <td style={{ whiteSpace: 'normal', minWidth: 150 }}>{x.motivos.length ? x.motivos.map((m, i) => <span key={i} className={'tag ' + (m.c ? 'bad' : '')} style={{ marginRight: 4, display: 'inline-block', marginBottom: 2 }}>{m.t}</span>) : <span className="mut">—</span>}</td>
          <td><button className="btn sm" title="Abrir la pieza para revisarla" onClick={() => ui.modal({ k: 'task', id: x.id })}>✎</button></td></tr>)}</tbody></table></div>}
  </Modal>, document.body);
}
/* Repuestos repetidos (30/12): la misma pieza cargada dos veces en una OV/OC, y la misma pieza pedida en varias OV/OC */
function RepetidosDlg({ onClose }) {
  const { S, V, up, ui } = useApp();
  const R = useMemo(() => E.repetidosRep(S), [S.tareas]);
  const [ver, setVer] = useState(() => R.dobles.length || !R.otras.length ? 'dobles' : 'otras'); const [q, setQ] = useState(''); const [sel, setSel] = useState(() => new Set());
  const ql = q.trim().toLowerCase(), pasa = g => !ql || g.filas.some(x => `${x.t.orden} ${x.t.cliente} ${x.t.nombre}`.toLowerCase().includes(ql));
  const lista = R[ver].filter(pasa), eleg = R.dobles.flatMap(g => g.filas).filter(x => sel.has(x.id) && !x.hecha);
  const tog = id => setSel(a => { const b = new Set(a); b.has(id) ? b.delete(id) : b.add(id); return b; });
  const sobran = R.dobles.filter(g => !g.distinta && pasa(g)).flatMap(g => g.filas.slice(1)).filter(x => !x.hecha);
  const borrar = () => { const ids = eleg.map(x => x.id), sin = R.dobles.filter(g => g.filas.every(x => ids.includes(x.id)));
    if (sin.length) { ui.toast(`Dejá al menos una de ${sin[0].filas[0].t.orden}: tildaste todas`); return; }
    ui.confirmar({ titulo: `¿Borrar ${ids.length} ${ids.length === 1 ? 'repuesto repetido' : 'repuestos repetidos'}?`, si: 'Sí, borrar', peligro: true,
      texto: `${eleg.slice(0, 6).map(x => x.t.orden + ' ' + x.t.nombre).join(' · ')}${eleg.length > 6 ? ` y ${eleg.length - 6} más` : ''}. La otra carga de cada uno queda. Podés deshacerlo con ↶.`,
      onSi: () => { up(s => E.borrarAbiertas(s, ids)); setSel(new Set()); ui.toast(`${ids.length} ${ids.length === 1 ? 'repetido borrado' : 'repetidos borrados'}. Podés deshacerlo arriba.`); } }); };
  const doble = ver === 'dobles';
  return createPortal(<Modal title="Repuestos repetidos" wide onClose={onClose} foot={doble ? <><button className="btn" disabled={!sobran.length} title="Tilda las que sobran sin empezar y deja la más avanzada o completa de cada una" onClick={() => setSel(new Set(sobran.map(x => x.id)))}>Tildar las que sobran ({sobran.length})</button><span className="sp" /><button className="btn danger" disabled={!eleg.length} onClick={borrar}>Borrar las elegidas{eleg.length ? ` (${eleg.length})` : ''}</button></> : <><span className="sp" /><button className="btn" onClick={onClose}>Listo</button></>}>
    <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
      <div className="seg"><button className={doble ? 'on' : ''} onClick={() => setVer('dobles')}>Cargados dos veces ({R.dobles.length})</button><button className={doble ? '' : 'on'} onClick={() => setVer('otras')}>Misma pieza en otras OV/OC ({R.otras.length})</button></div>
      <input id="rpt-q" type="search" placeholder="Buscar pieza, cliente u OV/OC…" value={q} onChange={e => setQ(e.target.value)} style={{ minWidth: 200 }} /></div>
    <p className="mut">{doble ? 'La misma pieza más de una vez en la misma OV/OC: lo más probable es que sobre una. Las empezadas o finalizadas no se pueden borrar desde acá.' : 'La misma pieza pendiente en órdenes distintas: son pedidos separados, pero conviene fabricarlos juntos.'}</p>
    {!lista.length ? <p className="mut">{ql ? 'Nada coincide con la búsqueda.' : doble ? 'No hay repuestos cargados dos veces.' : 'No hay piezas repetidas entre las OV/OC abiertas.'}</p> :
      lista.map(g => <div className="rptg" key={g.k}>
        <div className="rptg-t"><b>{g.filas[0].t.nombre}</b>{doble ? g.distinta && <span className="tag warn">cantidades distintas: revisar</span> : <><span className="tag">{fN(g.total)} u. en {g.filas.length} órdenes</span><button className="btn sm" onClick={() => { const ids = g.filas.map(x => x.id).filter(id => !V.D[id].parent); if (!ids.length) { ui.toast('Son productos armados: planificá sus piezas'); return; } ui.modal({ k: 'lote', ids }); }}>✎ Editar en lote</button></>}</div>
        <div className="scroll"><table className="tt"><thead><tr>{doble && <th />}<th /><th>OV/OC</th><th>Cliente</th><th>Pieza</th><th className="num">Cant.</th><th>Fecha de venta</th><th>Estado</th><th>Operario</th><th>Cargada</th></tr></thead>
          <tbody>{g.filas.map((x, i) => { const d = V.D[x.id] || {}; return <tr key={x.id}>
            {doble && <td>{x.hecha ? <span className="mut" title="Ya se empezó o se finalizó">🔒</span> : <input type="checkbox" className="selc" aria-label={'Elegir ' + x.t.orden + ' ' + x.t.nombre} checked={sel.has(x.id)} onChange={() => tog(x.id)} />}</td>}
            <td><button className="btn sm" title="Abrir el repuesto" aria-label="Abrir el repuesto" onClick={() => ui.modal({ k: 'task', id: x.id })}>✎</button></td><td><b>{x.t.orden || 'Sin OV/OC'}</b></td><td>{x.t.cliente || '—'}</td>
            <td style={{ whiteSpace: 'normal', minWidth: 200 }}>{x.t.nombre}{doble && i === 0 && <span className="tag ok" style={{ marginLeft: 6 }}>{x.hecha ? 'la más avanzada' : 'conviene dejar esta'}</span>}</td>
            <td className="num">{x.t.cant}</td><td>{x.t.fechaVenta ? fFecha(x.t.fechaVenta) : '—'}</td><td>{estTxt(d.estado || x.t.estado)}</td>
            <td style={{ whiteSpace: 'normal' }}>{(d.ops && d.ops.length ? d.ops : x.t.ops).map(o => opName(S, o)).join(', ') || '—'}</td><td>{x.t.creada ? fFecha(x.t.creada.slice(0, 10)) : '—'}</td>
</tr>; })}</tbody></table></div></div>)}
  </Modal>, document.body);
}
function FechaFinDlg({ ids, sin, onClose }) {
  const { S, up, ui } = useApp();
  const lista = (ids || []).map(i => S.tareas.find(x => x.id === i)).filter(Boolean);
  const [modo, setModo] = useState('hoy'); const [fecha, setFecha] = useState(() => E.nowDT().slice(0, 16));
  if (!lista.length) return null;
  const multi = lista.length > 1;
  const finalizar = () => {
    if (modo === 'otra' && (!fecha || fecha > E.nowDT().slice(0, 16))) { ui.toast(!fecha ? 'Elegí el día y la hora' : 'La fecha no puede ser posterior a ahora'); return; }
    let ns = null;
    up(s => { ns = lista.reduce((a, t0) => { const t = a.tareas.find(x => x.id === t0.id); if (!t) return a; const l = E.llevado(a, t), h = l > 0 ? l : t.hhReal;
      if (modo === 'hoy') return E.finalizarYEncadenar(a, t.id, h).S;
      const b = E.finalizar(a, t.id, h); return { ...b, tareas: b.tareas.map(x => x.id === t.id ? { ...x, finReal: fecha, realFin: !!(x.inicio && x.inicio < fecha) } : x) }; }, s); return ns; });
    const falta = ns ? avisoPausa(ns, lista.map(t => t.id)) : '';
    ui.toast(`${multi ? lista.length + ' piezas finalizadas' : 'Finalizada'} ${modo === 'hoy' ? 'hoy' : 'el ' + fDT(fecha)}. Podés deshacerlo arriba.${falta ? ' ' + falta : ''}`); onClose(); };
  const dejar = () => { let ns = null; up(s => { ns = lista.reduce((a, t) => E.setEstado(a, t.id, 'sinfecha'), s); return ns; }); const falta = ns ? avisoPausa(ns, lista.map(t => t.id)) : '';
    ui.toast(`${multi ? lista.length + ' piezas quedaron' : 'Quedó'} finalizada${multi ? 's' : ''}, sin fecha puntual. Podés deshacerlo arriba.${falta ? ' ' + falta : ''}`); onClose(); };
  return createPortal(<Modal title={multi ? `¿Cuándo se finalizaron? · ${lista.length} piezas` : '¿Cuándo se finalizó? · ' + lista[0].nombre} onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button>{sin && <button className="btn" onClick={dejar}>Dejar sin fecha</button>}<button className="btn pri-b" data-enter onClick={finalizar}>Finalizar</button></>}>
    {multi && <p className="mut">{lista.map(t => t.nombre).join(' · ')}</p>}
    <label className="chk"><input type="radio" name="ff-modo" checked={modo === 'hoy'} onChange={() => setModo('hoy')} /> Hoy (ahora)</label>
    <label className="chk"><input type="radio" name="ff-modo" checked={modo === 'otra'} onChange={() => setModo('otra')} /> Otra fecha</label>
    {modo === 'otra' && <label className="fld">Día y hora en que se finalizó<input type="datetime-local" value={fecha} max={E.nowDT().slice(0, 16)} onChange={e => setFecha(e.target.value)} /></label>}
    <p className="mut">Con fecha, {multi ? 'las piezas entran' : 'la pieza entra'} a Tiempos y Costos y a los promedios. {sin ? '"Dejar sin fecha" las deja como estaban: finalizadas sin día puntual.' : ''}</p>
  </Modal>, document.body);
}
// Editor de la tarea (8/12): al elegir "finalizada, sin fecha puntual" pregunta cuándo se finalizó. No guarda nada: carga el fin real en lo que se está editando (se guarda con Guardar). onElegir(null) = dejar sin fecha
function FechaFinEdDlg({ onElegir, onClose }) {
  const { ui } = useApp(); const [modo, setModo] = useState('hoy'); const [fecha, setFecha] = useState(() => E.nowDT().slice(0, 16));
  const ok = () => { if (modo === 'otra' && (!fecha || fecha > E.nowDT().slice(0, 16))) { ui.toast(!fecha ? 'Elegí el día y la hora' : 'La fecha no puede ser posterior a ahora'); return; } onElegir(modo === 'hoy' ? E.nowDT() : modo === 'otra' ? fecha : null); onClose(); };
  return createPortal(<Modal title="¿Cuándo se finalizó?" arriba onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" data-enter onClick={ok}>Aceptar</button></>}>
    <label className="chk"><input type="radio" name="ffe-modo" checked={modo === 'hoy'} onChange={() => setModo('hoy')} /> Hoy (ahora)</label>
    <label className="chk"><input type="radio" name="ffe-modo" checked={modo === 'otra'} onChange={() => setModo('otra')} /> Otra fecha</label>
    {modo === 'otra' && <label className="fld">Día y hora en que se finalizó<input type="datetime-local" value={fecha} max={E.nowDT().slice(0, 16)} onChange={e => setFecha(e.target.value)} /></label>}
    <label className="chk"><input type="radio" name="ffe-modo" checked={modo === 'sin'} onChange={() => setModo('sin')} /> Dejar sin fecha</label>
    <p className="mut">Con fecha, la pieza entra a Tiempos y Costos y a los promedios. Sin fecha queda finalizada sin día puntual. Se guarda al tocar Guardar.</p>
  </Modal>, document.body);
}
// Si algún operario de la tarea ya tiene otra en curso, avisa antes de pausarla (la pausa deja lo hecho registrado y lo que falta sigue en la cola)
function avisarOcupado(S, ui, otras, ops, nombre, onSi) {
  const quien = [...new Set(otras.flatMap(x => x.ops.filter(o => ops.includes(o))))].map(o => opName(S, o)).join(' y ');
  const cuales = otras.map(x => `"${x.nombre}"`).join(' y ');
  ui.confirmar({ titulo: '¿Pausar la tarea en curso?', texto: `${quien} ya está con ${cuales} en curso. Si seguís, ${otras.length === 1 ? 'esa tarea se pausa' : 'esas tareas se pausan'} (lo hecho queda registrado y lo que falta sigue en la cola) y arranca "${nombre}".`, si: 'Sí, pausar y arrancar', onSi });
}
// Alguno de los operarios no trabaja el día de inicio (ausencia, "Activo desde" o ocasional que no viene): la tarea no avanzaría ese día
function faltaDia(S, x) {
  if (!x.inicio || !x.ops.length) return null; const d = x.inicio.slice(0, 10);
  const ni = E.normStart(S, x.inicio, x.turno, x.ops); if (ni.slice(0, 10) === d) return null;
  const quien = x.ops.map(o => ({ o, a: E.ausenciaDe(S, o, d) })).filter(z => z.a);
  return quien.length && quien.length < x.ops.length ? { d, ni, quien } : quien.length ? { d, ni, quien, todos: true } : null;
}
const txtAus = (S, f) => f.quien.map(z => `${opName(S, z.o)} (${z.a.motivo || 'ausente'})`).join(', ');
function avisarAusente(S, ui, f, t, onSacar, onIgual) {
  const varios = f.quien.length > 1, nom = f.quien.map(z => opName(S, z.o)).join(' y ');
  ui.confirmar({ titulo: varios ? 'Hay operarios que no estaban ese día' : 'Un operario no estaba ese día',
    texto: `${txtAus(S, f)} no ${varios ? 'figuran' : 'figura'} trabajando el ${fDia(f.d)}. Con un operario ausente la tarea no avanza ese día, así que "${t.nombre.trim()}" se correría al ${fDT(f.ni)}. Si no trabajó en esta tarea, sacalo; si sí estuvo, corregí su ausencia, "Activo desde" u "Ocasional" en Configuración.`,
    ...(f.todos ? { si: 'Guardar igual', onSi: onIgual } : { si: `Sacar a ${nom} y guardar`, onSi: onSacar, no: `Guardar igual (se corre al ${fDia(f.ni.slice(0, 10))})`, onNo: onIgual }) });
}
// La tarea se puso en medio de otra que el operario tenía en curso: pausarla a la hora de inicio de la nueva (o guardar sin tocarla)
function avisarInterrumpe(S, ui, otras, t, retoma, onSi, onNo) {
  const quien = [...new Set(otras.flatMap(x => x.ops.filter(o => t.ops.includes(o))))].map(o => opName(S, o)).join(' y ');
  const cuales = otras.map(x => `"${x.nombre}"`).join(' y '), una = otras.length === 1;
  ui.confirmar({ titulo: `¿Pausar ${una ? 'la tarea' : 'las tareas'} en curso?`,
    texto: `${quien} ya estaba con ${cuales} en curso a las ${fDT(t.inicio)}. Si la pausás a esa hora para meter "${t.nombre.trim()}", lo hecho hasta ahí queda registrado y lo que falta ${retoma ? `sigue en curso desde el fin real (${fDT(retoma)})` : `sigue detrás de "${t.nombre.trim()}"`}.`,
    si: `Sí, pausar a las ${t.inicio.slice(11, 16)}`, onSi, no: 'No, solo guardar', onNo });
}
// Al soltar una tarea en la Semana sobre un día en que el operario tenía otra en curso: meterla a una hora y pausar la otra, o ponerla al final del día
function MeterDlg({ id, op, d, turno, from, onClose }) {
  const { S, up, ui } = useApp(); const t = S.tareas.find(x => x.id === id);
  const ahora = E.nowDT(), hoy = E.today();
  const [hora, setHora] = useState(() => { if (d === hoy) return ahora.slice(11, 16); const m = E.schedAt(S, d).in; return `${E.pad(Math.floor(m / 60))}:${E.pad(m % 60)}`; });
  if (!t) return null;
  let nOps = t.ops.filter(o => o !== from); if (!nOps.includes(op)) nOps = [...nOps, op];
  const tt = { ...t, ops: nOps, turno }, ini = hora ? d + 'T' + hora : '';
  const futuro = !!ini && ini > ahora, lst = ini && !futuro ? E.interrumpidas(S, tt, ini) : [];
  const enc = E.interrumpidas(S, tt, d === hoy ? ahora : d + 'T23:59');   // las que estaban en curso ese día (para el texto)
  const fin = t.estado === 'terminada' && !t.sinFecha && t.finReal ? t.finReal : null, finMal = !!fin && !!ini && fin <= ini;
  const retoma = fin && !finMal && fin <= ahora ? fin : null;
  const alFinal = () => { up(s => E.assignTo(s, id, op, d, turno, from)); onClose(); };
  const meter = () => {
    if (!ini || futuro) return;
    up(s => { const s1 = E.interrumpir(s, tt, ini, retoma); const patch = { ops: nOps, turno, inicio: ini };
      if (fin && !finMal) { patch.realFin = true; if (!(Number(t.hhReal) > 0)) patch.hhReal = Math.round(E.workBetween(s1, ini, fin, turno, nOps) * nOps.length * 100) / 100; }
      return E.patchTask(s1, id, patch, true); });
    ui.toast(lst.length ? `"${t.nombre}" entra a las ${hora}; ${lst.map(x => `"${x.nombre}"`).join(' y ')} quedó pausada a esa hora` : `"${t.nombre}" entra a las ${hora}`); onClose();
  };
  return <Modal title="¿Meterla en medio?" onClose={onClose} foot={<><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn" onClick={alFinal}>Ponerla al final del día</button><span className="sp" /><button className="btn pri-b" disabled={!ini || futuro} onClick={meter}>{lst.length ? `Pausar y meterla a las ${hora}` : `Meterla a las ${hora || '—'}`}</button></>}>
    <p><b>{opName(S, op)}</b> tenía en curso {enc.map(x => <span key={x.id}><b>{x.nombre}</b> (desde {fDT(x.crono.desde)}) </span>)}el {fDia(d)}.</p>
    <label className="fld">¿A qué hora empezó "{t.nombre}"?<input type="time" value={hora} onChange={e => setHora(e.target.value)} /></label>
    {futuro ? <small className="hint bad">Para pausar lo que está en curso, la hora tiene que ser ahora o antes.</small>
      : lst.length ? <p className="note">Lo hecho hasta las {hora} queda registrado y lo que falta {retoma ? `sigue en curso desde el fin real (${fDT(retoma)})` : `sigue detrás de "${t.nombre}"`}.</p>
      : ini ? <p className="note">A esa hora no había nada en curso: la tarea se ubica a las {hora} sin pausar nada.</p> : null}
    {ini && (f => f && <small className="hint bad">{txtAus(S, f)} no figura trabajando el {fDia(d)}: la tarea se correría al {fDT(f.ni)}. Abrila en el editor para sacarlo o corregí su ausencia en Configuración.</small>)(faltaDia(S, { ...tt, inicio: ini }))}
    {finMal && <small className="hint bad">El fin real ({fDT(fin)}) queda antes de ese inicio: corregilo después en el editor.</small>}
  </Modal>;
}
const iniciarConAviso = (S, up, ui, id) => { const t = S.tareas.find(x => x.id === id); if (!t) return;
  const otras = E.enCurso(S, t.ops, id), go = () => up(s => E.iniciar(s, id));
  if (otras.length) avisarOcupado(S, ui, otras, t.ops, t.nombre, go); else go(); };
function FrenarDlg({ id, pausa, onClose }) {
  const { S, up, ui } = useApp(); const t = S.tareas.find(x => x.id === id);
  const [modo, setModo] = useState(pausa ? '' : 'sin'); const [motivo, setMotivo] = useState(''); const [nota, setNota] = useState(''); const [hasta, setHasta] = useState(() => { let d = E.addDays(E.today(), 1), g = 0; while (!E.isWork(S, d) && g++ < 14) d = E.addDays(d, 1); return d; });
  const [horaH, setHoraH] = useState('');   // hora desde la que se retoma (vacía = al empezar la jornada)
  const [ultDia, setUltDia] = useState(() => E.today());   // último día trabajado: hoy = se frena ahora; antes = a la hora elegida de ese día
  const [hora, setHora] = useState(() => E.nowDT().slice(11, 16));   // hora en que se cierra lo hecho
  const [fab, setFab] = useState('');   // unidades que se fabricaron en este tramo (opcional)
  const [iniD, setIniD] = useState(() => E.today()), [iniH, setIniH] = useState('');   // 21/12: a qué hora había empezado en realidad (si se tocó Iniciar después)
  if (!t) return null;
  const ahoraDT = E.nowDT(), hoyD = E.today(), ini0 = (t.crono && t.crono.desde) || t.inicio || '';   // inicio registrado en la app (la app lo puede haber movido: no limita la fecha)
  const finJ = ultDia < hoyD ? E.finJornada(S, t, ultDia) : null;   // fin de la jornada de ese día (null si no se trabaja)
  const cuando = ultDia && hora ? ultDia + 'T' + hora : null;   // fecha y hora en que se cierra lo hecho
  // 21/12: corriendo y, hasta esa hora, sin horas hechas en la app (Iniciar se tocó después): se pregunta el inicio real; si no, el tramo se perdía
  const pideIni = E.corriendo(t) && !!cuando && !(Number(t.avance) > 0) && E.llevado(S, t, cuando) < 0.05;
  const iniReal = pideIni && iniD && iniH ? iniD + 'T' + iniH : null;
  const elegirDia = d => { setUltDia(d); setHora(d >= hoyD ? E.nowDT().slice(11, 16) : (E.finJornada(S, t, d) || '').slice(11, 16)); };   // por defecto: ahora, o el cierre de la jornada de ese día
  const diaAnt = () => { let d = E.addDays(hoyD, -1), g = 0; while (!E.isWork(S, d) && g++ < 14) d = E.addDays(d, -1); return d; };
  const valida = () => {
    if (ultDia > hoyD) { ui.toast('El último día trabajado no puede ser posterior a hoy'); return false; }
    if (ultDia < hoyD && !finJ) { ui.toast(`El ${fDia(ultDia)} no es día de trabajo: elegí el último día que se trabajó`); return false; }
    if (!cuando) { ui.toast('Elegí la hora'); return false; }
    if (cuando > ahoraDT) { ui.toast('La hora no puede ser posterior a ahora'); return false; }
    if (Number(fab) < 0 || Number(fab) > E.restanDe(t)) { ui.toast(`Las unidades fabricadas no pueden ser más que las que restan (${E.restanDe(t)})`); return false; }
    if (pideIni) {
      if (!iniReal) { ui.toast('Elegí a qué hora había empezado: si no, lo hecho no queda registrado'); return false; }
      if (iniReal >= cuando) { ui.toast('La hora en que empezó tiene que ser anterior a la pausa'); return false; }
      if (E.workBetween(S, iniReal, cuando, t.turno, t.ops) <= 0 && (new Date(cuando) - new Date(iniReal)) / 36e5 < 0.05) { ui.toast('Entre el inicio y la pausa no hay tiempo trabajado: revisá las horas'); return false; }
    }
    return true; };
  const extra = () => ({ corte: cuando, fab: Number(fab) || 0, ...(iniReal ? { inicioReal: iniReal } : {}) });
  const cola = () => { if (!valida()) return; up(s => E.partir(s, id, extra())); ui.toast(`En pausa desde ${fDT(cuando)}${iniReal ? ` (trabajó desde ${fDT(iniReal)})` : ''}: lo que falta sigue en la cola`); onClose(); };
  const ok = () => { if (!motivo) { ui.toast('Elegí el motivo'); return; } if (!valida()) return; const h = modo === 'fecha' ? hasta : null; let n = 0;
    up(s => { const r = E.frenar(s, id, { motivo, nota, hasta: h, desde: cuando, horaHasta: h ? horaH : '', fab: Number(fab) || 0, ...(iniReal ? { inicioReal: iniReal } : {}) }); n = r.n; return r.S; });
    ui.toast((h ? `Frenada hasta el ${fD(h)}${horaH ? ' ' + horaH : ''}` : 'Frenada sin fecha: no ocupa el calendario') + (n ? `. ${n === 1 ? 'La tarea que venía detrás se adelantó' : n + ' tareas que venían detrás se adelantaron'}.` : '.')); onClose(); };
  return createPortal(<Modal title={(pausa ? 'Pausar · ' : 'Frenar · ') + t.nombre} onClose={onClose} foot={modo ? <><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn warn-b" onClick={ok}>Frenar</button></> : null}>
    <div className="fld"><span>Último día y hora trabajados</span><div className="row">
      <input type="date" value={ultDia} max={hoyD} onChange={e => elegirDia(e.target.value)} />
      <input type="time" value={hora} max={ultDia === hoyD ? ahoraDT.slice(11, 16) : undefined} aria-label="Hora" onChange={e => setHora(e.target.value)} />
      <button type="button" className={'btn sm' + (ultDia === hoyD && hora === ahoraDT.slice(11, 16) ? ' pri-b' : '')} onClick={() => elegirDia(hoyD)}>Hoy (ahora)</button>
      <button type="button" className={'btn sm' + (ultDia === diaAnt() ? ' pri-b' : '')} onClick={() => elegirDia(diaAnt())}>{fDia(diaAnt())}</button></div>
      {cuando && <small className={'hint' + (ultDia < hoyD && !finJ ? ' bad' : '')}>{ultDia < hoyD && !finJ ? 'Ese día no se trabaja: elegí otro.' : `Lo hecho se cierra el ${fDT(cuando)}.${ultDia < hoyD ? ' Los días siguientes no cuentan como trabajados.' : ''}`}</small>}
      {cuando && ini0 && ini0 > cuando && !pideIni && <small className="hint">En la app esta tarea figura desde el {fDT(ini0)}: lo trabajado antes no quedó registrado acá, y lo registrado desde esa fecha no se cuenta. Si una parte anterior ya cerró incluyendo el día de la ausencia, corregí sus horas reales en el editor de esa parte.</small>}</div>
    {pideIni && <div className="fld fr-ini"><span>¿A qué hora había empezado?</span><div className="row">
      <input type="date" value={iniD} max={hoyD} onChange={e => setIniD(e.target.value)} />
      <input type="time" value={iniH} aria-label="Hora en que empezó" onChange={e => setIniH(e.target.value)} /></div>
      <small className="hint bad">En la app figura en curso desde el {fDT(ini0)}, después de la pausa{ini0 <= cuando ? ' (o casi a la misma hora)' : ''}: así no quedaría ninguna hora hecha y el tramo se perdería. Cargá cuándo empezó a trabajar de verdad.</small>
      {iniReal && iniReal < cuando && <small className="hint">Lo hecho se cierra con {fHM(E.workBetween(S, iniReal, cuando, t.turno, t.ops) * Math.max(1, t.ops.length))} trabajadas ({fDT(iniReal)} → {fDT(cuando)}).</small>}</div>}
    {Number(t.cant) > 1 && <label className="fld">Unidades fabricadas en este tramo <small className="mut">(opcional)</small>
      <input type="number" min="0" max={E.restanDe(t)} step="1" value={fab} placeholder={`de ${E.restanDe(t)} que restan`} onChange={e => setFab(e.target.value)} />
      <small className="hint">{Number(fab) > 0 ? (t.tipo === 'rep' ? `Restan quedaría en ${Math.max(0, E.restanDe(t) - Math.floor(Number(fab)))} de ${t.cant}. ` : '') + 'Con esto se calcula el promedio por pieza de este tramo.' : 'Si se hizo una parte de las piezas, ponelas acá: así Restan y el promedio por pieza quedan bien. Podés cargarlas o corregirlas después, en la lista de tramos de la pieza.'}</small></label>}
    <div className="fld"><span>¿Cómo sigue?</span><div className="frmodos">
      {pausa && <button type="button" className="frmodo" onClick={cola}><b>Sigue en la cola</b><small>Pausa corta: lo que falta queda a continuación, como siempre</small></button>}
      <button type="button" className={'frmodo' + (modo === 'fecha' ? ' on' : '')} onClick={() => setModo('fecha')}><b>Frenada hasta una fecha</b><small>Lo que falta se programa desde ese día</small></button>
      <button type="button" className={'frmodo' + (modo === 'sin' ? ' on' : '')} onClick={() => setModo('sin')}><b>Frenada sin fecha</b><small>No ocupa el calendario hasta que la retomes</small></button></div></div>
    {modo && <>
      {modo === 'fecha' && <label className="fld">Se retoma desde<span className="row"><input type="date" value={hasta} min={E.today()} onChange={e => setHasta(e.target.value)} /><input type="time" value={horaH} aria-label="Hora desde la que se retoma" onChange={e => setHoraH(e.target.value)} /></span><small className="hint">La hora es opcional: sin hora, se programa desde que empieza la jornada de ese día.</small></label>}
      <div className="fld"><span>Motivo</span><div className="togs">{E.MOTIVOS_FRENO.map(m => <button key={m} type="button" className={'togb' + (motivo === m ? ' on' : '')} onClick={() => setMotivo(m)}>{m}</button>)}</div></div>
      <label className="fld">Notas<textarea rows="2" value={nota} placeholder="Ej.: falta chapa inox 3 mm, llega el jueves" onChange={e => setNota(e.target.value)} /></label>
      <p className="mut">Lo hecho hasta ahora queda cerrado con su tiempo. Lo que falta queda como una parte nueva de la misma pieza: la pieza suma las horas de todas sus partes para el promedio y el costo.</p></>}
  </Modal>, document.body);
}
// Horas por proceso de una pieza hecha en partes (28/11): debajo del total, cada proceso con sus horas (solo si hay más de uno).
function ProcHH({ S, t, grande }) {
  const pr = E.procesosEns(S, t); if (!pr || pr.procesos.length < 2) return null;
  return <span className={'phs' + (grande ? ' phs-g' : '')}>{pr.procesos.map(x => <span key={x.k} className={'ph' + (x.abiertas ? '' : ' ok')} title={`${x.nombre}: ${fN(x.hh)} HH planificadas${x.hhReal > 0 ? ` · ${fN(x.hhReal)} HH reales` : ''}${x.abiertas ? '' : ' · terminado'}`}><i>{x.corto || x.nombre}</i><b>{fN(x.hh)}</b></span>)}</span>;
}
// Tramos de una pieza partida (2/12): al abrir la pieza, cada tramo con su operario, fechas, horas reales, unidades fabricadas y promedio por pieza.
function TramosPadre({ t }) {
  const { S, up } = useApp(); const tr = E.tramosDe(S, t); if (!tr) return null;
  const fc = dt => dt ? `${fD(dt.slice(0, 10))} ${dt.slice(11, 16)}` : '—';   // fecha y hora cortas: 01/12 08:52
  const fpp = h => h < 1 ? `${fN(h * 60)} min` : fHM(h);   // promedio por pieza: en minutos si es menos de una hora (ej. 1,5 min)
  const pausaTxt = x => x.motivo ? `tras ${x.motivo.toLowerCase()}${x.desdePausa ? ' (' + fD(x.desdePausa.slice(0, 10)) + ')' : ''}` : x.reparto ? 'repartida entre operarios' : x.n > 1 ? 'tras una pausa corta' : '';
  return <div className="g2 fld tramos"><span>Tramos de esta pieza ({tr.tramos.length})</span>
    <div className="scroll"><table className="tt"><thead><tr><th>#</th><th>Estado</th><th>Quién</th><th>Desde → hasta</th><th className="num">HH reales</th><th className="num">Unid.</th><th className="num">Por pieza</th></tr></thead>
      <tbody>{tr.tramos.map(x => <tr key={x.id} className={x.cerrado ? 'done' : ''}>
        <td>{x.n}</td>
        <td>{x.frenada ? <span className="tag warn">⏸ Frenada</span> : x.cerrado ? <span className="tag ok">Finalizado</span> : <span className="tag">{x.estado === 'en proceso' ? 'En proceso' : 'Pendiente'}</span>}{pausaTxt(x) && <small className="mut" title={x.nota || undefined} style={{ display: 'block', whiteSpace: 'normal', maxWidth: 120 }}>{pausaTxt(x)}</small>}</td>
        <td>{x.ops.map(o => opName(S, o)).join(', ') || '—'}</td>
        <td>{x.ini ? fc(x.ini) : '—'} → {x.cerrado ? fc(x.fin) : x.frenada ? 'frenada' : '…'}</td>
        <td className="num">{x.cerrado ? fHM(x.hhReal) : <span className="mut">faltan {fHM(x.hh)}</span>}</td>
        <td className="num">{x.cerrado ? <EdIn className="num" type="number" min="0" style={{ width: 64 }} value={x.unidades || ''} onCommit={v => up(s => E.ponerCantFab(s, x.id, v))} /> : <span className="mut">—</span>}</td>
        <td className="num">{x.porPieza != null ? fpp(x.porPieza) : <span className="mut">—</span>}</td></tr>)}</tbody>
      <tfoot><tr className="par"><td colSpan="4"><b>Total hecho</b>{tr.hhFalta > 0 && <span className="mut"> · faltan {fHM(tr.hhFalta)} en lo que sigue</span>}</td><td className="num"><b>{fHM(tr.hhReal)}</b></td><td className="num"><b>{tr.unidades || '—'}</b></td><td className="num"><b>{tr.porPieza != null ? fpp(tr.porPieza) : '—'}</b></td></tr></tfoot></table></div>
    <small className="mut">{tr.origen === 'restan' ? `Promedio hasta ahora: ${fpp(tr.porPieza)} por pieza = ${fHM(tr.hhReal)} reales ÷ ${tr.unidades} piezas hechas (${tr.cant} − Restan ${tr.restan}). ` : tr.origen === 'tramos' && tr.cant > 0 ? `Restan ${Math.max(0, tr.cant - tr.unidades)} de ${tr.cant}. ` : ''}Las unidades por tramo (se cargan al frenar o acá) dan el promedio de cada tramo; sin ellas, el promedio hasta ahora sale de la cantidad menos Restan.</small></div>;
}
// Nuevo proceso (27/11): suma una parte de otra operación a la misma pieza (E.agregarProceso). Si el proceso es un corte,
// usa E.agregarCorte (con la opción de restar esas horas de lo planificado). Cada proceso tiene su operario, sus horas y su tarifa.
// 22/12: nombres de proceso ya usados, para elegirlos al escribir (así Rectificado se carga siempre igual y los tiempos se juntan)
function ProcNoms({ id, op }) { const { S } = useApp(); const l = useMemo(() => E.nombresProc(S, op), [S.tareas, S.fichas, op]); return <datalist id={id}>{l.map(n => <option key={n} value={n} />)}</datalist>; }
function ProcesoDlg({ id, onClose }) {
  const { S, up, ui } = useApp();
  const t0 = S.tareas.find(x => x.id === id), t = t0 && t0.parte ? S.tareas.find(x => x.id === t0.parentId) : t0;
  const [opId, setOpId] = useState(''); const [ops, setOps] = useState([]); const [hh, setHh] = useState(1); const [nom, setNom] = useState('');   // 22/12: nombre del proceso (qué se hace con esa operación)
  const [hecho, setHecho] = useState(false); const [dia, setDia] = useState(E.today()); const [hora, setHora] = useState('');
  const [restar, setRestar] = useState(true);
  const [calOp, setCalOp] = useState(false);   // 02/12: calendario de los operarios para elegir quién y cuándo
  if (!t || !E.puedeCorte(S, t)) return null;
  const base = E.nomBase(t.nombre), cant = Math.max(1, Number(t.cant) || 1);
  const ens = E.conHijasReales(S, t);   // 02/12: ensamblaje (tiene piezas hijas): el proceso nuevo es propio del ensamblaje y no espera a sus hijas
  const primeroEns = ens && !S.tareas.some(x => x.parentId === t.id && x.parte);
  const opNom = opId ? operName(S, opId) : '';
  const esCorte = !!opId && /corte/i.test(opNom);
  const abierta = t.partes ? S.tareas.some(x => x.parentId === t.id && !x.corte && x.estado !== 'terminada' && Number(x.hh) > hh) : t.estado !== 'terminada' && Number(t.hh) > hh;
  const tog = o => setOps(p => p.includes(o) ? p.filter(x => x !== o) : [...p, o]);
  const vh = opId ? E.valorHora(S, t.nombre, opId) : null;
  const opsDe = opId ? opsAZ(S).filter(o => o.activo && E.nivelOp(o, opId) > 0) : [];
  const ok = () => {
    if (!opId) { ui.toast('Elegí el proceso'); return; }
    if (!(hh > 0)) { ui.toast('Poné las horas de este proceso'); return; }
    if (hecho && !ops.length) { ui.toast('Elegí quién lo hizo'); return; }
    if (hecho && !dia) { ui.toast('Elegí el día'); return; }
    if (esCorte && ens) { ui.toast('Un ensamblaje no lleva corte de material: elegí otro proceso, o cargá el corte desde una de sus piezas'); return; }
    const inicio = dia && (hecho || hora || dia !== E.today()) ? dia + 'T' + (hora || '00:00') : null;
    if (esCorte) {
      up(s => E.agregarCorte(s, t.id, { ops, hh, inicio, hecho, restar: restar && abierta }));
      ui.toast(hecho ? `Corte cargado: ${fHM(hh)} de ${ops.map(o => opName(S, o)).join(', ')}` : 'Corte agregado a la pieza');
    } else {
      up(s => E.agregarProceso(s, t.id, { operacionId: opId, ops, hh, inicio, hecho, nom }));
      ui.toast(primeroEns ? `Proceso agregado al ensamblaje: ${E.limpiaProc(nom) ? E.limpiaProc(nom) + ' · ' : ''}${opNom}. No espera a sus piezas: arranca cuando lo programes.` : `Proceso agregado: ${E.limpiaProc(nom) ? E.limpiaProc(nom) + ' · ' : ''}${opNom}. Arranca después de la parte anterior.`);
    }
    onClose(); };
  return createPortal(<Modal title={'⚙ Nuevo proceso · ' + base} onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" onClick={ok}>⚙ Agregar proceso</button></>}>
    {ens ? <p className="mut">Suma un proceso propio a este ensamblaje (por ejemplo soldadura o armado del conjunto), además de lo que tienen adentro sus piezas. Tiene su operario, sus horas y su tarifa; el ensamblaje suma sus piezas más este proceso. {primeroEns ? 'No espera a las piezas: elegís vos cuándo empieza.' : 'Arranca cuando termina el proceso anterior del ensamblaje.'}</p>
      : <p className="mut">Suma una parte de otro proceso a esta pieza, con el mismo código: por ejemplo, fresado después de tornería, o un corte de material. Cada proceso tiene su operario, sus horas y su tarifa, y arranca cuando termina el anterior.</p>}
    <label className="fld">Proceso<select value={opId} onChange={e => { setOpId(e.target.value); setOps([]); }} aria-label="Proceso"><option value="">Elegí el proceso…</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
    {!esCorte && <label className="fld">Nombre del proceso (opcional)<ProcNoms id="dl-pr" op={opId} /><input id="pr-nom" list="dl-pr" value={nom} maxLength={60} placeholder="Qué se hace: por ejemplo Chavetero" onChange={e => setNom(e.target.value)} />
      {opId && <small className="hint">Se va a ver: {base} ({E.limpiaProc(nom) ? E.limpiaProc(nom) + ' · ' : ''}{opNom})</small>}</label>}
    {opId && !esCorte && <small className="hint">{vh ? `Tarifa: US$ ${fN(vh.valor)} por hora` : 'Este proceso no tiene tarifa cargada: el costo quedará incompleto.'}</small>}
    <div className="fld"><span>{hecho ? 'Quién lo hizo' : '¿Quién lo hace?'}{!hecho && <small className="mut"> (opcional)</small>}{opId && !opsDe.length && <small className="mut"> · ningún operario tiene este proceso cargado; se muestran todos</small>}</span>
      <div className="togs">{(opsDe.length ? opsDe : opsAZ(S).filter(o => o.activo)).map(o => <button key={o.id} type="button" className={'togb' + (ops.includes(o.id) ? ' on' : '')} onClick={() => tog(o.id)}>{o.nombre}</button>)}<button type="button" className="btn sm" title="Mirar el calendario de los operarios: días y horas libres. Al tocar un día, elegís en qué hueco empieza este proceso" onClick={() => setCalOp(true)}>📅 Ver calendario</button></div></div>
    <div className="fld"><span>{hecho ? 'Horas reales de este proceso' : 'Horas planificadas de este proceso'}</span><HM value={hh} onChange={setHh} cant={cant} titulo="Horas de este proceso" /></div>
    <div className="fld"><span>¿Ya se hizo?</span><div className="seg"><button type="button" className={!hecho ? 'on' : ''} onClick={() => setHecho(false)}>Por hacer</button><button type="button" className={hecho ? 'on' : ''} onClick={() => setHecho(true)}>Ya se hizo</button></div></div>
    <label className="fld">{hecho ? 'Día' : 'Desde (opcional)'}<span className="row"><input type="date" value={dia} max={hecho ? E.today() : undefined} onChange={e => setDia(e.target.value)} /><input type="time" value={hora} aria-label="Hora" onChange={e => setHora(e.target.value)} /></span></label>
    {esCorte && abierta && <label className="chk"><input type="checkbox" checked={restar} onChange={e => setRestar(e.target.checked)} /> Restar estas horas de lo planificado de la pieza (si su tiempo ya incluía el corte, como el tiempo estándar del historial)</label>}
    {calOp && <CalOpDlg opIni={ops[0]} asignados={ops} tar={{ hh, operacionId: opId, turno: t.turno === 'ambos' ? 'normal' : t.turno, preds: ens ? [] : [t.id] }} onElegir={(ini, op, solo) => { setOps(p => solo ? [op] : p.includes(op) ? p : [...p, op]); setDia(ini.slice(0, 10)); setHora(ini.slice(11, 16)); if (ini.slice(0, 10) > E.today()) setHecho(false); }} onClose={() => setCalOp(false)} />}
  </Modal>, document.body);
}
// Partir entre operarios (31/12): cada operario con su propia parte de la tarea, a la vez; la pieza suma las horas de todos (E.partirEntre)
function PartirOpsDlg({ id, onClose }) {
  const { S, up, ui } = useApp(); useReloj(); const t = S.tareas.find(x => x.id === id);
  const [filas, setFilas] = useState(() => ((t && t.ops) || []).map(op => ({ op, hh: 0 })));   // ini vacío = automático (su primer hueco libre)
  if (!t || !E.puedePartirOps(S, t)) return null;
  const B = E.repartoBase(S, t), ahoraDT = E.nowDT().slice(0, 16), sigue = op => B.empezada && t.ops.includes(op);
  const aptos = opsAZ(S).filter(o => o.activo && t.operacionId && E.nivelOp(o, t.operacionId) > 0), libres = l => l.filter(o => !filas.some(f => f.op === o.id));
  const pegDe = f => E.pegadoA(S, [f.op], t.turno, t.id, { ...t, ops: [f.op], hh: f.hh || 1 });   // 31/12: pegar a la anterior, con la misma búsqueda del editor; se recalcula si cambian las horas
  const iniDe = f => (f.peg && (pegDe(f) || {}).ini) || f.ini || (t.ops.includes(f.op) && t.inicio && t.inicio > ahoraDT ? t.inicio : E.primerLibre(S, [f.op], t.turno, { ...t, ops: [f.op], hh: f.hh || 1 }));
  const poner = (op, p) => setFilas(l => l.map(f => f.op === op ? { ...f, ...p } : f));
  const suma = Math.round(filas.reduce((a, f) => a + (Number(f.hh) || 0), 0) * 100) / 100, resta = Math.round((B.falta - suma) * 100) / 100;
  const salen = B.empezada && B.cu >= 0.05 ? t.ops.filter(o => !filas.some(f => f.op === o)) : [];
  const hacer = () => { up(s => E.partirEntre(s, id, filas.map(f => sigue(f.op) ? { op: f.op, hh: f.hh } : { op: f.op, hh: f.hh, inicio: iniDe(f), ya: !!f.ya })));
    ui.toast(`Partida entre ${filas.map(f => opName(S, f.op)).join(' y ')}: la tarea suma ${fHM(B.hecho + suma)}`); onClose(); };
  const ok = () => {
    if (filas.length + salen.length < 2) { ui.toast('Sumá otro operario'); return; }
    const sinH = filas.find(f => !(f.hh > 0)); if (sinH) { ui.toast(`Poné las horas de ${opName(S, sinH.op)}`); return; }
    const yas = filas.filter(f => !sigue(f.op) && f.ya); let otras = [];
    for (const f of yas) { const c = iniDe(f), q = opName(S, f.op), cur = E.enCurso(S, [f.op], id), post = cur.find(x => x.crono.desde > c);
      if (c > E.nowDT()) { ui.toast(`${q}: si ya está trabajando, la hora no puede ser posterior a ahora`); return; }
      if (c < ahoraDT && E.workBetween(S, c, E.nowDT(), t.turno, [f.op]) <= 0) { ui.toast(`${q}: entre esa hora y ahora no hay horas de trabajo`); return; }
      if (post) { ui.toast(`${q} tiene en curso "${post.nombre}" desde ${fDT(post.crono.desde)}: elegí una hora posterior, o pausala antes`); return; }
      otras = otras.concat(cur); }
    if (otras.length) avisarOcupado(S, ui, otras, yas.map(f => f.op), t.nombre, hacer); else hacer(); };
  const opt = o => <option key={o.id} value={o.id}>{o.nombre}</option>;
  return createPortal(<Modal title={'Partir entre operarios · ' + t.nombre} onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" data-enter onClick={ok}>Partir</button></>}>
    <div className="po-res"><span><small>Planificadas</small><b>{fHM(t.hh)}</b></span><span><small>Hechas</small><b>{fHM(B.hecho)}</b></span><span><small>Faltan</small><b>{fHM(B.falta)}</b></span></div>
    {filas.map(f => { const s = sigue(f.op), ini = s ? null : iniDe(f), pis = s || f.ya || !(f.hh > 0) ? [] : E.pisadasDe(S, { ...t, ops: [f.op], hh: f.hh, inicio: ini, estado: 'pendiente', crono: null });
      return <div key={f.op} className="po-f" data-op={f.op}>
        <div className="po-c"><b>{opName(S, f.op)}</b>{s && <span className={'tag' + (B.corre ? ' ok' : '')}>{B.corre ? 'sigue en curso' : 'en pausa'} · ya hizo {fHM(B.cu)}</span>}<span className="sp" /><button type="button" className="btn sm" title={s ? 'No sigue en la tarea: lo que hizo queda cerrado' : 'Sacarlo'} aria-label={'Quitar a ' + opName(S, f.op)} onClick={() => setFilas(l => l.filter(y => y.op !== f.op))}>✕</button></div>
        <div className="fld"><span>{s ? 'Horas que le faltan' : 'Horas que va a hacer'}</span><span className="po-h"><HM value={f.hh} onChange={v => poner(f.op, { hh: v })} titulo={'Horas de ' + opName(S, f.op)} />{resta > 0 && <button type="button" className="btn sm" title="Sumarle las horas que quedan sin repartir" onClick={() => poner(f.op, { hh: Math.round(((Number(f.hh) || 0) + resta) * 100) / 100 })}>+ {fHM(resta)} que quedan</button>}</span></div>
        {!s && <div className="fld"><span>{f.ya ? 'Empezó' : 'Empieza'}</span><span className="po-h"><input type="datetime-local" aria-label={'Inicio de ' + opName(S, f.op)} value={(ini || '').slice(0, 16)} onChange={e => poner(f.op, { ini: e.target.value, peg: false })} /><button type="button" className="btn sm" onClick={() => poner(f.op, { ini: E.nowDT().slice(0, 16), ya: true, peg: false })}>Ahora</button><button type="button" className={'btn sm' + (f.peg ? ' pri-b' : '')} aria-pressed={!!f.peg} title="Ponerla en el primer hueco del operario donde entra entera, después de lo que está haciendo o de lo último que terminó (hasta 2 días hábiles atrás). No mueve lo ya planificado" onClick={() => { if (!(f.hh > 0)) { ui.toast(`Poné primero las horas de ${opName(S, f.op)}`); return; } poner(f.op, { peg: true, ya: false, ini: '' }); }}>Pegar a la anterior</button>{(f.ini || f.peg) && !f.ya && <button type="button" className="btn sm" onClick={() => poner(f.op, { ini: '', peg: false })}>Primer hueco libre</button>}</span>
          <label className="chk"><input type="checkbox" checked={!!f.ya} onChange={e => poner(f.op, { ya: e.target.checked, ...(e.target.checked ? { ini: ini > ahoraDT ? ahoraDT : ini.slice(0, 16), peg: false } : {}) })} /> Ya está trabajando (el tiempo corre desde esa hora)</label>
          {f.peg && f.hh > 0 && (pg => pg && <small className="hint ok">{pegTxt(pg)}</small>)(pegDe(f))}
          {pis.length > 0 && <small className="hint bad">⚠ Está ocupado con {pis[0].tarea.nombre} hasta {fDT(pis[0].fin)}: lo que choque se corre.</small>}</div>}
      </div>; })}
    <label className="fld">Sumar operario<select aria-label="Sumar operario" value="" onChange={e => { const v = e.target.value; if (v) setFilas(l => [...l, { op: v, hh: 0 }]); }}><option value="">Elegí el operario…</option>
      {libres(aptos).length > 0 && <optgroup label={'Hacen ' + operName(S, t.operacionId)}>{libres(aptos).map(opt)}</optgroup>}<optgroup label="Todos">{libres(opsAZ(S).filter(o => o.activo && !aptos.includes(o))).map(opt)}</optgroup></select></label>
    {salen.length > 0 && <p className="note">{salen.map(o => opName(S, o)).join(' y ')} no sigue{salen.length > 1 ? 'n' : ''}: {salen.length > 1 ? 'sus' : 'su'} {fHM(B.cu)} {salen.length > 1 ? 'cada uno ' : ''}quedan cerradas y suman a la tarea.</p>}
    {suma > 0 && <p className={'note' + (Math.abs(resta) < 0.01 ? '' : ' po-dif')}>Repartiste {fHM(suma)} de las {fHM(B.falta)} que faltan{Math.abs(resta) < 0.01 ? '.' : resta > 0 ? `: quedan ${fHM(resta)} sin repartir.` : `: son ${fHM(-resta)} más.`} La tarea queda en <b>{fHM(B.hecho + suma)}</b> planificadas en total.</p>}
  </Modal>, document.body);
}
// Reanudar una pieza en pausa (21/12) o iniciarla (ini, 30/12): elegir la hora en que se retomó (por defecto, ahora), para cargarlo después sin perder el horario real
function ReanudarDlg({ id, onClose, ini }) {
  const { S, up, ui } = useApp(); const t = S.tareas.find(x => x.id === id);
  const [dia, setDia] = useState(() => E.today()), [hora, setHora] = useState(() => E.nowDT().slice(11, 16));
  if (!t) return null;
  const ahoraDT = E.nowDT(), hoyD = E.today(), cuando = dia && hora ? dia + 'T' + hora : null, esAhora = !cuando || cuando >= ahoraDT.slice(0, 16);
  // límite: el fin del último tramo cerrado de la misma pieza (no puede retomarse antes de haberse pausado)
  const lim = !ini && t.parte && t.parentId ? S.tareas.filter(x => x.parentId === t.parentId && x.id !== t.id && x.parte && x.estado === 'terminada' && x.finReal && x.operacionId === t.operacionId).reduce((a, x) => x.finReal > a ? x.finReal : a, '') : '';
  const otras = t.ops.length ? E.enCurso(S, t.ops, id) : [], cuales = otras.map(x => `"${x.nombre}"`).join(' y ');
  const ok = () => {
    if (!cuando) { ui.toast('Elegí el día y la hora'); return; }
    if (cuando > ahoraDT) { ui.toast('La hora no puede ser posterior a ahora'); return; }
    if (lim && cuando < lim) { ui.toast(`No puede ser antes de la pausa (${fDT(lim)})`); return; }
    if (!esAhora && t.ops.length && E.workBetween(S, cuando, ahoraDT, t.turno, t.ops) <= 0) { ui.toast('Entre esa hora y ahora no hay horas de trabajo (jornada, ausencia o feriado): elegí otra'); return; }
    // lo que está en curso se pausa a la hora elegida: si arrancó después, perdería lo que lleva (30/12)
    const post = esAhora ? null : otras.find(x => x.crono && x.crono.desde > cuando); if (post) { ui.toast(`"${post.nombre}" está en curso desde ${fDT(post.crono.desde)}: elegí una hora posterior, o pausala o finalizala antes`); return; }
    up(s => E.iniciar(s, id, esAhora ? {} : { desde: cuando }));
    ui.toast(esAhora ? (ini ? 'Iniciada: en curso desde ahora' : 'Reanudada: en curso desde ahora') : `${ini ? 'Iniciada' : 'Reanudada'} desde ${fDT(cuando)}: lleva ${fHM(E.workBetween(S, cuando, ahoraDT, t.turno, t.ops) * Math.max(1, t.ops.length))} trabajadas${otras.length ? `. ${otras.length === 1 ? 'Se pausó' : 'Se pausaron'} ${cuales} a esa hora` : ''}`); onClose(); };
  return createPortal(<Modal title={(ini ? 'Iniciar · ' : 'Reanudar · ') + t.nombre} onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" onClick={ok}>{(ini ? 'Iniciar ' : 'Reanudar ') + (esAhora ? 'ahora' : 'desde esa hora')}</button></>}>
    <div className="fld"><span>{ini ? '¿Cuándo empezó?' : '¿Cuándo se retomó?'}</span><div className="row">
      <input type="date" value={dia} max={hoyD} min={lim ? lim.slice(0, 10) : undefined} onChange={e => setDia(e.target.value)} />
      <input type="time" value={hora} aria-label="Hora" onChange={e => setHora(e.target.value)} />
      <button type="button" className={'btn sm' + (esAhora ? ' pri-b' : '')} onClick={() => { setDia(E.today()); setHora(E.nowDT().slice(11, 16)); }}>Ahora</button></div>
      {lim && <small className="hint">Se pausó el {fDT(lim)}.</small>}
      {!esAhora && cuando && cuando <= ahoraDT && <small className="hint">Queda en curso desde el {fDT(cuando)}: el tiempo desde esa hora cuenta como trabajado.</small>}</div>
    {otras.length > 0 && <p className="mut">{t.ops.map(o => opName(S, o)).join(' y ')} {otras.length === 1 ? 'tiene en curso' : 'tienen en curso'} {cuales}: se {otras.length === 1 ? 'pausa' : 'pausan'} a la hora elegida y lo que falta sigue en la cola.</p>}
  </Modal>, document.body);
}
// Rearmar tramos desde las frenadas (21/12): para las tareas frenadas antes del arreglo, que quedaron sin partes ni horas hechas.
// Propone los tramos con las frenadas (sin repetir) y cada uno se edita, borra o agrega en la tabla.
function RearmarDlg({ id, onClose, onListo }) {
  const { S, up, ui } = useApp(); const t = S.tareas.find(x => x.id === id);
  const prop = () => { const p = E.propuestaTramos(t, ''); return { filas: p.tramos.map(x => ({ ...x, k: Math.random() })), desde: p.desde }; };
  const [st, setSt] = useState(() => t ? prop() : { filas: [], desde: '' });
  if (!t) return null;
  const { filas, desde } = st, R = E.tramosFrenadas(S, t, filas, desde), nP = E.pausasDe(t).length, nH = (t.frenoHist || []).length;
  const ponF = (i, k, v) => setSt(p => ({ ...p, filas: p.filas.map((x, j) => j === i ? { ...x, [k]: v } : x) }));
  const borrar = i => setSt(p => ({ ...p, filas: p.filas.filter((x, j) => j !== i) }));
  const agregar = () => setSt(p => { const u = p.filas[p.filas.length - 1]; return { ...p, filas: [...p.filas, { ini: u ? u.fin : '', fin: '', k: Math.random() }] }; });
  const maxDT = E.nowDT().slice(0, 16);
  const ok = () => {
    if (!R || R.err.length) { ui.toast(R && R.err.length ? R.err[0] : 'Revisá los tramos'); return; }
    if (!R.ok) { ui.toast('Los tramos no suman horas: revisá los horarios'); return; }
    up(s => E.rearmarTramos(s, id, filas, desde));
    ui.toast(`Tramos rearmados: ${R.tramos.length} ${R.tramos.length === 1 ? 'tramo cerrado' : 'tramos cerrados'} con ${fHM(R.hecho)} reales. Podés deshacerlo arriba.`); onClose(); onListo && onListo(); };
  const dt = (v, on, lbl) => <input type="datetime-local" value={v || ''} max={maxDT} aria-label={lbl} onChange={e => on(e.target.value)} />;
  return createPortal(<Modal title={'Rearmar tramos · ' + t.nombre} onClose={onClose} foot={<><button className="btn" onClick={() => setSt(prop())}>Volver a la propuesta</button><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" onClick={ok}>Rearmar tramos</button></>}>
    <p className="mut">Esta tarea se frenó {nH === 1 ? 'una vez' : nH + ' veces'}{nP < nH ? ` (${nP === 1 ? 'todas a la misma hora' : nP + ' horas distintas'}: las repetidas van juntas)` : ''} pero no quedó partida. Los tramos salen de las frenadas y retomadas: completá el inicio del primero y corregí, borrá o agregá los que hagan falta.</p>
    <div className="rearm">{filas.map((x, i) => { const r = R && R.tramos[i]; return <div className="rr" key={x.k} title={x.pausa ? 'Terminó por: ' + (x.pausa.motivo || 'frenada') : 'Tramo agregado'}>
        <b className="rr-n">{i + 1}</b>{dt(x.ini, v => ponF(i, 'ini', v), `Inicio del tramo ${i + 1}`)}<span className="mut">→</span>{dt(x.fin, v => ponF(i, 'fin', v), `Fin del tramo ${i + 1}`)}
        <span className="rr-h">{r && r.ok ? fHM(r.hh) : <span className="bad">—</span>}</span>
        <button type="button" className="btn sm" title="Borrar este tramo" aria-label={`Borrar el tramo ${i + 1}`} onClick={() => borrar(i)}>🗑</button></div>; })}
      <div className="rr"><button type="button" className="btn sm" onClick={agregar}>＋ Agregar tramo</button></div>
      <div className="rr rr-falta"><b className="rr-n">{filas.length + 1}</b>{E.estaFrenada(t) ? <span className="mut">sigue frenada</span> : <>{dt(desde, v => setSt(p => ({ ...p, desde: v })), 'Desde cuándo sigue lo que falta')}<span className="mut">→ {E.corriendo(t) ? 'en curso…' : 'abierta'}</span></>}<span className="rr-h mut">faltan {R ? fHM(R.falta) : '—'}</span></div>
      <div className="rr rr-tot"><b>Total hecho</b><b className="rr-h">{R ? fHM(R.hecho) : '—'}</b></div></div>
    {R && R.err.length > 0 && <p className="hint bad">{R.err.join(' · ')}</p>}
    <p className="mut">Las horas de cada tramo salen del horario laboral del operario entre esas horas. Después se pueden corregir en el editor de cada parte. Se deshace con ↶.</p>
  </Modal>, document.body);
}
function RetomarDlg({ id, onClose }) {
  const { S, up, ui } = useApp(); const t = S.tareas.find(x => x.id === id);
  const [ops, setOps] = useState(t ? t.ops : []); const [desde, setDesde] = useState(() => t && t.frenada && t.frenada.hasta > E.today() ? t.frenada.hasta : E.today()); const [ya, setYa] = useState(false);
  const [hora, setHora] = useState(() => t && t.frenada && (t.frenada.hasta > E.today() || (t.frenada.hasta === E.today() && (t.frenada.hastaHora || '') > E.nowDT().slice(11, 16))) ? (t.frenada.hastaHora || '') : '');   // vacía = desde que empieza la jornada
  const [pisar, setPisar] = useState(false);   // pausar la tarea que el operario tiene en curso y arrancar esta ahora
  const [programar, setProgramar] = useState(false);   // con hora pasada: programarla en la cola en vez de contarla como ya retomada
  if (!t) return null;
  const tog = o => setOps(p => p.includes(o) ? p.filter(x => x !== o) : [...p, o]);
  const ahoraDT = E.nowDT(), hoyD = E.today(), ultH = (t.frenoHist || []).slice(-1)[0], limDT = (ultH && ultH.desde) || (t.frenada && t.frenada.desde) || '', minD = limDT ? limDT.slice(0, 10) : hoyD;   // límite: la frenada anterior (si hubo) o la actual
  const cuandoDT = desde && hora ? desde + 'T' + hora : null;   // fecha y hora elegidas
  const retro = !!cuandoDT && cuandoDT < ahoraDT, yaRetomo = retro && !programar;   // hora pasada: ya estaba trabajando desde ahí
  const otras = ops.length ? E.enCurso(S, ops, id) : [], pisa = pisar && !yaRetomo && otras.length > 0;
  const quien = [...new Set(otras.flatMap(x => x.ops.filter(o => ops.includes(o))))].map(o => opName(S, o)).join(' y '), cuales = otras.map(x => `"${x.nombre}"`).join(' y ');
  const ok = () => {
    if (yaRetomo) {
      if (!ops.length) { ui.toast('Elegí quiénes la retoman'); return; }
      if (limDT && cuandoDT < limDT) { ui.toast(`No puede ser antes de que se frenó (${fDT(limDT)})`); return; }
      if (E.workBetween(S, cuandoDT, ahoraDT, t.turno, ops) <= 0) { ui.toast('Entre esa hora y ahora no hay horas de trabajo (jornada, ausencia o feriado): elegí otra'); return; }
      up(s => E.iniciar(E.retomar(s, id, { ops, retomada: cuandoDT }), id, { desde: cuandoDT }));
      ui.toast(`Retomada desde ${fDT(cuandoDT)}: lleva ${fHM(E.workBetween(S, cuandoDT, ahoraDT, t.turno, ops) * Math.max(1, ops.length))} trabajadas${otras.length ? `. ${otras.length === 1 ? 'Se pausó' : 'Se pausaron'} ${cuales} a esa hora` : ''}`); onClose(); return; }
    if (pisa) { up(s => E.iniciar(E.retomar(s, id, { ops }), id)); ui.toast(`Retomada y en curso. ${otras.length === 1 ? 'Se pausó' : 'Se pausaron'} ${cuales}: lo que falta sigue en la cola`); onClose(); return; }
    let ini = null; up(s => { const s2 = E.retomar(s, id, { ops, desde, ya, hora }); ini = (s2.tareas.find(x => x.id === id) || {}).inicio; return s2; });
    ui.toast(ini ? `Retomada: empieza ${fDT(ini)}` : 'Retomada sin operario: queda en "Tareas para darle"'); onClose(); };
  return createPortal(<Modal title={'Retomar · ' + t.nombre} onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" onClick={ok}>{yaRetomo ? 'Retomar desde esa hora' : pisa ? 'Pausar y retomar ahora' : 'Retomar'}</button></>}>
    {t.frenada && <p className="note">⏸ {txtFreno(t)}{t.frenada.nota ? ` · ${t.frenada.nota}` : ''}</p>}
    <p className="mut">Faltan {fHM(t.hh)} (horas-hombre).</p>
    <div className="fld"><span>¿Quiénes la retoman?</span><div className="togs">{opsAZ(S).filter(o => o.activo || ops.includes(o.id)).map(o => <button key={o.id} type="button" className={'togb' + (ops.includes(o.id) ? ' on' : '')} onClick={() => tog(o.id)}>{o.nombre}</button>)}</div></div>
    {otras.length > 0 && !yaRetomo && <div className="fld"><p className="note">⚠ {quien} ya está con {cuales} en curso.</p>
      <div className="seg"><button type="button" className={!pisar ? 'on' : ''} onClick={() => setPisar(false)}>Que siga con esa (esta va a la cola)</button><button type="button" className={pisar ? 'on' : ''} onClick={() => { setPisar(true); setDesde(hoyD); setHora(''); }}>Pausar esa y arrancar esta ahora</button></div>
      {pisa && <small className="hint">{otras.length === 1 ? 'La que está en curso se pausa' : 'Las que están en curso se pausan'}: lo hecho queda registrado y lo que falta sigue en la cola.</small>}</div>}
    {!pisa && <>
      <label className="fld">Desde<span className="row"><input type="date" value={desde} min={minD} onChange={e => setDesde(e.target.value)} /><input type="time" value={hora} aria-label="Hora desde la que se retoma" onChange={e => setHora(e.target.value)} /></span><small className="hint">La hora es opcional: sin hora, empieza al comenzar la jornada (o ahora, si es hoy). Si es una hora que ya pasó, podés contarla como ya retomada.</small></label>
      {retro && <div className="fld"><div className="seg"><button type="button" className={yaRetomo ? 'on' : ''} onClick={() => setProgramar(false)}>Ya retomó a esa hora</button><button type="button" className={!yaRetomo ? 'on' : ''} onClick={() => setProgramar(true)}>Solo programarla (desde ahora)</button></div>
        {yaRetomo && t.frenada && t.frenada.desde && cuandoDT < t.frenada.desde && <small className="hint">Esa hora es anterior a la frenada actual ({fDT(t.frenada.desde)}): sirve para cargar el tramo que no quedó registrado. Después de retomar, volvé a frenarla con la hora real en que se frenó.</small>}
        {yaRetomo ? <small className="hint">Queda en proceso con el cronómetro corriendo desde el {fDT(cuandoDT)}: las horas hasta ahora cuentan como trabajadas (según la jornada){otras.length ? `, y se ${otras.length === 1 ? 'pausa' : 'pausan'} ${cuales} a esa hora (${quien})` : ''}.</small>
          : <small className="hint">No se cuentan horas trabajadas: se programa desde ahora en la cola.</small>}</div>}
      {!yaRetomo && <div className="seg"><button type="button" className={!ya ? 'on' : ''} onClick={() => setYa(false)}>En el primer hueco libre</button><button type="button" className={ya ? 'on' : ''} onClick={() => setYa(true)}>Arranca ese día (corre lo que tengan)</button></div>}</>}
  </Modal>, document.body);
}
function Kpi({ l, v, s, tone, onClick, on }) { const c = 'kpi' + (tone ? ' ' + tone : '') + (onClick ? ' click' : '') + (on ? ' on' : ''); const inner = <><span>{l}{onClick && <i className="kar">{on ? '▴' : '▾'}</i>}</span><b>{v}</b>{s && <em>{s}</em>}</>;
  return onClick ? <button type="button" className={c} aria-expanded={!!on} onClick={onClick}>{inner}</button> : <div className={c}>{inner}</div>; }

// Entregas en riesgo (8/12): solo cuenta lo que todavía falta. El fin se toma de las piezas hoja sin finalizar;
// lo ya finalizado (aunque haya cerrado después de la entrega) no pone en riesgo nada, y sin piezas abiertas no aparece.
function finPend(V, ids) { return ids.map(id => V.byId[id]).filter(t => t && !V.D[t.id].parent && t.estado !== 'terminada').map(t => V.D[t.id].fin).filter(Boolean).sort().pop() || null; }
function riesgos(S, V) {
  const out = [];
  S.tareas.forEach(t => { if (t.tipo === 'rep' && !t.parentId && t.entrega) { const f = finPend(V, [t.id, ...E.descendants(S, t.id)]); if (f && f.slice(0, 10) > t.entrega) out.push({ id: t.id, txt: `${t.orden} ${t.nombre}`, dias: E.diffDays(t.entrega, f.slice(0, 10)) }); } });
  S.proyectos.forEach(p => { if (!p.entrega) return; const f = finPend(V, S.tareas.filter(t => t.proyId === p.id).map(t => t.id)); if (f && f.slice(0, 10) > p.entrega) out.push({ proy: p.id, txt: p.nombre, dias: E.diffDays(p.entrega, f.slice(0, 10)) }); });
  return out;
}
function flatten(roots, V, collapsed, vis, orden) {
  const so = l => E.ordenarPartes((orden || (x => x))(l));   // las partes de una pieza siempre en el orden en que se cargaron (parte 1, proceso 2, ...), aunque haya filtros u orden por columna
  const out = []; const go = (t, depth) => { if (vis && !vis(t)) return; const ch = V.kids[t.id] || []; out.push({ t, depth, hasKids: ch.length > 0 }); if (!collapsed.has(t.id)) so(ch).forEach(c => go(c, depth + 1)); };
  so(roots).forEach(r => go(r, 0)); return out;
}
// Orden de las piezas de un proyecto: el que fijaste a mano (▲▼) o, si no, por etapa de fabricación
const ordenProy = S => l => E.ordenarPartes(l.map((t, i) => [t, i]).sort((a, b) => ((a[0].pos ?? 1e9) - (b[0].pos ?? 1e9)) || ((E.etapaDe(S, a[0]) ?? 999) - (E.etapaDe(S, b[0]) ?? 999)) || (a[1] - b[1])).map(x => x[0]));
const useSet = () => { const [s, set] = useState(() => new Set()); const tog = id => set(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; }); return [s, tog, set]; };

/* ================= RESUMEN ================= */
function PushBanner() {
  const { S, V, up } = useApp(); const [open, setOpen] = useState(false);
  const ps = S.tareas.filter(t => t.empuje); if (!ps.length) return null;
  const ok = id => up(s => ({ ...s, tareas: s.tareas.map(t => (!id || t.id === id) && t.empuje ? { ...t, empuje: null } : t) }));
  const rev = id => up(s => ({ ...s, tareas: s.tareas.map(t => (!id || t.id === id) && t.empuje ? { ...t, inicio: t.empuje, empuje: null } : t) }));
  const ade = ps.filter(t => t.inicio < t.empuje).length, emp = ps.length - ade;
  return <div className="push">
    <div className="push-h">
      <b>{[emp && `${emp} ${emp === 1 ? 'tarea empujada' : 'tareas empujadas'}`, ade && `${ade} ${ade === 1 ? 'tarea adelantada' : 'tareas adelantadas'}`].filter(Boolean).join(' · ')}</b>
      <span>Quedan marcadas hasta que des el OK.</span>
      <button className="btn" onClick={() => setOpen(!open)}>{open ? 'Ocultar' : 'Ver detalle'}</button>
      <button className="btn pri-b" onClick={() => ok()}>Dar OK a todas</button>
      <button className="btn" onClick={() => rev()}>Volver todas atrás</button>
    </div>
    {open && <ul>{ps.map(t => <li key={t.id}><Chip t={t} small /> <b>{etiqueta(V, t)}</b><span className={'tag ' + (t.inicio < t.empuje ? 'ok' : 'warn')}>{t.inicio < t.empuje ? '↤ adelantada' : '↦ empujada'}</span><span className="mut">{fDT(t.empuje)} → {fDT(t.inicio)}</span>
      <button className="btn sm" onClick={() => ok(t.id)}>OK</button><button className="btn sm" onClick={() => rev(t.id)}>Volver atrás</button></li>)}</ul>}
  </div>;
}
// 23/12: calendario semanal (y tira de tres meses, cl="calg-tira") sin barra vertical propia (se baja con la de la página). La fila de días es una copia que queda fija
// debajo del encabezado, y la barra horizontal queda pegada abajo de la pantalla; las tres partes se mueven juntas hacia el costado.
function CalPagina({ cab, cl = 'cal', children }) {
  useTopH(); const cabR = useRef(null), cuR = useRef(null), baR = useRef(null); const [m, setM] = useState(null);
  useEffect(() => { const cu = cuR.current, tb = cu.querySelector('table'), th = tb.tHead;
    const medir = () => { const n = { w: tb.offsetWidth, h: th.offsetHeight, v: cu.clientWidth, c: [...th.rows[0].cells].map(x => x.getBoundingClientRect().width) };
      setM(a => a && JSON.stringify(a) === JSON.stringify(n) ? a : n); };
    medir(); const ro = new ResizeObserver(medir); ro.observe(cu); [...th.rows[0].cells].forEach(x => ro.observe(x)); return () => ro.disconnect(); }, []);
  const mover = e => { const x = e.currentTarget.scrollLeft; [cabR, cuR, baR].forEach(r => { if (r.current && Math.abs(r.current.scrollLeft - x) >= 1) r.current.scrollLeft = x; }); };
  return <div className="calp">
    <div className="calp-cab" ref={cabR} onScroll={mover} aria-hidden="true" style={m ? { marginBottom: -(m.h + 1) } : { display: 'none' }}>
      {m && <table className={cl} style={{ width: m.w, height: m.h }}><colgroup>{m.c.map((w, i) => <col key={i} style={{ width: w }} />)}</colgroup>{cab}</table>}</div>
    <div className="scroll calw" ref={cuR} onScroll={mover}><table className={cl}>{cab}{children}</table></div>
    <div className="calp-bar" ref={baR} onScroll={mover} aria-hidden="true" hidden={!m || m.w <= m.v + 1}><i style={{ width: m ? m.w : 0 }} /></div>
  </div>;
}
// Carga de las próximas 6 semanas por operario (normal + extra)
function Capacidad({ w0, irA }) {
  const { S, V } = useApp(); const sems = [0, 1, 2, 3, 4, 5].map(i => E.addDays(w0, i * 7)); const ops = opsAZ(S).filter(o => o.activo);
  const celda = (o, w) => { let c = 0, l = 0; for (let i = 0; i < 7; i++) { const d = E.addDays(w, i); c += E.capN(S, o.id, d) + E.extraDe(S, o.id, d); l += ((V.load[`${o.id}|${d}|normal`] || {}).h || 0) + ((V.load[`${o.id}|${d}|extra`] || {}).h || 0); } return { c, l }; };
  const tono = (l, c) => { const p = c ? l / c : (l > 0 ? 2 : 0); return p > 1.001 ? 'r' : p >= 0.85 ? 'y' : p > 0.01 ? 'g' : 'n'; };
  const caja = (x, k, onClick) => <td key={k} className={'cap-' + tono(x.l, x.c)} onClick={onClick} title={`${fN(x.l)} h ocupadas de ${fN(x.c)} h disponibles`}>
    <b>{x.c ? Math.round(x.l / x.c * 100) + '%' : x.l > 0 ? 'sin horas' : '—'}</b><small>{fN(x.l)}/{fN(x.c)} h</small><span className="pbar"><i style={{ width: Math.min(100, x.c ? x.l / x.c * 100 : 0) + '%' }} /></span></td>;
  const tot = sems.map(w => ops.reduce((a, o) => { const x = celda(o, w); return { c: a.c + x.c, l: a.l + x.l }; }, { c: 0, l: 0 }));
  return <><div className="scroll"><table className="capt">
    <thead><tr><th className="stk">Operario</th>{sems.map(w => <th key={w}><button className="lnk" onClick={() => irA(w)}>Semana del {fD(w)}</button></th>)}</tr></thead>
    <tbody>{ops.map(o => <tr key={o.id}><th className="stk">{o.nombre}</th>{sems.map(w => caja(celda(o, w), w, () => irA(w)))}</tr>)}
      <tr className="tot"><th className="stk">Todo el taller</th>{tot.map((x, i) => caja(x, i, () => irA(sems[i])))}</tr></tbody></table></div>
    <p className="legend"><i className="lg g" />con lugar <i className="lg y" />85% o más <i className="lg r" />sobrecargado · cuenta turno normal y horas extra habilitadas · tocá una semana para verla en detalle</p></>;
}
// Calendario general de cargas: mes por mes o tira de días por operario (pasado = lo que se hizo, futuro = lo planificado)
const tonoCarga = (l, c) => { const p = c ? l / c : (l > 0 ? 2 : 0); return p > 1.001 ? 'r' : p >= 0.85 ? 'y' : p > 0.01 ? 'g' : 'n'; };
// Tareas superpuestas (23/12): si la pieza se pisa ese día con otra del mismo operario, y el texto que dice con cuál y a qué hora
const supDia = (V, op, d) => V.sup.dia[op + '|' + d], esSup = (V, op, d, id) => !!(supDia(V, op, d) && supDia(V, op, d).has(id));
const supTxt = (V, op, d, id) => { const l = (V.sup.de[id] || []).filter(x => x.op === op && x.ini.slice(0, 10) <= d && x.fin.slice(0, 10) >= d);
  return l.length ? `Se superpone con ${l.slice(0, 2).map(x => `«${V.byId[x.id] ? etiqueta(V, V.byId[x.id]) : '?'}» (${fDT(x.ini)} → ${x.ini.slice(0, 10) === x.fin.slice(0, 10) ? x.fin.slice(11, 16) : fDT(x.fin)})`).join(' y ')}${l.length > 2 ? ` y ${l.length - 2} más` : ''}` : ''; };
// Franjas sin asignar (28/12): los huecos de cada operario (E.huecos, de 15 minutos o más) a la vista en la Semana y en los calendarios.
// Amarillo = ya pasó y faltó cargar; verde = todavía libre. Devuelve { 'op|día': [huecos] }; se recalcula al cambiar los datos y cada 5 minutos.
const HUE_MIN = 0.25, hueHora = x => `${x.ini.slice(11, 16)} a ${x.fin.slice(11, 16)}`;
const hueTit = x => `Sin asignar: ${hueHora(x)} · ${fHM(x.h)} · ${x.fut ? 'libre' : 'faltó cargar'}${x.glob > 0 ? ` · ese día ya tiene ${fN(x.glob)} h de carga global` : ''}`;
const marca5 = () => Math.floor(Date.now() / 300000);
function useHuecos(S, ids, desde, hasta) {
  const [t, setT] = useState(marca5); useEffect(() => { const i = setInterval(() => setT(marca5()), 30000); return () => clearInterval(i); }, []);
  const k = ids.join(',');
  return useMemo(() => { const m = {}; if (k) E.huecos(S, { ops: k.split(','), desde, hasta, min: HUE_MIN }).forEach(x => (m[x.op + '|' + x.d] = m[x.op + '|' + x.d] || []).push(x)); return m; }, [S, k, desde, hasta, t]);
}
const puedeLlenar = pm => pm.admin || pm.rep || pm.proy;
// Un renglón por hueco; al tocarlo abre «Llenar hueco» (solo si puede editar)
function HueFranjas({ l }) {
  const { ui, pm } = useApp(); if (!l || !l.length) return null; const ed = puedeLlenar(pm);
  return <div className="hfs">{l.map(x => <button key={x.ini} type="button" disabled={!ed} className={'hf ' + (x.fut ? 'fut' : 'pas')} title={hueTit(x) + (ed ? '\nTocá para llenarlo' : '')} onClick={() => ui.modal({ k: 'hueco', h: x })}><span>{hueHora(x)}</span><i>{fN(x.h)} h</i></button>)}</div>;
}
const LG_HUE = <><i className="lg hfk pas" />sin asignar: faltó cargar <i className="lg hfk fut" />sin asignar: libre</>;
const LG_SUP = <><i className="lg supk" />⚠ tareas superpuestas (mismo operario a la misma hora)</>;
// «Pegar a la anterior» sobre una tarea ya cargada, desde los calendarios (31/12): la junta con la que tiene justo antes (E.pegarDetras). Solo las que no empezaron.
const puedePegarT = (S, V, pm, t) => !!t && E.esPend(t) && (t.ops || []).length > 0 && !E.estaFrenada(t) && !t.tercerizada && !E.deTerminado(S, t) && !(V.D[t.id] || {}).parent && (t.tipo === 'rep' ? pm.rep : pm.proy);
function PegarBtn({ t }) {   // dice adónde va antes de tocarlo
  const { S, up, ui } = useApp(); const pg = useMemo(() => E.pegarDetras(S, t.id), [S, t]); if (!pg) return null;
  if (pg.ini === t.inicio) return <div className="fcal-a"><small className="mut">Ya está pegada a la anterior</small></div>;
  return <div className="fcal-a"><small className="mut">Iría {t.inicio && pg.ini > t.inicio ? 'más tarde, ' : ''}el {fDT(pg.ini)}{pg.tras && !pg.viejo ? `, detrás de «${pg.tras.nombre}»` : ''}</small><button type="button" className="btn sm" title="La pone detrás de la tarea que el operario tiene justo antes, si entra entera. No mueve las demás" onClick={() => { up(s => E.patchTask(s, t.id, { inicio: pg.ini, empuje: null }, true)); ui.toast(`${t.nombre}: ${pegTxt(pg)} Se deshace con ↶.`); }}>Pegar a la anterior</button></div>;
}
// Ficha de la pieza a la vista en el detalle del día (31/12). children = renglones propios de cada calendario; pegar = false: sin el botón
function FichaCal({ t, sup, pegar = true, children }) {
  const { S, V, ui, pm } = useApp(); const rep = t.tipo === 'rep', rt = V.rootOf(t), fin = t.estado === 'terminada', p = !rep && (S.proyectos || []).find(x => x.id === t.proyId), u = E.unidadesDe(t);
  const m = /^\s*(TPF\S+)\s*[-–]?\s*(.*)$/i.exec(t.nombre || ''), hT = Number(fin ? t.hhReal : t.hh) || 0, finT = E.conFinReal(t) ? t.finReal : (V.D[t.id] || {}).fin;
  const est = t.tercerizada ? 'Tercerizada' : E.estaFrenada(t) ? 'Frenada' : fin ? 'Finalizada' : ({ 'en proceso': 'En proceso', proximo: 'Próximo a realizar', pendiente: 'Pendiente' })[t.estado] || t.estado;
  const dato = (k, v) => <span><small>{k}</small><b>{v}</b></span>;
  return <div className={'fcal' + (sup ? ' sup' : '')}>
    <div className="fcal-t"><Chip t={t} small /><button type="button" className="tlink" title="Abrir la tarea para editarla" onClick={() => ui.modal({ k: 'task', id: t.id })}><b>{m ? m[1] : t.nombre || '(sin nombre)'}</b>{m && m[2] ? ' ' + m[2] : ''}</button><span className="mut">{est}{t.operacionId ? ' · ' + operName(S, t.operacionId) : ''}</span></div>
    {sup && <small className="sup-t">⚠ {sup}</small>}
    <div className="fcal-d">
      {dato('Cantidad', <>{fN(Number(t.cant) || 0)} u.{u !== (Number(t.cant) || 0) ? ` (se cuentan ${fN(u)})` : ''}</>)}
      {rep ? <>{dato('Cliente', rt.cliente || '—')}{dato('OV/OC', rt.orden || '—')}</> : dato(p ? E.origenDe(S, t).tipo : 'Proyecto', p ? p.nombre : '—')}
      {dato(fin ? 'Tiempo total (real)' : 'Tiempo total', hT > 0 ? fHM(hT) : 'sin horas')}{dato('Por unidad', hT > 0 ? fHU(hT / u) : '—')}
      {dato('Inicio', t.inicio ? fDT(t.inicio) : '—')}{dato('Fin', finT ? fDT(finT) : '—')}</div>
    {children}
    {pegar && puedePegarT(S, V, pm, t) && <PegarBtn t={t} />}
  </div>;
}
// tiempo por unidad: con segundos si es menos de 10 minutos
const fHU = h => { const sg = Math.round(h * 3600); return sg >= 600 ? fHM(h) : sg < 60 ? `${sg} s` : `${Math.floor(sg / 60)} min${sg % 60 ? ` ${sg % 60} s` : ''}`; };
function CalGeneral() {
  const { S, V, ui } = useApp(); const hoy = E.today(); const ops = opsAZ(S).filter(o => o.activo);
  const [modo, setModo] = useState(() => prefG('calgen-modo', 'mes')); const [mes, setMes] = useState(hoy.slice(0, 7)); const [dsel, setDsel] = useState(null);
  const cambiaModo = m => { setModo(m); guardaG('calgen-modo', m); };
  const movMes = n => { const [y, m] = mes.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); setMes(`${d.getFullYear()}-${E.pad(d.getMonth() + 1)}`); };
  const lc = (o, d) => ({ c: E.capN(S, o.id, d) + E.extraDe(S, o.id, d), l: ((V.load[`${o.id}|${d}|normal`] || {}).h || 0) + ((V.load[`${o.id}|${d}|extra`] || {}).h || 0) });
  const dia = d => ops.reduce((a, o) => { const x = lc(o, d); return { c: a.c + x.c, l: a.l + x.l }; }, { c: 0, l: 0 });
  const [y, m] = mes.split('-').map(Number); const dias = new Date(y, m, 0).getDate(); const d1 = `${mes}-01`;
  const mesTxt = `${E.MESES[m - 1]} ${y}`; const H = useHuecos(S, ops.map(o => o.id), d1, modo === 'mes' ? `${mes}-${E.pad(dias)}` : E.addDays(d1, 91));
  const pct = x => x.c ? Math.round(x.l / x.c * 100) + '%' : x.l > 0 ? 'sin horas' : '';
  const detalle = dsel && (() => { const data = ops.map(o => ({ o, aus: E.ausenciaDe(S, o.id, dsel), it: [...((V.load[`${o.id}|${dsel}|normal`] || {}).items || []).map(i => ({ ...i, x: 0 })), ...((V.load[`${o.id}|${dsel}|extra`] || {}).items || []).map(i => ({ ...i, x: 1 }))], ...lc(o, dsel) })); const tot = dia(dsel);
    return <div className="calg-det"><div className="sec-h"><h3>{fDia(dsel)}{dsel < hoy ? ' · lo que se hizo' : dsel === hoy ? ' · hoy' : ' · lo planificado'}</h3><span className="mut">{fN(tot.l)} de {fN(tot.c)} h en todo el taller</span><button className="btn sm" onClick={() => setDsel(null)}>Cerrar</button></div>
      <div className="hoygrid hg-f">{data.map(x => <div key={x.o.id} className={'hoyc cap-' + tonoCarga(x.l, x.c)}><b>{x.o.nombre} <small className="mut">{fN(x.l)}/{fN(x.c)} h</small></b>
        {x.aus ? <span className="mut">Ausente: {x.aus.motivo}</span> : x.it.length === 0 ? <span className="mut">Sin tareas</span> : x.it.filter((i, n) => V.byId[i.id] && x.it.findIndex(z => z.id === i.id) === n).sort((a, b) => String(V.byId[a.id].inicio || '9').localeCompare(String(V.byId[b.id].inicio || '9'))).map(i => { const hx = x.it.filter(z => z.id === i.id && z.x).reduce((a, z) => a + z.h, 0), ht = x.it.filter(z => z.id === i.id).reduce((a, z) => a + z.h, 0);
          return <FichaCal key={i.id} t={V.byId[i.id]} sup={esSup(V, x.o.id, dsel, i.id) ? supTxt(V, x.o.id, dsel, i.id) : ''}><small className="mut">Este día: {fN(ht)} h{hx > 0 ? ` (${fN(hx)} h extra)` : ''}</small></FichaCal>; })}<HueFranjas l={H[x.o.id + '|' + dsel]} /></div>)}</div></div>; })();
  let cuerpo;
  if (modo === 'mes') {
    const blancos = (E.dow(d1) + 6) % 7; const celdas = [...Array(blancos).fill(null), ...Array.from({ length: dias }, (_, i) => `${mes}-${E.pad(i + 1)}`)];
    let tl = 0, tc = 0; celdas.forEach(d => { if (d) { const x = dia(d); tl += x.l; tc += x.c; } });
    cuerpo = <><p className="mut">{mesTxt}: {fN(tl)} h cargadas de {fN(tc)} h disponibles ({tc ? Math.round(tl / tc * 100) : 0}%) · tocá un día para ver el detalle</p>
      <div className="calg-mes">{['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map(n => <span key={n} className="calg-dn">{n}</span>)}
        {celdas.map((d, i) => { if (!d) return <span key={'b' + i} />; const x = dia(d), f = E.feriadoDe(S, d), jr = redDe(S, d), so = ops.filter(o => supDia(V, o.id, d)), ho = ops.filter(o => H[o.id + '|' + d]), hh = ho.reduce((a, o) => a + H[o.id + '|' + d].reduce((b, z) => b + z.h, 0), 0);
          return <button key={d} className={'calg-d cap-' + tonoCarga(x.l, x.c) + (d === hoy ? ' hoy' : '') + (d < hoy ? ' pas' : '') + (E.isWork(S, d) ? '' : ' off') + (dsel === d ? ' sel' : '') + (so.length ? ' sup' : '')} onClick={() => setDsel(dsel === d ? null : d)} title={`${fDia(d)}: ${fN(x.l)} de ${fN(x.c)} h${f ? ' · ' + f.nombre : ''}${redTit(jr)}${so.length ? ' · tareas superpuestas: ' + so.map(o => o.nombre).join(', ') : ''}${ho.length ? '\nSin asignar:\n' + ho.map(o => `${o.nombre}: ${H[o.id + '|' + d].map(hueHora).join(', ')}`).join('\n') : ''}`}>
            <b>{Number(d.slice(8))}{jr && <span className="jr-m">½</span>}{so.length > 0 && <span className="sup-m">⚠ {so.length}</span>}</b>{f && <small className="calg-fer">{f.nombre}</small>}{jr && <small className="calg-fer">{E.txtRed(jr)}</small>}{(x.l > 0 || x.c > 0) && <><span className="calg-p">{pct(x)}</span><small className="mut">{fN(x.l)}/{fN(x.c)} h</small>{ho.length > 0 && <small className={'hf-r ' + (d < hoy ? 'pas' : 'fut')}><span className="hf-t">Sin asignar </span>{hh < 10 ? fN(hh) : Math.round(hh)} h<span className="hf-t"> · {ho.length} op.</span></small>}<span className="pbar"><i style={{ width: Math.min(100, x.c ? x.l / x.c * 100 : 0) + '%' }} /></span></>}</button>; })}</div></>;
  } else {
    const N = 92; const ds0 = Array.from({ length: N }, (_, i) => E.addDays(d1, i));
    cuerpo = <><p className="mut">Tres meses desde el 1 de {mesTxt} · cada cuadro es la carga del operario ese día · tocá uno para ver el detalle</p>
      <CalPagina cl="calg-tira" cab={<thead><tr><th className="stk">Operario</th>{ds0.map(d => <th key={d} className={(d === hoy ? 'hoy ' : '') + (E.isWork(S, d) ? '' : 'off') + (redDe(S, d) ? ' jr' : '')} title={fDia(d) + redTit(redDe(S, d))}>{d.slice(8) === '01' || d === ds0[0] ? <em>{E.MESES[Number(d.slice(5, 7)) - 1]}</em> : null}{LETRA[E.dow(d)]}<br />{Number(d.slice(8))}</th>)}</tr></thead>}>
        <tbody>{ops.map(o => <tr key={o.id}><th className="stk">{o.nombre}</th>{ds0.map(d => { const x = lc(o, d), hs = H[o.id + '|' + d]; return <td key={d} className={(hs ? (hs.some(z => !z.fut) ? 'hfm pas ' : 'hfm fut ') : '') + 'cap-' + tonoCarga(x.l, x.c) + (d === hoy ? ' hoy' : '') + (dsel === d ? ' sel' : '') + (supDia(V, o.id, d) ? ' sup' : '')} title={`${o.nombre} · ${fDia(d)}: ${fN(x.l)} de ${fN(x.c)} h${supDia(V, o.id, d) ? ` · ⚠ ${supDia(V, o.id, d).size} tareas superpuestas` : ''}${hs ? '\nSin asignar: ' + hs.map(z => `${hueHora(z)} (${fN(z.h)} h)`).join(', ') : ''}`} onClick={() => setDsel(dsel === d ? null : d)}>{x.l > 0 ? Math.round(x.l) : ''}</td>; })}</tr>)}
          <tr className="tot"><th className="stk">Todo el taller</th>{ds0.map(d => { const x = dia(d); return <td key={d} className={'cap-' + tonoCarga(x.l, x.c) + (d === hoy ? ' hoy' : '')} title={`${fDia(d)}: ${fN(x.l)} de ${fN(x.c)} h`} onClick={() => setDsel(dsel === d ? null : d)}>{x.c ? Math.round(x.l / x.c * 100) : ''}</td>; })}</tr></tbody></CalPagina></>;
  }
  return <div className="calg">
    <div className="row"><div className="seg">{[['mes', 'Mes por mes'], ['tira', 'Por operario']].map(([k, l]) => <button key={k} className={modo === k ? 'on' : ''} onClick={() => cambiaModo(k)}>{l}</button>)}</div>
      <span className="sp" /><button className="btn" onClick={() => movMes(-1)} aria-label="Mes anterior">←</button><b className="calg-t">{mesTxt}</b><button className="btn" onClick={() => movMes(1)} aria-label="Mes siguiente">→</button><button className="btn" onClick={() => setMes(hoy.slice(0, 7))}>Este mes</button></div>
    {cuerpo}{detalle}
    <p className="legend"><i className="lg g" />con lugar <i className="lg y" />85% o más <i className="lg r" />sobrecargado {LG_SUP} {LG_HUE} · cuenta turno normal y horas extra habilitadas · los días pasados muestran lo hecho y los futuros lo planificado{modo === 'tira' ? ' · en las filas: horas cargadas; en "Todo el taller": % de ocupación' : ''}</p>
  </div>;
}
// Alertas de Producción: cada indicador se abre con su lista y la forma de corregirlo
function Alertas({ tipo, days, ops, wk, cerrar }) {
  const { S, V, up, ui } = useApp(); const hoy = E.today(), now = E.nowDT();
  const abrir = id => ui.modal({ k: 'task', id });
  const fila = (k, cuerpo, acciones, tono) => <div key={k} className={'al-r' + (tono ? ' ' + tono : '')}><div className="al-b">{cuerpo}</div><div className="al-a">{acciones}</div></div>;
  let tit = '', cont = null;
  if (tipo === 'carga') {
    tit = 'Carga de la semana por operario';
    const l = ops.map(o => ({ o, ...wk[o.id], p: wk[o.id].c ? wk[o.id].l / wk[o.id].c * 100 : 0 })).sort((a, b) => b.p - a.p);
    cont = l.map(x => fila(x.o.id, <><b>{x.o.nombre}</b><span className="al-bar"><i className={x.p > 100 ? 'r' : x.p >= 85 ? 'y' : 'g'} style={{ width: Math.min(100, x.p) + '%' }} /></span><span className="mut">{fN(x.l)} de {fN(x.c)} h · {Math.round(x.p)}% {x.p > 100 ? '· sobrecargado' : x.p < 50 ? '· tiene lugar' : ''}</span></>,
      <><button className="btn sm" onClick={() => ui.modal({ k: 'op', id: x.o.id })}>{x.p < 60 ? 'Darle tareas' : 'Ver'}</button><button className="btn sm" title="Adelanta lo pendiente para cerrar huecos" onClick={() => juntar(up, ui, x.o.id, x.o.nombre)}>Juntar</button></>, x.p > 100 ? 'bad' : x.p < 50 ? 'ok' : ''));
  } else if (tipo === 'rojas') {
    tit = 'Celdas sobrecargadas';
    const l = []; ops.forEach(o => days.forEach(d => ['normal', 'extra'].forEach(tu => { const c = V.load[`${o.id}|${d}|${tu}`] || { h: 0, items: [] }, cap = tu === 'extra' ? E.extraDe(S, o.id, d) : E.capN(S, o.id, d); if (c.h > cap + 0.01) l.push({ o, d, tu, c, cap }); })));
    cont = l.length ? l.map(x => { const ts = [...new Set(x.c.items.map(i => i.id))].map(id => V.byId[id]).filter(Boolean); const sobra = x.c.h - x.cap;
      return fila(x.o.id + x.d + x.tu, <><b>{x.o.nombre} · {fDia(x.d)} · {x.tu === 'extra' ? 'horas extra' : 'turno normal'}</b><span className="mut">{fN(x.c.h)} h cargadas de {fN(x.cap)} h (sobran {fN(sobra)} h)</span>
        <span className="al-ts">{ts.map(t => <button key={t.id} className="al-t" onClick={() => abrir(t.id)}><Chip t={t} small /> {t.nombre}</button>)}</span></>,
        <>{ts.length > 0 && <button className="btn sm pri-b" title="Corre hacia adelante lo que no entra en ese día" onClick={() => { up(s => { const prim = ts.slice().sort((a, b) => (a.inicio || '') < (b.inicio || '') ? -1 : 1)[0]; return E.reflow(s, prim.id); }); ui.toast('Acomodado: lo que no entraba se corrió y quedó marcado para dar el OK'); }}>Acomodar</button>}
          {x.tu === 'normal' && <button className="btn sm" title="Habilita las horas que sobran como extra que sigue lo del turno normal" onClick={() => { up(s => E.setExtraDia(s, x.o.id, x.d, Math.ceil((E.extraDe(s, x.o.id, x.d) + sobra) * 2) / 2, 'sigue')); ui.toast(`${x.o.nombre}: ${fN(Math.ceil(sobra * 2) / 2)} h extra el ${fDia(x.d)}`); }}>Cubrir con extra</button>}
          <button className="btn sm" onClick={() => ui.modal({ k: 'op', id: x.o.id })}>Operario</button></>, 'bad'); }) : <p className="mut">No hay celdas sobrecargadas esta semana.</p>;
  } else if (tipo === 'empujes') {
    tit = 'Empujes sin OK';
    const l = S.tareas.filter(t => t.empuje && !E.deTerminado(S, t));
    const ok = id => up(s => ({ ...s, tareas: s.tareas.map(t => (!id || t.id === id) && t.empuje ? { ...t, empuje: null } : t) }));
    const rev = id => up(s => ({ ...s, tareas: s.tareas.map(t => (!id || t.id === id) && t.empuje ? { ...t, inicio: t.empuje, empuje: null } : t) }));
    cont = l.length ? <>{l.length > 1 && <div className="row al-top"><button className="btn sm pri-b" onClick={() => ok()}>Dar OK a todas</button><button className="btn sm" onClick={() => rev()}>Volver todas atrás</button></div>}
      {l.map(t => fila(t.id, <><button className="al-t" onClick={() => abrir(t.id)}><Chip t={t} small /> <b>{etiqueta(V, t)}</b></button><span className="mut">{t.inicio < t.empuje ? 'adelantada' : 'empujada'}: {fDT(t.empuje)} → {fDT(t.inicio)} · {t.ops.map(o => opName(S, o)).join(', ') || 'sin operario'}</span></>,
        <><button className="btn sm pri-b" onClick={() => ok(t.id)}>OK</button><button className="btn sm" onClick={() => rev(t.id)}>Volver atrás</button></>, 'warn'))}</> : <p className="mut">No hay empujes pendientes de OK.</p>;
  } else if (tipo === 'riesgo') {
    tit = 'Entregas en riesgo';
      const rs = riesgos(S, V);
    const ultima = ids => ids.map(id => V.byId[id]).filter(t => t && !V.D[t.id].parent && t.estado !== 'terminada').sort((a, b) => (V.D[b.id].fin || '') < (V.D[a.id].fin || '') ? -1 : 1)[0];
    cont = rs.length ? rs.map(x => { const ids = x.proy ? S.tareas.filter(t => t.proyId === x.proy).map(t => t.id) : [x.id, ...E.descendants(S, x.id)]; const u = ultima(ids); const ent = x.proy ? (S.proyectos.find(p => p.id === x.proy) || {}).entrega : V.byId[x.id].entrega;
      return fila(x.id || x.proy, <><b>{x.txt}</b><span className="mut">entrega {fD(ent)} · termina {fD((finPend(V, ids) || '').slice(0, 10))} · <span className="c-bad">+{x.dias} {x.dias === 1 ? 'día' : 'días'}</span></span>
        {u && <span className="mut">La que termina más tarde: <button className="al-t" onClick={() => abrir(u.id)}><Chip t={u} small /> {etiqueta(V, u)}</button> · {u.ops.map(o => opName(S, o)).join(', ') || 'sin operario'} · {u.turno === 'extra' ? 'horas extra' : u.turno === 'ambos' ? 'normal + extra' : 'turno normal'} · fin {fDT(V.D[u.id].fin)}</span>}</>,
        <>{x.proy ? <button className="btn sm" onClick={() => { try { const cl = E.claseP(S.proyectos.find(p => p.id === x.proy)); localStorage.setItem('produccionapp-' + cl + '-actual', x.proy); ui.tab(cl === 'pv' ? 'postventa' : cl === 'tl' ? 'internos' : 'proyectos'); } catch (e) { } }}>Ver proyecto</button> : <button className="btn sm" onClick={() => abrir(x.id)}>Abrir</button>}
          {u && u.ops.length > 0 && u.turno === 'normal' && <button className="btn sm" title="Que la última tarea use también las horas extra de cada día" onClick={() => { up(s => E.patchTask(s, u.id, { turno: 'ambos' }, true)); ui.toast('Ahora usa el turno normal y las horas extra. Habilitá extras en el operario si hace falta.'); }}>Sumarle horas extra</button>}
          {u && u.ops.length > 0 && <button className="btn sm" onClick={() => ui.modal({ k: 'op', id: u.ops[0] })}>Extras de {opName(S, u.ops[0])}</button>}
          <button className="btn sm" title="Pone en prioridad alta todas sus tareas" onClick={() => up(s => ({ ...s, tareas: s.tareas.map(t => ids.includes(t.id) && t.prioridad !== 'alta' ? { ...t, prioridad: 'alta' } : t) }))}>Prioridad alta</button></>, 'bad'); }) : <p className="mut">No hay entregas en riesgo.</p>;
  } else if (tipo === 'atraso') {
    tit = 'Tareas atrasadas';
    const l = S.tareas.filter(t => t.ops.length && t.inicio && t.estado !== 'terminada' && !E.deTerminado(S, t) && !V.D[t.id].parent && ((t.estado === 'en proceso' && V.D[t.id].sigueProc && !E.corriendo(t)) || (E.esPend(t) && t.inicio < now))).sort((a, b) => a.inicio < b.inicio ? -1 : 1);
    cont = l.length ? <><div className="row al-top"><button className="btn sm pri-b" onClick={() => { let n = 0; up(s => { const r = E.reprogramar(s); n = r.n; return r.n ? r.S : s; }); ui.toast(n ? `${n} ${n === 1 ? 'tarea reprogramada' : 'tareas reprogramadas'} desde ahora` : 'Nada para reprogramar'); }}>Reprogramar todas desde ahora</button></div>
      {l.slice(0, 60).map(t => fila(t.id, <><button className="al-t" onClick={() => abrir(t.id)}><Chip t={t} small /> <b>{etiqueta(V, t)}</b></button><span className="mut">{E.esPend(t) ? `debía empezar ${fDT(t.inicio)}` : `debía terminar ${fDT(V.D[t.id].fin)} · ${Math.round(V.D[t.id].avance)}%`} · {t.ops.map(o => opName(S, o)).join(', ')}</span></>,
        <><button className="btn sm" onClick={() => ui.modal({ k: 'op', id: t.ops[0] })}>Operario</button><button className="btn sm" onClick={() => abrir(t.id)}>Editar</button></>, 'warn'))}{l.length > 60 && <p className="mut">y {l.length - 60} más.</p>}</> : <p className="mut">No hay tareas atrasadas.</p>;
  } else if (tipo === 'frenadas') {
    tit = 'Tareas frenadas';
    const l = S.tareas.filter(t => E.estaFrenada(t) && !E.deTerminado(S, t) && !V.D[t.id].parent).sort((a, b) => (a.frenada.desde || '') < (b.frenada.desde || '') ? -1 : 1);
    cont = l.length ? l.map(t => fila(t.id, <><button className="al-t" onClick={() => abrir(t.id)}><Chip t={t} small /> <b>{etiqueta(V, t)}</b></button>
      <span className="mut">⏸ {txtFreno(t)} · faltan {fHM(t.hh)} · {t.ops.map(o => opName(S, o)).join(', ') || 'sin operario'}{t.inicio ? ` · programada ${fDT(t.inicio)}` : ''}</span>{t.frenada.nota && <span className="fren-nota">{t.frenada.nota}</span>}</>,
      <><button className="btn sm pri-b" onClick={() => ui.modal({ k: 'retomar', id: t.id })}>Retomar</button><button className="btn sm" onClick={() => abrir(t.id)}>Editar</button></>, 'warn')) : <p className="mut">No hay tareas frenadas.</p>;
  }
  return <section className="alertas"><div className="sec-h"><h3>{tit}</h3><button className="btn sm" onClick={cerrar}>Cerrar</button></div><div className="al-l">{cont}</div></section>;
}
/* Próximo a realizar: lista numerada (en el orden en que se marcaron). Desde el 10/11 solo queda en la vista "Todos" de Proyectos, Post Venta y Taller;
   en el resto de las pantallas está como sección "Próximo a realizar" dentro de las secciones por estado. */
function Proximas({ filtro, donde }) {
  const { S, V, up, ui } = useApp();
  const l = E.proximas(S, t => V.D[t.id] && !V.D[t.id].parent && (!filtro || filtro(t)));
  return <section className="proxsec"><div className="sec-h"><h2>Próximo a realizar <span className="cnt">{l.length}</span></h2><span className="mut">Estado "próximo a realizar" (tabla, menú ⋮ o editor). Sale solo al iniciarlas.</span></div>
    {l.length === 0 ? <Vacio ic="ok" chico t={`No hay piezas marcadas${donde ? ' ' + donde : ''}`} />
      : <div className="proxl">{l.map((t, i) => <div key={t.id} className="proxi">
        <b className="proxn">{i + 1}</b>
        <div className="proxd"><span className="drow"><Chip t={t} small /><button className="tlink" title="Abrir" onClick={() => ui.modal({ k: 'task', id: t.id })}>{etiqueta(V, t)}</button><Pri p={t.prioridad} />{E.estaFrenada(t) && <span className="mk warn" title={txtFreno(t)}>⏸ frenada</span>}</span>
          <span className="mut">{operName(S, t.operacionId)} · cant. {cantTxt(t)} · {fH(t.hh)} · {t.ops.length ? t.ops.map(o => opName(S, o)).join(', ') + (t.inicio ? ' · ' + fDT(t.inicio) : '') : 'sin operario'}</span></div>
        <button className="btn sm" title="Sacarla de Próximo a realizar" onClick={() => { up(s => E.setProximo(s, t.id, false)); ui.toast('Quitada de Próximo a realizar'); }}>Quitar</button>
      </div>)}</div>}
  </section>;
}

// Lotes planificados (10/12): piezas que se planificaron juntas desde "Editar en lote"; se cierran todas juntas con un botón.
// Lotes planificados (18/12): botón en Producción que abre esta ventana con cada lote y sus piezas
function lotesAbiertos(S, V) {
  const gs = {}; S.tareas.forEach(t => { if (t.lote && V.D[t.id] && !V.D[t.id].parent) (gs[t.lote] = gs[t.lote] || { id: t.lote, nom: t.loteNom || 'Lote', ts: [] }).ts.push(t); });
  return Object.values(gs).map(g => ({ ...g, ts: g.ts.slice().sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : 1), ab: g.ts.filter(t => t.estado !== 'terminada' && !t.tercerizada) })).filter(g => g.ab.length)
    .sort((a, b) => (a.ab.map(t => t.inicio).filter(Boolean).sort()[0] || '9') < (b.ab.map(t => t.inicio).filter(Boolean).sort()[0] || '9') ? -1 : 1);
}
function LotesDlg({ onClose }) {
  const { S, V, up, ui } = useApp();
  const L = lotesAbiertos(S, V), [ab, setAb] = useState(() => new Set(L.length ? [L[0].id] : []));
  const tog = id => setAb(a => { const b = new Set(a); if (b.has(id)) b.delete(id); else b.add(id); return b; });
  const quitar = g => ui.confirmar({ titulo: '¿Deshacer el lote?', texto: `Las ${g.ts.length} piezas siguen como están (fechas, horas y operario); solo dejan de verse como lote.`, si: 'Sí, deshacer', onSi: () => { up(s => ({ ...s, tareas: s.tareas.map(t => t.lote === g.id ? { ...t, lote: null, loteNom: null } : t) })); ui.toast('El lote se deshizo: las piezas siguen como estaban. Podés deshacerlo arriba.'); } });
  const cod = t => { const k = E.claveCod(t.nombre); return /^TPF/i.test(k) ? k : (t.codigo || '—'); };
  const finDe = t => t.estado === 'terminada' ? t.finReal : V.D[t.id] && V.D[t.id].fin;
  return createPortal(<Modal title={`Lotes planificados · ${L.length}`} wide onClose={onClose}>
    {!L.length ? <p className="mut">No hay lotes abiertos. Se arman en «Editar en lote» con fecha de inicio y 2 o más piezas.</p> : <>
    <p className="mut">Piezas planificadas juntas en «Editar en lote». Cuando terminen, cerralas con «✔ Cerrar lote» (o se cierra solo al finalizar la última pieza).</p>
    {L.map(g => { const hh = g.ab.reduce((a, t) => a + (Number(t.hh) || 0), 0), un = g.ab.reduce((a, t) => a + Math.max(1, Number(t.cant) || 1), 0), ini = g.ts.map(t => t.inicio).filter(Boolean).sort()[0], fin = g.ts.map(finDe).filter(Boolean).sort().pop(), enc = g.ab.filter(t => t.estado === 'en proceso').length, abierto = ab.has(g.id);
      return <div key={g.id} className="lotec">
        <div className="lotec-h"><button className="lnk lotec-t" onClick={() => tog(g.id)}>{abierto ? '▾' : '▸'} <b>{g.nom}</b></button>
          <span className="mut">{g.ab.length} {g.ab.length === 1 ? 'pieza' : 'piezas'}{g.ab.length < g.ts.length ? ` de ${g.ts.length}` : ''} · {fN(un)} u · {fN(hh)} h plan{ini ? ` · ${fDT(ini)}${fin ? ' → ' + fDT(fin) : ''}` : ''}{enc ? ` · ${enc} en proceso` : ''}</span>
          <span className="sp" /><button className="btn pri-b sm" onClick={() => ui.modal({ k: 'cierreLote', ids: g.ab.map(t => t.id) })}>✔ Cerrar lote</button><button className="btn sm" title="Las piezas siguen como están; solo deja de verse como lote" onClick={() => quitar(g)}>Deshacer lote</button></div>
        {abierto && <div className="scroll"><table className="tt"><thead><tr><th>Código</th><th className="num">Cant.</th><th>Inicio</th><th>Fin</th><th>De dónde</th><th>Operario</th><th>Estado</th></tr></thead>
          <tbody>{g.ts.map(t => { const o = E.origenDe(S, t), pa = t.parentId && V.byId[t.parentId], f = finDe(t);
            return <tr key={t.id} className={t.estado === 'terminada' ? 'lotec-fin' : ''}><td style={{ whiteSpace: 'normal', minWidth: 170 }}><button className="lnk" title="Abrir la pieza" onClick={() => ui.modal({ k: 'task', id: t.id })}><b style={{ whiteSpace: 'nowrap' }}>{cod(t)}</b></button><small className="mut" style={{ display: 'block' }}>{(t.nombre || '').toUpperCase().startsWith(cod(t)) ? (t.nombre.slice(cod(t).length).trim() || t.nombre) : t.nombre}{pa ? ' · en ' + pa.nombre : ''}</small></td>
              <td className="num">{t.cant}</td><td>{t.inicio ? fDT(t.inicio) : <span className="mut">sin fecha</span>}</td><td>{f ? fDT(f) : '—'}</td>
              <td style={{ whiteSpace: 'normal', minWidth: 130 }}><b>{o.origen}</b><small className="mut" style={{ display: 'block' }}>{o.tipo}</small></td>
              <td>{t.ops.length ? t.ops.map(x => opName(S, x)).join(', ') : <span className="mut">sin operario</span>}</td><td>{estTxt(t.estado)}</td></tr>; })}</tbody></table></div>}
      </div>; })}</>}
  </Modal>, document.body);
}
function Resumen() {
  const { S, V, up, ui } = useApp();
  const [w0, setW0] = useState(() => E.addDays(E.today(), -1));   // la semana arranca en ayer (29/12; antes, en hoy)
  const [fp, setFp] = useState(''); const [fo, setFo] = useState(''); const [vista, setVista] = useState('sem'); const [vp, setVp] = useVistaProc();
  const days = [0, 1, 2, 3, 4, 5, 6].map(i => E.addDays(w0, i)); const hoy = E.today(), ayer = E.addDays(hoy, -1);
  const ops = opsAZ(S).filter(o => o.activo);
  const setExtra = (op, d, v, modo) => up(s => E.setExtraDia(s, op, d, v, modo));
  const nuevaExtra = (op, d) => up(s => E.setExtraDia(s, op, d, 2, s.tareas.some(t => t.ops.includes(op) && t.turno === 'extra' && t.estado !== 'terminada') ? 'aparte' : 'sigue'));
  const drop = (e, op, d, turno) => { e.preventDefault(); e.currentTarget.classList.remove('over'); try { const x = JSON.parse(e.dataTransfer.getData('text/plain'));
    if (x.tu && x.tu !== turno && x.from === op) { up(s => E.partirEnDia(s, x.id, d, turno)); ui.toast(`Desde el ${fDia(d)} sigue en ${turno === 'extra' ? 'horas extra' : 'turno normal'}; lo anterior queda en ${x.tu === 'extra' ? 'horas extra' : 'turno normal'}`); return; }
    const tx = S.tareas.find(y => y.id === x.id);
    if (tx && d <= hoy && E.interrumpidas(S, { ...tx, ops: [op], turno }, d === hoy ? E.nowDT() : d + 'T23:59').length) { ui.modal({ k: 'meter', id: x.id, op, d, turno, from: x.from }); return; }   // el operario tenía otra en curso ese día: preguntar
    up(s => E.assignTo(s, x.id, op, d, turno, x.from)); } catch (err) { } };
  const dnd = (op, d, turno) => ({ onDragOver: e => { e.preventDefault(); e.currentTarget.classList.add('over'); }, onDragLeave: e => e.currentTarget.classList.remove('over'), onDrop: e => drop(e, op, d, turno) });
  let capSem = 0, loadSem = 0, rojas = 0;
  const wk = {};
  ops.forEach(o => { let c = 0, l = 0; days.forEach(d => { const cn = E.capN(S, o.id, d), ce = E.extraDe(S, o.id, d); const ln = (V.load[`${o.id}|${d}|normal`] || {}).h || 0, le = (V.load[`${o.id}|${d}|extra`] || {}).h || 0; c += cn + ce; l += ln + le; if (semOf(ln, cn) === 'r') rojas++; if (semOf(le, ce) === 'r') rojas++; }); wk[o.id] = { c, l }; capSem += c; loadSem += l; });
  const rs = riesgos(S, V); const [al, setAl] = useState(null); const nowR = E.nowDT();
  const atr = S.tareas.filter(t => t.ops.length && t.inicio && t.estado !== 'terminada' && !E.deTerminado(S, t) && !V.D[t.id].parent && ((t.estado === 'en proceso' && V.D[t.id].sigueProc && !E.corriendo(t)) || (E.esPend(t) && t.inicio < nowR))).length;
  const chips = (op, d, turno) => ((V.load[`${op}|${d}|${turno}`] || {}).items || []).map(it => {
    const t = V.byId[it.id]; const c = E.chipOf(S, V, t), sp = esSup(V, op, d, t.id) ? supTxt(V, op, d, t.id) : '';
    if (it.sigue) return <div key={it.id + 's'} className={'cchip sig' + (sp ? ' sup' : '')} style={{ '--c': c.color }} onClick={() => ui.modal({ k: 'task', id: t.id })} title={`Sigue en la extra lo del turno normal · ${c.txt} · ${etiqueta(V, t)}`}><b>{c.txt}</b><span>↪ {t.nombre}</span><i>{fN(it.h)} h</i></div>;
    return <div key={it.id} className={'cchip' + (t.empuje ? ' pushed' : '') + (t.estado === 'terminada' ? ' done' : '') + (sp ? ' sup' : '')} style={{ '--c': c.color }} draggable
      onDragStart={e => e.dataTransfer.setData('text/plain', JSON.stringify({ id: t.id, from: op, tu: turno, d }))} onClick={() => ui.modal({ k: 'task', id: t.id })}
      title={`${c.txt} · ${etiqueta(V, t)} · ${fDT(t.inicio)} → ${fDT(V.D[t.id].fin)}${sp ? '\n⚠ ' + sp : ''}`}>
      <b>{c.txt}</b><span>{sp ? '⚠ ' : ''}{t.empuje ? (t.inicio < t.empuje ? '↤ ' : '↦ ') : ''}{t.nombre}</span><i>{fN(it.h)} h</i>
      <button aria-label="Quitar del operario" onClick={e => { e.stopPropagation(); up(s => E.unassign(s, t.id, op)); }}>×</button>
    </div>;
  });
  const HU = useHuecos(S, vista === 'sem' ? ops.map(o => o.id) : [], days[0], days[6]);
  const cell = (o, d) => {
    const cn = E.capN(S, o.id, d), ce = E.extraDe(S, o.id, d);
    const ln = (V.load[`${o.id}|${d}|normal`] || {}).h || 0, le = (V.load[`${o.id}|${d}|extra`] || {}).h || 0;
    const fer = E.feriadoDe(S, d), aus = E.ausenciaDe(S, o.id, d), wd = E.isWork(S, d);
    const motivo = aus ? aus.motivo : fer ? 'Feriado' : !wd ? '' : null, par = !aus && wd ? ausParcial(S, o.id, d) : null;
    return <td key={d} className={d === hoy ? 'hoy' : ''}>
      <div className={`half sem-${semOf(ln, cn)}${motivo !== null ? ' blk' : ''}${aus ? ' aus' : ''}`} style={par ? { ...E.ausStyle(S, par.a), ...PARC_ST } : E.ausStyle(S, aus)} title={par ? `${par.txt} (${fN(par.h)} h fuera)` : undefined} {...dnd(o.id, d, 'normal')}>
        <div className="half-h"><span className="tn">N</span>
          {motivo !== null ? <span className="ld">{motivo}</span> : <span className="ld">{fN(ln)}/{fN(cn)} h</span>}
          {motivo === null && <button className="mini" aria-label="Asignar tarea" onClick={() => ui.modal({ k: 'pick', op: o.id, d, turno: 'normal' })}>+</button>}
        </div>
        {par && <small style={PARC_TX}>{par.txt}</small>}
        {chips(o.id, d, 'normal')}
      </div>
      <HueFranjas l={HU[o.id + '|' + d]} />
      {ce > 0 || le > 0 ? <div className={`half ex sem-${semOf(le, ce)}`} {...dnd(o.id, d, 'extra')}>
        <div className="half-h"><span className="tn">E</span>
          <span className="ld">{fN(le)}/</span>
          <input className="xh" type="number" min="0" step="0.5" value={ce} aria-label="Horas extra habilitadas" onChange={e => setExtra(o.id, d, e.target.value)} /><span className="ld">h</span>
          <button className={'modo' + (E.modoExtra(S, o.id, d) === 'sigue' ? ' on' : '')} title={E.modoExtra(S, o.id, d) === 'sigue' ? 'Esta extra sigue con lo del turno normal. Tocá para usarla en un trabajo aparte.' : 'Esta extra es para un trabajo aparte. Tocá para que siga con lo del turno normal.'} onClick={() => setExtra(o.id, d, ce, E.modoExtra(S, o.id, d) === 'sigue' ? 'aparte' : 'sigue')}>{E.modoExtra(S, o.id, d) === 'sigue' ? 'sigue' : 'aparte'}</button>
          {E.modoExtra(S, o.id, d) !== 'sigue' && <button className="mini" aria-label="Asignar tarea en extra" onClick={() => ui.modal({ k: 'pick', op: o.id, d, turno: 'extra' })}>+</button>}
        </div>
        {chips(o.id, d, 'extra')}
      </div> : !aus && <button className="addx" {...dnd(o.id, d, 'extra')} onClick={() => nuevaExtra(o.id, d)}>+ extra</button>}
    </td>;
  };
  const [plgP, togP] = usePlegados('prod-grupos');
  const base = S.tareas.filter(t => !V.D[t.id].parent && t.estado !== 'terminada' && (!fp || t.prioridad === fp) && (!fo || (fo === '_' ? !t.ops.length : t.ops.includes(fo))));
  const deClase = (k, tipo) => base.filter(t => t.tipo === tipo && claseT(t) === k)
    .sort(k === 'proximo' ? (a, b) => ((a.proximo || '9') < (b.proximo || '9') ? -1 : (a.proximo || '9') > (b.proximo || '9') ? 1 : 0)
      : (a, b) => PRI[a.prioridad] - PRI[b.prioridad] || ((a.inicio || '9') < (b.inicio || '9') ? -1 : 1));
  // 18/12: listas al estilo Excel, con las mismas tablas de Repuestos y Proyectos (filtros, orden y edición por columna): los repuestos en una tabla
  // y cada proyecto / caso de Post Venta / Taller en la suya, con los ensamblajes que contienen las piezas del grupo. Se usa en la vista por estado y por proceso.
  const tablasDe = (l, gk) => { if (!l.length) return <Vacio ic="buscar" chico t="No hay tareas pendientes con este filtro" />;
    const v = visEn(V, new Set(l.map(t => t.id)), null), nR = l.filter(t => t.tipo === 'rep').length;
    const rep = nR ? S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && v(t)).sort((a, b) => PRI[a.prioridad] - PRI[b.prioridad]) : [];
    const tls = new Set(S.proyectos.filter(p => p.tl).map(p => p.id)), gid = t => tls.has(t.proyId) ? 'tl' : t.proyId;   // 23/12: todo Taller en una sola tabla
    const prs = [...new Set(l.filter(t => t.tipo !== 'rep').map(gid))].map(id => { const p = id === 'tl' ? { nombre: 'Tareas de taller', tl: true } : S.proyectos.find(x => x.id === id), cl = p ? E.claseP(p) : 'proy';
      return { id, p, cl: CLASE_MAT[cl] ? cl : 'proy', n: l.filter(t => t.tipo !== 'rep' && gid(t) === id).length, roots: S.tareas.filter(t => t.tipo !== 'rep' && gid(t) === id && !t.parentId && v(t)) }; })
      .filter(x => x.roots.length).sort((a, b) => CLASE_MAT[a.cl][0] - CLASE_MAT[b.cl][0] || (a.p ? a.p.nombre : '').localeCompare(b.p ? b.p.nombre : ''));
    return <div className="prtabs">
      {rep.length > 0 && <div className="prtab"><h3>Repuestos <span className="cnt">{nR}</span></h3><TaskTable key={gk + '|rep'} roots={rep} tipo="rep" vis={v} universo={rep} /></div>}
      {prs.map(x => <div className="prtab" key={x.id}><h3><span className="matg-c">{CLASE_MAT[x.cl][1]}</span>{x.p ? x.p.nombre : 'Proyecto que ya no existe'} <span className="cnt">{x.n}</span></h3><TaskTable key={gk + '|' + x.id} roots={x.roots} tipo={x.id === 'tl' ? 'tl' : 'proy'} vis={v} /></div>)}
    </div>; };
  const porProc = <GruposProc hojas={base} vacio={<Vacio ic="buscar" chico t="No hay tareas pendientes con este filtro" />} render={(l, k) => tablasDe(l, 'proc|' + k)} />;
  const grupos = SECC.map(([k, l, c]) => { const n = deClase(k, 'rep').length + deClase(k, 'proy').length; if (!n && k !== 'pendiente') return null;
    return <GrupoEstado key={k} k={k} l={l} c={c} n={n} plg={plgP} tog={togP} nota={<>{k === 'proximo' && <span className="mut">salen solas al iniciarlas</span>}{k === 'pausa' && <span className="mut">empezadas que no se están haciendo ahora, pausadas o frenadas</span>}</>}>
      {tablasDe([...deClase(k, 'rep'), ...deClase(k, 'proy')], 'est|' + k)}</GrupoEstado>; });
  return <div className="view">
    <PushBanner />
    <section>
      <div className="sec-h">
        <div className="row"><h2>{vista === 'sem' ? `Del ${fDia(w0)} al ${fDia(days[6])}` : vista === 'cap' ? 'Carga de las próximas semanas' : 'Calendario de cargas'}</h2>
          <div className="seg"><button className={vista === 'sem' ? 'on' : ''} onClick={() => setVista('sem')}>Semana</button><button className={vista === 'cap' ? 'on' : ''} onClick={() => setVista('cap')}>6 semanas</button><button className={vista === 'cal' ? 'on' : ''} onClick={() => setVista('cal')}>Calendario</button></div></div>
        <div className="row">
          {vista !== 'cal' && <><button className="btn" onClick={() => setW0(E.addDays(w0, -7))} aria-label="Semana anterior" title="Semana anterior">«</button>
          {vista === 'sem' && <button className="btn" onClick={() => setW0(E.addDays(w0, -1))} aria-label="Día anterior" title="Día anterior">‹</button>}
          <button className={'btn' + (w0 === ayer ? ' pri-b' : '')} title="Volver a la vista de siempre: ayer es el primer día" onClick={() => setW0(ayer)}>Hoy</button>
          {vista === 'sem' && <input type="date" value={w0} title="Ir a una fecha" aria-label="Ir a una fecha" onChange={e => e.target.value && setW0(e.target.value)} />}
          {vista === 'sem' && <button className="btn" onClick={() => setW0(E.addDays(w0, 1))} aria-label="Día siguiente" title="Día siguiente">›</button>}
          <button className="btn" onClick={() => setW0(E.addDays(w0, 7))} aria-label="Semana siguiente" title="Semana siguiente">»</button></>}
          <button className="btn" onClick={() => ui.modal({ k: 'hoy' })}>Parte del día</button>
          <button className="btn" title="Hojas para imprimir (o PDF) y Excel con lo que tiene que hacer cada operario entre dos fechas: para dejar cuando no estás" onClick={() => ui.modal({ k: 'planeq' })}>Exportar planificación</button>
          <button className="btn" title="Adelanta las tareas pendientes de todos para cerrar los huecos libres" onClick={() => juntar(up, ui, null)}>Juntar tareas</button>
          <label className="chk cadena" title="Cuando una tarea se finaliza antes de lo planificado (desde Operarios, la tabla o el editor), las pendientes que venían pegadas detrás en el mismo operario se adelantan solas. Si había un hueco a propósito o una tarea fijada a mano 📌, ahí se corta."><input type="checkbox" checked={S.cfg.adelantarCola !== false} onChange={e => up(s => ({ ...s, cfg: { ...s.cfg, adelantarCola: e.target.checked } }))} /> Si una tarea termina antes, adelantar las que vienen detrás</label>
          <button className="btn" title="Corre desde ahora lo que quedó atrasado según el avance real. Queda marcado en el cartel para dar el OK." onClick={() => { let n = 0; up(s => { const r = E.reprogramar(s); n = r.n; return r.n ? r.S : s; }); ui.toast(n ? `${n} ${n === 1 ? 'tarea reprogramada' : 'tareas reprogramadas'} desde ahora. Revisalas en el cartel.` : 'No hay tareas atrasadas.'); }}>Reprogramar atrasadas</button>
        </div>
      </div>
      <div className="kpis">
        <Kpi l="Carga de la semana" v={capSem ? Math.round(loadSem / capSem * 100) + '%' : '—'} s={`${fN(loadSem)} de ${fN(capSem)} h`} onClick={() => setAl(al === 'carga' ? null : 'carga')} on={al === 'carga'} />
        <Kpi l="Celdas sobrecargadas" v={rojas} tone={rojas ? 'bad' : ''} onClick={() => setAl(al === 'rojas' ? null : 'rojas')} on={al === 'rojas'} />
        <Kpi l="Empujes sin OK" v={S.tareas.filter(t => t.empuje && !E.deTerminado(S, t)).length} tone={S.tareas.some(t => t.empuje && !E.deTerminado(S, t)) ? 'warn' : ''} onClick={() => setAl(al === 'empujes' ? null : 'empujes')} on={al === 'empujes'} />
        <Kpi l="Entregas en riesgo" v={rs.length} tone={rs.length ? 'bad' : ''} s={rs[0] ? `${rs[0].txt}: +${rs[0].dias} d` : ''} onClick={() => setAl(al === 'riesgo' ? null : 'riesgo')} on={al === 'riesgo'} />
        {(() => { const fr = S.tareas.filter(t => E.estaFrenada(t) && !E.deTerminado(S, t) && !V.D[t.id].parent); return <Kpi l="Tareas frenadas" v={fr.length} tone={fr.length ? 'warn' : ''} s={fr.length ? `${fN(fr.reduce((a, t) => a + (Number(t.hh) || 0), 0))} HH paradas` : ''} onClick={() => setAl(al === 'frenadas' ? null : 'frenadas')} on={al === 'frenadas'} />; })()}
        <Kpi l="Tareas atrasadas" v={atr} tone={atr ? 'warn' : ''} s={atr ? 'debían haber empezado o terminado' : ''} onClick={() => setAl(al === 'atraso' ? null : 'atraso')} on={al === 'atraso'} />
        {(() => { const ab = E.abiertasRevisar(S, nowR), n = ab.filter(x => x.cerrar).length; return <Kpi l="Tareas por revisar" v={n} tone={n ? 'bad' : ''} s={n ? 'abiertas que deberían estar cerradas' : `${ab.length} abiertas, ninguna de más`} onClick={() => ui.modal({ k: 'abiertas' })} />; })()}
        {(() => { const L = lotesAbiertos(S, V); return <Kpi l="Lotes planificados" v={L.length} tone={L.length ? 'warn' : ''} s={L.length ? `${L.reduce((a, g) => a + g.ab.length, 0)} piezas por cerrar` : 'ninguno abierto'} onClick={() => ui.modal({ k: 'lotes' })} />; })()}
      </div>
      {al && <Alertas tipo={al} days={days} ops={ops} wk={wk} cerrar={() => setAl(null)} />}
      {vista === 'sem' ? <>
      <CalPagina cab={<thead><tr><th className="stk">Operario</th>{days.map(d => { const f = E.feriadoDe(S, d), jr = redDe(S, d); return <th key={d} className={(d === hoy ? 'hoy ' : '') + (E.isWork(S, d) ? '' : 'off')}>{fDia(d)}{f && <small>{f.nombre}</small>}{jr && <small title={jr.nombre + redTit(jr)}>½ {E.txtRed(jr)}</small>}</th>; })}</tr></thead>}>
        <tbody>{ops.map(o => <tr key={o.id}>
          <th className="stk"><button className="oplink" onClick={() => ui.modal({ k: 'op', id: o.id })}><Av o={o} i={S.operarios.indexOf(o)} sm />{o.nombre}</button>
            <button className="jbtn" title={`Adelanta las tareas pendientes de ${o.nombre} para cerrar los huecos libres`} onClick={() => juntar(up, ui, o.id, o.nombre)}>juntar</button>
            <small>{fN(wk[o.id].l)}/{fN(wk[o.id].c)} h</small><Bar v={wk[o.id].c ? wk[o.id].l / wk[o.id].c * 100 : 0} color={wk[o.id].l > wk[o.id].c + .01 ? 'var(--bad)' : undefined} /></th>
          {days.map(d => cell(o, d))}</tr>)}</tbody>
      </CalPagina>
      <p className="legend"><i className="lg g" />con lugar <i className="lg y" />completo <i className="lg r" />sobrecargado {LG_HUE} (tocalo para llenarlo) · N turno normal · E horas extra (sigue: continúa lo del turno normal ese día; aparte: otro trabajo) · arrastrá una tarea para moverla de día o de operario · si la pasás de extra a normal (o al revés) en el mismo operario, lo anterior queda y sigue desde ese día; también con el + de la celda</p>
      </> : vista === 'cap' ? <Capacidad w0={w0 === ayer ? hoy : w0} irA={d => { setW0(d); setVista('sem'); }} /> : <CalGeneral />}
    </section>
    <MaterialCard />
    {(() => { const repA = new Set(S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && V.D[t.id].estado !== 'terminada').map(t => t.id)), proyA = new Set(S.proyectos.filter(x => !x.terminado).map(x => x.id));
      return <PendProc donde={'en lo abierto (repuestos, proyectos, post venta y taller)' + (fp || fo ? ' · con los filtros de abajo' : '')} ts={S.tareas.filter(t => (t.tipo === 'rep' ? repA.has(V.rootOf(t).id) : proyA.has(t.proyId)) && (!fp || t.prioridad === fp) && (!fo || (fo === '_' ? !t.ops.length : t.ops.includes(fo))))} />; })()}
    <section>
      <div className="sec-h"><h2>{vp === 'proceso' ? 'Tareas por proceso' : 'Tareas por estado'}</h2>
        <div className="row">
          <VistaSel v={vp} set={setVp} />
          <select id="f-pri" value={fp} onChange={e => setFp(e.target.value)} aria-label="Prioridad"><option value="">Toda prioridad</option><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select>
          <select id="f-op" value={fo} onChange={e => setFo(e.target.value)} aria-label="Operario"><option value="">Todos los operarios</option><option value="_">Sin asignar</option>{ops.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
        </div></div>
      {vp === 'proceso' ? porProc : grupos}
    </section>
  </div>;
}

/* ================= TABLA DE TAREAS ================= */
function EdIn({ value, onCommit, type = 'text', className = '', ...rest }) {
  const base = value == null ? '' : value; const [v, setV] = useState(base); const fresh = useRef(false); const cur = useRef(base); cur.current = base;
  useEffect(() => { setV(base); }, [base]);
  return <input className={'ci ' + className} type={type} value={v} data-sucio={String(v) !== String(base) ? '1' : undefined} onChange={e => setV(e.target.value)} onBlur={() => { if (String(v) !== String(base)) { onCommit(v); setTimeout(() => setV(cur.current), 0); } }}
    onFocus={e => { if (type !== 'datetime-local') { fresh.current = true; e.target.select(); } }} onMouseUp={e => { if (fresh.current) { e.preventDefault(); fresh.current = false; } }}
    onKeyDown={e => { fresh.current = false; if (e.key === 'Enter') e.currentTarget.blur(); }} {...rest} />;
}
function OpsCell({ t }) {
  const { S, up } = useApp(); const [pos, setPos] = useState(null);
  useEffect(() => { if (!pos) return; const h = e => { if (!e.target.closest('.opspop') && !e.target.closest('.opsbtn')) setPos(null); }; const c = () => setPos(null);
    window.addEventListener('mousedown', h); window.addEventListener('scroll', c, true); return () => { window.removeEventListener('mousedown', h); window.removeEventListener('scroll', c, true); }; }, [pos]);
  const tog = o => up(s => { const cur = s.tareas.find(x => x.id === t.id); if (!cur) return s; if (cur.ops.includes(o)) return cur.ops.length === 1 ? E.unassign(s, t.id, o) : E.patchTask(s, t.id, { ops: cur.ops.filter(x => x !== o) }, true); return E.assignTo(s, t.id, o, null, cur.turno); });
  return <>
    <button className={'ci opsbtn' + (t.ops.length ? '' : ' mut')} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); setPos(pos ? null : { x: Math.min(r.left, window.innerWidth - 190), y: r.bottom + 2 }); }}>{t.ops.length ? t.ops.map(o => opName(S, o)).join(', ') : 'Sin asignar'}</button>
    {pos && <div className="opspop" style={{ left: pos.x, top: pos.y }}>{opsAZ(S).filter(o => o.activo || t.ops.includes(o.id)).map(o => <label key={o.id}><input type="checkbox" checked={t.ops.includes(o.id)} onChange={() => tog(o.id)} /> {o.nombre}</label>)}</div>}
  </>;
}
/* ================= Filtros tipo Excel en las tablas (Repuestos, Proyectos, Post Venta y Taller) =================
   Cada tabla tiene su juego de filtros y orden, que se recuerda en esta PC. Las tablas de la misma sección
   (por ejemplo, los grupos de Repuestos o Pendientes y Finalizadas de un proyecto) comparten los mismos filtros. */
const VACIO = '(vacías)';
const casoDe = (S, t) => { const p = S.proyectos.find(x => x.id === t.proyId); return p && !p.general ? p.nombre : ''; };   // caso viejo de Taller (23/12): dato y filtro de la lista única
const FSTORE = {}, FLIS = new Set();
const leerF = k => { if (!FSTORE[k]) { let v = null; try { v = JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { } FSTORE[k] = v && v.f ? v : { f: {}, s: null }; } return FSTORE[k]; };
function useFiltros(k) {
  const [, f] = useState(0);
  useEffect(() => { const l = () => f(x => x + 1); FLIS.add(l); return () => FLIS.delete(l); }, []);
  const set = fn => { FSTORE[k] = fn(leerF(k)); try { localStorage.setItem(k, JSON.stringify(FSTORE[k])); } catch (e) { } FLIS.forEach(l => l()); };
  return [leerF(k), set];
}
const FILTRABLES = new Set(['orden', 'cliente', 'venta', 'nombre', 'caso', 'cant', 'restan', 'prioridad', 'estado', 'operacion', 'ops', 'turno', 'inicio', 'fin', 'real', 'avance']);
const TURNOS = { normal: 'Normal', extra: 'Extra', ambos: 'Normal + extra' };
// Valores de una fila para el filtro (texto que se ve en la lista). Operarios devuelve uno por operario.
const valF = (S, V, k, t) => { const r = V.D[t.id] || {}; const rt = V.rootOf(t) || t;
  switch (k) {
    case 'orden': return [rt.orden || VACIO];
    case 'cliente': return [rt.cliente || VACIO];
    case 'venta': return [rt.fechaVenta ? fFecha(rt.fechaVenta) : VACIO];
    case 'nombre': return [t.nombre || VACIO];
    case 'caso': return [casoDe(S, t) || VACIO];
    case 'cant': return [t.cant === '' || t.cant == null ? VACIO : String(t.cant)];
    case 'restan': return [String(restanVis(t))];
    case 'prioridad': return [t.prioridad || VACIO];
    case 'estado': return [esTerc(t) ? 'tercerizada' : sinF(t) ? 'finalizada, sin fecha' : estTxt(r.parent ? r.estado : estDe(t))];
    case 'operacion': return [r.parent ? VACIO : t.operacionId ? operName(S, t.operacionId) : VACIO];
    case 'ops': { const l = r.parent ? (r.ops || []) : t.ops; return l.length ? l.map(o => opName(S, o)) : ['Sin asignar']; }
    case 'turno': return [r.parent ? VACIO : TURNOS[t.turno] || t.turno || VACIO];
    case 'inicio': return [r.inicio ? fD(r.inicio.slice(0, 10)) : VACIO];
    case 'fin': return [r.fin ? fD(r.fin.slice(0, 10)) : VACIO];
    case 'real': return [r.hhReal > 0 ? fN(r.hhReal) : VACIO];
    case 'avance': return [Math.round(r.avance || 0) + ' %'];
    default: return [VACIO];
  } };
// Valor para ordenar (números como números y fechas por fecha)
const ordV = (S, V, k, t) => { const r = V.D[t.id] || {};
  switch (k) {
    case 'cant': return Number(t.cant) || 0;
    case 'restan': return restanVis(t);
    case 'real': return r.hhReal || 0;
    case 'avance': return r.avance || 0;
    case 'prioridad': return PRI[t.prioridad] ?? 9;
    case 'venta': return (V.rootOf(t) || t).fechaVenta || null;
    case 'inicio': return r.inicio || null;
    case 'fin': return r.fin || null;
    default: { const v = valF(S, V, k, t)[0]; return v === VACIO ? null : v; }
  } };
// Comparar dos valores como en Excel (30/12): alfabético sin distinguir mayúsculas ni acentos, «Ov 4725-2» antes que «Ov 4725-10», y las vacías siempre al final
const COLA = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });
const cmpOrd = (a, b, d) => a === b ? 0 : a === null ? 1 : b === null ? -1 : d * (typeof a === 'number' && typeof b === 'number' ? a - b : COLA.compare(a, b));
// Elegir una columna para ordenar: la anterior queda como segundo criterio (Fecha de Venta y después Cliente = por cliente y, dentro de cada uno, por fecha)
const ponOrden = (p, k, d) => { const s = p.s; return { ...p, s: d ? { k, d, ...(s && s.k !== k ? { k2: s.k, d2: s.d } : s && s.k2 ? { k2: s.k2, d2: s.d2 } : {}) } : s && s.k2 && s.k2 !== k ? { k: s.k2, d: s.d2 } : null }; };
// Orden de la lista de valores: números y fechas en orden natural, "(vacías)" al final
const cmpVal = k => (a, b) => { if (a === VACIO) return 1; if (b === VACIO) return -1;
  if (k === 'inicio' || k === 'fin' || k === 'venta') { const d = x => x.split('/').reverse().join(''); return d(a) < d(b) ? -1 : 1; }
  const na = parseFloat(String(a).replace(',', '.')), nb = parseFloat(String(b).replace(',', '.'));
  if (!isNaN(na) && !isNaN(nb) && /^[\d.,\s%]+$/.test(a + b)) return na - nb;
  return String(a).localeCompare(String(b), 'es', { numeric: true }); };

function FiltroPop({ titulo, k, valores, elegidos, orden, pos, onOk, onOrden, onClose }) {
  const [q, setQ] = useState(''); const [m, setM] = useState(() => new Set(elegidos || valores.map(v => v.v)));
  const ref = useRef(null);
  useEffect(() => { const h = e => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest('.fbtn')) onClose(); };
    const esc = e => { if (e.key === 'Escape') onClose(); };
    const sc = e => { if (!ref.current || !ref.current.contains(e.target)) onClose(); };   // si se mueve la tabla o la página, se cierra (como en Excel)
    window.addEventListener('mousedown', h); window.addEventListener('keydown', esc); window.addEventListener('scroll', sc, true); return () => { window.removeEventListener('mousedown', h); window.removeEventListener('keydown', esc); window.removeEventListener('scroll', sc, true); }; }, []);
  const ql = q.trim().toLowerCase(); const vis = valores.filter(v => !ql || v.v.toLowerCase().includes(ql));
  const todosVis = vis.length > 0 && vis.every(v => m.has(v.v));
  const togTodos = () => setM(p => { const n = new Set(p); vis.forEach(v => todosVis ? n.delete(v.v) : n.add(v.v)); return n; });
  const tog = v => setM(p => { const n = new Set(p); n.has(v) ? n.delete(v) : n.add(v); return n; });
  // Como en Excel: si hay texto en el buscador, "Aceptar" deja solo lo que coincide y está tildado
  const aceptar = () => { const elig = (ql ? vis.filter(v => m.has(v.v)) : valores.filter(v => m.has(v.v))).map(v => v.v);
    onOk(elig.length === valores.length ? null : elig); };
  const az = k === 'cant' || k === 'restan' || k === 'real' || k === 'avance' ? ['Ordenar de menor a mayor', 'Ordenar de mayor a menor'] : k === 'inicio' || k === 'fin' || k === 'venta' ? ['Ordenar de más antigua a más nueva', 'Ordenar de más nueva a más antigua'] : k === 'prioridad' ? ['Ordenar de alta a baja', 'Ordenar de baja a alta'] : ['Ordenar de A a Z', 'Ordenar de Z a A'];
  const H = Math.min(450, window.innerHeight - 16), x = Math.max(8, Math.min(pos.x, window.innerWidth - 290)), y = Math.max(8, Math.min(pos.y, window.innerHeight - H - 8));   // que entre siempre en la pantalla
  return createPortal(<div className="fpop" ref={ref} style={{ left: x, top: y, maxHeight: H }} role="dialog" aria-label={'Filtro de ' + titulo}>
    <div className="fpop-t">{titulo}</div>
    <button className={'fpop-o' + (orden === 1 ? ' on' : '')} onClick={() => onOrden(orden === 1 ? 0 : 1)}>↑ {az[0]}</button>
    <button className={'fpop-o' + (orden === -1 ? ' on' : '')} onClick={() => onOrden(orden === -1 ? 0 : -1)}>↓ {az[1]}</button>
    <hr />
    <input type="search" autoFocus placeholder="Buscar…" value={q} onChange={e => setQ(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); aceptar(); } }} />
    <div className="fpop-l">
      <label className="fpop-all"><input type="checkbox" checked={todosVis} onChange={togTodos} /> {ql ? '(Seleccionar todos los resultados)' : '(Seleccionar todo)'}</label>
      {vis.map(v => <label key={v.v} title={v.v}><input type="checkbox" checked={m.has(v.v)} onChange={() => tog(v.v)} /><span className={v.v === VACIO ? 'mut' : ''}>{v.v}</span><small>{v.n}</small></label>)}
      {vis.length === 0 && <p className="mut">Nada coincide con "{q}"</p>}
    </div>
    <div className="fpop-b">
      <button className="btn sm" disabled={!elegidos} onClick={() => onOk(null)}>Borrar filtro</button><span className="sp" />
      <button className="btn sm" onClick={onClose}>Cancelar</button>
      <button className="btn sm pri-b" disabled={m.size === 0 || (ql && !vis.some(v => m.has(v.v)))} onClick={aceptar}>Aceptar</button>
    </div>
  </div>, document.body);
}

/* Menú de acciones de una fila (botón ⋮ al principio de la fila): editar, próximo a realizar, agregar hijo, subir/bajar, duplicar y borrar */
function FilaMenu({ pos, items, onClose }) {
  const ref = useRef(null);
  useEffect(() => { const h = e => { if (ref.current && !ref.current.contains(e.target) && !e.target.closest('.fmenu-b')) onClose(); };
    const k = e => { if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const bs = [...ref.current.querySelectorAll('button:not(:disabled)')]; const i = bs.indexOf(document.activeElement); const n = bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length]; n && n.focus(); } };
    const sc = e => { if (!ref.current || !ref.current.contains(e.target)) onClose(); };
    window.addEventListener('mousedown', h); window.addEventListener('keydown', k); window.addEventListener('scroll', sc, true);
    const b = ref.current && ref.current.querySelector('button'); b && b.focus();
    return () => { window.removeEventListener('mousedown', h); window.removeEventListener('keydown', k); window.removeEventListener('scroll', sc, true); }; }, []);
  const H = items.length * 38 + 12, x = Math.max(8, Math.min(pos.x, window.innerWidth - 250)), y = pos.y + H > window.innerHeight - 8 ? Math.max(8, pos.top - H - 2) : pos.y;
  return createPortal(<div className="fmenu" ref={ref} role="menu" style={{ left: x, top: y }}>
    {items.map((it, i) => it === '-' ? <hr key={i} /> : <button key={i} role="menuitem" className={it.peligro ? 'danger' : it.on ? 'on' : ''} disabled={it.disabled} onClick={() => { if (!it.queda) onClose(); it.fn(); }}><span className="fmenu-i">{it.ic}</span>{it.txt}</button>)}
  </div>, document.body);
}

// Colores de los grupos de piezas que van juntas (distintos de los de las órdenes)
const GJ_PAL = ['#2F9E9E', '#C17D11', '#7A6FCB', '#D4589A', '#6A9F2E', '#C9A227'];
// Alineación (25/11): estas columnas a la izquierda; el resto de los datos centrados en la celda
const FIN_ST = { color: 'var(--ok)', fontWeight: 600 };   // la fecha de Fin se escribe en verde en las finalizadas (solo la letra, sin fondo)
const COL_IZQ = new Set(['orden', 'cliente', 'nombre', 'inicio', 'fin', 'ops']);
const colsDe = (tipo, S) => [...(tipo === 'rep' ? [['orden', 'OV/OC', 148], ['cliente', 'Cliente', 160], ['venta', 'Fecha de Venta', 168]] : []), ['nombre', tipo === 'tl' ? 'Tarea' : 'Pieza', 300], ...(tipo === 'tl' && S && S.proyectos.some(p => p.tl && !p.general) ? [['caso', 'Caso', 150]] : []), ['cant', 'Cant.', 66], ...(tipo === 'rep' ? [['restan', 'Restan', 84]] : []), ['prioridad', 'Prioridad', 108], ['estado', 'Estado', 118], ['operacion', 'Operación', 130], ['ops', 'Operarios', 150], ['turno', 'Turno', 92], ['hh', 'Duración', 132], ['inicio', 'Inicio', 190], ['fin', 'Fin', 190], ['real', 'HH real', 80], ['tot', 'Hijos plan / real', 160], ['avance', 'Avance %', 86]];
// Suma de los hijos de un padre (plan y real de todo lo que tiene adentro), sin el trabajo propio del padre
// ---- Restan (25/11): lo que falta fabricar de un repuesto (entregas parciales) ----
const conRest = t => E.conRestan(t);
const restanVis = t => t.estado === 'terminada' ? 0 : E.restanDe(t);
const cantTxt = t => E.conRestan(t) && t.estado !== 'terminada' ? `${E.restanDe(t)} de ${t.cant}` : t.cant;
// No resta nada: con horas hechas se finaliza ahora; sin horas, como finalizada sin día puntual (se entregó de otro lado)
const finRestan = (s, id) => { const x = s.tareas.find(y => y.id === id); if (!x || x.estado === 'terminada') return s; const h = E.llevado(s, x); return h > 0 ? E.finalizar(s, id, h, true) : E.setEstado(s, id, 'sinfecha'); };
function aplicarRestan(S, up, ui, id, v, op = {}) {
  const t = S.tareas.find(x => x.id === id); if (!t) return;
  let sep = 0; up(s => { const r = E.ponerRestan(s, id, v, op); sep = r.sep; return r.S; });
  const n = v === '' || v == null ? null : Number(String(v).replace(',', '.'));
  if (sep) ui.toast(`Entrega parcial: ${sep} ${sep === 1 ? 'unidad quedó finalizada' : 'unidades quedaron finalizadas'} con las horas hechas y ${n === 1 ? 'resta 1' : 'restan ' + n}. Podés deshacerlo arriba.`);
  if (n === 0 && t.estado !== 'terminada' && E.llevado(S, t) > 0) ui.modal({ k: 'fechaFin', ids: [id], sin: true });   // 8/12: con horas hechas pregunta cuándo se finalizó (Hoy / Otra fecha / Dejar sin fecha)
  else if (n === 0 && t.estado !== 'terminada') ui.confirmar({ titulo: '¿Pasarla a finalizada?', texto: `No resta nada por fabricar de "${t.nombre}". ${E.llevado(S, t) > 0 ? 'Se finaliza ahora con las horas que lleva.' : 'Queda como finalizada sin día puntual, sin horas.'} Podés deshacerlo arriba.`, si: 'Sí, finalizar', onSi: () => { let ns = null; up(s => { ns = finRestan(s, id); return ns; }); const falta = ns ? avisoPausa(ns, [id]) : ''; ui.toast('Finalizada' + (falta ? '. ' + falta : '')); } });
}
const hijosDe = (V, id) => (V.kids[id] || []).reduce((a, c) => { const x = V.SUB[c.id] || V.D[c.id]; return { hh: a.hh + (x.hh || 0), hhReal: a.hhReal + (x.hhReal || 0) }; }, { hh: 0, hhReal: 0 });
function TaskTable({ roots, tipo, vis, collapsed, toggle, orden, universo, conFin }) {
  const { S, V, up, ui, pm } = useApp(); const own = useSet();
  const col = collapsed || own[0], tog = toggle || own[1];
  const cols = colsDe(tipo, S), WK = 'produccionapp-cols5-' + tipo;
  const [W, setW] = useState(() => { const d = Object.fromEntries(cols.map(c => [c[0], c[2]])); try { return { ...d, ...JSON.parse(localStorage.getItem(WK) || '{}') }; } catch (e) { return d; } });
  useEffect(() => { try { localStorage.setItem(WK, JSON.stringify(W)); } catch (e) { } }, [W]);
  const resize = (e, k) => { e.preventDefault(); const x0 = e.clientX, w0 = W[k];
    const mv = ev => setW(p => ({ ...p, [k]: Math.max(44, w0 + ev.clientX - x0) })); const end = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', end); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', end); };
  // Filtros: uno por sección (Repuestos, Proyectos, Post Venta o Taller)
  const pr0 = tipo === 'proy' && roots[0] ? S.proyectos.find(p => p.id === roots[0].proyId) : null;
  const FK = 'produccionapp-filtros-' + (tipo === 'rep' || tipo === 'tl' ? tipo : pr0 && pr0.pv ? 'pv' : pr0 && pr0.tl ? 'tl' : 'proy');
  const [FL, setFL] = useFiltros(FK); const [fpop, setFpop] = useState(null); const [menu, setMenu] = useState(null);
  const activos = Object.keys(FL.f).filter(k => FL.f[k] && cols.some(c => c[0] === k));
  const pasa = (t, sin) => activos.every(k => k === sin || valF(S, V, k, t).some(v => FL.f[k].includes(v)));
  // Una fila se ve si cumple los filtros o si tiene adentro alguna pieza que los cumple (así no se pierde el árbol)
  const visCon = sin => { const memo = new Map(); const ok = t => { if (memo.has(t.id)) return memo.get(t.id); let r = !vis || vis(t);
      if (r && activos.some(k => k !== sin)) r = pasa(t, sin) || (V.kids[t.id] || []).some(ok); memo.set(t.id, r); return r; }; return ok; };
  const visF = activos.length ? visCon(null) : vis;
  const so = FL.s && cols.some(c => c[0] === FL.s.k) ? FL.s : null;
  const so2 = !!(so && so.k2 && cols.some(c => c[0] === so.k2));
  const ordenF = so ? l => (orden || (x => x))(l).map((t, i) => [t, ordV(S, V, so.k, t), i, so2 ? ordV(S, V, so.k2, t) : 0]).sort((a, b) => cmpOrd(a[1], b[1], so.d) || (so2 ? cmpOrd(a[3], b[3], so.d2) : 0) || a[2] - b[2]).map(x => x[0]) : orden;
  const rows = flatten(roots, V, col, visF, ordenF);
  const verIds = new Set(rows.map(r => r.t.id));
  // Lista de valores de una columna: lo que queda visible con los demás filtros (como en Excel).
  // En Repuestos, "universo" son todas las órdenes (de todos los grupos), porque los grupos comparten el filtro.
  const valoresDe = k => { const cnt = new Map(); flatten(universo || roots, V, new Set(), visCon(k)).forEach(({ t }) => valF(S, V, k, t).forEach(v => cnt.set(v, (cnt.get(v) || 0) + 1)));
    (FL.f[k] || []).forEach(v => { if (!cnt.has(v)) cnt.set(v, 0); });
    return [...cnt.keys()].sort(cmpVal(k)).map(v => ({ v, n: cnt.get(v) })); };
  const abrirF = (e, c) => { e.stopPropagation(); if (fpop && fpop.k === c[0]) { setFpop(null); return; } const r = e.currentTarget.closest('th').getBoundingClientRect(); setFpop({ k: c[0], titulo: c[1], x: r.left, y: r.bottom + 2 }); };
  const ponerF = (k, v) => setFL(p => ({ ...p, f: { ...p.f, [k]: v } }));
  const borrarTodo = () => setFL(() => ({ f: {}, s: null }));
  const [sel, setSel] = useState(() => new Set()); const togSel = id => setSel(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const vivos = [...sel].filter(id => V.byId[id]); const todos = rows.length > 0 && rows.every(r => sel.has(r.t.id));
  // con filtros activos, de un ensamblaje elegido solo se toman las piezas que se ven
  const hojasSel = () => { const set_ = new Set(); vivos.forEach(id => { if (V.D[id].parent) E.descendants(S, id).forEach(d => { if (!V.D[d].parent && (!activos.length || verIds.has(d))) set_.add(d); }); else set_.add(id); }); return S.tareas.filter(t => set_.has(t.id)).sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : 1).map(t => t.id); };
  const enBloque = (que, val) => { if (!val) return; const ids = hojasSel(); let n = 0;
    up(s => { let s2 = s;
      if (que === 'prioridad') { const all = new Set([...vivos, ...ids]); n = all.size; return { ...s2, tareas: s2.tareas.map(t => all.has(t.id) ? { ...t, prioridad: val } : t) }; }
      ids.forEach(id => { const t = s2.tareas.find(x => x.id === id); if (!t || t.estado === 'terminada') return; n++;
        if (que === 'op') s2 = E.darA(s2, id, val, E.primerLibre(s2, [val], t.turno || 'normal', t));
        else if (que === 'operacion') s2 = E.patchTask(s2, id, { operacionId: val, opAuto: false });
        else if (que === 'turno') s2 = E.patchTask(s2, id, { turno: val }, true); });
      return s2; });
    ui.toast(n ? `Cambiadas ${n} ${n === 1 ? 'tarea' : 'tareas'}` : 'Nada para cambiar: las seleccionadas están finalizadas'); };
  // Estado en bloque: sobre las piezas con trabajo propio de lo seleccionado (igual que operario, operación y turno).
  // "En proceso" no está: iniciar corta lo que ese operario tenga corriendo, así que se sigue haciendo de a una (Taller o fila).
  const estadoEnBloque = val => { if (!val) return;
    const cambia = t => !esTerc(t) && (val === 'proximo' ? !E.esProximo(t) && t.estado !== 'terminada' : val === 'pendiente' ? estDe(t) !== 'pendiente' : val === 'terminada' ? (t.estado !== 'terminada' || t.sinFecha) : !sinF(t));
    const ids = hojasSel().filter(id => { const t = S.tareas.find(x => x.id === id); return t && cambia(t); });
    if (!ids.length) { ui.toast('Nada para cambiar: las piezas elegidas ya están en ese estado (las tercerizadas se vuelven a planta desde su editor)'); return; }
    if (val === 'sinfecha') { ui.modal({ k: 'fechaFin', ids, sin: true }); return; }   // pregunta si se finalizó hoy u otra fecha
    const txt = val === 'pendiente' ? 'pendiente' : val === 'proximo' ? 'próximo a realizar' : val === 'terminada' ? 'finalizada' : 'finalizada, sin día puntual';
    const aplicar = () => { up(s => ids.reduce((a, id) => { const t = a.tareas.find(x => x.id === id); if (!t) return a;
        if (val === 'terminada' && t.estado === 'terminada') { const l = E.llevado(a, t); return E.finalizarYEncadenar(a, id, l > 0 ? l : t.hhReal).S; }   // era "sin día puntual": ahora con fin real
        return E.setEstado(a, id, val); }, s));
      ui.toast(`${ids.length} ${ids.length === 1 ? 'pieza pasó' : 'piezas pasaron'} a ${txt}. Podés deshacerlo arriba.`); };
    if (val === 'pendiente' || val === 'proximo') aplicar();
    else ui.confirmar({ titulo: `¿Pasar ${ids.length} ${ids.length === 1 ? 'pieza' : 'piezas'} a ${txt}?`, texto: 'Las horas reales quedan como están (o las que lleva el cronómetro). Podés deshacerlo arriba.', si: 'Sí, cambiar', onSi: aplicar }); };
  // Post Venta (04/12): marcar o desmarcar "Pieza para despachar" en bloque, sobre las piezas con trabajo propio de lo seleccionado (finalizadas incluidas)
  const despEnBloque = val => { if (!val) return; const dv = val === 'si';
    const ids = hojasSel().filter(id => { const t = S.tareas.find(x => x.id === id); return t && E.seDespacha(t) !== dv; });
    if (!ids.length) { ui.toast(dv ? 'Las piezas elegidas ya se despachan' : 'Las piezas elegidas ya son subproductos (no se despachan)'); return; }
    up(s => ({ ...s, tareas: s.tareas.map(t => ids.includes(t.id) ? { ...t, despachar: dv } : t) }));
    ui.toast(`${ids.length} ${ids.length === 1 ? 'pieza' : 'piezas'}: ${dv ? 'para despachar' : 'subproducto, no se despacha'}. Podés deshacerlo arriba.`); };
  const borrarSel = () => { const ids = vivos; up(s => ids.reduce((a, id) => a.tareas.some(t => t.id === id) ? E.delTask(a, id) : a, s)); setSel(new Set()); ui.toast(`Borradas ${ids.length}. Podés deshacerlo arriba.`); };
  const set = (t, patch, mover) => up(s => E.patchTask(s, t.id, patch, !!mover));
  const mover = (t, dir) => { const sib = orden(S.tareas.filter(x => x.parentId === t.parentId && x.tipo === t.tipo && x.proyId === t.proyId)); const i = sib.findIndex(x => x.id === t.id), j = i + dir;
    if (j < 0 || j >= sib.length) return; const l = sib.slice(); [l[i], l[j]] = [l[j], l[i]]; const pos = {}; l.forEach((x, k) => { pos[x.id] = (k + 1) * 10; });
    up(s => ({ ...s, tareas: s.tareas.map(x => pos[x.id] !== undefined && x.pos !== pos[x.id] ? { ...x, pos: pos[x.id] } : x) })); };
  const setEstado = (t, e) => e === 'sinfecha' && !esTerc(t) ? ui.modal({ k: 'fechaFin', ids: [t.id], sin: true }) : e === 'terminada' && (t.estado !== 'terminada' || t.sinFecha) ? cerrarTarea(up, ui, t.id) : e === 'en proceso' && t.estado !== 'en proceso' ? iniciarConAviso(S, up, ui, t.id) : up(s => E.setEstado(s, t.id, e));
  const setFin = (t, v) => { if (!t.inicio || !v) return; const h = E.workBetween(S, t.inicio, v, t.turno, t.ops) * Math.max(1, t.ops.length); if (h > 0) set(t, { hh: Math.round(h * 100) / 100 }, true); else ui.toast('El fin tiene que caer en horario de trabajo, después del inicio'); };
  const num = v => Math.max(0, Number(String(v).replace(',', '.')) || 0);
  const nav = e => { const k = e.key, el = e.target, td = el.closest('td'); if (!td || e.altKey || e.ctrlKey || e.metaKey) return;
    const tr = td.parentElement, rid = tr.dataset.id, chk = el.classList && el.classList.contains('selc');
    // Selección como en Excel: Mayús+Espacio marca la fila; en la casilla de la primera columna alcanza con Espacio; Mayús+↑/↓ va sumando filas
    if (k === ' ' && rid && (e.shiftKey || chk || el === td)) { e.preventDefault(); togSel(rid); return; }
    if (chk && (k === 'ArrowRight' || k === 'Enter' || k === 'F2')) { const n = td.querySelector('input.ci:not(.selc):not(:disabled)'); if (n) { e.preventDefault(); n.focus(); try { n.select(); } catch (err) { } } return; }
    if (e.shiftKey && rid && (k === 'ArrowDown' || k === 'ArrowUp')) { const o = (k === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling); const oid = o && o.dataset.id; setSel(p => { const n = new Set(p); n.add(rid); if (oid) n.add(oid); return n; }); }
    if (k === 'ArrowLeft' && td.cellIndex === 0 && !chk && el.tagName === 'INPUT' && el.selectionStart === 0) { const c = td.querySelector('input.selc'); if (c) { e.preventDefault(); c.focus(); return; } }
    const enter = k === 'Enter' && (el.tagName === 'INPUT' || el === td) && !chk; if (!k.startsWith('Arrow') && !enter) return;
    const ir = c => { if (!c) return false; const f = (chk && c.cellIndex === 0 && c.querySelector('input.selc')) || c.querySelector('input.ci:not(:disabled),select.ci,button.opsbtn') || c; f.focus(); if (f.tagName === 'INPUT' && f.type !== 'datetime-local') { try { f.select(); } catch (err) { } }
      const w = c.closest('.xlw'), h = w.querySelector('thead'), p = c.parentElement.firstElementChild, cr = c.getBoundingClientRect(), wr = w.getBoundingClientRect();
      if (c !== p && cr.left < wr.left + p.offsetWidth) w.scrollLeft -= wr.left + p.offsetWidth - cr.left; if (cr.top < wr.top + h.offsetHeight) w.scrollTop -= wr.top + h.offsetHeight - cr.top; return true; };
    if (enter || k === 'ArrowUp' || k === 'ArrowDown') { e.preventDefault(); const r = k === 'ArrowUp' ? td.parentElement.previousElementSibling : td.parentElement.nextElementSibling; if (r && r.children[td.cellIndex]) ir(r.children[td.cellIndex]); else if (enter && el !== td) ir(td); return; }
    if (el.tagName === 'INPUT' && el.type === 'text') { const a = el.selectionStart, b = el.selectionEnd, n = el.value.length, todo = a === 0 && b === n; if (k === 'ArrowLeft' && !todo && !(a === 0 && b === 0)) return; if (k === 'ArrowRight' && !todo && !(a === n && b === n)) return; }
    e.preventDefault(); ir(k === 'ArrowLeft' ? td.previousElementSibling : td.nextElementSibling); };
  const marcas = (t, hasKids, r) => { const esp = !r.parent && espera(S, V, t); const late = !t.parentId && t.entrega && r.estado !== 'terminada' && r.fin && r.fin.slice(0, 10) > t.entrega; // Símbolos (✓, !, ✂, ⏭, 📌, ⏸ …) pegados a la izquierda, antes del contenido; los textos largos (entrega, tercerizada…) quedan después (3/12)
    const izq = <>
    {r.estado === 'terminada' && !esTerc(t) && <span className={'mk ok' + (r.sin0 ? ' w0' : '')} title={r.sin0 ? aviso0(r) : t.finReal ? 'Finalizada el ' + fDT(t.finReal) : 'Finalizada'}>✓</span>}
    {sinF(t) && !esTerc(t) && <span className="mk warn" title={SINF_TXT}>!</span>}
    {t.corte && <span className="mk" title="Corte de material: parte de la misma pieza (suma sus horas)">✂</span>}
    {!r.parent && E.esProximo(t) && <span className="mk prox" title="Próximo a realizar">⏭</span>}
    {t.manual && r.estado !== 'terminada' && <button className="mk pin" title="Fecha fijada a mano: no se corre por etapas. Tocá para soltarla." onClick={() => set(t, { manual: false }, true)}>📌</button>}
    {E.estaFrenada(t) && <button className="mk warn" title={`Frenada · ${txtFreno(t)}${t.frenada.nota ? ' · ' + t.frenada.nota : ''}. Tocá para retomarla.`} onClick={() => ui.modal({ k: 'retomar', id: t.id })}>⏸</button>}
    {t.empuje && <span className="mk warn" title={`Empujada: estaba para ${fDT(t.empuje)}. Dale el OK en Producción.`}>↦</span>}
    {!r.ok && !r.parent && <button className="mk bad" title={`Faltan ${fN(r.falta)} h extra por habilitar en el calendario. Tocá para habilitarlas.`} onClick={() => ui.modal({ k: 'extras', ids: [t.id] })}>!h</button>}
    {esp && <span className="mk" title={`Espera a "${esp.nombre}"${esp.fin ? ', que termina ' + fDT(esp.fin) : ', que todavía no está programada'}. Por eso no se adelanta.`}>⧖</span>}</>;
    const der = <>
    {t.sva && <span className="mk sva" title="Tarea sin valor agregado (orden, limpieza…): suma horas de Taller, no entra a Tiempos y Costos ni pide material">sin valor agregado</span>}
    {t.entParcial && <span className="mk" title="Parte de este repuesto que ya se entregó: se separó al bajar Restan, con las horas que llevaba">entrega parcial</span>}
    {esTerc(t) && <span className="mk terc" title={tercTxt(t) + (t.tercNota ? ' · ' + t.tercNota : '')}>↗ Tercerizada{t.tercFecha ? ' · vuelve ' + fD(t.tercFecha) : ''}</span>}
    {late && <span className="mk bad" title={`Se pasa ${E.diffDays(t.entrega, r.fin.slice(0, 10))} días de la entrega del ${fD(t.entrega)}`}>+{E.diffDays(t.entrega, r.fin.slice(0, 10))}d</span>}
    {!late && !t.parentId && t.entrega && r.estado !== 'terminada' && <span className="mk" title={`Entrega comprometida: ${fD(t.entrega)}`}>{fD(t.entrega)}</span>}</>;
    return { izq, der }; };
  const accionesDe = (t, r) => { const prox = E.esProximo(t);
    return [
      { ic: '✎', txt: 'Editar todos los datos', fn: () => ui.modal({ k: 'task', id: t.id }) },
      ...(!r.parent && E.esPend(t) ? [{ ic: '⏭', txt: prox ? 'Quitar de Próximo a realizar' : 'Marcar como Próximo a realizar', on: prox, fn: () => { up(s => E.setProximo(s, t.id, !prox)); ui.toast(!prox ? 'Marcada como Próximo a realizar' : 'Quitada de Próximo a realizar'); } }] : []),
      { ic: '＋', txt: 'Agregar hijo', fn: () => ui.modal({ k: 'task', draft: { ...E.blankTask(t.tipo, t.proyId), parentId: t.id, prioridad: t.prioridad } }) },
      { ic: '⧉', txt: 'Duplicar', fn: () => { up(s => E.dupTask(s, t.id)); ui.toast('Duplicada'); } },
      ...(t.tipo === 'rep' && !t.parentId && E.recetaDe(S, t.nombre) ? [{ ic: '☰', txt: t.receta ? 'Receta: sumar piezas que falten' : (V.kids[t.id] || []).length ? 'Vincular a su receta' : 'Desglosar según su receta', fn: () => vincularRec(S, up, ui, t, pm) }] : []),
      ...(E.puedeCorte(S, t) ? [{ ic: '⚙', txt: 'Nuevo proceso', fn: () => ui.modal({ k: 'proceso', id: t.id }) }] : []),
      ...(E.puedePartirOps(S, t) ? [{ ic: '⑂', txt: 'Partir entre operarios', fn: () => ui.modal({ k: 'partirOps', id: t.id }) }] : []),
      ...(t.nombre && !E.esGrupo(S, t) ? [{ ic: '▦', txt: 'Ficha de material', fn: () => ui.ficha({ key: E.claveCod(t.nombre.replace(/\s*\(parte \d+\)\s*$/i, '')), nombre: t.nombre }) }] : []),
      ...(orden && !so ? ['-', { ic: '▲', txt: 'Subir (orden manual)', queda: true, fn: () => mover(t, -1) }, { ic: '▼', txt: 'Bajar (orden manual)', queda: true, fn: () => mover(t, 1) }] : []),
      '-',
      { ic: '✕', txt: 'Borrar', peligro: true, fn: () => ui.confirmar({ titulo: '¿Borrar esta tarea?', texto: `Se borra "${t.nombre || '(sin nombre)'}"${(V.kids[t.id] || []).length ? ' con todo lo que tiene adentro' : ''}. Podés deshacerlo arriba.`, si: 'Sí, borrar', peligro: true, onSi: () => { up(s => E.delTask(s, t.id)); ui.toast('Borrada. Podés deshacerlo arriba.'); } }) }]; };
  const abrirMenu = (e, t) => { e.stopPropagation(); if (menu && menu.id === t.id) { setMenu(null); return; } const b = e.currentTarget.getBoundingClientRect(); setMenu({ id: t.id, x: b.left, y: b.bottom + 2, top: b.top }); };
  // Piezas que van juntas (25/11): cada padre de primer nivel con lo que tiene adentro (hijas o partes) es un grupo,
  // con una barra de color a la izquierda que une sus filas y un fondo suave del mismo color; las partes dicen "parte 2 de 3".
  const GJ = {}; { let gi = -1, cur = null; rows.forEach(({ t, depth, hasKids }, i) => { if (depth === 0) cur = hasKids ? ++gi : null; if (cur === null) return;
    const sig = rows[i + 1]; GJ[t.id] = { c: GJ_PAL[cur % GJ_PAL.length], ini: depth === 0, fin: !sig || sig.depth === 0 }; }); }
  /* Iguales a la vista (30/12): la misma pieza pendiente en otras OV/OC lleva una etiqueta del mismo color. Al pasar el cursor se marcan todas; al tocarla quedan solo esas. */
  const IG = tipo === 'rep' ? E.igualesRep(S) : {};
  const marcarIg = (k, on) => document.querySelectorAll('tr[data-ig]').forEach(x => x.classList.toggle('ig-on', on && x.dataset.ig === k));
  const marcaIgual = t => { const g = IG[t.id]; if (!g) return null; const solo = !!FL.f.nombre && FL.f.nombre.length === g.nombres.length && g.nombres.every(n => FL.f.nombre.includes(n));
    return <button className={'igt' + (solo ? ' on' : '')} title={`La misma pieza en ${g.n} OV/OC: ${g.ordenes.join(', ')}. Faltan ${fN(g.u)} u. en total. ${solo ? 'Tocá para volver a ver todo.' : 'Tocá para ver solo estas.'}`} aria-label={`Misma pieza en ${g.n} OV/OC`} onMouseEnter={() => marcarIg(g.k, true)} onMouseLeave={() => marcarIg(g.k, false)} onClick={() => { marcarIg(g.k, false); ponerF('nombre', solo ? null : g.nombres); setTimeout(() => { const f = document.querySelector(`tr[data-id="${t.id}"]`); f && f.scrollIntoView({ block: 'center' }); }, 60); }}>= {g.n}</button>; };
  const marcaJunta = t => { if (t.parte && t.parentId) { const ps = E.ordenarPartes(V.kids[t.parentId] || []).filter(x => x.parte); const i = ps.findIndex(x => x.id === t.id);
      return ps.length > 1 && i >= 0 ? <span className={'tjun' + (t.procNom ? ' tjun-n' : '')} title={`${t.procNom ? t.procNom + ' · ' + operName(S, t.operacionId) + '. ' : ''}Parte ${i + 1} de ${ps.length} de la misma pieza: se suman para las horas, el promedio y el costo`}>{t.procNom ? <><b>{t.procNom}</b> {i + 1}/{ps.length}</> : <>{t.corte ? '✂ ' : ''}parte {i + 1} de {ps.length}</>}</span> : null; }
    if (t.partes) { const n = (V.kids[t.id] || []).filter(x => x.parte).length; if (!n) return null;
      // Si ya se hizo alguna parte y ninguna de las que faltan está corriendo, el padre está en pausa: dice cuál lo deja así (30/11)
      const pa = E.partesAbiertas(S, t.id), ab = pa ? pa.abiertas : [], hecha = (V.kids[t.id] || []).some(x => x.parte && x.estado === 'terminada'), nomP = x => x.procNom || (x.nombre.match(/\(([^()]+)\)\s*$/) || [, x.nombre])[1];
      const pausa = hecha && ab.length > 0 && !ab.some(x => E.corriendo(x));
      if ((V.kids[t.id] || []).some(x => !x.parte)) return <span className="tjun tjun-p" title="Ensamblaje con procesos propios (por ejemplo soldadura o armado del conjunto): suma sus piezas más estos procesos">{n === 1 ? '1 proceso propio' : n + ' procesos propios'}</span>;   // 02/12
      return <span className={'tjun tjun-p' + (pausa ? ' warn' : '')} title={pausa ? `En pausa: falta finalizar ${ab.map(x => x.nombre).join(', ')}` : 'Pieza partida (por una pausa, un cambio de turno o el corte de material): suma sus partes'}>partida en {n}{pausa ? ` · en pausa: falta ${ab.map(nomP).join(', ')}` : ''}</span>; }
    if (t.procNom) return <span className="tjun tjun-n" title={t.procNom + ' · ' + operName(S, t.operacionId)}><b>{t.procNom}</b></span>;
    return null; };
  // Flechas de la pieza original a sus partes (26/11): al partirse (pausa, frenada, cambio de turno o corte de material)
  // una línea baja desde la pieza original y una flecha llega a cada parte; la última cierra la línea.
  const conector = (t, depth, hasKids) => {
    const ini = t.partes && hasKids && !col.has(t.id) ? <i className="tcon-ini" style={{ left: depth * 14 + 8 }} aria-hidden="true" /> : null;
    // 03/12: también llega la flecha a las hijas reales de un ensamblaje con procesos propios (no solo a sus partes); si la hija tiene su propio ▾, la flecha es corta
    const p = t.parentId && V.byId[t.parentId], fl = p && p.partes && depth >= 1;
    const ult = fl && !rows.some((x, i) => i > rows.findIndex(y => y.t.id === t.id) && x.t.parentId === p.id);
    return <>{ini}{fl && <i className={'tcon' + (ult ? ' ult' : '')} style={{ left: (depth - 1) * 14 + 8, width: hasKids ? 10 : 22 }} aria-hidden="true"><b /></i>}</>; };
  const cell = (k, t, depth, hasKids, r) => {
    switch (k) {
      case 'orden': return !t.parentId ? <EdIn value={t.orden} placeholder="OV-0000" onCommit={v => set(t, { orden: v.trim() })} /> : null;
      case 'cliente': return !t.parentId ? <EdIn value={t.cliente} onCommit={v => set(t, { cliente: v.trim() })} /> : null;
      case 'venta': return !t.parentId ? <EdIn type="date" title="Fecha de venta (columna Fecha de la planilla)" value={t.fechaVenta || ''} onCommit={v => set(t, { fechaVenta: v || '' })} /> : null;
      case 'nombre': return <div className="tname" style={{ paddingLeft: depth * 14 }}>{conector(t, depth, hasKids)}{hasKids ? <button className="tog" onClick={() => tog(t.id)} aria-label="Desplegar">{col.has(t.id) ? '▸' : '▾'}</button> : <span className="tog" />}<EdIn value={t.nombre} placeholder="(sin nombre)" onCommit={v => set(t, { nombre: v, ...(r.parent ? {} : E.autoCompletar(S, { ...t, nombre: v }, false)) })} />{marcaIgual(t)}{marcaJunta(t)}</div>;
      case 'caso': return <span className="ro" title={casoDe(S, t)}>{casoDe(S, t) || '—'}</span>;
      case 'cant': return <EdIn className="num" type="number" min="0" value={t.cant} onCommit={v => conRest(t) ? aplicarRestan(S, up, ui, t.id, t.restan, { cant: num(v) }) : set(t, { cant: num(v) })} />;
      case 'restan': return r.parent ? <span className="ro num mut" title="Lo que resta se carga en cada pieza hija">—</span> : r.estado === 'terminada' ? <span className="ro num mut" title="Finalizada: no resta nada">0</span> : <EdIn className={'num' + (conRest(t) ? ' rest' : '')} type="number" min="0" value={conRest(t) ? t.restan : ''} placeholder={String(Number(t.cant) || 0)} title="Lo que falta fabricar (entregas parciales). Vacío = toda la cantidad." onCommit={v => aplicarRestan(S, up, ui, t.id, v)} />;
      case 'prioridad': return <select className={'ci p-' + t.prioridad} value={t.prioridad} onChange={e => set(t, { prioridad: e.target.value })} aria-label="Prioridad"><option>alta</option><option>media</option><option>baja</option></select>;
      case 'estado': return r.parent ? <span className={'est e-' + r.estado.replace(' ', '') + (r.estado === 'terminada' && r.sin0 ? ' w0' : '')} title={r.estado === 'terminada' && r.sin0 ? aviso0(r) : undefined}>{estTxt(r.estado)}{r.estado === 'terminada' && r.sin0 ? ' ⚠' : ''}</span> : esTerc(t) ? <span className="est e-terc" title={tercTxt(t) + (t.tercNota ? ' · ' + t.tercNota : '')}>↗ tercerizada</span> : <select className={'ci est e-' + estDe(t).replace(' ', '')} value={sinF(t) ? 'sinfecha' : estDe(t)} onChange={e => setEstado(t, e.target.value)} aria-label="Estado"><option>pendiente</option><option value="proximo">próximo a realizar</option><option>en proceso</option><option value="terminada">finalizada</option><option value="sinfecha">finalizada, sin fecha</option></select>;
      case 'operacion': return r.parent ? null : <select className={'ci' + (t.opAuto ? ' auto' : '')} title={t.opAuto ? 'Asignada automáticamente por el código o por las veces anteriores' : undefined} value={t.operacionId} onChange={e => set(t, { operacionId: e.target.value, opAuto: false })} aria-label="Operación"><option value="">—</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>;
      case 'ops': return r.parent ? <span className="ro">{r.ops.map(o => opName(S, o)).join(', ')}</span> : <OpsCell t={t} />;
      case 'turno': return r.parent ? null : <select className="ci" value={t.turno} onChange={e => { const v = e.target.value; if ((E.llevado(S, t) > 0 || Number(t.avance) > 0) && t.estado !== 'terminada') { up(s => E.pasarTurno(s, t.id, v)); ui.toast(`Lo hecho quedó en ${t.turno === 'extra' ? 'horas extra' : 'turno normal'}; lo que falta sigue en ${v === 'extra' ? 'horas extra' : 'turno normal'}`); } else set(t, { turno: v }, true); }} aria-label="Turno"><option value="normal">Normal</option><option value="extra">Extra</option><option value="ambos">Normal + extra</option></select>;
      case 'hh': return r.parent ? <><span className="ro num">{fN(r.hh)}</span><ProcHH S={S} t={t} /></> : <div className="hhc"><EdIn className="num" type="number" min="0" step="0.5" value={t.hh} onCommit={v => set(t, { hh: num(v) }, true)} /><CalcBtn className="tcalc" cant={E.unidadesDe(t)} titulo={t.nombre + ' · duración'} onUse={v => set(t, { hh: Math.round(v * 100) / 100 }, true)} />{t.ops.length > 1 && <small title="Duración en calendario: horas-hombre dividido la cantidad de operarios">÷{t.ops.length} = {fN(r.durCal)}</small>}</div>;
      case 'inicio': return r.parent ? <span className="ro">{fDT(r.inicio)}</span> : <EdIn type="datetime-local" value={t.inicio || ''} onCommit={v => { set(t, { inicio: v || null }, true); const p = v ? E.pisadasDe(S, { ...t, inicio: v }) : []; if (p.length) ui.toast(`Ojo: ${opName(S, p[0].op)} está ocupado con "${p[0].tarea.nombre}" hasta ${fDT(p[0].fin)}. Abrí la tarea para que empiece cuando se libere.`); }} />;
      case 'fin': { if (r.parent) return <span className="ro" style={conFin ? FIN_ST : undefined}>{fDT(r.fin)}</span>;
        if (sinF(t) && !esTerc(t)) return <button type="button" className="lnk sm" title="Finalizada sin día ni hora puntual. Tocá para ponerle fecha (por defecto, hoy)." onClick={() => ui.modal({ k: 'fechaFin', ids: [t.id] })}>sin fecha · poner</button>;
        const fr = t.estado === 'terminada' && !esTerc(t) ? finDe(S, V, t) : null;   // finalizada: el Fin es el día real en que se cerró
        if (fr) return <EdIn type="datetime-local" style={conFin ? FIN_ST : undefined} value={fr.slice(0, 16)} onCommit={v => { if (v) set(t, { finReal: v, realFin: !!(t.inicio && t.inicio < v) }, true); }} />;
        return <EdIn type="datetime-local" value={r.fin || ''} disabled={!t.inicio} onCommit={v => setFin(t, v)} />; }
      case 'real': { if (r.parent) return <span className="ro num">{r.hhReal > 0 ? fN(r.hhReal) : '—'}</span>; const dif = r.hhReal > 0 ? r.hhReal - (r.estado === 'terminada' ? r.hh : r.hh * r.avance / 100) : 0; return <div className="hhc"><EdIn className={'num ' + (dif > 0.05 ? 'c-bad' : dif < -0.05 ? 'c-ok' : '')} type="number" min="0" step="0.5" value={t.hhReal || ''} placeholder="—" onCommit={v => set(t, { hhReal: num(v) })} /><CalcBtn className="tcalc" cant={E.unidadesDe(t)} titulo={t.nombre + ' · horas reales'} onUse={v => set(t, { hhReal: Math.round(v * 100) / 100 })} /></div>; }
      case 'tot': { if (!hasKids) return null; const hj = hijosDe(V, t.id);   // padres: suma de sus hijos (el tiempo propio del padre queda en Duración y HH real)
        return <span className="ro num tot" title={`Suma de sus hijos: ${fN(hj.hh)} HH planificadas · ${hj.hhReal > 0 ? fN(hj.hhReal) : '0'} HH reales`}><b>{fN(hj.hh)}</b> / {hj.hhReal > 0 ? fN(hj.hhReal) : '—'}</span>; }
      case 'avance': return r.parent ? <span className="ro num">{Math.round(r.avance)}</span> : <EdIn className="num" type="number" min="0" max="100" step="5" value={Math.round(r.avance)} disabled={t.estado === 'terminada'} onCommit={v => { const a = Math.min(100, num(v)); if (a >= 100) { cerrarTarea(up, ui, t.id, undefined, false, 'Finalizada: pasó a la lista de finalizadas'); return; } set(t, { avance: a, estado: a > 0 && E.esPend(t) ? 'en proceso' : t.estado }); }} />;
      default: return null;
    }
  };
  return <>{vivos.length > 0 && <div className="bulk"><b>{vivos.length} {vivos.length === 1 ? 'seleccionada' : 'seleccionadas'}</b>
      <select value="" onChange={e => enBloque('op', e.target.value)} aria-label="Asignar operario"><option value="">Dar a operario…</option>{opsAZ(S).filter(o => o.activo).map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
      <button className="btn sm" title="Mirar el calendario de los operarios (días y horas libres) antes de asignar" onClick={() => ui.modal({ k: 'calop' })}>📅 Calendario</button>
      <select value="" onChange={e => enBloque('operacion', e.target.value)} aria-label="Operación"><option value="">Operación…</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
      <select value="" onChange={e => enBloque('prioridad', e.target.value)} aria-label="Prioridad"><option value="">Prioridad…</option><option>alta</option><option>media</option><option>baja</option></select>
      <select value="" onChange={e => enBloque('turno', e.target.value)} aria-label="Turno"><option value="">Turno…</option><option value="normal">Normal</option><option value="extra">Extra</option><option value="ambos">Normal + extra</option></select>
      <select value="" onChange={e => estadoEnBloque(e.target.value)} aria-label="Estado"><option value="">Estado…</option><option value="pendiente">Pendiente</option><option value="proximo">Próximo a realizar</option><option value="terminada">Finalizada</option><option value="sinfecha">Finalizada, sin día puntual</option></select>
      {pr0 && pr0.pv && <select value="" onChange={e => despEnBloque(e.target.value)} aria-label="Despacho" title="Marcar o desmarcar «Pieza para despachar» en las piezas elegidas"><option value="">Despacho…</option><option value="si">Pieza para despachar</option><option value="no">Subproducto (no se despacha)</option></select>}
      <button className="btn sm pri-b" onClick={() => { const ids = vivos.filter(id => !V.D[id].parent); if (!ids.length) { ui.toast('Elegí piezas con trabajo propio (no ensamblajes generales)'); return; } ui.modal({ k: 'lote', ids }); }}>✎ Editar en lote</button>
      <button className="btn sm" title="Finalizar juntas las piezas elegidas (iguales o de la misma familia, aunque estén en padres distintos) y repartir las horas reales entre ellas" onClick={() => { const ids = hojasSel().filter(id => { const t = S.tareas.find(x => x.id === id); return t && (t.estado !== 'terminada' || t.sinFecha) && !esTerc(t); }); if (!ids.length) { ui.toast('Nada para cerrar: las piezas elegidas ya están finalizadas o tercerizadas'); return; } ui.modal({ k: 'cierreLote', ids }); }}>✔ Cerrar en lote</button>
      <button className="btn sm terc-b" title="Las piezas elegidas las hace un proveedor: quedan finalizadas y tercerizadas" onClick={() => { const ids = vivos.filter(i => !V.D[i].parent && V.D[i].estado !== 'terminada'); if (!ids.length) { ui.toast('Elegí piezas sin finalizar y sin piezas hijas'); return; } ui.modal({ k: 'tercerizar', ids }); }}>↗ Tercerizar</button>
      <span className="sp" /><button className="btn sm danger" onClick={() => ui.confirmar({ titulo: '¿Borrar las tareas seleccionadas?', texto: `Se borran ${vivos.length} tarea${vivos.length === 1 ? '' : 's'}. Podés deshacerlo arriba.`, si: 'Sí, borrar', peligro: true, onSi: borrarSel })}>Borrar</button><button className="btn sm" onClick={() => setSel(new Set())}>Quitar selección</button></div>}
    {(activos.length > 0 || so) && <div className="fbar"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12l-4.6 5.4V13l-2.8 1.4V8.4z" /></svg>
      {activos.map(k => { const c = cols.find(x => x[0] === k); const l = FL.f[k]; return <span key={k} className="fchip"><b>{c[1]}:</b> {l.length <= 2 ? l.join(', ') : `${l.slice(0, 2).join(', ')} y ${l.length - 2} más`}<button title="Quitar este filtro" aria-label={'Quitar filtro de ' + c[1]} onClick={() => ponerF(k, null)}>✕</button></span>; })}
      {so && <span className="fchip"><b>Orden:</b> {cols.find(x => x[0] === so.k)[1]} {so.d === 1 ? '↑' : '↓'}{so2 && <> · después {cols.find(x => x[0] === so.k2)[1]} {so.d2 === 1 ? '↑' : '↓'}</>}<button title="Volver al orden normal" aria-label="Quitar orden" onClick={() => setFL(p => ({ ...p, s: null }))}>✕</button></span>}
      <span className="mut">{rows.length} {rows.length === 1 ? 'fila' : 'filas'} a la vista</span><span className="sp" />
      <button className="btn sm" onClick={borrarTodo}>Borrar filtros y orden</button></div>}
    {menu && V.byId[menu.id] && <FilaMenu pos={menu} items={accionesDe(V.byId[menu.id], V.D[menu.id])} onClose={() => setMenu(null)} />}
    {fpop && <FiltroPop key={fpop.k} k={fpop.k} titulo={fpop.titulo} pos={fpop} valores={valoresDe(fpop.k)} elegidos={FL.f[fpop.k] || null} orden={so && so.k === fpop.k ? so.d : 0}
      onOk={v => { ponerF(fpop.k, v); setFpop(null); }} onOrden={d => { setFL(p => ponOrden(p, fpop.k, d)); setFpop(null); }} onClose={() => setFpop(null)} />}
    <div className="scroll xlw"><table className="tt xl" onKeyDown={nav} style={{ width: cols.reduce((a, c) => a + W[c[0]], 0) }}>
    <colgroup>{cols.map(c => <col key={c[0]} style={{ width: W[c[0]] }} />)}</colgroup>
    <thead><tr>{cols.map((c, i) => <th key={c[0]} className={COL_IZQ.has(c[0]) ? undefined : 'cc'}>{i === 0 && <input type="checkbox" className="selc" aria-label="Seleccionar todas" checked={todos} onChange={() => setSel(todos ? new Set() : new Set(rows.map(r => r.t.id)))} />}{FILTRABLES.has(c[0]) ? <button className={'thord' + (so && so.k === c[0] ? ' on' : '')} title={'Ordenar por ' + c[1] + (so && so.k === c[0] ? (so.d === 1 ? ' al revés' : ': quitar el orden') : '')} onClick={() => setFL(p => ponOrden(p, c[0], p.s && p.s.k === c[0] ? (p.s.d === 1 ? -1 : 0) : 1))}>{c[1]}</button> : <span>{c[1]}</span>}{FILTRABLES.has(c[0]) && <button className={'fbtn' + (FL.f[c[0]] ? ' on' : '') + (so && so.k === c[0] ? ' ord' : '')} title={FL.f[c[0]] ? `Filtrado: ${FL.f[c[0]].length} ${FL.f[c[0]].length === 1 ? 'valor' : 'valores'}. Tocá para cambiarlo.` : 'Filtrar u ordenar esta columna'} aria-label={'Filtrar ' + c[1]} onClick={e => abrirF(e, c)}>{so && so.k === c[0] ? (so.d === 1 ? '↑' : '↓') : ''}{FL.f[c[0]] ? <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3h12l-4.6 5.4V13l-2.8 1.4V8.4z" /></svg> : '▾'}</button>}<i className="rz" title="Arrastrá para ajustar el ancho. Doble clic para volver al ancho original." onPointerDown={e => resize(e, c[0])} onDoubleClick={() => setW(p => ({ ...p, [c[0]]: c[2] }))} /></th>)}</tr></thead>
    <tbody>
      {rows.length === 0 && <tr><td colSpan={cols.length} className="mut pad">{activos.length ? <>Ninguna tarea cumple los filtros. <button className="lnk sm" onClick={borrarTodo}>Borrar filtros</button></> : 'No hay tareas para mostrar. Cargá una a mano o importá una planilla.'}</td></tr>}
      {rows.map(({ t, depth, hasKids }) => { const r = V.D[t.id]; const oc = tipo === 'rep' && !t.parentId ? E.chipOf(S, V, t).color : null;
        const gj = GJ[t.id];
        return <tr key={t.id} data-id={t.id} data-ig={IG[t.id] ? IG[t.id].k : undefined} style={gj || IG[t.id] ? { ...(gj ? { '--gc': gj.c } : {}), ...(IG[t.id] ? { '--ig': IG[t.id].color } : {}) } : undefined} className={(hasKids ? 'par ' : '') + (r.parent ? 'grp ' : hasKids ? 'trab ' : '') + (gj ? 'gj ' + (gj.ini ? 'gj-i ' : '') + (gj.fin ? 'gj-f ' : '') : '') + (r.estado === 'terminada' ? 'done ' : '') + (esTerc(t) ? 'terc ' : '') + (sel.has(t.id) ? 'selr' : '')}>{cols.map((c, i) => <td key={c[0]} tabIndex={-1} className={COL_IZQ.has(c[0]) ? undefined : 'cc'} style={i === 0 && oc && !gj ? { boxShadow: `inset 3px 0 ${oc}` } : undefined}>{i === 0 ? <div className="c0"><input type="checkbox" className="selc" aria-label="Seleccionar" checked={sel.has(t.id)} onChange={() => togSel(t.id)} /><button className={'fmenu-b' + (menu && menu.id === t.id ? ' on' : '')} title="Acciones: editar, próximo a realizar, agregar hijo, duplicar, borrar…" aria-label="Acciones de la fila" aria-haspopup="menu" onClick={e => abrirMenu(e, t)}>⋮</button>{marcas(t, hasKids, r).izq}{cell(c[0], t, depth, hasKids, r)}{marcas(t, hasKids, r).der}</div> : cell(c[0], t, depth, hasKids, r)}</td>)}</tr>; })}
    </tbody></table></div></>;
}

function OrdChart({ ord, mes }) {
  const { S, V } = useApp(); const [f, setF] = useState(''); const [tabla, setTabla] = useState(false); const [hov, setHov] = useState(null);
  const [y, m] = mes.split('-').map(Number);
  const ms = [5, 4, 3, 2, 1, 0].map(i => { const d = new Date(y, m - 1 - i, 1); return `${d.getFullYear()}-${E.pad(d.getMonth() + 1)}`; });
  const data = ms.map(k => ({ k, c: 0, t: 0 }));
  Object.entries(ord).forEach(([o, rs]) => { const oc = /^\s*OC/i.test(o); if (f && (f === 'OC') !== oc) return;
    const cre = rs.map(r => r.creada || (r.inicio || '').slice(0, 10)).filter(Boolean).sort()[0]; const dc = cre && data.find(d => cre.startsWith(d.k)); if (dc) dc.c++;
    if (rs.every(r => V.D[r.id].estado === 'terminada')) { const fin = rs.flatMap(r => [r.id, ...E.descendants(S, r.id)]).map(id => V.byId[id].finReal || V.D[id].fin).filter(Boolean).sort().pop(); const dt = fin && data.find(d => fin.startsWith(d.k)); if (dt) dt.t++; } });
  const top = Math.max(4, Math.ceil(Math.max(...data.map(d => Math.max(d.c, d.t))) / 2) * 2), H = 150;
  const lab = k => `${E.MESES[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`;
  return <div className="chart">
    <div className="sec-h"><h3>Órdenes cargadas y finalizadas por mes</h3>
      <div className="row"><div className="seg">{[['', 'Todas'], ['OV', 'OV'], ['OC', 'OC']].map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}</div>
        <button className="btn sm" onClick={() => setTabla(!tabla)}>{tabla ? 'Ver gráfico' : 'Ver tabla'}</button></div></div>
    <div className="lgd"><span><i style={{ background: 'var(--s1)' }} />Cargadas</span><span><i style={{ background: 'var(--s2)' }} />Finalizadas</span></div>
    {tabla ? <div className="scroll"><table className="tt"><thead><tr><th>Mes</th><th className="num">Cargadas</th><th className="num">Finalizadas</th><th className="num">Diferencia</th></tr></thead>
      <tbody>{data.map(d => <tr key={d.k}><td>{lab(d.k)}</td><td className="num">{d.c}</td><td className="num">{d.t}</td><td className="num">{d.c - d.t > 0 ? '+' : ''}{d.c - d.t}</td></tr>)}</tbody></table></div>
      : <div className="bc"><div className="bc-y" style={{ height: H }}>{[top, top / 2, 0].map(v => <span key={v} style={{ bottom: v / top * H }}>{v}</span>)}</div>
        <div className="bc-main"><div className="bc-plot" style={{ height: H }}>
          {[top, top / 2].map(v => <i key={v} className="bc-grid" style={{ bottom: v / top * H }} />)}
          {data.map(d => <div key={d.k} className={'bc-g' + (hov === d.k ? ' on' : '')} onMouseEnter={() => setHov(d.k)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(d.k)} onBlur={() => setHov(null)} tabIndex="0" aria-label={`${lab(d.k)}: ${d.c} cargadas, ${d.t} finalizadas`}>
            <div className="bc-b" style={{ height: d.c / top * H, background: 'var(--s1)' }}><b>{d.c}</b></div>
            <div className="bc-b" style={{ height: d.t / top * H, background: 'var(--s2)' }}><b>{d.t}</b></div>
            {hov === d.k && <div className="bc-tip"><b>{lab(d.k)}</b><span><i style={{ background: 'var(--s1)' }} />Cargadas <em>{d.c}</em></span><span><i style={{ background: 'var(--s2)' }} />Finalizadas <em>{d.t}</em></span><span className="mut">{d.c - d.t > 0 ? `Quedaron ${d.c - d.t} sin cerrar` : d.c - d.t < 0 ? `Se cerraron ${d.t - d.c} más de las que entraron` : 'Entraron y salieron las mismas'}</span></div>}
          </div>)}</div>
          <div className="bc-x">{data.map(d => <span key={d.k} className={d.k === mes ? 'cur' : ''}>{lab(d.k)}</span>)}</div></div></div>}
  </div>;
}
/* ================= REPUESTOS ================= */
function Repuestos() {
  const { S, V, ui } = useApp(); useTopH();   // useTopH: el buscador fijo se pega debajo del encabezado
  const [mes, setMes] = useState(E.today().slice(0, 7)); const [f, setF] = useState({ e: '', c: '', o: '', p: '', q: '' });
  const [vp, setVp] = useVistaProc(); const [plg, togG, setPlg] = usePlegados('rep-grupos', { terminada: true });
  const roots = S.tareas.filter(t => t.tipo === 'rep' && !t.parentId); const nDob = useMemo(() => E.repetidosRep(S).dobles.length, [S.tareas]);
  const ord = {}; roots.forEach(r => { (ord[r.orden || 'S/N'] = ord[r.orden || 'S/N'] || []).push(r); });
  const C = { OV: { p: 0, e: 0, t: 0 }, OC: { p: 0, e: 0, t: 0 } };
  Object.entries(ord).forEach(([o, rs]) => { const c = C[/^\s*OC/i.test(o) ? 'OC' : 'OV'], es = rs.map(r => V.D[r.id].estado);
    if (es.every(e => e === 'terminada')) { const fin = rs.flatMap(r => [r.id, ...E.descendants(S, r.id)]).map(id => V.byId[id].finReal || V.D[id].fin).filter(Boolean).sort().pop(); if (fin && fin.startsWith(mes)) c.t++; }
    else if (es.every(e => e === 'pendiente' || e === 'proximo')) c.p++; else c.e++; });
  const mesTxt = `${E.MESES[Number(mes.slice(5)) - 1]} ${mes.slice(0, 4)}`;
  // Mismos números que la pestaña Estadísticas: HH reales de Repuestos del mes y horas disponibles (con ausencias y extras) hasta hoy
  const mm = useMemo(() => E.estadisticas(S, V), [S, V]).mes[mes] || {}, hh = mm.rep || 0, cap = mm.disp || 0;
  const match = (t, e = f.e) => (!e || (e === 'activas' ? t.estado !== 'terminada' || parteDePiezaAbierta(S, t) : e === 'proximo' ? E.esProximo(t) : e === 'pendiente' ? estDe(t) === 'pendiente' : t.estado === e)) && (!f.o || t.ops.includes(f.o)) && (!f.p || t.prioridad === f.p);
  const q = f.q.trim().toLowerCase();
  const vis = (t, e = f.e) => { const rt = V.rootOf(t); if (f.c && rt.cliente !== f.c) return false; if (q && !t.parentId && ![rt.orden, rt.cliente, rt.nombre, ...E.descendants(S, rt.id).map(i => V.byId[i].nombre)].join(' ').toLowerCase().includes(q)) return false; const ch = V.kids[t.id] || []; return ch.length ? ch.some(c => vis(c, e)) : match(t, e); };
  const clientes = [...new Set(roots.map(r => r.cliente).filter(Boolean))].sort();
  const sel = (k, opts, lab) => <select id={'rf-' + k} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} aria-label={lab}><option value="">{lab}</option>{opts.map(o => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select>;
  return <div className="view">
    <section>
      <div className="sec-h"><h2>Repuestos</h2><div className="row"><label className="mut" htmlFor="rep-mes">Mes</label><input id="rep-mes" type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></div></div>
      <div className="mcards">
        <div className="mcard"><span className="mt">Órdenes de venta · OV</span><div className="mpair"><div><b>{C.OV.p}</b><em>Pendientes</em></div><div className="m-acc"><b>{C.OV.e}</b><em>En proceso</em></div></div></div>
        <div className="mcard"><span className="mt">Órdenes de stock · OC</span><div className="mpair"><div><b>{C.OC.p}</b><em>Pendientes</em></div><div className="m-acc"><b>{C.OC.e}</b><em>En proceso</em></div></div></div>
        <div className="mcard"><span className="mt">Finalizadas en {mesTxt}</span><div className="mpair m-ok"><div><b>{C.OV.t}</b><em>OV</em></div><div><b>{C.OC.t}</b><em>OC</em></div></div></div>
        <div className="mcard"><span className="mt">Horas dedicadas a repuestos · {mesTxt}</span><div className="mpair"><div><b>{fN(hh)}<small> h</small></b><em>{cap ? `${Math.round(hh / cap * 100)}% de las ${fN(cap)} h disponibles${mes === E.today().slice(0, 7) ? ' hasta hoy' : ''}` : 'Sin horas disponibles en el mes'}</em></div></div>
          <span className="pbar big"><i style={{ width: Math.min(100, cap ? hh / cap * 100 : 0) + '%' }} /></span></div>
      </div>
      <OrdChart ord={ord} mes={mes} />
    </section>
    {(() => { const abr = roots.filter(r => V.D[r.id].estado !== 'terminada'), por = {};
      abr.forEach(r => { const k = String(r.orden || '').toUpperCase().replace(/[^A-Z0-9]/g, '') || '#' + r.id; (por[k] = por[k] || { orden: r.orden, ts: [] }).ts.push(r, ...E.descendants(S, r.id).map(id => V.byId[id]).filter(Boolean)); });
      const ordenes = Object.values(por).map(o => ({ ...o, ts: o.ts.filter(t => vis(t, '')) }));
      return <PendProc donde={'en las órdenes abiertas' + (f.c || f.o || f.p || q ? ' · con los filtros de abajo, sin el de estado' : '')} ts={ordenes.flatMap(o => o.ts)} ordenes={ordenes} />; })()}
    <section>
      <div className="busca-fija"><input id="rf-q" data-busca type="search" placeholder="Buscar OV, pieza o cliente" title="Atajo: Ctrl + B" aria-label="Buscar OV, pieza o cliente" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />{f.q && <button className="btn sm" onClick={() => setF({ ...f, q: '' })}>Limpiar</button>}<span className="mut kbdh">Ctrl + B</span></div>
      <div className="sec-h"><div className="row">
        {sel('e', [['activas', 'Sin las finalizadas'], ['pendiente', 'Pendiente'], ['proximo', 'Próximo a realizar'], ['en proceso', 'En proceso'], ['terminada', 'Finalizada']], 'Todo estado')}<button className="btn sm" onClick={() => { const todos = ['curso', 'pausa', 'proximo', 'pendiente', 'terminada'].every(k => plg[k]); const n = Object.fromEntries(['curso', 'pausa', 'proximo', 'pendiente', 'terminada'].map(k => [k, !todos])); setPlg(n); }}>{['curso', 'pausa', 'proximo', 'pendiente', 'terminada'].every(k => plg[k]) ? 'Abrir grupos' : 'Cerrar grupos'}</button>
        {sel('c', clientes.map(c => [c, c]), 'Todo cliente')}
        {sel('o', opsAZ(S).map(o => [o.id, o.nombre]), 'Todo operario')}
        {sel('p', [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']], 'Toda prioridad')}
      </div><div className="row">
        <button className="btn" onClick={() => ui.tab('tiempos')}>Historial de tiempos →</button>
        <VistaSel v={vp} set={setVp} /><button className="btn" onClick={() => ui.modal({ k: 'imp', mode: 'rep' })}>Importar .xlsx</button><button className="btn" onClick={() => ui.modal({ k: 'plan', alcance: 'rep' })}>Planificar repuestos</button><button className={'btn' + (nDob ? ' rptb' : '')} title={nDob ? `${nDob} ${nDob === 1 ? 'pieza cargada' : 'piezas cargadas'} más de una vez en la misma OV/OC` : 'Buscar repuestos cargados dos veces o pedidos en varias OV/OC'} onClick={() => ui.modal({ k: 'repetidos' })}>Buscar repetidos{nDob ? ` (${nDob})` : ''}</button>
        <button className="btn pri-b" onClick={() => ui.modal({ k: 'task', draft: E.blankTask('rep') })}>+ Repuesto</button>
      </div></div>
      {(() => { const corre = id => E.corriendo(V.byId[id]) || (V.kids[id] || []).some(c => corre(c.id));
            const prx = id => E.esProximo(V.byId[id]) || (V.kids[id] || []).some(c => prx(c.id));
            const grupo = r => { const e = V.D[r.id].estado; return e === 'terminada' ? 'terminada' : e === 'pendiente' || e === 'proximo' ? (prx(r.id) ? 'proximo' : 'pendiente') : corre(r.id) ? 'curso' : 'pausa'; };
            const G = [...SECC, ['terminada', 'Finalizadas', 'var(--ok)']];
            const ord_ = roots.slice().sort((a, b) => PRI[a.prioridad] - PRI[b.prioridad]);
            const out = G.map(([k, l, c]) => { if (vp === 'proceso' && k !== 'terminada') return k === 'curso' ? <TableroProc key="tab" roots={ord_.filter(r => grupo(r) !== 'terminada')} vis={vis} tabla={(rs, v) => <TaskTable roots={rs} tipo="rep" vis={v} universo={ord_} />} /> : null; const rs = ord_.filter(r => grupo(r) === k && vis(r)); if (!rs.length && k !== 'curso') return null;
              return <GrupoEstado key={k} k={k} l={l} c={c} n={rs.length} plg={plg} tog={togG} nota={<>{k === 'pausa' && <span className="mut">empezadas que no se están haciendo ahora</span>}{k === 'proximo' && <span className="mut">órdenes con piezas marcadas para hacer primero</span>}</>}>
                {rs.length ? <TaskTable roots={rs} tipo="rep" vis={vis} universo={ord_} conFin={k === 'terminada'} /> : <p className="mut pad">Ningún repuesto en curso en este momento.</p>}</GrupoEstado>; }); out.splice(Math.max(0, out.length - 1), 0, <PiezasSumadas key="sumadas" rep ts={roots} visQ={t => vis(t, '')} />); return out; })()}
    </section>
  </div>;
}

/* ================= PROYECTOS ================= */
const LETRA = ['D', 'L', 'M', 'M', 'J', 'V', 'S'];
const prefG = (k, d) => { try { const v = localStorage.getItem('produccionapp-gantt-' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
const guardaG = (k, v) => { try { localStorage.setItem('produccionapp-gantt-' + k, JSON.stringify(v)); } catch (e) { } };
function Gantt({ rows, entrega, color, collapsed, toggle, alto, todo, ts, pv }) {
  const { S, V, ui, up } = useApp(); useReloj(); const [arr, setArr] = useState(null); const t0 = E.today(), W = 28;   // useReloj (21/12): el tiempo de las tareas en proceso avanza solo
  const [fila, setFila] = useState(null);   // fila que se está arrastrando para cambiar el orden: { id, sobre, abajo }
  const pad = t => t.parentId || null, mismos = (a, b) => pad(a) === pad(b) && a.tipo === b.tipo && a.proyId === b.proyId;
  const hijosDe = (pid, t) => ordenProy(S)(S.tareas.filter(x => pad(x) === pid && x.tipo === t.tipo && x.proyId === t.proyId));
  const nomDe = id => id ? '«' + ((V.byId[id] || {}).nombre || '—') + '»' : 'el primer nivel';
  // Arrastrar ⠿: arriba/abajo de una fila = queda a su lado (en su mismo grupo); en el medio de una fila = pasa a ser hija de esa pieza
  const moverFila = (e, t) => { if (e.button !== undefined && e.button !== 0) return; e.preventDefault(); e.stopPropagation(); let dest = null; setFila({ id: t.id });
    const calc = ev => { const el = document.elementFromPoint(ev.clientX, ev.clientY), row = el && el.closest('.g-row[data-id]'); const o = row && V.byId[row.dataset.id]; if (!o || o.id === t.id) return null;
      const b = row.getBoundingClientRect(), f = (ev.clientY - b.top) / b.height; let zona = f < .3 ? 'antes' : f > .7 ? 'despues' : 'dentro', padre = zona === 'dentro' ? o.id : pad(o), primero = false;
      if (zona === 'despues' && (V.kids[o.id] || []).length && !collapsed.has(o.id)) { padre = o.id; primero = true; }   // debajo de un grupo abierto: pasa a ser su primera hija
      if (!E.puedeMoverA(S, t.id, padre)) return null;
      const l = hijosDe(padre, t).map(x => x.id).filter(x => x !== t.id);
      if (zona === 'dentro') l.push(t.id); else if (primero) l.unshift(t.id); else { let k = l.indexOf(o.id); if (k < 0) return null; if (zona === 'despues') k++; l.splice(k, 0, t.id); }
      const txt = zona === 'dentro' ? `Soltar dentro de ${nomDe(o.id)}` : padre === pad(t) ? `Soltar ${zona === 'antes' ? 'antes' : 'después'} de ${nomDe(o.id)}` : primero ? `Soltar como primera de ${nomDe(o.id)}` : `Soltar ${zona === 'antes' ? 'antes' : 'después'} de ${nomDe(o.id)} (pasa a ${nomDe(padre)})`;
      return { sobre: o.id, zona, padre, ids: l, o, txt }; };
    const mv = ev => { const bx = box.current; if (bx) { const r = bx.getBoundingClientRect(); if (ev.clientY < r.top + 36) bx.scrollTop -= 14; else if (ev.clientY > r.bottom - 36) bx.scrollTop += 14; }
      dest = calc(ev); setFila(dest ? { id: t.id, sobre: dest.sobre, zona: dest.zona, txt: dest.txt } : { id: t.id }); };
    const fin = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', fin); window.removeEventListener('pointercancel', fin); setFila(null); if (!dest) return;
      const d = dest, mismo = d.padre === pad(t);
      const hacer = () => { up(s => mismo ? E.ordenarHermanos(s, d.ids) : E.moverTarea(s, t.id, d.padre, d.ids));
        if (mismo) ui.toast('Fila movida. "Ordenar por etapa" (arriba) vuelve al orden automático.');
        else { ui.toast(`«${t.nombre}» pasó a ${d.padre ? 'estar dentro de ' : ''}${nomDe(d.padre)}. Podés deshacerlo.`); if (d.padre && collapsed.has(d.padre)) toggle(d.padre); } };
      const po = d.padre ? V.byId[d.padre] : null;   // pieza de primer nivel con horas propias que pasa a ser grupo: esas horas dejan de contar
      if (!mismo && po && !pad(po) && !(V.kids[po.id] || []).length && (Number(po.hh) > 0 || (po.ops || []).length)) ui.confirmar({ titulo: `¿Meter «${t.nombre}» dentro de «${po.nombre}»?`, texto: `«${po.nombre}» es una pieza de primer nivel con horas propias. Al tener piezas adentro pasa a ser un grupo y esas horas dejan de contar (un grupo de primer nivel solo suma las de sus hijas).`, si: 'Sí, mover', onSi: hacer });
      else hacer(); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', fin); window.addEventListener('pointercancel', fin); };
  // Grupo nuevo: una tarea "solo grupo" al final del primer nivel; después se arrastran piezas adentro (y el grupo mismo se puede meter en otro)
  const [ng, setNg] = useState(null);   // nombre del grupo nuevo que se está escribiendo (null = cerrado)
  const nuevoGrupo = () => { const base = (ts && ts[0]) || (rows[0] && rows[0].t); const n = ng; if (!base || !n || !n.trim()) return; setNg(null);
    const g = { ...E.blankTask(base.tipo, base.proyId, pv), nombre: n.trim(), agrupa: true, hh: 0, prioridad: base.prioridad };
    up(s => ({ ...s, tareas: [...s.tareas, g] })); ui.toast(`Grupo «${g.nombre}» creado al final de la lista. Arrastrá piezas adentro con ⠿ (soltalas en el medio de su fila).`);
    setTimeout(() => { const bx = box.current; if (bx) bx.scrollTop = bx.scrollHeight; }, 60); };
  // Ordena las filas de cada nivel por cuándo empiezan (lo que no tiene fecha queda al final, en el orden que tenía)
  const porFecha = () => { const lst = ts || rows.map(r => r.t); const g = {}; lst.forEach(t => { const k = (pad(t) || '') + '|' + t.tipo; (g[k] = g[k] || []).push(t); });
    const ini = t => { const r = V.SUB[t.id] || V.D[t.id]; return (r && r.inicio) || '9999'; }; const ord = ordenProy(S);
    let ids = []; Object.values(g).forEach(l => { ids = ids.concat(ord(l).map((t, i) => [t, i]).sort((a, b) => ini(a[0]) < ini(b[0]) ? -1 : ini(a[0]) > ini(b[0]) ? 1 : a[1] - b[1]).map(x => x[0].id)); });
    const grupos = {}; ids.forEach(id => { const t = V.byId[id]; const k = (pad(t) || '') + '|' + t.tipo; (grupos[k] = grupos[k] || []).push(id); });
    up(s => Object.values(grupos).reduce((a, l) => E.ordenarHermanos(a, l), s)); ui.toast('Filas ordenadas por fecha de inicio'); };
  const [lw, setLw] = useState(() => prefG('lw', 320)); const [mas, setMas] = useState(0);
  const [verPl, setVerPl] = useState(() => prefG('plan', false)); const cambiaPl = () => { const v = !verPl; setVerPl(v); guardaG('plan', v); };   // columna H M F + iniciales: escondida hasta que se pida
  const box = useRef(null); const [ancho, setAncho] = useState(1200); const yaCentrado = useRef(false);
  useEffect(() => { const el = box.current; if (!el || !window.ResizeObserver) return; const ro = new ResizeObserver(([e]) => setAncho(e.contentRect.width)); ro.observe(el); return () => ro.disconnect(); }, []);
  useEffect(() => { guardaG('lw', lw); }, [lw]);
  // 30/12: piezas en proceso que tiene adentro cada fila, en cualquier nivel (no alcanza con el estado del padre: también da "en proceso" con una terminada y otra pendiente)
  const enPr = t => t.estado === 'en proceso' && !t.tercerizada && !V.D[t.id].parent;
  const EP = {}; (ts || rows.map(r => r.t)).filter(enPr).forEach(t => { let p = t.parentId, g = 0; while (p && V.byId[p] && g++ < 50) { (EP[p] = EP[p] || []).push(t); p = V.byId[p].parentId; } });
  const epTxt = l => `En proceso adentro (${l.length}):\n` + l.slice(0, 12).map(t => `• ${t.nombre} · ${t.ops.map(o => opName(S, o)).join(', ') || 'sin operario'}`).join('\n') + (l.length > 12 ? `\n… y ${l.length - 12} más` : '');
  const epCont = rows.filter(r => collapsed.has(r.t.id)).flatMap(r => EP[r.t.id] || []);   // las escondidas en filas contraídas también dibujan su tramo
  const inis = [...rows.map(r => r.t), ...epCont].map(t => V.D[t.id].inicio).filter(Boolean).sort(), fins = [...rows.map(r => r.t), ...epCont].map(t => V.D[t.id].fin).filter(Boolean).sort();
  const a = E.monday([inis[0] && inis[0].slice(0, 10), t0].filter(Boolean).sort()[0]);
  const ult = [fins.length && fins[fins.length - 1].slice(0, 10), E.addDays(t0, 13), entrega, ...rows.filter(r => esTerc(r.t)).map(r => r.t.tercFecha)].filter(Boolean).sort().pop();   // incluye la fecha en que vuelven las tercerizadas
  let N = E.diffDays(a, ult) + 1; N = Math.ceil(N / 14) * 14;                                  // de a 2 semanas
  N = Math.max(N, Math.ceil(Math.max(0, ancho - lw) / W / 14) * 14) + mas * 14; N = Math.min(N, 1092);  // llena el ancho de la pantalla
  const days = Array.from({ length: N }, (_, i) => E.addDays(a, i));
  const x = dt => { const [d, m] = E.split(dt); const s = E.schedAt(S, d); return (E.diffDays(a, d) + Math.min(1, Math.max(0, (m - s.in) / (s.out - s.in)))) * W; };
  const bg = 'linear-gradient(90deg,' + days.map((d, i) => { const c = E.isWork(S, d) ? 'transparent' : 'var(--stripe)'; return `${c} ${i * W}px,${c} ${(i + 1) * W}px`; }).join(',') + ')';
  const semanas = 'repeating-linear-gradient(90deg, transparent 0, transparent ' + (7 * W - 1) + 'px, var(--line) ' + (7 * W - 1) + 'px, var(--line) ' + 7 * W + 'px)';
  const xHoy = x(E.nowDT()), xEnt = entrega ? (E.diffDays(a, entrega) + 1) * W : null;
  const irHoy = () => { const el = box.current; if (el) el.scrollLeft = Math.max(0, E.diffDays(a, E.monday(t0)) * W); };
  useEffect(() => { if (!yaCentrado.current && box.current) { yaCentrado.current = true; irHoy(); } }, []);
  const resize = e => { e.preventDefault(); const x0 = e.clientX, w0 = lw; const mv = ev => setLw(Math.min(900, Math.max(140, w0 + ev.clientX - x0))); const fin = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', fin); }; window.addEventListener('pointermove', mv); window.addEventListener('pointerup', fin); };
  const arrastrar = (e, t, r) => { if (e.button !== undefined && e.button !== 0) return; const x0 = e.clientX; let d = 0, movio = false;
    const puede = !r.parent && r.estado !== 'terminada' && t.inicio;
    const mv = ev => { const dx = ev.clientX - x0; if (Math.abs(dx) > 4) movio = true; if (!puede || !movio) return; d = Math.round(dx / W); setArr({ id: t.id, d }); };
    const fin = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', fin); setArr(null);
      if (!movio) { ui.modal({ k: 'task', id: t.id }); return; }
      if (puede && d !== 0) { const ni = E.addDays(t.inicio.slice(0, 10), d) + t.inicio.slice(10); up(s => E.patchTask(s, t.id, { inicio: ni, manual: true }, true)); ui.toast(`Movida ${d > 0 ? '+' : ''}${d} ${Math.abs(d) === 1 ? 'día' : 'días'} y fijada a mano (📌)`); } };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', fin); };
  return <>
    <div className="row gbar"><button className="btn sm" onClick={irHoy}>Ir a hoy</button><button className="btn sm g-plbtn" aria-pressed={verPl} title="Muestra u oculta, a la izquierda de cada pieza, H (horas), M (material), F (familia) y las iniciales del operario: sirve para ver qué está planificado" onClick={cambiaPl}>{verPl ? '▣ Ocultar planificación' : '▢ Ver planificación'}</button><button className="btn sm" onClick={() => setMas(mas + 1)}>+2 semanas</button>{ng === null ? <button className="btn sm" title="Crea un grupo vacío al final de la lista; después arrastrás piezas adentro con ⠿" onClick={() => setNg('')}>＋ Grupo</button> : <span className="g-ng"><input autoFocus value={ng} placeholder="Nombre del grupo" aria-label="Nombre del grupo nuevo" onChange={e => setNg(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') nuevoGrupo(); else if (e.key === 'Escape') setNg(null); }} /><button className="btn sm pri-b" disabled={!ng.trim()} onClick={nuevoGrupo}>Crear</button><button className="btn sm" onClick={() => setNg(null)}>Cancelar</button></span>}<button className="btn sm" title="Ordena las filas de cada ensamblaje según cuándo empiezan. Útil cuando agregaste tareas que quedaron al final de la lista." onClick={porFecha}>↕ Ordenar filas por fecha</button>{todo && <><button className="btn sm" onClick={() => todo(true)} title="Deja a la vista solo los ensamblajes principales">⊟ Contraer todo</button><button className="btn sm" onClick={() => todo(false)}>⊞ Expandir todo</button></>}{mas > 0 && <button className="btn sm" onClick={() => setMas(0)}>Volver al largo normal</button>}
      <span className="mut">Arrastrá una barra para moverla de día (queda fijada a mano 📌). Arrastrá ⠿ para subir o bajar una fila; soltala en el medio de otra pieza para meterla adentro (agrupar). El borde de la columna Pieza cambia su ancho.</span></div>{fila && fila.txt && createPortal(<div className="g-hint" role="status">{fila.txt}</div>, document.body)}
    <div ref={box} className={'scroll gantt' + (alto === 'compacto' ? ' compacto' : '')} style={{ '--lw': (lw + (verPl ? 104 : 0)) + 'px' }}><div style={{ minWidth: 'max-content' }}>
    <div className="g-row g-head"><div className="g-left"><span>Pieza</span><span className="num">Cant.</span><i className="rz" title="Arrastrá para cambiar el ancho. Doble clic: ancho original." onPointerDown={resize} onDoubleClick={() => setLw(320)} /></div>
      <div className="g-right" style={{ width: N * W, backgroundImage: semanas }}>{days.map((d, i) => { const g = E.dow(d); return <span key={d} className={'g-day' + (d === t0 ? ' hoy' : '') + (E.isWork(S, d) ? '' : ' off') + (redDe(S, d) ? ' jr' : '')} title={redDe(S, d) ? fDia(d) + redTit(redDe(S, d)) : undefined} style={{ left: i * W, width: W }}>
        {(g === 1 || (d.slice(8) === '01' && g >= 2 && g <= 5)) && <em>{E.MESES[Number(d.slice(5, 7)) - 1]}{(i === 0 || d.slice(5) === '01-01' || (g === 1 && d.slice(8) <= '07' && d.slice(5, 7) === '01')) ? ' ' + d.slice(0, 4) : ''}</em>}<small>{LETRA[g]}</small>{Number(d.slice(8))}</span>; })}</div></div>
    {rows.length === 0 && <p className="mut pad">Este proyecto todavía no tiene piezas. Agregá una o importá el árbol desde una planilla.</p>}
    {rows.map(({ t, depth, hasKids }) => { const r = V.D[t.id]; const ok = r.estado === 'terminada';
      const ep = EP[t.id] || [], epC = hasKids && collapsed.has(t.id) ? ep : [], epT = ep.length ? epTxt(ep) : '', tramos = epC.map(k => V.D[k.id]).filter(d => d.inicio && d.fin), finEp = Math.max(-1, ...tramos.map(d => Math.max(x(d.fin), x(d.inicio) + 6)));   // contraída: tramos y cantidad; desplegada: solo el nombre
      const epN = epC.length ? <b className="g-epn" title={epT}>{enPr(t) ? '+' : ''}{epC.length} en proceso</b> : null; const xr = esTerc(t) && t.tercFecha ? (E.diffDays(a, t.tercFecha) + 0.5) * W : null; return <div key={t.id} data-id={t.id} className={'g-row' + (hasKids ? ' par' : '') + (ok ? ' done' : '') + (esTerc(t) ? ' terc' : '') + (enPr(t) || ep.length ? ' enproc-row' : '') + (fila && fila.id === t.id ? ' g-mueve' : '') + (fila && fila.sobre === t.id ? (fila.zona === 'dentro' ? ' g-drop-in' : fila.zona === 'despues' ? ' g-drop-ab' : ' g-drop-ar') : '')}>
      <div className="g-left">{verPl && <PlanMarca t={t} />}<div className="tname" style={{ paddingLeft: `calc(var(--ind, 14px) * ${depth})` }}>
        <span className="g-grip" title="Arrastrá para subir o bajar la fila, o soltala en el medio de otra pieza para meterla adentro" aria-label="Mover fila" onPointerDown={e => moverFila(e, t)}>⠿</span>{hasKids ? <button className="tog" onClick={() => toggle(t.id)} aria-label="Desplegar">{collapsed.has(t.id) ? '▸' : '▾'}</button> : <span className="tog" />}
        {ok && <span className={'g-ok' + (r.sin0 ? ' w0' : '') + (t.tercerizada ? ' terc' : '')} title={t.tercerizada ? tercTxt(t) : r.sin0 ? aviso0(r) : 'Finalizada'}>{t.tercerizada ? '↗' : '✓'}</span>}{sinF(t) && !esTerc(t) && <span className="g-ok w0" title={SINF_TXT}>!</span>}{E.estaFrenada(t) && <span className="g-fren" title={`Frenada · ${txtFreno(t)}`}>⏸</span>}<button className="tlink" title={t.nombre + (epT ? '\n' + epT : '')} onClick={() => ui.modal({ k: 'task', id: t.id })}>{t.nombre}</button>{t.procNom && <span className="tjun tjun-n" title={t.nombre}><b>{t.procNom}</b></span>}<button className="g-add" title={'Agregar hijo a ' + t.nombre} aria-label="Agregar hijo" onClick={() => ui.modal({ k: 'task', draft: { ...E.blankTask(t.tipo, t.proyId), parentId: t.id, prioridad: t.prioridad } })}>＋</button></div><span className="num">{t.cant}</span></div>
      <div className="g-right" style={{ width: N * W, backgroundImage: semanas + ',' + bg }}>
        <i className="g-today" style={{ left: xHoy }} />{xEnt !== null && <i className="g-due" style={{ left: xEnt }} />}
        {r.inicio && r.fin && <div className={'g-bar' + (r.parent ? ' par' : '') + (t.empuje && !ok ? ' pushed' : '') + (ok ? ' ok' : '') + (enPr(t) ? ' enproc' : '') + (r.sigueProc ? ' sigue' : '') + (t.tercerizada ? ' terc' : '') + (t.manual ? ' manual' : '') + (arr && arr.id === t.id ? ' drag' : '')} style={{ left: x(r.inicio) + (arr && arr.id === t.id ? arr.d * W : 0), width: Math.max(6, x(r.fin) - x(r.inicio)), '--c': color }}
          title={`${t.nombre}: ${fDT(r.inicio)} → ${fDT(r.fin)}${r.parent || ok ? '' : ' · arrastrala para moverla de día'}${epC.length ? '\n' + epT : ''}`} onPointerDown={e => arrastrar(e, t, r)}><span style={{ width: r.avance + '%' }} /></div>}
        {!(arr && arr.id === t.id) && tramos.map((d, i) => <i key={'ep' + i} className="g-ep" style={{ left: x(d.inicio), width: Math.max(6, x(d.fin) - x(d.inicio)) }} />)}
        {epN && !(r.inicio && r.fin && xr === null) && <span className="g-lab" style={{ left: (finEp >= 0 ? finEp : xHoy) + 6 }}>{epN}</span>}
        {E.estaFrenada(t) && !r.inicio && <span className="g-lab fren" style={{ left: xHoy + 6 }}>⏸ frenada sin fecha · {t.frenada.motivo}</span>}
        {arr && arr.id === t.id && arr.d !== 0 && <span className="g-mov" style={{ left: x(r.inicio) + arr.d * W }}>{arr.d > 0 ? '+' : ''}{arr.d} d · {fD(E.addDays(t.inicio.slice(0, 10), arr.d))}</span>}
        {r.inicio && r.fin && xr === null && <span className={'g-lab' + (ok ? ' ok' : '') + (ok && t.tercerizada ? ' terc' : '') + (ok && r.sin0 ? ' w0' : '')} style={{ left: Math.max(x(r.fin), x(r.inicio) + 6, finEp) + 6 }}>{ok ? (t.tercerizada ? '↗ tercerizada' + (t.proveedor ? ' · ' + t.proveedor : '') : t.sinFecha ? '✓ ! finalizada sin fecha' : '✓ finalizada') : !r.parent && t.estado === 'en proceso' && !t.tercerizada && !E.estaFrenada(t) ? (() => { const c = crTxt(S, t); return <b className={'g-cr' + (c.run ? ' run' : '') + (c.pasada ? ' pasada' : '')} title={`${c.run ? 'En curso' : 'En pausa'}: lleva ${fHM(c.l)} de ${fHM(c.h)} planificadas`}>{c.run ? '⏱' : '⏸'} {fHM(c.l)} / {fHM(c.h)} · {Math.round(c.pct)}%</b>; })() : Math.round(r.avance) + '%'}{r.sigueProc ? ' · sigue en proceso' : ''}{t.empuje && !ok ? ' · ↦' : ''}{epN && <> · {epN}</>}</span>}
        {xr !== null && (() => { const x0 = r.inicio && r.fin ? Math.max(x(r.fin), x(r.inicio) + 6) : x(t.finReal || E.nowDT()), pas = t.tercFecha < t0; return <>
          {xr > x0 && <i className="g-tr-line" style={{ left: x0, width: xr - x0 }} />}
          <span className={'g-tr-pin' + (pas ? ' pas' : '')} style={{ left: xr }} title={tercTxt(t) + (t.tercNota ? ' · ' + t.tercNota : '')}>◆</span>
          <span className="g-lab terc" style={{ left: Math.max(xr, x0) + 12 }}>↗ tercerizada{t.proveedor ? ' · ' + t.proveedor : ''} · {pas ? 'debía volver el' : 'vuelve'} {fD(t.tercFecha)}</span></>; })()}
      </div></div>; })}
  </div></div></>;
}
// Desglose de las métricas del proyecto: avance por pieza principal, horas por pieza principal o por operación
// Tareas empezadas o finalizadas que todavía no tienen horas reales: se completan acá mismo
function SinHoras({ ts, prev = 0 }) {
  const { S, V, up, ui } = useApp(); const [ver, setVer] = useState(true);
  const l = ts.filter(t => !V.D[t.id].parent && !t.tercerizada && !t.sinFecha && !(Number(t.hhReal) > 0) && !(t.crono && Number(t.crono.acum) > 0) && !E.corriendo(t) && (t.estado === 'terminada' || Number(t.avance) > 0 || t.estado === 'en proceso'));
  const g = {}; l.forEach(t => { const r = V.rootOf(t); (g[r.id] = g[r.id] || { r, l: [] }).l.push(t); });
  return <div className="sinh"><button className="dgrp-t" onClick={() => setVer(!ver)}><span className="car">{ver ? '▾' : '▸'}</span><b>Tareas sin horas reales cargadas</b><span className={'cnt' + (l.length ? ' warn' : ' ok')}>{l.length}</span><span className="mut">finalizadas o empezadas</span></button>
    {ver && (l.length === 0 ? <p className="mut">Todas las tareas finalizadas o empezadas tienen horas reales.</p> : Object.values(g).map(({ r, l }) => <div key={r.id} className="sinh-g"><b>{r.nombre}</b>
      {l.map(t => { const p = t.parentId && V.byId[t.parentId]; return <div key={t.id} className="sinh-r"><span className={'est e-' + t.estado.replace(' ', '')}>{t.estado === 'terminada' ? 'finalizada' : Math.round(V.D[t.id].avance) + '%'}</span>
        <button className="sn al-t" title="Abrir la tarea para editar todo" onClick={() => ui.modal({ k: 'task', id: t.id })}><b>{t.nombre}</b>{p && p.id !== V.rootOf(t).id && <small className="mut"> · {p.nombre}</small>}</button>
        <span className="mut">{operName(S, t.operacionId)} · {t.ops.map(o => opName(S, o)).join(', ') || 'sin operario'} · plan {fN(t.hh)} h</span>
        <span className="sinh-in"><HorasReales t={t} /><button className="btn sm" title="Abrir la tarea" onClick={() => ui.modal({ k: 'task', id: t.id })}>✎ Editar</button></span></div>; })}</div>))}</div>;
}
// Carga rápida de horas reales: horas y minutos, o "igual al plan"
function HorasReales({ t }) {
  const { up, ui } = useApp(); const [h, setH] = useState(''); const [m, setM] = useState('');
  const guardar = v => { const x = v !== undefined ? v : (Number(String(h).replace(',', '.')) || 0) + (Number(m) || 0) / 60; if (!(x > 0)) { ui.toast('Cargá las horas reales'); return; } const r = Math.round(x * 100) / 100;
    up(s => E.patchTask(s, t.id, { hhReal: r, crono: { acum: r, desde: null } })); ui.toast(`${t.nombre}: ${fHM(r)} reales cargadas`); };
  const enter = e => { if (e.key === 'Enter') { e.preventDefault(); guardar(); } };
  return <span className="hreal"><input className="num" type="number" min="0" step="0.5" placeholder="h" aria-label="Horas" value={h} onChange={e => setH(e.target.value)} onKeyDown={enter} /><span>h</span>
    <input className="num" type="number" min="0" max="59" step="5" placeholder="min" aria-label="Minutos" value={m} onChange={e => setM(e.target.value)} onKeyDown={enter} />
    <CalcBtn cant={E.unidadesDe(t)} titulo={t.nombre} onUse={x => { const tm = Math.round(x * 60); setH(String(Math.floor(tm / 60))); setM(String(tm % 60)); }} />
    <button className="btn sm pri-b" onClick={() => guardar()}>Guardar</button>{t.hh > 0 && <button className="btn sm" title="Cargar como reales las horas planificadas" onClick={() => guardar(Number(t.hh))}>= plan ({fN(t.hh)} h)</button>}</span>;
}
function Desglose({ roots, ts, vista, hhv, setHhv, color, prev = 0, cerrar }) {
  const { S, V } = useApp();
  const filasPadre = roots.map(t => { const r = V.D[t.id]; return { k: t.id, nom: t.nombre, plan: r.hh, real: r.hhReal, av: r.avance, est: r.estado, sin0: r.sin0 }; });
  const ops = {}; ts.forEach(t => { const r = V.D[t.id]; if (r.parent) return; const k = t.operacionId || '_'; const o = ops[k] = ops[k] || { k, nom: k === '_' ? 'Sin operación' : operName(S, k), plan: 0, real: 0, hecho: 0, n: 0 }; o.plan += r.hh; o.real += r.hhReal; o.hecho += r.hh * r.avance / 100; o.n++; });
  const filasOp = Object.values(ops).map(o => ({ ...o, av: o.plan ? o.hecho / o.plan * 100 : 0 })).sort((a, b) => b.plan - a.plan);
  const filas = vista === 'av' ? filasPadre : hhv === 'padre' ? filasPadre : filasOp;
  const max = Math.max(1, ...filas.map(f => Math.max(f.plan, f.real)));
  const tot = filas.reduce((a, f) => ({ plan: a.plan + f.plan, real: a.real + f.real }), { plan: 0, real: prev });   // el total arranca con las horas previas del proyecto
  return <section className="desg">
    <div className="sec-h"><h3>{vista === 'av' ? 'Avance por pieza principal' : 'Horas-hombre del proyecto'}</h3>
      <div className="row">{vista === 'hh' && <div className="seg"><button className={hhv === 'padre' ? 'on' : ''} onClick={() => setHhv('padre')}>Por pieza principal</button><button className={hhv === 'oper' ? 'on' : ''} onClick={() => setHhv('oper')}>Por operación</button></div>}
        <button className="btn sm" onClick={cerrar}>Cerrar</button></div></div>
    {filas.length === 0 && <p className="mut">Este proyecto todavía no tiene piezas.</p>}
    {vista === 'av' ? <div className="dlist">{filas.map(f => <div key={f.k} className="drow">
        <span className="dnom" title={f.nom}>{f.nom}</span>
        <span className={'dprog' + (f.est === 'terminada' ? (f.sin0 ? ' w0' : ' ok') : '')} role="progressbar" aria-valuenow={Math.round(f.av)} aria-valuemin="0" aria-valuemax="100" title={f.sin0 && f.est === 'terminada' ? aviso0(f) : `${Math.round(f.av)}% hecho`}><i style={{ width: Math.min(100, f.av) + '%', '--c': color }} /><em>{f.est === 'terminada' ? '✓ ' : ''}{Math.round(f.av)}%</em></span>
        <span className="mut dsub">{fN(f.plan * f.av / 100)} de {fN(f.plan)} HH · {estTxt(f.est)}</span></div>)}</div>
    : <>
      <div className="dleg"><span><i className="lg-plan" />Total planificado (la barra completa)</span><span><i style={{ background: 'var(--ok)' }} />Real cargado</span><span><i style={{ background: 'var(--bad)' }} />Real por encima de lo esperado</span><span><i className="lg-tick" />Lo que debería llevar según el avance</span></div>
      <div className="dlist">{filas.map(f => { const esp = f.plan * (f.av || 0) / 100, pasa = f.real > Math.max(esp, 0.01) * 1.05 && f.real > 0, pr = f.plan ? Math.min(100, f.real / f.plan * 100) : (f.real ? 100 : 0);
        return <div key={f.k} className="drow hh1">
          <span className="dnom" title={f.nom}>{f.nom}{f.n ? <small className="mut"> · {f.n} {f.n === 1 ? 'tarea' : 'tareas'}</small> : null}</span>
          <span className="dtrack" title={`Real ${fN(f.real)} h de ${fN(f.plan)} h planificadas · avance ${Math.round(f.av || 0)}%`}><i className={pasa ? 'over' : ''} style={{ width: pr + '%' }} />{f.plan > 0 && <em style={{ left: Math.min(100, f.av || 0) + '%' }} />}{f.real > f.plan && f.plan > 0 && <b className="dmas">+{fN(f.real - f.plan)}</b>}</span>
          <span className="dnum1"><b>{fN(f.real)}</b> / {fN(f.plan)} h</span>
          <span className="dsub">{f.real > 0 ? <Desvio real={f.real} plan={esp || f.plan} /> : <span className="mut">sin horas reales</span>}</span></div>; })}
        {prev > 0 && <div className="drow hh1"><span className="dnom" title="Cargadas a mano en Datos del proyecto">Horas previas a la app</span><span /><span className="dnum1"><b>{fN(prev)}</b> h</span><span className="dsub mut">punto de partida</span></div>}
        <div className="drow hh1 tot"><span className="dnom">Total</span><span className="dtrack"><i style={{ width: (tot.plan ? Math.min(100, tot.real / tot.plan * 100) : 0) + '%' }} /></span><span className="dnum1"><b>{fN(tot.real)}</b> / {fN(tot.plan)} h</span><span /></div></div>
      <p className="mut">La barra completa es lo planificado; lo pintado, las horas reales cargadas. La rayita marca lo que debería haberse usado según el avance: si lo real la pasa, se pinta en rojo.</p>
      <SinHoras ts={ts} prev={prev} /></>}
  </section>;
}
function useTopH() { useEffect(() => { const top = document.querySelector('.top'); if (!top) return; const f = () => document.documentElement.style.setProperty('--toph', top.offsetHeight + 'px'); f(); const ro = new ResizeObserver(f); ro.observe(top); return () => ro.disconnect(); }, []); }
function ProyTabs({ pid, setPid, info, lista }) {
  const { S } = useApp(); const L = lista || S.proyectos; const ref = useRef(null);
  const act = L.filter(x => !x.terminado);
  useTopH();
  useEffect(() => { const el = ref.current; if (!el) return; const f = () => document.documentElement.style.setProperty('--ptabh', el.offsetHeight + 'px'); f(); const ro = new ResizeObserver(f); ro.observe(el); return () => { ro.disconnect(); document.documentElement.style.removeProperty('--ptabh'); }; }, [!!(lista || S.proyectos).length]);   // el buscador fijo se pega debajo de las pestañas
  useEffect(() => { const b = ref.current && ref.current.querySelector('.ptab.on'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [pid]);
  if (!L.length) return null;
  const tab = (pr, k) => { const i = info(pr); const late = !pr.terminado && pr.entrega && i.fin && i.fin.slice(0, 10) > pr.entrega;
    return <button key={pr.id} className={'ptab' + (pr.id === pid ? ' on' : '') + (pr.terminado ? ' term' : '')} style={{ '--c': pr.color }} onClick={() => setPid(pr.id)} title={`${pr.nombre} · ${Math.round(i.av)}%${k >= 0 && k < 9 ? ` · Alt+${k + 1}` : ''}${pr.terminado ? ' · terminado' : ''}`}>
      <span className="chip">{pr.ini}</span><span className="pt-n">{pr.nombre}</span>
      <span className="pt-av"><i style={{ width: Math.round(i.av) + '%' }} /></span><small>{Math.round(i.av)}%</small>{late && <em className="pt-late" title="Se pasa de la entrega">!</em>}
    </button>; };
  return <div className="ptabs" ref={ref}>
    <button className={'ptab todos' + (!pid ? ' on' : '')} onClick={() => setPid(null)} title="Ver todos los proyectos">▦ Todos</button>
    {act.map((pr, k) => tab(pr, k))}
  </div>;
}
/* ================= PROYECTOS EN EL TELÉFONO (21/10) ================= */
// true cuando la pantalla es angosta (teléfono): el mismo corte de 760 px que usa el diseño
const MQ_MOVIL = '(max-width: 760px)';
function useMovil() {
  const q = () => typeof window !== 'undefined' && window.matchMedia ? window.matchMedia(MQ_MOVIL).matches : false;
  const [m, setM] = useState(q);
  useEffect(() => { if (!window.matchMedia) return; const mq = window.matchMedia(MQ_MOVIL), f = () => setM(mq.matches); f(); mq.addEventListener ? mq.addEventListener('change', f) : mq.addListener(f); return () => { mq.removeEventListener ? mq.removeEventListener('change', f) : mq.removeListener(f); }; }, []);
  return m;
}
// una tarea (sin hijas) está atrasada si debía haber empezado o terminado y no lo hizo (mismo criterio que en Producción)
const atrasadaT = (V, t, now) => t.ops.length && t.inicio && t.estado !== 'terminada' && !V.D[t.id].parent && ((t.estado === 'en proceso' && V.D[t.id].sigueProc && !E.corriendo(t)) || (E.esPend(t) && t.inicio < now));
// barrita de tiempo: dónde cae la tarea entre el inicio del proyecto y la entrega, con la línea de hoy y la de entrega
function MiniBarra({ r, rango, color, ok }) {
  const { a, dias, hoy, ent } = rango; if (!r.inicio || dias <= 0) return <span className="mlin vacia" />;
  const x = d => Math.min(100, Math.max(0, E.diffDays(a, d) / dias * 100));
  const i0 = x(r.inicio.slice(0, 10)), i1 = Math.max(i0 + 1.5, x((r.fin || r.inicio).slice(0, 10)) + 100 / dias);
  return <span className="mlin" aria-hidden="true">
    <i className={'mlin-b' + (ok ? ' ok' : '')} style={{ left: i0 + '%', width: Math.min(100, i1) - i0 + '%', '--c': color }}><b style={{ width: Math.round(r.avance || 0) + '%' }} /></i>
    <em className="mlin-hoy" style={{ left: x(hoy) + '%' }} />{ent && <em className="mlin-ent" style={{ left: x(ent) + '%' }} />}</span>;
}
// estado de una fila: atrasada / frenada / finalizada / en proceso, mirando también lo que tiene adentro
function marcasDe(S, V, t, now) {
  const ids = [t.id, ...E.descendants(S, t.id)], ts = ids.map(id => V.byId[id]).filter(Boolean);
  return { atr: ts.filter(x => atrasadaT(V, x, now)).length, fren: ts.filter(x => !V.D[x.id].parent && E.estaFrenada(x)).length };
}
function FilaLista({ t, depth, abierto, tog, rango, color, now, verFin }) {
  const { S, V, ui } = useApp(); const r = V.D[t.id], ok = r.estado === 'terminada';
  const kids = (V.kids[t.id] || []).filter(c => verFin || V.D[c.id].estado !== 'terminada' || (V.kids[c.id] || []).length || parteDePiezaAbierta(S, c));
  const fin = ok ? finDe(S, V, t) : null;
  const m = marcasDe(S, V, t, now), hijas = (V.kids[t.id] || []).length > 0;
  const quien = !hijas && t.ops.length ? t.ops.map(o => opName(S, o)).join(', ') : '';
  return <div className={'lfila' + (ok ? ' done' : '') + (esTerc(t) ? ' terc' : '') + (hijas ? ' par' : '')} style={{ '--d': depth }}>
    <div className="lfila-h">
      {hijas ? <button className="tog" onClick={() => tog(t.id)} aria-label={abierto ? 'Plegar' : 'Desplegar'}>{abierto ? '▾' : '▸'}</button> : <span className="tog" />}
      <button className="lfila-t" onClick={() => ui.modal({ k: 'task', id: t.id })}>
        <span className="lfila-n">{ok && <span className="g-ok">✓ </span>}{sinF(t) && <span className="g-ok w0" title={SINF_TXT}>! </span>}{t.codigo && <span className="code">{t.codigo} </span>}{t.nombre}{t.cant > 1 && <span className="mut"> ×{t.cant}</span>}</span>
        <span className="lfila-s mut">{ok && !esTerc(t) ? (fin ? <b>finalizada {fDT(fin)}</b> : sinF(t) ? 'finalizada sin fecha' : 'finalizada') : <>{fD(r.inicio && r.inicio.slice(0, 10))} → {fD(r.fin && r.fin.slice(0, 10))}</>}{quien && ` · ${quien}`}{hijas && ` · ${kids.length} ${kids.length === 1 ? 'pieza' : 'piezas'}`}</span>
      </button>
      <span className="lfila-m">{m.atr > 0 && <span className="mk bad" title="Atrasada">⚠{hijas ? ' ' + m.atr : ''}</span>}{m.fren > 0 && <span className="mk warn" title="Frenada">⏸{hijas ? ' ' + m.fren : ''}</span>}{!r.parent && E.esProximo(t) && <span className="mk prox" title="Próximo a realizar">⏭</span>}<b>{Math.round(r.avance || 0)}%</b></span>
    </div>
    <MiniBarra r={r} rango={rango} color={color} ok={ok} />
  </div>;
}
function ProyLista({ roots, ts, p, rango, visQ, q }) {
  const { S, V } = useApp(); const now = E.nowDT();
  const [ab, togAb, setAb] = useSet(); const [verFin, setVerFin] = useState(() => prefG('movil-verfin', false));
  useEffect(() => { if (visQ) setAb(new Set(ts.filter(t => (V.kids[t.id] || []).length && visQ(t)).map(t => t.id))); }, [q]);   // al buscar, abre lo que coincide
  const ord = ordenProy(S);
  const vis = t => (!visQ || visQ(t)) && (verFin || V.D[t.id].estado !== 'terminada' || (V.kids[t.id] || []).length || parteDePiezaAbierta(S, t));
  const filasDe = r0 => { const out = []; const go = (t, d) => { if (!vis(t)) return; out.push({ t, d }); if (ab.has(t.id)) ord(V.kids[t.id] || []).forEach(c => go(c, d + 1)); }; go(r0, 0); return out; };
  const rs = ord(roots).filter(vis);
  return <section className="plista">
    <div className="row"><button className="btn sm" onClick={() => setAb(new Set(ts.filter(t => (V.kids[t.id] || []).length).map(t => t.id)))}>⊞ Abrir todo</button><button className="btn sm" onClick={() => setAb(new Set())}>⊟ Cerrar todo</button>
      <label className="chk lchk"><input type="checkbox" checked={verFin} onChange={e => { setVerFin(e.target.checked); guardaG('movil-verfin', e.target.checked); }} /> Ver finalizadas</label></div>
    {rs.length === 0 && <Vacio ic="caja" chico t={roots.length ? 'No hay piezas para mostrar' : 'Este proyecto todavía no tiene piezas'}>{roots.length ? 'Probá con "Ver finalizadas" o limpiá la búsqueda.' : 'Agregá una con + Pieza.'}</Vacio>}
    {rs.map(r0 => <div key={r0.id} className="lcard" style={{ '--c': p.color }}>
      {filasDe(r0).map(({ t, d }) => <FilaLista key={t.id} t={t} depth={d} abierto={ab.has(t.id)} tog={togAb} rango={rango} color={p.color} now={now} verFin={verFin} />)}</div>)}
    <p className="mut legend"><i className="lg t" />hoy <i className="lg d" />entrega · Tocá una pieza para editarla</p>
  </section>;
}

// tabla del teléfono: cada pieza es un renglón con los datos rápidos; al tocarlo se despliega el resto
function TablaMovil({ roots, vis, orden }) {
  const { S, V, up, ui } = useApp(); const [col, tog] = useSet(); const [ab, togAb] = useSet(); const now = E.nowDT();
  const rows = flatten(roots, V, col, vis, orden);
  if (!rows.length) return <Vacio ic="caja" chico t="No hay piezas para mostrar" />;
  const turnoTxt = t => t.turno === 'extra' ? 'Horas extra' : t.turno === 'ambos' ? 'Normal + extra' : 'Normal';
  return <div className="tmov">{rows.map(({ t, depth, hasKids }) => { const r = V.D[t.id], ok = r.estado === 'terminada', on = ab.has(t.id);
    const ops = (r.parent ? r.ops : t.ops).map(o => opName(S, o)).join(', '), atr = !!atrasadaT(V, t, now), fren = !r.parent && E.estaFrenada(t);
    const dato = (l, v) => <div><span>{l}</span><b>{v || '—'}</b></div>;
    return <div key={t.id} className={'tmf' + (hasKids ? ' par' : '') + (ok ? ' done' : '') + (esTerc(t) ? ' terc' : '') + (on ? ' on' : '')} style={{ '--d': depth }}>
      <div className="tmf-h">
        {hasKids ? <button className="tog" onClick={() => tog(t.id)} aria-label={col.has(t.id) ? 'Desplegar' : 'Plegar'}>{col.has(t.id) ? '▸' : '▾'}</button> : <span className="tog" />}
        <button className="tmf-t" aria-expanded={on} onClick={() => togAb(t.id)}>
          <span className="tmf-n">{ok && <span className="g-ok">✓ </span>}{sinF(t) && <span className="g-ok w0" title={SINF_TXT}>! </span>}{t.codigo && <span className="code">{t.codigo} </span>}{t.nombre}{t.cant > 1 && <span className="mut"> ×{t.cant}</span>}</span>
          <span className="tmf-s">{esTerc(t) ? <span className="est e-terc">{tercTxt(t)}</span> : <span className={'est e-' + (r.parent ? r.estado : estDe(t)).replace(' ', '')}>{estTxt(r.parent ? r.estado : estDe(t))}</span>}{ok && !esTerc(t) && finDe(S, V, t) && <span className="mut">finalizada {fDT(finDe(S, V, t))}</span>}{atr && <span className="mk bad">⚠ atrasada</span>}{fren && <span className="mk warn">⏸ frenada</span>}{!r.parent && E.esProximo(t) && <span className="mk prox">⏭ próximo</span>}<span className="mut">{ops || 'sin operario'}</span></span>
        </button>
        <b className="tmf-p">{Math.round(r.avance || 0)}%</b>
      </div>
      {on && <div className="tmf-d">
        <div className="tmf-g">{dato('Cantidad', cantTxt(t))}{dato('Prioridad', t.prioridad)}{!r.parent && dato('Operación', t.operacionId ? operName(S, t.operacionId) : '')}{dato('Operarios', ops)}{!r.parent && dato('Turno', turnoTxt(t))}
          {dato(r.conHijos ? 'Duración propia' : 'Duración', fN(r.hh) + ' HH')}{dato('Inicio', fDT(r.inicio))}{dato('Fin', fDT((ok && !esTerc(t) && finDe(S, V, t)) || r.fin))}{dato(r.conHijos ? 'HH real propia' : 'HH real', r.hhReal > 0 ? fN(r.hhReal) : '')}{dato('Avance', Math.round(r.avance || 0) + '%')}
          {hasKids && (() => { const hj = hijosDe(V, t.id); return <>{dato('Hijos · plan', fN(hj.hh) + ' HH')}{dato('Hijos · real', hj.hhReal > 0 ? fN(hj.hhReal) + ' HH' : '')}</>; })()}</div>
        {fren && <FrenoTag t={t} />}
        <div className="row"><button className="btn sm pri-b" onClick={() => ui.modal({ k: 'task', id: t.id })}>✎ Editar</button>
          {!r.parent && E.esPend(t) && <button className={'btn sm' + (E.esProximo(t) ? ' warn-b' : '')} onClick={() => { const on = !E.esProximo(t); up(s => E.setProximo(s, t.id, on)); ui.toast(on ? 'Marcada como Próximo a realizar' : 'Quitada de Próximo a realizar'); }}>{E.esProximo(t) ? '⏭ Quitar de próximos' : '⏭ Próximo a realizar'}</button>}</div>
      </div>}
    </div>; })}</div>;
}

/* ================= POST VENTA: estado y registro de envíos ================= */
const MOTIVOS_PV = ['Garantía', 'Repuesto vendido', 'Falla de diseño', 'Reclamo de cliente', 'Otro'];
const pvEstado = t => { const c = Number(t.cant) || 0, e = Number(t.cantEnv) || 0, rv = t.origen === 'reventa';
  if (e > 0 && e >= c) return ['Enviada', 'ok']; if (e > 0) return ['Envío parcial ' + e + '/' + c, 'warn'];
  if (esTerc(t)) return t.tercFecha && t.tercFecha <= E.today() ? ['Recibida del proveedor, lista para enviar', 'warn'] : ['Tercerizada' + (t.proveedor ? ' en ' + t.proveedor : '') + (t.tercFecha ? ' · vuelve ' + fD(t.tercFecha) : ''), 'terc'];
  if (t.estado === 'terminada') return [rv ? 'Recibida, lista para enviar' : 'Lista para enviar', 'warn'];
  if (t.estado === 'en proceso') return [rv ? 'En camino' : 'En fabricación', ''];
  return [rv ? 'Pedida al proveedor' : 'Programada', '']; };
// Fecha (AAAA-MM-DD) desde la que la pieza está lista para enviar: el fin real si la fabricamos, o el día que vuelve si es tercerizada. '' = todavía no está lista; 'sin' = lista pero sin fecha puntual.
const pvListaDesde = t => { if (esTerc(t)) return t.tercFecha && t.tercFecha <= E.today() ? t.tercFecha.slice(0, 10) : '';
  if (t.estado !== 'terminada') return ''; return t.finReal ? t.finReal.slice(0, 10) : 'sin'; };
const pvAvisos = t => { const a = [], e = Number(t.cantEnv) || 0;
  if (e > 0 && !t.remito) a.push('Enviada sin N° de remito');
  if (e > 0 && t.remito && !t.remitoOk) a.push('Remito sin verificar en depósito');
  if (e > (Number(t.cant) || 0)) a.push('Se envió más de lo pedido');
  if (t.estado === 'terminada' && !e && (t.tercerizada ? t.tercFecha : t.finReal)) { const d = E.diffDays((t.tercerizada ? t.tercFecha : t.finReal).slice(0, 10), E.today()); if (d >= 3) a.push('Lista hace ' + d + ' días sin enviar'); }
  return a; };
function RegistroPV({ ts, conCaso }) {
  const { S, V, up, ui } = useApp(); const [solo, setSolo] = useState(false);
  const todas = ts.filter(t => !V.D[t.id].parent && E.seDespacha(t));   // los subproductos (despachar: false) no se envían: no entran al registro ni a sus avisos
  const con = todas.map(t => ({ t, est: pvEstado(t), av: pvAvisos(t) }));
  const nAv = con.filter(x => x.av.length).length, nPend = con.filter(x => x.est[0] !== 'Enviada').length;
  const vis = con.filter(x => !solo || x.av.length).sort((a, b) => (b.av.length > 0) - (a.av.length > 0) || (a.est[0] === 'Enviada') - (b.est[0] === 'Enviada'));
  return <section className="pvreg"><div className="sec-h"><h2>Registro de envíos <span className="cnt">{todas.length}</span></h2>
    <div className="row"><span className="mut">{nPend} sin enviar completas</span><button className={'btn sm' + (solo ? ' pri-b' : '')} disabled={!nAv && !solo} onClick={() => setSolo(!solo)} title="Muestra solo las piezas con diferencias que revisar">{nAv ? `⚠ ${nAv} con avisos` : 'Sin avisos'}{solo ? ' (viendo solo esas)' : ''}</button></div></div>
    {todas.length === 0 ? <Vacio ic="caja" chico t="Todavía no hay piezas para despachar">Agregá piezas con "+ Pieza" y tildá "Pieza para despachar"; completá los datos de envío al despacharlas.</Vacio>
      : <div className="pvwrap"><table className="pvtab"><thead><tr>{conCaso && <th>Caso</th>}<th>Pieza</th><th>Origen</th><th>Motivo</th><th>Cant.</th><th>Estado</th><th title="Fecha desde la que la pieza está lista para enviar">Lista desde</th><th>Envío</th><th>Remito</th><th title="El remito fue verificado en depósito">Dep. ✓</th><th>Avisos</th></tr></thead>
        <tbody>{vis.map(({ t, est, av }) => { const pr = S.proyectos.find(x => x.id === t.proyId) || {};
          return <tr key={t.id} className={av.length ? 'pv-av' : ''}>
            {conCaso && <td><span className="chip" style={{ '--c': pr.color }}>{pr.ini}</span> {pr.nombre}</td>}
            <td><button className="tlink" onClick={() => ui.modal({ k: 'task', id: t.id })}>{t.nombre || '(sin nombre)'}</button></td>
            <td>{t.origen === 'reventa' ? 'Reventa' : 'Fabricada'}</td><td>{t.motivo || '—'}</td>
            <td>{Number(t.cantEnv) || 0} / {Number(t.cant) || 0}</td>
            <td><span className={'tag ' + (est[1] === 'ok' ? 'ok' : est[1] === 'warn' ? 'warn' : est[1] === 'terc' ? 'terc' : '')}>{est[0]}</span></td>
            <td>{(() => { const ld = pvListaDesde(t); return ld === 'sin' ? <span className="mut">sin fecha</span> : ld ? fD(ld) : '—'; })()}</td>
            <td>{t.fechaEnvio ? fD(t.fechaEnvio) : '—'}{t.destinatario ? <small className="mut"> · {t.destinatario}</small> : ''}</td>
            <td>{t.remito || '—'}</td>
            <td><input type="checkbox" aria-label="Remito verificado en depósito" checked={!!t.remitoOk} disabled={!t.remito} onChange={e => up(s => E.patchTask(s, t.id, { remitoOk: e.target.checked }))} /></td>
            <td>{av.length ? av.map(x => <span key={x} className="tag bad">{x}</span>) : <span className="mut">—</span>}</td></tr>; })}</tbody></table></div>}
  </section>;
}

/* Vista por proceso: selector "Por estado / Por proceso" y tablero con una columna por operación (tornería, centro de mecanizado, router, soldadura…). */
function useVistaProc() { const [v, setV] = useState(() => prefG('vista-proc', 'estado')); const set = x => { setV(x); guardaG('vista-proc', x); }; return [v, set]; }
function VistaSel({ v, set }) {
  return <div className="vsel" role="group" aria-label="Ver las piezas">
    <button className={'btn sm' + (v === 'estado' ? ' on' : '')} aria-pressed={v === 'estado'} onClick={() => set('estado')}>Por estado</button>
    <button className={'btn sm' + (v === 'proceso' ? ' on' : '')} aria-pressed={v === 'proceso'} onClick={() => set('proceso')} title="Una columna por operación">Por proceso</button>
  </div>;
}
function TableroProc({ roots, vis, tabla }) {
  const { V } = useApp();
  return <GruposProc hojas={hojasActivas(V, roots, vis)} vacio={<Vacio ic="ok" chico t="No hay piezas pendientes ni en proceso" />}
    render={l => { const v = visEn(V, new Set(l.map(t => t.id)), vis); return tabla(roots.filter(v), v); }} />;
}

/* Pendientes por proceso: por operación, piezas (tipos de pieza, sin mirar la cantidad) sin finalizar sobre el total, con el color de cada estado.
   Cuenta las piezas con trabajo propio (una pieza hecha en partes cuenta una vez); las tercerizadas no entran.
   Con "ordenes" (solo Repuestos) suma el selector Piezas | OV/OC: un anillo para las OV y otro para las OC abiertas, por el proceso en el que está cada orden. */
const PP_ORD = { curso: 0, pausa: 1, proximo: 2, pendiente: 3, terminada: 4 };
const PP_PAL = ['#4E79A7', '#F28E2B', '#59A14F', '#B07AA1', '#EDC948', '#76B7B2', '#E15759', '#9C755F', '#FF9DA7', '#2F9E9E', '#C17D11', '#7A6FCB'];
/* Estado y horas plan pendientes de una pieza con trabajo propio (null = no cuenta: tercerizada, parte suelta o ensamblaje). */
const ppHoja = (V, t) => {
  if (!t || !V.D[t.id] || t.tercerizada || t.parte || (V.D[t.id].parent && !t.partes)) return null;
  if (t.partes) { const kk = V.kids[t.id] || [], ens = kk.some(x => !x.parte);   // 02/12: ensamblaje con procesos propios: cuentan solo sus partes (las hijas reales ya cuentan por su cuenta)
    if (ens && (!t.parentId || t.agrupa)) return null;
    const ab = kk.filter(x => (!ens || x.parte) && !x.tercerizada && x.estado !== 'terminada');
    return { k: ab.length ? ab.map(claseT).sort((a, b) => PP_ORD[a] - PP_ORD[b])[0] : 'terminada', hh: ab.reduce((a, x) => a + (Number(x.hh) || 0), 0) }; }
  const k = claseT(t); return { k, hh: k === 'terminada' ? 0 : Number(t.hh) || 0 };
};
/* Tipo de orden según cómo empieza el número: OV…, OC… u otra. */
const ppTipoOrd = o => { const x = String(o || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); return x.startsWith('OV') ? 'OV' : x.startsWith('OC') ? 'OC' : 'otra'; };

// Piezas sumadas (09/12): al pie de la lista de tareas, las piezas que se fabrican (sin el padre), con el mismo código juntas y las cantidades sumadas
function PiezasSumadas({ ts, visQ, rep }) {
  const { S, V, ui } = useApp(); const [ab, setAb] = useState(() => prefG('sumadas-ab' + (rep ? '-rep' : ''), true));
  const L = useMemo(() => {
    const g = {};
    /* "Dónde está": el padre de arriba, no la sección/operación (Mecanizado, Soldado, Corte Manual, Ensamble…) que la importación pone en el medio (10/12) */
    const sinAc = x => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const nSec = new Set(['mecanizado', 'soldado', 'corte manual', 'corte', 'ensamble', 'ensamblado', ...(S.operaciones || []).map(o => o.nombre)].map(sinAc));
    const padreSup = t => { let p = t.parentId && V.byId[t.parentId], n = 0; while (p && p.parentId && V.byId[p.parentId] && nSec.has(sinAc(E.nomBase(p.nombre))) && n++ < 10) p = V.byId[p.parentId]; return p; };
    const mult = t => { let m = 1, a = t.parentId && V.byId[t.parentId], n = 0; while (a && n++ < 30) { m *= Math.max(1, Number(a.cant) || 1); a = a.parentId && V.byId[a.parentId]; } return m; };   // cantidad total = la de la pieza por la de sus padres
    ts.forEach(t => { if (t.parte || t.agrupa || t.tercerizada || V.D[t.id].estado === 'terminada' || (!rep && (V.kids[t.id] || []).length && !t.partes) || (visQ && !visQ(t))) return;
      const k = claveP(t); const o = g[k] || (g[k] = { k, nom: k.replace(/^N:/, ''), desc: E.nomBase(t.nombre), ids: [], cant: 0, hh: 0, lug: [], proc: 0, ops: new Set() });
      const pa = padreSup(t), m = rep ? 1 : mult(t), c = rep ? E.restanDe(t) : Math.max(1, Number(t.cant) || 1) * m;
      if (c <= 0) return;
      o.ids.push(t.id); o.cant += c; o.hh += (Number(V.D[t.id].hh != null ? V.D[t.id].hh : t.hh) || 0) * (rep ? 1 : m);
      const padN = rep ? `${t.orden || 'sin OV/OC'}${t.cliente ? ' · ' + t.cliente : ''}` : pa ? E.nomBase(pa.nombre) : 'sin padre', yaL = o.lug.find(x => x.pad === padN);   // mismo padre por dos secciones: un solo lugar
      if (yaL) yaL.c += c; else o.lug.push({ id: t.id, pad: padN, c });
      if (t.estado === 'en proceso' || V.D[t.id].estado === 'en proceso') o.proc++;
      [t, ...(rep ? E.descendants(S, t.id).map(i => V.byId[i]).filter(Boolean) : [])].forEach(x => { const op = (S.operaciones || []).find(y => y.id === x.operacionId); if (op) o.ops.add(op.nombre); }); });
    return Object.values(g).map(o => ({ ...o, op: [...o.ops].join(' / ') })).sort((a, b) => (a.op || '~').localeCompare(b.op || '~', 'es') || a.nom.localeCompare(b.nom, 'es', { numeric: true }));
  }, [ts, V, S.operaciones, visQ, rep]);
  const nPz = L.reduce((a, o) => a + o.cant, 0);
  return <section className="sumadas">
    <div className="sec-h"><button className="dgrp-t fin-t" onClick={() => { setAb(!ab); guardaG('sumadas-ab' + (rep ? '-rep' : ''), !ab); }} aria-expanded={ab}><span className="car">{ab ? '▾' : '▸'}</span><h2>Piezas a fabricar, sumadas <span className="cnt">{L.length}</span></h2></button>
      <span className="mut">{rep ? 'Lo que resta fabricar de cada código, sumando todas las OV/OC' : 'Las piezas sin su padre, con la cantidad total de cada código (la de la pieza por la de sus padres)'} · {nPz} {nPz === 1 ? 'unidad' : 'unidades'} en total</span></div>
    {ab && (L.length ? <div className="scroll"><table className="tt sumtab"><thead><tr><th>Pieza</th><th className="num">Cantidad total</th><th>{rep ? 'OV/OC' : 'Dónde está'}</th><th className="num">HH plan</th></tr></thead>
      <tbody>{L.map(o => <tr key={o.k} className={o.proc ? 'enproc' : ''}>
        <td><button className="lnk" title={o.ids.length > 1 ? 'Editar a la vez todas las veces que aparece esta pieza' : 'Abrir la pieza'} onClick={() => o.ids.length > 1 ? ui.modal({ k: 'lote', ids: o.ids, titulo: o.nom }) : ui.modal({ k: 'task', id: o.ids[0] })}><b>{o.desc.split(' ')[0]}</b>{o.desc.includes(' ') ? ' ' + o.desc.slice(o.desc.indexOf(' ') + 1) : ''}</button>{o.proc > 0 && <span className="tag"> en proceso</span>}</td>
        <td className="num"><b>{o.cant}</b></td>
        <td className="sum-lug">{o.lug.length > 1 ? <span title={o.lug.map(x => `${x.pad}: ${x.c}`).join('\n')}>{o.lug.length} lugares · {o.lug.slice(0, 3).map(x => `${x.pad} (${x.c})`).join(', ')}{o.lug.length > 3 ? '…' : ''}</span> : <span className="mut">{o.lug[0].pad}</span>}</td>
        <td className="num">{fN(o.hh)}</td></tr>)}</tbody></table></div> : <p className="mut">No hay piezas pendientes{visQ ? ' con esta búsqueda' : ''}.</p>)}
  </section>;
}
// Sugerencia al arrancar una pieza (09/12): si el mismo código está pendiente en otro lugar, recomienda hacerlas una detrás de la otra
function SugSeguidas({ sug, onClose }) {
  const { S, up, ui } = useApp(); const pend = sug.otras.filter(x => { const t = S.tareas.find(y => y.id === x.id); return t && t.estado === 'pendiente' && !x.prox; });
  return <div className="sugseg" role="status"><div className="sugseg-h"><span className="sugseg-ic" aria-hidden="true">💡</span><b>Hacelas seguidas</b><button className="btn ghost sm" onClick={onClose} aria-label="Cerrar la sugerencia">✕</button></div>
    <p><b>{sug.nombre}</b> ({sug.cant} {sug.cant === 1 ? 'unidad' : 'unidades'}) también está pendiente {sug.rep ? 'en otras OV/OC' : 'en otros lugares'}. Conviene fabricarlas una detrás de la otra: son <b>{sug.total}</b> en total.</p>
    <ul>{sug.otras.slice(0, 5).map(x => <li key={x.id} className={x.emp ? 'emp' : ''}>{x.lugar} · <b>{x.cant}</b>{x.emp ? <span className="tag emp-t">ya empezada</span> : ''}{x.prox ? ' · ya es próxima' : ''}</li>)}{sug.otras.length > 5 && <li className="mut">y {sug.otras.length - 5} más…</li>}</ul>
    <div className="row">{pend.length > 0 && <button className="btn pri-b sm" onClick={() => { up(s => pend.reduce((a, x) => E.setProximo(a, x.id, true), s)); ui.toast(`Marcadas como próximas a realizar: ${pend.length}`); onClose(); }}>Marcar las otras como próximas a realizar</button>}<button className="btn sm" onClick={onClose}>Ahora no</button></div>
  </div>;
}
// Cartel «Seguir con…» (17/12): por cada operario de la tarea finalizada, su próxima tarea programada con «▶ Empezar ahora»;
// si no tiene, sugerencias sin operario de su operación principal y después la secundaria y la terciaria, por Repuestos / Proyectos / Post Venta / Taller.
function SeguirCon({ sig, onClose }) {
  const { S, up, ui } = useApp(); const [mas, setMas] = useState({}); const [ab, setAb] = useState({});
  const [ops, setSigOps] = useState(sig.ops); useEffect(() => setSigOps(sig.ops), [sig]);
  const ahora = E.nowDT(), desde = sig.fin && sig.fin < ahora ? sig.fin : null;
  const vigente = id => { const t = S.tareas.find(x => x.id === id); return t && t.estado !== 'terminada'; };
  const empezar = (it, op, nom) => { if (!vigente(it.id)) { ui.toast('Esa tarea ya no está pendiente'); return; }
    up(s => E.seguirCon(s, it.id, op, desde)); ui.toast(`${nom} sigue con ${it.nombre}: en proceso${desde ? ' desde ' + fDT(desde) : ''}`);
    const quedan = ops.filter(o => !(o.sigue ? o.sigue.id === it.id : o.op === op)); if (quedan.length) setSigOps(quedan); else onClose(); };
  // la misma pieza en varios lugares: empieza la primera y le asigna las demás en fila al mismo operario
  const empezarTodas = (r, op, nom) => { const ids = r.l.map(x => x.id).filter(vigente); if (!ids.length) { ui.toast('Esas tareas ya no están pendientes'); return; }
    up(s => E.seguirConTodas(s, ids, op, desde));
    ui.toast(`${nom} sigue con ${r.nombre}: la primera en proceso${desde ? ' desde ' + fDT(desde) : ''}${ids.length > 1 ? ` y ${ids.length - 1} más en fila` : ''}`);
    const quedan = ops.filter(o => o.op !== op); if (quedan.length) setSigOps(quedan); else onClose(); };
  const fila = (it, o, nivel, enGrupo) => <li key={it.id} className={'sigc-it' + (vigente(it.id) ? '' : ' hecha')}>
    <div className="sigc-tx"><button className="lnk" title="Abrir la tarea" onClick={() => ui.modal({ k: 'task', id: it.id })}><b>{it.nombre}</b></button>
      <small className="mut">{enGrupo ? (it.dentro ? it.dentro + ' · ' : '') + 'cant. ' + fN(it.cant) : it.lugar}{it.inicio ? ` · ${it.estado === 'en proceso' ? 'en pausa' : 'planificada'} ${fDT(it.inicio)}` : ' · sin fecha'}{it.hh ? ` · ${fH(it.hh)}` : ''}</small>
      {(it.prox || it.veces > 1) && <span className="sigc-tags">{it.prox && <span className="tag ok">próxima a realizar</span>}{it.veces > 1 && <span className="tag sigc-vez" title="La misma pieza está pendiente en otros lugares: mirá «Se repiten» arriba">se repite en {it.veces} lugares</span>}</span>}</div>
    <button className="btn sm pri-b" disabled={!vigente(it.id)} title={(nivel ? 'La asigna a ' + o.nombre + ' y ' : 'La ') + 'pone en proceso' + (desde ? ' desde el fin de la anterior' : ' ahora')} onClick={() => empezar(it, o.op, o.nombre)}>▶ Empezar</button></li>;
  return <div className="sugseg sigc" role="status"><div className="sugseg-h"><span className="sugseg-ic" aria-hidden="true">➡️</span><b>Finalizada: {sig.tNombre}</b><button className="btn ghost sm" onClick={onClose} aria-label="Cerrar">✕</button></div>
    <div className="sigc-cuerpo">{ops.filter((o, i) => !o.sigue || ops.findIndex(x => x.sigue && x.sigue.id === o.sigue.id) === i).map(o => <div key={o.op} className="sigc-op">
      {o.sigue ? <>
        <p><b>{ops.filter(x => x.sigue && x.sigue.id === o.sigue.id).map(x => x.nombre).join(' y ')}</b>: seguir con</p><ul>{fila(o.sigue, o, 0)}</ul>
        {o.luego.length > 0 && <small className="mut sigc-luego">Después: {o.luego.map(x => x.nombre).join(' · ')}</small>}
      </> : <>
        <p><b>{o.nombre}</b> no tiene más tareas asignadas.{o.sinOps ? ' No tiene operaciones cargadas (Configuración → Operarios).' : ' Tareas sin operario que puede hacer:'}</p>
        {!o.sinOps && (o.sug.every(n => !n.clases.length) ? <p className="mut">No hay tareas pendientes sin operario de {o.sug.map(n => operName(S, n.operacionId)).join(' ni de ')}.</p>
          : o.sug.map(n => <div key={n.nivel} className="sigc-niv"><h4>{['', 'Principal', 'Secundaria', 'Terciaria'][n.nivel]}: {operName(S, n.operacionId)}</h4>
            {n.rep.length > 0 && <div className="sigc-rep"><h5>🔁 Se repiten: hacelas todas juntas</h5>
              <ul>{n.rep.map(r => { const vivas = r.l.filter(x => vigente(x.id)).length;
                return <li key={r.k} className={'sigc-it sigc-rp' + (vivas ? '' : ' hecha')}><div className="sigc-tx"><b>{r.nombre}</b>
                  <small className="mut">{r.l.length} lugares · {fN(r.total)} {r.total === 1 ? 'unidad' : 'unidades'} en total{r.hh ? ` · ${fH(r.hh)}` : ''}</small>
                  <ul className="sigc-donde">{(mas['r' + o.op + r.k] ? r.l : r.l.slice(0, 3)).map(x => <li key={x.id}>{x.corto} · <b>{fN(x.cant)}</b></li>)}
                    {r.l.length > 3 && <li><button className="lnk" onClick={() => setMas({ ...mas, ['r' + o.op + r.k]: !mas['r' + o.op + r.k] })}>{mas['r' + o.op + r.k] ? 'Ver menos' : `y ${r.l.length - 3} más`}</button></li>}</ul></div>
                  <button className="btn sm pri-b" disabled={!vivas} title={`Empieza la primera y le asigna las otras a ${o.nombre}, una detrás de la otra`} onClick={() => empezarTodas(r, o.op, o.nombre)}>▶ Empezar todas ({vivas})</button></li>; })}</ul></div>}
            {!n.clases.length ? <small className="mut">Nada pendiente sin operario.</small> : n.clases.map(c => { const k = o.op + n.nivel + c.k, todo = mas[k], gs = todo ? c.grupos : c.grupos.slice(0, 4);
              return <div key={c.k} className="sigc-cl"><h5>{c.nom} <span className="mut">({c.n} {c.n === 1 ? 'pieza' : 'piezas'}{c.grupos.length > 1 ? ` en ${c.grupos.length} ${c.k === 'rep' ? 'productos' : c.k === 'proy' ? 'proyectos' : c.k === 'pv' ? 'casos' : 'trabajos'}` : ''})</span></h5>
                {gs.map((g, gi) => { const gk = k + '|' + g.k, abierto = ab[gk] !== undefined ? ab[gk] : gi === 0, kl = gk + '|l', l = mas[kl] ? g.l : g.l.slice(0, 4);
                  return <div key={g.k} className={'sigc-g' + (abierto ? ' ab' : '')}><button className="sigc-gh" aria-expanded={abierto} onClick={() => setAb({ ...ab, [gk]: !abierto })}>
                    <span className="sigc-fl" aria-hidden="true">{abierto ? '▾' : '▸'}</span><span className="sigc-gn"><b>{g.nom}</b>{g.sub && <small className="mut">{g.sub}</small>}</span><span className="sigc-gc">{g.l.length}</span></button>
                    {abierto && <><ul>{l.map(it => fila(it, o, n.nivel, true))}</ul>
                      {g.l.length > 4 && <button className="lnk sigc-mas" onClick={() => setMas({ ...mas, [kl]: !mas[kl] })}>{mas[kl] ? 'Ver menos' : `Ver las ${g.l.length}`}</button>}</>}</div>; })}
                {c.grupos.length > 4 && <button className="lnk" onClick={() => setMas({ ...mas, [k]: !todo })}>{todo ? 'Ver menos' : `Ver los ${c.grupos.length}`}</button>}</div>; })}</div>))}
      </>}</div>)}</div>
    <div className="row"><button className="btn sm" onClick={onClose}>Ahora no</button></div>
  </div>;
}
function PendProc({ ts, donde, ordenes }) {
  const { S, V, ui } = useApp(); const [ab, setAb] = useState(() => prefG('pend-proc', true)); const tog = () => { setAb(!ab); guardaG('pend-proc', !ab); };
  const [ver, setVer_] = useState(null);   // lista abierta debajo de los anillos: { q: 'piezas' | 'OV' | 'OC' | 'otra', op: id o null }
  const K = ['curso', 'pausa', 'proximo', 'pendiente'];
  const COL = Object.fromEntries(SECC.map(x => [x[0], x[2]])), LBL = Object.fromEntries(SECC.map(x => [x[0], x[1]]));
  const opOk = id => id && S.operaciones.some(o => o.id === id) ? id : '_';
  const g = {}, tot = { n: 0, c: {}, hh: 0 };
  ts.forEach(t => { const h = ppHoja(V, t); if (!h) return;
    const x = g[opOk(t.operacionId)] = g[opOk(t.operacionId)] || { n: 0, c: {}, hh: 0 }; [x, tot].forEach(y => { y.n += 1; y.c[h.k] = (y.c[h.k] || 0) + 1; y.hh += h.hh; }); });
  const cols = [...S.operaciones.map(o => [o.id, o.nombre]), ['_', 'Sin operación']].filter(([k]) => g[k]);
  if (!cols.length && !ordenes) return null;
  const pend = y => K.reduce((a, k) => a + (y.c[k] || 0), 0);
  const fila = (nom, y, total) => { const p = pend(y), pc = !y.n ? 0 : p === y.n ? 100 : !p ? 0 : Math.min(99, Math.max(1, Math.round(p / y.n * 100)));   // 99,9 % no se muestra como 100 %
    return <div key={nom} className={'pproc-f' + (total ? ' tot' : '') + (p ? '' : ' listo')}>
      <div className="pproc-l"><span>{nom}</span><span className="mut"><b>{fN(p)}</b> de {fN(y.n)} {y.n === 1 ? 'pieza' : 'piezas'} · {pc}%{p ? ` · ${fH(y.hh)} plan` : ' · todo finalizado'}</span></div>
      <div className="pproc-b" role="img" aria-label={`${nom}: ${fN(p)} de ${fN(y.n)} piezas sin finalizar`}>{K.map(k => y.c[k] ? <i key={k} style={{ width: y.c[k] / y.n * 100 + '%', background: COL[k] }} title={`${LBL[k]}: ${fN(y.c[k])} ${y.c[k] === 1 ? 'pieza' : 'piezas'}`} /> : null)}</div>
    </div>; };

  /* OV/OC: cada orden abierta va al proceso en el que está ahora: el de una pieza en proceso; si no, en pausa; si no, próxima a realizar;
     si no, el primer proceso que tiene pendiente (orden de Configuración → Operaciones). */
  const opIx = id => { const i = S.operaciones.findIndex(o => o.id === id); return i < 0 ? 999 : i; };
  const colOp = id => id === '_' ? 'var(--mut)' : PP_PAL[opIx(id) % PP_PAL.length];
  const nomOp = id => id === '_' ? 'Sin operación' : (S.operaciones.find(o => o.id === id) || {}).nombre || 'Sin operación';
  /* Anillos (25/11): tocar el centro o el título muestra abajo la lista completa; tocar un color (o su fila de la leyenda) muestra solo las de ese proceso. */
  const setVer = (q, op) => setVer_(v => v && v.q === q && v.op === op ? null : { q, op });
  const anillo = ({ q, nombre, sub, centro, centroSub, cnt, lista }) => { const N = Object.values(cnt).reduce((a, n) => a + n, 0); if (!N) return null;
    const segs = Object.keys(cnt).sort((a, b) => opIx(a) - opIx(b)), R = 46, L = 2 * Math.PI * R; let acc = 0;
    const on = ver && ver.q === q, opSel = on ? ver.op : null;
    return <div key={q} className={'pproc-a' + (on ? ' on' : '')}>
      <button className="pproc-at" onClick={() => setVer(q, null)} aria-pressed={on && !opSel} title="Ver la lista completa abajo"><b>{nombre}</b><span className="mut">{sub}</span></button>
      <div className="pproc-ac">
        <svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label={`${nombre}: ${segs.map(k => `${nomOp(k)} ${cnt[k]}`).join(', ')}`}>
          <circle cx="60" cy="60" r={R} fill="none" stroke="var(--line)" strokeWidth="16" />
          {segs.map(k => { const f = cnt[k] / N * L, el = <circle key={k} className={'pproc-seg' + (opSel && opSel !== k ? ' apag' : '')} cx="60" cy="60" r={R} fill="none" stroke={colOp(k)} strokeWidth={opSel === k ? 20 : 16} strokeDasharray={`${Math.max(0, f - (segs.length > 1 ? 1.5 : 0))} ${L}`} strokeDashoffset={-acc} transform="rotate(-90 60 60)" onClick={() => setVer(q, k)}><title>{`${nomOp(k)}: ${cnt[k]}${lista && lista[k] ? ' — ' + lista[k].join(', ') : ''} · tocá para ver la lista`}</title></circle>; acc += f; return el; })}
          <circle className="pproc-cen" cx="60" cy="60" r="36" onClick={() => setVer(q, null)}><title>Ver la lista completa abajo</title></circle>
          <text x="60" y="58" textAnchor="middle" className="pproc-an">{fN(centro)}</text><text x="60" y="75" textAnchor="middle" className="pproc-as">{centroSub}</text>
        </svg>
        <ul className="pproc-al">{segs.map(k => <li key={k}><button className={opSel === k ? 'on' : ''} onClick={() => setVer(q, k)} title={lista && lista[k] ? lista[k].join(', ') : 'Ver la lista abajo'}><i style={{ background: colOp(k) }} /><span>{nomOp(k)}</span><b>{fN(cnt[k])}</b><span className="mut">{Math.round(cnt[k] / N * 100)}%</span></button></li>)}</ul>
      </div>
    </div>; };
  // Cada orden abierta, con el proceso en el que está ahora y sus datos para la lista
  const ordAb = () => (ordenes || []).map(o => { const hs = o.ts.map(t => ({ t, h: ppHoja(V, t) })).filter(x => x.h), ab = hs.filter(x => x.h.k !== 'terminada');
    if (!ab.length) return null;
    ab.sort((a, b) => PP_ORD[a.h.k] - PP_ORD[b.h.k] || opIx(opOk(a.t.operacionId)) - opIx(opOk(b.t.operacionId)));
    const rs = o.ts.filter(t => !t.parentId), fin = rs.map(r => V.D[r.id] && V.D[r.id].fin).filter(Boolean).sort().pop(), ent = rs.map(r => r.entrega).filter(Boolean).sort()[0];
    return { o, tp: ppTipoOrd(o.orden), op: opOk(ab[0].t.operacionId), k: ab[0].h.k, cab: V.rootOf(ab[0].t), cliente: (rs.find(r => r.cliente) || {}).cliente, n: hs.length, nAb: ab.length, hh: ab.reduce((a, x) => a + x.h.hh, 0), fin, ent }; }).filter(Boolean);
  // Piezas sin finalizar (una pieza hecha en partes cuenta una vez)
  const pzAb = () => ts.map(t => ({ t, h: ppHoja(V, t) })).filter(x => x.h && x.h.k !== 'terminada');
  const estTag = k => <span className="pproc-est" style={{ '--c': COL[k] }}>{LBL[k]}</span>;
  const listaVer = () => { if (!ver) return null; const { q, op } = ver; const tit = (op ? nomOp(op) + ' · ' : '') + (q === 'piezas' ? 'piezas sin finalizar' : (q === 'otra' ? 'otras órdenes' : q) + ' abiertas');
    const cerrar = <button className="btn sm" onClick={() => setVer_(null)}>Cerrar lista</button>;
    if (q === 'piezas') { const l = pzAb().filter(x => !op || opOk(x.t.operacionId) === op).sort((a, b) => PP_ORD[a.h.k] - PP_ORD[b.h.k] || PRI[a.t.prioridad] - PRI[b.t.prioridad] || ((a.t.inicio || '9') < (b.t.inicio || '9') ? -1 : 1));
      return <div className="pproc-lst"><div className="sec-h"><b>{tit} <span className="cnt">{l.length}</span></b><span className="mut">tocá una fila para abrir la pieza</span>{cerrar}</div>
        <div className="scroll"><table className="tt pproc-tt"><thead><tr><th>OV/OC</th><th>Cliente</th><th>Pieza</th><th className="cc">Cant.</th><th className="cc">Estado</th><th className="cc">Operación</th><th>Operarios</th><th className="cc">Duración</th><th>Inicio</th></tr></thead>
          <tbody>{l.map(({ t, h }) => { const r = V.rootOf(t); return <tr key={t.id} className="clk" tabIndex={0} onClick={() => ui.modal({ k: 'task', id: t.id })} onKeyDown={e => { if (e.key === 'Enter') ui.modal({ k: 'task', id: t.id }); }}>
            <td>{r.orden || '—'}</td><td>{r.cliente || '—'}</td><td>{t.nombre}</td><td className="cc">{cantTxt(t)}</td><td className="cc">{estTag(h.k)}</td><td className="cc">{nomOp(opOk(t.operacionId))}</td><td>{t.ops.length ? t.ops.map(o => opName(S, o)).join(', ') : <span className="mut">sin asignar</span>}</td><td className="cc">{fH(h.hh)}</td><td>{fDT(t.inicio)}</td></tr>; })}</tbody></table></div></div>; }
    const l = ordAb().filter(x => x.tp === q && (!op || x.op === op)).sort((a, b) => PP_ORD[a.k] - PP_ORD[b.k] || String(a.o.orden).localeCompare(String(b.o.orden), 'es', { numeric: true }));
    return <div className="pproc-lst"><div className="sec-h"><b>{tit} <span className="cnt">{l.length}</span></b><span className="mut">tocá una fila para abrir la orden</span>{cerrar}</div>
      <div className="scroll"><table className="tt pproc-tt"><thead><tr><th>OV/OC</th><th>Cliente</th><th className="cc">Piezas abiertas</th><th className="cc">Proceso actual</th><th className="cc">Estado</th><th className="cc">HH pendientes</th><th className="cc">Entrega</th><th>Fin previsto</th></tr></thead>
        <tbody>{l.map(x => <tr key={x.cab.id + x.o.orden} className="clk" tabIndex={0} onClick={() => ui.modal({ k: 'task', id: x.cab.id })} onKeyDown={e => { if (e.key === 'Enter') ui.modal({ k: 'task', id: x.cab.id }); }}>
          <td><b>{x.o.orden || '(sin número)'}</b></td><td>{x.cliente || '—'}</td><td className="cc">{fN(x.nAb)} de {fN(x.n)}</td><td className="cc"><i className="pproc-dot" style={{ background: colOp(x.op) }} />{nomOp(x.op)}</td><td className="cc">{estTag(x.k)}</td><td className="cc">{fH(x.hh)}</td>
          <td className={'cc' + (x.ent && x.fin && x.fin.slice(0, 10) > x.ent ? ' c-bad' : '')}>{x.ent ? fD(x.ent) : '—'}</td><td>{x.fin ? fDT(x.fin) : '—'}</td></tr>)}</tbody></table></div></div>; };
  /* Repuestos: los cuatro anillos juntos (Piezas, OV, OC y Otras órdenes), cada uno con su lista de abajo. */
  const anillosTodos = () => {
    const os = ordAb(), cnt = { OV: {}, OC: {}, otra: {} }, lista = { OV: {}, OC: {}, otra: {} };
    os.forEach(x => { cnt[x.tp][x.op] = (cnt[x.tp][x.op] || 0) + 1; (lista[x.tp][x.op] = lista[x.tp][x.op] || []).push(x.o.orden || '(sin número)'); });
    const hay = ['OV', 'OC', 'otra'].filter(tp => Object.keys(cnt[tp]).length);
    const pz = pzAb(), cntPz = {};
    pz.forEach(x => { const k = opOk(x.t.operacionId); cntPz[k] = (cntPz[k] || 0) + 1; });
    if (!pz.length && !hay.length) return <p className="mut">No hay piezas ni órdenes abiertas.</p>;
    return <>
      <div className="pproc-ag">
        {pz.length ? anillo({ q: 'piezas', nombre: 'Piezas sin finalizar', sub: `${fN(pz.length)} de ${fN(tot.n)} ${tot.n === 1 ? 'pieza' : 'piezas'} · ${fH(pz.reduce((a, x) => a + x.h.hh, 0))} plan`, centro: pz.length, centroSub: 'sin finalizar', cnt: cntPz }) : null}
        {hay.map(tp => { const N = Object.values(cnt[tp]).reduce((a, n) => a + n, 0), nombre = tp === 'otra' ? 'Otras órdenes' : tp;
          return anillo({ q: tp, nombre: nombre + ' abiertas', sub: `${fN(N)} ${N === 1 ? 'orden' : 'órdenes'} con piezas sin finalizar`, centro: N, centroSub: tp === 'otra' ? 'abiertas' : tp + ' abiertas', cnt: cnt[tp], lista: lista[tp] }); })}
      </div>
      {listaVer()}
      <p className="legend">Piezas: cada pieza cuenta una vez (sin importar la cantidad), en su operación. Órdenes: cada orden cuenta una vez, en el proceso en el que está ahora: el de una pieza en proceso; si no hay, en pausa; si no, próxima a realizar; si no, el primer proceso que tiene pendiente (orden de Configuración → Operaciones).{os.some(x => x.tp === 'otra') ? ' "Otras órdenes" son las que no empiezan con OV ni OC.' : ''} Tocá el centro de un anillo para ver su lista completa abajo, o un color para ver solo las de ese proceso.</p>
    </>;
  };
  const totOrd = ordenes ? ordenes.filter(o => o.ts.some(t => { const h = ppHoja(V, t); return h && h.k !== 'terminada'; })).length : 0;
  return <section className="pproc">
    <div className="sec-h"><button className="dgrp-t" onClick={tog} aria-expanded={ab}><span className="car">{ab ? '▾' : '▸'}</span><b>Pendientes por proceso</b></button>
      <span className="mut">{ordenes ? `${fN(pend(tot))} de ${fN(tot.n)} piezas · ${fN(totOrd)} ${totOrd === 1 ? 'orden abierta' : 'órdenes abiertas'} · ${donde}` : `${fN(pend(tot))} de ${fN(tot.n)} piezas sin finalizar ${donde}`}</span></div>
    {ab && (ordenes ? anillosTodos() : <><div className="pproc-g">{cols.map(([k, nom]) => fila(nom, g[k]))}{cols.length > 1 && fila('Total', tot, true)}</div>
      <p className="legend pproc-ley">{K.map(k => <span key={k}><i style={{ background: COL[k] }} />{LBL[k]}</span>)}<span><i className="fin" />Finalizadas</span> · la barra completa es el total de piezas de cada proceso (cada pieza cuenta una vez, sin importar la cantidad)</p></>)}
  </section>;
}

/* Pendientes y en proceso de un proyecto o caso, en secciones por estado. Cada sección muestra sus piezas con los ensamblajes que las contienen. */
function SeccEstado({ roots, vis, tabla }) {
  const { V } = useApp(); const [plg, tog] = usePlegados('proy-grupos');
  const hojas = hojasActivas(V, roots, vis);
  const secs = SECC.map(([k, l, c]) => { const n = hojas.filter(t => claseT(t) === k).length; if (!n) return null;
    const memo = new Map(); const tiene = t => { if (memo.has(t.id)) return memo.get(t.id); const r = (!vis || vis(t)) && ((!V.D[t.id].parent && t.estado !== 'terminada' && claseT(t) === k) || (V.kids[t.id] || []).some(tiene)); memo.set(t.id, r); return r; };
    return <GrupoEstado key={k} k={k} l={l} c={c} n={n} plg={plg} tog={tog} nota={k === 'pausa' && <span className="mut">empezadas que no se están haciendo ahora, pausadas o frenadas</span>}>{tabla(tiene)}</GrupoEstado>; }).filter(Boolean);
  return secs.length ? <>{secs}</> : <Vacio ic="ok" chico t="No hay piezas pendientes ni en proceso" />;
}

// Exportar un proyecto (o caso de Post Venta / Taller) a Excel para analizar tiempos y costos de fabricación.
// Hojas: Resumen, Piezas (el árbol con tiempos y costos), Por operación y Por operario. Costos en USD con las tarifas y precios vigentes.
function exportarProyecto(S, V, p, toast, STK) {
  if (!window.XLSX) { toast('No se pudo cargar el generador de Excel'); return; }
  const X = window.XLSX, wb = X.utils.book_new(), n2 = v => Math.round((Number(v) || 0) * 100) / 100, vacio = v => v > 0 ? n2(v) : '';
  const roots = S.tareas.filter(t => t.proyId === p.id && !t.parentId), filas = flatten(roots, V, new Set());
  if (!filas.length) { toast('El proyecto no tiene piezas para exportar'); return; }
  // costo del trabajo propio de cada pieza (sin las hijas), con las horas reales y con las planificadas
  const propio = {}; filas.forEach(({ t }) => { const r = V.D[t.id]; if (r.parent) return; const base = { nombre: t.nombre, cant: t.cant, operacionId: t.operacionId, material: t.material, peso: t.peso };
    const real = E.costo(S, { ...base, hh: esTerc(t) ? 0 : Number(t.hhReal) || 0, hhExtra: esTerc(t) ? 0 : Number(t.hhExtra) || 0 }, STK), vh = E.valorHora(S, t.nombre, t.operacionId);
    propio[t.id] = { hh: Number(t.hh) || 0, hhReal: esTerc(t) ? 0 : Number(t.hhReal) || 0, mo: real.mo, moPlan: vh ? (Number(t.hh) || 0) * vh.valor : 0, mat: real.mat, peso: real.peso, m: real.m, matNom: real.matNom, fuente: real.fuente, vh, falta: Number(t.hhReal) > 0 && !esTerc(t) ? real.falta : [], fin: t.estado === 'terminada' }; });
  const sumSub = id => { const own = propio[id] ? [propio[id]] : []; const ch = (V.kids[id] || []).map(c => sumSub(c.id)); const l = [...own, ...ch];
    return { hh: l.reduce((a, x) => a + x.hh, 0), hhReal: l.reduce((a, x) => a + x.hhReal, 0), mo: l.reduce((a, x) => a + x.mo, 0), moPlan: l.reduce((a, x) => a + x.moPlan, 0), mat: l.reduce((a, x) => a + x.mat, 0), peso: l.reduce((a, x) => a + (x.peso || 0), 0), falta: [...new Set(l.flatMap(x => x.falta))] }; };
  const piezas = filas.map(({ t, depth, hasKids }) => { const r = V.D[t.id], k = E.claveCod(t.nombre), cant = Math.max(1, Number(t.cant) || 1), x = hasKids ? sumSub(t.id) : propio[t.id];
    const fin = r.estado === 'terminada', h = !hasKids ? E.historial(S, t.nombre) : null, pr = propio[t.id], tot = x.mo + x.mat;
    return { Nivel: depth + 1, Pieza: '   '.repeat(depth) + t.nombre, Código: /^TPF/i.test(k) ? k : '', Fila: hasKids ? (r.parent ? 'Grupo (suma de hijas)' : 'Ensamblaje (propio + hijas)') : 'Pieza', Cantidad: cant,
      Operación: r.parent ? '' : operName(S, t.operacionId), Operarios: r.parent ? '' : (t.ops || []).map(o => opName(S, o)).join(', '), Estado: esTerc(t) ? 'tercerizada' : estTxt(r.estado),
      Inicio: r.inicio ? r.inicio.replace('T', ' ') : '', Fin: r.fin ? r.fin.replace('T', ' ') : '',
      'HH plan': n2(x.hh), 'HH reales': n2(x.hhReal), 'HH reales por unidad': x.hhReal > 0 ? n2(x.hhReal / cant) : '',
      'Diferencia real − plan (h)': fin && x.hh > 0 && x.hhReal > 0 ? n2(x.hhReal - x.hh) : '', 'Desvío %': fin && x.hh > 0 && x.hhReal > 0 ? Math.round((x.hhReal - x.hh) / x.hh * 100) : '',
      'Tiempo estándar (h/u)': h ? n2(h.porUnidad) : '', 'Veces fabricada': h ? h.n : '',
      'Valor hora (USD)': pr && pr.vh ? n2(pr.vh.valor) : '', 'Costo MO plan (USD)': vacio(x.moPlan), 'Costo MO real (USD)': vacio(x.mo),
      Material: pr && pr.matNom ? pr.matNom + (pr.fuente === 'generico' ? ' (precio genérico)' : '') : '', 'Peso (kg)': vacio(x.peso), 'Costo material (USD)': vacio(x.mat), 'Costo total (USD)': vacio(tot), 'Costo por unidad (USD)': tot > 0 ? n2(tot / cant) : '',
      'Falta para el costo': esTerc(t) ? 'tercerizada (sin costo de planta)' : x.falta.join(', ') }; });
  // por operación y por operario: solo trabajo propio (sin sumar dos veces los grupos)
  const own = filas.filter(({ t }) => propio[t.id]).map(({ t }) => ({ t, x: propio[t.id] }));
  const porOp = {}; own.forEach(({ t, x }) => { const g = porOp[t.operacionId || ''] = porOp[t.operacionId || ''] || { n: 0, nf: 0, hh: 0, hhReal: 0, hhF: 0, hhRF: 0, mo: 0 };
    g.n++; g.hh += x.hh; g.hhReal += x.hhReal; g.mo += x.mo; if (x.fin && x.hhReal > 0) { g.nf++; g.hhF += x.hh; g.hhRF += x.hhReal; } });
  const opsH = Object.entries(porOp).map(([id, g]) => ({ Operación: id ? operName(S, id) : 'Sin operación', Piezas: g.n, Finalizadas: g.nf, 'HH plan': n2(g.hh), 'HH reales': n2(g.hhReal),
    'HH plan (finalizadas)': n2(g.hhF), 'HH reales (finalizadas)': n2(g.hhRF), 'Desvío % (finalizadas)': g.hhF > 0 ? Math.round((g.hhRF - g.hhF) / g.hhF * 100) : '', 'Costo MO real (USD)': n2(g.mo) })).sort((a, b) => b['HH reales'] - a['HH reales']);
  const porOpe = {}; own.forEach(({ t, x }) => { const ops = (t.ops || []).length ? t.ops : ['']; ops.forEach(o => { const g = porOpe[o] = porOpe[o] || { n: 0, hh: 0, hhReal: 0 }; g.n++; g.hh += x.hh / ops.length; g.hhReal += x.hhReal / ops.length; }); });
  const opeH = Object.entries(porOpe).map(([id, g]) => ({ Operario: id ? opName(S, id) : 'Sin asignar', Piezas: g.n, 'HH plan': n2(g.hh), 'HH reales': n2(g.hhReal) })).sort((a, b) => b['HH reales'] - a['HH reales']);
  const T = own.reduce((a, { x }) => ({ hh: a.hh + x.hh, hhReal: a.hhReal + x.hhReal, mo: a.mo + x.mo, moPlan: a.moPlan + x.moPlan, mat: a.mat + x.mat }), { hh: 0, hhReal: 0, mo: 0, moPlan: 0, mat: 0 });
  const prev = Math.max(0, Number(p.hhPrevias) || 0), nFin = own.filter(o => o.x.fin).length, inco = own.filter(o => o.x.hhReal > 0 && o.x.falta.length).length;
  const ini = filas.map(f => V.D[f.t.id].inicio).filter(Boolean).sort()[0], finP = filas.map(f => V.D[f.t.id].fin).filter(Boolean).sort().pop();
  const res = [['Proyecto', p.nombre], ['Exportado', E.today()], ['Entrega', p.entrega || ''], ['Inicio', ini ? ini.slice(0, 10) : ''], ['Fin (real o planificado)', finP ? finP.slice(0, 10) : ''], [],
    ['Piezas con trabajo propio', own.length], ['Finalizadas', nFin], ['Avance %', Math.round((roots.reduce((a, t) => a + V.D[t.id].hh * V.D[t.id].avance, 0) / (roots.reduce((a, t) => a + V.D[t.id].hh, 0) || 1)))], [],
    ['HH planificadas', n2(T.hh)], ['HH reales cargadas en las piezas', n2(T.hhReal)], ['HH reales previas (del proyecto)', n2(prev)], ['HH reales totales', n2(T.hhReal + prev)], [],
    ['Costo mano de obra planificado (USD)', n2(T.moPlan)], ['Costo mano de obra real (USD)', n2(T.mo)], ['Costo material de las piezas con ficha (USD)', n2(T.mat)], ['Costo total calculado (USD)', n2(T.mo + T.mat)], [],
    ['Notas'], ['• Costos con las tarifas de Configuración y el precio de cada ítem de StockApp (el último de ComprasApp; los cargados en $ se pasan a USD con el dólar de StockApp).'], ['• "(precio genérico)": pieza sin ítem de StockApp con precio; usa el material genérico de Configuración × peso.'], ['• Las HH reales previas se exportan solo como dato (sin costo): asignales vos el valor que corresponda.'],
    ['• Las tercerizadas no suman horas ni costo de planta.'], ['• Una tarea con el cronómetro corriendo suma sus horas recién al pausarla o finalizarla.'], ['• En "Por operario", las horas de una pieza con varios operarios se reparten en partes iguales.'],
    ...(inco ? [[`• ${inco} pieza(s) con horas tienen el costo incompleto: ver la columna "Falta para el costo" en Piezas.`]] : [])];
  const hoja = (rows, anchos) => { const ws = X.utils.json_to_sheet(rows); ws['!cols'] = anchos.map(w => ({ wch: w })); ws['!autofilter'] = { ref: ws['!ref'] }; return ws; };
  const wr = X.utils.aoa_to_sheet(res); wr['!cols'] = [{ wch: 44 }, { wch: 22 }];
  X.utils.book_append_sheet(wb, wr, 'Resumen');
  X.utils.book_append_sheet(wb, hoja(piezas, [6, 48, 24, 24, 9, 20, 22, 14, 16, 16, 9, 9, 10, 12, 9, 12, 9, 10, 12, 12, 18, 9, 12, 12, 12, 30]), 'Piezas');
  X.utils.book_append_sheet(wb, hoja(opsH, [24, 8, 11, 10, 10, 14, 14, 14, 14]), 'Por operación');
  X.utils.book_append_sheet(wb, hoja(opeH, [26, 8, 10, 10]), 'Por operario');
  const nom = (p.nombre || 'proyecto').replace(/[\\/:*?"<>|]+/g, '').trim().slice(0, 60) || 'proyecto';
  saveFile(`${nom} - tiempos y costos ${E.today()}.xlsx`, X.write(wb, { type: 'array', bookType: 'xlsx' }), toast);
}

function Proyectos({ pv = false, tl = false }) {
  const { S, V, up, ui, pm, STK } = useApp(); const clase = pv ? 'pv' : tl ? 'tl' : 'proy', caso = pv || tl; const lista = S.proyectos.filter(x => E.claseP(x) === clase), activos = lista.filter(x => !x.terminado), terminados = lista.filter(x => x.terminado), LK = 'produccionapp-' + clase + '-actual'; const movil = useMovil(); const [vistaM, setVistaM] = useState(() => prefG('movil-vista', 'lista')); const [masM, setMasM] = useState(false); const [pid, setPid0] = useState(() => { try { return localStorage.getItem(LK) || null; } catch (e) { return null; } });
  const setPid = id => { setPid0(id); try { id ? localStorage.setItem(LK, id) : localStorage.removeItem(LK); } catch (e) { } if (typeof window.scrollTo === 'function') window.scrollTo({ top: 0 }); };
  useEffect(() => { const k = e => { if (!e.altKey || e.ctrlKey || e.metaKey) return; const n = Number(e.key); if (n >= 1 && n <= 9 && activos[n - 1]) { e.preventDefault(); setPid(activos[n - 1].id); } else if (e.key === '0') { e.preventDefault(); setPid(null); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [S.proyectos, pv, tl]); const [vp, setVp] = useVistaProc(); const [col, tog, setCol] = useSet(); const [det, setDet] = useState(null); const [hhv, setHhv] = useState('padre'); const [altoG, setAltoG] = useState('completo'); const [q, setQ] = useState(''); const [verFin, setVerFin] = useState(() => prefG('verfin', false)); const [verTerm, setVerTerm] = useState(() => prefG('verterm' + (caso ? '-' + clase : ''), false));
  useEffect(() => { if (pid) setAltoG(prefG('alto-' + pid, 'completo')); }, [pid]);
  const p = lista.find(x => x.id === pid);
  const info = pr => { const ts = S.tareas.filter(t => t.proyId === pr.id), rs = ts.filter(t => !t.parentId).map(t => V.D[t.id]); const hh = rs.reduce((a, r) => a + r.hh, 0);
    return { ts, hh, av: hh ? rs.reduce((a, r) => a + r.hh * r.avance, 0) / hh : 0, prev: Math.max(0, Number(pr.hhPrevias) || 0), real: Math.max(0, Number(pr.hhPrevias) || 0) + rs.reduce((a, r) => a + r.hhReal, 0), ini: rs.map(r => r.inicio).filter(Boolean).sort()[0], fin: rs.map(r => r.fin).filter(Boolean).sort().pop() }; };
  const nuevo = () => { const id = E.uid(); up(s => ({ ...s, proyectos: [...s.proyectos, { id, nombre: caso ? 'Caso nuevo' : 'Proyecto nuevo', ini: pv ? 'PV' : tl ? 'TL' : 'NVO', color: ACCENTS[s.proyectos.length % ACCENTS.length], entrega: '', ...(pv ? { pv: true } : tl ? { tl: true } : {}) }] })); setPid(id); };
  const tabs = <ProyTabs pid={p ? pid : null} setPid={setPid} info={info} lista={lista} />;
  const tarjeta = pr => { const i = info(pr); const late = !pr.terminado && pr.entrega && i.fin && i.fin.slice(0, 10) > pr.entrega; return <button key={pr.id} className={'pcard' + (pr.terminado ? ' term' : '')} style={{ '--c': pr.color }} onClick={() => setPid(pr.id)}>
    <span className="chip">{pr.ini}</span><b>{pr.nombre}</b>
    <span className="pline"><Bar v={i.av} color={pr.color} /> {Math.round(i.av)}%</span>
    <span className="mut">{fD(i.ini && i.ini.slice(0, 10))} → {fD(i.fin && i.fin.slice(0, 10))} · {fN(i.hh)} HH</span>
    {pr.terminado ? <span className="tag ok">✓ terminado{pr.terminadoEl ? ` el ${fD(pr.terminadoEl)}` : ''}</span> : pr.entrega && <span className={'tag ' + (late ? 'bad' : '')}>{late ? `se pasa ${E.diffDays(pr.entrega, i.fin.slice(0, 10))} d de la entrega` : `entrega ${fD(pr.entrega)}`}</span>}
  </button>; };
  if (!p) return <div className="view">{tabs}<section>
    <div className="sec-h"><h2>{pv ? 'Post Venta' : tl ? 'Taller' : 'En proceso'}</h2><div className="row">{caso && <button className="btn" onClick={() => ui.modal({ k: 'plan', alcance: clase })}>Planificar todos los casos</button>}<button className="btn pri-b" onClick={nuevo}>{caso ? '+ Caso' : '+ Proyecto'}</button></div></div>
    <div className="pcards">{activos.map(tarjeta)}
      {lista.length === 0 && <Vacio ic="caja" t={pv ? 'Todavía no hay casos de post venta' : tl ? 'Todavía no hay trabajos de taller' : 'Todavía no hay proyectos'}>{pv ? 'Creá el primero con "+ Caso": puede ser un cliente, un equipo o un reclamo.' : tl ? 'Creá el primero con "+ Caso": trabajos para nuestro propio taller (mantenimiento, mejoras, orden), sin OV ni OC.' : 'Creá el primero con el botón de arriba.'}</Vacio>}
      {lista.length > 0 && activos.length === 0 && <Vacio ic="caja" chico t={caso ? 'Todos los casos están terminados' : 'Todos los proyectos están terminados'} />}</div>
    {terminados.length > 0 && <div className="termsec"><div className="sec-h"><button className="dgrp-t fin-t" onClick={() => { setVerTerm(!verTerm); guardaG('verterm' + (caso ? '-' + clase : ''), !verTerm); }}><span className="car">{verTerm ? '▾' : '▸'}</span><h2>Terminados <span className="cnt ok">{terminados.length}</span></h2></button></div>
      {verTerm && <div className="pcards">{terminados.map(tarjeta)}</div>}</div>}
  </section><PendProc donde={caso ? 'en los casos sin terminar' : 'en los proyectos sin terminar'} ts={S.tareas.filter(t => t.tipo === 'proy' && activos.some(x => x.id === t.proyId))} />{pv && <RegistroPV ts={S.tareas.filter(t => t.tipo === 'proy' && lista.some(x => x.id === t.proyId))} conCaso />}<Proximas filtro={t => t.tipo === 'proy' && lista.some(x => x.id === t.proyId)} donde={pv ? 'en post venta' : tl ? 'en el taller' : 'en proyectos'} /></div>;
  const i = info(p); const setP = (k, v) => up(s => ({ ...s, proyectos: s.proyectos.map(x => x.id === p.id ? { ...x, [k]: v } : x) }));
  const roots = i.ts.filter(t => !t.parentId);
  const qn = q.trim().toLowerCase(); let visQ = null, nQ = 0;
  if (qn) { const ok = new Set(); i.ts.forEach(t => { if (((t.codigo || '') + ' ' + t.nombre).toLowerCase().includes(qn)) { nQ++; ok.add(t.id); let x = t, g = 0; while (x.parentId && g++ < 50) { ok.add(x.parentId); x = V.byId[x.parentId] || {}; } E.descendants(S, t.id).forEach(d => ok.add(d)); } }); visQ = t => ok.has(t.id); }
  const lotes = []; if (qn) { const gs = {}; i.ts.forEach(t => { if (V.D[t.id].parent || !((t.codigo || '') + ' ' + t.nombre).toLowerCase().includes(qn)) return; const k = claveP(t); (gs[k] = gs[k] || { k, nom: t.codigo || claveP(t).replace(/^N:/, ''), ids: [] }).ids.push(t.id); }); Object.values(gs).filter(g => g.ids.length > 1).slice(0, 6).forEach(g => lotes.push(g)); }
  const colV = qn ? new Set() : col; const ord = ordenProy(S); const rows = flatten(roots, V, colV, visQ, ord);
  const fin = id => V.D[id].estado === 'terminada';
  const conFin = id => fin(id) || (V.kids[id] || []).some(c => conFin(c.id));
  const visAct = t => (!visQ || visQ(t)) && (!fin(t.id) || (V.kids[t.id] || []).length > 0 || parteDePiezaAbierta(S, t)), visFin = t => (!visQ || visQ(t)) && conFin(t.id);
  const nFin = i.ts.filter(t => !V.D[t.id].parent && fin(t.id)).length, nAct = i.ts.filter(t => !V.D[t.id].parent && !fin(t.id)).length;
  const meses = {}; i.ts.forEach(t => { const r = V.D[t.id]; if (r.parent) return; const n = Math.max(1, t.ops.length); r.segs.forEach(s => { const m = s.d.slice(0, 7); meses[m] = (meses[m] || 0) + (s.h + (s.xe || 0)) * n; }); });
  const mk = Object.keys(meses).sort(), mmax = Math.max(1, ...Object.values(meses));
  const late = p.entrega && i.fin && i.fin.slice(0, 10) > p.entrega;
  // teléfono: resumen corto, selector de vista y datos del proyecto plegados
  const hoyD = E.today(), nowM = E.nowDT();
  const hojas = i.ts.filter(t => !V.D[t.id].parent), nAtr = hojas.filter(t => atrasadaT(V, t, nowM)).length, nFren = hojas.filter(t => E.estaFrenada(t)).length;
  const rA = [i.ini && i.ini.slice(0, 10), hoyD].filter(Boolean).sort()[0], rB = [i.fin && i.fin.slice(0, 10), p.entrega, hoyD].filter(Boolean).sort().pop();
  const rango = { a: rA, dias: E.diffDays(rA, rB) + 1, hoy: hoyD, ent: p.entrega || null };
  const diasEnt = p.entrega ? E.diffDays(hoyD, p.entrega) : null;
  const pvForm = <><label>Cliente<input id="p-cli" value={p.cliente || ''} onChange={e => setP('cliente', e.target.value)} /></label><label>Equipo / N° de serie<input id="p-eq" value={p.equipo || ''} onChange={e => setP('equipo', e.target.value)} placeholder="equipo y serie" /></label><label>OV original<input id="p-ov" value={p.ov || ''} onChange={e => setP('ov', e.target.value)} /></label></>;
  const vistaMov = v => { setVistaM(v); guardaG('movil-vista', v); };
  const buscador = <div className="pbusca"><input data-busca type="search" placeholder="Buscar pieza por código o descripción" title="Atajo: Ctrl + B" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar pieza" />{!qn && <span className="mut kbdh">Ctrl + B</span>}{qn && <span className="mut">{nQ ? `${nQ} ${nQ === 1 ? 'pieza encontrada' : 'piezas encontradas'}` : 'Ninguna pieza coincide'}</span>}{qn && <button className="btn sm" onClick={() => setQ('')}>Limpiar</button>}
      {lotes.map(g => <button key={g.k} className="btn sm pri-b" title="Editar a la vez todas las veces que aparece esta pieza en el proyecto" onClick={() => ui.modal({ k: 'lote', ids: g.ids, titulo: g.nom })}>✎ Editar en lote: {g.nom} (×{g.ids.length})</button>)}</div>;
  const ganttSec = <section><div className="sec-h"><div className="row"><h2>Árbol de piezas y Gantt</h2><div className="seg">{[['oculto', 'Oculto', 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-3 4M6.6 6.6C4.4 8 2.8 10 2 12c1 2.5 5 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2'], ['compacto', 'Compacto', 'M4 9h16M4 15h16M12 3v3l-2-2M12 3l2 2M12 21v-3l-2 2M12 21l2-2'], ['completo', 'Completo', 'M4 4h16v16H4zM4 9h16M4 14h16']].map(([k, l, d]) => <button key={k} className={altoG === k ? 'on' : ''} onClick={() => { setAltoG(k); guardaG('alto-' + p.id, k); }}><svg viewBox="0 0 24 24"><path d={d} /></svg>{l}</button>)}</div></div>
        {altoG !== 'oculto' && <span className="mut legend"><i className="lg t" />hoy <i className="lg d" />entrega</span>}</div>
      {altoG === 'oculto' ? <p className="mut">Oculto ({rows.length} {rows.length === 1 ? 'fila' : 'filas'}). Elegí Compacto o Completo para verlo.</p>
        : <Gantt rows={rows} ts={i.ts} pv={pv} entrega={p.entrega} color={p.color} collapsed={colV} toggle={tog} alto={altoG} todo={c => setCol(c ? new Set(i.ts.filter(t => (V.kids[t.id] || []).length).map(t => t.id)) : new Set())} />}</section>;
  const tablas = <><section><div className="sec-h"><h2>Pendientes y en proceso <span className="cnt">{nAct}</span></h2><VistaSel v={vp} set={setVp} /><span className="mut">Mayús + Espacio (Shift + Space) marca la fila · en la casilla alcanza con Espacio</span></div>{vp === 'proceso' ? <TableroProc roots={roots} vis={visAct} tabla={(rs, v) => <TaskTable roots={rs} tipo="proy" vis={v} collapsed={colV} toggle={tog} orden={ord} />} /> : <SeccEstado roots={roots} vis={visAct} tabla={v => <TaskTable roots={roots} tipo="proy" vis={v} collapsed={colV} toggle={tog} orden={ord} />} />}</section>
    <PiezasSumadas ts={i.ts} visQ={visQ} />
    <section className="finsec"><div className="sec-h"><button className="dgrp-t fin-t" onClick={() => { setVerFin(!verFin); guardaG('verfin', !verFin); }}><span className="car">{verFin ? '▾' : '▸'}</span><h2>Finalizadas <span className="cnt ok">{nFin}</span></h2></button></div>
      {verFin && (nFin ? <TaskTable roots={roots} tipo="proy" vis={visFin} collapsed={colV} toggle={tog} orden={ord} conFin /> : <Vacio ic="reloj" chico t="Todavía no hay piezas finalizadas en este proyecto" />)}</section></>;
  const kpis = <div className="kpis">
        <Kpi l="Avance" v={Math.round(i.av) + '%'} s={`${fN(i.hh * i.av / 100)} de ${fN(i.hh)} HH`} onClick={() => setDet(det === 'av' ? null : 'av')} on={det === 'av'} />
        <Kpi l="Inicio proyectado" v={fD(i.ini && i.ini.slice(0, 10))} /><Kpi l="Fin proyectado" v={fD(i.fin && i.fin.slice(0, 10))} tone={late ? 'bad' : ''} s={late ? `${E.diffDays(p.entrega, i.fin.slice(0, 10))} d después de la entrega` : p.entrega ? `entrega ${fD(p.entrega)}` : ''} />
        <Kpi l="HH reales cargadas" v={fH(i.real)} s={`plan a la fecha ${fN(i.hh * i.av / 100)} h${i.prev > 0 ? ` · incluye ${fN(i.prev)} h previas` : ''}`} onClick={() => setDet(det === 'hh' ? null : 'hh')} on={det === 'hh'} />
        <div className="kpi grow"><span>Horas-hombre por mes</span><div className="mbars">{mk.length === 0 && <em>Sin tareas programadas</em>}{mk.map(m => <div key={m} title={`${fN(meses[m])} HH`}><i style={{ height: Math.max(4, meses[m] / mmax * 44), background: p.color }} /><small>{E.MESES[Number(m.slice(5)) - 1]}</small><small className="v">{Math.round(meses[m])}</small></div>)}</div></div>
      </div>;
  const datosForm = <div className="form inline">
        <label>Nombre<input id="p-nom" value={p.nombre} onChange={e => setP('nombre', e.target.value)} /></label>
        <label>Iniciales<input id="p-ini" className="w4" maxLength="4" value={p.ini} onChange={e => setP('ini', e.target.value.toUpperCase())} /></label>
        <label>Color<input id="p-col" type="color" value={p.color} onChange={e => setP('color', e.target.value)} /></label>
        <label>{pv ? 'Fecha comprometida de envío' : 'Entrega comprometida'}<input id="p-ent" type="date" value={p.entrega || ''} onChange={e => setP('entrega', e.target.value)} /></label>
        {p.terminado && <label>Terminado el<input id="p-term" type="date" value={p.terminadoEl || ''} max={E.today()} onChange={e => setP('terminadoEl', e.target.value)} /></label>}
        <label title="Horas-hombre reales que el proyecto ya llevaba antes de cargarlas en la app (punto de partida). Se suman a las HH reales; las que cargues en las piezas se suman encima.">HH reales previas<input id="p-hprev" className="w4" style={{ width: 110 }} type="number" min="0" step="0.5" placeholder="0" value={p.hhPrevias ?? ''} onChange={e => setP('hhPrevias', e.target.value)} onBlur={e => { const n = Math.max(0, Number(e.target.value) || 0); if (typeof p.hhPrevias === 'string' || n !== (p.hhPrevias || 0)) setP('hhPrevias', n); }} /></label>
        {pv && pvForm}
        <label className="chk etp" title="Dentro de cada ensamblaje, cada etapa (corte, lijado, plegado, mecanizado, soldadura…) espera a que terminen las anteriores. El orden de las etapas se define en Configuración → Operaciones."><input type="checkbox" checked={!!p.etapas} onChange={e => setP('etapas', e.target.checked)} /> Desplazar por etapas de fabricación</label>
        {p.etapas && <button className="btn" onClick={() => { let n = 0; up(s => { const r = E.acomodarEtapas(s, p.id); n = r.n; return r.S; }); ui.toast(n ? `${n} ${n === 1 ? 'tarea corrida' : 'tareas corridas'} para respetar el orden de las etapas` : 'Ya estaba todo en orden de etapas'); }}>Acomodar por etapas</button>}
        {i.ts.some(t => t.pos !== undefined && t.pos !== null) && <button className="btn" title="Borra el orden manual (▲▼) y vuelve a ordenar por etapa" onClick={() => up(s => ({ ...s, tareas: s.tareas.map(t => t.proyId === p.id && t.pos !== undefined && t.pos !== null ? { ...t, pos: null } : t) }))}>Ordenar por etapa</button>}
        <button className={'btn ' + (p.terminado ? 'warn-b' : 'ok-b')} title={p.terminado ? 'Vuelve a mostrarlo en las pestañas' : 'Lo saca de las pestañas y lo guarda en Terminados; no se pierde ningún dato'} onClick={() => { const nt = !p.terminado; ui.confirmar({ titulo: nt ? (caso ? '¿Marcar el caso como terminado?' : '¿Marcar el proyecto como terminado?') : (caso ? '¿Reabrir el caso?' : '¿Reabrir el proyecto?'), texto: nt ? `“${p.nombre}” se va a la sección Terminados y deja de aparecer entre los activos. Los datos no se pierden y lo podés reabrir cuando quieras.` : `“${p.nombre}” vuelve a la lista de activos.`, si: nt ? 'Sí, marcar como terminado' : 'Sí, reabrir', fecha: nt ? E.today() : undefined, onSi: f => { up(s => ({ ...s, proyectos: s.proyectos.map(x => x.id === p.id ? { ...x, terminado: nt, terminadoEl: nt ? (f || E.today()) : '' } : x) })); if (nt) setPid(null); ui.toast(nt ? `${p.nombre} pasó a Terminados. Podés deshacerlo arriba.` : `${p.nombre} volvió a los activos.`); } }); }}>{p.terminado ? '↩ Reabrir' : '✓ Marcar como terminado'}</button>
        <button className="btn danger" onClick={() => { const nt = S.tareas.filter(t => t.proyId === p.id).length; ui.confirmar({ titulo: caso ? '¿Borrar el caso?' : '¿Borrar el proyecto?', texto: `Se borra “${p.nombre}”${nt ? ` y sus ${nt} tarea${nt === 1 ? '' : 's'}` : ''}. Si solo terminó, mejor usá “Marcar como terminado”. Podés deshacerlo arriba.`, si: 'Sí, borrar', peligro: true, onSi: () => { up(s => ({ ...s, proyectos: s.proyectos.filter(x => x.id !== p.id), tareas: s.tareas.filter(t => t.proyId !== p.id) })); setPid(null); ui.toast('Proyecto borrado. Podés deshacerlo arriba.'); } }); }}>Borrar proyecto</button>
      </div>;
  const tablasMovil = <><section><div className="sec-h"><h2>Pendientes y en proceso <span className="cnt">{nAct}</span></h2></div><SeccEstado roots={roots} vis={visAct} tabla={v => <TablaMovil roots={roots} vis={v} orden={ord} />} /></section>
    <PiezasSumadas ts={i.ts} visQ={visQ} />
    <section className="finsec"><div className="sec-h"><button className="dgrp-t fin-t" onClick={() => { setVerFin(!verFin); guardaG('verfin', !verFin); }}><span className="car">{verFin ? '▾' : '▸'}</span><h2>Finalizadas <span className="cnt ok">{nFin}</span></h2></button></div>
      {verFin && (nFin ? <TablaMovil roots={roots} vis={visFin} orden={ord} /> : <Vacio ic="reloj" chico t="Todavía no hay piezas finalizadas en este proyecto" />)}</section></>;
  if (movil) return <div className="view pmovil">{tabs}
    <section>
      <div className="sec-h"><div className="row"><span className="chip" style={{ '--c': p.color }}>{p.ini}</span><h2>{p.nombre}</h2>{p.terminado && <span className="tag ok">✓ Terminado{p.terminadoEl ? ` el ${fD(p.terminadoEl)}` : ''}</span>}</div>
        <button className="btn pri-b" onClick={() => ui.modal({ k: 'task', draft: E.blankTask('proy', p.id, pv) })}>+ Pieza</button></div>
      <button type="button" className={'presum' + (masM ? ' on' : '')} style={{ '--c': p.color }} aria-expanded={masM} onClick={() => setMasM(!masM)}>
        <span className="presum-av"><b>{Math.round(i.av)}%</b><Bar v={i.av} color={p.color} /></span>
        <span className={'presum-d' + (late ? ' c-bad' : '')}><b>{diasEnt === null ? fD(i.fin && i.fin.slice(0, 10)) : late ? `+${E.diffDays(p.entrega, i.fin.slice(0, 10))} d` : diasEnt < 0 ? 'vencida' : `${diasEnt} d`}</b><small>{diasEnt === null ? 'fin proyectado' : late ? 'pasada de la entrega' : diasEnt < 0 ? `entrega ${fD(p.entrega)}` : `a la entrega (${fD(p.entrega)})`}</small></span>
        <span className={'presum-n' + (nAtr ? ' c-bad' : '')}><b>⚠ {nAtr}</b><small>{nAtr === 1 ? 'atrasada' : 'atrasadas'}</small></span>
        <span className={'presum-n' + (nFren ? ' warn' : '')}><b>⏸ {nFren}</b><small>{nFren === 1 ? 'frenada' : 'frenadas'}</small></span>
        <i className="kar">{masM ? '▴' : '▾'}</i>
      </button>
      {masM && <div className="presum-mas">{kpis}<h3>Datos del proyecto</h3>{datosForm}<div className="row"><button className="btn" onClick={() => ui.modal({ k: 'imp', mode: 'proy', proyId: p.id })}>Importar árbol .xlsx</button><button className="btn" title="Descarga un Excel con los tiempos y costos de fabricación de cada pieza de este proyecto" onClick={() => exportarProyecto(S, V, p, ui.toast, STK)}>Exportar a Excel (.xlsx)</button><button className="btn pri-b" onClick={() => ui.modal({ k: 'plan', proyId: p.id })}>Planificar proyecto</button>{pv && pm.admin && <button className="btn" onClick={() => ui.modal({ k: 'salida', proyId: p.id })}>+ Salida de operario</button>}</div></div>}
    </section>
    {det && <Desglose roots={roots} ts={i.ts} vista={det} hhv={hhv} setHhv={setHhv} color={p.color} prev={i.prev} cerrar={() => setDet(null)} />}
    {buscador}
    <PendProc donde={(caso ? 'en este caso' : 'en este proyecto') + (qn ? ' · con la búsqueda' : '')} ts={visQ ? i.ts.filter(visQ) : i.ts} />
    <div className="seg vistam">{[['lista', 'Lista', 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01'], ['gantt', 'Gantt', 'M4 6h9M8 12h10M6 18h7'], ['tabla', 'Tabla', 'M4 4h16v16H4zM4 10h16M10 4v16']].map(([k, l, d]) => <button key={k} className={vistaM === k ? 'on' : ''} onClick={() => vistaMov(k)}><svg viewBox="0 0 24 24"><path d={d} /></svg>{l}</button>)}</div>
    {pv && <SalidasPV p={p} />}{pv && <RegistroPV ts={i.ts} />}
        {vistaM === 'lista' ? <ProyLista roots={roots} ts={i.ts} p={p} rango={rango} visQ={visQ} q={qn} /> : vistaM === 'gantt' ? ganttSec : tablasMovil}
  </div>;
  return <div className="view">{tabs}
    <section>
      <div className="sec-h"><div className="row"><span className="chip" style={{ '--c': p.color }}>{p.ini}</span><h2>{p.nombre}</h2>{p.terminado && <span className="tag ok">✓ Terminado{p.terminadoEl ? ` el ${fD(p.terminadoEl)}` : ''}</span>}</div>
        <div className="row"><button className="btn" onClick={() => ui.modal({ k: 'imp', mode: 'proy', proyId: p.id })}>Importar árbol .xlsx</button><button className="btn" title="Descarga un Excel con los tiempos y costos de fabricación de cada pieza de este proyecto" onClick={() => exportarProyecto(S, V, p, ui.toast, STK)}>Exportar a Excel (.xlsx)</button><button className="btn" onClick={() => ui.modal({ k: 'plan', proyId: p.id })}>Planificar proyecto</button>{pv && pm.admin && <button className="btn" onClick={() => ui.modal({ k: 'salida', proyId: p.id })}>+ Salida de operario</button>}<button className="btn pri-b" onClick={() => ui.modal({ k: 'task', draft: E.blankTask('proy', p.id, pv) })}>+ Pieza</button></div></div>
      {datosForm}
      {kpis}
    </section>
    <div className="pbusca"><input data-busca type="search" placeholder="Buscar pieza por código o descripción" title="Atajo: Ctrl + B" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar pieza" />{!qn && <span className="mut kbdh">Ctrl + B</span>}{qn && <span className="mut">{nQ ? `${nQ} ${nQ === 1 ? 'pieza encontrada' : 'piezas encontradas'}` : 'Ninguna pieza coincide'}</span>}{qn && <button className="btn sm" onClick={() => setQ('')}>Limpiar</button>}
      {lotes.map(g => <button key={g.k} className="btn sm pri-b" title="Editar a la vez todas las veces que aparece esta pieza en el proyecto" onClick={() => ui.modal({ k: 'lote', ids: g.ids, titulo: g.nom })}>✎ Editar en lote: {g.nom} (×{g.ids.length})</button>)}</div>
    {det && <Desglose roots={roots} ts={i.ts} vista={det} hhv={hhv} setHhv={setHhv} color={p.color} prev={i.prev} cerrar={() => setDet(null)} />}
    <section><div className="sec-h"><div className="row"><h2>Árbol de piezas y Gantt</h2><div className="seg">{[['oculto', 'Oculto', 'M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c5 0 9 4.5 10 7a13 13 0 0 1-3 4M6.6 6.6C4.4 8 2.8 10 2 12c1 2.5 5 7 10 7a9.6 9.6 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2'], ['compacto', 'Compacto', 'M4 9h16M4 15h16M12 3v3l-2-2M12 3l2 2M12 21v-3l-2 2M12 21l2-2'], ['completo', 'Completo', 'M4 4h16v16H4zM4 9h16M4 14h16']].map(([k, l, d]) => <button key={k} className={altoG === k ? 'on' : ''} onClick={() => { setAltoG(k); guardaG('alto-' + p.id, k); }}><svg viewBox="0 0 24 24"><path d={d} /></svg>{l}</button>)}</div></div>
        {altoG !== 'oculto' && <span className="mut legend"><i className="lg t" />hoy <i className="lg d" />entrega</span>}</div>
      {altoG === 'oculto' ? <p className="mut">Oculto ({rows.length} {rows.length === 1 ? 'fila' : 'filas'}). Elegí Compacto o Completo para verlo.</p>
        : <Gantt rows={rows} ts={i.ts} pv={pv} entrega={p.entrega} color={p.color} collapsed={colV} toggle={tog} alto={altoG} todo={c => setCol(c ? new Set(i.ts.filter(t => (V.kids[t.id] || []).length).map(t => t.id)) : new Set())} />}</section>
    {pv && <SalidasPV p={p} />}{pv && <RegistroPV ts={i.ts} />}
        <PendProc donde={(caso ? 'en este caso' : 'en este proyecto') + (qn ? ' · con la búsqueda' : '')} ts={visQ ? i.ts.filter(visQ) : i.ts} />
        <section><div className="sec-h"><h2>Pendientes y en proceso <span className="cnt">{nAct}</span></h2><VistaSel v={vp} set={setVp} /><span className="mut">Mayús + Espacio (Shift + Space) marca la fila · en la casilla alcanza con Espacio</span></div>{vp === 'proceso' ? <TableroProc roots={roots} vis={visAct} tabla={(rs, v) => <TaskTable roots={rs} tipo="proy" vis={v} collapsed={colV} toggle={tog} orden={ord} />} /> : <SeccEstado roots={roots} vis={visAct} tabla={v => <TaskTable roots={roots} tipo="proy" vis={v} collapsed={colV} toggle={tog} orden={ord} />} />}</section>
    <PiezasSumadas ts={i.ts} visQ={visQ} />
    <section className="finsec"><div className="sec-h"><button className="dgrp-t fin-t" onClick={() => { setVerFin(!verFin); guardaG('verfin', !verFin); }}><span className="car">{verFin ? '▾' : '▸'}</span><h2>Finalizadas <span className="cnt ok">{nFin}</span></h2></button></div>
      {verFin && (nFin ? <TaskTable roots={roots} tipo="proy" vis={visFin} collapsed={colV} toggle={tog} orden={ord} conFin /> : <Vacio ic="reloj" chico t="Todavía no hay piezas finalizadas en este proyecto" />)}</section>
  </div>;
}

/* ================= EDITOR DE TAREA ================= */
// 23/12: aviso de dónde quedó una tarea «pegada a la anterior» (pg = E.pegadoA)
const pegTxt = pg => [pg.chico && `No entra entera en el hueco del ${fDT(pg.chico.ini)} (${fN(pg.chico.h)} h libres).`,
  pg.viejo && `Lo último que terminó es del ${fDT(pg.viejo)}, hace más de 2 días: se busca desde ahora.`,
  `Va el ${fDT(pg.ini)}${pg.tras && !pg.viejo ? `, detrás de «${pg.tras.nombre}»` : ''}${pg.sig ? `, en el hueco antes de «${pg.sig.nombre}»` : ''}.`, pg.ini < E.nowDT().slice(0, 10) && 'Ojo: es un día que ya pasó.'].filter(Boolean).join(' ');
// 30/12: lo mismo para un grupo de piezas en Editar en lote (p = un dato de E.pegarLote)
const pegLoteTxt = (p, juntas) => p.n === 1 ? pegTxt(p) : [juntas && p.chico && `Las ${p.n} juntas no entran en el hueco del ${fDT(p.chico.ini)} (${fN(p.chico.h)} h libres).`,
  p.viejo && `Lo último que terminó es del ${fDT(p.viejo)}, hace más de 2 días: se busca desde ahora.`,
  `Van del ${fDT(p.ini)} al ${fDT(p.fin)}${p.tras && !p.viejo ? `, detrás de «${p.tras.nombre}»` : ''}${juntas && p.sig ? `, en el hueco antes de «${p.sig.nombre}»` : ''}.`, p.ini < E.nowDT().slice(0, 10) && 'Ojo: empieza en un día que ya pasó.'].filter(Boolean).join(' ');
function TaskEditor({ id, draft, onClose }) {
  const { S, V, up, ui, pm } = useApp();
  const orig = id ? S.tareas.find(t => t.id === id) : draft;
  const [rearmar, setRearmar] = useState(false);   // 21/12: ventana Rearmar tramos desde las frenadas
  const [hhTocado, setHhTocado] = useState(!!id); const [t, setT] = useState(orig); const [procs, setProcs] = useState([]); const [procsF, setProcsF] = useState(false); /* pieza nueva (29/11): otros procesos que se suman como partes al guardar */ const [predOpen, setPredOpen] = useState(false); const [pq, setPq] = useState(''); const [calOp, setCalOp] = useState(false); const [calOtro, setCalOtro] = useState(false); const [askFin, setAskFin] = useState(false);
  // 30/12: al asignarle operario, el Estado pasa a «próximo a realizar» a la vista; si se elige a mano, manda lo elegido
  const estMano = useRef(false), estAuto = useRef(false), opsT = t ? (t.ops || []).join() : '';
  useEffect(() => { if (!orig || !t || estMano.current || (id && V.D[id] && V.D[id].parent) || t.pausada || t.frenada) return;
    const plan = E.recienPlanificada(id ? orig : null, t);
    if (plan && t.estado === 'pendiente' && !t.proximo) { estAuto.current = true; setT(p => ({ ...p, estado: 'proximo', proximo: E.nowDT() })); }
    else if (!plan && estAuto.current && t.estado === 'proximo') { estAuto.current = false; setT(p => ({ ...p, estado: 'pendiente', proximo: null })); } }, [opsT, !!(t && t.inicio)]);
  if (!orig || !t) return null;
  const esTl = t.tipo === 'proy' && (t.proyId === E.TALLER_GRAL || !!(S.proyectos.find(x => x.id === t.proyId) || {}).tl);   // tarea de Taller (23/12)
  const isNew = !id, parent = !!id && !!V.D[id] && V.D[id].parent, root = !t.parentId;
  const set = (k, v) => setT(p => ({ ...p, [k]: v })); const pvT = t.tipo === 'proy' && !!(S.proyectos.find(x => x.id === t.proyId) || {}).pv;
  const n = Math.max(1, t.ops.length), hh = Number(t.hh) || 0;
  const w = t.inicio ? E.addWork(S, t.inicio, hh / n, t.turno, t.ops) : null;
  const hhEntre = fin => t.inicio && fin && fin > t.inicio ? Math.round(E.workBetween(S, t.inicio, fin, t.turno, t.ops) * n * 100) / 100 : 0;
  const finDesdeDlg = v => { if (v === null) { setT(p => ({ ...p, estado: 'terminada', sinFecha: true, finReal: null, realFin: false })); return; } const h = hhEntre(v); setT(p => ({ ...p, estado: 'terminada', sinFecha: false, proximo: null, finReal: v, realFin: !!(p.inicio && p.inicio < v), ...(h > 0 ? { hhReal: h } : {}) })); };
  const setFinReal = v => { if (!v) { setT(p => ({ ...p, realFin: false })); return; } const h = hhEntre(v); setT(p => ({ ...p, finReal: v, realFin: true, ...(h > 0 ? { hhReal: h } : {}) })); };
  const setFin = v => { if (!t.inicio || !v) return; const h = E.workBetween(S, t.inicio, v, t.turno, t.ops) * n; if (h > 0) set('hh', Math.round(h * 100) / 100); };
  const togOp = o => set('ops', t.ops.includes(o) ? t.ops.filter(x => x !== o) : [...t.ops, o]);
  const togPred = p => set('preds', (t.preds || []).includes(p) ? t.preds.filter(x => x !== p) : [...(t.preds || []), p]);
  const scope = S.tareas.filter(x => x.id !== t.id && !V.D[x.id].parent && x.id !== t.parentId && (t.tipo === 'proy' ? x.proyId === t.proyId : x.tipo === 'rep' && V.rootOf(x).orden === V.rootOf(t).orden));
  const cod = E.codOp(S, t.nombre), hist = !parent && !t.corte ? E.historial(S, t.nombre) : null, recs = !parent ? E.recomendar(S, { ...t, hh }) : [];
  const alSalirNombre = () => { if (parent) return; const a = E.autoCompletar(S, t, !hhTocado);
    const fo = isNew && !t.corte && (!procs.length || procsF) ? E.fichaOps(S, E.claveCod(t.nombre)) : [], u = E.unidadesDe(t), hu = o => Number(o.hhU) > 0 ? Math.round(Number(o.hhU) * u * 100) / 100 : '';   // 17/12: operaciones por defecto de la ficha (se recalculan con la cantidad)
    if (fo.length) { a.operacionId = fo[0].operacionId; a.opAuto = false; if (fo[0].nom && !t.procNom) a.procNom = fo[0].nom;
      if (fo.length > 1) { if (hu(fo[0]) && !hhTocado) a.hh = hu(fo[0]); else if (!hhTocado) delete a.hh;   // el promedio de la pieza entera no vale para un solo proceso
        setProcs(l => fo.slice(1).map((o, i) => ({ operacionId: o.operacionId, nom: o.nom || (l[i] || {}).nom || '', op: (l[i] || {}).op || '', hh: hu(o) || (l[i] || {}).hh || '' }))); if (!procsF) ui.toast(`La ficha tiene ${fo.length} operaciones: se cargaron como procesos de la pieza`); setProcsF(true); }
      else if (hu(fo[0]) && !hhTocado && !(a.hh > 0)) a.hh = hu(fo[0]); }
    if (Object.keys(a).length) setT(p => ({ ...p, ...a })); };
  const dupOk = useRef(false);   // ya confirmó que quiere cargarlo repetido
  const save = (conf, meter, aus) => {   // aus: { sin: [operarios a sacar] } o { ok: true } (respuesta al aviso de operario ausente); meter: true = pausar lo que estaba en curso a la hora de inicio, false = guardar sin pausar (sin dato: pregunta)
    if (!t.nombre.trim()) { ui.toast(esTl ? 'Poné el nombre de la tarea' : 'Poné el nombre de la pieza'); return; }
    const dup = isNew && !parent && t.tipo === 'rep' && !dupOk.current ? E.yaCargado(S, t) : null;   // 30/12: no cargar dos veces el mismo repuesto
    if (dup) { ui.confirmar({ titulo: 'Este repuesto ya está cargado', texto: `${dup.orden}${dup.cliente ? ' · ' + dup.cliente : ''}: "${dup.nombre}", ${dup.cant} u., ${estTxt(dup.estado)}. ¿Lo cargás otra vez?`, si: 'Sí, cargarlo igual', onSi: () => { dupOk.current = true; save(conf, meter, aus); } }); return; }
    const pVal = isNew && !parent ? procs.filter(p => p.operacionId) : []; if (pVal.some(p => !(Number(p.hh) > 0))) { ui.toast('Poné las horas de cada proceso'); return; }
    if (pVal.length && !t.operacionId) { ui.toast('Elegí la operación del primer proceso'); return; }
    const pisa = t.estado === 'en proceso' && (isNew || orig.estado !== 'en proceso') && !t.frenada && t.ops.length ? E.enCurso(S, t.ops, t.id, t) : [];   // arranca ahora: avisa si el operario ya tiene otra en curso (las solapables de otra operación no cuentan)
    if (pisa.length && conf !== true) { avisarOcupado(S, ui, pisa, t.ops, t.nombre.trim(), () => save(true, meter, aus)); return; }
    // Restan (25/11): si cambió (y no se tocaron las horas a mano), se aplica después con la regla de entregas parciales
    const rOrig = orig.restan ?? null, rNuevo = t.restan === '' || t.restan == null ? null : Number(t.restan);
    const cambiaR = t.tipo === 'rep' && (rNuevo !== (rOrig == null ? null : Number(rOrig)) || (rNuevo != null && Number(t.cant) !== Number(orig.cant)));
    const viaR = cambiaR && !isNew && !parent && hh === (Number(orig.hh) || 0);
    const x = { ...t, ...(t.procNom != null ? { procNom: t.partes || t.corte ? '' : E.limpiaProc(t.procNom) } : {}), hh, cant: Number(t.cant) || 0, restan: rNuevo != null && rNuevo < (Number(t.cant) || 0) ? rNuevo : null, ...(viaR ? { cant: orig.cant, restan: orig.restan ?? null } : {}), avance: Math.min(100, Math.max(0, Number(t.avance) || 0)), hhReal: Number(t.hhReal) || 0, hhExtra: Number(t.hhExtra) || 0 };
    if (x.estado !== 'terminada') { x.tercerizada = false; x.sinFecha = false; }   // si deja de estar finalizada, deja de ser tercerizada
    if (!E.esPend(x)) x.proximo = null; else if (x.estado === 'proximo') x.proximo = x.proximo || E.nowDT(); else x.proximo = null;   // al iniciarla o finalizarla deja de estar en Próximo a realizar
    if (x.estado === 'terminada') { x.avance = 100; if (!x.finReal && !x.sinFecha) x.finReal = E.nowDT(); if (x.sinFecha) { x.finReal = null; x.realFin = false; } if (x.realFin && !(x.inicio && x.finReal > x.inicio)) x.realFin = false; } else { x.finReal = null; x.realFin = false; }
    if ((x.estado !== orig.estado && !(estAuto.current && E.esPend(x) && E.esPend(orig))) || isNew) x.crono = x.estado === 'en proceso' ? { acum: orig.crono ? Number(orig.crono.acum) || 0 : x.hhReal, desde: E.nowDT() } : x.estado === 'terminada' ? { acum: x.hhReal, desde: null } : null;
    else if (orig.crono !== undefined) x.crono = orig.crono;   // 21/12: sin cambio de estado se guarda el cronómetro actual (no el de cuando se abrió el editor)
    // 21/12: el tiempo en curso cuenta desde el Inicio cargado (si ya pasó), no desde que se guardó. Vale al ponerla en proceso y al corregir el inicio de una que ya corre sin horas hechas.
    if (x.estado === 'en proceso' && x.crono && x.crono.desde && !(Number(x.crono.acum) > 0) && x.inicio && x.inicio < E.nowDT() && (x.estado !== orig.estado || isNew || x.inicio !== orig.inicio)) x.crono = { ...x.crono, desde: x.inicio };
    if (x.estado === 'terminada' && !x.sinFecha && !x.realFin && x.finReal && x.inicio && x.finReal > x.inicio && x.inicio !== orig.inicio) { x.realFin = true; if (!(x.hhReal > 0) && x.ops.length) x.hhReal = Math.round(E.workBetween(S, x.inicio, x.finReal, x.turno, x.ops) * x.ops.length * 100) / 100; }   // se corrigió el inicio: el fin real que había quedado antes vuelve a valer
    if (aus && aus.sin) { x.ops = x.ops.filter(o => !aus.sin.includes(o)); if (x.realFin && x.finReal > x.inicio && x.ops.length) x.hhReal = Math.round(E.workBetween(S, x.inicio, x.finReal, x.turno, x.ops) * x.ops.length * 100) / 100; }
    if (estAuto.current && !estMano.current && !x.ops.length && x.estado === 'proximo') { x.estado = 'pendiente'; x.proximo = null; }   // se le sacó el operario ausente: no queda planificada
    let pegAv = '';   // 23/12: sin inicio cargado, avisa dónde quedó
    if (!x.ops.length || (x.frenada && x.estado !== 'terminada')) x.inicio = x.inicio || null; else if (!x.inicio) { const pg = E.pegadoA(S, x.ops, x.turno, x.id, x); pegAv = pg && x.estado !== 'terminada' ? pegTxt(pg) : ''; x.inicio = pg ? pg.ini : E.nextFree(S, x.ops[0], x.turno, x.ops, x); }   // frenada sin fecha: sigue sin ocupar el calendario
    // se finaliza acá: si es antes de lo planificado, el fin real es ahora y la cadena del operario sigue
    const cierra = !isNew && !parent && !x.sinFecha && x.estado === 'terminada' && orig.estado !== 'terminada' && orig.inicio && orig.ops.length;
    const finPlan = cierra ? E.finOf(S, orig) : null;
    if (cierra && !x.realFin && finPlan && x.finReal < finPlan && x.inicio < x.finReal) x.realFin = true;
    // un operario no trabaja ese día (ausencia, "Activo desde", ocasional): la tarea entera se correría al día siguiente → avisar quién es
    const fAus = !aus && !parent && !x.sinFecha && x.inicio && (isNew || x.inicio !== orig.inicio || x.ops.join() !== orig.ops.join()) ? faltaDia(S, x) : null;
    if (fAus) { avisarAusente(S, ui, fAus, x, () => save(conf, meter, { sin: fAus.quien.map(z => z.o) }), () => save(conf, meter, { ok: true })); return; }
    // puesta en medio de otra: si el inicio cae cuando el operario ya tenía otra en curso, ofrece pausarla a esa hora
    const corta = !parent && !pisa.length && !x.sinFecha && !(x.frenada && x.estado !== 'terminada') && (isNew || x.inicio !== orig.inicio || x.ops.join() !== orig.ops.join() || x.estado !== orig.estado) ? E.interrumpidas(S, x, x.inicio) : [];
    const retoma = x.estado === 'terminada' && x.realFin && x.finReal > x.inicio && x.finReal <= E.nowDT() ? x.finReal : null;   // ya terminó: lo interrumpido sigue en curso desde su fin real
    if (corta.length && meter === undefined) { avisarInterrumpe(S, ui, corta, x, retoma, () => save(true, true, aus), () => save(true, false, aus)); return; }
    const mover = !parent && (isNew || ['inicio', 'hh', 'turno'].some(k => x[k] !== orig[k]) || !!x.realFin !== !!orig.realFin || (x.realFin && x.finReal !== orig.finReal) || x.ops.join() !== orig.ops.join() || (x.preds || []).join() !== (orig.preds || []).join());
    let r = null; const rcD = isNew && root && x.tipo === 'rep' ? E.recetaDe(S, x.nombre) : null, desg = !!(rcD && (rcD.items || []).length);
    let sIni = null, sFin = null; const upF = fn => up(s0 => { const s = x.proyId === E.TALLER_GRAL ? E.conTaller(s0) : s0, n = fn(s); sIni = s; sFin = n; return n; }, { estadoAMano: estMano.current && x.estado === 'pendiente' });   // 18/12: para ver qué piezas nuevas quedaron sin ficha de material
    upF(s => { const s0 = pisa.length ? E.pausarEnCurso(s, x.ops, x.id) : corta.length && meter ? E.interrumpir(s, x, x.inicio, retoma) : s; let s2 = E.patchTask(isNew ? { ...s0, tareas: [...s0.tareas, x] } : s0, x.id, x, mover);
      if (isNew) (pVal || []).forEach(p => { const o = { ops: p.op ? [p.op] : [], hh: Number(p.hh) || 0 }; s2 = /corte/i.test(operName(s2, p.operacionId)) ? E.agregarCorte(s2, x.id, { ...o, restar: false }) : E.agregarProceso(s2, x.id, { ...o, operacionId: p.operacionId, nom: p.nom }); });
      if (desg) s2 = E.desglosar({ ...s2, tareas: s2.tareas.map(y => y.id === x.id && y.procNom ? { ...y, procNom: '' } : y) }, x.id).S;   // 17/12: el código tiene receta → se arma solo el árbol de piezas
      if (!cierra) return s2; r = E.trasCerrar(s2, s, x.id, finPlan); return r.S; });
    // 02/12: si se finalizó una parte desde el editor y quedan otras sin finalizar, avisa que el padre sigue en pausa (igual que desde Taller y las tablas)
    const pa = !isNew && x.parte && x.estado === 'terminada' && orig.estado !== 'terminada' ? E.partesAbiertas({ ...S, tareas: S.tareas.map(y => y.id === x.id ? x : y) }, x.id) : null;
    const falta = pa && pa.abiertas.length ? `"${pa.padre.nombre}" sigue ${pa.abiertas.some(E.corriendo) ? 'en curso' : 'en pausa'}: falta finalizar ${pa.abiertas.map(y => y.nombre).join(', ')}.` : '';
    const a = [desg && `Se desglosó según la receta: ${E.recetaN(rcD.items) + (rcD.op ? 1 : 0)} piezas (se deshace con ↶).`, pegAv, avisoCadena(r), falta].filter(Boolean).join(' '); if (a) ui.toast(a); onClose();
    if (isNew && sFin) pedirFichas(sIni, sFin, ui, pm, desg);   // 18/12: pieza nueva sin material → se abre su ficha (con desglose, la lista de las piezas sin ficha)
    if (viaR && x.estado !== 'terminada') aplicarRestan({ ...S, tareas: S.tareas.map(y => y.id === x.id ? x : y) }, up, ui, x.id, rNuevo, { cant: Number(t.cant) || 0 });
  };
  const foot = <>
    {!isNew && <button className="btn danger" onClick={() => ui.confirmar({ titulo: '¿Borrar la tarea?', texto: 'Se borra esta tarea. Podés deshacerlo arriba.', si: 'Sí, borrar', peligro: true, onSi: () => { up(s => E.delTask(s, id)); onClose(); ui.toast('Borrada. Podés deshacerlo arriba.'); } })}>Borrar</button>}
    {!isNew && <button className="btn" onClick={() => { up(s => E.dupTask(s, id)); onClose(); ui.toast('Duplicada'); }}>Duplicar</button>}
    {!isNew && !parent && orig.estado !== 'terminada' && (orig.frenada ? <button className="btn pri-b" onClick={() => ui.modal({ k: 'retomar', id })}>Retomar</button> : <button className="btn warn-b" title="Para el trabajo por días: lo hecho queda cerrado y lo que falta queda frenado" onClick={() => ui.modal({ k: 'frenar', id })}>Frenar</button>)}
    {!isNew && E.puedeCorte(S, orig) && <button className="btn" title="Suma una parte de otro proceso a la pieza (por ejemplo fresado después de tornería, o un corte de material), con su operario, sus horas y su tarifa" onClick={() => ui.modal({ k: 'proceso', id })}>⚙ Nuevo proceso</button>}
    {!isNew && E.puedePartirOps(S, orig) && <button className="btn" title="Repartirla entre dos o más operarios, cada uno con sus horas; la tarea suma las de todos" onClick={() => ui.modal({ k: 'partirOps', id })}>⑂ Partir entre operarios</button>}
    {!isNew && !parent && orig.estado !== 'terminada' && <button className="btn terc-b" title="La pieza la hace un proveedor: queda finalizada y tercerizada, sin ocupar planta" onClick={() => ui.modal({ k: 'tercerizar', id })}>↗ Tercerizar</button>}
    {!isNew && !parent && orig.tercerizada && <button className="btn" title="Deshace la tercerización: la pieza vuelve a pendiente y se reprograma en planta" onClick={() => { up(s => E.volverAPlanta(s, id)); ui.toast('Volvió a planta: quedó pendiente y reprogramada'); onClose(); }}>↩ Volver a planta</button>}
    <span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" data-enter onClick={() => save()}>Guardar</button></>;
  return <Modal title={isNew ? (t.parentId ? 'Nueva tarea hija' : t.tipo === 'rep' ? 'Nuevo repuesto' : esTl ? 'Nueva tarea de taller' : 'Nueva pieza') : 'Editar tarea'} onClose={onClose} foot={foot} footCls="foot1">
    {orig.tercerizada && <p className="note terc">{tercTxt(orig)}{orig.tercNota ? ` · ${orig.tercNota}` : ''}. Cuenta como finalizada; no ocupa operarios ni horas de planta.</p>}
    {E.estaFrenada(orig) && <p className="note fren">⏸ Frenada · {txtFreno(orig)}{orig.frenada.nota ? ` · ${orig.frenada.nota}` : ''}. {orig.inicio ? `Programada para ${fDT(orig.inicio)}.` : 'No ocupa el calendario hasta que la retomes.'}</p>}
    {!isNew && (orig.frenoHist || []).length > 0 && <p className="mut">Estuvo frenada {orig.frenoHist.length === 1 ? 'una vez' : orig.frenoHist.length + ' veces'}: {orig.frenoHist.map(h => `${h.motivo} (${fD((h.desde || '').slice(0, 10))} → ${fD((h.retomada || '').slice(0, 10))}${h.nota ? ', ' + h.nota : ''})`).join(' · ')}{E.puedeRearmar(S, orig) && <> <button type="button" className="btn sm pri-b" onClick={() => setRearmar(true)}>Rearmar tramos desde las frenadas</button></>}</p>}{rearmar && <RearmarDlg id={orig.id} onClose={() => setRearmar(false)} onListo={onClose} />}
    <div className="form te-form">
      <label className="g2">{esTl ? 'Tarea' : 'Pieza'}<input id="te-nom" value={t.nombre} onChange={e => set('nombre', e.target.value)} onBlur={alSalirNombre} autoFocus /></label>
      {isNew && root && t.tipo === 'rep' && (() => { const rc = E.recetaDe(S, t.nombre); return rc && (rc.items || []).length ? <p className="note g2">Este código tiene receta: al guardar se desglosa solo en {E.recetaN(rc.items) + (rc.op ? 1 : 0)} piezas, multiplicadas por la cantidad. Las horas y el operario se cargan en cada pieza.</p> : null; })()}
      <label>Cantidad<input id="te-cant" type="number" min="0" value={t.cant} onChange={e => set('cant', e.target.value)} onBlur={alSalirNombre} /></label>
      {t.tipo === 'rep' && <label title="Lo que falta fabricar (entregas parciales). Vacío = toda la cantidad.">Restan<input id="te-rest" type="number" min="0" value={t.restan ?? ''} placeholder={String(Number(t.cant) || 0)} onChange={e => set('restan', e.target.value === '' ? null : e.target.value)} /></label>}
      {t.tipo === 'rep' && root && <><label>N° de OV/OC<input id="te-ord" value={t.orden} placeholder="OV-0000" onChange={e => set('orden', e.target.value)} /></label>
        <label>Cliente<input id="te-cli" value={t.cliente} onChange={e => set('cliente', e.target.value)} /></label>
        <label>Fecha de venta<input id="te-fven" type="date" value={t.fechaVenta || ''} onChange={e => set('fechaVenta', e.target.value)} /></label>
        <label>Entrega comprometida<input id="te-ent" type="date" value={t.entrega || ''} onChange={e => set('entrega', e.target.value)} /></label>
        <label>Fecha de carga de la orden<input id="te-cre" type="date" value={t.creada || ''} max={E.today()} onChange={e => set('creada', e.target.value)} /></label></>}
      <label>Prioridad<select id="te-pri" value={t.prioridad} onChange={e => set('prioridad', e.target.value)}><option>alta</option><option>media</option><option>baja</option></select></label>
      {parent && t.agrupa && <label className="chk g2"><input type="checkbox" checked onChange={() => set('agrupa', false)} /> Es solo un grupo (destildá si este paso lleva trabajo propio)</label>}
      {parent ? <><p className="note g2">{t.partes ? ((V.kids[id] || []).some(x => !x.parte) ? 'Este ensamblaje tiene procesos propios además de sus piezas' : 'Esta tarea está partida en partes') : t.agrupa ? 'Es un grupo (por ejemplo Mecanizado o Soldadura)' : 'Es un ensamblaje general (primer nivel)'}: sus fechas, horas y avance salen del resumen de todo lo que tiene adentro ({fDT(V.D[id].inicio)} → {fDT(V.D[id].fin)}, {fN(V.D[id].hh)} HH, {Math.round(V.D[id].avance)}%).</p>{t.partes && <div className="g2"><ProcHH S={S} t={t} grande /></div>}{t.partes && !isNew && <TramosPadre t={t} />}</> : <>
        {!!id && (V.kids[id] || []).length > 0 && t.parentId && <label className="chk g2"><input type="checkbox" checked={!!t.agrupa} onChange={e => set('agrupa', e.target.checked)} /> Es solo un grupo (no lleva trabajo propio: suma lo que tiene adentro)</label>}
        {!!id && (V.kids[id] || []).length > 0 && <p className="note g2">Esta pieza tiene {(V.kids[id] || []).length} {(V.kids[id] || []).length === 1 ? 'hija' : 'hijas'} y lleva su propio trabajo (por ejemplo, soldarlas o armarlas): las horas, el operario y el avance son solo de este paso. Empieza cuando terminan sus hijas.{(() => { const hj = hijosDe(V, id); return <> Sus hijas suman <b>{fN(hj.hh)} HH planificadas</b> y <b>{hj.hhReal > 0 ? fN(hj.hhReal) : '0'} HH reales</b>.</>; })()}</p>}
        {esTl && <label className="chk g2" title="Orden, limpieza y otras tareas que no agregan valor: se cuentan aparte en Taller, no entran a Tiempos y Costos ni piden ficha de material"><input id="te-sva" type="checkbox" checked={!!t.sva} onChange={e => set('sva', e.target.checked)} /> Sin valor agregado (orden, limpieza…)</label>}
        {t.tipo === 'proy' && !isNew && <label className="chk g2"><input id="te-man" type="checkbox" checked={!!t.manual} onChange={e => set('manual', e.target.checked)} /> Fecha fijada a mano 📌 (no se corre por las etapas anteriores)</label>}
        <label>Operación<select id="te-op" value={t.operacionId} onChange={e => { const v = e.target.value; setT(p => { const y = { ...p, operacionId: v, opAuto: false }; return y.parte && y.procNom ? { ...y, nombre: E.nomParte(S, y) } : y; }); }}><option value="">—</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
          {cod && (cod.operacionId ? <small className={t.operacionId === cod.operacionId ? 'hint ok' : 'hint'}>Código {cod.num} → {operName(S, cod.operacionId)}{t.operacionId !== cod.operacionId && t.operacionId ? ' (la cambiaste a mano)' : ''}</small> : <small className="hint">El código {cod.num} no tiene operación asignada. Se carga en Configuración → Códigos de operación.</small>)}</label>
        {!t.corte && <label title="Qué se hace en este proceso. Se ve en la tarea junto con la operación, y Tiempos y Costos lo mide aparte">Nombre del proceso<ProcNoms id="dl-te" op={t.operacionId} /><input id="te-proc" list="dl-te" value={t.procNom || ''} maxLength={60} placeholder="Ej. Chavetero" onChange={e => { const v = e.target.value; setT(p => { const y = { ...p, procNom: v }; return { ...y, nombre: E.nomParte(S, y) }; }); }} /></label>}
        <label>Turno<select id="te-tur" value={t.turno} onChange={e => set('turno', e.target.value)}><option value="normal">Normal</option><option value="extra">Horas extra</option><option value="ambos">Normal + extra</option></select></label>
        {t.estado !== 'terminada' && <div className="g2 fld recs"><span>Recomendado para {t.operacionId ? operName(S, t.operacionId) : 'esta tarea'}</span>
          {!t.operacionId ? <small className="mut">Elegí la operación para ver a quién conviene dársela.</small>
            : recs.length === 0 ? <small className="mut">Ningún operario tiene {operName(S, t.operacionId)} como operación principal, secundaria o terciaria. Se carga en Configuración → Operarios.</small>
            : <div className="reclist">{recs.slice(0, 4).map((r, i) => <div key={r.op} className={'rec' + (t.ops.length === 1 && t.ops[0] === r.op ? ' on' : '') + (i === 0 ? ' top' : '')}>
                <b>{r.nombre}</b><span className={'tag' + (r.nivel === 1 ? ' ok' : '')}>{['', 'principal', 'secundaria', 'terciaria'][r.nivel]}</span>
                <span className="mut">entra {fDT(r.ini)}{r.fin ? ` · termina ${fDT(r.fin)}` : ''}</span>
                <button type="button" className="btn sm" onClick={() => setT(p => ({ ...p, ops: [r.op], inicio: r.ini }))}>{t.ops.length === 1 && t.ops[0] === r.op ? 'Elegido' : 'Dársela'}</button></div>)}</div>}</div>}
        <div className="g2 fld"><span>Operarios</span><div className="togs">{opsAZ(S).filter(o => o.activo || t.ops.includes(o.id)).map(o => <button key={o.id} type="button" className={'togb' + (t.ops.includes(o.id) ? ' on' : '')} onClick={() => togOp(o.id)}>{o.nombre}</button>)}<button type="button" className="btn sm" title="Mirar el calendario de los operarios: días y horas libres. Al tocar un día, elegís en qué hueco empieza" onClick={() => setCalOp(true)}>📅 Ver calendario</button></div></div>
        <div className="g2 fila-ini"><label>{t.estado === 'terminada' ? 'Inicio (real)' : 'Inicio'}<span className="incalc ini-bts"><input id="te-ini" type="datetime-local" value={t.inicio || ''} onChange={e => set('inicio', e.target.value || null)} /><button type="button" className="btn sm" title="Poner la fecha y hora actual" onClick={() => set('inicio', E.nowDT())}>Ahora</button>{!parent && t.ops.length > 0 && <button type="button" className="btn sm" title="Ponerla en el primer hueco libre del operario donde entra entera, después de lo que está haciendo o de lo último que terminó (hasta 2 días hábiles atrás). No mueve lo ya planificado" onClick={() => { const pg = E.pegadoA(S, t.ops, t.turno, t.id, { ...t, hh }); if (!pg) return; set('inicio', pg.ini); ui.toast(pegTxt(pg)); }}>Pegar a la anterior</button>}</span>
          {!parent && t.estado !== 'terminada' && t.ops.length > 0 && (() => {
            if (!t.inicio) { const pg = E.pegadoA(S, t.ops, t.turno, t.id, { ...t, hh }); return <small className="hint">Sin inicio: va a empezar {pg.tras ? <>pegada a «{pg.tras.nombre}», </> : 'cuando se libere, '}en {fDT(pg.ini)}.</small>; }
            const tt = { ...t, hh }, p = E.pisadasDe(S, tt);
            if (!p.length) return <small className="hint ok">✓ {t.ops.length === 1 ? opName(S, t.ops[0]) + ' está libre' : 'Los operarios están libres'} en ese horario.</small>;
            const hueco = E.primerHueco(S, tt);
            return <div className="pisa"><span>⚠ {p.slice(0, 2).map(x => <span key={x.tarea.id + x.op}><b>{opName(S, x.op)}</b> está ocupado con <b>{x.tarea.nombre}</b> hasta {fDT(x.fin)}. </span>)}{p.length > 2 && <span className="mut">y {p.length - 2} más. </span>}</span>
              <button type="button" className="btn sm pri-b" onClick={() => set('inicio', hueco)}>Empezar cuando se libere: {fDT(hueco)}</button></div>; })()}</label>
        <label className="hh-ch" title="Estimación del trabajo total: con ella se programa el calendario y la carga de los operarios">Horas-hombre planificadas<span className="incalc"><input id="te-hh" type="number" min="0" step="0.5" value={t.hh} onChange={e => { setHhTocado(true); set('hh', e.target.value); }} /><CalcBtn cant={E.unidadesDe(t)} titulo={(t.nombre || 'Pieza') + ' · duración'} onUse={v => { setHhTocado(true); set('hh', Math.round(v * 100) / 100); }} /></span>{(() => { const sg = !parent && !t.corte ? E.sugerirHoras(S, t) : null; return sg && Math.abs(sg.hh - hh) > 0.01 ? <button type="button" className="btn sm sug-b" title="La sugerencia no se aplica sola" onClick={() => { setHhTocado(true); set('hh', sg.hh); }}>Sugerir {fN(sg.hh)} h ({sg.fuente === 'familia' ? 'familia' : sg.fuente === 'cotizacion' ? 'cotización, tentativo' : 'promedio'})</button> : null; })()}
          {!hist && !parent && !t.corte && <SugFam k={E.claveCod(t.nombre)} nombre={t.nombre} />}
          {hist && <small className="hint">{hist.n ? <>Se hizo {hist.n} {hist.n === 1 ? 'vez' : 'veces'}</> : 'Base medida, sin fabricaciones todavía'}{hist.fam ? <> <span className="tag fam">familia {hist.fam.nombre}</span>{hist.nPiezas > 1 ? ` (${hist.nPiezas} piezas)` : ''}</> : ''}: {fHM(hist.porUnidad)} reales por unidad{unTxt(hist)}{(() => { const sug = Math.max(0.5, Math.round(hist.porUnidad * Math.max(1, Number(t.cant) || 1) * 2) / 2); return Math.abs(sug - hh) > 0.01 ? '' : ' (ya aplicado)'; })()}</small>}</label></div>
        <label>{t.estado === 'terminada' ? 'Fin planificado' : 'Fin'}<input id="te-fin" type="datetime-local" value={w ? w.end : ''} disabled={!t.inicio} onChange={e => setFin(e.target.value)} /></label>
        <div className="fld"><span>Duración en calendario</span><b className="big">{fH(hh / n)}</b><small className="mut">{fN(hh)} HH ÷ {n} operario{n > 1 ? 's' : ''}</small></div>
        {w && !w.ok && <p className="note bad g2">Faltan {fN(w.falta)} h extra por habilitar en el calendario para poder calcular el fin.</p>}
        {isNew && !parent && !t.corte && <div className="g2 fld nprocs"><span>Otros procesos de la pieza</span>
          {procs.length === 0 ? <small className="mut">Si la pieza lleva más de un proceso (por ejemplo tornería y después fresado), sumalos acá. Cada uno queda como una parte con su operario y sus horas, y arranca cuando termina el anterior.</small>
            : <><div className="nproc"><b className="mut">1.</b><span className="mut np1">Lo de arriba: {t.procNom && <b>{t.procNom} · </b>}{t.operacionId ? operName(S, t.operacionId) : 'Sin operación'} · {fN(hh)} HH</span></div>{procs.map((p, i) => { const setP = (k, v) => setProcs(l => l.map((y, j) => j === i ? { ...y, [k]: v } : y));
              const aptos = p.operacionId ? opsAZ(S).filter(o => o.activo && E.nivelOp(o, p.operacionId) > 0) : [];
              return <div key={i} className="nproc"><b className="mut">{i + 2}.</b>
                <ProcNoms id={'dl-p' + i} op={p.operacionId} /><input list={'dl-p' + i} value={p.nom || ''} maxLength={60} placeholder="Nombre (opcional)" aria-label={'Nombre del proceso ' + (i + 2)} onChange={e => setP('nom', e.target.value)} />
                <select value={p.operacionId} aria-label="Operación" onChange={e => setP('operacionId', e.target.value)}><option value="">Operación…</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
                <select value={p.op} aria-label="Operario" onChange={e => setP('op', e.target.value)}><option value="">Sin asignar</option>{aptos.length > 0 && <optgroup label="Hacen esta operación">{aptos.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</optgroup>}<optgroup label="Todos">{opsAZ(S).filter(o => o.activo && !aptos.includes(o)).map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</optgroup></select>
                <input type="number" min="0" step="0.5" value={p.hh} placeholder="HH" aria-label="Horas-hombre" onChange={e => setP('hh', e.target.value)} />
                <button type="button" className="btn sm" title="Quitar este proceso" onClick={() => setProcs(l => l.filter((y, j) => j !== i))}>✕</button></div>; })}</>}
          <div><button type="button" className="btn sm" onClick={() => setProcs(l => [...l, { operacionId: '', nom: '', op: '', hh: '' }])}>+ Otro proceso</button> <button type="button" className="btn sm" title="Mirar el calendario de los operarios: días y horas libres" onClick={() => setCalOtro(true)}>📅 Ver calendario</button></div></div>}
        <label>Estado<select id="te-est" value={sinF(t) ? 'sinfecha' : estDe(t)} onChange={e => { const v = e.target.value; estMano.current = true; if (v === 'sinfecha' && !sinF(t)) { setAskFin(true); return; } setT(p => v === 'sinfecha' ? { ...p, estado: 'terminada', sinFecha: true, finReal: null, realFin: false } : { ...p, estado: v, sinFecha: false, proximo: v === 'proximo' ? (p.proximo || E.nowDT()) : null }); }}><option>pendiente</option><option value="proximo">próximo a realizar</option><option>en proceso</option><option value="terminada">finalizada</option><option value="sinfecha">finalizada, sin fecha puntual</option></select></label>
        {!isNew && <TranscurreEd t={orig} />}
        {sinF(t) && <div className="g2"><small className="hint">Finalizada sin día ni hora puntual: no tiene fecha de fin real y no corre lo que viene detrás. Las horas reales que cargues suman al proyecto, pero no entran al promedio de Tiempos.</small></div>}
        {t.estado === 'terminada' && !t.sinFecha && (() => { const h = t.realFin ? hhEntre(t.finReal) : 0, malo = t.realFin && t.finReal && t.inicio && t.finReal <= t.inicio;
          return <label>Fin real<span className="incalc"><input id="te-finr" type="datetime-local" value={t.realFin ? (t.finReal || '').slice(0, 16) : ''} min={t.inicio || undefined} onChange={e => setFinReal(e.target.value)} /><button type="button" className="btn sm" title="Poner la fecha y hora actual" onClick={() => setFinReal(E.nowDT())}>Ahora</button></span>
            {malo ? <small className="hint bad">Tiene que ser después del inicio ({fDT(t.inicio)}).</small>
              : t.realFin ? <small className="hint ok">Del {fDT(t.inicio)} al {fDT(t.finReal)}: {fN(h / n)} h trabajables{n > 1 ? ` × ${n} operarios` : ''} = {fN(h)} HH. El Gantt y el calendario muestran esto.{Math.abs(h - (Number(t.hhReal) || 0)) > 0.01 && <> <button type="button" className="lnk sm" onClick={() => set('hhReal', h)}>usar {fN(h)} h</button></>} <button type="button" className="lnk sm" onClick={() => setFinReal('')}>volver a lo planificado</button></small>
              : <small className="hint">Cargá cuándo terminó: te calculo las horas reales y el Gantt y el calendario pasan a mostrar lo que duró (hoy muestran lo planificado).</small>}</label>; })()}
        <div className="g2 hx4">
          <label>Avance %<input id="te-av" type="number" min="0" max="100" step="5" value={t.estado === 'terminada' ? 100 : t.avance} disabled={t.estado === 'terminada'} onChange={e => set('avance', e.target.value)} /></label>
          <label title="Lo que la pieza llevó de verdad (cronómetro o carga a mano). Son las que entran a Tiempos y Costos, a los promedios y a Estadísticas">Horas-hombre reales<span className="incalc"><input id="te-real" type="number" min="0" step="0.5" value={t.hhReal} onChange={e => set('hhReal', e.target.value)} /><CalcBtn cant={E.unidadesDe(t)} titulo={(t.nombre || 'Pieza') + ' · horas reales'} onUse={v => set('hhReal', Math.round(v * 100) / 100)} /></span></label>
          <label title="Horas de trabajo que no pasan por el calendario del operario (por ejemplo limpieza). Suman solo al costo de la pieza y del proyecto.">Horas adicionales<input id="te-hx" type="number" min="0" step="0.5" value={t.hhExtra ?? ''} onChange={e => set('hhExtra', e.target.value)} /></label>
          <div className="hxtot"><span className="hxl">Horas totales</span><div id="te-htot" className="hxval">{fN((Number(t.hhReal) || 0) + (Number(t.hhExtra) || 0))}</div></div>
        </div>
        <small className="hint g2">Planificadas = la estimación con la que se programa (arriba). Reales = lo que llevó de verdad; con ellas se arman los promedios y el costo. Horas totales = reales + adicionales.</small>
        <label className="chk g2"><input id="te-stk" type="checkbox" checked={!!t.stock} onChange={e => set('stock', e.target.checked)} /> Pieza de stock: costea sus horas adicionales y no entra al promedio de Tiempos</label>
        <label className="g2">Observaciones<textarea id="te-obs" rows="2" value={t.obs || ''} onChange={e => set('obs', e.target.value)} placeholder="Recordatorios y pendientes de esta pieza" /></label>
        {/* 21/12: Material y Peso total se quitaron del editor: el material va en la Ficha de la pieza (los datos guardados no se borran) */}
        {t.nombre && t.nombre.trim() && <div className="g2 tefi"><div><b>Ficha de la pieza</b> <small className="mut">· vale para todas las veces que se fabrica (ítem de StockApp, largo y material para el costo)</small></div><FichaStockLinea k={E.claveCod(t.nombre.replace(/\s*\(parte \d+\)\s*$/i, ''))} nombre={t.nombre} /></div>}
        {pvT && <><div className="g2 fld"><b>Post venta</b><small className="mut">Dejá acá el registro de lo que se hizo y se envió: sirve para cruzarlo con los remitos de depósito.</small></div>
          <label className="chk g2" title="Destildala si es un subproducto que se usa para armar otra pieza: no aparece en el Registro de envíos ni da avisos de envío."><input id="te-desp" type="checkbox" checked={E.seDespacha(t)} onChange={e => set('despachar', e.target.checked)} /> Pieza para despachar <small className="mut">(si no se despacha, es un subproducto para armar otra pieza)</small></label>
          <label>Origen<select id="te-ori" value={t.origen || 'fabricada'} onChange={e => set('origen', e.target.value)}><option value="fabricada">Fabricada por nosotros</option><option value="reventa">Reventa (pasa mano)</option></select></label>
          <label>Motivo<select id="te-mot" value={t.motivo || ''} onChange={e => set('motivo', e.target.value)}><option value="">—</option>{MOTIVOS_PV.map(m => <option key={m}>{m}</option>)}</select></label>
          {E.seDespacha(t) && <><label>Cantidad enviada<input id="te-cenv" type="number" min="0" value={t.cantEnv ?? ''} placeholder={'de ' + (Number(t.cant) || 0)} onChange={e => { set('cantEnv', e.target.value === '' ? '' : Number(e.target.value)); if (Number(e.target.value) > 0 && !t.fechaEnvio) set('fechaEnvio', E.today()); }} /></label>
          <label>Fecha de envío<input id="te-fenv" type="date" value={t.fechaEnvio || ''} onChange={e => set('fechaEnvio', e.target.value)} /></label>
          <label>N° de remito<input id="te-rem" value={t.remito || ''} onChange={e => set('remito', e.target.value)} /></label>
          <label>Destinatario / destino<input id="te-dest" value={t.destinatario || ''} onChange={e => set('destinatario', e.target.value)} /></label>
          <label className="chk g2"><input type="checkbox" checked={!!t.remitoOk} disabled={!t.remito} onChange={e => set('remitoOk', e.target.checked)} /> Remito verificado en depósito (doble check)</label></>}</>}
        <div className="g2 fld preds"><button type="button" className="predh" aria-expanded={predOpen} onClick={() => setPredOpen(!predOpen)}>
            <span className="car">{predOpen ? '▾' : '▸'}</span><span>Empieza después de (predecesoras)</span><span className="cnt">{(t.preds || []).length}</span></button>
          {(t.preds || []).length > 0 && <div className="togs">{t.preds.map(pid => V.byId[pid] && <button key={pid} type="button" className="togb on" title="Tocá para quitarla" onClick={() => togPred(pid)}>{etiqueta(V, V.byId[pid])} ✕</button>)}</div>}
          {predOpen && <div className="predbox">
            {scope.length === 0 ? <small className="mut">No hay otras tareas en este {t.tipo === 'proy' ? 'proyecto' : 'pedido'}.</small> : <>
              <input id="te-pq" type="search" placeholder={`Buscar entre ${scope.length} piezas`} value={pq} onChange={e => setPq(e.target.value)} autoFocus />
              <div className="predlist">{scope.filter(x => !(t.preds || []).includes(x.id) && (!pq.trim() || etiqueta(V, x).toLowerCase().includes(pq.trim().toLowerCase()))).map(x => <button key={x.id} type="button" className="predit" onClick={() => togPred(x.id)}><span>+</span>{etiqueta(V, x)}</button>)}
                {scope.filter(x => !(t.preds || []).includes(x.id) && (!pq.trim() || etiqueta(V, x).toLowerCase().includes(pq.trim().toLowerCase()))).length === 0 && <small className="mut">Ninguna pieza coincide con "{pq}".</small>}</div></>}
          </div>}</div></>}
    </div>
    {askFin && <FechaFinEdDlg onElegir={finDesdeDlg} onClose={() => setAskFin(false)} />}
    {calOtro && <CalOpDlg opIni={(procs.find(x => x.op) || {}).op || t.ops[0]} asignados={[...new Set([...t.ops, ...procs.map(x => x.op).filter(Boolean)])]} onClose={() => setCalOtro(false)} />}
    {calOp && <CalOpDlg opIni={t.ops[0]} asignados={t.ops} tar={{ ...t, hh }} onElegir={(ini, op, solo) => setT(p => ({ ...p, ops: solo ? [op] : p.ops.includes(op) ? p.ops : [...p.ops, op], inicio: ini }))} onClose={() => setCalOp(false)} />}
  </Modal>;
}

// 21/12: tiempo que va transcurriendo de una tarea en proceso (editor de tarea). Se refresca cada 30 s.
const crTxt = (S, t) => { const l = E.llevado(S, t), h = Number(t.hh) || 0; return { l, h, run: E.corriendo(t), pct: h ? l / h * 100 : 0, pasada: l > h + 0.01 }; };
function TranscurreEd({ t }) {
  const { S, up, ui } = useApp(); useReloj();
  if (!t || t.estado !== 'en proceso' || t.tercerizada || E.estaFrenada(t)) return null;
  const c = crTxt(S, t), desde = (t.crono && t.crono.desde) || t.inicio;
  return <div className={'g2 te-crono' + (c.run ? ' run' : '') + (c.pasada ? ' pasada' : '')} role="status">
    <span className="te-cr-t">{c.run ? '⏱ En curso' : '⏸ En pausa'}{desde ? <small className="mut"> · {c.run ? 'corre desde' : 'último inicio'} {fDT(desde)}</small> : null}</span>
    <span className="te-cr-v">Lleva <b>{fHM(c.l)}</b> de {fHM(c.h)} planificadas <b className="te-cr-p">{Math.round(c.pct)}%</b>{c.pasada ? <small> · pasada {fHM(c.l - c.h)}</small> : null}</span>
    <Bar v={c.pct} color={c.pasada ? 'var(--bad)' : undefined} />
    <small className="mut">Horas-hombre trabajables (según el horario{t.ops.length > 1 ? `, × ${t.ops.length} operarios` : ''}). Se actualiza sola.</small>
    {c.run && !(Number(t.crono.acum) > 0) && t.inicio && t.inicio < t.crono.desde && <span className="te-cr-fix">Empezó a contar el {fDT(t.crono.desde)}, después del inicio cargado. <button type="button" className="btn sm" title="El tiempo pasa a contar desde el Inicio de la tarea" onClick={() => { up(s => E.patchTask(s, t.id, { crono: { ...t.crono, desde: t.inicio } })); ui.toast(`Ahora cuenta desde ${fDT(t.inicio)}`); }}>Contar desde el inicio ({fDT(t.inicio)})</button></span>}
  </div>;
}
/* ================= PANEL DE OPERARIO ================= */
function OpTask({ t, op }) {
  const { S, V, up, ui } = useApp(); const r = V.D[t.id]; const run = E.corriendo(t), pausa = !!t.pausada || (t.estado === 'en proceso' && !run), llev = E.llevado(S, t);
  const [av, setAv] = useState(r.avance); const [fin, setFin] = useState(false); const [real, setReal] = useState(0); const [dlg, setDlg] = useState(null);
  useEffect(() => { setAv(r.avance); }, [r.avance]);
  const fre = E.estaFrenada(t);
  const commit = () => { if (Number(av) !== r.avance) up(s => E.patchTask(s, t.id, { avance: Number(av) })); };
  return <div className={'optask' + (run ? ' run' : '')}>
    <div className="row"><Chip t={t} small /><b>{etiqueta(V, t)}</b><span className={'est e-' + (pausa ? 'pausa' : estDe(t).replace(' ', ''))}>{run ? 'en curso' : pausa ? 'en pausa' : estTxt(estDe(t))}</span></div>
    <span className="mut">{operName(S, t.operacionId)} · {fH(t.hh)} HH{t.ops.length > 1 ? ` entre ${t.ops.length} (${fH(r.durCal)} en calendario)` : ''} · {t.turno === 'extra' ? 'extra · ' : t.turno === 'ambos' ? 'normal + extra · ' : ''}{fDT(t.inicio)} → {fDT(r.fin)}</span>
    {(() => { const esp = espera(S, V, t); return esp && <span className="tag">⧖ Espera a {esp.nombre}{esp.fin ? ` (termina ${fDT(esp.fin)})` : ''}</span>; })()}
    <FrenoTag t={t} />
    {dlg === 'partirOps' && <PartirOpsDlg id={t.id} onClose={() => setDlg(null)} />}{dlg === 'frenar' && <FrenarDlg id={t.id} pausa={run} onClose={() => setDlg(null)} />}{dlg === 'retomar' && <RetomarDlg id={t.id} onClose={() => setDlg(null)} />}{(dlg === 'reanudar' || dlg === 'iniciar') && <ReanudarDlg id={t.id} ini={dlg === 'iniciar'} onClose={() => setDlg(null)} />}
    {fre ? <div className="row"><button className="btn pri-b" onClick={() => setDlg('retomar')}>Retomar</button><button className="btn" title="Arranca ahora con los mismos operarios" onClick={() => iniciarConAviso(S, up, ui, t.id)}>Retomar ya</button><button className="btn" onClick={() => up(s => E.unassign(s, t.id, op))}>Quitar</button></div> : <>
    {t.estado === 'en proceso' && <div className="row crono"><Bar v={t.hh ? llev / t.hh * 100 : 0} color={llev > t.hh + 0.01 ? 'var(--bad)' : undefined} /><span>Llevado <b>{fHM(llev)}</b> de {fHM(t.hh)} proyectadas{t.ops.length > 1 ? ' (suma de los operarios)' : ''}</span></div>}
    {fin ? <div className="finbox"><b className="finbox-t">✔ Finalizar esta tarea</b>
      <div className="row"><span className="mut">Tiempo real (horas-hombre)</span><HM value={real} onChange={setReal} cant={E.unidadesDe(t)} titulo={t.nombre} /></div>
      <div className="row"><span className="mut">Proyectado {fHM(t.hh)} ·</span><Desvio real={real} plan={t.hh} /></div>
      <div className="row"><button className="btn pri-b" onClick={() => cerrarTarea(up, ui, t.id, real, true)}>Confirmar</button><button className="btn" onClick={() => setFin(false)}>Cancelar</button></div></div>
      : <div className="row">
        <input className="rng" type="range" min="0" max="100" step="5" value={av} aria-label="Avance" onChange={e => setAv(e.target.value)} onPointerUp={commit} onKeyUp={commit} onBlur={commit} /><span className="pct">{Math.round(av)}%</span>
        {run && t.ops.length > 1 && <button className="btn" title="La tarea se parte: lo hecho queda cerrado y el resto sigue con los demás" onClick={() => up(s => E.salir(s, t.id, op))}>{opName(S, op)} sale</button>}
        {run ? <button className="btn" title="Parte la tarea: cierra lo hecho hasta ahora. Elegís si lo que falta sigue en la cola o queda frenado" onClick={() => setDlg('frenar')}>Pausar</button> : <><button className="btn" onClick={() => setDlg(pausa ? 'reanudar' : 'iniciar')}>{pausa ? 'Reanudar' : 'Iniciar'}</button><button className="btn" title="Para el trabajo por días: lo que falta queda frenado" onClick={() => setDlg('frenar')}>Frenar</button></>}
        <button className="btn pri-b" onClick={() => { setReal(llev > 0 ? llev : t.hh); setFin(true); }}>Finalizar</button>
        {run && t.turno !== 'ambos' && (() => { const ta = E.turnoAhora(S, t.ops); return ta && ta !== t.turno; })() && <button className="btn warn-b" title="La tarea sigue corriendo: lo hecho queda en su turno y desde ahora cuenta en el otro" onClick={() => up(s => E.pasarTurno(s, t.id, t.turno === 'extra' ? 'normal' : 'extra'))}>Ahora es turno {t.turno === 'extra' ? 'normal' : 'extra'}: seguir ahí</button>}
        {(llev > 0 || t.avance > 0 || t.pausada || t.parte) && !run && t.turno !== 'ambos' && <button className="btn" title={t.turno === 'extra' ? 'Lo hecho queda en horas extra; lo que falta pasa al turno normal' : 'Lo hecho queda en el turno normal; lo que falta pasa a horas extra'} onClick={() => up(s => E.pasarTurno(s, t.id, t.turno === 'extra' ? 'normal' : 'extra'))}>{t.turno === 'extra' ? 'Seguir en turno normal' : 'Seguir en horas extra'}</button>}
        {E.puedePartirOps(S, t) && <button className="btn" title="Repartirla entre dos o más operarios, cada uno con sus horas" onClick={() => setDlg('partirOps')}>Partir entre operarios</button>}
        <button className="btn" onClick={() => up(s => E.unassign(s, t.id, op))}>Quitar</button></div>}</>}
  </div>;
}
function DoneRow({ t }) {
  const { V, up } = useApp(); const [ed, setEd] = useState(false); const [real, setReal] = useState(t.hhReal || 0);
  return <div className="optask done">
    <div className="row"><Chip t={t} small /><b>{etiqueta(V, t)}</b><span className="mut">finalizada {(t.finReal || '').slice(11, 16)}</span></div>
    {ed ? <div className="row"><HM value={real} onChange={setReal} cant={E.unidadesDe(t)} titulo={t.nombre} /><button className="btn sm pri-b" onClick={() => { up(s => E.patchTask(s, t.id, { hhReal: Math.round(real * 100) / 100, crono: { acum: real, desde: null } })); setEd(false); }}>Guardar</button><button className="btn sm" onClick={() => setEd(false)}>Cancelar</button></div>
      : <div className="row"><span>Real <b>{fHM(t.hhReal)}</b> · proyectado {fHM(t.hh)} ·</span><Desvio real={t.hhReal} plan={t.hh} /><button className="btn sm" onClick={() => { setReal(t.hhReal || 0); setEd(true); }}>Corregir</button></div>}
  </div>;
}
// Tareas sin asignar para darle a un operario: agrupadas por proyecto / OV-OC o por pieza, con filtros
const claveP = t => { const c = (t.codigo || '').trim().toUpperCase(); if (c) return c; const n = (t.nombre || '').trim(); const m = n.match(/^[A-Z]{2,6}-?\d[\w.-]*/i); return m ? m[0].toUpperCase() : 'N:' + n.toLowerCase(); };
const nomP = (V, t) => (t.codigo ? t.codigo + ' ' : '') + etiqueta(V, t);
function DarTareas({ op, grande }) {
  const { S, V, up, ui } = useApp(); const o = S.operarios.find(x => x.id === op) || {};
  const [vista, setVista] = useState('origen'); const [fOp, setFOp] = useState(''); const [q, setQ] = useState(''); const [fp, setFp] = useState('');
  const [sel, setSel] = useState(() => new Set()); const [ab, setAb] = useState({});
  useEffect(() => { setSel(new Set()); }, [op]);
  const todas = S.tareas.filter(t => !t.ops.length && !V.D[t.id].parent && t.estado !== 'terminada');
  const rep = {}; todas.forEach(t => { const k = claveP(t); rep[k] = (rep[k] || 0) + 1; });
  const suyas = E.opsDeOp(o);
  const ql = q.trim().toLowerCase();
  const libres = todas.filter(t => (!fp || t.prioridad === fp) && (!fOp || (fOp === '*' ? suyas.includes(t.operacionId) : t.operacionId === fOp)) && (!ql || (nomP(V, t) + ' ' + E.chipOf(S, V, t).txt).toLowerCase().includes(ql)))
    .sort((a, b) => (E.esProximo(b) - E.esProximo(a)) || (E.esProximo(a) && a.proximo !== b.proximo ? (a.proximo < b.proximo ? -1 : 1) : 0) || PRI[a.prioridad] - PRI[b.prioridad] || ((a.inicio || a.creada || '') < (b.inicio || b.creada || '') ? -1 : 1));   // primero las marcadas como próximo a realizar
  const grupos = []; const gi = {};
  libres.forEach(t => {
    let k, g;
    if (vista === 'pieza') { k = claveP(t); g = () => ({ k, tit: nomP(V, t).split(' · ')[0], color: 'var(--accent)', ini: '' }); }
    else if (t.tipo === 'proy') { const p = S.proyectos.find(x => x.id === t.proyId) || {}; k = 'p:' + t.proyId; g = () => ({ k, tit: p.nombre || 'Proyecto', color: p.color, ini: p.ini, orden: 0 }); }
    else { k = 'rep'; g = () => ({ k, tit: 'Repuestos', sub: 'todas las OV y OC', color: 'var(--accent)', ini: 'REP', orden: 1 }); }
    if (!gi[k]) { gi[k] = { ...g(), items: [] }; grupos.push(gi[k]); } gi[k].items.push(t);
  });
  if (vista === 'pieza') grupos.sort((a, b) => b.items.length - a.items.length);
  else { // siempre un desplegable por proyecto (aunque no tenga nada para darle) y uno con todos los repuestos
    const out = S.proyectos.map(p => gi['p:' + p.id] || { k: 'p:' + p.id, tit: p.nombre, color: p.color, ini: p.ini, items: [] });
    out.push(gi.rep || { k: 'rep', tit: 'Repuestos', sub: 'todas las OV y OC', color: 'var(--accent)', ini: 'REP', items: [] });
    grupos.splice(0, grupos.length, ...out);
  }
  const filtrando = !!(ql || fOp || fp);
  const abierto = g => ab[g.k] !== undefined ? ab[g.k] : (filtrando && g.items.length > 0) || (vista === 'pieza' && g.items.length > 1);
  const orden = grupos.flatMap(g => g.items.map(t => t.id));
  const tog = id => setSel(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const togG = g => setSel(p => { const n = new Set(p); const all = g.items.every(t => n.has(t.id)); g.items.forEach(t => all ? n.delete(t.id) : n.add(t.id)); return n; });
  const dar = (ids, turno) => { if (!ids.length) return; up(s => ids.reduce((a, id) => E.assignTo(a, id, op, null, turno), s)); setSel(new Set()); ui.toast(`${ids.length === 1 ? 'Asignada' : ids.length + ' tareas asignadas, una detrás de la otra,'} a ${o.nombre} en ${turno === 'extra' ? 'horas extra' : turno === 'ambos' ? 'turno normal + extras' : 'turno normal'}`); };
  const elegidas = orden.filter(id => sel.has(id)); const hhSel = elegidas.reduce((a, id) => a + (Number(V.byId[id].hh) || 0), 0);
  const repetidas = Object.values(rep).filter(n => n > 1).length;
  return <div className={'dart' + (grande ? ' grande' : '')}>
    <div className="sec-h"><h3>Tareas para darle <span className="cnt">{libres.length}{libres.length !== todas.length ? ' de ' + todas.length : ''}</span></h3>
      <div className="seg"><button className={vista === 'origen' ? 'on' : ''} onClick={() => setVista('origen')}>Por proyecto / Repuestos</button><button className={vista === 'pieza' ? 'on' : ''} onClick={() => setVista('pieza')}>Por pieza{repetidas ? ` (${repetidas} repetidas)` : ''}</button></div></div>
    <div className="dart-f">
      <input type="search" className="dq" placeholder="Buscar pieza, código, OV o proyecto" value={q} onChange={e => setQ(e.target.value)} aria-label="Buscar pieza" />
      <select value={fOp} onChange={e => setFOp(e.target.value)} aria-label="Operación"><option value="">Toda operación</option>{suyas.length > 0 && <option value="*">★ Las suyas ({suyas.map(x => operName(S, x)).join(' / ')})</option>}{S.operaciones.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
      <select value={fp} onChange={e => setFp(e.target.value)} aria-label="Prioridad"><option value="">Toda prioridad</option><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select>
      {filtrando && <button className="btn sm" onClick={() => { setQ(''); setFOp(''); setFp(''); }}>Limpiar filtros</button>}
    </div>
    {todas.length === 0 ? <Vacio ic="ok" t="No hay tareas para darle">Todas las tareas ya tienen operario asignado.</Vacio> : libres.length === 0 && <Vacio ic="buscar" chico t="Ninguna tarea coincide con los filtros" />}
    {grupos.map(g => { const op_ = abierto(g); const n = g.items.filter(t => sel.has(t.id)).length; const hh = g.items.reduce((a, t) => a + (Number(t.hh) || 0), 0);
      return <div key={g.k} className={'dgrp' + (op_ ? ' on' : '') + (g.items.length ? '' : ' vacio')} style={{ '--c': g.color }}>
        <div className="dgrp-h">
          <input type="checkbox" disabled={!g.items.length} checked={n > 0 && n === g.items.length} ref={el => { if (el) el.indeterminate = n > 0 && n < g.items.length; }} onChange={() => togG(g)} aria-label={'Elegir todas de ' + g.tit} />
          <button className="dgrp-t" onClick={() => setAb({ ...ab, [g.k]: !op_ })}>
            <span className="car">{op_ ? '▾' : '▸'}</span>{vista === 'pieza' ? <span className="dpz">{g.items.length > 1 ? '×' + g.items.length : '·'}</span> : <span className="chip" style={{ '--c': g.color }}>{g.ini}</span>}
            <b>{g.tit}</b>{g.sub && <span className="mut">({g.sub})</span>}<span className="cnt">{g.items.length}</span><span className="mut">{fN(hh)} HH{vista === 'pieza' ? ` · ${g.items.reduce((a, t) => a + (Number(t.cant) || 0), 0)} unid.` : ''}</span></button>
          {vista === 'pieza' && g.items.length > 1 && <button className="btn sm pri-b" onClick={() => dar(g.items.map(t => t.id), 'normal')} title="Se las da una detrás de la otra">Darle las {g.items.length} juntas</button>}
        </div>
        {op_ && <div className="dgrp-b">{g.items.length === 0 && <p className="mut">{filtrando ? 'Nada coincide con los filtros.' : 'No tiene tareas sin asignar.'}</p>}{g.items.map(t => { const k = claveP(t); const mia = suyas.includes(t.operacionId);
          return <div key={t.id} className={'ditem' + (sel.has(t.id) ? ' sel' : '')}>
            <input type="checkbox" checked={sel.has(t.id)} onChange={() => tog(t.id)} aria-label={'Elegir ' + nomP(V, t)} />
            <div className="dn"><span className="drow"><Chip t={t} small /><b>{nomP(V, t)}</b><Pri p={t.prioridad} />{E.esProximo(t) && <span className="mk prox" title="Próximo a realizar">⏭</span>}
              {vista === 'origen' && rep[k] > 1 && <button className="tag rep" title="Ver todas juntas" onClick={() => { setVista('pieza'); setQ(t.codigo || t.nombre); }}>se repite ×{rep[k]}</button>}</span>
              <span className="mut">{mia ? <b className="suya">★ {operName(S, t.operacionId)}</b> : operName(S, t.operacionId)} · cant. {cantTxt(t)} · {fH(t.hh)}{t.entrega ? ` · entrega ${fD(t.entrega)}` : ''}</span></div>
            <span className="row dbt"><button className="btn sm" onClick={() => dar([t.id], 'normal')}>Normal</button><button className="btn sm" onClick={() => dar([t.id], 'extra')}>Extra</button><button className="btn sm" title="Usa el turno normal y también las horas extra de cada día" onClick={() => dar([t.id], 'ambos')}>N + E</button></span>
          </div>; })}</div>}
      </div>; })}
    {elegidas.length > 0 && <div className="dbar"><b>{elegidas.length} elegidas</b><span className="mut">{fN(hhSel)} HH · se las da una detrás de la otra</span><span className="sp" />
      <button className="btn pri-b" onClick={() => dar(elegidas, 'normal')}>Dar en normal</button><button className="btn" onClick={() => dar(elegidas, 'extra')}>Dar en extra</button><button className="btn" onClick={() => dar(elegidas, 'ambos')}>Normal + extra</button><button className="btn ghost" onClick={() => setSel(new Set())}>Cancelar</button></div>}
  </div>;
}
// Edición en lote: la misma pieza repetida en varios ensamblajes. Las horas se reparten según la cantidad de cada uno.
function LoteEditor({ ids: ids0, titulo, onClose }) {
  const { S, V, up, ui, pm } = useApp();
  const [mas, setMas] = useState([]), ids = mas.length ? [...ids0, ...mas] : ids0;   // 18/12: la misma pieza sumada desde otro proyecto, OV/OC, caso o taller
  const fuera = useMemo(() => E.mismasPiezasFuera(S, ids).filter(t => !V.D[t.id].parent), [S, ids.length]);
  const ts = ids.map(id => V.byId[id]).filter(t => t && !V.D[t.id].parent);
  const cantT = ts.reduce((a, t) => a + (Number(t.cant) || 0), 0) || ts.length;
  const peso = t => cantT ? (Number(t.cant) || (cantT === ts.length ? 1 : 0)) / cantT : 1 / ts.length;
  const hhAct = ts.reduce((a, t) => a + (Number(t.hh) || 0), 0), realAct = ts.reduce((a, t) => a + (Number(t.hhReal) || 0), 0);
  // hhModo: 'total' (se reparte según la cantidad), 'pieza' (las mismas horas a cada pieza) o 'unidad' (horas por unidad × cantidad). Si todas son la misma pieza repetida, arranca en 'total'; si son piezas distintas, en 'pieza'.
  const mismaPieza = new Set(ts.map(claveP)).size <= 1;
  const FAMS = famOrden(S), kF = t => E.claveCod((t.nombre || '').replace(/\s*\(parte \d+\)\s*$/i, ''));
  const [f, setF] = useState({ operacionId: '', prioridad: '', turno: '', ops: null, inicio: '', pegar: false, seguidas: true, hh: '', hhModo: mismaPieza ? 'total' : 'pieza', hhPrev: '', un: {}, real: '', estado: '', famId: '', famNueva: '', tipoNueva: '' });
  const set = (k, v) => setF(p => ({ ...p, [k]: v }));
  const n2 = v => Math.round(v * 100) / 100;
  // 11/12: modo 'familia' = cada pieza recibe la estimación de su familia (por unión: sus uniones × horas por unión; por pieza: horas por unidad × cantidad).
  // Al elegir una familia existente (y sin horas escritas) el modo pasa solo a 'familia'; la estimación se calcula como si la familia ya estuviera asignada.
  const famSel = pm.admin && f.famId && f.famId !== '-' && f.famId !== '+' ? FAMS.find(x => x.id === f.famId) : null;
  const elegirFam = v => setF(p => { const real = !!v && v !== '-' && v !== '+', q = { ...p, famId: v };
    if (real && p.hh === '' && p.hhModo !== 'familia') { q.hhModo = 'familia'; q.hhPrev = p.hhModo; }
    else if (!real && p.hhModo === 'familia') q.hhModo = p.hhPrev || (mismaPieza ? 'total' : 'pieza');
    return q; });
  const EST = useMemo(() => {
    let S2 = famSel ? ponFam(S, [...new Set(ts.map(kF).filter(Boolean))], famSel.id) : S; const m = {};
    Object.entries(f.un).forEach(([k, v]) => { if (v !== '') S2 = conFicha(S2, k, { uniones: Math.max(0, Number(v) || 0) }); });   // uniones escritas en la tabla (todavía sin guardar)
    ts.forEach(t => { const hi = E.historial(S2, t.nombre), u = E.unidadesDe(t), fm = E.familiaDe(S2, kF(t));
      // 14/12: sin familia también estima, con el promedio de las veces que la pieza ya se fabricó (igual que "Sugerir" en el editor de una tarea)
      m[t.id] = hi && hi.porUnidad > 0 ? { hh: n2(hi.porUnidad * u), hi, u, fm, fuente: hi.fam ? 'familia' : 'promedio' }
        : { hh: null, fm, motivo: !fm ? 'sin familia ni fabricaciones anteriores' : E.porUnion(fm) && !(E.unionesDe(S2, kF(t)) > 0) ? 'sin uniones en la ficha' : 'la familia aún no tiene tiempos' }; });
    const fams = [...new Set(ts.map(t => (m[t.id].fm || {}).id).filter(Boolean))], fam = fams.length === 1 && ts.every(t => m[t.id].fm) ? m[ts[0].id].fm : null;
    return { m, fam, fu: fam && E.porUnion(fam) ? E.famUnion(S2, fam) : null };
  }, [S, f.famId, f.un, mas]);
  const estFam = t => EST.m[t.id] || { hh: null, motivo: 'sin familia' }, sinEst = ts.filter(t => estFam(t).hh == null);
  const usaFam = f.hhModo === 'familia', hayUn = usaFam && Object.values(f.un).some(v => v !== ''), cambiaHH = usaFam ? sinEst.length < ts.length : f.hh !== '';
  const colUn = usaFam && ts.some(t => estFam(t).fm && E.porUnion(estFam(t).fm));
  const nuevoHH = t => usaFam ? (estFam(t).hh != null ? estFam(t).hh : Number(t.hh) || 0) : f.hh === '' ? Number(t.hh) || 0 : f.hhModo === 'pieza' ? n2(Number(f.hh)) : f.hhModo === 'unidad' ? n2(Number(f.hh) * Math.max(1, Number(t.cant) || 1)) : n2(Number(f.hh) * peso(t));
  // 14/12: sugerencia del promedio: aparece mientras no se eligió el modo ni se escribieron horas; no se aplica sola
  const conHist = ts.filter(t => estFam(t).hh != null), sugTot = ts.reduce((a, t) => a + (estFam(t).hh != null ? estFam(t).hh : Number(t.hh) || 0), 0);
  const sugerirProm = !usaFam && f.hh === '' && conHist.length > 0 && Math.abs(sugTot - hhAct) > 0.005;
  const nuevoReal = t => f.real !== '' ? n2(Number(f.real) * peso(t)) : Number(t.hhReal) || 0;
  // 30/12: «Pegar a la anterior» en lote. La ventana muestra dónde queda cada pieza antes de aplicar; al aplicar se hace la misma cuenta.
  const orden = ts.slice().sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : 1).map(t => t.id);
  const campos = t => { const p = {}; if (f.operacionId) { p.operacionId = f.operacionId; p.opAuto = false; } if (f.prioridad) p.prioridad = f.prioridad; if (f.turno) p.turno = f.turno; if (f.ops) p.ops = f.ops; if (cambiaHH) p.hh = nuevoHH(t); return p; };
  const conPegado = s0 => { let s = s0; orden.forEach(id => { const t = s.tareas.find(x => x.id === id); if (t) s = E.patchTask(s, id, campos(t)); });
    const r = E.pegarLote(s, orden, f.seguidas); s = r.S;
    if (f.ops || f.turno || cambiaHH) orden.filter(id => !r.ids.includes(id) && s.tareas.some(x => x.id === id)).forEach(id => { s = E.patchTask(s, id, {}, true); });
    return { ...r, S: s }; };
  const puedePegar = ts.some(t => (f.ops || t.ops).length && E.esPend(t) && !E.estaFrenada(t));
  const PG = useMemo(() => f.pegar ? conPegado(S) : null, [S, f, mas]);
  const pegIni = PG && PG.pegs.length ? PG.pegs.reduce((a, p) => !a || p.ini < a ? p.ini : a, '') : '';
  const pegL = PG ? PG.pegs.map(p => (PG.pegs.length > 1 ? p.ops.map(o => opName(S, o)).join(', ') + ': ' : '') + pegLoteTxt(p, f.seguidas)) : [];
  const pegNo = PG ? ts.filter(t => !PG.ids.includes(t.id)) : [], pegSinOp = pegNo.filter(t => !(f.ops || t.ops).length), pegSinHH = PG ? ts.filter(t => PG.ids.includes(t.id) && !(nuevoHH(t) > 0)) : [];
  const cambia = f.operacionId || f.prioridad || f.turno || f.ops || f.inicio || pegIni || cambiaHH || hayUn || f.real !== '' || f.estado || f.famId;
  const aplicar = () => {   // pasar piezas a "En proceso": avisa si sus operarios ya tienen otras tareas en curso (se pausan)
    const otras = f.estado === 'en proceso' ? [...new Map(ts.filter(t => t.estado !== 'en proceso').flatMap(t => E.enCurso(S, f.ops || t.ops, t.id)).filter(x => !ids.includes(x.id)).map(x => [x.id, x])).values()] : [];
    if (otras.length) { ui.confirmar({ titulo: '¿Pausar lo que está en curso?', texto: `Los operarios de estas piezas ya tienen en curso: ${otras.map(x => `"${x.nombre}"`).join(', ')}. Si seguís, ${otras.length === 1 ? 'esa tarea se pausa' : 'esas tareas se pausan'} (lo hecho queda registrado y lo que falta sigue en la cola) y arrancan las piezas elegidas.`, si: 'Sí, pausar y arrancar', onSi: hacer }); return; }
    hacer(); };
  // 10/12: si se planifica en lote (con inicio) varias piezas, quedan marcadas como un "lote" para cerrarlas juntas desde Producción
  const nomLote = () => { const fs = ts.map(t => E.familiaDe(S, kF(t))), cods = new Set(ts.map(claveP)); const base = fs.every(x => x) && new Set(fs.map(x => x.id)).size === 1 ? fs[0].nombre : cods.size === 1 ? (ts[0].codigo || E.nomBase(ts[0].nombre)) : `${ts.length} piezas`; return `${base} · ${fD((f.inicio || pegIni).slice(0, 10))}`; };
  const hacer = () => {
    if (f.famId === '+' && !f.famNueva.trim()) { ui.toast('Poné el nombre de la familia nueva'); return; }
    const loteId = (f.inicio || pegIni) && ts.length > 1 ? E.uid() : null, loteNom = loteId ? nomLote() : '';
    up(s0 => { let s = f.pegar ? conPegado(s0).S : s0; let cursor = f.inicio || null;
      orden.forEach(id => { const t = s.tareas.find(x => x.id === id); if (!t) return; const p = f.pegar ? {} : campos(t);
        if (cursor) p.inicio = cursor;
        if (loteId && (!f.pegar || (t.inicio && t.estado !== 'terminada'))) { p.lote = loteId; p.loteNom = loteNom; }
        s = E.patchTask(s, id, p, !f.pegar && !!(cursor || f.ops || f.turno || cambiaHH));
        if (cursor && f.seguidas) { const t2 = s.tareas.find(x => x.id === id); cursor = E.finOf(s, t2) || cursor; }
        if (f.estado === 'sinfecha') s = E.finalizarSinFecha(s, id, nuevoReal(t));
        else if (f.estado === 'terminada') s = E.finalizar(s, id, nuevoReal(t));
        else { if (f.estado) s = E.setEstado(s, id, f.estado); if (f.real !== '') s = E.patchTask(s, id, { hhReal: nuevoReal(t), crono: { acum: nuevoReal(t), desde: null } }); }
      });
      if (f.famId && pm.admin) {   // familia de tiempo en la ficha de cada pieza (igual que en la ficha o en "Agrupar en familia")
        const ks = [...new Set(ts.map(kF).filter(Boolean))]; let fid = f.famId;
        if (fid === '+') [s, fid] = nuevaFam(s, f.famNueva, null, f.tipoNueva);
        s = ponFam(s, ks, fid === '-' ? '' : fid); }
      if (hayUn) Object.entries(f.un).forEach(([k, v]) => { if (v !== '') s = conFicha(s, k, { uniones: Math.max(0, Number(v) || 0) }); });   // uniones de cada pieza, a su ficha
      return s; }, { estadoAMano: f.estado === 'pendiente' });
    ui.toast([`${ts.length} piezas actualizadas en lote.`, ...pegL].join(' ')); onClose(); };
  const ops = opsAZ(S).filter(o => o.activo);
  return <Modal title={'Editar en lote' + (titulo ? ' · ' + titulo : '')} onClose={onClose} wide foot={<><span className="mut">{ts.length} piezas · {fN(cantT)} unidades en total</span><span className="sp" /><button className="btn" title="Finalizar juntas estas piezas y repartir las horas reales" onClick={() => ui.modal({ k: 'cierreLote', ids: ts.map(t => t.id).filter(i => { const t = V.byId[i]; return t && (t.estado !== 'terminada' || t.sinFecha) && !t.tercerizada; }) })}>✔ Cerrar en lote…</button><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!cambia} onClick={aplicar}>Aplicar a las {ts.length}</button></>}>
    <p className="mut">Lo que dejes vacío no se cambia. {usaFam ? 'Cada pieza recibe su tiempo estimado: si tiene familia, el de la familia (en las familias por unión, sus uniones × las horas por unión); si no, el promedio de las veces que ya se fabricó (horas por unidad × su cantidad).' : f.hhModo === 'total' ? 'Las horas totales se reparten entre las piezas según la cantidad que usa cada ensamblaje, así cada equipo lleva el tiempo que le corresponde.' : f.hhModo === 'pieza' ? 'Cada pieza recibe las horas que pongas (no se reparten).' : 'Cada pieza recibe las horas por unidad × su cantidad.'}</p>
    <div className="form lote">
      <label>Horas-hombre planificadas<select value={f.hhModo} onChange={e => set('hhModo', e.target.value)}><option value="familia">Según la familia o el promedio (cada pieza)</option><option value="pieza">Las mismas horas a cada pieza</option><option value="unidad">Horas por unidad (× la cantidad de cada pieza)</option><option value="total">Total del lote (se reparte según la cantidad)</option></select></label>
      {usaFam ? <label>Horas-hombre totales (plan)<span className="incalc"><input type="text" readOnly disabled value={sinEst.length === ts.length ? 'sin estimación' : fN(ts.reduce((a, t) => a + nuevoHH(t), 0)) + ' h (suma de las piezas)'} /></span></label>
      : <label>{f.hhModo === 'total' ? 'Horas-hombre totales (plan)' : f.hhModo === 'unidad' ? 'Horas por unidad (plan)' : 'Horas por pieza (plan)'}<span className="incalc"><input type="number" min="0" step="0.5" placeholder={'hoy suman ' + fN(hhAct)} value={f.hh} onChange={e => set('hh', e.target.value)} /><CalcBtn cant={f.hhModo === 'total' ? cantT : 1} titulo={f.hhModo === 'total' ? 'Horas-hombre totales del lote' : 'Horas-hombre de cada pieza'} onUse={v => set('hh', String(Math.round(v * 100) / 100))} /></span></label>}
      <label>Horas reales totales<span className="incalc"><input type="number" min="0" step="0.25" placeholder={'hoy suman ' + fN(realAct)} value={f.real} onChange={e => set('real', e.target.value)} /><CalcBtn cant={cantT} titulo="Horas reales totales del lote" onUse={v => set('real', String(Math.round(v * 100) / 100))} /></span></label>
      {pm.admin && <div className="fsel-campo"><span>Familia de tiempo</span><FamSelect S={S} FAMS={FAMS} value={f.famId} onChange={elegirFam} antes={[{ v: '', t: '— no cambiar —' }, { v: '-', t: 'Sin familia (tiempo propio)' }]} /></div>}
      {pm.admin && f.famId === '+' && <div className="g2"><input autoFocus placeholder="Nombre de la familia nueva (por ejemplo Eje motor cinta)" value={f.famNueva} onChange={e => set('famNueva', e.target.value)} /><TipoFam v={f.tipoNueva} set={v => set('tipoNueva', v)} /></div>}
      <label>Estado<select value={f.estado} onChange={e => set('estado', e.target.value)}><option value="">— no cambiar —</option><option value="pendiente">Pendiente</option><option value="proximo">Próximo a realizar</option><option value="en proceso">En proceso</option><option value="terminada">Finalizada</option><option value="sinfecha">Finalizada, sin día puntual</option></select></label>
      <label>Operación<select value={f.operacionId} onChange={e => set('operacionId', e.target.value)}><option value="">— no cambiar —</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
      <label>Prioridad<select value={f.prioridad} onChange={e => set('prioridad', e.target.value)}><option value="">— no cambiar —</option><option>alta</option><option>media</option><option>baja</option></select></label>
      <label>Turno<select value={f.turno} onChange={e => set('turno', e.target.value)}><option value="">— no cambiar —</option><option value="normal">Normal</option><option value="extra">Extra</option><option value="ambos">Normal + extra</option></select></label>
      <label className="lote-ini">Inicio<span className="incalc ini-bts"><input type="datetime-local" value={f.pegar ? pegIni : f.inicio} onChange={e => { const v = e.target.value; setF(p => ({ ...p, inicio: v, pegar: false })); }} />
        <button type="button" className={'btn sm' + (f.pegar ? ' sug-b' : '')} aria-pressed={f.pegar} disabled={!puedePegar && !f.pegar} title={puedePegar ? 'Ponerlas en el primer hueco libre del operario, después de lo que está haciendo o de lo último que terminó (hasta 2 días hábiles atrás). No mueve lo ya planificado' : 'Elegí primero el operario'} onClick={() => setF(p => ({ ...p, pegar: !p.pegar, inicio: '' }))}>{f.pegar ? '✓ ' : ''}Pegar a la anterior</button></span>
        {!puedePegar && !f.pegar && <small className="hint">Para pegarlas a la anterior, elegí primero el operario.</small>}</label>
      <label className="chk lote-seg"><input type="checkbox" checked={f.seguidas} onChange={e => set('seguidas', e.target.checked)} /> {f.pegar ? 'Todas juntas, una detrás de la otra (si no, cada una va al primer hueco donde entra)' : 'Una detrás de la otra (si no, todas arrancan a esa hora)'}</label>
      {f.pegar && <div className="g2 lote-peg">{pegL.map((x, i) => <small key={i} className="hint">{x}</small>)}
        {pegSinOp.length > 0 && <small className="hint bad">{pegSinOp.length === 1 ? '1 pieza no tiene operario: queda' : pegSinOp.length + ' piezas no tienen operario: quedan'} sin fecha nueva.</small>}
        {pegNo.length > pegSinOp.length && <small className="hint">{pegNo.length - pegSinOp.length === 1 ? '1 pieza ya empezada, frenada o finalizada conserva su inicio.' : `${pegNo.length - pegSinOp.length} piezas ya empezadas, frenadas o finalizadas conservan su inicio.`}</small>}
        {pegSinHH.length > 0 && <small className="hint bad">{pegSinHH.length === 1 ? '1 pieza no tiene horas planificadas' : pegSinHH.length + ' piezas no tienen horas planificadas'}: cargalas para que se les reserve lugar.</small>}</div>}
      <div className="g2 lote-ops"><span className="mut">Operarios {f.ops ? '' : '(no cambiar)'}</span><div className="row wrap">{ops.map(o => { const on = f.ops && f.ops.includes(o.id); return <button key={o.id} className={'togb' + (on ? ' on' : '')} onClick={() => set('ops', on ? (f.ops.filter(x => x !== o.id).length ? f.ops.filter(x => x !== o.id) : null) : [...(f.ops || []), o.id])}>{o.nombre}</button>; })}</div></div>
    </div>
    {fuera.length > 0 && <div className="lote-fuera"><b>La misma pieza está en otros lugares</b> <span className="mut">· pendiente{fuera.length === 1 ? '' : 's'}, sin finalizar. Podés sumarla{fuera.length === 1 ? '' : 's'} a este lote y hacer todo junto.</span>
      <div className="scroll"><table className="tt"><thead><tr><th>Pieza</th><th className="num">Cant.</th><th>De dónde</th><th>Operario</th><th>Inicio</th><th /></tr></thead>
        <tbody>{fuera.slice(0, 12).map(t => { const o = E.origenDe(S, t), pa = t.parentId && V.byId[t.parentId];
          return <tr key={t.id}><td style={{ whiteSpace: 'normal', minWidth: 160 }}>{t.nombre}{pa && <small className="mut" style={{ display: 'block' }}>en {pa.nombre}</small>}</td><td className="num">{t.cant}</td>
            <td style={{ whiteSpace: 'normal' }}><b>{o.origen}</b><small className="mut" style={{ display: 'block' }}>{o.tipo}{t.lote ? ' · ya en otro lote' : ''}</small></td>
            <td>{t.ops.length ? t.ops.map(x => opName(S, x)).join(', ') : <span className="mut">sin operario</span>}</td><td>{t.inicio ? fDT(t.inicio) : <span className="mut">sin fecha</span>}</td>
            <td><button className="btn sm sug-b" onClick={() => setMas(m => [...m, t.id])}>＋ Sumar</button></td></tr>; })}</tbody></table></div>
      <div className="row wrap" style={{ gap: 8, marginTop: 6 }}>{fuera.length > 1 && <button className="btn sm sug-b" onClick={() => setMas(m => [...m, ...fuera.map(t => t.id)])}>＋ Sumar las {fuera.length}</button>}{fuera.length > 12 && <span className="mut">y {fuera.length - 12} más</span>}</div></div>}
    {mas.length > 0 && <p className="hint">Sumaste {mas.length} {mas.length === 1 ? 'pieza' : 'piezas'} de otros lugares: están en la tabla de abajo y entran al lote al aplicar. <button type="button" className="lnk" onClick={() => setMas([])}>Quitarlas</button></p>}
    {sugerirProm && <p className="hint">Sugerencia: {conHist.length === ts.length ? 'las ' + ts.length + ' piezas tienen' : conHist.length + ' de ' + ts.length + ' piezas tienen'} tiempo de familia o ya se fabricaron antes. Con el promedio de cada una el lote suma <b>{fN(sugTot)} h</b> (hoy {fN(hhAct)} h). <button type="button" className="btn sm sug-b" title="La sugerencia no se aplica sola: antes de aplicar se ve pieza por pieza en la tabla" onClick={() => setF(p => ({ ...p, hhModo: 'familia', hhPrev: p.hhModo }))}>Usar el promedio de cada pieza</button></p>}
    {usaFam && conHist.some(t => estFam(t).fuente === 'promedio') && <p className="hint">{conHist.filter(t => estFam(t).fuente === 'promedio').length === 1 ? '1 pieza no tiene familia y usa' : conHist.filter(t => estFam(t).fuente === 'promedio').length + ' piezas no tienen familia y usan'} el promedio de sus fabricaciones anteriores.</p>}
    {usaFam && EST.fam && <p className="hint">Familia <b>{EST.fam.nombre}</b>{E.porUnion(EST.fam) ? ' (por unión)' : ''}.{EST.fu && EST.fu.porUnion != null ? ` Cada unión lleva ${fN(EST.fu.porUnion)} h${EST.fu.base ? ` (base ${fN(EST.fu.base)} h${EST.fu.n ? ' corregida con ' + EST.fu.n + (EST.fu.n === 1 ? ' fabricación medida' : ' fabricaciones medidas') : ''})` : ''}.` : ''}</p>}
    {usaFam && sinEst.length > 0 && <p className="note">{sinEst.length === ts.length ? 'Ninguna pieza tiene estimación' : `${sinEst.length} de ${ts.length} piezas no tienen estimación`} ({[...new Set(sinEst.map(t => estFam(t).motivo))].join('; ')}): {sinEst.length === ts.length ? 'elegí una familia de tiempo o cambiá el modo de horas.' : 'conservan las horas que ya tienen.'}{sinEst.some(t => estFam(t).motivo === 'sin uniones en la ficha') ? ' Escribí las uniones en la columna Uniones de la tabla.' : ''}</p>}
    <div className="scroll"><table className="tt lote-t"><thead><tr><th>Ensamblaje</th><th>Dentro de</th><th className="num">Cant.</th><th className="num">% del total</th><th className="num">HH plan</th><th className="num">HH real</th><th>Familia</th>{colUn && <th className="num">Uniones</th>}<th>Estado</th><th>Inicio</th></tr></thead>
      <tbody>{ts.map(t => { const rt = V.rootOf(t), pa = t.parentId && V.byId[t.parentId]; const h0 = Number(t.hh) || 0, h1 = nuevoHH(t), r0 = Number(t.hhReal) || 0, r1 = nuevoReal(t);
        return <tr key={t.id}><td>{rt.id === t.id ? (mas.length ? E.origenDe(S, t).origen : '—') : rt.nombre}{mas.includes(t.id) && <small className="mut" style={{ display: 'block' }}>sumada · {E.origenDe(S, t).tipo}{rt.id !== t.id ? ' · ' + E.origenDe(S, t).origen : ''}</small>}</td><td>{pa && pa.id !== rt.id ? pa.nombre : '—'}</td><td className="num">{t.cant}</td><td className="num">{Math.round(peso(t) * 100)}%</td>
          <td className="num">{h1 !== h0 ? <><s className="mut">{fN(h0)}</s> → <b>{fN(h1)}</b></> : fN(h0)}{usaFam && (() => { const es = estFam(t); return es.hh != null ? <small className="mut" style={{ display: 'block' }}>{es.hi.uniones ? `${es.hi.uniones} uniones × ${fN(es.hi.porUnion)} h` : `${fN(es.hi.porUnidad)} h por unidad${es.fuente === 'promedio' ? ` · promedio de ${es.hi.n} ${es.hi.n === 1 ? 'vez' : 'veces'}` : ''}`}{es.u > 1 ? ` × ${es.u}` : ''}</small> : <small className="c-bad" style={{ display: 'block' }}>{es.motivo}</small>; })()}</td><td className="num">{r1 !== r0 ? <><s className="mut">{fN(r0)}</s> → <b>{fN(r1)}</b></> : (r0 ? fN(r0) : '—')}</td>
          <td>{(() => { const a = E.familiaDe(S, kF(t)), n = !pm.admin || !f.famId ? a : f.famId === '-' ? null : f.famId === '+' ? { id: '+', nombre: f.famNueva.trim() || 'nueva' } : FAMS.find(x => x.id === f.famId); const tx = x => x ? x.nombre : '—'; return (a ? a.id : '') !== (n ? n.id : '') ? <><s className="mut">{tx(a)}</s> → <b>{tx(n)}</b></> : tx(a); })()}</td>{colUn && <td className="num">{(() => { const es = estFam(t), k = kF(t); return es.fm && E.porUnion(es.fm) ? <input type="number" min="0" step="1" style={{ width: 64 }} aria-label="Uniones de la pieza" placeholder={String(E.unionesDe(S, k) || '—')} value={f.un[k] != null ? f.un[k] : ''} onChange={e => setF(p => ({ ...p, un: { ...p.un, [k]: e.target.value } }))} /> : '—'; })()}</td>}<td>{estTxt(f.estado || (V.D[t.id].parent ? V.D[t.id].estado : estDe(t)))}</td><td>{(() => { const n = PG && PG.ids.includes(t.id) ? PG.S.tareas.find(x => x.id === t.id).inicio : t.inicio; return n !== t.inicio ? <>{t.inicio && <><s className="mut">{fDT(t.inicio)}</s> → </>}<b>{fDT(n)}</b></> : fDT(t.inicio); })()}</td></tr>; })}</tbody></table></div>
  </Modal>;
}
// Horas extra de un operario día por día: cuántas y para qué (seguir lo del turno normal u otra tarea aparte)
function ExtrasDias({ op }) {
  const { S, V, up, ui } = useApp(); const [n, setN] = useState(10);
  const hoy = E.today(); const dias = []; for (let d = hoy, g = 0; dias.length < n && g < 40; g++, d = E.addDays(d, 1)) if (E.isWork(S, d) || E.extraDe(S, op, d) > 0) dias.push(d);
  const items = (d, tu) => ((V.load[`${op}|${d}|${tu}`] || {}).items || []).map(i => V.byId[i.id]).filter(Boolean);
  const set = (d, h, m) => up(s => E.setExtraDia(s, op, d, h, m));
  return <div className="xdias">
    <div className="sec-h"><h3>Horas extra, día por día</h3><span className="mut">Elegí cuántas horas hace y si sigue con lo del turno normal o hace otra tarea.</span></div>
    <div className="xd-l">{dias.map(d => { const h = E.extraDe(S, op, d), m = E.modoExtra(S, op, d), aus = E.ausenciaDe(S, op, d); const norm = items(d, 'normal'), ext = items(d, 'extra');
      const ult = norm[norm.length - 1];
      return <div key={d} className={'xd' + (h > 0 ? ' on' : '') + (aus ? ' aus' : '')}>
        <span className="xd-d">{fDia(d)}</span>
        {aus ? <span className="mut">Ausente: {aus.motivo}</span> : <>
        <span className="xd-h"><button className="btn sm" onClick={() => set(d, Math.max(0, h - 1), m)} disabled={!h} aria-label="Menos">−</button><b>{fN(h)} h</b><button className="btn sm" onClick={() => set(d, h + 1, h ? m : (ult ? 'sigue' : 'aparte'))} aria-label="Más">+</button></span>
        {h > 0 ? <div className="seg sm"><button className={m === 'sigue' ? 'on' : ''} onClick={() => set(d, h, 'sigue')}>Sigue lo normal</button><button className={m !== 'sigue' ? 'on' : ''} onClick={() => set(d, h, 'aparte')}>Otra tarea</button></div> : <span className="mut">sin extra</span>}
        <span className="xd-q">{h > 0 && (m === 'sigue' ? (ult ? <>continúa <Chip t={ult} small /> {etiqueta(V, ult)}</> : <span className="c-bad">ese día no tiene tarea normal para continuar</span>)
          : ext.length ? ext.map(t => <span key={t.id} className="xd-t"><Chip t={t} small /> {etiqueta(V, t)}</span>) : <button className="btn sm" onClick={() => ui.modal({ k: 'pick', op, d, turno: 'extra' })}>+ Darle una tarea</button>)}</span></>}
      </div>; })}</div>
    {n < 30 && <button className="btn sm" onClick={() => setN(n + 10)}>Ver más días</button>}
  </div>;
}
// Aviso al programar en horas extra sin extras habilitadas: se habilitan desde acá
function ExtrasAviso({ ids, onClose }) {
  const { S, V, up, ui } = useApp(); const [h, setH] = useState(2);
  const ts = ids.map(id => V.byId[id]).filter(t => t && t.turno === 'extra' && !V.D[t.id].ok && t.ops.length && t.estado !== 'terminada');
  useEffect(() => { if (!ts.length) onClose(); });
  if (!ts.length) return null;
  const sim = t => E.habilitarExtras(S, t.id, Number(h) || 1).dias;
  const ok = () => { let n = 0; up(s => ids.reduce((a, id) => { const r = E.habilitarExtras(a, id, Number(h) || 1); n += r.dias.length; return r.S; }, s)); ui.toast(n ? 'Horas extra habilitadas' : 'No hizo falta habilitar días'); onClose(); };
  const normal = () => { up(s => ts.reduce((a, t) => E.patchTask(a, t.id, { turno: 'normal' }, true), s)); onClose(); };
  return <Modal title="Faltan horas extra habilitadas" onClose={onClose} foot={<><button className="btn" onClick={onClose}>Dejar así</button><button className="btn" onClick={normal}>Pasar a turno normal</button><span className="sp" /><button className="btn pri-b" onClick={ok}>Habilitar extras</button></>}>
    <p>{ts.length === 1 ? 'Esta tarea está' : 'Estas tareas están'} en <b>horas extra</b>, pero {ts.length === 1 ? 'su operario no tiene' : 'sus operarios no tienen'} extras habilitadas suficientes para hacerla.</p>
    <label className="inl">Horas extra por día<input className="w4" type="number" min="0.5" max="6" step="0.5" value={h} onChange={e => setH(e.target.value)} /></label>
    {ts.map(t => { const d = sim(t); return <div key={t.id} className="xav"><Chip t={t} small /><b>{etiqueta(V, t)}</b>
      <span className="mut">{t.ops.map(o => opName(S, o)).join(', ')} · faltan {fN(V.D[t.id].falta || 0)} h · se habilitarían {d.length} {d.length === 1 ? 'día' : 'días'}{d.length ? ': ' + d.map(fDia).join(', ') : ''}</span></div>; })}
    <p className="mut">Esas extras quedan para trabajo aparte (no siguen lo del turno normal). Las podés ajustar después en Producción, tocando al operario.</p>
  </Modal>;
}
// Cola de trabajo de un operario: la usan la ventana del operario (Producción) y Operarios → Trabajo del día
function colaOperario(S, V, id, hoy) {
  const todas = S.tareas.filter(t => t.ops.includes(id) && !V.D[t.id].parent && t.estado !== 'terminada').sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : 1);
  return { todas, mine: todas.filter(t => !E.estaFrenada(t)), frenadas: todas.filter(E.estaFrenada),
    hechas: S.tareas.filter(t => t.ops.includes(id) && t.estado === 'terminada' && !t.tercerizada && (t.finReal || '').startsWith(hoy) && !V.D[t.id].parent),
    aus: E.ausenciaDe(S, id, hoy) };
}
// Divide una lista de tareas en lo que está haciendo, en pausa y lo que sigue
const seccionesCola = l => ({ en: l.filter(t => E.corriendo(t)), pau: l.filter(t => t.pausada || (t.estado === 'en proceso' && !E.corriendo(t))), sig: l.filter(t => E.esPend(t) && !t.pausada) });
// Refresca la pantalla cada 30 s (cronómetros)
function useReloj() { const [, setTick] = useState(0); useEffect(() => { const i = setInterval(() => setTick(x => x + 1), 30000); return () => clearInterval(i); }, []); }
function OperarioPanel({ id, onClose }) {
  const { S, V, up, ui } = useApp(); useReloj();
  const o = S.operarios.find(x => x.id === id); if (!o) return null;
  const hoy = E.today();
  const { mine, frenadas, hechas, aus } = colaOperario(S, V, id, hoy);
  const prox = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(i => E.addDays(hoy, i)).filter(d => E.extraDe(S, id, d) > 0);
  const camino = (turno, tit) => {
    const l = mine.filter(t => turno === 'extra' ? t.turno === 'extra' : t.turno !== 'extra'), { en, pau, sig } = seccionesCola(l);
    const ld = (V.load[`${id}|${hoy}|${turno}`] || {}).h || 0, cap = turno === 'extra' ? E.extraDe(S, id, hoy) : E.capN(S, id, hoy);
    const cola = l.reduce((a, t) => a + V.D[t.id].durCal * (1 - V.D[t.id].avance / 100), 0), fin = l.map(t => V.D[t.id].fin).filter(Boolean).sort().pop();
    return <div className={'opcol' + (turno === 'extra' ? ' ex' : '')}>
      <div className="opcol-h"><b>{tit}</b><span className="mut">Hoy {fN(ld)} de {fN(cap)} h</span></div>
      <p className="mut">{l.length ? `${fN(cola)} h por delante · se libera ${fDT(fin)}` : 'Sin tareas en este turno.'}{turno === 'extra' ? (prox.length ? ` · Extras habilitadas: ${prox.map(d => `${fDia(d)} (${fN(E.extraDe(S, id, d))} h, ${E.modoExtra(S, id, d) === 'sigue' ? 'sigue lo normal' : 'aparte'})`).join(', ')}` : ' · No tiene horas extra habilitadas en los próximos 14 días.') : ''}</p>
      <h3>Está haciendo</h3>
      {en.length === 0 && <p className="mut">Nada en curso.</p>}
      {en.map(t => <OpTask key={t.id} t={t} op={id} />)}
      {pau.length > 0 && <h3>En pausa <span className="cnt">{pau.length}</span></h3>}
      {pau.map(t => <OpTask key={t.id} t={t} op={id} />)}
      <h3>Le sigue <span className="cnt">{sig.length}</span></h3>
      {sig.length === 0 && <Vacio ic="ok" chico t="Sin tareas en cola" />}
      {sig.slice(0, 6).map(t => <OpTask key={t.id} t={t} op={id} />)}
    </div>;
  };
  return <Modal title={o.nombre} onClose={onClose} wide>
    {aus && <p className="note bad">Hoy ausente: {aus.motivo}.</p>}
    <div className="row"><button className="btn" onClick={() => juntar(up, ui, id, o.nombre)}>Juntar sus tareas</button><span className="mut">Adelanta lo pendiente para cerrar huecos libres. Al pausar, la tarea se parte: lo hecho queda cerrado con su tiempo y lo que falta sigue en la cola o queda frenado.</span></div>
    <div className="opcols">{camino('normal', 'Turno normal')}{camino('extra', 'Horas extra')}</div>
    {frenadas.length > 0 && <><h3>Frenadas <span className="cnt">{frenadas.length}</span></h3>{frenadas.map(t => <OpTask key={t.id} t={t} op={id} />)}</>}
    <ExtrasDias op={id} />
    {hechas.length > 0 && <><h3>Finalizadas hoy <span className="cnt">{hechas.length}</span></h3>{hechas.map(t => <DoneRow key={t.id} t={t} />)}</>}
    <DarTareas op={id} />
  </Modal>;
}
function Picker({ op, d, turno, onClose }) {
  const { S, V, up, ui } = useApp(); const [q, setQ] = useState('');
  const okq = t => (etiqueta(V, t) + ' ' + E.chipOf(S, V, t).txt).toLowerCase().includes(q.toLowerCase());
  const suyas = S.tareas.filter(t => !V.D[t.id].parent && t.estado !== 'terminada' && t.ops.includes(op) && t.turno !== 'ambos' && (t.turno || 'normal') !== turno && okq(t)).sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : 1);
  const l = S.tareas.filter(t => !V.D[t.id].parent && t.estado !== 'terminada' && !t.ops.includes(op) && okq(t))
    .sort((a, b) => (a.ops.length - b.ops.length) || PRI[a.prioridad] - PRI[b.prioridad]);
  return <Modal title={`Asignar a ${opName(S, op)} · ${fDia(d)} · turno ${turno}`} onClose={onClose}>
    <input id="pk-q" className="full" placeholder="Buscar por nombre, OV/OC o proyecto" value={q} onChange={e => setQ(e.target.value)} autoFocus />
    {suyas.length > 0 && <><h3>Sus tareas en {turno === 'extra' ? 'turno normal' : 'horas extra'}: seguirlas acá</h3>
      {suyas.map(t => <div key={t.id} className="pitem st sig" onClick={() => { up(s => E.partirEnDia(s, t.id, d, turno)); ui.toast(`Desde el ${fDia(d)} sigue en ${turno === 'extra' ? 'horas extra' : 'turno normal'}`); onClose(); }}>
        <Chip t={t} small /><span className="pn">{etiqueta(V, t)}</span><Pri p={t.prioridad} /><span className="mut">{t.turno === 'extra' ? 'en horas extra' : 'en turno normal'} · {fDT(t.inicio)} → {fDT(V.D[t.id].fin)} · lo que falta sigue acá desde el {fDia(d)}</span></div>)}
      <h3>Otras tareas</h3></>}
    {l.length === 0 && <Vacio ic="ok" chico t="No hay tareas para asignar" />}
    {l.map(t => <div key={t.id} className="pitem st" onClick={() => { up(s => E.assignTo(s, t.id, op, d, turno)); onClose(); }}>
      <Chip t={t} small /><span className="pn">{etiqueta(V, t)}</span><Pri p={t.prioridad} /><span className="mut">{fH(t.hh)} · {t.ops.length ? 'ya la tiene ' + t.ops.map(o => opName(S, o)).join(', ') + ' (se suma)' : 'sin asignar'}</span></div>)}
  </Modal>;
}
function Hoy({ onClose }) {
  const { S, V, ui } = useApp(); const [man, setMan] = useState(false);
  let d = E.today(); if (man) { let g = 0; do { d = E.addDays(d, 1); } while (!E.isWork(S, d) && g++ < 14); }
  const data = opsAZ(S).filter(o => o.activo).map(o => ({ o, aus: E.ausenciaDe(S, o.id, d), n: (V.load[`${o.id}|${d}|normal`] || {}).items || [], e: (V.load[`${o.id}|${d}|extra`] || {}).items || [] }));
  const linea = it => { const t = V.byId[it.id]; return `[${E.chipOf(S, V, t).txt}] ${etiqueta(V, t)} (${fN(it.h)} h${it.sigue ? ', sigue lo del turno normal' : ''})`; };
  const texto = `PARTE DEL DÍA · ${fDia(d)}\n\n` + data.map(x => `${x.o.nombre.toUpperCase()}\n` + (x.aus ? `  Ausente: ${x.aus.motivo}\n` : (x.n.length ? x.n.map(i => '  ' + linea(i)).join('\n') + '\n' : '  Sin tareas\n') + (x.e.length ? x.e.map(i => '  Extra: ' + linea(i)).join('\n') + '\n' : ''))).join('\n');
  const copiar = () => { navigator.clipboard.writeText(texto).then(() => ui.toast('Copiado'), () => ui.toast('No se pudo copiar: seleccioná el texto a mano')); };
  return <Modal title={`Parte del día · ${fDia(d)}`} onClose={onClose} wide foot={<><span className="sp" /><button className="btn" onClick={() => saveFile(`parte-${d}.txt`, texto, ui.toast)}>Guardar .txt</button><button className="btn pri-b" onClick={copiar}>Copiar texto</button></>}>
    <div className="seg">{[[false, 'Hoy'], [true, 'Próximo día hábil']].map(([k, l]) => <button key={l} className={man === k ? 'on' : ''} onClick={() => setMan(k)}>{l}</button>)}</div>
    <div className="hoygrid">{data.map(x => <div key={x.o.id} className="hoyc"><b>{x.o.nombre}</b>
      {x.aus ? <span className="mut">Ausente: {x.aus.motivo}</span> : x.n.length + x.e.length === 0 ? <span className="mut">Sin tareas</span> :
        [...x.n.map(i => ({ ...i, x: 0 })), ...x.e.map(i => ({ ...i, x: 1 }))].map(i => <span key={i.id + i.x} className="hl"><Chip t={V.byId[i.id]} small /> {etiqueta(V, V.byId[i.id])} <em>{i.x ? 'extra · ' : ''}{fN(i.h)} h</em></span>)}</div>)}</div>
  </Modal>;
}

/* ================= EXPORTAR PLANIFICACIÓN (30/12): hojas para imprimir / PDF y Excel, para dejar cuando no está quien planifica =================
   Los datos salen de E.planEquipo. Las hojas se dibujan dos veces: en la ventana (para revisarlas) y en un portal del body, que es lo único que se imprime. */
const PE_HOJAS = [['calOp', 'Calendario por operario'], ['listaOp', 'Lista por operario'], ['listaTipo', 'Lista por operación']];
const PE_SECS = [['anotar', 'Espacio para anotar lo hecho'], ['sobra', 'Si te sobra tiempo'], ['material', 'Material que falta'], ['entregas', 'Entregas y tareas frenadas']];
const peHora = dt => dt ? dt.slice(11, 16) : '', peFecha = d => d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '';
const peMat = m => m ? `${nomIt(m.it)} · ${fQ(m.tot)} ${uIt(m.it)}` : '';
const peSemanas = P => { const w = []; P.dias.forEach((d, i) => { const g = E.dow(d); if ((g === 0 || g === 6) && !P.ops.some(o => o.dias[i].items.length || o.dias[i].cap > 0)) return;
  const lu = E.addDays(d, -((g + 6) % 7)); let s = w.find(x => x.lu === lu); if (!s) w.push(s = { lu, l: [] }); s.l.push({ d, i }); }); return w; };
const peLista = l => { const n = [...new Set(l.map(p => p.nombre))]; return n.slice(0, 15).join(' · ') + (n.length > 15 ? ` · y ${n.length - 15} más` : ''); };   // en papel, hasta 15 (el Excel trae todas)
function PePieza({ x, op, corta }) {
  const otros = x.con.filter((_, i) => x.opIds[i] !== op);
  return <><b>{x.nombre}</b>{x.prioridad === 'alta' && <span className="pe-tag">PRIORIDAD ALTA</span>}{x.extra && <span className="pe-tag">HORAS EXTRA</span>}{x.frenada && <span className="pe-tag">FRENADA: {x.frenada.motivo}</span>}
    <small>{x.origen}{x.dentro ? ` · va en ${x.dentro}` : ''}</small>
    {!corta && <>{otros.length > 0 && <small>Con {otros.join(', ')}</small>}{x.espera.length > 0 && <small>Espera a: {x.espera.join(' · ')}</small>}{x.mat && <small>{x.matFalta ? '⚠ NO ALCANZA el material: ' : 'Material: '}{peMat(x.mat)}</small>}{x.obs && <small>Obs.: {x.obs}</small>}</>}</>;
}
// Calendario (30/12): semanas completas de lunes a viernes (sábado y domingo solo si hay algo), y cada tarea como una barra que ocupa los días en que se hace
const peSemCal = P => { const W = []; peSemanas(P).forEach(w => { const fs = w.l.filter(x => E.dow(x.d) % 6 === 0).map(x => x.d), l = [0, 1, 2, 3, 4, 5, 6].map(k => E.addDays(w.lu, k)).filter((d, k) => k < 5 || fs.includes(d)); W.push({ lu: w.lu, l: l.map(d => ({ d, i: P.dias.indexOf(d) })) }); }); return W; };
const peBarras = (o, w) => { const m = new Map();
  w.l.forEach(({ i }, c) => { if (i < 0) return; o.dias[i].items.forEach(x => { const b = m.get(x.id); if (b) { b.b = c; b.h += x.h; b.fin = x.termina; } else m.set(x.id, { x, a: c, b: c, h: x.h, ini: x.empieza, fin: x.termina }); }); });
  const filas = [], l = [...m.values()]; l.forEach(b => { let f = filas.findIndex(u => u < b.a); if (f < 0) f = filas.length; filas[f] = b.b; b.f = f; }); return { l, n: filas.length }; };
// Listas (30/12): una fila por tarea, en orden de inicio; primero lo que viene de antes
const peUna = l => [...new Map(l.map(x => [x.id, x])).values()].sort((a, b) => (a.inicio || '9') < (b.inicio || '9') ? -1 : (a.inicio || '9') > (b.inicio || '9') ? 1 : 0);
const peTareas = o => [...o.antes.map(x => ({ ...x, vieja: true })), ...peUna(o.dias.flatMap(x => x.items))];
// por operación: las de todos los operarios juntas, más las que tienen fecha en el período y todavía no tienen operario
const peTipos = (S, P) => { const l = [...peUna(P.ops.flatMap(o => o.antes)).map(x => ({ ...x, vieja: true })), ...peUna([...P.ops.flatMap(o => o.dias.flatMap(x => x.items)), ...P.sinOp])], hay = id => S.operaciones.some(k => k.id === id);
  return [...S.operaciones.map(k => ({ id: k.id, nombre: k.nombre, l: l.filter(x => x.opId === k.id) })), { id: '_', nombre: 'Sin operación', l: l.filter(x => !hay(x.opId)) }].filter(k => k.l.length); };
function PeTabla({ l, an, porOper }) {
  return <table className="pe-t pe-li"><thead><tr><th className="pe-c">N.º</th><th>Pieza</th><th>OV/OC o proyecto</th><th className="pe-c">Cant.</th><th>{porOper ? 'Operación' : 'Operario'}</th><th className="pe-c">Horas</th><th className="pe-hs">Empieza</th><th className="pe-hs">Termina</th>{an && <><th className="pe-h">Hecho</th><th className="pe-hr">Horas reales</th><th className="pe-ob">Notas</th></>}</tr></thead>
    <tbody>{l.map((x, i) => <tr key={x.id}><td className="pe-c">{i + 1}</td><td><b>{x.nombre}</b>{x.prioridad === 'alta' && <span className="pe-tag">PRIORIDAD ALTA</span>}{x.vieja && <span className="pe-tag">VIENE DE ANTES</span>}</td><td>{x.origen}</td><td className="pe-c">{fN(x.cant)}</td><td>{porOper ? x.op || '—' : x.con.length ? x.con.join(', ') : <b>Sin operario</b>}</td><td className="pe-c">{x.hh ? fN(x.hh) : '—'}</td><td className="pe-hs">{x.inicio ? fDT(x.inicio) : '—'}</td><td className="pe-hs">{x.fin ? fDT(x.fin) : '—'}</td>{an && <><td className="pe-c"><i className="pe-box" /></td><td /><td /></>}</tr>)}</tbody></table>;
}
function PeCab({ w, op }) { const { S } = useApp();
  return <thead><tr>{op && <th className="pe-op">Operario</th>}{w.l.map(({ d, i }) => { const f = E.feriadoDe(S, d), r = E.reducidaDe(S, d); return <th key={d} className={i < 0 ? 'pe-fuera' : ''}>{fDia(d)}{f && <small>{f.nombre}</small>}{r && <small>Media jornada {E.txtRed(r)}</small>}</th>; })}</tr></thead>; }
function PeFila({ o, w, det }) {
  const { S, V } = useApp(), { l, n } = peBarras(o, w), c = w.l.length;
  return <div className={'pe-cal' + (det ? ' det' : '')} style={{ gridTemplateColumns: `repeat(${c}, minmax(0, 1fr))`, gridTemplateRows: n ? `repeat(${n}, auto) minmax(${det ? 10 : 2}px, 1fr)` : 'minmax(24px, 1fr)' }}>
    {w.l.map(({ d, i }, k) => { const x = i >= 0 ? o.dias[i] : null, t = !x ? '' : x.items.length ? '' : x.aus || (x.feriado ? 'Feriado' : x.cap > 0 ? 'Sin asignar' : '');
      return <div key={d} className={'pe-cel' + (!x ? ' fuera' : x.aus || x.feriado ? ' no' : '')} style={{ gridColumn: k + 1 }}>{t && <i>{t}</i>}</div>; })}
    {l.map(b => { const x = b.x, col = E.chipOf(S, V, V.byId[x.id]).color;
      return <div key={x.id} className={'pe-bar' + (b.ini ? '' : ' desde') + (b.fin ? '' : ' hasta')} style={{ '--c': col, gridColumn: `${b.a + 1} / ${b.b + 2}`, gridRow: b.f + 1 }}>
        <b>{b.ini ? '' : '◂ '}{x.nombre}{b.fin ? '' : ' ▸'}</b>
        {det ? <><span>{x.origen} · {fN(x.cant)}{'\u00a0'}u. · <b>{b.h ? fN(b.h) + '\u00a0h' : 'sin\u00a0horas'}</b></span><span>{b.ini ? `Empieza ${fDT(x.inicio)}` : 'Viene de antes'} · {b.fin ? `termina ${x.fin ? fDT(x.fin) : '—'}` : 'sigue la otra semana'}{x.prioridad === 'alta' && <b> · PRIORIDAD ALTA</b>}</span></>
          : <span>{x.tipo === 'Repuesto' ? x.origen + ' · ' : ''}<b>{b.h ? fN(b.h) + '\u00a0h' : 'sin\u00a0horas'}</b></span>}</div>; })}
  </div>;
}
function PlanHojas({ P, sec, nota }) {
  const { S } = useApp(), rango = `${fDia(P.desde)} al ${fDia(P.hasta)} de ${P.hasta.slice(0, 4)}`, an = sec.anotar;
  const pie = <small className="pe-pie">Exportado el {fDT(E.nowDT())}</small>;
  const lista = (tit, txt, l, op, cu) => l.length > 0 && <><h3>{tit}</h3>{txt && <p className="pe-txt">{txt}</p>}<table className="pe-t"><thead><tr>{cu && <th className="pe-hs">Cuándo</th>}<th>Pieza</th><th className="pe-c">Cant.</th><th>Operación</th><th className="pe-c">Horas</th>{an && <><th className="pe-h">Hecho</th><th className="pe-hr">Horas reales</th><th className="pe-ob">Notas</th></>}</tr></thead>
    <tbody>{l.map(x => <tr key={x.id}>{cu && <td className="pe-hs">{x.inicio ? fDT(x.inicio) : ''}<br />{x.fin ? 'al ' + fDT(x.fin) : ''}</td>}<td><PePieza x={x} op={op} /></td><td className="pe-c">{fN(x.cant)}</td><td>{x.op}{x.proc && <small>{x.proc}</small>}</td><td className="pe-c">{x.hh ? fN(x.hh) : '—'}</td>{an && <><td className="pe-c"><i className="pe-box" /></td><td /><td /></>}</tr>)}</tbody></table></>;
  const antes = o => lista('Primero: lo que viene de antes', `Tenía que empezar o terminar antes del ${fDia(P.desde)}. Si ya está hecho, seguí con lo de abajo.`, o.antes, o.id);
  return <>
    <section className="pe-hoja">
      <header><h1>Planificación de producción</h1><b>{rango}{pie}</b></header>
      {nota.trim() && <div className="pe-nota"><h3>Indicaciones</h3><p>{nota.trim()}</p></div>}
      {peSemCal(P).map(w => <div key={w.lu} className="pe-sem"><h3>Semana del {fD(w.lu)}</h3><table className="pe-t pe-ct"><PeCab w={w} op />
        <tbody>{P.ops.map(o => <tr key={o.id}><th className="pe-op">{o.nombre}</th><td colSpan={w.l.length}><PeFila o={o} w={w} /></td></tr>)}</tbody></table></div>)}
    </section>
    {(sec.entregas || (sec.material && P.mat)) && <section className="pe-hoja">
      <header><h1>Para tener en cuenta</h1><b>{rango}{pie}</b></header>
      {sec.entregas && <><h3>Entregas comprometidas hasta el {fD(P.hasta)}</h3>
        {P.entregas.length ? <table className="pe-t"><thead><tr><th>Entrega</th><th>Qué</th><th>Tipo</th><th className="pe-c">Piezas abiertas</th><th>Fin según el plan</th></tr></thead><tbody>{P.entregas.map((x, i) => <tr key={i}><td><b>{fDia(x.entrega)}</b></td><td>{x.nom}</td><td>{x.tipo}</td><td className="pe-c">{x.faltan}</td><td>{x.fin ? fDT(x.fin) : 'sin planificar'}{x.tarde && <b> · {E.diffDays(x.entrega, x.fin.slice(0, 10)) === 1 ? '1 día' : E.diffDays(x.entrega, x.fin.slice(0, 10)) + ' días'} tarde</b>}{x.fin && x.sinFecha > 0 && <small>{x.sinFecha} sin planificar</small>}</td></tr>)}</tbody></table> : <p className="pe-txt">No hay entregas cargadas con fecha en este período.</p>}
        <h3>Tareas frenadas</h3>
        {P.frenadas.length ? <table className="pe-t"><thead><tr><th>Pieza</th><th>Motivo</th><th>Desde</th><th>Operario</th><th className="pe-c">Horas que faltan</th></tr></thead><tbody>{P.frenadas.map(x => <tr key={x.id}><td><b>{x.nombre}</b><small>{x.origen}</small></td><td>{x.frenada.motivo}{x.frenada.nota && <small>{x.frenada.nota}</small>}</td><td>{x.frenada.desde ? fDT(x.frenada.desde) : ''}</td><td>{x.con.join(', ')}</td><td className="pe-c">{x.hh ? fN(x.hh) : '—'}</td></tr>)}</tbody></table> : <p className="pe-txt">No hay tareas frenadas.</p>}</>}
      {sec.material && P.mat && <><h3>Material que no alcanza para lo planificado</h3>
        {P.mat.L.length ? <table className="pe-t"><thead><tr><th>Material</th><th className="pe-c">Se necesita</th><th className="pe-c">En stock</th><th className="pe-c">Libre</th><th>Situación</th><th>Para</th></tr></thead><tbody>{P.mat.L.map(r => { const u = uIt(r.it); return <tr key={r.it.id}><td><b>{nomIt(r.it)}</b></td><td className="pe-c">{fQ(r.nec)} {u}</td><td className="pe-c">{fQ(r.stock)} {u}</td><td className="pe-c">{fQ(r.libre)} {u}</td><td>{r.est === 'falta' ? <b>Faltan {fQ(r.nec - r.stock)} {u}</b> : `Alcanza solo usando lo reservado (${(r.it.reservas || []).map(z => z.destino).join(', ')})`}{r.ped && <small>Hay un pedido en curso</small>}</td><td>{[...new Set(r.piezas.map(p => p.nombre))].slice(0, 4).join(' · ')}{r.piezas.length > 4 ? ' …' : ''}</td></tr>; })}</tbody></table> : <p className="pe-txt">Alcanza el material de todas las piezas que tienen la ficha completa.</p>}
        {P.mat.sinDatos.length > 0 && <p className="pe-txt"><b>Sin ficha de material completa (revisar a mano):</b> {peLista(P.mat.sinDatos)}</p>}
        {P.mat.chapa.length > 0 && <p className="pe-txt"><b>Salen de chapa (no se controla el stock):</b> {peLista(P.mat.chapa)}</p>}</>}
    </section>}
    {sec.calOp && P.ops.map(o => <section className="pe-hoja" key={o.id}>
      <header><h1>{o.nombre}</h1><b>{rango} · {fN(o.plan)} h planificadas de {fN(o.cap)} h{pie}</b></header>
      {o.antes.length > 0 && <p className="pe-txt"><b>Antes de empezar:</b> {o.antes.length === 1 ? 'queda 1 tarea de antes' : `quedan ${o.antes.length} tareas de antes`} del {fDia(P.desde)}, {sec.listaOp ? 'al principio de su lista de tareas' : 'en el cuadro «Primero», debajo del calendario'}.</p>}
      {peSemCal(P).map(w => <table key={w.lu} className="pe-t pe-ct pe-mio"><PeCab w={w} /><tbody><tr><td colSpan={w.l.length}><PeFila o={o} w={w} det /></td></tr></tbody></table>)}
      {/* con la «Lista por operario» también tildada, el detalle va solo ahí, para no anotar en dos lugares */}
      {!sec.listaOp && antes(o)}
      {!sec.listaOp && lista(an ? 'Detalle, para ir anotando' : 'Detalle de cada tarea', '', [...new Map(o.dias.flatMap(x => x.items).map(x => [x.id, x])).values()], o.id, true)}
      {sec.sobra && <>{lista('Si te sobra tiempo: lo tuyo que sigue', '', o.sigue, o.id)}{lista(o.sigue.length ? 'Después: piezas sin operario' : 'Si te sobra tiempo: piezas sin operario', 'Van en orden. Cada una figura en la hoja de un solo operario.', o.sug, o.id)}</>}
    </section>)}
    {sec.listaOp && P.ops.map(o => { const l = peTareas(o); return <section className="pe-hoja" key={'l' + o.id}>
      <header><h1>{o.nombre} · lista de tareas</h1><b>{rango}{pie}</b></header>
      {l.length ? <PeTabla l={l} an={an} porOper /> : <p className="pe-txt">Sin tareas planificadas en este período.</p>}
    </section>; })}
    {sec.listaTipo && peTipos(S, P).map(k => <section className="pe-hoja" key={'k' + k.id}>
      <header><h1>{k.nombre} · lista de tareas</h1><b>{rango}{pie}</b></header>
      <PeTabla l={k.l} an={an} />
    </section>)}
  </>;
}
function exportarPlan(S, P, sec, nota, toast) {
  if (!window.XLSX) { toast('No se pudo cargar el generador de Excel'); return; }
  const X = window.XLSX, wb = X.utils.book_new(), n2 = v => Math.round((Number(v) || 0) * 100) / 100, dt = v => v ? `${peFecha(v.slice(0, 10))} ${peHora(v)}` : '';
  const hoja = (nom, rows, anchos) => { if (!rows.length) return; const ws = X.utils.json_to_sheet(rows); ws['!cols'] = anchos.map(w => ({ wch: w })); ws['!autofilter'] = { ref: ws['!ref'] }; X.utils.book_append_sheet(wb, ws, nom); };
  const base = x => ({ 'OV/OC o proyecto': x.origen, Tipo: x.tipo, Pieza: x.nombre, 'Va en': x.dentro, Cantidad: x.cant, Operación: x.op, Proceso: x.proc }), anot = sec.anotar ? { Hecho: '', 'Horas reales': '', Notas: '' } : {};
  const extra = x => ({ Prioridad: x.prioridad || '', Espera: x.espera.join(' · '), Material: peMat(x.mat), ...(sec.material ? { 'Alcanza el material': x.mat ? (x.matFalta ? 'NO' : 'Sí') : '' } : {}), Observaciones: x.obs });
  const res = [['Planificación de producción'], [`Del ${peFecha(P.desde)} al ${peFecha(P.hasta)}`], [`Exportado el ${dt(E.nowDT())}`], ...(nota.trim() ? [[], ['Indicaciones'], ...nota.trim().split('\n').map(l => [l])] : []), [], ['Operario', 'Horas planificadas', 'Horas disponibles', 'Horas sin planificar'], ...P.ops.map(o => [o.nombre, n2(o.plan), n2(o.cap), n2(Math.max(0, o.cap - o.plan))])];
  const wr = X.utils.aoa_to_sheet(res); wr['!cols'] = [{ wch: 44 }, { wch: 18 }, { wch: 18 }, { wch: 20 }]; X.utils.book_append_sheet(wb, wr, 'Resumen');
  hoja('Calendario', P.ops.map(o => ({ Operario: o.nombre, ...Object.fromEntries(o.dias.filter(x => E.dow(x.d) % 6 !== 0 || x.items.length).map(x => [fDia(x.d), x.items.length ? x.items.map(t => `${t.nombre} (${t.origen}) ${t.h ? n2(t.h) + ' h' : 'sin horas'}`).join('\n') : x.aus || (x.feriado ? 'Feriado' : 'Sin asignar')])) })), [22, ...P.dias.map(() => 38)]);
  const fila = x => ({ ...base(x), Horas: n2(x.hh), Empieza: dt(x.inicio), Termina: dt(x.fin), 'Viene de antes': x.vieja ? 'Sí' : '', ...anot, ...extra(x) }), anchos = [26, 11, 48, 30, 9, 18, 16, 8, 17, 17, 14, ...(sec.anotar ? [8, 12, 26] : []), 10, 30, 34, ...(sec.material ? [18] : []), 30];
  hoja('Lista por operario', P.ops.flatMap(o => peTareas(o).map((x, i) => ({ Operario: o.nombre, Orden: i + 1, ...fila(x) }))), [22, 7, ...anchos]);
  hoja('Lista por operación', peTipos(S, P).flatMap(k => k.l.map((x, i) => ({ 'Tipo de trabajo': k.nombre, Orden: i + 1, Operario: x.con.join(', ') || 'Sin operario', ...fila(x) }))), [20, 7, 24, ...anchos]);
  if (sec.sobra) hoja('Si sobra tiempo', P.ops.flatMap(o => [...o.sigue.map(x => [x, 'Asignada a él']), ...o.sug.map(x => [x, 'Sin operario'])].map(([x, de], i) => ({ Operario: o.nombre, Orden: i + 1, 'De quién es': de, ...base(x), Horas: n2(x.hh), ...anot, ...extra(x) }))), [22, 7, 14, 26, 11, 48, 30, 9, 18, 16, 8]);
  if (sec.entregas) { hoja('Entregas', P.entregas.map(x => ({ Entrega: peFecha(x.entrega), Qué: x.nom, Tipo: x.tipo, 'Piezas abiertas': x.faltan, 'Sin planificar': x.sinFecha, 'Fin según el plan': dt(x.fin), 'Días tarde': x.tarde ? E.diffDays(x.entrega, x.fin.slice(0, 10)) : '' })), [12, 56, 12, 14, 14, 18, 11]);
    hoja('Frenadas', P.frenadas.map(x => ({ ...base(x), Motivo: x.frenada.motivo || '', Nota: x.frenada.nota || '', Desde: dt(x.frenada.desde), Operario: x.con.join(', '), 'Horas que faltan': n2(x.hh) })), [26, 11, 48, 30, 9, 18, 16, 22, 30, 17, 24, 14]); }
  if (sec.material && P.mat) hoja('Material', [...P.mat.L.map(r => ({ Material: nomIt(r.it), Unidad: uIt(r.it), 'Se necesita': r.nec, 'En stock': r.stock, Libre: r.libre, Situación: r.est === 'falta' ? `Faltan ${fQ(r.nec - r.stock)} ${uIt(r.it)}` : 'Alcanza usando lo reservado', 'Pedido en curso': r.ped ? 'Sí' : '', Para: [...new Set(r.piezas.map(p => p.nombre))].join(' · ') })),
    ...[...new Set(P.mat.sinDatos.map(p => p.nombre))].map(n => ({ Material: '', Situación: 'Pieza sin ficha de material completa', Para: n }))], [40, 8, 12, 10, 10, 34, 14, 70]);
  saveFile(`Planificacion ${P.desde} al ${P.hasta}.xlsx`, X.write(wb, { type: 'array', bookType: 'xlsx' }), toast);
}
function PlanEquipoDlg({ onClose }) {
  const { S, V, ui, stock } = useApp(), act = opsAZ(S).filter(o => o.activo), hoy = E.today(), g = prefG('plan-equipo', {});
  const [f, setF] = useState(() => { if (g.hasta >= hoy) return { desde: g.desde, hasta: g.hasta }; let d = E.addDays(hoy, 1), n = 0; while (!E.isWork(S, d) && n++ < 14) d = E.addDays(d, 1); return { desde: d, hasta: E.addDays(d, 14) }; });
  const [sec, setSec] = useState({ calOp: true, listaOp: true, listaTipo: true, anotar: true, sobra: true, material: true, entregas: true, ...(g.sec || {}) }), [nota, setNota] = useState(g.nota || ''), [no, setNo] = useState([]);
  useEffect(() => { guardaG('plan-equipo', { ...f, sec, nota }); }, [f, sec, nota]);
  const ok = !!f.desde && !!f.hasta && f.hasta >= f.desde && E.diffDays(f.desde, f.hasta) <= 62, ids = act.filter(o => !no.includes(o.id)).map(o => o.id);
  // los operarios van en el orden alfabético de la app (E.planEquipo respeta el orden de S.operarios)
  const P = useMemo(() => ok && ids.length ? E.planEquipo({ ...S, operarios: opsAZ(S) }, V, { ...f, ids, items: stock && stock.items }) : null, [S, V, f, no, stock]);
  const libres = P ? P.ops.filter(o => o.cap - o.plan > 1) : [], sinH = P ? new Set(P.ops.flatMap(o => o.dias.flatMap(d => d.items.filter(x => !x.hh).map(x => x.id)))).size : 0, vac = P && P.ops.every(o => o.dias.every(d => !d.items.length));
  const imprimir = () => { const t = document.title; document.title = `Planificacion ${f.desde} al ${f.hasta}`; const vuelve = () => { document.title = t; window.removeEventListener('afterprint', vuelve); }; window.addEventListener('afterprint', vuelve);
    try { window.print(); } catch (e) { vuelve(); ui.toast('Este navegador no deja imprimir desde acá'); } };
  const tog = id => setNo(l => l.includes(id) ? l.filter(x => x !== id) : [...l, id]);
  return <Modal title="Exportar planificación" onClose={onClose} full foot={<><span className="sp" /><button className="btn" disabled={!P} onClick={() => exportarPlan(S, P, sec, nota, ui.toast)}>Excel (.xlsx)</button><button className="btn pri-b" disabled={!P} onClick={imprimir}>Imprimir / PDF</button></>}>
    <div className="pe-form">
      <label>Primer día<input id="pe-desde" type="date" value={f.desde} onChange={e => setF({ ...f, desde: e.target.value })} /></label>
      <label>Último día<input id="pe-hasta" type="date" value={f.hasta} onChange={e => setF({ ...f, hasta: e.target.value })} /></label>
      <div className="pe-chks"><b>Hojas:</b>{PE_HOJAS.map(([k, l]) => <label key={k} className="chk"><input type="checkbox" checked={!!sec[k]} onChange={e => setSec({ ...sec, [k]: e.target.checked })} /> {l}</label>)}</div>
      <div className="pe-chks"><b>Incluir:</b>{PE_SECS.map(([k, l]) => <label key={k} className="chk"><input type="checkbox" checked={!!sec[k]} onChange={e => setSec({ ...sec, [k]: e.target.checked })} /> {l}</label>)}</div>
      <label className="pe-an">Indicaciones para el equipo (salen en la primera hoja)<textarea id="pe-nota" rows="3" value={nota} placeholder="Ej.: quién queda a cargo, a quién llamar si falta material, qué no se puede atrasar" onChange={e => setNota(e.target.value)} /></label>
      <details className="pe-an"><summary>Operarios: {ids.length} de {act.length}</summary><div className="pe-chks">{act.map(o => <label key={o.id} className="chk"><input type="checkbox" checked={!no.includes(o.id)} onChange={() => tog(o.id)} /> {o.nombre}</label>)}</div></details>
    </div>
    {!ok && <p className="note bad">Revisá las fechas: el último día tiene que ser igual o posterior al primero, y el período no puede pasar de 2 meses.</p>}
    {ok && !ids.length && <p className="note bad">Elegí al menos un operario.</p>}
    {P && <div className="pe-av">
      {vac && <p className="note bad">No hay nada planificado entre esas fechas.</p>}
      {libres.length > 0 && <p className="note"><b>Horas sin planificar:</b> {libres.map(o => `${o.nombre} ${fN(o.cap - o.plan)} h`).join(' · ')}</p>}
      {sinH > 0 && <p className="note">{sinH === 1 ? 'Hay 1 pieza planificada sin horas: sale' : `Hay ${sinH} piezas planificadas sin horas: salen`} solo el día en que empieza{sinH === 1 ? '' : 'n'}.</p>}
      {P.sinOp.length > 0 && <p className="note bad">{P.sinOp.length === 1 ? 'Hay 1 pieza con fecha en ese período pero sin operario: solo sale' : `Hay ${P.sinOp.length} piezas con fecha en ese período pero sin operario: solo salen`} en la lista por operación: {P.sinOp.slice(0, 5).map(x => x.nombre).join(' · ')}{P.sinOp.length > 5 ? ' …' : ''}</p>}
      {sec.material && !P.mat && <p className="note">Sin el stock de StockApp no sale la parte de material.</p>}
    </div>}
    {P && <><h3>Así salen las hojas</h3><div className="pe-vista"><div className="pe"><PlanHojas P={P} sec={sec} nota={nota} /></div></div>
      {createPortal(<div className="pe pe-print" aria-hidden="true"><style>{'@page { size: A4 landscape; margin: 10mm; }'}</style><PlanHojas P={P} sec={sec} nota={nota} /></div>, document.body)}</>}
  </Modal>;
}

/* ================= TALLER (pantalla simple para el operario) ================= */
function TallerTask({ t }) {
  const { S, V, up, ui } = useApp(); const r = V.D[t.id]; const run = E.corriendo(t), pausa = !!t.pausada || (t.estado === 'en proceso' && !run), llev = E.llevado(S, t), esp = espera(S, V, t);
  const [fin, setFin] = useState(false); const [real, setReal] = useState(0); const [dlg, setDlg] = useState(null); const fre = E.estaFrenada(t);
  const [abierta, setAbierta] = useState(false), vis = abierta || fin;   // 17/12: cada tarea es una fila de un renglón; al tocarla se abre con sus datos y botones
  const estC = 'est e-' + (fre ? 'fren' : pausa ? 'pausa' : run ? 'enproceso' : estDe(t).replace(' ', '')), estT = fre ? 'frenada' : run ? 'en curso' : pausa ? 'en pausa' : estTxt(estDe(t));
  return <div className={'ttask fila' + (run ? ' run' : '') + (fre ? ' fren' : '') + (vis ? ' abierta' : '')}>
    {dlg === 'partirOps' && <PartirOpsDlg id={t.id} onClose={() => setDlg(null)} />}{dlg === 'frenar' && <FrenarDlg id={t.id} pausa={run} onClose={() => setDlg(null)} />}{dlg === 'retomar' && <RetomarDlg id={t.id} onClose={() => setDlg(null)} />}{(dlg === 'reanudar' || dlg === 'iniciar') && <ReanudarDlg id={t.id} ini={dlg === 'iniciar'} onClose={() => setDlg(null)} />}
    <button type="button" className="tfila" aria-expanded={vis} title={vis ? 'Cerrar' : 'Ver datos y botones'} onClick={() => { if (fin) setFin(false); setAbierta(!vis); }}>
      <span className={estC}>{estT}</span>
      <b className="tf-n">{E.esProximo(t) && <span className="mk prox" title="Próximo a realizar">⏭</span>} {etiqueta(V, t)}</b>
      <span className="mut tf-m">{t.procNom && <b className="tf-pn">{t.procNom} · </b>}{operName(S, t.operacionId)} · x{cantTxt(t)} · {run || llev > 0 ? `${fHM(llev)} de ${fHM(t.hh)}` : fHM(t.hh)}</span>
      <span className="mut tf-h">{fDT(t.inicio)}</span>
      <svg className="tf-ch" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
      {run && <span className="tf-bar"><Bar v={t.hh ? llev / t.hh * 100 : 0} color={llev > t.hh + 0.01 ? 'var(--bad)' : undefined} /></span>}
    </button>
    {vis && <div className="tf-det">
    <div className="row"><Chip t={t} /><Pri p={t.prioridad} /></div>
    <span className="mut">{operName(S, t.operacionId)} · cantidad {cantTxt(t)} · {fHM(t.hh)} proyectadas{t.ops.length > 1 ? ` · con ${t.ops.length - 1} más` : ''}{t.turno === 'extra' ? ' · en horas extra' : t.turno === 'ambos' ? ' · en turno normal + extras' : ''}</span>
    <span className="mut">{fDT(t.inicio)} → {fDT(r.fin)}</span>
    {esp && <span className="tag">⧖ Espera a {esp.nombre}{esp.fin ? ` (termina ${fDT(esp.fin)})` : ''}</span>}
    <FrenoTag t={t} />
    {fre ? <div className="tbtns"><button className="btn big t-ini" title="Arranca ahora con los mismos operarios" onClick={() => iniciarConAviso(S, up, ui, t.id)}><svg className="bi" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>Retomar ya</button><button className="btn big" onClick={() => setDlg('retomar')}>Retomar con cambios</button></div> : <>
    {(run || llev > 0) && <div className="tcrono"><b>{fHM(llev)}</b><span className="mut">de {fHM(t.hh)}</span><Bar v={t.hh ? llev / t.hh * 100 : 0} color={llev > t.hh + 0.01 ? 'var(--bad)' : undefined} /></div>}
    {fin ? <div className="finbox"><b className="finbox-t">✔ Finalizar esta tarea</b>
      <div className="row"><span className="mut">Tiempo real</span><HM value={real} onChange={setReal} cant={E.unidadesDe(t)} titulo={t.nombre} /></div>
      <div className="row"><span className="mut">Proyectado {fHM(t.hh)} ·</span><Desvio real={real} plan={t.hh} /></div>
      <div className="tbtns"><button className="btn big t-fin" onClick={() => cerrarTarea(up, ui, t.id, real, true)}>Confirmar</button><button className="btn big" onClick={() => setFin(false)}>Cancelar</button></div></div>
      : <div className="tbtns">
        {run ? <button className="btn big t-pausa" onClick={() => setDlg('frenar')}><svg className="bi" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zM13 5h4v14h-4z" /></svg>Pausar</button> : <button className="btn big t-ini" onClick={() => setDlg(pausa ? 'reanudar' : 'iniciar')}><svg className="bi" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z" /></svg>{pausa ? 'Reanudar' : 'Iniciar'}</button>}
        <button className="btn big t-fin" onClick={() => { setReal(llev > 0 ? llev : t.hh); setFin(true); }}>Finalizar</button>
        {run && t.turno !== 'ambos' && (() => { const ta = E.turnoAhora(S, t.ops); return ta && ta !== t.turno; })() && <button className="btn big warn-b" onClick={() => up(s => E.pasarTurno(s, t.id, t.turno === 'extra' ? 'normal' : 'extra'))}>Ahora es turno {t.turno === 'extra' ? 'normal' : 'extra'}: seguir ahí</button>}
        {(llev > 0 || t.avance > 0 || t.pausada || t.parte) && !run && t.turno !== 'ambos' && <button className="btn" onClick={() => up(s => E.pasarTurno(s, t.id, t.turno === 'extra' ? 'normal' : 'extra'))}>{t.turno === 'extra' ? 'Seguir en turno normal' : 'Seguir en horas extra'}</button>}
        {E.puedePartirOps(S, t) && <button className="btn" title="Repartirla entre dos o más operarios, cada uno con sus horas" onClick={() => setDlg('partirOps')}>Partir entre operarios</button>}
        {!run && <button className="btn" title="Para el trabajo por días: lo que falta queda frenado" onClick={() => setDlg('frenar')}>Frenar</button>}</div>}</>}
    </div>}
  </div>;
}
function Taller({ cab }) {
  const { S, V, ui, pm } = useApp(); useReloj();
  const [oid, setOid] = useState(() => { try { return localStorage.getItem(KEY + '-taller') || ''; } catch (e) { return ''; } });
  const ops = opsAZ(S).filter(o => o.activo), o = ops.find(x => x.id === oid), hoy = E.today();
  const elegir = id => { setOid(id); try { localStorage.setItem(KEY + '-taller', id); } catch (e) { } };
  useTopH(); const tref = useRef(null);
  useEffect(() => { const b = tref.current && tref.current.querySelector('.tq.on'); if (b && b.scrollIntoView) b.scrollIntoView({ block: 'nearest', inline: 'center' }); }, [oid]);
  const tira = <div className="ttira" ref={tref}>{ops.map(x => { const run = S.tareas.some(t => t.ops.includes(x.id) && E.corriendo(t)); const au = E.ausenciaDe(S, x.id, hoy);
    return <button key={x.id} className={'tq' + (o && x.id === o.id ? ' on' : '') + (au ? ' aus' : '')} onClick={() => elegir(o && x.id === o.id ? '' : x.id)} title={au ? 'Ausente: ' + au.motivo : run ? 'Trabajando' : 'Sin tarea en curso'}>
      <Av o={x} i={S.operarios.indexOf(x)} /><b>{x.nombre}</b><i className={'dot ' + (au ? 'aus' : run ? 'run' : '')} /></button>; })}</div>;
  if (!o) return <div className="view taller">{cab}<section><div className="sec-h"><h2>¿Quién sos?</h2><span className="mut">Tocá tu nombre</span></div>
    {ops.length === 0 && <Vacio ic="gente" t="Todavía no hay operarios cargados">Se agregan en Configuración.</Vacio>}
    {tira}</section></div>;
  const { mine, frenadas: fren, hechas, aus } = colaOperario(S, V, o.id, hoy);
  const { en, pau, sig: sigL } = seccionesCola(mine), sig = sigL.sort((a, b) => E.esProximo(b) - E.esProximo(a));   // las marcadas como próximo a realizar van primero
  return <div className="view taller">{cab}{tira}<section>
    <div className="sec-h"><div className="row"><Av o={o} i={S.operarios.indexOf(o)} /><h2>{o.nombre}</h2></div>{(pm.admin || pm.rep) && <button className="btn sm" title="Retiro antes, salida parcial o llegada tarde" onClick={() => ui.modal({ k: 'retiro', opId: o.id })}>Se retira antes (Leaves early)</button>}</div>
    <p className="mut">{fDia(hoy)}{aus ? ` · hoy figura ausente (${aus.motivo})` : ` · ${fN(((V.load[`${o.id}|${hoy}|normal`] || {}).h || 0) + ((V.load[`${o.id}|${hoy}|extra`] || {}).h || 0))} h programadas hoy`}{!aus && (S.ausencias || []).filter(x => x.opId === o.id && x.desde <= hoy && hoy <= x.hasta && !x.destino).map(x => ` · ${x.motivo}: ${x.desde === hoy && x.desdeHora ? 'sale ' + x.desdeHora : ''}${x.desde === hoy && x.desdeHora && x.hasta === hoy && x.hastaHora ? ', ' : ''}${x.hasta === hoy && x.hastaHora ? 'vuelve ' + x.hastaHora : ''}`).join('')}</p>
    <h3>Ahora</h3>
    {en.length === 0 && <Vacio ic="reloj" t="No hay ninguna tarea en curso">Iniciá una de la lista de abajo.</Vacio>}
    {en.map(t => <TallerTask key={t.id} t={t} />)}
    {pau.length > 0 && <h3>En pausa <span className="cnt">{pau.length}</span></h3>}
    {pau.map(t => <TallerTask key={t.id} t={t} />)}
    <h3>Lo que sigue <span className="cnt">{sig.length}</span></h3>
    {sig.length === 0 && <Vacio ic="ok" chico t="No hay más tareas asignadas" />}
    {sig.slice(0, 6).map(t => <TallerTask key={t.id} t={t} />)}
    {fren.length > 0 && <><h3>Frenadas <span className="cnt">{fren.length}</span></h3>{fren.map(t => <TallerTask key={t.id} t={t} />)}</>}
    {hechas.length > 0 && <><h3>Finalizadas hoy <span className="cnt">{hechas.length}</span></h3>{hechas.map(t => <DoneRow key={t.id} t={t} />)}</>}
  </section><section><DarTareas op={o.id} grande /></section></div>;
}

/* ================= TALLER: lista única de tareas (23/12) =================
   Antes eran casos, como Post Venta. Ahora es una lista como Repuestos: todas las tareas juntas por estado.
   El nombre del caso viejo queda como dato («Caso») y como filtro. */
function TallerLista() {
  const { S, V, ui, pm } = useApp(); useTopH();
  const [mes, setMes] = useState(E.today().slice(0, 7)); const [f, setF] = useState({ e: '', c: '', o: '', p: '', q: '' });
  const [vp, setVp] = useVistaProc(); const [plg, togG, setPlg] = usePlegados('tl-grupos', { terminada: true });
  const tls = S.proyectos.filter(p => p.tl), ids = new Set(tls.map(p => p.id)), term = new Set(tls.filter(p => p.terminado).map(p => p.id));
  const todas = S.tareas.filter(t => t.tipo === 'proy' && ids.has(t.proyId)), raices = todas.filter(t => !t.parentId);
  const roots = raices.filter(r => !term.has(r.proyId) || V.D[r.id].estado === 'terminada');   // lo abierto de un caso marcado como terminado no se lista: se ve en «Tareas por revisar»
  const nTerm = raices.length - roots.length, casos = tls.filter(p => !p.general && todas.some(t => t.proyId === p.id));
  const estR = roots.map(r => V.D[r.id].estado), nPend = estR.filter(e => e === 'pendiente' || e === 'proximo').length, nFin = estR.filter(e => e === 'terminada').length;
  const finMes = roots.filter(r => V.D[r.id].estado === 'terminada' && String(r.finReal || V.D[r.id].fin || '').startsWith(mes)).length;
  const mesTxt = `${E.MESES[Number(mes.slice(5)) - 1]} ${mes.slice(0, 4)}`;
  const mm = useMemo(() => E.estadisticas(S, V), [S, V]).mes[mes] || {}, hh = mm.tl || 0, cap = mm.disp || 0;
  // horas reales del mes en tareas sin valor agregado, por tarea (misma cuenta que el calendario de operarios)
  const sva = useMemo(() => { const g = {}; let tot = 0; Object.entries(E.cargaDiaria(S, V, true)).forEach(([k, c]) => { if (k.split('|')[1].slice(0, 7) !== mes) return;
    c.items.forEach(i => { const t = i.t && V.byId[i.t]; if (!t || !t.sva) return; const n = E.nomBase(t.nombre); g[n] = (g[n] || 0) + i.h; tot += i.h; }); }); return { tot, l: Object.entries(g).sort((a, b) => b[1] - a[1]) }; }, [S, V, mes]);
  const match = (t, e = f.e) => (!e || (e === 'activas' ? t.estado !== 'terminada' || parteDePiezaAbierta(S, t) : e === 'proximo' ? E.esProximo(t) : e === 'pendiente' ? estDe(t) === 'pendiente' : t.estado === e)) && (!f.o || t.ops.includes(f.o)) && (!f.p || t.prioridad === f.p);
  const q = f.q.trim().toLowerCase();
  const vis = (t, e = f.e) => { if (!t.parentId) { if (f.c === '_sva' ? !t.sva : f.c && t.proyId !== f.c) return false;
      if (q && ![casoDe(S, t), t.nombre, ...E.descendants(S, t.id).map(i => V.byId[i].nombre)].join(' ').toLowerCase().includes(q)) return false; }
    const ch = V.kids[t.id] || []; return ch.length ? ch.some(c => vis(c, e)) : match(t, e); };
  const sel = (k, opts, lab) => <select id={'tf-' + k} value={f[k]} onChange={e => setF({ ...f, [k]: e.target.value })} aria-label={lab}><option value="">{lab}</option>{opts.map(o => <option key={o[0]} value={o[0]}>{o[1]}</option>)}</select>;
  const corre = id => E.corriendo(V.byId[id]) || (V.kids[id] || []).some(c => corre(c.id)), prx = id => E.esProximo(V.byId[id]) || (V.kids[id] || []).some(c => prx(c.id));
  const grupo = r => { const e = V.D[r.id].estado; return e === 'terminada' ? 'terminada' : e === 'pendiente' || e === 'proximo' ? (prx(r.id) ? 'proximo' : 'pendiente') : corre(r.id) ? 'curso' : 'pausa'; };
  const G = [...SECC, ['terminada', 'Finalizadas', 'var(--ok)']], ks = G.map(g => g[0]), cerr = ks.every(k => plg[k]);
  const ord = roots.slice().sort((a, b) => PRI[a.prioridad] - PRI[b.prioridad]);
  const ordFin = rs => rs.slice().sort((a, b) => String(b.finReal || V.D[b.id].fin || '').localeCompare(String(a.finReal || V.D[a.id].fin || '')));
  const tabla = (rs, v, fin) => <TaskTable roots={rs} tipo="tl" vis={v} universo={ord} conFin={fin} />;
  return <div className="view">
    <section>
      <div className="sec-h"><h2>Taller</h2><div className="row"><label className="mut" htmlFor="tl-mes">Mes</label><input id="tl-mes" type="month" value={mes} onChange={e => e.target.value && setMes(e.target.value)} /></div></div>
      <div className="mcards">
        <div className="mcard"><span className="mt">Tareas de taller</span><div className="mpair"><div><b>{nPend}</b><em>Pendientes</em></div><div className="m-acc"><b>{roots.length - nPend - nFin}</b><em>En proceso</em></div><div className="m-ok"><b>{finMes}</b><em>Finalizadas en {E.MESES[Number(mes.slice(5)) - 1]}</em></div></div></div>
        <div className="mcard"><span className="mt">Horas dedicadas a taller · {mesTxt}</span><div className="mpair"><div><b>{fN(hh)}<small> h</small></b><em>{cap ? `${pcE(hh / cap * 100)} de las ${fN(cap)} h disponibles${mes === E.today().slice(0, 7) ? ' hasta hoy' : ''}` : 'Sin horas disponibles en el mes'}</em></div></div>
          <span className="pbar big"><i style={{ width: Math.min(100, cap ? hh / cap * 100 : 0) + '%' }} /></span></div>
        <div className="mcard sva-c"><span className="mt">Sin valor agregado · {mesTxt}</span><div className="mpair"><div><b>{fN(sva.tot)}<small> h</small></b><em>{sva.l.length ? sva.l.slice(0, 3).map(([n, h]) => `${n} ${fN(h)} h`).join(' · ') + (sva.l.length > 3 ? ` · y ${sva.l.length - 3} más` : '') : 'Nada finalizado este mes'}</em></div></div></div>
      </div>
      <div className="prearm-t"><b>Prearmadas</b>{E.prearmadas(S).map(p => <button key={p.id} className="btn" title="Elegir operarios y empezarla" onClick={() => ui.modal({ k: 'prearm', pre: p.id })}>▶ {p.nombre} <small className="mut">{fN(p.hh)} h</small></button>)}
        {pm.admin && <button className="btn sm" onClick={() => ui.modal({ k: 'prearmcfg' })}>✎ Editar lista</button>}</div>
    </section>
    <section>
      <div className="busca-fija"><input id="tf-q" data-busca type="search" placeholder="Buscar tarea o caso" title="Atajo: Ctrl + B" aria-label="Buscar tarea o caso" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />{f.q && <button className="btn sm" onClick={() => setF({ ...f, q: '' })}>Limpiar</button>}<span className="mut kbdh">Ctrl + B</span></div>
      <div className="sec-h"><div className="row">
        {sel('e', [['activas', 'Sin las finalizadas'], ['pendiente', 'Pendiente'], ['proximo', 'Próximo a realizar'], ['en proceso', 'En proceso'], ['terminada', 'Finalizada']], 'Todo estado')}<button className="btn sm" onClick={() => setPlg(Object.fromEntries(ks.map(k => [k, !cerr])))}>{cerr ? 'Abrir grupos' : 'Cerrar grupos'}</button>
        {sel('c', [['_sva', 'Sin valor agregado'], ...casos.map(p => [p.id, p.nombre + (p.terminado ? ' (terminado)' : '')])], casos.length ? 'Todo caso' : 'Todo tipo')}
        {sel('o', opsAZ(S).map(o => [o.id, o.nombre]), 'Todo operario')}
        {sel('p', [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']], 'Toda prioridad')}
      </div><div className="row">
        <VistaSel v={vp} set={setVp} /><button className="btn" onClick={() => ui.modal({ k: 'plan', alcance: 'tl' })}>Planificar taller</button>
        <button className="btn pri-b" onClick={() => ui.modal({ k: 'task', draft: E.blankTask('proy', E.TALLER_GRAL) })}>+ Tarea</button>
      </div></div>
      {nTerm > 0 && <p className="note">{nTerm} {nTerm === 1 ? 'tarea abierta no se muestra' : 'tareas abiertas no se muestran'} porque su caso está marcado como terminado. <button className="lnk" onClick={() => ui.modal({ k: 'abiertas' })}>Ver en Tareas por revisar</button></p>}
      {G.map(([k, l, c]) => { if (vp === 'proceso' && k !== 'terminada') return k === 'curso' ? <TableroProc key="tab" roots={ord.filter(r => grupo(r) !== 'terminada')} vis={vis} tabla={(rs, v) => tabla(rs, v)} /> : null;
        const rs0 = ord.filter(r => grupo(r) === k && vis(r)), rs = k === 'terminada' ? ordFin(rs0) : rs0; if (!rs.length && k !== 'curso') return null;
        return <GrupoEstado key={k} k={k} l={l} c={c} n={rs.length} plg={plg} tog={togG} nota={k === 'pausa' ? <span className="mut">empezadas que no se están haciendo ahora</span> : null}>
          {rs.length ? tabla(rs, vis, k === 'terminada') : <p className="mut pad">Ninguna tarea de taller en curso en este momento.</p>}</GrupoEstado>; })}
    </section>
  </div>;
}

/* ================= TAREAS PREARMADAS (23/12) ================= */
const numH = v => Math.max(0, Number(String(v).replace(',', '.')) || 0);
const BotOps = ({ S, sel, set, ocup }) => <div className="togs">{opsAZ(S).filter(o => o.activo || sel.includes(o.id)).map(o => <button key={o.id} type="button" className={'togb' + (sel.includes(o.id) ? ' on' : '')} aria-pressed={sel.includes(o.id)} title={ocup && ocup[o.id] ? 'Ocupado con ' + ocup[o.id].nombre : undefined} onClick={() => set(sel.includes(o.id) ? sel.filter(x => x !== o.id) : [...sel, o.id])}>{o.nombre}</button>)}</div>;
// Empezar una prearmada: una sola tarea para todos los operarios elegidos
function PrearmDlg({ pre, onClose }) {
  const { S, up, ui, pm } = useApp(); const L = E.prearmadas(S);
  const [id, setId] = useState(pre || (L[0] || {}).id); const p = L.find(x => x.id === id);
  const [ops, setOps] = useState([]); const [ini, setIni] = useState(() => E.nowDT()); const [hs, setHs] = useState(null);
  const ahora = E.nowDT(), h = hs === null ? (p ? Number(p.hh) || 0 : 0) : numH(hs), d = ini.slice(0, 10);
  const aus = ini ? ops.filter(o => E.ausenciaDe(S, o, d)) : [];
  const cur = E.enCurso(S, ops), tarde = cur.filter(x => x.crono.desde >= ini);   // empezó después de la hora elegida: pausarla a esa hora le borraría las horas
  const err = !p ? 'Elegí una tarea.' : !ops.length ? 'Elegí al menos un operario.' : !(h > 0) ? 'Poné las horas.' : !ini || ini > ahora ? 'La hora de inicio no puede ser después de ahora.'
    : aus.length ? `${aus.map(o => opName(S, o)).join(', ')} no trabaja ese día.` : tarde.length ? `${tarde.map(x => `«${x.nombre}» empezó a las ${x.crono.desde.slice(11, 16)}`).join(' y ')}: elegí una hora posterior.` : '';
  const hacer = () => { up(s => E.cargarPrearmada(s, { ...p, hh: h }, { ops, modo: 'ahora', ini })); ui.toast(`${p.nombre}: en proceso con ${ops.map(o => opName(S, o)).join(', ')}`); onClose(); };
  const ok = () => { if (err) return; if (cur.length) avisarOcupado(S, ui, cur, ops, p.nombre, hacer); else hacer(); };
  return <Modal title="Cargar tarea prearmada" onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!!err} onClick={ok}>▶ Empezar ahora</button></>}>
    <div className="form">
      <div className="g2 fld"><span>Tarea</span><div className="togs">{L.map(x => <button key={x.id} type="button" className={'togb' + (x.id === id ? ' on' : '')} onClick={() => { setId(x.id); setHs(null); }}>{x.nombre}</button>)}{pm.admin && <button type="button" className="btn sm" onClick={() => ui.modal({ k: 'prearmcfg' })}>✎ Editar lista</button>}</div></div>
      <div className="g2 fld"><span>Operarios</span><BotOps S={S} sel={ops} set={setOps} /></div>
      <label>Empezó<span className="incalc ini-bts"><input id="pa-ini" type="datetime-local" value={ini} max={ahora} onChange={e => setIni(e.target.value)} /><button type="button" className="btn sm" onClick={() => setIni(E.nowDT())}>Ahora</button></span></label>
      <label>Horas por persona<input id="pa-hh" inputMode="decimal" value={hs === null ? String(h).replace('.', ',') : hs} onChange={e => setHs(e.target.value)} />{ops.length > 1 && h > 0 && <small className="hint">{fN(h)} h × {ops.length} operarios = {fN(h * ops.length)} HH</small>}</label>
    </div>
    {err && ops.length > 0 && <p className="note bad">{err}</p>}
  </Modal>;
}
function PrearmCfgDlg({ onClose }) {
  const { S, up, ui } = useApp(); const [L, setL] = useState(() => E.prearmadas(S).map(x => ({ ...x, hh: String(x.hh).replace('.', ',') })));
  const setX = (i, k, v) => setL(l => l.map((x, j) => j === i ? { ...x, [k]: v } : x));
  const lim = L.map(x => ({ ...x, nombre: x.nombre.trim(), hh: numH(x.hh) })).filter(x => x.nombre), rep = lim.find((x, i) => lim.some((y, j) => j < i && y.nombre.toLowerCase() === x.nombre.toLowerCase())), sinH = lim.find(x => !(x.hh > 0));
  const err = rep ? `«${rep.nombre}» está dos veces.` : sinH ? `Poné las horas de «${sinH.nombre}».` : '';
  const quitar = i => { const x = L[i], sacar = () => setL(l => l.filter((y, j) => j !== i)); if (!x.nombre.trim()) { sacar(); return; }
    ui.confirmar({ titulo: '¿Sacar la tarea prearmada?', texto: `Se saca «${x.nombre}» de la lista (se aplica al guardar). Las tareas ya cargadas no cambian.`, si: 'Sí, sacar', peligro: true, onSi: sacar }); };
  return <Modal title="Tareas prearmadas" onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!!err} onClick={() => { up(s => ({ ...s, prearmadas: lim })); ui.toast('Lista de prearmadas guardada'); onClose(); }}>Guardar</button></>}>
    <p className="mut">Tareas que se repiten y no agregan valor. Se cargan de un toque desde Taller o al llenar un hueco.</p>
    <div className="pa-l"><div className="pa-r pa-h mut"><span>Tarea</span><span>Horas por persona</span><span /></div>
      {L.map((x, i) => <div key={x.id} className="pa-r"><input value={x.nombre} aria-label="Nombre" placeholder="Nombre de la tarea" maxLength={80} onChange={e => setX(i, 'nombre', e.target.value)} /><input inputMode="decimal" value={x.hh} aria-label="Horas por persona" onChange={e => setX(i, 'hh', e.target.value)} /><button className="btn sm" aria-label={'Sacar ' + x.nombre} title="Sacar" onClick={() => quitar(i)}>🗑</button></div>)}</div>
    <button className="btn" onClick={() => setL(l => [...l, { id: 'pa-' + E.uid(), nombre: '', hh: '1' }])}>+ Agregar</button>
    {err && <p className="note bad">{err}</p>}
  </Modal>;
}

/* ================= HUECOS DE LOS OPERARIOS (23/12) ================= */
const hhmm = dt => dt.slice(11, 16);
function HuecosVista({ cab }) {
  const { S, ui } = useApp(); useReloj(); const hoy = E.today();
  const [r, setR] = useState(() => ({ desde: E.addDays(hoy, -7), hasta: E.addDays(hoy, 7) })); const [op, setOp] = useState(''); const [min, setMin] = useState(0.5); const [ver, setVer] = useState('todo'); const [ab, setAb] = useState({});
  const ops = opsAZ(S).filter(o => o.activo !== false), dias = r.desde && r.hasta ? E.diffDays(r.desde, r.hasta) : -1, okR = dias >= 0 && dias <= 92;
  const ahora = E.nowDT(), L = useMemo(() => okR ? E.huecos(S, { ops: ops.map(o => o.id), desde: r.desde, hasta: r.hasta, min }) : [], [S, r, min, ahora]);
  const l = L.filter(x => (!op || x.op === op) && (ver === 'todo' || (ver === 'fut') === x.fut)), sum = a => a.reduce((s, x) => s + x.h, 0);
  const pas = l.filter(x => !x.fut), fut = l.filter(x => x.fut);
  return <div className="view">{cab}<section>
    <div className="sec-h"><div className="row"><h2>Buscar huecos</h2><AyudaBtn a={ayudaDe('Buscar huecos')} titulo="Buscar huecos" /></div>
      <div className="seg">{[['todo', 'Todos'], ['pas', 'Faltó cargar'], ['fut', 'Libres']].map(([k, t]) => <button key={k} className={ver === k ? 'on' : ''} onClick={() => setVer(k)}>{t}</button>)}</div></div>
    <div className="hue-f">
      <label>Desde<input id="hu-d" type="date" value={r.desde} onChange={e => setR({ ...r, desde: e.target.value })} /></label>
      <label>Hasta<input id="hu-h" type="date" value={r.hasta} min={r.desde} onChange={e => setR({ ...r, hasta: e.target.value })} /></label>
      <label>Operario<select id="hu-o" value={op} onChange={e => setOp(e.target.value)}><option value="">Todos</option>{ops.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
      <label>Huecos de<select id="hu-m" value={min} onChange={e => setMin(Number(e.target.value))}><option value={0.25}>15 min o más</option><option value={0.5}>30 min o más</option><option value={1}>1 h o más</option><option value={2}>2 h o más</option><option value={4}>4 h o más</option></select></label>
    </div>
    {!okR ? <p className="note bad">{dias > 92 ? 'Elegí un período de hasta 3 meses.' : 'Revisá las fechas: «Hasta» tiene que ser igual o posterior a «Desde».'}</p> : <>
      <div className="hue-tot">{ver !== 'fut' && <span className="hue-k pas"><b>{fN(sum(pas))} h</b> faltó cargar · {pas.length} {pas.length === 1 ? 'hueco' : 'huecos'}</span>}{ver !== 'pas' && <span className="hue-k fut"><b>{fN(sum(fut))} h</b> libres · {fut.length} {fut.length === 1 ? 'hueco' : 'huecos'}</span>}</div>
      {!l.length && <Vacio ic="ok" t="No hay huecos en estas fechas">Todos los operarios tienen su horario cubierto, o no trabajan esos días.</Vacio>}
      {ops.filter(o => l.some(x => x.op === o.id)).map(o => { const m = l.filter(x => x.op === o.id), p = m.filter(x => !x.fut), f = m.filter(x => x.fut), on = op ? ab[o.id] !== false : !!ab[o.id];
        return <div key={o.id} className="hue-op"><button className="hue-h" aria-expanded={on} onClick={() => setAb({ ...ab, [o.id]: !on })}><span className="car">{on ? '▾' : '▸'}</span><Av o={o} i={S.operarios.indexOf(o)} sm /><b>{o.nombre}</b>{p.length > 0 && <span className="hue-k pas">{fN(sum(p))} h faltó cargar</span>}{f.length > 0 && <span className="hue-k fut">{fN(sum(f))} h libres</span>}</button>
          {on && <div className="hue-l">{m.map(x => <div key={x.ini} className={'hue-r ' + (x.fut ? 'fut' : 'pas')}>
            <div className="hue-c"><span><b>{E.fDia(x.d)}</b> · {hhmm(x.ini)} a {hhmm(x.fin)} · <b>{fHM(x.h)}</b></span>
              <small className="mut">{x.entero ? 'Día sin ninguna tarea' : [x.antes && 'después de «' + x.antes.nombre + '»', x.despues && 'antes de «' + x.despues.nombre + '»'].filter(Boolean).join(' · ') || 'Sin otra tarea al lado'}{x.glob > 0 ? ` · ese día ya tiene ${fN(x.glob)} h de carga global` : ''}</small></div>
            <button className="btn sm pri-b" onClick={() => ui.modal({ k: 'hueco', h: x })}>Llenar</button></div>)}</div>}</div>; })}
    </>}
  </section></div>;
}
// Llenar un hueco: con una prearmada, con una tarea pendiente o con una nueva
function HuecoDlg({ h, onClose }) {
  const { S, V, up, ui } = useApp(); const [modo, setModo] = useState('pre'); const [ini, setIni] = useState(h.ini); const L = E.prearmadas(S);
  const [pid, setPid] = useState((L[0] || {}).id); const [otros, setOtros] = useState([]); const [q, setQ] = useState(''); const [tid, setTid] = useState(null); const [clase, setClase] = useState('rep');
  const p = L.find(x => x.id === pid), capFin = (i, hs) => { const w = E.addWork(S, i, hs, 'ambos', [h.op]).end; return w && w < h.fin ? w : h.fin; };
  const [finM, setFinM] = useState(null);   // null: el fin sale solo (todo el hueco si ya pasó; las horas habituales de la prearmada si es a futuro)
  const fin = finM !== null ? finM : h.fut && modo === 'pre' && p ? capFin(ini, Number(p.hh) || 1) : h.fin;
  const largo = ini && fin && fin > ini ? E.workBetween(S, ini, fin, 'ambos', [h.op]) : 0, ops = [h.op, ...otros.filter(o => o !== h.op)], nom = opName(S, h.op);
  const errH = !(largo > 0) ? 'El fin tiene que ser posterior al inicio.' : ini < h.ini || fin > h.fin ? `El horario tiene que quedar dentro del hueco (${hhmm(h.ini)} a ${hhmm(h.fin)}).` : '';
  const ocup = {}; if (modo === 'pre' && !errH) S.operarios.forEach(o => { if (o.activo && o.id !== h.op) { const t = E.ocupadoEn(S, o.id, ini, fin); if (t) ocup[o.id] = t; } });
  const malos = otros.filter(o => ocup[o] || E.ausenciaDe(S, o, h.d));
  const o0 = S.operarios.find(o => o.id === h.op) || {}, niv = t => !t.operacionId ? 3 : (E.nivelOp(o0, t.operacionId) || 5) - 1;   // 0 principal, 1 secundaria, 2 terciaria, 3 sin operación, 4 no la hace
  const candsT = useMemo(() => S.tareas.filter(t => E.esPend(t) && !t.tercerizada && !E.estaFrenada(t) && !E.deTerminado(S, t) && V.D[t.id] && !V.D[t.id].parent && t.ops.length < 2)
    .sort((a, b) => niv(a) - niv(b) || E.esProximo(b) - E.esProximo(a) || PRI[a.prioridad] - PRI[b.prioridad] || String(a.nombre).localeCompare(b.nombre)), [S, V]);
  const donde = t => { const r = V.rootOf(t), pr = S.proyectos.find(x => x.id === t.proyId); return t.tipo === 'rep' ? [r.orden || 'sin OV/OC', r.cliente].filter(Boolean).join(' · ') : pr ? pr.nombre : 'Proyecto'; };
  // 28/12: en «Tarea nueva», al elegir de qué es, también se buscan ahí las pendientes de ese proyecto, caso, Taller o Repuestos (incluidas las que tiene otro operario)
  const deOtro = t => t.ops.length > 0 && t.ops[0] !== h.op, pj = S.proyectos.find(x => x.id === clase), padre = t => t.parentId && V.byId[t.parentId] ? V.byId[t.parentId].nombre : '';
  const enClase = t => clase === 'rep' ? t.tipo === 'rep' : t.tipo !== 'rep' && (clase === 'tl' ? E.claseP(S.proyectos.find(x => x.id === t.proyId) || { tl: t.proyId === E.TALLER_GRAL }) === 'tl' : t.proyId === clase);
  const cands = modo === 'nueva' ? candsT.filter(enClase) : candsT.filter(t => !deOtro(t)), nomClase = clase === 'rep' ? 'Repuestos' : clase === 'tl' ? 'Taller' : pj ? pj.nombre : '';
  const elegirModo = k => { setModo(k); setTid(null); setQ(''); };
  const qn = q.trim().toLowerCase(), lista = cands.filter(t => !qn || (t.nombre + ' ' + donde(t) + ' ' + padre(t)).toLowerCase().includes(qn)), ts = modo !== 'pre' && tid && cands.find(t => t.id === tid), hT = ts ? Number(ts.hh) || 0 : 0;
  const cerrar = m => { ui.toast(m + ' Se deshace con ↶.'); onClose(); };
  const conPre = () => { up(s => E.cargarPrearmada(s, p, { ops, modo: h.fut ? 'plan' : 'hecha', ini, fin })); cerrar(`${p.nombre}: ${h.fut ? 'planificada' : 'cargada como hecha'} de ${hhmm(ini)} a ${hhmm(fin)}.`); };
  const conTarea = m => { up(s => E.llenarHueco(s, ts.id, h.op, m, ini, fin)); cerrar(m === 'plan' ? `Planificada para ${nom} desde las ${hhmm(ini)}.` : m === 'hecha' ? `Finalizada con ${fN(largo)} h reales.` : `Se cerraron ${fN(largo)} h; lo que falta quedó en el primer hueco libre de ${nom}.`); };
  const nueva = () => { const r = Math.round(largo * 100) / 100, pr = clase === 'rep' ? null : clase === 'tl' ? E.TALLER_GRAL : clase;
    const pj = pr && S.proyectos.find(x => x.id === pr);
    ui.modal({ k: 'task', draft: { ...E.blankTask(pr ? 'proy' : 'rep', pr, !!(pj && pj.pv)), ops: [h.op], inicio: ini, hh: r, ...(h.fut ? {} : { estado: 'terminada', avance: 100, hhReal: r, finReal: fin, realFin: true }) } }); };
  const pg = (cl, tit) => { const l = S.proyectos.filter(x => E.claseP(x) === cl && !x.terminado); return l.length ? <optgroup label={tit}>{l.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</optgroup> : null; };
  const foot = <><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button>
    {modo === 'pre' && <button className="btn pri-b" disabled={!!errH || !p || malos.length > 0} onClick={conPre}>{h.fut ? 'Planificar' : 'Cargar como hecha'}</button>}
    {(modo === 'pend' || ts) && (h.fut ? <button className="btn pri-b" disabled={!!errH || !ts} onClick={() => conTarea('plan')}>Planificar acá</button>
      : <><button className="btn" disabled={!!errH || !ts} onClick={() => conTarea('parte')}>Hizo una parte</button><button className="btn pri-b" disabled={!!errH || !ts} onClick={() => conTarea('hecha')}>La terminó</button></>)}
    {modo === 'nueva' && !ts && <button className="btn pri-b" disabled={!!errH} onClick={nueva}>Seguir con los datos →</button>}</>;
  return <Modal title={`Llenar hueco · ${nom}`} onClose={onClose} foot={foot}>
    <p className={'hue-cab ' + (h.fut ? 'fut' : 'pas')}><b>{E.fDia(h.d)}</b> · hueco de {hhmm(h.ini)} a {hhmm(h.fin)} · {fHM(h.h)} · {h.fut ? 'libre' : 'faltó cargar'}</p>
    <div className="seg hue-seg">{[['pre', 'Prearmada'], ['pend', 'Tarea pendiente'], ['nueva', 'Tarea nueva']].map(([k, t]) => <button key={k} className={modo === k ? 'on' : ''} onClick={() => elegirModo(k)}>{t}</button>)}</div>
    <div className="form hue-hs"><label>Desde<input id="hd-i" type="time" value={hhmm(ini)} onChange={e => e.target.value && setIni(h.d + 'T' + e.target.value)} /></label>
      {!((modo === 'pend' || ts) && h.fut) && <label>Hasta<input id="hd-f" type="time" value={hhmm(fin)} onChange={e => e.target.value && setFinM(h.d + 'T' + e.target.value)} /><small className="hint">{fHM(largo)}{finM !== null ? <> · <button type="button" className="lnk sm" onClick={() => setFinM(null)}>volver al sugerido</button></> : ''}</small></label>}</div>
    {errH && <p className="note bad">{errH}</p>}
    {modo === 'pre' && <div className="form"><div className="g2 fld"><span>Tarea</span><div className="togs">{L.map(x => <button key={x.id} type="button" className={'togb' + (x.id === pid ? ' on' : '')} onClick={() => setPid(x.id)}>{x.nombre}</button>)}</div></div>
      <div className="g2 fld"><span>Operarios (podés sumar otros)</span><BotOps S={S} sel={ops} set={l => setOtros(l.filter(o => o !== h.op))} ocup={ocup} /></div>
      {malos.length > 0 && <p className="note bad g2">{malos.map(o => `${opName(S, o)} ${ocup[o] ? `está con «${ocup[o].nombre}»` : 'no trabaja ese día'}`).join('. ')}. Sacalo o cambiá el horario.</p>}</div>}
    {modo === 'nueva' && <><div className="form"><label className="g2">¿De qué es?<select id="hd-c" value={clase} onChange={e => { setClase(e.target.value); setTid(null); setQ(''); }}><option value="rep">Repuesto</option><option value="tl">Taller</option>{pg('proy', 'Proyectos')}{pg('pv', 'Post Venta')}</select></label></div>
      <p className="mut hue-n">«Seguir con los datos» abre la carga de siempre, ya con {nom} y este horario{h.fut ? '' : ', como finalizada'}. Si la tarea ya estaba cargada, elegila acá:</p>
      <h4 className="oc-st">Pendientes de {nomClase} <span className="cnt">{cands.length}</span></h4></>}
    {modo !== 'pre' && (modo === 'pend' || cands.length > 0) && <><input type="search" className="hue-q" placeholder={modo === 'nueva' ? `Buscar en ${nomClase}` : 'Buscar pieza, OV/OC o proyecto'} aria-label="Buscar tarea pendiente" value={q} onChange={e => setQ(e.target.value)} />
      <div className="hue-t">{lista.slice(0, 40).map(t => { const n = niv(t), hh = Number(t.hh) || 0; return <button key={t.id} type="button" className={'hue-it' + (t.id === tid ? ' on' : '')} aria-pressed={t.id === tid} onClick={() => setTid(modo === 'nueva' && t.id === tid ? null : t.id)}><b>{t.nombre || '(sin nombre)'}</b><small className="mut">{modo === 'nueva' && t.tipo !== 'rep' ? padre(t) || donde(t) : donde(t)} · {t.operacionId ? operName(S, t.operacionId) : 'sin operación'}{n === 0 ? ' (principal)' : n === 1 ? ' (secundaria)' : n === 2 ? ' (terciaria)' : ''} · {hh ? fHM(hh) : 'sin horas'}{deOtro(t) ? <span className="c-warn"> · la tiene {opName(S, t.ops[0])}</span> : t.ops.length ? ` · ya es de ${nom}${t.inicio ? ', ' + fDT(t.inicio) : ''}` : ''}{h.fut && hh > largo + 0.01 ? <span className="c-warn"> · no entra entera</span> : ''}</small></button>; })}
        {!lista.length && <p className="mut pad">{modo === 'nueva' ? 'No hay pendientes con esa búsqueda.' : 'No hay tareas pendientes sin operario con esa búsqueda.'}</p>}{lista.length > 40 && <p className="mut pad">Se muestran 40 de {lista.length}: buscá para achicar la lista.</p>}</div>
      {ts && deOtro(ts) && <p className="note">Está asignada a {opName(S, ts.ops[0])}: al cargarla acá pasa a {nom}.</p>}
      {ts && h.fut && hT > largo + 0.01 && <p className="note">Lleva {fHM(hT)} y el hueco tiene {fHM(largo)}: lo que {nom} tenga planificado después se corre.</p>}
      {ts && !h.fut && hT > 0 && hT > largo * 1.5 && <p className="note">Está planificada con {fHM(hT)} y el horario es de {fHM(largo)}: si no la terminó, usá «Hizo una parte».</p>}</>}

  </Modal>;
}

/* ================= OPERARIOS: trabajo del día y calendario mensual ================= */
// La pestaña se llamaba "Taller". Los que planifican ven además el calendario mensual de cada operario (control de carga).
// Programar operarios (27/11): elegís operarios y tareas; la app las reparte una detrás de otra hasta donde llegan. Sin horas, no se programa.
function ProgramarOpDlg({ onClose }) {
  const { S, up, ui } = useApp();
  const [opIds, setOpIds] = useState([]); const [cal, setCal] = useState(false); const [sel, setSel] = useState([]); const [hs, setHs] = useState({}); const [turno, setTurno] = useState('normal');
  const ops = opsAZ(S).filter(o => o.activo);
  const cands = useMemo(() => S.tareas.filter(t => E.isLeaf(S, t.id) && E.esPend(t) && !t.tercerizada && !E.estaFrenada(t)).sort((a, b) => String(a.nombre || '').localeCompare(String(b.nombre || ''))), [S.tareas]);
  const hhOf = t => hs[t.id] !== undefined && String(hs[t.id]).trim() !== '' ? (Number(String(hs[t.id]).replace(',', '.')) || 0) : (Number(t.hh) || 0);
  const aplicarHs = t => hs[t.id] !== undefined && String(hs[t.id]).trim() !== '' ? { ...t, hh: hhOf(t) } : t;
  const r = useMemo(() => E.programarOperarios({ ...S, tareas: S.tareas.map(t => aplicarHs(t)) }, sel, opIds, turno), [S, hs, sel, opIds, turno]);
  const aplicar = () => { const n = r.plan.length; up(s => E.programarOperarios({ ...s, tareas: s.tareas.map(t => aplicarHs(t)) }, sel, opIds, turno).S); ui.toast(n ? `Programadas ${n} ${n === 1 ? 'tarea' : 'tareas'}. Las ves en Calendario mensual.` : 'No se programó nada'); onClose(); };
  const togg = (arr, set, id) => set(arr.includes(id) ? arr.filter(x => x !== id) : [...arr, id]);
  // días entre la primera y la última tarea del plan, en UTC para no mover fechas
  const dias = useMemo(() => { if (!r.plan.length) return []; const ini = r.plan.reduce((a, x) => x.ini.slice(0, 10) < a ? x.ini.slice(0, 10) : a, '9999'), fin = r.plan.reduce((a, x) => x.fin.slice(0, 10) > a ? x.fin.slice(0, 10) : a, ''); const out = []; let t = Date.parse(ini + 'T00:00:00Z'), e = Date.parse(fin + 'T00:00:00Z'); for (let g = 0; t <= e && g < 62; g++, t += 86400000) out.push(new Date(t).toISOString().slice(0, 10)); return out; }, [r]);
  const opsSel = ops.filter(o => opIds.includes(o.id));
  return <><Modal title="Programar operarios" onClose={onClose} wide foot={<><button className="btn" onClick={onClose}>Cancelar</button><button className="btn ok-b" disabled={!r.plan.length} onClick={aplicar}>Programar {r.plan.length ? `${r.plan.length} ${r.plan.length === 1 ? 'tarea' : 'tareas'}` : ''}</button></>}>
    <p className="mut">1) Elegí operarios. 2) Marcá las tareas. 3) Cargá o aplicá las horas (la sugerencia no se aplica sola). La app reparte cada tarea al operario que la termina antes, detrás de lo que ya tiene.</p>
    <div className="row wrap"><span className="mut">Operarios</span>{ops.map(o => <button key={o.id} className={'togb' + (opIds.includes(o.id) ? ' on' : '')} onClick={() => togg(opIds, setOpIds, o.id)}>{o.nombre}</button>)}</div>
    <label className="row">Turno<select value={turno} onChange={e => setTurno(e.target.value)} aria-label="Turno"><option value="normal">Normal</option><option value="extra">Horas extra</option><option value="ambos">Normal + extras</option></select><button type="button" className="btn sm" title="Mirar el calendario de los operarios: días y horas libres" onClick={() => setCal(true)}>📅 Ver calendario</button></label>
    <div className="tbl-w" style={{ maxHeight: 280, overflow: 'auto' }}>{cands.length === 0 && <p className="mut">No hay tareas pendientes para programar.</p>}
      {cands.map(t => { const h = hhOf(t), sug = E.sugerirHoras(S, t); return <div key={t.id} className="pgo-f">
        <label className="row pgo-n" title={t.nombre}><input type="checkbox" checked={sel.includes(t.id)} onChange={() => togg(sel, setSel, t.id)} /> {t.nombre}{t.cant > 1 ? ` (x${t.cant})` : ''}</label>
        <span className="pgo-h"><input inputMode="decimal" style={{ width: 80 }} placeholder="horas" aria-label={'Horas de ' + t.nombre} value={hs[t.id] !== undefined ? hs[t.id] : (Number(t.hh) > 0 ? t.hh : '')} onChange={e => setHs({ ...hs, [t.id]: e.target.value })} />
        {!h && <span className="tag">sin horas</span>}
        {sug && <button className="lnk" onClick={() => setHs({ ...hs, [t.id]: String(sug.hh) })}>Sugerir {fHM(sug.hh)} ({sug.fuente === 'familia' ? 'familia' : sug.fuente === 'cotizacion' ? 'cotización, tentativo' : 'promedio'})</button>}</span>
      </div>; })}</div>
    {r.avisos && r.avisos.length > 0 && <div className="aviso-b"><b>Ojo con las dependencias</b>{r.avisos.map((x, i) => <p key={i} className="mut">• {x.nombre} depende de «{x.pred}», que todavía no tiene fecha: no se la espera. Sumala a la lista para que vaya primero.</p>)}</div>}
    {r.noPudo.length > 0 && <div className="aviso-b"><b>No se programan:</b>{r.noPudo.map((x, i) => <p key={i} className="mut">• {x.nombre ? x.nombre + ': ' : ''}{x.motivo}</p>)}</div>}
    {r.plan.length > 0 && <div className="tbl-w"><table className="tbl"><thead><tr><th>Operario</th>{dias.map(d => <th key={d}>{d.slice(8)}/{d.slice(5, 7)}</th>)}</tr></thead>
      <tbody>{opsSel.map(o => <tr key={o.id}><td>{o.nombre}</td>{dias.map(d => <td key={d}>{r.plan.filter(x => x.op === o.id && x.ini.slice(0, 10) <= d && x.fin.slice(0, 10) >= d).map(x => <div key={x.id} className="mut" style={{ fontSize: '.8em' }}>{x.nombre}</div>)}</td>)}</tr>)}</tbody></table></div>}
  </Modal>{cal && <CalOpDlg opIni={opIds[0]} asignados={opIds} onClose={() => setCal(false)} />}</>;
}
function Operarios() {
  const { pm } = useApp(); const verCal = pm.admin || pm.rep || pm.proy; const [prog, setProg] = useState(false);
  const [modo, setModo] = useState(() => { try { return localStorage.getItem(KEY + '-opmodo') || 'dia'; } catch (e) { return 'dia'; } });
  const cambiar = m => { setModo(m); try { localStorage.setItem(KEY + '-opmodo', m); } catch (e) { } };
  const cab = verCal && <><div className="seg opmodos">{[['dia', 'Trabajo del día', 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z'], ['cal', 'Calendario mensual', 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4'], ['hue', 'Buscar huecos', 'M4 12h4M16 12h4M10 7v10M14 7v10']].map(([k, l, d]) => <button key={k} className={modo === k ? 'on' : ''} onClick={() => cambiar(k)}><svg viewBox="0 0 24 24"><path d={d} /></svg>{l}</button>)}</div><button className="btn ok-b" onClick={() => setProg(true)}>Programar operarios</button></>;
  return <>{prog && <ProgramarOpDlg onClose={() => setProg(false)} />}{verCal && modo === 'cal' ? <CalOperarios cab={cab} /> : verCal && modo === 'hue' ? <HuecosVista cab={cab} /> : <Taller cab={cab} />}</>;
}
const TIPOS = ['proy', 'rep', 'pv', 'tl'];
const ABR_EST = { proy: 'Proy.', rep: 'Rep.', pv: 'PV', tl: 'Taller' };
// Cómo quedó cargado un día de un operario: disponible, horas por tipo, sin asignar, de más y si hay que revisarlo
// Las piezas sin finalizar cuentan con lo planificado (lo mismo que muestra la Semana de Producción); las finalizadas, con sus HH reales.
function diaOp(S, CD, op, d, hoy, PD = {}) {
  const dp = E.dispDia(S, op, d), c = CD[op + '|' + d] || { proy: 0, rep: 0, pv: 0, tl: 0, total: 0, glob: 0, items: [] };
  const p = PD[op + '|' + d] || { proy: 0, rep: 0, pv: 0, tl: 0, total: 0, items: [] };
  const fut = d > hoy, sin = fut ? 0 : Math.max(0, dp - c.total - p.total), exc = c.total + p.total - dp;
  const aus = E.ausenciaDe(S, op, d), fer = E.feriadoDe(S, d), finde = !E.isWork(S, d);
  const motivo = aus ? aus.motivo : fer ? fer.nombre : finde && dp <= 0 ? '' : '';
  const alerta = exc > 0.05 ? 'over' : !fut && d < hoy && dp > 0 && sin >= Math.max(0.5, dp * 0.25) ? 'falta' : '';
  return { d, dp, c, p, fut, sin, exc, aus, fer, finde, motivo, alerta };
}
// Con S/V/opFija/mesIni (27/11) se usa dentro del diálogo Planificar: muestra el estado planificado de un operario, sin la barra de operarios
function CalOperarios({ cab, S: S0, V: V0, opFija, mesIni, compacto, opIni, onElegir, soloCal, asignados, tar }) {   // tar (31/12): la tarea que se está ubicando. opIni / onElegir / soloCal (2/12): calendario al asignar un operario (días y horas libres; tocar un día deja elegir el hueco donde empieza)
  const ctx = useApp(); const S = S0 || ctx.S, V = V0 || ctx.V, { ui, pm } = ctx; const hoy = E.today();
  const ops = opsAZ(S).filter(o => o.activo !== false);
  const [oid, setOid] = useState(() => { if (opIni) return opIni; try { return localStorage.getItem(KEY + '-calop') || ''; } catch (e) { return ''; } });
  const [mes, setMes] = useState((mesIni || hoy).slice(0, 7)); const [sel, setSel] = useState(null);
  const btnRef = useRef(null); useEffect(() => { if (sel && onElegir && btnRef.current) btnRef.current.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [sel]);
  const CD = useMemo(() => E.cargaDiaria(S, V, true), [S, V]);
  const PD = useMemo(() => E.planDiaria(S, V), [S, V]);
  const o = opFija ? ops.find(x => x.id === opFija) : (ops.find(x => x.id === oid) || ops[0]);
  const H = useHuecos(S, o ? [o.id] : [], mes + '-01', E.addDays(E.mesSig(mes) + '-01', -1)), edH = !soloCal && !compacto;   // en Planificar y al asignar se ven pero no se llenan
  const elegir = id => { setOid(id); setSel(null); if (onElegir) return; try { localStorage.setItem(KEY + '-calop', id); } catch (e) { } };
  const antes = k => { const [y, m] = k.split('-').map(Number); return m === 1 ? `${y - 1}-12` : `${y}-${E.pad(m - 1)}`; };
  const irMes = k => { setMes(k); setSel(null); };
  const d1 = mes + '-01', dUlt = E.addDays(E.mesSig(mes) + '-01', -1);
  const delMes = []; for (let d = d1; d <= dUlt; d = E.addDays(d, 1)) delMes.push(d);
  // días a revisar de cada operario en el mes (para marcar la tira de nombres)
  const nAlertas = useMemo(() => { const r = {}; ops.forEach(x => { r[x.id] = delMes.filter(d => d <= hoy && diaOp(S, CD, x.id, d, hoy, PD).alerta).length; }); return r; }, [S, CD, PD, mes, hoy]);
  const tira = <div className="ttira">{ops.map(x => <button key={x.id} className={'tq' + (o && x.id === o.id ? ' on' : '')} onClick={() => elegir(x.id)} title={nAlertas[x.id] ? `${nAlertas[x.id]} ${nAlertas[x.id] === 1 ? 'día' : 'días'} para revisar este mes` : 'Sin días para revisar este mes'}>
    <Av o={x} i={S.operarios.indexOf(x)} /><b>{x.nombre}</b>{nAlertas[x.id] > 0 && <span className="oc-cnt">{nAlertas[x.id]}</span>}</button>)}</div>;
  if (!o) return <div className="view">{cab}<Vacio ic="gente" t="Todavía no hay operarios activos">Se agregan en Configuración.</Vacio></div>;
  const dias = delMes.map(d => diaOp(S, CD, o.id, d, hoy, PD));
  const lun = E.dow(d1) === 0 ? 6 : E.dow(d1) - 1;   // casillas vacías antes del día 1 (la semana arranca el lunes)
  const tot = dias.reduce((a, x) => { TIPOS.forEach(k => { a[k] += x.c[k]; }); a.total += x.c.total; a.glob += x.c.glob; a.disp += x.dp; a.plan += x.p.total; if (!x.fut) { a.dispH += x.dp; a.sin += x.sin; } if (x.exc > 0.05) a.exc += x.exc; if (x.alerta) a.rev++; return a; }, { proy: 0, rep: 0, pv: 0, tl: 0, total: 0, glob: 0, disp: 0, dispH: 0, sin: 0, exc: 0, rev: 0, plan: 0 });
  const asigs = (S.asignaciones || []).filter(a => a.opId === o.id && a.desde <= dUlt && (a.hasta || a.desde) >= d1).sort((a, b) => a.desde < b.desde ? -1 : 1);
  const xs = sel && dias.find(x => x.d === sel);
  const nuevaAsig = () => ui.modal({ k: 'asig', opId: o.id, desde: sel || (d1 <= hoy ? d1 : hoy), hasta: sel || (dUlt < hoy ? dUlt : hoy) });
  const celda = x => { const ancho = Math.max(x.dp, x.c.total + x.p.total, 0.0001), vac = x.dp <= 0 && x.c.total <= 0 && x.p.total <= 0; const par = !x.aus && !x.finde ? ausParcial(S, o.id, x.d) : null, sp = supDia(V, o.id, x.d), hs = H[o.id + '|' + x.d] || [];
    return <button key={x.d} className={'oc-d' + (x.alerta ? ' ' + x.alerta : '') + (x.fut ? ' fut' : '') + (vac ? ' vac' : '') + (x.d === hoy ? ' hoy' : '') + (x.d === sel ? ' sel' : '') + (x.c.glob > 0 ? ' glob' : '') + (x.aus && E.colorAus(S, x.aus.motivo) ? ' aus-c' : '') + (sp ? ' sup' : '')} style={E.ausStyle(S, x.aus)} onClick={() => setSel(x.d === sel ? null : x.d)}
      aria-label={`${E.fDia(x.d)}: ${fN(x.c.total)} h cargadas${x.p.total > 0.05 ? ` y ${fN(x.p.total)} h planificadas` : ''} de ${fN(x.dp)} disponibles${sp ? `, ${sp.size} tareas superpuestas` : ''}${hs.length ? `, sin asignar ${hs.map(hueHora).join(' y ')}` : ''}`}>
      <span className="oc-h"><b>{Number(x.d.slice(8))}</b><span className="oc-dn">{E.fDia(x.d).slice(0, 3)}</span>{x.dp > 0 && <small>{fN(x.dp)} h</small>}</span>
      {((x.aus && x.aus.auto) || (!x.aus && x.fer)) && <small className="oc-mot">{x.aus ? x.aus.motivo : x.fer.nombre}</small>}
      {!x.aus && redDe(S, x.d) && <small className="oc-mot" title={redDe(S, x.d).nombre}>½ {E.txtRed(redDe(S, x.d))}</small>}
      {((x.aus && !x.aus.auto) || par) && <span className="oc-l"><span style={AUS_BOX} title={par ? `${par.txt} (${fN(par.h)} h fuera)` : `Ausente todo el día: ${x.aus.motivo}`}><i style={{ background: 'var(--bad)' }} />{par ? par.txt : x.aus.motivo}<b style={{ color: 'var(--bad)' }}>{par ? fN(par.h) : 'día'}</b></span></span>}
      {!vac && <span className="oc-bar" title={`${fN(x.c.total)} h cargadas de ${fN(x.dp)} disponibles`}>{TIPOS.map(k => x.c[k] > 0 && <i key={k} style={{ width: x.c[k] / ancho * 100 + '%', background: COL_EST[k] }} />)}{TIPOS.map(k => x.p[k] > 0 && <i key={'p' + k} className="oc-pl" style={{ width: x.p[k] / ancho * 100 + '%', '--c': COL_EST[k] }} />)}{x.sin > 0 && <i className="oc-sin" style={{ width: x.sin / ancho * 100 + '%' }} />}</span>}
      {!vac && <span className="oc-l">{TIPOS.map(k => x.c[k] > 0.05 && <span key={k}><i style={{ background: COL_EST[k] }} />{ABR_EST[k]} <b>{fN(x.c[k])}</b></span>)}
        {TIPOS.map(k => x.p[k] > 0.05 && <span key={'p' + k} className="pl"><i className="oc-pl" style={{ '--c': COL_EST[k] }} />{ABR_EST[k]} plan. <b>{fN(x.p[k])}</b></span>)}
        {x.sin > 0.05 && <span className="sin"><i />Sin asig. <b>{fN(x.sin)}</b></span>}</span>}
      {hs.length > 0 && <span className="hfs">{hs.slice(0, 3).map(z => <span key={z.ini} className={'hf ' + (z.fut ? 'fut' : 'pas')} title={hueTit(z)}><span>{hueHora(z)}</span><i>{fN(z.h)} h</i></span>)}{hs.length > 3 && <small className="mut">y {hs.length - 3} más</small>}</span>}
      {onElegir && !vac && !x.aus && x.dp > 0 && x.d >= hoy && (() => { const lib = Math.max(0, x.dp - x.c.total - x.p.total); return <span className="oc-l"><span style={{ color: lib > 0.05 ? 'var(--ok)' : 'var(--bad)' }}>{lib > 0.05 ? 'Libre' : 'Completo'} {lib > 0.05 && <b>{fN(lib)} h</b>}</span></span>; })()}
      {sp && <small className="sup-m">⚠ {sp.size}<span className="sup-l"> superpuestas</span></small>}
      {x.exc > 0.05 && <small className="oc-exc">+{fN(x.exc)} h de más</small>}
    </button>; };
  return <div className="view oc-view">{cab}{!compacto && tira}
    <section><div className="sec-h"><div className="row"><Av o={o} i={S.operarios.indexOf(o)} /><h2>{o.nombre}</h2></div>
      <div className="row"><button className="btn sm" onClick={() => irMes(antes(mes))} aria-label="Mes anterior">‹</button><input type="month" value={mes} onChange={e => e.target.value && irMes(e.target.value)} aria-label="Mes" /><button className="btn sm" onClick={() => irMes(E.mesSig(mes))} aria-label="Mes siguiente">›</button>{mes !== hoy.slice(0, 7) && <button className="btn sm" onClick={() => irMes(hoy.slice(0, 7))}>Este mes</button>}
        {pm.admin && !soloCal && <button className="btn pri-b" onClick={nuevaAsig} title="Asignar horas a mano a un destino (viajes, vacaciones, datos sin cargar)">+ Carga global</button>}</div></div>
      {!soloCal && <>
      <div className="kpis oc-kpis">
        <div className="kpi"><span>Disponible</span><b>{fN(tot.disp)} h</b><em>{fN(tot.dispH)} h hasta hoy</em></div>
        {TIPOS.map(k => <div key={k} className="kpi"><span><i className="est-dot" style={{ background: COL_EST[k] }} />{NOM_EST[k]}</span><b>{fN(tot[k])} h</b><em>{pcE(tot.dispH > 0 ? tot[k] / tot.dispH * 100 : null)} de lo disponible</em></div>)}
        {tot.plan > 0.05 && <div className="kpi"><span><i className="est-dot oc-pl" style={{ '--c': 'var(--accent)' }} />Planificado</span><b>{fN(tot.plan)} h</b><em>piezas sin finalizar · {pcE(tot.disp > 0 ? tot.plan / tot.disp * 100 : null)} del mes</em></div>}
        <div className={'kpi' + (tot.sin > 0.05 ? ' warn' : '')}><span><i className="est-dot oc-sin" />Sin asignar</span><b>{fN(tot.sin)} h</b><em>hasta hoy{tot.exc > 0.05 ? ` · ${fN(tot.exc)} h cargadas de más` : ''}</em></div>
      </div>
      </>}
      {onElegir && !xs && <LugaresDia key={o.id} S={S} o={o} d={null} asignados={asignados} tar={tar} onElegir={onElegir} />}
      <p className="mut oc-ley"><span className="oc-k over" /> cargó más de lo disponible · <span className="oc-k falta" /> quedó un cuarto o más sin asignar · <span className="oc-k glob" /> incluye carga global · <i className="oc-k oc-pl" style={{ '--c': 'var(--accent)' }} /> planificado (sin finalizar) · <span className="oc-k supk" /> ⚠ tareas superpuestas · <i className="lg hfk pas" /> franja que faltó cargar · <i className="lg hfk fut" /> franja libre · {tot.rev ? <b className="c-bad">{tot.rev} {tot.rev === 1 ? 'día para revisar' : 'días para revisar'}</b> : <b className="c-ok">ningún día para revisar</b>}</p>
      <div className="oc-cal">{['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'].map(n => <span key={n} className="oc-dh">{n}</span>)}
        {Array.from({ length: lun }, (_, i) => <span key={'v' + i} className="oc-pad" />)}{dias.map(celda)}</div>
      {xs && onElegir && <div ref={btnRef}>{xs.dp > 0 && !xs.aus ? <LugaresDia S={S} o={o} d={xs.d} asignados={asignados} tar={tar} onElegir={onElegir} />
        : <p className="mut">{o.nombre} no trabaja ese día{xs.aus ? ` (${xs.aus.motivo})` : ''}.</p>}</div>}
      {xs && <DiaOpDet x={xs} o={o} VS={V} hs={H[o.id + '|' + xs.d]} edH={edH} pegar={!compacto && (!soloCal || !!onElegir)} tarId={tar && tar.id} cerrar={() => setSel(null)} />}
      {!soloCal && <p className="mut">Las horas de una pieza se reparten en partes iguales entre los días hábiles que duró y entre sus operarios: en piezas de varios días el reparto diario es aproximado (el total de la pieza es exacto). Una pieza sin finalizar cuenta con sus horas planificadas en los días que ocupa en la Semana de Producción (rayado, «plan.»); al finalizarla pasa a contar con sus HH reales. No entran las tercerizadas ni las finalizadas sin día puntual.</p>}
    </section>
    {!soloCal && <section><div className="sec-h"><h3>Cargas globales de {o.nombre} en el mes <span className="cnt">{asigs.length}</span></h3></div>
      {asigs.length === 0 ? <p className="mut">No hay cargas globales en este mes. Se usan cuando no se cargaron las tareas puntuales (viajes, vacaciones): elegís operario, fechas, destino y horas.</p>
        : <div className="al-l">{asigs.map(a => <div key={a.id} className="al-r"><div className="al-b"><b><i className="est-dot" style={{ background: COL_EST[E.destinoTipo(S, a.destino)] }} />{E.destinoNom(S, a.destino)} · {fN(Number(a.horas) || 0)} h</b><span className="mut">{fD(a.desde)} → {fD(a.hasta || a.desde)}{a.nota ? ' · ' + a.nota : ''}</span></div>
          {pm.admin && <div className="al-a"><button className="btn sm" onClick={() => ui.modal({ k: 'asig', id: a.id })}>Editar</button></div>}</div>)}</div>}</section>}
    </div>;
}
// «Pegar a la anterior» para la tarea que se está planificando, sin elegir día (31/12): dice adónde va antes de tocarlo
function PegarFila({ S, o, ops, solo, tar, onElegir }) {
  const { ui } = useApp(); const pg = useMemo(() => E.pegadoA(S, ops, (tar && tar.turno) || 'normal', tar && tar.id, tar), [S, ops.join(), tar]); if (!pg) return null;
  return <div className="hf-det"><div className="hue-r fut"><div className="hue-c"><span><b>Pegar a la anterior</b> · {fDT(pg.ini)}{ops.length > 1 ? ` (los ${ops.length} operarios)` : ''}</span><small className="mut">{pegTxt(pg)}{Number(tar && tar.hh) > 0 ? '' : ' La tarea no tiene horas cargadas: no se puede saber si entra.'}</small></div>
    <button type="button" className="btn sm pri-b" onClick={() => { onElegir(pg.ini, o.id, solo); ui.toast(pegTxt(pg)); }}>Pegar</button></div></div>;
}
// Dónde empieza la tarea en el día tocado (31/12): un renglón por hueco libre y otro detrás de la última (E.lugaresDia)
function LugaresDia({ S, o, d, asignados, tar, onElegir }) {
  const otros = (asignados || []).filter(x => x !== o.id), pide = otros.length > 0 && !(asignados || []).includes(o.id);
  const [suma, setSuma] = useState(false); const solo = pide && !suma, ops = solo || !otros.length ? [o.id] : [...otros, o.id];
  const { lugares, espera, prox } = useMemo(() => d ? E.lugaresDia(S, ops, (tar && tar.turno) || 'normal', tar && tar.id, tar, d) : { lugares: [] }, [S, ops.join(), tar, d]);   // sin día: solo «Pegar a la anterior»
  const hh = Number(tar && tar.hh) || 0, nom = l => `«${l[0].nombre}»${l.length > 1 ? ` y ${l.length - 1} más` : ''}`;
  const fila = (x, otroDia) => { const mal = x.corre.length || x.pisa.length; return <div key={x.ini} className={'hue-r ' + (mal ? 'pas' : 'fut')}><div className="hue-c">
    <span><b>{otroDia ? fDT(x.ini) : x.ini.slice(11, 16)}</b> · {x.tras ? `detrás de «${x.tras.nombre}»` : x.ini <= E.nowDT() && d === E.today() ? 'desde ahora' : x.ultima ? 'sin nada más ese día' : 'antes de lo que ya tiene cargado'}{x.ultima && x.tras ? ' (la última del día)' : ''}</span>
    <small className="mut">{fHM(x.h)} libres{hh > 0 ? ` · termina el ${fDT(x.fin)}` : ' · la tarea no tiene horas cargadas: no se puede saber si entra'}</small>
    {x.corre.length > 0 && <small className="lug-av">No entra entera: al guardar se corre {nom(x.corre)}</small>}
    {x.pisa.length > 0 && <small className="lug-av">Se superpone con {nom(x.pisa)}, que ya se hizo o está en curso</small>}</div>
    <button type="button" className="btn sm pri-b" onClick={() => onElegir(x.ini, o.id, solo)}>Empieza acá</button></div>; };
  return <div className="lug"><h4 className="oc-st">¿Dónde empieza? {o.nombre}{d ? ' · ' + E.fDia(d) : ''}</h4>
    {pide && <div className="seg"><button type="button" className={!suma ? 'on' : ''} onClick={() => setSuma(false)}>Dársela solo a {o.nombre}</button><button type="button" className={suma ? 'on' : ''} onClick={() => setSuma(true)}>Sumar a {o.nombre}</button></div>}
    <PegarFila S={S} o={o} ops={ops} solo={solo} tar={tar} onElegir={onElegir} />{!d && <small className="mut">O tocá un día del calendario para elegir el hueco.</small>}
    {espera && <p className="note">Espera a piezas anteriores que terminan el {fDT(espera)}: se ofrece desde ahí.</p>}
    {!d ? null : lugares.length > 0 ? <div className="hf-det">{lugares.map(x => fila(x))}</div>
      : <><p className="mut">Ese día no queda lugar.{prox ? ' El próximo hueco donde entra entera:' : ''}</p>{prox && <div className="hf-det">{fila(prox, true)}</div>}</>}
    {d && <small className="mut">Se carga como Inicio de la tarea; después lo podés ajustar.</small>}</div>;
}
// Calendario del operario al asignarlo (2/12): días y horas libres sin salir del editor. onElegir(inicio, operario, solo) es opcional (editor de tarea y Nuevo proceso); tar = la tarea, para buscarle lugar
function CalOpDlg({ opIni, asignados, onElegir, onClose, tar }) {
  const elegir = onElegir && ((ini, op, solo) => { onElegir(ini, op, solo); onClose(); });
  return <Modal title="Calendario de operarios" onClose={onClose} wide arriba>
    <CalOperarios cab={null} opIni={opIni} asignados={asignados} onElegir={elegir} tar={tar} soloCal />
    {!onElegir && <p className="mut">Solo para mirar. Tocá un día para ver sus horas.</p>}
  </Modal>;
}
// Detalle de un día: qué suma esas horas
function DiaOpDet({ x, o, cerrar, VS, hs, edH, pegar = true, tarId }) {   // pegar / tarId (31/12): «Pegar a la anterior» en cada tarea, menos en la que se está editando
  const supL = id => VS && esSup(VS, o.id, x.d, id) ? supTxt(VS, o.id, x.d, id) : '';
  const { S, V, ui, pm } = useApp(); const porIni = (a, b) => String(V.byId[a.t]?.inicio || '9').localeCompare(String(V.byId[b.t]?.inicio || '9')); const s0 = E.schedAt(S, x.d), jor = E.capN(S, o.id, x.d), ext = x.aus ? 0 : E.extraDe(S, o.id, x.d);
  return <div className="calg-det oc-det"><div className="sec-h"><h3>{E.fDia(x.d)} · {o.nombre}</h3><button className="btn sm" onClick={cerrar}>Cerrar</button></div>
    <p className="mut">{x.aus ? `Ausente: ${x.aus.motivo}. ` : ausParcial(S, o.id, x.d) ? `${ausParcial(S, o.id, x.d).txt} (${fN(ausParcial(S, o.id, x.d).h)} h fuera). ` : x.fer ? `Feriado: ${x.fer.nombre}. ` : x.finde && !ext ? 'Fin de semana. ' : ''}{!x.aus && redDe(S, x.d) ? `${redDe(S, x.d).nombre}, de ${E.txtRed(redDe(S, x.d))}. ` : ''}Disponible {fN(x.dp)} h{x.dp > 0 ? ` (jornada ${fN(jor)} h${ext ? ` + ${fN(ext)} h extra` : ''})` : ''} · cargadas {fN(x.c.total)} h{x.p.total > 0.05 ? ` · planificadas ${fN(x.p.total)} h` : ''}{x.fut ? '' : ` · sin asignar ${fN(x.sin)} h`}{x.exc > 0.05 ? ` · ${fN(x.exc)} h de más` : ''}</p>
    {x.alerta === 'over' && <p className="note bad">Se cargaron más horas de las que tenía disponibles. Revisá las horas reales de las piezas de abajo, si las extras están habilitadas ese día, o si una pieza quedó con un inicio o un fin equivocado (una pieza finalizada ocupa todo el tiempo entre su inicio y su fin real).</p>}
    {x.c.solapado > 0.05 && <p className="note">Este día el operario llevó a la vez piezas de dos operaciones que se pueden solapar: se le cuentan {fN(x.c.solapado)} h menos (la operación que más horas llevó cuenta completa). Cada pieza conserva sus horas reales completas.</p>}
    {x.alerta === 'falta' && <p className="note">Quedaron {fN(x.sin)} h sin asignar. Puede faltar cargar una tarea o sus horas reales, o una ausencia.</p>}
    {hs && hs.length > 0 && <><h4 className="oc-st">Franjas sin asignar <span className="cnt">{hs.length}</span></h4><div className="hf-det">{hs.map(z => <div key={z.ini} className={'hue-r ' + (z.fut ? 'fut' : 'pas')}><div className="hue-c"><span><b>{hueHora(z)}</b> · {fHM(z.h)} · {z.fut ? 'libre' : 'faltó cargar'}</span>
      <small className="mut">{[z.antes && 'después de «' + z.antes.nombre + '»', z.despues && 'antes de «' + z.despues.nombre + '»', z.glob > 0 && `ese día ya tiene ${fN(z.glob)} h de carga global`].filter(Boolean).join(' · ') || 'Sin otra tarea al lado'}</small></div>
      {edH && puedeLlenar(pm) && <button className="btn sm pri-b" onClick={() => ui.modal({ k: 'hueco', h: z })}>Llenar</button>}</div>)}</div></>}
    {x.p.items.length > 0 && <><h4 className="oc-st">Planificado <span className="cnt">{x.p.items.length}</span></h4><div className="al-l">{x.p.items.slice().sort(porIni).map(it => { const t = V.byId[it.t]; if (!t) return null;
      return <FichaCal key={'p' + it.t} t={t} sup={supL(t.id)} pegar={pegar && t.id !== tarId}><small className="mut"><i className="est-dot oc-pl" style={{ '--c': COL_EST[it.tipo] }} />{NOM_EST[it.tipo]} · {fN(it.h)} h planificadas este día</small></FichaCal>; })}</div>
      {x.c.items.length > 0 && <h4 className="oc-st">Finalizadas y cargas globales (horas reales)</h4>}</>}
    {x.c.items.length === 0 ? (x.p.items.length ? null : <p className="mut">No hay horas cargadas este día.</p>) : <div className="al-l">{x.c.items.slice().sort(porIni).map((it, i) => { const t = it.t && V.byId[it.t], a = it.a && !it.sal && (S.asignaciones || []).find(z => z.id === it.a), sa = it.sal && (S.ausencias || []).find(z => z.id === it.sal);
      if (t) return <FichaCal key={i} t={t} sup={supL(t.id)}><small className="mut"><i className="est-dot" style={{ background: COL_EST[it.tipo] }} />{NOM_EST[it.tipo]} · {fN(it.h)} h este día{it.hCompleta ? ` (de ${fN(it.hCompleta)} h: corrió a la vez con otra operación)` : ''} · la pieza tiene {fN(it.real)} h reales{it.ventana ? (it.sinFin ? ` seguidas desde su inicio (sin fin real cargado)${it.dias > 1 ? `, en ${it.dias} días` : ''}` : (it.dias > 1 ? `, ocupó ${it.dias} días de su inicio a su fin real` : '')) : (it.dias > 1 ? ` repartidas en ${it.dias} días` : '')}{t.ops.length > 1 ? ` entre ${t.ops.length} operarios` : ''}</small></FichaCal>;
      return <div key={i} className="al-r"><div className="al-b">{a ? <><b><i className="est-dot" style={{ background: COL_EST[it.tipo] }} />Carga global: {E.destinoNom(S, a.destino)}</b><span className="mut">{fN(it.h)} h este día · {fN(Number(a.horas) || 0)} h del {fD(a.desde)} al {fD(a.hasta || a.desde)}{a.nota ? ' · ' + a.nota : ''}</span></> : sa ? <><b><i className="est-dot" style={{ background: COL_EST[it.tipo] }} />Salida a Post Venta: {E.destinoNom(S, sa.destino)}</b><span className="mut">{fN(it.h)} h este día · sale {fD(sa.desde)}{sa.desdeHora ? ' ' + sa.desdeHora : ''} → vuelve {fD(sa.hasta)}{sa.hastaHora ? ' ' + sa.hastaHora : ''}{sa.nota ? ' · ' + sa.nota : ''}</span></> : null}</div>
        <div className="al-a">{sa && pm.admin && <button className="btn sm" onClick={() => ui.modal({ k: 'salida', id: sa.id })}>Editar</button>}{a && pm.admin && <button className="btn sm" onClick={() => ui.modal({ k: 'asig', id: a.id })}>Editar</button>}</div></div>; })}</div>}
  </div>;
}
// Ventana para cargar horas a mano (carga global)
function AsigDlg({ id, opId, desde, hasta, onClose }) {
  const { S, V, up, ui } = useApp(); const prev = id ? (S.asignaciones || []).find(a => a.id === id) : null;
  const [f, setF] = useState(() => prev ? { ...prev, horas: String(prev.horas ?? '') } : { id: E.uid(), opId: opId || '', desde: desde || E.today(), hasta: hasta || desde || E.today(), destino: '', horas: '', nota: '' });
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const rangoOk = f.desde && f.hasta && f.hasta >= f.desde && E.diffDays(f.desde, f.hasta) <= 366;
  // ayuda: horas disponibles y ya cargadas en esas fechas (sin contar esta misma carga)
  const ay = useMemo(() => { if (!f.opId || !rangoOk) return null; const CD = E.cargaDiaria({ ...S, asignaciones: (S.asignaciones || []).filter(a => a.id !== f.id) }, V, true), PD = E.planDiaria(S, V); let disp = 0, carg = 0, libre = 0, dias = 0;
    for (let d = f.desde; d <= f.hasta; d = E.addDays(d, 1)) { const dp = E.dispDia(S, f.opId, d), c = ((CD[f.opId + '|' + d] || {}).total || 0) + ((PD[f.opId + '|' + d] || {}).total || 0); disp += dp; carg += c; libre += Math.max(0, dp - c); if (dp > 0) dias++; }
    return { disp, carg, libre, dias }; }, [S, V, f.opId, f.desde, f.hasta, f.id]);
  const h = Number(String(f.horas).replace(',', '.'));
  const ok = f.opId && f.destino && rangoOk && h > 0;
  const guardar = () => { if (!ok) return; const a = { id: f.id, opId: f.opId, desde: f.desde, hasta: f.hasta, destino: f.destino, horas: Math.round(h * 100) / 100, nota: (f.nota || '').trim() };
    up(s => ({ ...s, asignaciones: prev ? (s.asignaciones || []).map(x => x.id === a.id ? a : x) : [...(s.asignaciones || []), a] })); ui.toast(prev ? 'Carga global actualizada' : `Cargadas ${fN(a.horas)} h a ${opName(S, a.opId)} en ${E.destinoNom(S, a.destino)}`); onClose(); };
  const borrar = () => ui.confirmar({ titulo: '¿Borrar la carga global?', texto: `Se borran las ${fN(Number(prev.horas) || 0)} h de ${opName(S, prev.opId)} en ${E.destinoNom(S, prev.destino)} (${fD(prev.desde)} → ${fD(prev.hasta)}). Podés deshacerlo arriba.`, si: 'Sí, borrar', peligro: true, onSi: () => { up(s => ({ ...s, asignaciones: (s.asignaciones || []).filter(x => x.id !== prev.id) })); ui.toast('Carga global borrada'); onClose(); } });
  const grupo = (cl, tit) => { const l = S.proyectos.filter(p => E.claseP(p) === cl && !p.general).sort((a, b) => (!!a.terminado - !!b.terminado) || a.nombre.localeCompare(b.nombre, 'es')); return l.length ? <optgroup label={tit}>{l.map(p => <option key={p.id} value={'p:' + p.id}>{p.nombre}{p.terminado ? ' (terminado)' : ''}</option>)}</optgroup> : null; };
  return <Modal title={prev ? 'Editar carga global' : 'Carga global de horas'} onClose={onClose} foot={<>{prev && <button className="btn danger" onClick={borrar}>Borrar</button>}<span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!ok} onClick={guardar}>Guardar</button></>}>
    <p className="mut">Para cuando no se cargaron las tareas puntuales (viajes, vacaciones): indicás a qué se dedicó el operario en esas fechas y cuántas horas. Suma en Estadísticas y en el calendario del operario. No crea tareas ni cambia el Gantt ni Tiempos.</p>
    <div className="form">
      <label>Operario<select value={f.opId} onChange={e => set('opId', e.target.value)}><option value="">Elegí…</option>{opsAZ(S).map(x => <option key={x.id} value={x.id}>{x.nombre}{x.activo === false ? ' (inactivo)' : ''}</option>)}</select></label>
      <label>A qué se dedicó<select value={f.destino} onChange={e => set('destino', e.target.value)}><option value="">Elegí…</option>
        <option value="rep">Repuestos (en general)</option>{grupo('proy', 'Proyectos')}
        <option value="pv">Post Venta (en general)</option>{grupo('pv', 'Casos de Post Venta')}
        <option value="tl">Taller (en general)</option>{grupo('tl', 'Trabajos de Taller')}</select></label>
      <label>Desde<input type="date" value={f.desde} onChange={e => set('desde', e.target.value)} /></label>
      <label>Hasta<input type="date" value={f.hasta} min={f.desde} onChange={e => set('hasta', e.target.value)} /></label>
      <label>Horas-hombre del período<input type="text" inputMode="decimal" value={f.horas} onChange={e => set('horas', e.target.value)} placeholder="por ejemplo 40" /></label>
      <label className="g2">Nota (opcional)<input value={f.nota || ''} onChange={e => set('nota', e.target.value)} placeholder="por ejemplo: viaje a Brasil, armado de la escaldadora" /></label>
    </div>
    {!rangoOk && f.desde && f.hasta && <p className="note bad">La fecha «Hasta» tiene que ser igual o posterior a «Desde» (y el rango, de un año como máximo).</p>}
    {ay && <div className="note">En esas fechas {opName(S, f.opId)} tenía <b>{fN(ay.disp)} h disponibles</b> en {ay.dias} {ay.dias === 1 ? 'día' : 'días'}, ya tiene <b>{fN(ay.carg)} h cargadas</b> y le quedan <b>{fN(ay.libre)} h libres</b>.
      {ay.libre > 0.05 && <> <button className="lnk sm" onClick={() => set('horas', String(Math.round(ay.libre * 10) / 10))}>Usar las {fN(ay.libre)} h libres</button></>}
      <span className="hint">Las horas se reparten en partes iguales entre los días con horas disponibles del rango.</span></div>}
    {ay && h > 0 && h > ay.libre + 0.05 && <p className="note bad">Supera las horas libres de esas fechas en {fN(h - ay.libre)} h. Se puede guardar igual, pero esos días van a quedar marcados en rojo en el calendario.</p>}
  </Modal>;
}

// Horas de jornada normal (sin el almuerzo) que una ausencia deja fuera en el día d (null si ese día lo cubre entero o no tiene hora)
const horasFuera = (S, a, d) => {
  if (!E.isWork(S, d)) return 0;
  const s = E.schedAt(S, d), [i, f] = E.tramoAus(a, d); if (i <= s.in && f >= s.out) return null;
  const jv = s.bm > 0 && s.bi > s.in && s.bi + s.bm < s.out ? [[s.in, s.bi], [s.bi + s.bm, s.out]] : [[s.in, s.out - s.bm]];
  return jv.reduce((t, [x, y]) => t + Math.max(0, Math.min(y, f) - Math.max(x, i)), 0) / 60;
};
// Ausencia de parte del día d (retiro antes, salida parcial, llegada tarde) de un operario: { a, h, txt } o null. No cuenta salidas a Post Venta.
const ausParcial = (S, op, d) => { const a = (S.ausencias || []).find(x => x.opId === op && x.desde <= d && d <= x.hasta && !x.destino && (horasFuera(S, x, d) || 0) > 0); if (!a) return null;
  const sale = d === a.desde && a.desdeHora, vuelve = d === a.hasta && a.hastaHora;
  return { a, h: horasFuera(S, a, d), txt: `${a.motivo} · ${sale && vuelve ? sale + ' a ' + vuelve : sale ? 'sale ' + sale : 'llega ' + vuelve}` }; };
const PARC_ST = { outline: '2px dashed var(--aus, var(--warn))', outlineOffset: -2 };   // borde punteado = falta solo unas horas ese día
const AUS_BOX = { border: '1px solid var(--bad)', borderRadius: 4, padding: '1px 4px', color: 'var(--bad)', fontWeight: 600, overflow: 'hidden' };   // ausencia en el calendario mensual: recuadro rojo como las otras actividades
const PARC_TX = { color: 'var(--aus, var(--warn))', fontWeight: 600, fontSize: 12, display: 'block', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' };
// Motivos de las ausencias por horas (se suman a la lista de motivos la primera vez que se usan, si quien guarda es administrador)
const TIPOS_RET = [
  { k: 'antes', l: 'Se retira antes (Leaves early)', motivo: 'Retiro anticipado', color: '#EF9F27' },
  { k: 'parcial', l: 'Sale y vuelve (Leaves and returns)', motivo: 'Salida parcial', color: '#D4537E' },
  { k: 'tarde', l: 'Llega tarde (Arrives late)', motivo: 'Llegada tarde', color: '#BA7517' },
];
const conMotivo = (s, nombre, color) => { const l = E.motivosAus(s), k = nombre.trim().toLowerCase(); return l.some(m => String(m.nombre || '').trim().toLowerCase() === k) ? s : { ...s, motivosAus: [...l, { id: E.uid(), nombre, color }] }; };
// Retiro antes, salida parcial o llegada tarde de un operario en un día: ausencia de un solo día con hora de salida y/o de regreso.
// El motor ya descuenta solo esas horas: sus tareas se corren lo justo y ese rato no suma horas.
function RetiroDlg({ opId, onClose }) {
  const { S, up, ui, pm } = useApp(); const hoy = E.today();
  const [f, setF] = useState(() => ({ tipo: 'antes', opId: opId || '', d: hoy, sale: '', vuelve: '', motivo: '', nota: '' }));
  const [pausa, setPausa] = useState(true);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const tp = TIPOS_RET.find(x => x.k === f.tipo), motivo = f.motivo || tp.motivo;
  const usaSale = f.tipo !== 'tarde', usaVuelve = f.tipo !== 'antes';
  const a = { id: E.uid(), opId: f.opId, desde: f.d, hasta: f.d, motivo, ...(usaSale && f.sale ? { desdeHora: f.sale } : {}), ...(usaVuelve && f.vuelve ? { hastaHora: f.vuelve } : {}), ...(f.nota.trim() ? { nota: f.nota.trim() } : {}) };
  const horasOk = (!usaSale || f.sale) && (!usaVuelve || f.vuelve) && !(usaSale && usaVuelve && f.vuelve <= f.sale);
  const h = f.d && horasOk ? horasFuera(S, a, f.d) : 0;
  const s = f.d ? E.schedAt(S, f.d) : null, jor = s ? `${E.pad(Math.floor(s.in / 60))}:${E.pad(s.in % 60)} a ${E.pad(Math.floor(s.out / 60))}:${E.pad(s.out % 60)}` : '';
  const ok = !!(f.opId && f.d && horasOk && E.isWork(S, f.d) && h !== 0);
  const choca = !!(f.opId && f.d && (S.ausencias || []).some(x => x.opId === f.opId && x.desde <= f.d && f.d <= x.hasta));
  const corte = ok && usaSale ? f.d + 'T' + f.sale : '';
  const enc = ok && usaSale ? E.enCurso(S, [f.opId]) : [], yaSalio = enc.length > 0 && corte <= E.nowDT();
  const guardar = () => { if (!ok) return;
    up(s0 => { let s1 = yaSalio && pausa ? E.pausarEnCurso(s0, [a.opId], null, corte) : s0; if (pm.admin) s1 = conMotivo(s1, motivo, tp.color); return E.setAusencias(s1, [...s1.ausencias, a]); });
    ui.toast(`${opName(S, a.opId)}: ${h === null ? 'todo el día' : fN(h) + ' h'} fuera el ${fD(a.desde)}${yaSalio && pausa ? ' · pausó lo que tenía en curso' : ''}`); onClose(); };
  return <Modal title="Retiro antes o salida parcial" onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!ok} onClick={guardar}>Guardar</button></>}>
    <div className="seg">{TIPOS_RET.map(x => <button key={x.k} className={f.tipo === x.k ? 'on' : ''} onClick={() => set('tipo', x.k)}>{x.l}</button>)}</div>
    <div className="form">
      <label>Operario<select value={f.opId} onChange={e => set('opId', e.target.value)}><option value="">Elegí…</option>{opsAZ(S).filter(o => o.activo !== false || o.id === f.opId).map(x => <option key={x.id} value={x.id}>{nomApe(x)}</option>)}</select></label>
      <label>Día<input type="date" value={f.d} onChange={e => set('d', e.target.value)} /></label>
      {usaSale && <label>Sale a las<input type="time" value={f.sale} onChange={e => set('sale', e.target.value)} /></label>}
      {usaVuelve && <label>{f.tipo === 'tarde' ? 'Llega a las' : 'Vuelve a las'}<input type="time" value={f.vuelve} onChange={e => set('vuelve', e.target.value)} /></label>}
      <label>Motivo<select value={motivo} onChange={e => set('motivo', e.target.value)}>{!E.motivosAus(S).some(m => m.nombre === motivo) && <option value={motivo}>{motivo}</option>}{E.motivosAus(S).map(m => <option key={m.id} value={m.nombre}>{m.nombre}</option>)}</select></label>
      <label>Nota (opcional)<input value={f.nota} onChange={e => set('nota', e.target.value)} placeholder="por ejemplo: turno médico" /></label>
    </div>
    {f.d && !E.isWork(S, f.d) && <p className="note bad">Ese día no es laborable.</p>}
    {usaSale && usaVuelve && f.sale && f.vuelve && f.vuelve <= f.sale && <p className="note bad">La hora de regreso tiene que ser posterior a la de salida.</p>}
    {horasOk && h === 0 && E.isWork(S, f.d) && <p className="note bad">Ese horario queda fuera de la jornada ({jor}): no descuenta nada.</p>}
    {choca && <p className="note bad">Este operario ya tiene otra ausencia ese día. Revisá Configuración → Ausencias.</p>}
    {ok && <div className="note">{opName(S, f.opId)} queda fuera <b>{h === null ? 'toda la jornada' : fN(h) + ' h'}</b> (jornada de {jor}, sin el almuerzo). Ese rato sus tareas no avanzan: se corren lo justo.</div>}
    {yaSalio && <label className="chk"><input type="checkbox" checked={pausa} onChange={e => setPausa(e.target.checked)} /> Pausar a las {f.sale} lo que tenía en curso: {enc.map(t => t.nombre).join(', ')}</label>}
    {ok && f.tipo === 'parcial' && enc.length > 0 && <p className="note">Al volver, retomá su tarea con Retomar (Resume) y la hora de regreso.</p>}
  </Modal>;
}

// Salida de un operario a Post Venta: desde qué día y hora hasta qué día y hora (la hora es opcional: sin hora, días enteros).
// Mientras está afuera sus tareas no avanzan y se corren; el tiempo fuera cuenta como horas suyas cargadas a Post Venta, sin seguimiento fino.
function SalidaDlg({ id, proyId, opId, onClose }) {
  const { S, up, ui } = useApp(); const prev = id ? (S.ausencias || []).find(a => a.id === id) : null; const hoy = E.today();
  const [f, setF] = useState(() => prev ? { ...prev, desdeHora: prev.desdeHora || '', hastaHora: prev.hastaHora || '', nota: prev.nota || '' } : { id: E.uid(), opId: opId || '', destino: proyId ? 'p:' + proyId : 'pv', desde: hoy, desdeHora: '', hasta: hoy, hastaHora: '', nota: '' });
  const [pausa, setPausa] = useState(true);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const horasOk = !(f.desde === f.hasta && f.desdeHora && f.hastaHora && f.hastaHora <= f.desdeHora);
  const rangoOk = !!(f.desde && f.hasta && f.hasta >= f.desde && E.diffDays(f.desde, f.hasta) <= 120 && horasOk);
  const ok = !!(f.opId && f.destino && rangoOk);
  const a = { id: f.id, opId: f.opId, desde: f.desde, hasta: f.hasta, motivo: 'Post Venta', destino: f.destino, ...(f.desdeHora ? { desdeHora: f.desdeHora } : {}), ...(f.hastaHora ? { hastaHora: f.hastaHora } : {}), ...((f.nota || '').trim() ? { nota: f.nota.trim() } : {}) };
  const horas = ok ? E.salidasComoCargas({ ...S, ausencias: [a] }).reduce((t, x) => t + x.horas, 0) : 0;
  const choca = !!(f.opId && rangoOk && (S.ausencias || []).some(x => x.id !== f.id && x.opId === f.opId && x.desde <= f.hasta && f.desde <= x.hasta));
  // lo que el operario tenía corriendo a la hora de salir: se puede pausar ahí (lo hecho queda registrado y lo que falta sigue en la cola)
  const corte = ok ? E.join(f.desde, f.desdeHora ? E.hm(f.desdeHora) : E.schedAt(S, f.desde).in) : '';
  const enc = ok ? E.enCurso(S, [f.opId]) : [], yaSalio = enc.length > 0 && corte <= E.nowDT();
  const guardar = () => { if (!ok) return;
    up(s => { const s1 = yaSalio && pausa ? E.pausarEnCurso(s, [a.opId], null, corte) : s; return E.setAusencias(s1, prev ? s1.ausencias.map(x => x.id === a.id ? a : x) : [...s1.ausencias, a]); });
    ui.toast(`${opName(S, a.opId)}: ${fN(horas)} h a ${E.destinoNom(S, a.destino)}${yaSalio && pausa ? ' · pausó lo que tenía en curso' : ''}`); onClose(); };
  const borrar = () => ui.confirmar({ titulo: '¿Borrar la salida?', texto: `${opName(S, prev.opId)} deja de figurar en Post Venta del ${fD(prev.desde)} al ${fD(prev.hasta)}. Sus tareas vuelven a avanzar esos días. Podés deshacerlo arriba.`, si: 'Sí, borrar', peligro: true, onSi: () => { up(s => E.setAusencias(s, s.ausencias.filter(x => x.id !== prev.id))); ui.toast('Salida borrada'); onClose(); } });
  const casos = S.proyectos.filter(p => E.claseP(p) === 'pv').sort((x, y) => (!!x.terminado - !!y.terminado) || x.nombre.localeCompare(y.nombre, 'es'));
  return <Modal title={prev ? 'Editar salida a Post Venta' : 'Salida de operario a Post Venta'} onClose={onClose} foot={<>{prev && <button className="btn danger" onClick={borrar}>Borrar</button>}<span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!ok} onClick={guardar}>Guardar</button></>}>
    <p className="mut">Mientras el operario está afuera sus tareas no avanzan (se corren) y el tiempo fuera cuenta como horas suyas en Post Venta, sin seguimiento fino. Si no ponés hora, se toman días enteros. Al volver, retomá su tarea con Retomar y la hora de regreso.</p>
    <div className="form">
      <label>Operario<select value={f.opId} onChange={e => set('opId', e.target.value)}><option value="">Elegí…</option>{opsAZ(S).filter(o => o.activo !== false || o.id === f.opId).map(x => <option key={x.id} value={x.id}>{nomApe(x)}</option>)}</select></label>
      <label>Caso de Post Venta<select value={f.destino} onChange={e => set('destino', e.target.value)}><option value="pv">Post Venta (en general)</option>{casos.length > 0 && <optgroup label="Casos">{casos.map(c => <option key={c.id} value={'p:' + c.id}>{c.nombre}{c.terminado ? ' (terminado)' : ''}</option>)}</optgroup>}</select></label>
      <label>Sale el<input type="date" value={f.desde} onChange={e => setF(x => ({ ...x, desde: e.target.value, hasta: e.target.value > x.hasta ? e.target.value : x.hasta }))} /></label>
      <label>Hora de salida (opcional)<input type="time" value={f.desdeHora} onChange={e => set('desdeHora', e.target.value)} /></label>
      <label>Vuelve el<input type="date" value={f.hasta} min={f.desde} onChange={e => set('hasta', e.target.value)} /></label>
      <label>Hora de regreso (opcional)<input type="time" value={f.hastaHora} onChange={e => set('hastaHora', e.target.value)} /></label>
      <label className="g2">Nota (opcional)<input value={f.nota || ''} onChange={e => set('nota', e.target.value)} placeholder="por ejemplo: instalación en la planta del cliente" /></label>
    </div>
    {!rangoOk && f.desde && f.hasta && <p className="note bad">{horasOk ? 'La fecha «Vuelve el» tiene que ser igual o posterior a «Sale el» (y la salida, de 120 días como máximo).' : 'La hora de regreso tiene que ser posterior a la de salida.'}</p>}
    {choca && <p className="note bad">Este operario ya tiene otra ausencia en esas fechas: se pisan. Revisá Configuración → Ausencias.</p>}
    {ok && <div className="note">{opName(S, f.opId)} cuenta <b>{fN(horas)} h</b> en {E.destinoNom(S, f.destino)} (la jornada que está afuera, sin el almuerzo). Esas horas figuran como disponibles y cargadas, así que no aparecen como «sin asignar».</div>}
    {yaSalio && <label className="chk"><input type="checkbox" checked={pausa} onChange={e => setPausa(e.target.checked)} /> Pausar a las {corte.slice(11)} lo que tenía en curso: {enc.map(t => t.nombre).join(', ')}</label>}
    {ok && enc.length > 0 && !yaSalio && <p className="note">Tiene en curso: {enc.map(t => t.nombre).join(', ')}. El cronómetro no cuenta las horas que está afuera; si no vuelve a esa tarea, pausala a mano.</p>}
  </Modal>;
}
// Salidas de operarios de un caso de Post Venta (ausencias con destino a ese caso)
function SalidasPV({ p }) {
  const { S, ui, pm } = useApp();
  const l = (S.ausencias || []).filter(a => a.destino === 'p:' + p.id).slice().sort((x, y) => x.desde < y.desde ? 1 : -1);
  if (!l.length && !pm.admin) return null;
  const fh = (d, h) => fD(d) + (h ? ' ' + h : '');
  return <section className="pvreg"><div className="sec-h"><h2>Salidas de operarios <span className="cnt">{l.length}</span></h2>{pm.admin && <button className="btn sm" onClick={() => ui.modal({ k: 'salida', proyId: p.id })}>+ Salida de operario</button>}</div>
    {l.length === 0 ? <p className="mut">Cuando un operario sale a este caso, cargá la salida: sus tareas esperan y el tiempo fuera cuenta como horas en este caso.</p>
      : <div className="al-l">{l.map(a => { const h = E.salidasComoCargas({ ...S, ausencias: [a] }).reduce((t, x) => t + x.horas, 0);
        return <div key={a.id} className="al-r"><div className="al-b"><b>{opName(S, a.opId)} · {fN(h)} h</b><span className="mut">Sale {fh(a.desde, a.desdeHora)} → vuelve {fh(a.hasta, a.hastaHora)}{a.nota ? ' · ' + a.nota : ''}</span></div>
          {pm.admin && <div className="al-a"><button className="btn sm" onClick={() => ui.modal({ k: 'salida', id: a.id })}>Editar</button></div>}</div>; })}</div>}
  </section>;
}

/* ================= IMPORTADOR ================= */
/* Fecha de una celda (30/12): número de serie de Excel, AAAA-MM-DD o día/mes/año. Devuelve AAAA-MM-DD, '' si está vacía o null si no se entiende. */
const fechaCelda = x => { const v = String(x == null ? '' : x).trim(); if (!v) return ''; let y, m, d;
  if (/^\d{5}([.,]\d+)?$/.test(v)) { const f = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(v.replace(',', '.'))) * 864e5); return f.toISOString().slice(0, 10); }
  let g = v.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(\D|$)/); if (g) [y, m, d] = [g[1], g[2], g[3]].map(Number);
  else { g = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(\D|$)/); if (!g) return null; [d, m, y] = [g[1], g[2], g[3]].map(Number); if (y < 100) y += 2000; }
  const f = new Date(Date.UTC(y, m - 1, d)); return f.getUTCMonth() === m - 1 && f.getUTCDate() === d && y > 1999 && y < 2100 ? f.toISOString().slice(0, 10) : null; };
function Importer({ mode, proyId, onClose }) {
  const { S, V, up, ui, pm } = useApp();
  const campos = mode === 'rep' ? [['orden', 'OV/OC'], ['codigo', 'Código (opcional)'], ['nombre', 'Descripción'], ['cant', 'Cantidad'], ['restan', 'Restan (opcional)'], ['cliente', 'Cliente'], ['venta', 'Fecha de venta (opcional)']] : [['n', 'N° (1, 1.1, 1.2…)'], ['codigo', 'Código'], ['cant', 'Cantidad'], ['nombre', 'Descripción (opcional)']];
  const { stock } = useApp(); const [fichasH, setFichasH] = useState(null); const [conFichas, setConFichas] = useState(true);   // hoja Fichas del mismo archivo (la arma la skill de importación)
  const [rows, setRows] = useState(null); const [fecha, setFecha] = useState(E.today()); const [head, setHead] = useState(true); const [map, setMap] = useState({}); const [txt, setTxt] = useState('');
  /* Elegir qué filas nuevas se importan (04/12): quit = filas (índice en data) que se destildaron; noDesp = Post Venta: filas que no se despachan.
     Los índices dependen de la fila de títulos y de la planilla, así que se reinician al cambiar cualquiera de las dos. */
  const [quit, setQuit] = useState(() => new Set()); const [noDesp, setNoDesp] = useState(() => new Set());
  const pvImp = mode !== 'rep' && !!(S.proyectos.find(p => p.id === proyId) || {}).pv;   // el árbol se importa a un caso de Post Venta
  const cargar = rs => { setQuit(new Set()); setNoDesp(new Set()); rs = rs.filter(r => r && r.some(c => String(c == null ? '' : c).trim() !== '')); if (!rs.length) { ui.toast('La planilla está vacía'); return; }
    const h = rs[0].map(c => String(c == null ? '' : c).toLowerCase()); const m = {};
    const pista = { orden: ['ov', 'oc', 'orden'], nombre: ['prod', 'desc', 'nombre'], cant: ['cant'], restan: ['rest', 'pend', 'falt'], cliente: ['client'], venta: ['venta'], codigo: ['cod', 'cód'], n: ['n°', 'nº', 'nro', 'item', 'ítem', 'n'] };
    campos.forEach(([k], i) => { const j = h.findIndex(c => pista[k].some(p => k === 'n' && p === 'n' ? c.trim() === 'n' : c.includes(p) || (k === 'venta' && c.trim() === 'fecha'))); m[k] = j >= 0 ? j : (i < rs[0].length && !k.match(/codigo|restan|venta/) ? i : ''); });
    setRows(rs); setMap(m); };
  const file = e => { const f = e.target.files[0]; if (!f) return; if (!window.XLSX) { ui.toast('No se pudo cargar el lector de Excel. Probá pegando las celdas.'); return; }
    const fr = new FileReader(); fr.onload = () => { try { const wb = window.XLSX.read(fr.result, { type: 'array' }); const hf = mode !== 'rep' && wb.SheetNames.find(n => n.trim().toLowerCase() === 'fichas'); setFichasH(hf ? window.XLSX.utils.sheet_to_json(wb.Sheets[hf], { defval: '' }) : null); cargar(window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' })); } catch (err) { ui.toast('No se pudo leer el archivo. Tiene que ser .xlsx, .xls o .csv'); } }; fr.readAsArrayBuffer(f); };
  const cols = rows ? Array.from({ length: Math.max(...rows.map(r => r.length)) }, (_, i) => i) : [];
  const data = rows ? rows.slice(head ? 1 : 0) : [];
  const val = (r, k) => map[k] === '' || map[k] == null ? '' : String(r[map[k]] == null ? '' : r[map[k]]).trim();
  /* Filas ya cargadas: repuestos = misma OV/OC + misma pieza; árbol = misma pieza en la misma ruta (todos sus ancestros: equipo › sección › pieza) en este proyecto.
     Antes se comparaba solo con el padre inmediato: como "Mecanizado", "Soldado" y "Corte Manual" se llaman igual en cada equipo, una pieza repetida en varios equipos
     se salteaba como "ya cargada" o "repetida" y quedaba sin cargar (08/12). Ahora la ruta completa las distingue.
     No distingue mayúsculas, espacios, el prefijo "------ " ni el "(parte N)" de las tareas frenadas. */
  const [saltar, setSaltar] = useState(true);
  const limpia = s => String(s || '').replace(/^-+\s*/, '').replace(/\s*\(parte \d+\)\s*$/i, '').toLowerCase().replace(/\s+/g, ' ').trim();
  /* 30/12: en repuestos la pieza se reconoce por su código (o el nombre sin signos): si cambiaba la descripción de la planilla se cargaba de nuevo. */
  const clave = (ctx, nombre) => mode === 'rep' ? E.claveOrden(ctx) + '|' + E.clavePieza(limpia(nombre)) : limpia(ctx) + '|' + limpia(nombre);
  /* Ruta del árbol: nombres de todos los ancestros, del primer nivel hasta el padre inmediato ("equipo > sección"). */
  const rutaDe = (t, porId) => { const o = []; for (let p = porId.get(t.parentId), g = 0; p && g < 30; p = porId.get(p.parentId), g++) o.unshift(limpia(p.nombre)); return o.join(' > '); };
  /* La misma ruta sin los grupos armados a mano en el Gantt («＋ Grupo», agrupa), que no vienen en la LDM (16/12): una pieza movida a un grupo sigue contando como cargada.
     Las secciones (Mecanizado, Soldado, Corte Manual) también son «solo grupo» desde el 30/12, pero sí vienen en la LDM: quedan en la ruta. */
  const rutaSinG = (t, porId) => { const o = []; for (let p = porId.get(t.parentId), g = 0; p && g < 30; p = porId.get(p.parentId), g++) if (!p.agrupa || E.esSeccion(p.nombre)) o.unshift(limpia(p.nombre)); return o.join(' > '); };
  const nomFila = r => [val(r, 'codigo'), val(r, 'nombre')].filter(Boolean).join(' ');
  const yaEstan = useMemo(() => { const porId = new Map(S.tareas.map(t => [t.id, t])); const m = new Map();
    S.tareas.forEach(t => { if (mode === 'rep' ? t.tipo !== 'rep' || !limpia(t.orden) : t.tipo !== 'proy' || t.proyId !== proyId) return;
      const ctx = mode === 'rep' ? t.orden : rutaDe(t, porId); const k = clave(ctx, t.nombre); if (!m.has(k)) m.set(k, t.id);
      if (mode !== 'rep') { const k2 = clave(rutaSinG(t, porId), t.nombre); if (!m.has(k2)) m.set(k2, t.id); } });
    return m; }, [S.tareas, mode, proyId]);
  const ctxFila = (r, nomPorN) => { if (mode === 'rep') return val(r, 'orden'); const p = val(r, 'n').split('.'), o = []; for (let k = 1; k < p.length; k++) o.push(limpia(nomPorN[p.slice(0, k).join('.')] || '')); return o.join(' > '); };
  const repe = (() => { const nomPorN = {}; if (mode !== 'rep') data.forEach(r => { const n = val(r, 'n'); if (n) nomPorN[n] = nomFila(r); });
    const vis = new Set(); return data.map(r => { if (!limpia(nomFila(r)) || (mode === 'rep' && !val(r, 'orden'))) return '';
      const k = clave(ctxFila(r, nomPorN), nomFila(r)); const e = yaEstan.has(k) ? 'cargada' : vis.has(k) ? 'doble' : ''; vis.add(k); return e; }); })();
  const cuenta = { nueva: data.filter((r, i) => nomFila(r) && !repe[i] && !(mode === 'rep' && map.restan !== '' && map.restan != null && val(r, 'restan') !== '' && Number(val(r, 'restan').replace(',', '.')) === 0)).length, cargada: repe.filter(e => e === 'cargada').length, doble: repe.filter(e => e === 'doble').length };
  /* Restan (25/11): columna opcional con lo que falta fabricar. Filas nuevas con Restan 0 no se importan (no queda nada por hacer).
     Las ya cargadas sin finalizar actualizan Cant. y Restan (con la regla de entregas parciales); si restan 0 pasan a finalizada. */
  const conR = mode === 'rep' && map.restan !== '' && map.restan != null;
  const restF = r => { if (!conR) return null; const x = val(r, 'restan'); if (x === '') return null; const n = Number(x.replace(',', '.')); return isFinite(n) ? Math.max(0, n) : null; };
  const cantF = r => Number(String(val(r, 'cant')).replace(',', '.')) || 1;
  const cero = (r, i) => !repe[i] && restF(r) === 0;
  const elegible = (r, i) => !!nomFila(r) && !(saltar && repe[i]) && !cero(r, i);   // filas que se pueden importar (las que se muestran con casilla)
  const entra = (r, i) => elegible(r, i) && !quit.has(i);                         // las que realmente se importan (tildadas)
  const padres = (() => { const s = new Set(); if (mode !== 'rep') data.forEach(r => { const n = val(r, 'n'); for (let k = n.lastIndexOf('.'); k > 0; k = n.lastIndexOf('.', k - 1)) s.add(n.slice(0, k)); }); return s; })();   // N° que tienen hijas
  const secF = r => mode !== 'rep' && val(r, 'n').includes('.') && padres.has(val(r, 'n')) && !val(r, 'codigo') && E.esSeccion(nomFila(r));   // 30/12: sección de la LDM (Mecanizado, Soldado, Corte Manual): se carga como «solo grupo»
  const esHoja = r => mode === 'rep' || !padres.has(val(r, 'n'));   // solo las piezas sin hijas se despachan (el registro de envíos no lista ensamblajes)
  /* Tildar o destildar una fila; en el árbol, las piezas hijas siguen a su padre (se puede volver a tildar una hija sola). */
  const tog = i => setQuit(prev => { const n = new Set(prev), marcar = n.has(i), g = [i], k = mode !== 'rep' ? val(data[i], 'n') : '';
    if (k) data.forEach((r2, j) => { if (j !== i && val(r2, 'n').startsWith(k + '.') && elegible(r2, j)) g.push(j); });
    g.forEach(j => marcar ? n.delete(j) : n.add(j)); return n; });
  const [actR, setActR] = useState(true);
  const cambiosR = useMemo(() => { if (!conR || !rows) return [];
    const pend = new Map(); S.tareas.forEach(t => { if (t.tipo !== 'rep' || !limpia(t.orden) || t.entParcial || !V.D[t.id] || V.D[t.id].parent || t.estado === 'terminada') return; const k = clave(t.orden, t.nombre); if (!pend.has(k)) pend.set(k, t); });
    const vis = new Set(), out = [];
    data.forEach(r => { if (!val(r, 'orden') || !nomFila(r)) return; const k = clave(val(r, 'orden'), nomFila(r)), t = pend.get(k); if (!t || vis.has(k)) return; vis.add(k);
      const rN = restF(r), c = map.cant === '' || map.cant == null ? Number(t.cant) || 0 : cantF(r), rq = rN == null || rN >= c ? c : rN;
      if (c !== (Number(t.cant) || 0) || rq !== E.restanDe(t)) out.push({ id: t.id, orden: t.orden, nombre: t.nombre, cant0: Number(t.cant) || 0, rest0: E.restanDe(t), cant: c, restan: rN == null ? null : rN }); });
    return out; }, [conR, rows, head, map, S.tareas, V]);
  const nCR = actR ? cambiosR.length : 0;
  /* Fecha de venta (30/12): columna opcional. También completa o corrige la de los repuestos ya cargados (incluso finalizados); una celda vacía o que no se entiende no toca nada. */
  const conV = mode === 'rep' && map.venta !== '' && map.venta != null;
  const ventaF = r => conV ? fechaCelda(val(r, 'venta')) : '';
  const malasV = conV ? data.filter(r => nomFila(r) && ventaF(r) === null).length : 0;
  const [actV, setActV] = useState(true);
  const cambiosV = useMemo(() => { if (!conV || !rows) return [];
    const m = new Map(); data.forEach(r => { const v = ventaF(r); if (!v || !val(r, 'orden') || !nomFila(r)) return; const k = clave(val(r, 'orden'), nomFila(r)); if (!m.has(k)) m.set(k, v); });
    return S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && limpia(t.orden)).map(t => ({ id: t.id, orden: t.orden, nombre: t.nombre, v0: t.fechaVenta || '', v: m.get(clave(t.orden, t.nombre)) })).filter(x => x.v && x.v !== x.v0); }, [conV, rows, head, map, S.tareas]);
  const nCV = actV ? cambiosV.length : 0;
  const aplicarCV = st => { if (!nCV) return st; const m = new Map(cambiosV.map(x => [x.id, x.v])); return { ...st, tareas: st.tareas.map(t => m.has(t.id) ? { ...t, fechaVenta: m.get(t.id) } : t) }; };
  const aplicarCR = st => !nCR ? st : cambiosR.reduce((a, x) => { if (!a.tareas.some(y => y.id === x.id)) return a; const r = E.ponerRestan(a, x.id, x.restan, { cant: x.cant }).S; return x.restan === 0 ? finRestan(r, x.id) : r; }, st);
  const aImportar = data.filter(entra).length;
  /* Repuestos que están en la app sin finalizar pero no en la planilla (24/11). La planilla trae todos los pendientes de entrega
     y los finalizados se sacan de ella: puede que ya se entregaran, que se cancelaran o que cambiara la OV/OC o la descripción.
     Solo se avisa; no se toca nada salvo lo que se elija para cada uno (dejar, pasar a finalizada sin día puntual o borrar). */
  const [accF, setAccF] = useState({});
  const faltan = useMemo(() => { if (mode !== 'rep' || !rows) return [];
    const enPlanilla = new Set(data.filter(r => val(r, 'orden') && nomFila(r)).map(r => clave(val(r, 'orden'), nomFila(r)))); if (!enPlanilla.size) return [];
    return S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && limpia(t.orden) && V.D[t.id] && V.D[t.id].estado !== 'terminada' && !enPlanilla.has(clave(t.orden, t.nombre)))
      .sort((a, b) => String(a.orden).localeCompare(String(b.orden), 'es', { numeric: true }) || String(a.nombre).localeCompare(String(b.nombre), 'es')); }, [mode, rows, head, map, S.tareas, V]);
  const ovNuevas = new Set(mode === 'rep' ? data.filter((r, i) => nomFila(r) && !repe[i] && val(r, 'orden')).map(r => limpia(val(r, 'orden'))) : []);   // misma OV/OC que una fila nueva: quizá cambió la descripción
  const nFin = faltan.filter(t => accF[t.id] === 'fin').length, nBor = faltan.filter(t => accF[t.id] === 'borrar').length, nAcc = nFin + nBor;
  const todas = a => setAccF(a === 'dejar' ? {} : Object.fromEntries(faltan.map(t => [t.id, a])));
  const aplicarFaltan = st => faltan.reduce((s, t) => { const a = accF[t.id]; if (!a || a === 'dejar' || !s.tareas.some(x => x.id === t.id)) return s;
    if (a === 'borrar') return E.delTask(s, t.id);
    // finalizar: la pieza (o, si tiene partes, cada parte sin finalizar) como "finalizada sin día puntual", con las horas que llevaba
    return [t.id, ...E.descendants(s, t.id)].filter(id => !s.tareas.some(x => x.parentId === id)).reduce((a2, id) => { const x = a2.tareas.find(y => y.id === id); return x && x.estado !== 'terminada' ? E.setEstado(a2, id, 'sinfecha') : a2; }, s); }, st);
  /* Piezas obsoletas del árbol (16/12): están en el proyecto pero no en la LDM (rediseños). Se compara con TODO el proyecto.
     No cuentan los grupos armados a mano (agrupa) ni las partes de piezas partidas, que siguen a su pieza. Se lista solo la de más arriba:
     si desapareció un ensamblaje entero figura él solo y sus hijas van con él. Todo arranca en «Dejar»; nada cambia sin elegirlo.
     «Cerrar sin fabricar» = cerrarAbiertas sobre las piezas hoja abiertas (sin horas reales quedan con sinHacer: no se costean). */
  const [accO, setAccO] = useState({});
  const obsoletas = useMemo(() => { if (mode === 'rep' || !rows) return [];
    const nomPorN = {}; data.forEach(r => { const n = val(r, 'n'); if (n) nomPorN[n] = nomFila(r); });
    const enPlanilla = new Set(data.filter(r => nomFila(r)).map(r => clave(ctxFila(r, nomPorN), nomFila(r)))); if (!enPlanilla.size) return [];
    const porId = new Map(S.tareas.map(t => [t.id, t])), hijas = new Map(); S.tareas.forEach(t => { if (t.parentId) hijas.set(t.parentId, (hijas.get(t.parentId) || 0) + 1); });
    const propias = S.tareas.filter(t => t.tipo === 'proy' && t.proyId === proyId && !t.parte && (!t.agrupa || E.esSeccion(t.nombre)));
    const falta = new Set(propias.filter(t => !enPlanilla.has(clave(rutaDe(t, porId), t.nombre)) && !enPlanilla.has(clave(rutaSinG(t, porId), t.nombre))).map(t => t.id));
    const arriba = t => { for (let p = porId.get(t.parentId), g = 0; p && g < 30; p = porId.get(p.parentId), g++) if (falta.has(p.id)) return false; return true; };
    return propias.filter(t => falta.has(t.id) && arriba(t)).map(t => { const ds = E.descendants(S, t.id), hojas = [t.id, ...ds].filter(id => !hijas.get(id));
      const abiertas = hojas.filter(id => V.D[id] && V.D[id].estado !== 'terminada');
      const hh = Math.round(hojas.reduce((a, id) => { const x = porId.get(id); return a + Math.max(Number(x.hhReal) || 0, E.llevado(S, x) || 0); }, 0) * 100) / 100;
      const ruta = []; for (let p = porId.get(t.parentId), g = 0; p && g < 30; p = porId.get(p.parentId), g++) if (!p.agrupa || E.esSeccion(p.nombre)) ruta.unshift(String(p.nombre || '').replace(/^-+\s*/, ''));
      if (hojas.every(id => (porId.get(id) || {}).sinHacer)) return null;   // ya se cerró sin fabricar: no vuelve a aparecer en cada importación
      return { t, ruta, nHijas: ds.filter(id => !(porId.get(id) || {}).parte).length, abiertas, hh, hecha: hh > 0 || abiertas.length < hojas.length }; }).filter(Boolean)
      .sort((a, b) => (a.hecha - b.hecha) || a.ruta.join(' ').localeCompare(b.ruta.join(' '), 'es', { numeric: true }) || String(a.t.nombre).localeCompare(String(b.t.nombre), 'es', { numeric: true })); }, [mode, rows, head, map, S.tareas, V, proyId]);
  const nOCer = obsoletas.filter(o => accO[o.t.id] === 'cerrar' && o.abiertas.length).length, nOBor = obsoletas.filter(o => accO[o.t.id] === 'borrar').length, nObs = nOCer + nOBor;
  const todasO = a => setAccO(a === 'dejar' ? {} : Object.fromEntries(obsoletas.filter(o => a === 'borrar' ? !o.hecha : o.abiertas.length && !o.hecha).map(o => [o.t.id, a])));   // «Todas» no toca las ya empezadas o hechas: esas se eligen una por una
  const aplicarObs = st => obsoletas.reduce((s, o) => { const a = accO[o.t.id]; if (!a || a === 'dejar' || !s.tareas.some(x => x.id === o.t.id)) return s;
    return a === 'borrar' ? E.delTask(s, o.t.id) : E.cerrarAbiertas(s, o.abiertas).S; }, st);
  const txO = (nOCer ? ` · ${nOCer} ${nOCer === 1 ? 'obsoleta cerrada' : 'obsoletas cerradas'}` : '') + (nOBor ? ` · ${nOBor} ${nOBor === 1 ? 'obsoleta borrada' : 'obsoletas borradas'}` : '');
  const txA = (nFin ? ` · ${nFin} ${nFin === 1 ? 'finalizada' : 'finalizadas'}` : '') + (nBor ? ` · ${nBor} ${nBor === 1 ? 'borrada' : 'borradas'}` : '') + txO;
  const RF = useMemo(() => fichasH ? leerFichas(S, fichasH, stock && stock.items) : null, [fichasH, S.fichas, stock]), nF = RF && conFichas ? RF.ok.length : 0;
  const ponFichas = st => nF ? RF.ok.reduce((a, x) => conFicha(a, x.k, x.patch), st) : st;
  const importar = () => {
    let nuevos;
    if (mode === 'rep') nuevos = data.filter(entra).map(r => { const c = Number(val(r, 'cant')) || 1, rN = restF(r); return { ...E.blankTask('rep'), orden: val(r, 'orden'), nombre: nomFila(r), cant: c, restan: rN != null && rN < c ? rN : null, cliente: val(r, 'cliente'), fechaVenta: ventaF(r) || '', creada: fecha || E.today() }; }).filter(t => t.nombre);
    else { const ids = {}, nomPorN = {}; data.forEach(r => { const n = val(r, 'n'); if (n) nomPorN[n] = nomFila(r); });
      const porClave = new Map(yaEstan);
      nuevos = data.map((r, i) => { const n = val(r, 'n'), k = clave(ctxFila(r, nomPorN), nomFila(r));
        if (saltar && repe[i]) { const ya = porClave.get(k); if (n && ya) ids[n] = ya; return null; } /* las hijas nuevas se cuelgan de la pieza que ya estaba */
        if (quit.has(i)) return null;   /* destildada: no se carga (y sus hijas, que se destildan con ella, tampoco) */
        const t = { ...E.blankTask('proy', proyId, pvImp), nombre: nomFila(r), cant: Number(val(r, 'cant')) || 1, _n: n, ...(secF(r) ? { agrupa: true } : {}), ...(pvImp ? { despachar: esHoja(r) ? !noDesp.has(i) : true } : {}) }; if (n) ids[n] = t.id; if (!porClave.has(k)) porClave.set(k, t.id); return t; }).filter(t => t && t.nombre);
      nuevos = nuevos.map(({ _n, ...t }) => { const i = _n.lastIndexOf('.'); return { ...t, parentId: i > 0 && ids[_n.slice(0, i)] ? ids[_n.slice(0, i)] : null }; }); }
    nuevos = nuevos.map(t => t.agrupa ? t : ({ ...t, ...E.autoCompletar(S, t, true) }));
    const txF = (nF ? ` · fichas de material: ${nF} ${nF === 1 ? 'pieza' : 'piezas'}` : '') + (nCR ? ` · ${nCR} con Cant./Restan ${nCR === 1 ? 'actualizado' : 'actualizados'}` : '') + (nCV ? ` · fecha de venta cargada en ${nCV} ${nCV === 1 ? 'repuesto' : 'repuestos'}` : '');
    if (!nuevos.length) { if (nF || nAcc || nCR || nCV || nObs) { up(s => aplicarObs(aplicarCR(aplicarFaltan(aplicarCV(ponFichas(s)))))); ui.toast((mode === 'rep' ? 'No había filas nuevas' : 'El árbol ya estaba cargado: no se repitió nada') + txF + txA); onClose(); return; }
      ui.toast(saltar && cuenta.cargada ? 'Todas las filas ya estaban cargadas. No hay nada nuevo.' : 'No encontré filas para importar. Revisá las columnas elegidas.'); return; }
    const conRc = mode === 'rep' ? nuevos.filter(t => { const rc = E.recetaDe(S, t.nombre); return rc && (rc.items || []).length; }) : [];   // 17/12: las filas con receta se desglosan solas
    const desgl = st => conRc.reduce((a, t) => E.desglosar(a, t.id).S, st), txR = conRc.length ? ` · ${conRc.length} ${conRc.length === 1 ? 'desglosada' : 'desglosadas'} según su receta` : '';
    let sIni = null, sFin = null;
    up(s => { sIni = s; sFin = aplicarObs(aplicarCR(aplicarFaltan(E.conOpsFicha(ponFichas(desgl({ ...aplicarCV(s), tareas: [...aplicarCV(s).tareas, ...nuevos] })), nuevos.map(t => t.id))))); return sFin; }); ui.toast((nuevos.length === 1 ? "1 fila importada" : `${nuevos.length} filas importadas`) + txR + txF + txA); onClose();
    if (sFin) pedirFichas(sIni, sFin, ui, pm, true);   // 18/12: lista de las piezas importadas sin ficha de material
  };
  const pedir = () => nObs ? ui.confirmar({ titulo: '¿Aplicar los cambios a las piezas obsoletas?', texto: [nOCer && `Se cierran sin fabricar: ${nOCer}${nOCer === 1 ? ' pieza' : ' piezas'} (las que no tenían horas no se costean).`, nOBor && `Se borran, con sus piezas hijas: ${nOBor}${nOBor === 1 ? ' pieza' : ' piezas'}${obsoletas.some(o => accO[o.t.id] === 'borrar' && o.hecha) ? ' (alguna ya tenía horas reales o estaba finalizada: se pierden)' : ''}.`].filter(Boolean).join(' ') + ' Podés deshacerlo arriba con ↶.', si: 'Sí, aplicar', peligro: nOBor > 0, onSi: importar }) : !nAcc ? importar() : ui.confirmar({ titulo: '¿Aplicar los cambios a los repuestos que no están en la planilla?', texto: [nFin && `Pasan a finalizada (sin día puntual, con las horas que llevaban): ${nFin}.`, nBor && `Se borran: ${nBor}.`].filter(Boolean).join(' ') + ' Podés deshacerlo arriba.', si: 'Sí, aplicar', peligro: nBor > 0, onSi: importar });
  const lblBtn = [aImportar ? (aImportar === 1 ? 'Importar 1 fila nueva' : `Importar ${aImportar} filas${saltar ? ' nuevas' : ''}`) : '', nF ? `${aImportar ? '' : 'Cargar '}${nF} ${nF === 1 ? 'ficha' : 'fichas'}${aImportar ? '' : ' de material'}` : '', nAcc ? `${aImportar || nF ? '' : 'Aplicar '}${nAcc} ${nAcc === 1 ? 'cambio' : 'cambios'} en faltantes` : '', nCR ? `${aImportar || nF || nAcc ? '' : 'Actualizar '}Restan de ${nCR} ${nCR === 1 ? 'pieza' : 'piezas'}` : '', nCV ? `${aImportar || nF || nAcc || nCR ? '' : 'Cargar '}fecha de venta de ${nCV} ${nCV === 1 ? 'repuesto' : 'repuestos'}` : '', nObs ? `${aImportar || nF ? '' : 'Aplicar '}${nObs} ${nObs === 1 ? 'cambio' : 'cambios'} en obsoletas` : ''].filter(Boolean).join(' y ');
  return <Modal title={mode === 'rep' ? 'Importar repuestos' : 'Importar árbol de piezas'} onClose={onClose} wide foot={rows && <><button className="btn" onClick={() => setRows(null)}>Elegir otra planilla</button><span className="sp" />{RF && aImportar > 0 && RF.ok.length > 0 && <button className="btn" title="No agrega ninguna pieza al árbol: solo carga largo, sin material, etc. en las fichas" onClick={() => { up(st => RF.ok.reduce((x, f) => conFicha(x, f.k, f.patch), st)); ui.toast(`Fichas de material: ${RF.ok.length} ${RF.ok.length === 1 ? 'pieza' : 'piezas'} (el árbol no se tocó)`); onClose(); }}>Solo las fichas ({RF.ok.length})</button>}<button className="btn pri-b" disabled={!aImportar && !nF && !nAcc && !nCR && !nCV && !nObs} onClick={pedir}>{lblBtn || 'Importar'}</button></>}>
    {!rows ? <div className="form">
      <label className="g2">Archivo de Excel (.xlsx)<input id="imp-file" type="file" accept=".xlsx,.xls,.csv" onChange={file} /></label>
      <label className="g2">O pegá acá las celdas copiadas desde Excel<textarea id="imp-txt" rows="6" value={txt} onChange={e => setTxt(e.target.value)} placeholder={campos.map(c => c[1]).join('\t')} /></label>
      <div className="g2"><button className="btn" disabled={!txt.trim()} onClick={() => cargar(txt.split(/\r?\n/).map(l => l.split('\t')))}>Usar lo pegado</button></div>
    </div> : <>
      <p className="mut">Elegí qué columna de tu planilla corresponde a cada campo.</p>
      <div className="form">{campos.map(([k, l]) => <label key={k}>{l}<select id={'imp-' + k} value={map[k]} onChange={e => setMap({ ...map, [k]: e.target.value === '' ? '' : Number(e.target.value) })}><option value="">No usar</option>{cols.map(i => <option key={i} value={i}>{head && rows[0][i] !== '' && rows[0][i] != null ? String(rows[0][i]) : 'Columna ' + (i + 1)}</option>)}</select></label>)}
        {mode === 'rep' && <label>Fecha de carga de estas órdenes<input id="imp-fecha" type="date" value={fecha} max={E.today()} onChange={e => setFecha(e.target.value)} /></label>}
        <label className="chk g2"><input id="imp-head" type="checkbox" checked={head} onChange={e => { setHead(e.target.checked); setQuit(new Set()); setNoDesp(new Set()); }} /> La primera fila tiene los títulos</label>
        <label className="chk g2"><input id="imp-saltar" type="checkbox" checked={saltar} onChange={e => setSaltar(e.target.checked)} /> Saltear las filas que ya están cargadas{mode === 'rep' ? ' (misma OV/OC y misma pieza)' : ' (misma pieza bajo el mismo padre)'}</label></div>
      <p className="note"><b className="c-ok">{cuenta.nueva} nuevas</b> · {cuenta.cargada} ya cargadas{cuenta.doble ? ` · ${cuenta.doble} repetidas dentro de la planilla` : ''}{faltan.length ? <b> · {faltan.length} en la app y no en la planilla (ver abajo)</b> : null}{obsoletas.length ? <b> · {obsoletas.length} {obsoletas.length === 1 ? 'pieza obsoleta' : 'piezas obsoletas'}: en el proyecto y no en la LDM (ver abajo)</b> : null}{mode === 'rep' && data.some(r => !val(r, 'orden')) ? ' · las filas sin OV/OC se toman siempre como nuevas' : ''}</p>
      {RF && <div className="note impf"><label className="chk"><input type="checkbox" checked={conFichas} onChange={e => setConFichas(e.target.checked)} /> <b>Cargar también las fichas de material</b> (hoja Fichas del mismo archivo: largo del plano, sin material…)</label>
        <span className="mut">{RF.ok.length} {RF.ok.length === 1 ? 'pieza cambia' : 'piezas cambian'}{RF.iguales ? ` · ${RF.iguales} ya estaban iguales (no se tocan)` : ''}{RF.err.length ? ` · ${RF.err.length} con un ítem que no existe en StockApp (se saltean)` : ''}{RF.sinStock ? ` · ${RF.sinStock} traen ítem de StockApp pero no se puede leer StockApp con este usuario: se carga el resto y el ítem no` : ''}. Valen para la pieza en cualquier proyecto; las celdas vacías no tocan lo que ya tenía la ficha.</span></div>}
      {(() => { const lista = data.map((r, i) => ({ r, i })).filter(({ r, i }) => elegible(r, i)), nSel = lista.filter(({ i }) => !quit.has(i)).length, nSalt = data.filter((r, i) => nomFila(r) && saltar && repe[i]).length;
        const hojas = lista.filter(({ r, i }) => esHoja(r) && !quit.has(i)), nDesp = hojas.filter(({ i }) => !noDesp.has(i)).length;
        return <div className="impsel">
          {lista.length > 0 ? <><div className="row"><b>Piezas a importar: {nSel} de {lista.length}</b><span className="sp" /><span className="mut">Tildadas:</span><button className="btn sm" onClick={() => setQuit(new Set())}>Todas</button><button className="btn sm" onClick={() => setQuit(new Set(lista.map(x => x.i)))}>Ninguna</button></div>
            {pvImp && <div className="row"><b>Pieza para despachar: {nDesp} de {hojas.length}</b><span className="sp" /><span className="mut">Despachar:</span><button className="btn sm" onClick={() => setNoDesp(new Set())}>Todas</button><button className="btn sm" onClick={() => setNoDesp(new Set(hojas.map(x => x.i)))}>Ninguna</button></div>}
            <div className="scroll impl"><table className="tt"><thead><tr><th><span className="sr">Importar</span></th><th>Estado</th>{campos.map(c => <th key={c[0]}>{c[1]}</th>)}{pvImp && <th title="Destildala si es un subproducto que se usa para armar otra pieza: no entra al Registro de envíos">Despachar</th>}</tr></thead>
              <tbody>{lista.map(({ r, i }) => <tr key={i} className={quit.has(i) ? 'done' : ''}><td><input type="checkbox" aria-label={'Importar ' + nomFila(r)} checked={!quit.has(i)} onChange={() => tog(i)} /></td>
                <td>{repe[i] === 'cargada' ? <span className="tag">Ya cargada</span> : repe[i] === 'doble' ? <span className="tag warn">Repetida</span> : <span className="tag ok">Nueva</span>}</td>{campos.map(c => <td key={c[0]}>{c[0] !== 'venta' || !val(r, 'venta') ? val(r, c[0]) : ventaF(r) ? fFecha(ventaF(r)) : <span className="c-bad" title="No se entiende como fecha: se importa sin fecha de venta">⚠ {val(r, 'venta')}</span>}</td>)}
                {pvImp && <td>{esHoja(r) ? <input type="checkbox" aria-label={'Despachar ' + nomFila(r)} checked={!noDesp.has(i)} disabled={quit.has(i)} onChange={() => setNoDesp(p => { const n = new Set(p); n.has(i) ? n.delete(i) : n.add(i); return n; })} /> : <span className="mut" title="Es un ensamblaje: se despachan sus piezas">—</span>}</td>}</tr>)}</tbody></table></div></>
            : <p className="mut">No hay filas nuevas para importar.</p>}
          {nSalt > 0 && <p className="mut">{nSalt === 1 ? 'La fila que ya está cargada no se muestra' : `Las ${nSalt} filas que ya están cargadas no se muestran`}: se saltean.</p>}</div>; })()}
      {conR && data.some((r, i) => cero(r, i)) && <p className="mut">{(n => n === 1 ? '1 fila nueva con Restan 0 no se importa' : n + ' filas nuevas con Restan 0 no se importan')(data.filter((r, i) => cero(r, i)).length)}: no queda nada por fabricar.</p>}
      {cambiosR.length > 0 && <div className="note impf">
        <label className="chk"><input type="checkbox" checked={actR} onChange={e => setActR(e.target.checked)} /> <b>Actualizar Cant. y Restan de {cambiosR.length} {cambiosR.length === 1 ? 'repuesto ya cargado' : 'repuestos ya cargados'}</b></label>
        <span className="mut">Si la pieza ya se empezó y bajó lo que resta, lo entregado queda como finalizado aparte con las horas hechas; si no, la duración se ajusta en proporción. Las que quedan en 0 pasan a finalizada.</span>
        <div className="scroll"><table className="tt"><thead><tr><th>OV/OC</th><th>Pieza</th><th className="num">Cant.</th><th className="num">Restan</th></tr></thead><tbody>{cambiosR.slice(0, 12).map(x => { const rq = x.restan == null || x.restan >= x.cant ? x.cant : x.restan; return <tr key={x.id}><td>{x.orden}</td><td>{x.nombre}{rq === 0 && <> <span className="tag ok">pasa a finalizada</span></>}</td><td className="num">{x.cant0 !== x.cant ? `${x.cant0} → ${x.cant}` : x.cant}</td><td className="num">{x.rest0 !== rq ? `${x.rest0} → ${rq}` : rq}</td></tr>; })}</tbody></table></div>
        {cambiosR.length > 12 && <span className="mut">…y {cambiosR.length - 12} más.</span>}</div>}
      {malasV > 0 && <p className="mut">{malasV === 1 ? '1 fila tiene una fecha de venta que no se entiende' : malasV + ' filas tienen una fecha de venta que no se entiende'}: no se carga. Tiene que ser día/mes/año.</p>}
      {cambiosV.length > 0 && <div className="note impf">
        <label className="chk"><input id="imp-actv" type="checkbox" checked={actV} onChange={e => setActV(e.target.checked)} /> <b>Cargar la fecha de venta en {cambiosV.length} {cambiosV.length === 1 ? 'repuesto ya cargado' : 'repuestos ya cargados'}</b></label>
        <span className="mut">Solo cambia ese dato; no toca horas, operario ni estado.</span>
        <div className="scroll"><table className="tt"><thead><tr><th>OV/OC</th><th>Pieza</th><th>Fecha de venta</th></tr></thead><tbody>{cambiosV.slice(0, 12).map(x => <tr key={x.id}><td>{x.orden}</td><td>{x.nombre}</td><td>{x.v0 ? `${fFecha(x.v0)} → ` : ''}{fFecha(x.v)}</td></tr>)}</tbody></table></div>
        {cambiosV.length > 12 && <span className="mut">…y {cambiosV.length - 12} más.</span>}</div>}
      {faltan.length > 0 && <div className="note fren impf">
        <b>⚠ {faltan.length} {faltan.length === 1 ? 'repuesto está' : 'repuestos están'} en la app sin finalizar pero no en la planilla</b>
        <span className="mut">Puede que ya se hayan entregado, que se cancelaran o que cambiara la OV/OC o la descripción (en ese caso la pieza figura también como «Nueva» arriba). No se toca nada salvo lo que elijas. «Pasar a finalizada» la deja como finalizada sin día puntual, con las horas que llevaba.</span>
        <div className="row"><span className="mut">Todos:</span><button className="btn sm" onClick={() => todas('dejar')}>Dejar como están</button><button className="btn sm" onClick={() => todas('fin')}>Pasar a finalizada</button><button className="btn sm danger" onClick={() => todas('borrar')}>Borrar</button></div>
        <div className="scroll"><table className="tt"><thead><tr><th>Qué hacer</th><th>OV/OC</th><th>Pieza</th><th>Estado</th><th>Cliente</th></tr></thead><tbody>{faltan.map(t => { const r = V.D[t.id];
          return <tr key={t.id}><td><select value={accF[t.id] || 'dejar'} onChange={e => setAccF({ ...accF, [t.id]: e.target.value })}><option value="dejar">Dejar como está</option><option value="fin">Pasar a finalizada</option><option value="borrar">Borrar</option></select></td><td>{t.orden}</td><td>{t.nombre}{ovNuevas.has(limpia(t.orden)) && <> <span className="tag warn" title="La planilla trae una fila nueva con la misma OV/OC: puede ser esta pieza con otra descripción">¿Cambió la descripción?</span></>}</td>
            <td><span className={'est e-' + r.estado.replace(' ', '')}>{estTxt(r.estado)}{r.estado === 'en proceso' ? ` ${Math.round(r.avance)}%` : ''}</span>{t.pausada ? <span className="mut"> (pausada)</span> : null}</td><td>{t.cliente || ''}</td>
</tr>; })}</tbody></table></div>
      </div>}
      {obsoletas.length > 0 && <div className="note fren impf">
        <b>⚠ {obsoletas.length} {obsoletas.length === 1 ? 'pieza está' : 'piezas están'} en el proyecto pero no en esta LDM</b>
        <span className="mut">Puede que hayan quedado obsoletas por un rediseño, que cambiara el código o la descripción (entonces la nueva figura arriba como «Nueva») o que sean de otro equipo que no viene en esta planilla. No se toca nada salvo lo que elijas. «Borrar» se lleva también sus piezas hijas; «Cerrar sin fabricar» la deja finalizada sin día puntual y, si no tenía horas, no entra en costos ni promedios. Los botones «Todas» no tocan las ya empezadas o finalizadas: esas se eligen una por una.</span>
        <div className="row"><span className="mut">Todas:</span><button className="btn sm" onClick={() => todasO('dejar')}>Dejar como están</button><button className="btn sm" onClick={() => todasO('cerrar')}>Cerrar sin fabricar</button><button className="btn sm danger" onClick={() => todasO('borrar')}>Borrar</button></div>
        <div className="scroll"><table className="tt"><thead><tr><th>Qué hacer</th><th>Dónde está</th><th>Pieza</th><th>Estado</th><th className="num">HH reales</th></tr></thead><tbody>{obsoletas.map(o => { const r = V.D[o.t.id] || { estado: 'pendiente', avance: 0 }, a = accO[o.t.id] || 'dejar';
          return <tr key={o.t.id} className={a === 'borrar' ? 'done' : ''}><td><select aria-label={'Qué hacer con ' + o.t.nombre} value={a} onChange={e => setAccO({ ...accO, [o.t.id]: e.target.value })}><option value="dejar">Dejar como está</option>{o.abiertas.length > 0 && <option value="cerrar">Cerrar sin fabricar</option>}<option value="borrar">Borrar{o.nHijas ? ` (con ${o.nHijas} ${o.nHijas === 1 ? 'hija' : 'hijas'})` : ''}</option></select></td>
            <td className="mut">{o.ruta.join(' › ') || '(primer nivel)'}</td><td>{o.t.nombre}{o.nHijas > 0 && <span className="mut"> · {o.nHijas} {o.nHijas === 1 ? 'hija' : 'hijas'}</span>}{o.hecha && <> <span className="tag warn" title="Tiene horas reales o piezas finalizadas: si la borrás se pierden">ya empezada o hecha</span></>}</td>
            <td><span className={'est e-' + r.estado.replace(' ', '')}>{estTxt(r.estado)}{r.estado === 'en proceso' ? ` ${Math.round(r.avance)}%` : ''}</span></td><td className="num">{o.hh ? o.hh.toLocaleString('es-AR') : '—'}</td></tr>; })}</tbody></table></div>
      </div>}</>}
  </Modal>;
}

/* ================= CONFIGURACIÓN ================= */
// Operario: nombre y apellido por separado. Si un operario viejo solo tiene "nombre", se parte: primera palabra = nombre, el resto = apellido.
const partesOp = o => (o.apellido !== undefined || o.nom !== undefined) ? { nom: o.nom || '', ape: o.apellido || '' } : (w => ({ nom: w[0] || '', ape: w.slice(1).join(' ') }))(String(o.nombre || '').trim().split(/\s+/));
const porApellido = (a, b) => { const x = partesOp(a), y = partesOp(b); return x.ape.localeCompare(y.ape, 'es') || x.nom.localeCompare(y.nom, 'es'); };
// Operarios siempre en orden alfabético por apellido, en todas las pantallas (29/12). No cambia el orden guardado: el color de cada uno sale de su lugar en S.operarios.
const opsAZ = S => (S.operarios || []).slice().sort(porApellido);
const nomApe = o => { const p = partesOp(o); return `${p.ape} ${p.nom}`.trim(); };
// Apellido primero en toda la app (29/12): la pantalla usa una vista de los datos con el nombre dado vuelta; lo guardado no cambia (las copias de seguridad usan Sg).
const conApe = ops => (ops || []).map(o => { const p = partesOp(o); return { ...o, nom: p.nom, apellido: p.ape, nombre: nomApe(o) }; });
// Los filtros por operario guardados en el navegador van por nombre: se pasan una vez al formato nuevo
const filtrosApe = ops => { try { const M = new Map((ops || []).filter(o => o.nombre !== nomApe(o)).map(o => [o.nombre, nomApe(o)])); if (!M.size) return;
  Object.keys(localStorage).forEach(k => { let v = null; try { v = JSON.parse(localStorage.getItem(k)); } catch (e) { } if (!v || !v.f || !Array.isArray(v.f.ops) || !v.f.ops.some(x => M.has(x))) return;
    v.f.ops = v.f.ops.map(x => M.get(x) || x); localStorage.setItem(k, JSON.stringify(v)); delete FSTORE[k]; }); } catch (e) { } };
const fDM = d => d.slice(8) + '/' + d.slice(5, 7);
const MES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mesMas = (mes, n) => { const [y, m] = mes.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${E.pad(d.getMonth() + 1)}`; };
const habiles = (S, d1, d2) => { let h = 0; for (let d = d1, i = 0; d <= d2 && i < 800; d = E.addDays(d, 1), i++) if (E.isWork(S, d)) h++; return h; };

// Motivos de ausencia precargados (nombre + color). Los elige el desplegable de "Cargar ausencias" y se ven de su color en los calendarios.
// Si se cambia el nombre de un motivo, las ausencias ya cargadas con ese nombre se renombran para no perder el color.
function MotivosAusencia({ S, up }) {
  const lista = E.motivosAus(S);
  const set = nueva => up(s => ({ ...s, motivosAus: nueva }));
  const color = (id, c) => set(lista.map(m => m.id === id ? { ...m, color: c } : m));
  const renombrar = (m, nombre) => up(s => ({ ...s, motivosAus: lista.map(x => x.id === m.id ? { ...x, nombre } : x), ausencias: (s.ausencias || []).map(a => a.motivo === m.nombre ? { ...a, motivo: nombre } : a) }));
  return <div className="mot-l">
    {lista.map(m => <div className="lrow" key={m.id}>
      <input type="color" aria-label="Color" value={m.color} onChange={e => color(m.id, e.target.value)} />
      <input aria-label="Nombre del motivo" value={m.nombre} onChange={e => renombrar(m, e.target.value)} />
      <button className="btn sm danger" onClick={() => set(lista.filter(x => x.id !== m.id))}>Borrar</button></div>)}
    <div className="row"><button className="btn sm" onClick={() => set([...lista, { id: E.uid(), nombre: 'Nuevo motivo', color: '#BA7517' }])}>+ Motivo</button></div>
    <p className="mut">Cada motivo se ve de su color en los calendarios de ausencias. Si cambiás un nombre, las ausencias ya cargadas se renombran solas. Un motivo que no esté en la lista se ve en amarillo.</p>
  </div>;
}
// Carga de ausencias desde un calendario: clic en el primer día y clic en el último; los días del medio quedan marcados
function AusPicker({ S, onAdd }) {
  const hoy = E.today();
  const [op, setOp] = useState(''); const [mes, setMes] = useState(hoy.slice(0, 7)); const [ini, setIni] = useState(''); const [fin, setFin] = useState('');
  const motivos = E.motivosAus(S); const [motivo, setMotivo] = useState(() => (motivos[0] ? motivos[0].nombre : 'Vacaciones')); const [otro, setOtro] = useState(false);
  const colSel = E.colorAus(S, motivo);
  const [y, m] = mes.split('-').map(Number), nd = new Date(y, m, 0).getDate(), lead = (E.dow(`${mes}-01`) + 6) % 7;
  const celdas = [...Array(lead).fill(null), ...Array.from({ length: nd }, (_, i) => `${mes}-${E.pad(i + 1)}`)];
  const clic = d => { if (!ini || fin) { setIni(d); setFin(''); } else if (d < ini) setIni(d); else setFin(d); };
  const hasta = fin || ini;
  const choca = !!(op && ini && (S.ausencias || []).some(a => a.opId === op && a.desde <= hasta && ini <= a.hasta));
  const ops = opsAZ(S).filter(o => o.activo);
  const agregar = () => { if (!op || !ini) return; onAdd({ id: E.uid(), opId: op, desde: ini, hasta, motivo: motivo.trim() || 'Ausencia' }); setIni(''); setFin(''); };
  return <div className="ausp">
    <div className="row"><select aria-label="Operario" value={op} onChange={e => setOp(e.target.value)}><option value="">Elegí el operario</option>{ops.map(o => <option key={o.id} value={o.id}>{nomApe(o)}</option>)}</select>
      <select aria-label="Motivo" value={otro ? '__otro' : motivo} onChange={e => { if (e.target.value === '__otro') { setOtro(true); setMotivo(''); } else { setOtro(false); setMotivo(e.target.value); } }}>{motivos.map(x => <option key={x.id} value={x.nombre}>{x.nombre}</option>)}<option value="__otro">Otro…</option></select>
      {otro && <input aria-label="Motivo (otro)" placeholder="Escribí el motivo" value={motivo} onChange={e => setMotivo(e.target.value)} />}</div>
    <div className="ausp-nav"><button className="btn sm" aria-label="Mes anterior" onClick={() => setMes(mesMas(mes, -1))}>◀</button><b>{MES_L[m - 1]} {y}</b><button className="btn sm" aria-label="Mes siguiente" onClick={() => setMes(mesMas(mes, 1))}>▶</button></div>
    <div className="ausp-cal" style={colSel ? { '--aus': colSel } : undefined}>{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x, i) => <span key={i} className="dh">{x}</span>)}
      {celdas.map((d, i) => { if (!d) return <span key={'v' + i} />; const mia = op && E.ausenciaReal(S, op, d); const enSel = ini && d >= ini && d <= hasta;
        return <button key={d} type="button" style={enSel ? undefined : E.ausStyle(S, mia)} className={(E.isWork(S, d) ? '' : 'off ') + (mia ? 'ya ' : '') + (enSel ? 'sel ' : '') + (d === ini || d === fin ? 'ext ' : '') + (d === hoy ? 'hoy' : '')} title={mia ? 'Ya tiene: ' + mia.motivo : ''} onClick={() => clic(d)}>{+d.slice(8)}</button>; })}</div>
    <p className="mut">{!ini ? 'Hacé clic en el primer día de la ausencia.' : !fin ? 'Ahora clic en el último día (o agregá solo este día).' : ''}{ini && <b className={choca ? 'c-bad' : ''}> Del {fDM(ini)} al {fDM(hasta)} · {habiles(S, ini, hasta)} días hábiles{choca ? ' · ⚠ se pisa con otra ausencia de este operario' : ''}</b>}</p>
    <div className="row"><button className="btn" disabled={!op || !ini} onClick={agregar}>Agregar ausencia</button>{ini && <button className="btn sm" onClick={() => { setIni(''); setFin(''); }}>Limpiar</button>}</div>
  </div>;
}

// Días que viene un operario ocasional: un clic prende o apaga cada día (solo lunes a viernes no feriados cuentan horas)
function DiasPicker({ S, onSet }) {
  const hoy = E.today();
  const [op, setOpId] = useState(''); const [mes, setMes] = useState(hoy.slice(0, 7));
  const ocas = opsAZ(S).filter(o => o.activo && o.ocasional);
  const o = ocas.find(x => x.id === op), dias = (o && o.dias) || [];
  const [y, m] = mes.split('-').map(Number), nd = new Date(y, m, 0).getDate(), lead = (E.dow(`${mes}-01`) + 6) % 7;
  const celdas = [...Array(lead).fill(null), ...Array.from({ length: nd }, (_, i) => `${mes}-${E.pad(i + 1)}`)];
  const tog = d => o && onSet(o, { dias: (dias.includes(d) ? dias.filter(x => x !== d) : [...dias, d]).sort() });
  if (!ocas.length) return <p className="mut">Ningún operario está marcado como "Ocasional". Marcalo en la sección Operarios y después cargá acá los días que viene.</p>;
  return <div className="ausp">
    <div className="row"><select aria-label="Operario ocasional" value={op} onChange={e => setOpId(e.target.value)}><option value="">Elegí el operario</option>{ocas.map(x => <option key={x.id} value={x.id}>{nomApe(x)}</option>)}</select></div>
    <div className="ausp-nav"><button className="btn sm" aria-label="Mes anterior" onClick={() => setMes(mesMas(mes, -1))}>◀</button><b>{MES_L[m - 1]} {y}</b><button className="btn sm" aria-label="Mes siguiente" onClick={() => setMes(mesMas(mes, 1))}>▶</button></div>
    <div className="ausp-cal">{['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((x, i) => <span key={i} className="dh">{x}</span>)}
      {celdas.map((d, i) => { if (!d) return <span key={'v' + i} />; const lab = E.isWork(S, d); const aus = o && E.ausenciaReal(S, o.id, d);
        return <button key={d} type="button" disabled={!o || !lab} className={(lab ? '' : 'off ') + (dias.includes(d) ? 'sel ' : '') + (d === hoy ? 'hoy' : '')} title={aus ? 'Tiene una ausencia cargada: ' + aus.motivo : ''} onClick={() => tog(d)}>{+d.slice(8)}</button>; })}</div>
    <p className="mut">{o ? 'Tocá cada día en que viene (azul = viene). Tocalo de nuevo para sacarlo. Los demás días no suma horas ni se le asigna trabajo.' : 'Elegí un operario para marcar los días.'}{o && <b> {dias.filter(d => d.startsWith(mes)).length} días este mes</b>}</p>
  </div>;
}

// Todas las ausencias juntas: una fila por operario y una columna por día; arriba, cuántos faltan cada día
function AusResumen({ S }) {
  const hoy = E.today();
  const [desde, setDesde] = useState(() => { const f = (S.ausencias || []).filter(a => a.hasta >= hoy).map(a => a.desde).sort()[0]; return (f && f > hoy ? f : hoy).slice(0, 7); });
  const [n, setN] = useState(2);
  const dias = []; for (let k = 0; k < n; k++) { const mm = mesMas(desde, k), nd = new Date(+mm.slice(0, 4), +mm.slice(5), 0).getDate(); for (let i = 1; i <= nd; i++) dias.push(`${mm}-${E.pad(i)}`); }
  const ops = opsAZ(S).filter(o => o.activo);
  const cuenta = d => ops.filter(o => E.ausenciaReal(S, o.id, d)).length;
  const cls = d => (E.isWork(S, d) ? '' : 'off ') + (d === hoy ? 'hoy' : '');
  return <div className="ausr-w">
    <div className="ausp-nav"><button className="btn sm" aria-label="Mes anterior" onClick={() => setDesde(mesMas(desde, -1))}>◀</button><b>Desde {MES_L[+desde.slice(5) - 1]} {desde.slice(0, 4)}</b><button className="btn sm" aria-label="Mes siguiente" onClick={() => setDesde(mesMas(desde, 1))}>▶</button>
      <label className="inl">Ver<select value={n} onChange={e => setN(+e.target.value)}><option value={1}>1 mes</option><option value={2}>2 meses</option><option value={3}>3 meses</option></select></label></div>
    <div className="ausr"><table><thead><tr><th className="nm" />{Array.from({ length: n }, (_, k) => { const mm = mesMas(desde, k); return <th key={mm} colSpan={dias.filter(d => d.startsWith(mm)).length} className="mh">{MES_L[+mm.slice(5) - 1]} {mm.slice(0, 4)}</th>; })}</tr>
      <tr><th className="nm" />{dias.map(d => <th key={d} className={cls(d)}><span className="dn">{'DLMMJVS'[E.dow(d)]}</span>{d.slice(8)}</th>)}</tr></thead>
      <tbody><tr className="cnt"><th className="nm">Ausentes por día</th>{dias.map(d => { const c = cuenta(d); return <td key={d} className={(c > 1 ? 'multi ' : '') + cls(d)}>{c || ''}</td>; })}</tr>
        {ops.map(o => <tr key={o.id}><th className="nm">{nomApe(o)}</th>{dias.map(d => { const a = E.ausenciaReal(S, o.id, d), hp = a ? horasFuera(S, a, d) : null, st = E.ausStyle(S, a);   // hp: horas si ese día falta solo un rato (medio casillero rayado)
          return <td key={d} style={hp > 0 && st ? { ...st, background: `repeating-linear-gradient(135deg, ${st['--aus']} 0 4px, transparent 4px 8px)` } : st} className={(a ? 'aus ' : '') + cls(d)} title={a ? `${nomApe(o)}: ${a.motivo} (${fDM(a.desde)}${a.desdeHora ? ' ' + a.desdeHora : ''} al ${fDM(a.hasta)}${a.hastaHora ? ' ' + a.hastaHora : ''})${hp > 0 ? ' · ' + fN(hp) + ' h fuera' : ''}` : ''}>{a ? (a.motivo || '?')[0].toUpperCase() : ''}</td>; })}</tr>)}
        {ops.length === 0 && <tr><td className="mut">No hay operarios activos.</td></tr>}</tbody></table></div>
    <div className="ausr-lg">{E.motivosAus(S).map(m => <span key={m.id}><i style={{ background: m.color }} />{m.nombre}</span>)}</div>
    <p className="mut">Cada letra es la inicial del motivo; el casillero rayado es un día en que falta solo unas horas. Pasá el cursor sobre un casillero para ver el detalle. Si un día aparece un número mayor a 1 en rojo, faltan varios operarios ese día.</p>
  </div>;
}
// Configuración → Corte de serrucho: lo que se lleva el corte, sumado al largo del plano de cada pieza (por defecto y por rangos de medida)
function CorteCfg() {
  const { S, up } = useApp(); const PL = useContext(PlCtx); const c = S.cfg.corte || {}, R = c.rangos || [], T = 'Corte de serrucho';
  const setC = p => up(s => ({ ...s, cfg: { ...s.cfg, corte: { ...(s.cfg.corte || {}), ...p } } }));
  const setR = (i, p) => setC({ rangos: R.map((x, j) => j === i ? { ...x, ...p } : x) });
  const nv = v => v === '' ? null : Number(v);
  return <section className={'card' + PL.c(T)}><div className="sec-h"><h2>{PL.h(T)}</h2><div className="row"><button className="btn" onClick={() => setC({ rangos: [...R, { hasta: null, mm: null }] })}>+ Rango</button></div></div>
    <p className="mut">Lo que se lleva el serrucho en cada corte. Se suma al largo del plano de cada pieza para saber cuánto material consume (aviso de material con StockApp). La medida es el diámetro del ítem de StockApp (o el ancho o espesor si no tiene diámetro). En la ficha de una pieza se puede poner otro valor.</p>
    <div className="lrow"><label className="inl">Corte por defecto (mm)<input className="vh" type="number" min="0" step="0.5" value={c.def ?? ''} placeholder="0" onChange={e => setC({ def: nv(e.target.value) })} /></label><span className="mut">para las medidas que no entran en ningún rango</span></div>
    {R.map((x, i) => <div key={i} className="lrow"><label className="inl">Hasta Ø (mm)<input className="vh" type="number" min="0" value={x.hasta ?? ''} onChange={e => setR(i, { hasta: nv(e.target.value) })} /></label>
      <label className="inl">Corte (mm)<input className="vh" type="number" min="0" step="0.5" value={x.mm ?? ''} onChange={e => setR(i, { mm: nv(e.target.value) })} /></label>
      <button className="btn sm danger" onClick={() => setC({ rangos: R.filter((_, j) => j !== i) })}>Borrar</button></div>)}
  </section>;
}
// Configuración → Sobrante de chapa (03/12): % que se suma a la fracción de chapa del rectángulo de corte por lo que no se aprovecha (bordes, restos entre rectángulos)
function ChapaCfg() {
  const { S, up } = useApp(); const PL = useContext(PlCtx), T = 'Sobrante de chapa', v = S.cfg.chapaSobrante;
  return <section className={'card' + PL.c(T)}><div className="sec-h"><h2>{PL.h(T)}</h2></div>
    <p className="mut">El costo de una pieza de chapa sale de la fracción de chapa que ocupa su rectángulo de corte (que ya contempla el desperdicio de la propia pieza). Acá podés sumar un % chico por lo que no se aprovecha de la chapa entera: bordes y restos entre rectángulos. Con 0 no se suma nada.</p>
    <div className="lrow"><label className="inl">Sobrante (%)<input className="vh" type="number" min="0" step="0.5" value={v ?? ''} placeholder="0" onChange={e => up(s => ({ ...s, cfg: { ...s.cfg, chapaSobrante: e.target.value === '' ? null : Number(e.target.value) } }))} /></label><span className="mut">se suma sobre la fracción de chapa de cada pieza</span></div>
  </section>;
}
// Jornadas reducidas (24/12): días hábiles con otro horario. Se cargan con un formulario (no se aplica mientras se escribe) y, si chocan con lo planificado, pregunta antes de correr tareas
function Reducidas() {
  const PL = useContext(PlCtx); const { S, up, ui } = useApp(); const [f, setF] = useState(null);   // f.orig = fecha que se está editando ('' = nueva)
  const lista = (S.cfg.reducidas || []).slice().sort((a, b) => a.fecha < b.fecha ? 1 : -1), hoy = E.today();
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const nueva = () => { let d = hoy, g = 0; while ((!E.isWork(S, d) || E.reducidaDe(S, d)) && g++ < 60) d = E.addDays(d, 1); setF({ orig: '', fecha: d, nombre: 'Media jornada', ...E.mediaJornada(S, d), sinDescanso: false }); };
  const cambiaFecha = d => setF(x => { if (!d) return { ...x, fecha: d }; const m = x.fecha && E.mediaJornada(S, x.fecha), igual = !m || (m.entrada === x.entrada && m.salida === x.salida); return { ...x, fecha: d, ...(igual && !x.orig ? E.mediaJornada(S, d) : {}) }; });   // si no tocó el horario, propone el de la temporada de esa fecha
  const hr = f && f.fecha && f.entrada && f.salida && f.salida > f.entrada ? E.horasRed(S, f) : null, fer = f && f.fecha && E.feriadoDe(S, f.fecha), dow = f && f.fecha ? E.dow(f.fecha) : 1;
  const err = !f ? '' : !f.fecha ? 'Elegí la fecha.' : dow === 0 || dow === 6 ? 'Es fin de semana: esos días se cargan con horas extra.' : fer ? `Ese día es feriado (${fer.nombre}). Borralo de Feriados si se trabaja media jornada.`
    : f.fecha !== f.orig && E.reducidaDe(S, f.fecha) ? 'Esa fecha ya está cargada: editala en la lista.' : !f.entrada || !f.salida ? 'Cargá la entrada y la salida.' : !hr || hr.h <= 0 ? 'La salida tiene que ser después de la entrada.' : hr.h >= hr.normal - 0.001 ? `No es más corta que la jornada normal (${fN(hr.normal)} h).` : '';
  const poner = (s, r, orig) => ({ ...s, cfg: { ...s.cfg, reducidas: [...(s.cfg.reducidas || []).filter(x => x.fecha !== orig && x.fecha !== r.fecha), r] } });
  const guardar = () => { if (err) return; const orig = f.orig, r = { fecha: f.fecha, nombre: f.nombre.trim() || 'Jornada reducida', entrada: f.entrada, salida: f.salida, sinDescanso: !!f.sinDescanso && !!hr.descanso };
    const fin = (correr) => { let n = 0; up(s => { const s2 = poner(s, r, orig); if (!correr) return s2; const x = E.correrPorJornada(s, s2); n = x.n; return x.S; }); setF(null);
      ui.toast(`${E.fDia(r.fecha)}: jornada de ${E.txtRed(r)}.` + (correr ? ` ${n === 1 ? 'Se corrió 1 tarea' : `Se corrieron ${n} tareas`}.` : '')); };
    const n = r.fecha >= hoy ? E.correrPorJornada(S, poner(S, r, orig)).n : 0;
    if (!n) { fin(false); return; }
    ui.confirmar({ titulo: n === 1 ? '¿Correr la tarea que choca?' : `¿Correr las ${n} tareas que chocan?`, texto: `Con la jornada de ${E.txtRed(r)} del ${E.fDia(r.fecha)}, ${n === 1 ? 'hay 1 tarea planificada que no entra o se pisa con otra. La corro' : `hay ${n} tareas planificadas que no entran o se pisan con otras. Las corro`} al primer momento que ${n === 1 ? 'le' : 'les'} queda. Podés deshacerlo arriba.`,
      si: n === 1 ? 'Sí, correrla' : 'Sí, correrlas', onSi: () => fin(true), no: 'No, dejarlas donde están', onNo: () => fin(false) }); };
  const borrar = r => ui.confirmar({ titulo: `¿Borrar la jornada reducida del ${E.fDia(r.fecha)}?`, texto: 'Ese día vuelve al horario normal. Las tareas que se habían corrido quedan donde están. Podés deshacerlo arriba.', si: 'Sí, borrar', peligro: true, onSi: () => { up(s => ({ ...s, cfg: { ...s.cfg, reducidas: (s.cfg.reducidas || []).filter(x => x.fecha !== r.fecha) } })); if (f && f.orig === r.fecha) setF(null); } });
  return <section className={'card' + PL.c('Jornadas reducidas')}><div className="sec-h"><h2>{PL.h('Jornadas reducidas')}</h2><button className="btn" disabled={!!f} onClick={nueva}>+ Jornada reducida</button></div>
    <p className="mut">Días hábiles en que todo el taller trabaja menos horas, por ejemplo media jornada.</p>
    {f && <div className="jr-f">
      <div className="jr-g"><label className="fld">Fecha<input id="jr-fecha" type="date" value={f.fecha} onChange={e => cambiaFecha(e.target.value)} /></label>
        <label className="fld">Motivo<input id="jr-nom" value={f.nombre} maxLength={40} onChange={e => set('nombre', e.target.value)} /></label>
        <label className="fld">Entrada<input id="jr-ent" type="time" value={f.entrada} onChange={e => set('entrada', e.target.value)} /></label>
        <label className="fld">Salida<input id="jr-sal" type="time" value={f.salida} onChange={e => set('salida', e.target.value)} /></label></div>
      {hr && hr.descanso && <label className="inl jr-d"><input type="checkbox" checked={!f.sinDescanso} onChange={e => set('sinDescanso', !e.target.checked)} />Con descanso ({hr.descanso.ini}, {hr.descanso.min} min)</label>}
      {err ? <p className="note bad">{err}</p> : <p className="mut">{E.fDia(f.fecha)}: <b>{fHM(hr.h)}</b> de trabajo, en lugar de {fHM(hr.normal)}.</p>}
      <div className="row jr-b"><button className="btn canc-b" onClick={() => setF(null)}>Cancelar</button><button className="btn ok-b" disabled={!!err} onClick={guardar}>Guardar</button></div></div>}
    {!lista.length && !f && <p className="mut">Nada cargado todavía.</p>}
    {lista.map(r => <div key={r.fecha} className={'jr-r' + (r.fecha < hoy ? ' pas' : '')}><b>{E.fDia(r.fecha)}/{r.fecha.slice(0, 4)}</b><span className="jr-n">{r.nombre}</span><span>{E.txtRed(r)} · {fHM(E.horasRed(S, r).h)}{r.sinDescanso ? ' · sin descanso' : ''}{E.feriadoDe(S, r.fecha) ? ' · es feriado: no cuenta' : ''}</span>
      <span className="row"><button className="btn sm" disabled={!!f} onClick={() => setF({ orig: r.fecha, sinDescanso: false, ...r })}>✎ Editar</button><button className="btn sm danger" onClick={() => borrar(r)}>Borrar</button></span></div>)}</section>;
}
// Marca de un día con jornada reducida para los calendarios (null si es un día común o feriado)
const redDe = (S, d) => E.isWork(S, d) ? E.reducidaDe(S, d) : null;
const redTit = r => r ? ` · ${r.nombre}: jornada de ${E.txtRed(r)}` : '';
function ListEdit({ title, items, onAdd, onDel, render, addLabel, extra, nota, rowClass }) {
  const PL = useContext(PlCtx); const { ui } = useApp();
  return <section className={'card' + PL.c(title)}><div className="sec-h"><h2>{PL.h(title)}</h2><div className="row">{extra}<button className="btn" onClick={onAdd}>{addLabel || '+ Agregar'}</button></div></div>
    {nota && <p className="mut">{nota}</p>}
    {items.length === 0 && <p className="mut">Nada cargado todavía.</p>}
    {items.map((it, i) => <div key={it.id || i} className={'lrow' + (rowClass ? rowClass(it) : '')}>{render(it, i)}<button className="btn sm danger" onClick={() => { const nom = typeof it === 'string' ? it : (it.nombre || it.email || ''); ui.confirmar({ titulo: '¿Borrar' + (nom ? ` “${nom}”` : ' este elemento') + '?', texto: 'Se borra de la lista. Podés deshacerlo arriba.', si: 'Sí, borrar', peligro: true, onSi: () => onDel(it, i) }); }}>Borrar</button></div>)}</section>;
}
/* ===== Copia automática a Google Drive (9/12): solo el dueño; una por día al abrir la app; deja las últimas 30 =====
   Usa el acceso de Google (Google Identity Services) con permiso "drive.file": la app solo ve los archivos que ella misma crea.
   El ID de cliente es público (no es una clave secreta). Mientras esté vacío, la función queda apagada. */
const DRIVE_CLIENT_ID = '177510210481-hvburi53k9p7807c7u395mk65mc2sm11.apps.googleusercontent.com';   // ← pegar acá el ID de cliente de Google Cloud (termina en .apps.googleusercontent.com)
const DRIVE_CARPETA = 'Copias ProducciónApp', DRIVE_PREF = 'produccionapp-copia-', DRIVE_GUARDAR = 30, DRIVE_KEY = 'produccionapp-drive-';
const lsLeer = k => { try { return localStorage.getItem(DRIVE_KEY + k) || ''; } catch (e) { return ''; } };
const lsPoner = (k, v) => { try { localStorage.setItem(DRIVE_KEY + k, v); } catch (e) { } };
const drv = { on: lsLeer('on') === '1', ultima: lsLeer('ultima'), estado: '', pend: false, ocupado: false, oyentes: new Set() };
const drvSet = p => { Object.assign(drv, p); drv.oyentes.forEach(f => f()); };
const useDrv = () => { const [, f] = useState(0); useEffect(() => { const g = () => f(x => x + 1); drv.oyentes.add(g); return () => { drv.oyentes.delete(g); }; }, []); return drv; };
let gisP = null;
const cargarGis = () => gisP || (gisP = new Promise((ok, no) => {
  if (window.google && window.google.accounts && window.google.accounts.oauth2) return ok();
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = () => ok();
  s.onerror = () => { gisP = null; no(new Error('No se pudo cargar el acceso de Google (¿hay internet?)')); }; document.head.appendChild(s);
}));
const pedirToken = async mail => { await cargarGis(); return new Promise((ok, no) => {
  const tc = window.google.accounts.oauth2.initTokenClient({ client_id: DRIVE_CLIENT_ID, scope: 'https://www.googleapis.com/auth/drive.file', hint: mail,
    callback: r => r && r.access_token ? ok(r.access_token) : no(new Error((r && r.error) || 'sin permiso')),
    error_callback: e => no(new Error((e && e.type) || 'cancelado')) });
  tc.requestAccessToken({ prompt: '' });   // '' = solo muestra ventana si hace falta dar el permiso
}); };
const msgDrive = e => { const m = (e && e.message) || ''; return m === 'popup_failed_to_open' ? 'el navegador bloqueó la ventana de Google; tocá «Hacer una copia ahora»' : m === 'popup_closed' ? 'se cerró la ventana de Google antes de dar el permiso' : m === 'access_denied' ? 'no diste el permiso en Google' : m || 'error'; };
const driveApi = async (tok, url, op) => {
  const r = await fetch(url, { ...(op || {}), headers: { Authorization: 'Bearer ' + tok, ...((op && op.headers) || {}) } });
  if (r.status === 204) return {};
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Drive: ' + ((j.error && j.error.message) || r.status).toString().slice(0, 140));
  return j;
};
const driveCarpeta = async tok => {
  const q = encodeURIComponent(`name = '${DRIVE_CARPETA}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`);
  const b = await driveApi(tok, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id)&pageSize=1`);
  if (b.files && b.files[0]) return b.files[0].id;
  const c = await driveApi(tok, 'https://www.googleapis.com/drive/v3/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: DRIVE_CARPETA, mimeType: 'application/vnd.google-apps.folder' }) });
  return c.id;
};
const driveLista = async (tok, fid) => {
  const q = encodeURIComponent(`'${fid}' in parents and trashed = false`);
  const b = await driveApi(tok, `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=200`);
  return (b.files || []).filter(f => f.name.startsWith(DRIVE_PREF)).sort((a, c) => c.name.localeCompare(a.name));
};
// auto: copia del día (si ya hay una de hoy no sube otra). Manual: sube siempre, con la hora en el nombre.
async function copiarADrive(S, mail, auto, toast) {
  if (drv.ocupado) return;
  if (!DRIVE_CLIENT_ID) { toast('Falta cargar el ID de cliente de Google en el código'); return; }
  drvSet({ ocupado: true, estado: 'Copiando a Drive…' });
  try {
    const tok = await pedirToken(mail);
    const quien = await driveApi(tok, 'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)');
    const cuenta = quien.user && quien.user.emailAddress;
    if (cuenta && cuenta.toLowerCase() !== mail.toLowerCase()) throw new Error(`Elegiste la cuenta ${cuenta}; tiene que ser ${mail}`);
    const fid = await driveCarpeta(tok), lista = await driveLista(tok, fid), hoy = E.today(), base = DRIVE_PREF + hoy;
    if (auto && lista.some(f => f.name.startsWith(base))) { lsPoner('ultima', hoy); drvSet({ ultima: hoy, pend: false, estado: '' }); return; }
    const nombre = base + (auto ? '' : '-' + E.nowDT().slice(11, 16).replace(':', '')) + '.json', lim = 'pa' + Date.now();
    const cuerpo = `--${lim}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: nombre, parents: [fid], mimeType: 'application/json' })}\r\n--${lim}\r\nContent-Type: application/json\r\n\r\n${JSON.stringify(S)}\r\n--${lim}--`;
    const nuevo = await driveApi(tok, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + lim }, body: cuerpo });
    const todas = [{ id: nuevo.id, name: nombre }, ...lista].sort((a, c) => c.name.localeCompare(a.name));
    for (const f of todas.slice(DRIVE_GUARDAR)) { try { await driveApi(tok, 'https://www.googleapis.com/drive/v3/files/' + f.id, { method: 'DELETE' }); } catch (e) { } }
    lsPoner('on', '1'); lsPoner('ultima', hoy); drvSet({ on: true, ultima: hoy, pend: false, estado: '' });
    toast('Copia guardada en tu Drive (' + DRIVE_CARPETA + ')');
  } catch (e) {
    drvSet({ pend: true, estado: 'No se pudo hacer la copia: ' + msgDrive(e) });
    toast(auto ? 'Copia a Drive pendiente: Configuración → Datos → «Hacer una copia ahora»' : 'No se pudo hacer la copia en Drive');
  } finally { drvSet({ ocupado: false }); }
}
function useCopiaDrive(S, ses, tk, toast) {
  const Sr = useRef(S); Sr.current = S; const dia = useRef('');
  useEffect(() => {
    const hoy = E.today();
    if (!ses || !ses.dueno || !DRIVE_CLIENT_ID || !drv.on || dia.current === hoy || drv.ultima === hoy) return;
    dia.current = hoy; setTimeout(() => copiarADrive(Sr.current, ses.email, true, toast), 6000);   // unos segundos después de abrir, ya con todo cargado
  }, [tk]);
}
function DriveCopia({ S, ses, ui }) {
  const d = useDrv(), fecha = d.ultima ? d.ultima.split('-').reverse().join('/') : '';
  return <div className="blanco"><b>Copia automática a Google Drive</b>
    {!DRIVE_CLIENT_ID ? <span className="mut">Todavía no está configurada (falta el ID de cliente de Google en el código).</span> : <>
      <span className="mut">{d.on ? `Activada${fecha ? '. Última copia: ' + fecha : ''}. Se hace sola al abrir la app (una por día), en la carpeta «${DRIVE_CARPETA}» de ${ses.email}. Quedan las últimas ${DRIVE_GUARDAR}.` : `Desactivada. Al activarla se pide permiso a Google (solo para los archivos que crea esta app) y se hace la primera copia en la carpeta «${DRIVE_CARPETA}» de ${ses.email}.`}</span>
      {d.estado && <span className={d.pend ? 'mut' : ''}>{d.estado}</span>}
      <div className="row"><button className="btn pri-b" disabled={d.ocupado} onClick={() => copiarADrive(S, ses.email, false, ui.toast)}>{d.on ? 'Hacer una copia ahora' : 'Activar y hacer la primera copia'}</button>
        {d.on && <button className="btn" onClick={() => { lsPoner('on', ''); drvSet({ on: false, pend: false, estado: '' }); ui.toast('Copia automática desactivada'); }}>Desactivar</button>}</div></>}</div>;
}
const PlCtx = createContext({ c: () => '', h: t => t });
// 15/12: Configuración agrupada por tipo; grupos y secciones en orden alfabético, una debajo de la otra
const CFG_GRUPOS = [
  ['Calendario laboral', ['Feriados', 'Horarios laborales', 'Jornadas reducidas']],
  ['Fabricación y costos', ['Códigos de operación', 'Corte de serrucho', 'Materiales', 'Operaciones', 'Sobrante de chapa', 'Tarifas de mano de obra']],
  ['Personal', ['Ausencias', 'Calendario de ausencias', 'Cargar ausencias (calendario)', 'Días que viene (ocasionales)', 'Motivos de ausencia', 'Operarios']],
  ['Sistema', ['Atajos de teclado', 'Color de énfasis', 'Datos', 'Registro de cambios', 'Sesión', 'Usuarios y permisos']]];
const CFG_SECS = CFG_GRUPOS.flatMap(g => g[1]);
function Atajos() {
  const PL = useContext(PlCtx);
  const G = [['En todas las pantallas', [['Esc', 'Cierra la ventana abierta (editar tarea, operario, parte del día…)'], ['Ctrl + Z', 'Deshace el último cambio (si estás escribiendo en una celda, deshace lo escrito)'], ['Ctrl + Y  /  Ctrl + Mayús + Z', 'Rehace lo que deshiciste']]],
    ['Proyectos', [['Alt + 1 … 9', 'Abre el proyecto 1 al 9, en el orden de la barra de proyectos'], ['Alt + 0', 'Vuelve a "Todos" (la lista de proyectos)'], ['Doble clic en el borde de la columna Pieza del Gantt', 'Vuelve al ancho original'], ['Arrastrar una barra del Gantt', 'Mueve la tarea de día y la deja fijada a mano 📌 (no la corren las etapas)'], ['▲ ▼ en la tabla de tareas', 'Cambia el orden de la pieza dentro de su ensamblaje'], ['Arrastrar ⠿ en el Gantt', 'Sube o baja la fila dentro de su ensamblaje'], ['↕ Ordenar filas por fecha', 'Ordena las filas del Gantt según cuándo empiezan']]],
    ['Tablas de Repuestos y Proyectos: moverse', [['↑ ↓ ← →', 'Pasa de celda en celda, como en Excel'], ['Enter', 'Confirma lo escrito y baja a la celda de abajo'], ['Clic en una celda', 'Selecciona todo el texto: lo que escribas lo reemplaza'], ['Doble clic en el borde de un título de columna', 'Vuelve la columna a su ancho original']]],
    ['Tablas de Repuestos y Proyectos: seleccionar filas', [['Espacio (Space)', 'En la casilla de la primera columna: marca o desmarca la fila'], ['Mayús + Espacio (Shift + Space)', 'Marca o desmarca la fila desde cualquier columna'], ['Mayús + ↑ / ↓ (Shift + flechas)', 'Va sumando filas a la selección mientras subís o bajás'], ['← al principio del nombre', 'Vuelve a la casilla de selección'], ['→, Enter o F2 desde la casilla', 'Entra al nombre de la pieza para editarlo']]]];
  return <section className={'card full' + PL.c('Atajos de teclado')}><div className="sec-h"><h2>{PL.h('Atajos de teclado')}</h2></div>
    <div className="atajos">{G.map(([g, l]) => <div key={g} className="atg"><h3>{g}</h3>{l.map(([k, d]) => <div key={k} className="atr"><span className="kbd">{k}</span><span>{d}</span></div>)}</div>)}</div>
    <p className="mut">En la Mac, Alt es la tecla Opción (Option).</p></section>;
}
function Config() {
  const { S, Sg, V, up, ui, ses, tema, cambiarTema } = useApp(); const [conf, setConf] = useState(false); const [prueba, setPrueba] = useState(''); const tempAct = E.seasonNow(S), horAct = S.cfg.horarios[tempAct];
  const [ab, setAb] = useState([]);   // 15/12: al entrar, todas las secciones arrancan cerradas
  const PL = { c: t => ab.includes(t) ? ' plg on' : ' plg', h: t => <><button className="plg-t" aria-expanded={ab.includes(t)} onClick={() => setAb(p => p.includes(t) ? p.filter(x => x !== t) : [...p, t])}><span className="car">{ab.includes(t) ? '▾' : '▸'}</span>{t}</button>{ayudaDe(t) && <AyudaBtn a={ayudaDe(t)} titulo={t} />}</> };
  const aplicarCod = () => { let n = 0; up(s => ({ ...s, tareas: s.tareas.map(t => { if (s.tareas.some(x => x.parentId === t.id) || t.estado === 'terminada') return t; const a = E.autoCompletar(s, t, false); if (a.operacionId && a.operacionId !== t.operacionId) { n++; return { ...t, ...a }; } return t; }) })); ui.toast(n ? `Operación asignada a ${n} ${n === 1 ? 'pieza' : 'piezas'}` : 'No había piezas sin operación con código reconocido'); }; const [lq, setLq] = useState(''); const [ln, setLn] = useState(40);
  const cargarFer = l => { let n = 0; up(s => { const ya = new Set(s.feriados.map(f => f.fecha)); const nu = l.map(([d, nombre]) => ({ fecha: '2026-' + d, nombre })).filter(f => !ya.has(f.fecha)); n = nu.length; return n ? { ...s, feriados: [...s.feriados, ...nu] } : s; }); ui.toast(n ? `${n} ${n === 1 ? 'fecha agregada' : 'fechas agregadas'}` : 'Esas fechas ya estaban cargadas'); };
  const log = (S.log || []).filter(e => !lq || e.uid === lq);
  const setL = (k, id, patch) => up(s => ({ ...s, [k]: s[k].map(x => x.id === id ? { ...x, ...patch } : x) }));
  const setOp = (o, patch) => { const p = { ...partesOp(o), ...patch }; setL('operarios', o.id, { nom: p.nom, apellido: p.ape, nombre: `${p.nom} ${p.ape}`.trim() }); };
  const setDisp = (o, patch) => up(s => E.setDispOp(s, o.id, patch));   // activo desde / ocasional / días que viene: corre las tareas del operario
  const addAus = a => up(s => E.setAusencias(s, [...s.ausencias, a]));
  const setAus = (id, patch) => up(s => E.setAusencias(s, s.ausencias.map(x => x.id === id ? { ...x, ...patch } : x)));   // corre las tareas de los operarios afectados
  const setAusH = (id, k, v) => up(s => E.setAusencias(s, s.ausencias.map(x => { if (x.id !== id) return x; const n = { ...x }; if (v) n[k] = v; else delete n[k]; return n; })));   // hora de salida o de regreso; vacía = día entero
  // Resumen de una ausencia: días hábiles que cubre y aviso si incluye hoy
  const incluyeHoy = a => { const hoyD = E.today(); return !!a.opId && a.desde <= hoyD && hoyD <= a.hasta; };
  const resumenAus = a => {
    if (!a.desde || !a.hasta || a.hasta < a.desde) return null;
    const incl = incluyeHoy(a);
    const n = Math.round((new Date(a.hasta) - new Date(a.desde)) / 864e5) + 1;
    let txt = `${n} días corridos: revisá las fechas`;
    if (n <= 400) { let h = 0, d = a.desde; for (let i = 0; i < n; i++, d = E.addDays(d, 1)) if (E.isWork(S, d)) h++; txt = `${h} ${h === 1 ? 'día hábil' : 'días hábiles'}`; }
    if (n === 1 && (a.desdeHora || a.hastaHora)) { const hf = horasFuera(S, a, a.desde); if (hf !== null) txt = `${fN(hf)} h fuera`; }   // ausencia por horas en un solo día
    return <span className={incl ? 'c-bad' : 'mut'}>{incl ? '⚠ incluye hoy · ' : ''}{txt}</span>;
  };
  const act = E.seasonNow(S); const otra = act === 'invierno' ? 'verano' : 'invierno';
  const setH = (t, k, v) => up(s => ({ ...s, cfg: { ...s.cfg, horarios: { ...s.cfg.horarios, [t]: { ...s.cfg.horarios[t], [k]: v } } } }));
  const cambiar = () => { up(s => ({ ...s, cfg: { ...s.cfg, temporadas: [...s.cfg.temporadas.filter(x => x.desde !== E.today()), { desde: E.today(), t: otra }] } })); ui.toast(`Horario de ${otra} activo desde hoy`); };
  const fila = t => { const r = V.D[t.id], root = V.rootOf(t); const p = S.proyectos.find(x => x.id === t.proyId);
    return { Tipo: t.tipo === 'rep' ? 'Repuesto' : ({ pv: 'Post Venta', tl: 'Taller' })[E.claseP(p)] || 'Proyecto', Proyecto: p ? p.nombre : '', 'OV/OC': t.tipo === 'rep' ? root.orden : '', Cliente: t.tipo === 'rep' ? root.cliente : '', ...(t.tipo === 'rep' ? { 'Fecha de venta': root.fechaVenta || '' } : {}), Pieza: t.nombre, 'Depende de': t.parentId ? V.byId[t.parentId].nombre : '', Cantidad: Number(t.cant) || 0, ...(t.tipo === 'rep' ? { Restan: t.estado === 'terminada' ? 0 : E.restanDe(t) } : {}), Prioridad: t.prioridad, Operación: r.parent ? '' : operName(S, t.operacionId), Operarios: r.ops.map(o => opName(S, o)).join(', '), Turno: r.parent ? '' : t.turno, Inicio: r.inicio ? r.inicio.replace('T', ' ') : '', Fin: r.fin ? r.fin.replace('T', ' ') : '', 'Horas-hombre': r.hh, 'Duración calendario (h)': r.parent ? '' : r.durCal, Estado: esTerc(t) ? 'tercerizada' : estTxt(r.estado), Proveedor: esTerc(t) ? (t.proveedor || '') : '', Vuelve: esTerc(t) && t.tercFecha ? t.tercFecha : '', 'Avance %': Math.round(r.avance), 'HH reales': r.hhReal }; };
  const exportar = () => { if (!window.XLSX) { ui.toast('No se pudo cargar el generador de Excel'); return; } const X = window.XLSX, wb = X.utils.book_new();
    const claseT = t => E.claseP(S.proyectos.find(x => x.id === t.proyId));
    const orden = (tipo, pv) => { const out = []; const go = t => { out.push(pv === true ? { ...fila(t), 'Se despacha': E.seDespacha(t) ? 'Sí' : 'No (subproducto)', 'Lista desde': E.seDespacha(t) ? (pvListaDesde(t) === 'sin' ? 'sin fecha' : pvListaDesde(t)) : '', Origen: t.origen === 'reventa' ? 'Reventa' : 'Fabricada', Motivo: t.motivo || '', 'Cant. enviada': Number(t.cantEnv) || 0, 'Fecha de envío': t.fechaEnvio || '', Remito: t.remito || '', Destinatario: t.destinatario || '', 'Remito verificado': t.remitoOk ? 'Sí' : 'No', Avisos: E.seDespacha(t) ? pvAvisos(t).join(' / ') : '' } : fila(t)); (V.kids[t.id] || []).forEach(go); }; S.tareas.filter(t => t.tipo === tipo && !t.parentId && (tipo !== 'proy' || claseT(t) === (pv === true ? 'pv' : pv || 'proy'))).forEach(go); return out; };
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(orden('rep')), 'Repuestos'); X.utils.book_append_sheet(wb, X.utils.json_to_sheet(orden('proy')), 'Proyectos'); X.utils.book_append_sheet(wb, X.utils.json_to_sheet(orden('proy', true)), 'Post Venta'); X.utils.book_append_sheet(wb, X.utils.json_to_sheet(orden('proy', 'tl')), 'Taller');
    saveFile(`produccion-${E.today()}.xlsx`, X.write(wb, { type: 'array', bookType: 'xlsx' }), ui.toast); };
  const [imp, setImp] = useState(null);
  const leerHist = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (!window.XLSX) { ui.toast('No se pudo cargar el lector de Excel'); return; }
    const fr = new FileReader(); fr.onload = () => { try { const d = leerPlanillaHist(window.XLSX.read(fr.result, { type: 'array', cellDates: true })); d.archivo = f.name; setImp(d); } catch (err) { ui.toast(err && err.message ? err.message : 'No se pudo leer el archivo'); } }; fr.readAsArrayBuffer(f); };
  const restaurar = e => { const f = e.target.files[0]; if (!f) return; const fr = new FileReader(); fr.onload = () => { try { const d = JSON.parse(fr.result); if (!d.tareas || !d.cfg) throw 0; up(s => ({ ...d, usuarios: ses ? s.usuarios : (d.usuarios || s.usuarios), log: s.log }), { estadoAMano: true }); ui.toast('Copia restaurada'); } catch (err) { ui.toast('Ese archivo no es una copia de ProducciónApp'); } }; fr.readAsText(f); e.target.value = ''; };
  // 15/12: cada sección por su título; se muestran agrupadas por tipo (CFG_GRUPOS), en orden alfabético
  const SEC = {
    "Atajos de teclado": <Atajos />,
    "Operarios": <ListEdit title="Operarios" items={opsAZ(S)} addLabel="+ Operario" onAdd={() => up(s => ({ ...s, operarios: [...s.operarios, { id: E.uid(), nom: 'Nuevo', apellido: 'operario', nombre: 'Nuevo operario', activo: true }] }))}
      onDel={o => up(s => ({ ...s, operarios: s.operarios.filter(x => x.id !== o.id), ausencias: s.ausencias.filter(a => a.opId !== o.id), tareas: s.tareas.map(t => t.ops.includes(o.id) ? { ...t, ops: t.ops.filter(x => x !== o.id) } : t) }))}
      render={o => <><input aria-label="Apellido" placeholder="Apellido" key={'ap' + o.id + partesOp(o).ape} defaultValue={partesOp(o).ape} onBlur={e => e.target.value !== partesOp(o).ape && setOp(o, { ape: e.target.value.trim() })} /><input aria-label="Nombre" placeholder="Nombre" key={'no' + o.id + partesOp(o).nom} defaultValue={partesOp(o).nom} onBlur={e => e.target.value !== partesOp(o).nom && setOp(o, { nom: e.target.value.trim() })} /><label className="inl">Principal<select value={o.op1 || ''} onChange={e => setL('operarios', o.id, { op1: e.target.value })}><option value="">—</option>{S.operaciones.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label><label className="inl">Secundaria<select value={o.op2 || ''} onChange={e => setL('operarios', o.id, { op2: e.target.value })}><option value="">—</option>{S.operaciones.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label><label className="inl">Terciaria<select value={o.op3 || ''} onChange={e => setL('operarios', o.id, { op3: e.target.value })}><option value="">—</option>{S.operaciones.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label><label className="chk"><input type="checkbox" checked={o.activo} onChange={e => setL('operarios', o.id, { activo: e.target.checked })} /> Activo</label><label className="inl">Activo desde<input type="date" aria-label="Activo desde" value={o.desde || ''} onChange={e => setDisp(o, { desde: e.target.value })} /></label><label className="chk"><input type="checkbox" checked={!!o.ocasional} onChange={e => setDisp(o, { ocasional: e.target.checked })} /> Ocasional</label>{o.ocasional && <span className="mut">{(o.dias || []).filter(d => d >= E.today()).length} días próximos cargados</span>}</>} />,
    "Días que viene (ocasionales)": <section className={'card' + PL.c('Días que viene (ocasionales)')}><div className="sec-h"><h2>{PL.h('Días que viene (ocasionales)')}</h2></div><DiasPicker S={S} onSet={setDisp} /></section>,
    "Cargar ausencias (calendario)": <section className={'card' + PL.c('Cargar ausencias (calendario)')}><div className="sec-h"><h2>{PL.h('Cargar ausencias (calendario)')}</h2></div><AusPicker S={S} onAdd={addAus} /></section>,
    "Calendario de ausencias": <section className={'card full' + PL.c('Calendario de ausencias')}><div className="sec-h"><h2>{PL.h('Calendario de ausencias')}</h2></div><AusResumen S={S} /></section>,
    "Motivos de ausencia": <section className={'card' + PL.c('Motivos de ausencia')}><div className="sec-h"><h2>{PL.h('Motivos de ausencia')}</h2></div><MotivosAusencia S={S} up={up} /></section>,
    // Ausencias: los días en que falta un operario sus tareas no avanzan (se corren y ese día no suma horas). La fila nueva no tiene operario hasta que se elige.
    "Ausencias": <ListEdit title="Ausencias" items={S.ausencias} addLabel="+ Ausencia" onAdd={() => up(s => ({ ...s, ausencias: [...s.ausencias, { id: E.uid(), opId: '', desde: E.today(), hasta: E.today(), motivo: 'Falta' }] }))}
      onDel={a => up(s => E.setAusencias(s, s.ausencias.filter(x => x.id !== a.id)))}
      render={a => <><select aria-label="Operario" value={a.opId} onChange={e => setAus(a.id, { opId: e.target.value })}><option value="">Elegí el operario</option>{opsAZ(S).map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
        <input aria-label="Desde" type="date" value={a.desde} onChange={e => e.target.value && setAus(a.id, { desde: e.target.value, hasta: e.target.value > a.hasta ? e.target.value : a.hasta })} /><input aria-label="Hasta" type="date" value={a.hasta} min={a.desde} onChange={e => e.target.value && setAus(a.id, { hasta: e.target.value })} />
        <label className="inl" title="Opcional: hora en que se va el primer día (vacío = día entero)">Sale a las<input aria-label="Sale a las" type="time" value={a.desdeHora || ''} onChange={e => setAusH(a.id, 'desdeHora', e.target.value)} /></label><label className="inl" title="Opcional: hora en que llega o vuelve el último día (vacío = día entero)">Vuelve a las<input aria-label="Vuelve a las" type="time" value={a.hastaHora || ''} onChange={e => setAusH(a.id, 'hastaHora', e.target.value)} /></label>
        <select aria-label="Motivo" value={a.motivo} onChange={e => setL('ausencias', a.id, { motivo: e.target.value })}>{!E.motivosAus(S).some(m => m.nombre === a.motivo) && <option value={a.motivo}>{a.motivo}</option>}{E.motivosAus(S).map(m => <option key={m.id} value={m.nombre}>{m.nombre}</option>)}</select><span className="mot-sw" style={E.ausStyle(S, a)} />
        {resumenAus(a)}</>}
      rowClass={a => incluyeHoy(a) ? ' aus-hoy' : ''}
      nota="Los días de ausencia, las tareas de ese operario no avanzan: terminan más tarde y ese día no suma horas (tampoco en el cronómetro ni en Tiempos). Con «Sale a las» (el primer día) o «Vuelve a las» (el último día) se descuentan solo esas horas: sirve para un retiro antes, una salida parcial o una llegada tarde." />,
    "Operaciones": <ListEdit title="Operaciones" items={S.operaciones} addLabel="+ Operación" onAdd={() => up(s => ({ ...s, operaciones: [...s.operaciones, { id: E.uid(), nombre: 'Nueva operación' }] }))}
      onDel={o => up(s => ({ ...s, operaciones: s.operaciones.filter(x => x.id !== o.id) }))}
      render={(o, i) => <><label className="inl" title="Orden de fabricación: las de etapa menor se hacen primero. 0 = en paralelo: no espera a otras etapas ni las frena (las piezas que la necesitan igual esperan a sus hijas).">Etapa<input className="w4" type="number" min="0" aria-label="Etapa" value={E.etapaOp(o)} onChange={e => setL('operaciones', o.id, { etapa: e.target.value === '' ? null : Number(e.target.value) })} /></label><input aria-label="Nombre" value={o.nombre} onChange={e => setL('operaciones', o.id, { nombre: e.target.value })} />
        <label className="inl" title="Con qué tarifa de mano de obra se calcula el costo de esta operación">Tarifa<select aria-label="Tarifa" value={o.tarifaId || ''} onChange={e => setL('operaciones', o.id, { tarifaId: e.target.value })}><option value="">—</option>{(S.tarifas || []).map(t => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
        <label className="chk" title="Marcala en las máquinas automáticas (centro de mecanizado, router): un operario puede llevar a la vez una tarea de cada operación marcada. Dos tareas de la misma operación no se solapan, y las demás operaciones siguen de a una."><input type="checkbox" aria-label="Se puede solapar" checked={!!o.solapa} onChange={e => setL('operaciones', o.id, { solapa: e.target.checked })} />Se puede solapar</label>
        {E.etapaOp(o) === 0 && <span className="tag">en paralelo</span>}{o.solapa && <span className="tag">se solapa</span>}</>} />,
    "Códigos de operación": <section className={'card' + PL.c('Códigos de operación')}><div className="sec-h"><h2>{PL.h('Códigos de operación')}</h2><div className="row"><button className="btn" onClick={aplicarCod}>Aplicar a las piezas cargadas</button><button className="btn" onClick={() => up(s => ({ ...s, codigos: [...(s.codigos || []), { id: E.uid(), num: '', operacionId: s.operaciones[0] ? s.operaciones[0].id : '' }] }))}>+ Código</button></div></div>
      <p className="mut">En los códigos TPFR y TPFD, los 3 primeros números indican la operación. Al cargar o importar una pieza, la operación se completa sola y después la podés cambiar. El costo de la hora sale de la tarifa de cada operación (Configuración → Operaciones).</p>
      {(S.codigos || []).length === 0 && <p className="mut">Todavía no hay códigos cargados.</p>}
      {(S.codigos || []).slice().sort((a, b) => String(a.num).localeCompare(String(b.num))).map(c => <div key={c.id} className="lrow">
        <input aria-label="Número" className="w4" inputMode="numeric" maxLength="3" placeholder="000" value={c.num} onChange={e => setL('codigos', c.id, { num: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        <span className="mut">→</span><select aria-label="Operación" value={c.operacionId} onChange={e => setL('codigos', c.id, { operacionId: e.target.value })}>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
        {(S.codigos || []).filter(x => x.num && x.num === c.num).length > 1 && <span className="tag bad">número repetido</span>}
        <span className="sp" /><button className="btn sm danger" onClick={() => ui.confirmar({ titulo: '¿Borrar el código?', texto: `Se borra el código ${c.num || ''}. Podés deshacerlo arriba.`, si: 'Sí, borrar', peligro: true, onSi: () => up(s => ({ ...s, codigos: s.codigos.filter(x => x.id !== c.id) })) })}>Borrar</button></div>)}
      <div className="lrow prueba"><label className="inl">Probar un código<input value={prueba} placeholder="TPFR-120-045-01" onChange={e => setPrueba(e.target.value)} /></label>
        {prueba.trim() && (() => { const r = E.codOp(S, prueba); return <span className={r && r.operacionId ? 'c-ok' : 'c-bad'}>{!r ? 'No reconozco un código TPFR o TPFD con 3 números' : r.operacionId ? `${r.num} → ${operName(S, r.operacionId)}` : `${r.num} → sin operación asignada`}</span>; })()}</div></section>,
    "Tarifas de mano de obra": <ListEdit title="Tarifas de mano de obra" items={S.tarifas || []} addLabel="+ Tarifa" onAdd={() => up(s => ({ ...s, tarifas: [...(s.tarifas || []), { id: E.uid(), nombre: 'Tarifa nueva', valor: null, fecha: E.today() }] }))}
      onDel={t => up(s => ({ ...s, tarifas: s.tarifas.filter(x => x.id !== t.id), operaciones: s.operaciones.map(o => o.tarifaId === t.id ? { ...o, tarifaId: '' } : o) }))}
      extra={<span className="mut">Costo de la hora en USD. Cada operación se asocia a una tarifa.</span>}
      render={t => { const ops = S.operaciones.filter(o => o.tarifaId === t.id); return <><input aria-label="Nombre" value={t.nombre} onChange={e => setL('tarifas', t.id, { nombre: e.target.value })} />
        <label className="inl">USD/h<input aria-label="USD por hora" className="vh" type="number" min="0" step="0.5" value={t.valor ?? ''} placeholder="0" onChange={e => setL('tarifas', t.id, { valor: e.target.value === '' ? null : Number(e.target.value), fecha: E.today() })} /></label>
        <span className="mut fch">{t.valor > 0 ? 'al ' + fFecha(t.fecha) : ''}</span>
        <span className="mut tops-l">{ops.length ? ops.map(o => o.nombre).join(', ') : 'ninguna operación'}</span></>; }} />,
    "Materiales": <ListEdit title="Materiales" items={S.materiales || []} addLabel="+ Material" onAdd={() => up(s => ({ ...s, materiales: [...(s.materiales || []), { id: E.uid(), nombre: 'Material nuevo', precio: null, fecha: E.today() }] }))}
      onDel={m => up(s => ({ ...s, materiales: s.materiales.filter(x => x.id !== m.id) }))}
      extra={<span className="mut">Precio por kg en USD. Es solo el respaldo: el costo de material sale del precio de cada ítem de StockApp (lo actualiza ComprasApp). Estos se usan mientras una pieza no tenga ítem de StockApp con precio.</span>}
      render={m => <><input aria-label="Nombre" value={m.nombre} onChange={e => setL('materiales', m.id, { nombre: e.target.value })} />
        <label className="inl">USD/kg<input aria-label="Precio por kg" className="vh" type="number" min="0" step="0.01" value={m.precio ?? ''} placeholder="0" onChange={e => setL('materiales', m.id, { precio: e.target.value === '' ? null : Number(e.target.value), fecha: E.today() })} /></label>
        <span className="mut fch">{m.precio > 0 ? 'al ' + fFecha(m.fecha) : ''}</span></>} />,
    "Corte de serrucho": <CorteCfg />,
    "Sobrante de chapa": <ChapaCfg />,
    "Horarios laborales": <section className={'card' + PL.c('Horarios laborales')}><div className="sec-h"><h2>{PL.h('Horarios laborales')}</h2><button className="btn pri-b" onClick={cambiar}>Pasar a horario de {otra}</button></div>
      <p className="mut">Activo: <b className="acc">{act}</b> desde el {fD(S.cfg.temporadas[S.cfg.temporadas.length - 1].desde)}. Queda así hasta que lo cambies.</p>
      <div className="hor">{['invierno', 'verano'].map(t => { const h = S.cfg.horarios[t], net = E.netOf(h); return <div key={t} className={'horc' + (t === act ? ' on' : '')}><b>{t}</b>
        <label>Entrada<input type="time" value={h.entrada} onChange={e => setH(t, 'entrada', e.target.value)} /></label><label>Salida<input type="time" value={h.salida} onChange={e => setH(t, 'salida', e.target.value)} /></label>
        <label>Descanso desde<input type="time" value={h.descansoIni} onChange={e => setH(t, 'descansoIni', e.target.value)} /></label><label>Minutos de descanso<input type="number" min="0" step="5" value={h.descansoMin} onChange={e => setH(t, 'descansoMin', e.target.value)} /></label>
        <span className={Math.abs(net - 9) > 0.01 ? 'c-bad' : 'mut'}>Jornada neta: {fH(net)}{Math.abs(net - 9) > 0.01 ? ' (la jornada normal es de 9 h)' : ''}</span></div>; })}</div>
      <p className="mut">Cambios registrados: {S.cfg.temporadas.map(x => `${x.t} desde ${fD(x.desde)}/${x.desde.slice(0, 4)}`).join(' · ')}</p></section>,
    "Feriados": <ListEdit title="Feriados" items={S.feriados.slice().sort((a, b) => a.fecha < b.fecha ? -1 : 1)} extra={<><button className="btn" onClick={() => cargarFer(FER2026)}>Nacionales 2026</button><button className="btn" title="23/3, 10/7 y 7/12: días no laborables con fines turísticos, optativos para el empleador" onClick={() => cargarFer(NOLAB2026)}>No laborables 2026</button></>} addLabel="+ Feriado" onAdd={() => up(s => ({ ...s, feriados: [...s.feriados, { fecha: E.today(), nombre: 'Feriado' }] }))}
      onDel={f => up(s => ({ ...s, feriados: s.feriados.filter(x => x !== f) }))}
      render={(f, i) => <><input aria-label="Fecha" type="date" value={f.fecha} onChange={e => up(s => ({ ...s, feriados: s.feriados.map(x => x === f ? { ...x, fecha: e.target.value } : x) }))} /><input aria-label="Nombre" value={f.nombre} onChange={e => up(s => ({ ...s, feriados: s.feriados.map(x => x === f ? { ...x, nombre: e.target.value } : x) }))} /></>} />,
    "Jornadas reducidas": <Reducidas />,
    "Usuarios y permisos": ses ? <UsuariosFB /> : <ListEdit title="Usuarios y permisos" items={S.usuarios} addLabel="+ Usuario" onAdd={() => up(s => ({ ...s, usuarios: [...s.usuarios, { id: E.uid(), nombre: 'Usuario nuevo', email: '', admin: false, rep: 'ver', proy: 'ver' }] }))}
      onDel={u => { if (u.admin && S.usuarios.filter(x => x.admin).length === 1) { ui.toast('Tiene que quedar al menos un administrador'); return; } up(s => ({ ...s, usuarios: s.usuarios.filter(x => x.id !== u.id) })); }}
      render={u => <div className="urow"><input aria-label="Nombre" value={u.nombre} onChange={e => setL('usuarios', u.id, { nombre: e.target.value })} /><input aria-label="Mail de Google" type="email" placeholder="mail@gmail.com" value={u.email} onChange={e => setL('usuarios', u.id, { email: e.target.value.trim().toLowerCase() })} />
        <label className="inl">Repuestos y Producción<select value={u.admin ? 'editar' : u.rep} disabled={u.admin} onChange={e => setL('usuarios', u.id, { rep: e.target.value })}><option value="ver">Ver</option><option value="editar">Editar</option></select></label>
        <label className="inl">Proyectos<select value={u.admin ? 'editar' : u.proy} disabled={u.admin} onChange={e => setL('usuarios', u.id, { proy: e.target.value })}><option value="ver">Ver</option><option value="editar">Editar</option></select></label>
        <label className="chk"><input type="checkbox" checked={!!u.admin} onChange={e => { if (!e.target.checked && S.usuarios.filter(x => x.admin).length === 1) { ui.toast('Tiene que quedar al menos un administrador'); return; } setL('usuarios', u.id, { admin: e.target.checked }); }} /> Administrador</label></div>} />,
    "Color de énfasis": <section className={'card' + PL.c('Color de énfasis')}><div className="sec-h"><h2>{PL.h('Color de énfasis')}</h2></div>
      <div className="row">{ACCENTS.map(c => <button key={c} className={'sw' + (S.cfg.accent === c ? ' on' : '')} style={{ background: c }} aria-label={'Color ' + c} onClick={() => up(s => ({ ...s, cfg: { ...s.cfg, accent: c } }))} />)}
        <label className="inl">Otro<input id="cfg-acc" type="color" value={S.cfg.accent} onChange={e => up(s => ({ ...s, cfg: { ...s.cfg, accent: e.target.value } }))} /></label></div></section>,
    "Datos": <section className={'card' + PL.c('Datos')}><div className="sec-h"><h2>{PL.h('Datos')}</h2></div>
      <div className="row"><button className="btn" onClick={exportar}>Exportar repuestos y proyectos a .xlsx</button>
        <button className="btn" onClick={() => saveFile(`produccionapp-copia-${E.today()}.json`, JSON.stringify(Sg), ui.toast)}>Guardar copia de seguridad</button>
        <label className="btn filebtn">Restaurar una copia<input id="cfg-rest" type="file" accept=".json" onChange={restaurar} /></label>
        <label className="btn filebtn" title="Planilla de revisión con las hojas Importar, Tarifas y Materiales">Importar historial de tiempos (.xlsx)<input id="cfg-hist" type="file" accept=".xlsx,.xls" onChange={leerHist} /></label>
        {!ses && <button className="btn danger" onClick={() => { up(() => E.sample()); ui.toast('Datos de ejemplo restablecidos'); }}>Restablecer datos de ejemplo</button>}</div>
      {(() => { const ab = E.abiertasSinAmbos(S), hechas = ab.filter(t => E.isLeaf(S, t.id) && (E.llevado(S, t) > 0 || Number(t.avance) > 0)).length;
        return <div className="row"><button className="btn" disabled={!ab.length} title="Las tareas nuevas ya arrancan en Normal + extra; esto pasa también las que ya estaban cargadas" onClick={() => ui.confirmar({ titulo: `¿Pasar ${ab.length} ${ab.length === 1 ? 'tarea abierta' : 'tareas abiertas'} a Normal + extra?`, si: 'Sí, pasarlas',
          texto: `Usan el turno normal y también las horas extra habilitadas de cada día, y se reprograman sus fechas.${hechas ? ` ${hechas === 1 ? 'Una ya tiene horas hechas: se parte' : hechas + ' ya tienen horas hechas: se parten'} (lo hecho queda en su turno y lo que falta sigue en normal + extra).` : ''} Las finalizadas no cambian. Podés deshacerlo con ↶.`,
          onSi: () => { let r = { n: 0 }; up(s => { r = E.pasarAbiertasAAmbos(s); return r.n ? r.S : s; }); ui.toast(`${r.n} ${r.n === 1 ? 'tarea pasó' : 'tareas pasaron'} a Normal + extra. Podés deshacerlo arriba.`); } })}>Pasar las tareas abiertas a Normal + extra</button>
          <span className="mut">{ab.length ? `${ab.length} ${ab.length === 1 ? 'abierta sigue' : 'abiertas siguen'} en Normal o Extra.` : 'Todas las abiertas ya están en Normal + extra.'}</span></div>; })()}
      {(() => { const n = E.pendConOperario(S).length;   // 30/12: planificadas de antes que siguen en Pendiente
        return <div className="row"><button className="btn" id="cfg-planprox" disabled={!n} onClick={() => ui.confirmar({ titulo: `¿Pasar ${n} ${n === 1 ? 'pieza' : 'piezas'} a Próximo a realizar?`, si: 'Sí, pasarlas',
          texto: 'Son las pendientes que ya tienen operario. Solo cambia el estado: no se tocan fechas, horas ni operarios. Las en proceso, en pausa, frenadas, finalizadas y las de proyectos terminados quedan igual. Podés deshacerlo arriba.',
          onSi: () => { let r = { n: 0 }; up(s => { r = E.pasarPlanificadas(s); return r.S; }); ui.toast(`${r.n} ${r.n === 1 ? 'pieza pasó' : 'piezas pasaron'} a Próximo a realizar. Podés deshacerlo arriba.`); } })}>Pasar las planificadas a Próximo a realizar</button>
          <span className="mut">{n ? `${n} ${n === 1 ? 'pendiente con operario' : 'pendientes con operario'}.` : 'No quedan pendientes con operario.'}</span></div>; })()}
      {(() => { const { sin, con } = E.seccionesSinGrupo(S), n = sin.length;
        return <div className="row"><button className="btn" disabled={!n} title="Mecanizado, Soldado y Corte Manual que ya estaban cargadas; las que se importan ahora ya entran así" onClick={() => ui.confirmar({ titulo: `¿Marcar ${n} ${n === 1 ? 'sección' : 'secciones'} como solo grupo?`, si: 'Sí, marcarlas',
          texto: `Son las secciones Mecanizado, Soldado y Corte Manual de Proyectos y Post Venta que tienen piezas adentro. Pasan a sumar solo lo que tienen adentro.${con.length ? ` ${con.length === 1 ? 'Una con horas u operario propio no se toca' : con.length + ' con horas u operario propio no se tocan'}.` : ''} Podés deshacerlo con ↶.`,
          onSi: () => { let r = { n: 0 }; up(s => { r = E.marcarSecciones(s); return r.S; }); ui.toast(`${r.n} ${r.n === 1 ? 'sección quedó' : 'secciones quedaron'} como solo grupo. Podés deshacerlo arriba.`); } })}>Marcar secciones como solo grupo</button>
          <span className="mut">{n ? `${n} sin marcar.` : 'No hay secciones para marcar.'}{con.length ? ` Con horas u operario propio, para revisar a mano: ${con.slice(0, 5).map(t => `${t.nombre} (${(S.tareas.find(x => x.id === t.parentId) || {}).nombre || '—'})`).join(', ')}${con.length > 5 ? ` y ${con.length - 5} más` : ''}.` : ''}</span></div>; })()}
      <div className="blanco">{conf ? <><b>Se borran todas las tareas, proyectos, operarios, ausencias y horas extra.</b><span className="mut">Quedan las operaciones, los horarios, los feriados y los usuarios.</span>
        <div className="row"><button className="btn danger" onClick={() => { up(s => ({ ...s, ejemplo: false, tareas: [], proyectos: [], operarios: [], ausencias: [], extras: {}, extraModo: {} })); setConf(false); ui.toast('Lista para cargar tus datos. Si fue un error, tocá Deshacer.'); }}>Sí, empezar en blanco</button><button className="btn" onClick={() => setConf(false)}>Cancelar</button></div></>
        : <><button className="btn pri-b" onClick={() => setConf(true)}>Empezar en blanco con mis datos</button><span className="mut">Saca los datos de ejemplo para que cargues los tuyos.</span></>}</div>
      {(S.historico || []).length > 0 && <p className="mut">Historial importado: {S.historico.length} fabricaciones. Se ven en la pestaña Tiempos y Costos con origen "planilla".</p>}
      {imp && <ImportHist d={imp} onClose={() => setImp(null)} />}
      {ses && ses.dueno && <DriveCopia S={Sg} ses={ses} ui={ui} />}
      <p className="mut">{ses ? 'Los datos se guardan en la nube y se comparten con todos los usuarios. Bajá una copia de seguridad cada tanto.' : 'En esta vista previa los cambios se guardan solo en este navegador.'}</p></section>,
    "Registro de cambios": <section className={'card full' + PL.c('Registro de cambios')}><div className="sec-h"><h2>{PL.h('Registro de cambios')}</h2>
        <select id="log-q" value={lq} onChange={e => setLq(e.target.value)} aria-label="Usuario"><option value="">Todos los usuarios</option>{S.usuarios.map(u => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></div>
      {log.length === 0 && <p className="mut">Todavía no hay cambios registrados. Cada cambio queda acá con fecha, hora y usuario.</p>}
      <div className="logl">{log.slice(0, ln).map((e, i) => { const d = new Date(e.ts); return <div key={e.ts + '-' + i} className="logr"><span className="mut">{E.pad(d.getDate())}/{E.pad(d.getMonth() + 1)} {E.pad(d.getHours())}:{E.pad(d.getMinutes())}</span><b>{e.quien}</b><span>{e.txt}</span></div>; })}</div>
      {log.length > ln && <button className="btn" onClick={() => setLn(ln + 80)}>Ver más ({log.length - ln})</button>}
      <p className="mut">Guarda los últimos 300 cambios.</p></section>,
    "Sesión": <section className={'card' + PL.c('Sesión')}><div className="sec-h"><h2>{PL.h('Sesión')}</h2></div>{ses ? <><p>Entraste como <b>{ses.email}</b>.</p><button className="btn" onClick={ses.salir}>Cerrar sesión</button></> : <><button className="btn" disabled>Cerrar sesión</button><p className="mut">Se activa en la etapa 2, junto con el inicio de sesión.</p></>}</section>,
  };
  return <PlCtx.Provider value={PL}><div className="view cfg"><div className="cfg-top"><span className="mut">Tocá el título de cada sección para abrirla o cerrarla.</span><span className="sp" /><button className="btn sm" onClick={() => setAb(CFG_SECS)}>Abrir todas</button><button className="btn sm" onClick={() => setAb([])}>Cerrar todas</button></div>
    <div className="card apar"><h3>Apariencia y horario</h3><div className="row"><span className="mut">Tema</span><div className="seg"><button className={tema === 'claro' ? '' : 'on'} onClick={() => cambiarTema('oscuro')}>☾ Oscuro</button><button className={tema === 'claro' ? 'on' : ''} onClick={() => cambiarTema('claro')} title="Mejor con mucha luz en el taller">☀ Claro</button></div></div>
      <div className="row"><span className="mut">Horario en uso</span><span className="tag">Horario de {tempAct} · {horAct.entrada}–{horAct.salida}</span></div></div>
    {CFG_GRUPOS.map(([g, l]) => <div key={g} className="cfg-gr"><h3 className="cfg-grt">{g}</h3>{l.map(t => <React.Fragment key={t}>{SEC[t]}</React.Fragment>)}</div>)}
  </div></PlCtx.Provider>;
}

/* ================= USUARIOS (versión web con Firebase) ================= */
function UsuariosFB() {
  const PL = useContext(PlCtx);
  const { S, up, ui, ses } = useApp(); const vacio = { nombre: '', email: '', pass: '', rep: 'ver', proy: 'ver', admin: false };
  const [f, setF] = useState(vacio); const [busy, setBusy] = useState(false); const [ver, setVer] = useState(false);
  const setU = (u, patch) => up(s => ({ ...s, usuarios: s.usuarios.map(x => x.id === u.id ? { ...x, ...patch } : x) }));
  const crear = async () => {
    const email = f.email.trim().toLowerCase();
    if (!f.nombre.trim() || !/^\S+@\S+\.\S+$/.test(email)) { ui.toast('Completá el nombre y un mail válido'); return; }
    if (S.usuarios.some(u => u.email === email)) { ui.toast('Ese mail ya está cargado'); return; }
    if (f.pass && f.pass.length < 6) { ui.toast('La contraseña tiene que tener al menos 6 caracteres'); return; }
    setBusy(true); const r = await ses.crearCuenta(email, f.pass); setBusy(false);
    if (r.error) { ui.toast(r.error); return; }
    up(s => ({ ...s, usuarios: [...s.usuarios, { id: email, email, nombre: f.nombre.trim(), admin: f.admin, rep: f.rep, proy: f.proy }] }));
    ui.toast(r.existia ? 'Agregado. Ese mail ya tenía cuenta en las apps de la empresa: entra con la contraseña que ya usa.' : f.pass ? 'Usuario creado. Pasale su mail y la contraseña.' : 'Agregado. Va a entrar con su cuenta de Google.');
    setF(vacio);
  };
  return <section className={'card' + PL.c('Usuarios y permisos')}><div className="sec-h"><h2>{PL.h('Usuarios y permisos')}</h2></div>
    <p className="mut">Solo entran los mails de esta lista. Vos entrás siempre como administrador.</p>
    {S.usuarios.map(u => { const yoMismo = u.email === ses.email; return <div key={u.id} className="lrow"><div className="urow">
      <input aria-label="Nombre" defaultValue={u.nombre} onBlur={e => e.target.value.trim() && e.target.value !== u.nombre && setU(u, { nombre: e.target.value.trim() })} />
      <span className="mail">{u.email}</span>
      <label className="inl">Repuestos y Producción<select value={u.admin ? 'editar' : u.rep} disabled={u.admin} onChange={e => setU(u, { rep: e.target.value })}><option value="ver">Ver</option><option value="editar">Editar</option></select></label>
      <label className="inl">Proyectos<select value={u.admin ? 'editar' : u.proy} disabled={u.admin} onChange={e => setU(u, { proy: e.target.value })}><option value="ver">Ver</option><option value="editar">Editar</option></select></label>
      <label className="chk"><input type="checkbox" checked={!!u.admin} disabled={yoMismo} onChange={e => setU(u, { admin: e.target.checked })} /> Administrador</label>
      <button className="btn sm" onClick={async () => { const r = await ses.reset(u.email); ui.toast(r.error || `Le mandamos a ${u.email} un mail para elegir una contraseña nueva`); }}>Mail para cambiar contraseña</button></div>
      {!yoMismo && <button className="btn sm danger" onClick={() => ui.confirmar({ titulo: '¿Quitar el acceso?', texto: `${u.email || 'Este usuario'} ya no va a poder entrar a la app.`, si: 'Sí, quitar acceso', peligro: true, onSi: () => up(s => ({ ...s, usuarios: s.usuarios.filter(x => x.id !== u.id) })) })}>Quitar acceso</button>}</div>; })}
    <div className="alta"><b>Nuevo usuario</b>
      <div className="urow"><input id="nu-nom" placeholder="Nombre (el que se ve en la app)" value={f.nombre} onChange={e => setF({ ...f, nombre: e.target.value })} />
        <input id="nu-mail" type="email" placeholder="mail@ejemplo.com" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} />
        <span className="pw"><input id="nu-pass" type={ver ? 'text' : 'password'} placeholder="Contraseña (vacía si entra con Google)" value={f.pass} onChange={e => setF({ ...f, pass: e.target.value })} /><button className="btn sm" type="button" onClick={() => setVer(!ver)}>{ver ? 'Ocultar' : 'Ver'}</button></span>
        <label className="inl">Repuestos y Producción<select value={f.rep} onChange={e => setF({ ...f, rep: e.target.value })}><option value="ver">Ver</option><option value="editar">Editar</option></select></label>
        <label className="inl">Proyectos<select value={f.proy} onChange={e => setF({ ...f, proy: e.target.value })}><option value="ver">Ver</option><option value="editar">Editar</option></select></label>
        <label className="chk"><input type="checkbox" checked={f.admin} onChange={e => setF({ ...f, admin: e.target.checked })} /> Administrador</label>
        <button className="btn pri-b" disabled={busy} onClick={crear}>{busy ? 'Creando…' : 'Crear usuario'}</button></div>
      <p className="mut">Con contraseña: se le crea la cuenta y entra con mail y contraseña. Sin contraseña: entra con su cuenta de Google (sirve para Gmail).</p></div>
  </section>;
}
/* ================= PANTALLAS DE ENTRADA (versión web) ================= */
// Logo: tablero de producción con barras de Gantt
/* Accesos a las otras apps de trabajo: íconos reales (icon.svg de cada repositorio) dibujados acá para que funcionen sin conexión */
const IcStock = () => <svg viewBox="0 0 512 512" aria-hidden="true"><defs><radialGradient id="ha-sb" cx="30%" cy="15%" r="95%"><stop offset="0" stopColor="#22303d" /><stop offset="1" stopColor="#12161b" /></radialGradient><linearGradient id="ha-st" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9fcdf3" /><stop offset="1" stopColor="#6fb1e8" /></linearGradient></defs><rect width="512" height="512" fill="url(#ha-sb)" /><g strokeLinejoin="round"><path d="M256 112l136 74-136 74-136-74z" fill="url(#ha-st)" /><path d="M120 186l136 74v158l-136-74z" fill="#2c4a66" /><path d="M392 186l-136 74v158l136-74z" fill="#1f364c" /><path d="M256 112l136 74v158l-136 74-136-74V186z M120 186l136 74 136-74 M256 260v158" fill="none" stroke="#cfe6fa" strokeWidth="10" strokeOpacity=".55" /><path d="M152 264l70 38M152 304l70 38M152 344l46 25" stroke="#6fb1e8" strokeWidth="16" strokeLinecap="round" /><path d="M300 318l26 26 44-58" fill="none" stroke="#4cc38a" strokeWidth="18" strokeLinecap="round" /></g></svg>;
const IcCompras = () => <svg viewBox="0 0 512 512" aria-hidden="true"><defs><linearGradient id="ha-cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#253040" /><stop offset="1" stopColor="#121820" /></linearGradient><linearGradient id="ha-ca" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#8fd0ff" /><stop offset="1" stopColor="#3d9be8" /></linearGradient></defs><rect width="512" height="512" rx="112" fill="url(#ha-cg)" /><path d="M156 84h140l96 96v224a24 24 0 0 1-24 24H156a24 24 0 0 1-24-24V108a24 24 0 0 1 24-24z" fill="#1c232b" stroke="#3d4a5a" strokeWidth="10" strokeLinejoin="round" /><path d="M296 84v72a24 24 0 0 0 24 24h72" fill="none" stroke="#3d4a5a" strokeWidth="10" strokeLinejoin="round" /><rect x="170" y="214" width="184" height="34" rx="13" fill="url(#ha-ca)" /><rect x="170" y="274" width="134" height="34" rx="13" fill="#efc145" /><rect x="170" y="334" width="92" height="34" rx="13" fill="#ff6f61" /><circle cx="372" cy="392" r="66" fill="#141a22" stroke="#3fca8b" strokeWidth="12" /><path d="M342 394l22 22 40-48" fill="none" stroke="#3fca8b" strokeWidth="18" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const Hermanas = () => <span className="happs"><a className="happ" href="https://landinife.github.io/StockApp/" target="_blank" rel="noopener" title="Abrir StockApp" aria-label="Abrir StockApp"><IcStock /></a><a className="happ" href="https://landinife.github.io/ComprasApp/" target="_blank" rel="noopener" title="Abrir ComprasApp" aria-label="Abrir ComprasApp"><IcCompras /></a></span>;
const Logo = () => <svg className="logo" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 4.5h17v15h-17zM3.5 8.5h17" /><rect x="6" y="10.6" width="7" height="1.8" rx=".9" /><rect x="10" y="13.4" width="8" height="1.8" rx=".9" /><rect x="7.5" y="16.2" width="5" height="1.8" rx=".9" /></svg>;
export function Pantalla({ children }) { return <div className="pant"><div className="pcaja"><h1 className="pmarca"><Logo />Producción<span>App</span></h1>{children}</div></div>; }
export function Login({ google, entrar, reset }) {
  const [mail, setMail] = useState(''); const [pass, setPass] = useState(''); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const run = async f => { setBusy(true); setMsg(''); const r = await f(); setBusy(false); if (r && r.error) setMsg(r.error); else if (r && r.ok) setMsg(r.ok); };
  return <Pantalla>
    <p className="mut">Control de producción del taller. Entrá con tu usuario.</p>
    <button className="btn big pri-b" disabled={busy} onClick={() => run(google)}>Entrar con Google</button>
    <div className="osep"><span>o con mail y contraseña</span></div>
    <form className="pform" onSubmit={e => { e.preventDefault(); run(() => entrar(mail.trim().toLowerCase(), pass)); }}>
      <input id="l-mail" type="email" autoComplete="username" placeholder="Mail" value={mail} onChange={e => setMail(e.target.value)} />
      <input id="l-pass" type="password" autoComplete="current-password" placeholder="Contraseña" value={pass} onChange={e => setPass(e.target.value)} />
      <button className="btn big" disabled={busy || !mail || !pass} type="submit">Entrar</button>
    </form>
    <button className="lnk" disabled={busy} onClick={() => mail ? run(() => reset(mail.trim().toLowerCase())) : setMsg('Escribí tu mail arriba y tocá de nuevo')}>Me olvidé la contraseña</button>
    {msg && <p className="pmsg">{msg}</p>}
  </Pantalla>;
}
export function Inicio({ elegir, dueno }) {
  const [busy, setBusy] = useState(false);
  if (!dueno) return <Pantalla><p>La app todavía no está configurada. Avisale al administrador.</p></Pantalla>;
  const go = async ej => { setBusy(true); const S = E.sample(); const base = ej ? S : { ...S, ejemplo: false, tareas: [], proyectos: [], operarios: [], ausencias: [], extras: {}, extraModo: {}, feriados: FER2026.map(([d, nombre]) => ({ fecha: '2026-' + d, nombre })) }; await elegir({ ...base, usuarios: [], log: [] }); };
  return <Pantalla>
    <h2>Primera vez</h2><p className="mut">La base de datos está vacía. ¿Cómo querés arrancar?</p>
    <button className="btn big pri-b" disabled={busy} onClick={() => go(false)}>Empezar en blanco</button>
    <p className="mut">Con los horarios, las operaciones típicas y los feriados nacionales 2026. Cargás tus operarios, repuestos y proyectos.</p>
    <button className="btn big" disabled={busy} onClick={() => go(true)}>Con datos de ejemplo</button>
    <p className="mut">Para probar con todo cargado. Después los sacás desde Configuración → Datos → Empezar en blanco.</p>
  </Pantalla>;
}

/* ================= IMPORTAR HISTORIAL DE TIEMPOS ================= */
// Lee la planilla de revisión (hojas Importar, Tarifas y Materiales). De "Importar" toma solo las filas con Estado = Importar.
const CATS_HIST = [['HH Mecanizado', 'Mecanizado'], ['HH Corte Láser', 'Corte Láser'], ['HH Armado y Soldado', 'Armado y Soldado'], ['HH Ensamble', 'Ensamble']];
const xFecha = v => { if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() + 12 * 36e5).toISOString().slice(0, 10); const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(String(v).trim()); return m ? `${m[3].length === 2 ? '20' + m[3] : m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : ''; };
const xNum = v => { if (typeof v === 'number') return v; const n = Number(String(v).replace(',', '.')); return String(v).trim() !== '' && isFinite(n) ? n : null; };
function leerPlanillaHist(wb) {
  const X = window.XLSX, hoja = n => wb.Sheets[wb.SheetNames.find(x => x.trim().toLowerCase() === n.toLowerCase())];
  const H = hoja('Importar'); if (!H) throw new Error('El archivo no tiene la hoja "Importar". Usá la planilla de revisión de tiempos.');
  const rows = X.utils.sheet_to_json(H, { defval: '' });
  if (!rows.length || !('Estado' in rows[0]) || !('Código' in rows[0])) throw new Error('La hoja "Importar" no tiene las columnas esperadas (Estado, Código, …).');
  const filas = rows.filter(r => String(r.Estado).trim().toLowerCase() === 'importar').map(r => {
    const cats = {}; CATS_HIST.forEach(([col, n]) => { const h = xNum(r[col]); if (h > 0) cats[n] = h; });
    return { fila: r['Fila Datos'], nombre: `${String(r['Código']).trim()} ${String(r['Descripción']).trim()}`.trim(), cant: xNum(r['Cant.']) || 1, fecha: xFecha(r.Fecha),
      opsTxt: String(r.Operarios || '').trim(), mat: String(r['Materia prima'] || '').trim(), kg: xNum(r['kg MP']), cats, obs: String(r.Observaciones || '').trim() };
  }).filter(f => f.nombre && Object.keys(f.cats).length);
  const T = hoja('Tarifas'), M = hoja('Materiales');
  const tarifas = T ? X.utils.sheet_to_json(T, { defval: '' }).map(r => ({ nombre: String(r['Categoría de mano de obra'] || '').trim(), valor: xNum(r['USD/h']) })).filter(t => t.nombre) : [];
  const materiales = M ? X.utils.sheet_to_json(M, { defval: '' }).map(r => ({ nombre: String(r['Materia prima'] || '').trim(), precio: xNum(r['USD/kg']), fecha: xFecha(r['Fecha del precio']) })).filter(m => m.nombre) : [];
  return { filas, tarifas, materiales };
}
// Arma el estado nuevo: tarifas y materiales (actualiza por nombre o agrega), operaciones sin tarifa vinculadas solas, y el historial (reemplaza el importado antes)
function aplicarHist(s, d) {
  const eq = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase(), hoy = E.today();
  let tarifas = [...(s.tarifas || [])]; const tN = [], tA = [];
  [...d.tarifas, ...CATS_HIST.map(([, n]) => ({ nombre: n, valor: null }))].forEach(t => { const x = tarifas.find(y => eq(y.nombre, t.nombre));
    if (!x) { tarifas.push({ id: E.uid(), nombre: t.nombre, valor: t.valor, fecha: hoy }); tN.push(t.nombre); }
    else if (t.valor != null && Number(x.valor) !== t.valor) { tarifas = tarifas.map(y => y === x ? { ...y, valor: t.valor, fecha: hoy } : y); tA.push(t.nombre); } });
  let materiales = [...(s.materiales || [])]; const mN = [], mA = [];
  [...d.materiales, ...d.filas.filter(f => f.mat).map(f => ({ nombre: f.mat, precio: null, fecha: '' }))].forEach(m => { const x = materiales.find(y => eq(y.nombre, m.nombre));
    if (!x) { materiales.push({ id: E.uid(), nombre: m.nombre, precio: m.precio, fecha: m.fecha || hoy }); mN.push(m.nombre); }
    else if (m.precio != null && Number(x.precio) !== m.precio) { materiales = materiales.map(y => y === x ? { ...y, precio: m.precio, fecha: m.fecha || hoy } : y); mA.push(m.nombre); } });
  const s1 = { ...s, tarifas }; const vinc = [];
  const operaciones = s.operaciones.map(o => { if (o.tarifaId && tarifas.some(t => t.id === o.tarifaId)) return o; const t = E.tarifaSugerida(s1, o.nombre); if (!t) return o; vinc.push(`${o.nombre} → ${t.nombre}`); return { ...o, tarifaId: t.id }; });
  const idT = n => tarifas.find(t => eq(t.nombre, n)).id, idM = n => (materiales.find(m => eq(m.nombre, n)) || {}).id || '';
  const nuevos = d.filas.map(f => { const hhCat = {}; Object.entries(f.cats).forEach(([n, h]) => { hhCat[idT(n)] = h; });
    return { id: E.uid(), src: 'planilla', fila: f.fila, nombre: f.nombre, cant: f.cant, fecha: f.fecha, opsTxt: f.opsTxt, material: f.mat ? idM(f.mat) : '', peso: f.kg, hh: Object.values(f.cats).reduce((a, h) => a + h, 0), hhCat,
      det: Object.entries(f.cats).map(([n, h]) => `${n} ${fN(h)} h`).join(' · '), obs: f.obs, tiempoFuera: false }; });
  const antes = (s.historico || []).filter(h => h.src === 'planilla').length;
  const historico = [...(s.historico || []).filter(h => h.src !== 'planilla'), ...nuevos];
  return { S: { ...s, tarifas, materiales, operaciones, historico }, info: { tN, tA, mN, mA, vinc, antes, n: nuevos.length, piezas: new Set(nuevos.map(h => E.claveCod(h.nombre))).size, hh: nuevos.reduce((a, h) => a + h.hh, 0),
    sinPrecio: materiales.filter(m => !(Number(m.precio) > 0) && nuevos.some(h => h.material === m.id)).map(m => m.nombre) } };
}
function ImportHist({ d, onClose }) {
  const { S, up, ui } = useApp(); const { info } = useMemo(() => aplicarHist(S, d), [S, d]);
  const ok = () => { up(s => aplicarHist(s, d).S); ui.toast(`Historial importado: ${info.n} fabricaciones. Lo ves en la pestaña Tiempos y Costos.`); onClose(); };
  const L = (t, l) => l.length > 0 && <p><b>{t}:</b> {l.join(', ')}</p>;
  return <Modal title="Importar historial de tiempos" onClose={onClose} foot={<><span className="mut">{d.archivo}</span><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!info.n} onClick={ok}>Importar</button></>}>
    <div className="imph">
      <div className="cotres"><div><span className="mut">Fabricaciones</span><b>{info.n}</b><small className="mut">filas con Estado = Importar</small></div>
        <div><span className="mut">Piezas</span><b>{info.piezas}</b><small className="mut">códigos distintos</small></div>
        <div><span className="mut">Horas</span><b>{fN(Math.round(info.hh))}</b><small className="mut">horas en total</small></div></div>
      {info.antes > 0 && <p className="note">Ya había {info.antes} fabricaciones importadas de una planilla: se reemplazan por estas. Las tareas de la app no se tocan.</p>}
      {L('Tarifas nuevas', info.tN)}{L('Tarifas actualizadas', info.tA)}{L('Materiales nuevos', info.mN)}{L('Materiales con precio actualizado', info.mA)}
      {L('Operaciones que se vinculan a una tarifa', info.vinc)}
      {info.sinPrecio.length > 0 && <p className="mut">Sin precio por kg (completalos en Configuración → Materiales): {info.sinPrecio.join(', ')}.</p>}
      <p className="mut">Las fabricaciones importadas cuentan en el promedio por unidad. Si alguna está mal cargada, la podés descartar o borrar desde Tiempos.</p>
    </div>
  </Modal>;
}

/* ================= MATERIAL (cruce con StockApp, solo lectura) ================= */
// Ficha de la pieza: se conserva mientras tenga algún dato (material y peso para el costo; ítem, largo o chapa para el aviso de material)
const conFicha = (s, k, patch) => { const f = { ...((s.fichas || {})[k] || {}), ...patch }, fs = { ...(s.fichas || {}) };
  Object.keys(f).forEach(x => { if (f[x] === '' || f[x] === null || f[x] === undefined || f[x] === false) delete f[x]; });
  if (!Object.keys(f).length) delete fs[k]; else fs[k] = f; return { ...s, fichas: fs }; };
// Familias de tiempo: sumar piezas a una familia (nueva si fam no tiene id) o sacarlas (famId vacío)
const ponFam = (s, ks, famId) => ks.reduce((a, k) => conFicha(a, k, { familia: famId || '' }), s);
const nuevaFam = (s, nombre, ficha, tipo, extra) => { const id = E.uid(); return [{ ...s, familias: [...(s.familias || []), { id, nombre: nombre.trim(), ...(tipo === 'union' ? { tipo, ...(extra || {}) } : {}), ...(ficha ? { ficha } : {}) }] }, id]; };
// familias por unión (25/11): texto "0:20 por unión × 6 uniones" y elegir el tipo al crear una familia
const unTxt = h => h && h.porUnion != null ? ` (${fHM(h.porUnion)} por unión × ${h.uniones} ${h.uniones === 1 ? 'unión' : 'uniones'}${h.base ? ', con base medida' : ''})` : '';
// base medida de una familia por unión: "base 0,83 h × 3 + 2 medidas (0,75 h)"
const fH2 = v => (Number(v) || 0).toLocaleString('es-AR', { maximumFractionDigits: 2 });
const baseTxt = fu => !fu ? '' : fu.base ? `base ${fH2(fu.base)} h × ${fu.basePeso}${fu.n ? ` + ${fu.n} ${fu.n === 1 ? 'medida' : 'medidas'} (${fH2(fu.medido)} h)` : ', sin medidas todavía'}` : `${fu.n} ${fu.n === 1 ? 'vez' : 'veces'}`;
const TIPOS_FAM = [['', 'Por pieza', 'el mismo tiempo por unidad'], ['union', 'Por unión (Per joint)', 'tiempo por unión soldada × uniones de cada pieza']];
function TipoFam({ v, set }) { return <div className="fichad-tipo" role="radiogroup" aria-label="Tipo de familia">{TIPOS_FAM.map(([x, l, d]) => <label key={x} className={'togb' + (v === x ? ' on' : '')} title={d}><input type="radio" name="tipofam" checked={v === x} onChange={() => set(x)} hidden />{l}</label>)}</div>; }
const fichaFam = f => { const b = {}; ['stockId', 'chapa', 'noMat', 'material'].forEach(x => { if (f[x]) b[x] = f[x]; }); if (f.corteU != null && f.corteU !== '') b.corteU = Number(f.corteU); return Object.keys(b).length ? b : null; };
// "¿Es de la familia X?": sugerencia para una pieza sin familia; solo la acepta un administrador
function SugFam({ k, nombre, chico }) {
  const { S, up, ui, pm } = useApp(); const sg = useMemo(() => k ? E.sugerirFamilia(S, k, nombre) : null, [k, nombre, S.fichas, S.familias]);
  if (!sg) return null; const h = E.historial(S, sg.como);
  return <small className={'hint sugfam' + (chico ? ' chico' : '')}>¿Es de la familia <b>{sg.fam.nombre}</b>?{E.porUnion(sg.fam) ? (() => { const fu = E.famUnion(S, sg.fam); return fu && fu.porUnion != null ? ` Lleva ${fHM(fu.porUnion)} por unión.` : ' Es por unión.'; })() : h ? ` Lleva ${fHM(h.porUnidad)} por unidad.` : ''} {pm.admin && <button type="button" className="lnk sm" onClick={e => { e.stopPropagation(); up(s => ponFam(s, [k], sg.fam.id)); ui.toast(`Sumada a la familia ${sg.fam.nombre}`); }}>Sumar a la familia</button>}</small>;
}
const fQ = q => (Math.round((Number(q) || 0) * 1000) / 1000).toLocaleString('es-AR');
const uIt = it => (it && it.unidad) || 'un';
const nomIt = it => it ? `${it.codigo ? it.codigo + ' · ' : ''}${it.descripcion || 'Ítem sin nombre'}` : '';
const EST_MAT = { falta: ['No alcanza', 'var(--bad)'], res: ['Usa material reservado', 'var(--warn)'], ok: ['Alcanza', 'var(--ok)'] };
// precio de StockApp de una ficha: "0,551 m × US$ 21,50/m · OC 0153 · 20/11/26" (y de cuántos $ salió si estaba en pesos)
const fMs = n => n ? new Date(n).toISOString().slice(0, 10) : '';
const precioTxt = ms => !ms || ms.usdU == null ? '' : `${ms.ch ? fN(ms.q * 100) + ' % de la chapa' : fQ(ms.q) + ' ' + ms.u} × ${fPlata(ms.pu)}/${ms.ch ? 'chapa' : ms.u}${ms.pr.ars ? ` (de $ ${fN(ms.pr.ars)} con dólar ${fN(ms.pr.dolar)})` : ''}${ms.pr.oc ? ' · ' + ms.pr.oc : ms.pr.mano ? ' · cargado a mano' : ''}${ms.pr.fecha ? ' · ' + fFecha(fMs(ms.pr.fecha)) : ''}`;
const consTxt = c => !c ? '' : ['m', 'cm', 'mm'].includes(c.modo) ? `${fN(c.L)} mm + ${fN(c.c)} mm de corte` : c.modo === 'barra' ? `${fN(c.L)} + ${fN(c.c)} mm de una barra de ${fN(c.lb)} mm` : c.modo === 'kg' ? 'peso por unidad de la ficha' : c.modo === 'man' ? 'escrito a mano' : '1 por pieza';
// Detalle de un ítem de material agrupado (15/12): un grupo por proyecto o caso de Post Venta, y todos los repuestos juntos (también todo Taller junto).
// Orden: Proyectos, Post Venta, Taller, Repuestos; dentro de cada clase alfabético. Cada grupo lleva su subtotal (tot) en la unidad del ítem.
const CLASE_MAT = { proy: [0, 'Proyecto'], pv: [1, 'Post Venta'], tl: [2, 'Taller'], rep: [3, 'Repuestos'] };
function gruposMat(S, piezas) {
  const m = new Map();
  piezas.forEach(p => { const pr = p.tipo === 'rep' ? null : S.proyectos.find(x => x.id === p.proyId), cl = p.tipo === 'rep' ? 'rep' : pr ? E.claseP(pr) : (p.tipo === 'pv' || p.tipo === 'tl' ? p.tipo : 'proy');
    const k = cl === 'rep' || cl === 'tl' ? cl : 'p:' + (p.proyId || '?'), nom = cl === 'rep' ? 'Repuestos' : cl === 'tl' ? 'Taller' : pr ? pr.nombre : 'Proyecto sin nombre';
    let g = m.get(k); if (!g) { g = { k, cl, nom, tot: 0, piezas: [] }; m.set(k, g); } g.tot += p.tot; g.piezas.push(p); });
  return [...m.values()].sort((a, b) => CLASE_MAT[a.cl][0] - CLASE_MAT[b.cl][0] || a.nom.localeCompare(b.nom));
}
function dondeMat(S, V, p) { const t = V.byId[p.id]; if (!t) return '—'; if (p.tipo === 'rep') { const r = V.rootOf(t); return `${r.orden || 'S/N'} · ${r.cliente || ''}`; } const pr = S.proyectos.find(x => x.id === p.proyId); return pr ? pr.nombre : 'Proyecto'; }
// 18/12: piezas recién cargadas (a mano, importadas o desglosadas) cuya ficha no tiene material: ítem de StockApp, chapa o «no consume».
// Cuenta las piezas hoja sin finalizar (un ensamblaje o grupo no: su material está en las hijas); una por código, sumando cantidades.
const conMatF = f => !!f && !!(f.stockId || f.chapa || f.noMat);
function piezasSinFicha(S, ids) {
  const nuevas = new Set(ids), kids = {}; S.tareas.forEach(t => { if (t.parentId) (kids[t.parentId] = kids[t.parentId] || []).push(t); });
  const m = new Map();
  S.tareas.forEach(t => { if (!nuevas.has(t.id) || t.parte || t.sva || t.agrupa || t.tercerizada || t.estado === 'terminada' || (kids[t.id] || []).some(x => !x.parte)) return;
    const nombre = String(t.nombre || '').replace(/\s*\(parte \d+\)\s*$/i, '').trim(), k = E.claveCod(nombre); if (!k || conMatF(E.fichaDe(S, k))) return;
    const c = Math.max(1, Number(t.cant) || 1), x = m.get(k); if (x) x.cant += c; else m.set(k, { id: t.id, k, nombre, cant: c, tipo: t.tipo, proyId: t.proyId }); });
  return [...m.values()].sort((a, b) => a.k.localeCompare(b.k, 'es', { numeric: true }));
}
// compara el estado antes y después de cargar: una sola pieza sin material → abre su ficha; varias (o lista = true) → ventana con la lista. Solo administradores (la ficha la editan ellos).
function pedirFichas(S0, S1, ui, pm, lista) {
  if (!pm || !pm.admin || !S0 || !S1) return; const viejas = new Set(S0.tareas.map(t => t.id));
  const l = piezasSinFicha(S1, S1.tareas.filter(t => !viejas.has(t.id)).map(t => t.id)); if (!l.length) return;
  if (l.length === 1 && !lista) ui.ficha({ key: l[0].k, nombre: l[0].nombre, nueva: true }); else ui.modal({ k: 'sinficha', lista: l });
}
function SinFichaDlg({ lista, onClose }) {
  const { S, V, ui, pm } = useApp();
  const G = gruposMat(S, lista.map(p => ({ ...p, tot: p.cant }))); const [ab, setAb] = useState(() => G.length ? [G[0].k] : []);
  const tog = k => setAb(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]), ok = p => conMatF(E.fichaDe(S, p.k)), nOk = lista.filter(ok).length;
  return <Modal title={`Piezas nuevas sin ficha de material · ${lista.length}`} wide onClose={onClose} foot={<><span className="mut">{nOk} de {lista.length} con material</span><span className="sp" /><button className="btn pri-b" onClick={onClose}>{nOk === lista.length ? 'Listo' : 'Más tarde'}</button></>}>
    <p className="mut">Se cargaron sin material en la ficha. Elegí en cada una el ítem de StockApp, «Sale de chapa» o «No consume material». Las que dejes para más tarde siguen en Material → «Piezas sin ficha de material».</p>
    <div className="sfd">{G.map(g => { const on = ab.includes(g.k), nk = g.piezas.filter(ok).length; return <div key={g.k} className="sfd-g">
      <button type="button" className={'matg sfd-h ' + g.cl} aria-expanded={on} onClick={() => tog(g.k)}><span className="car">{on ? '▾' : '▸'}</span> {g.cl !== 'rep' && g.cl !== 'tl' && <span className="matg-c">{CLASE_MAT[g.cl][1]}</span>}<b>{g.nom}</b><small className="mut"> · {g.piezas.length} {g.piezas.length === 1 ? 'pieza' : 'piezas'}{nk ? ` · ${nk} con material` : ''}</small></button>
      {on && <div className="matsf-l">{g.piezas.map(p => <div key={p.k} className={'matsf-f' + (ok(p) ? ' sfd-ok' : '')}><span><b>{p.nombre}</b><small className="mut"> · {fN(p.cant)} u.{g.cl === 'rep' || g.cl === 'tl' ? ' · ' + dondeMat(S, V, p).replace(/\s*·\s*$/, '') : ''}</small></span>
        {ok(p) ? <span className="sfd-ya">✓ Material cargado <button className="lnk sm" onClick={() => ui.ficha({ key: p.k, nombre: p.nombre })}>Ver ficha</button></span> : pm.admin && <button className="btn sm pri-b" onClick={() => ui.ficha({ key: p.k, nombre: p.nombre, nueva: true })}>✎ Cargar ficha</button>}</div>)}</div>}
    </div>; })}</div>
  </Modal>;
}

// botón del encabezado: cantidad de ítems que no alcanzan (rojo) o que usan material reservado (ámbar)
function MatBtn() {
  const { stock, NE, ui } = useApp(); if (!stock) return null;
  const f = NE ? NE.n.falta : 0, r = NE ? NE.n.res : 0, sf = NE ? new Set(NE.sinFicha.map(p => p.k)).size : 0;
  const cls = stock.error ? 'gris' : f ? 'bad' : r ? 'warn' : 'ok';
  const tit = stock.error ? 'Material: no se puede leer el stock de StockApp con este usuario' : `Material para lo que falta fabricar: ${f} ${f === 1 ? 'ítem no alcanza' : 'ítems no alcanzan'}, ${r} ${r === 1 ? 'usa' : 'usan'} material reservado${sf ? `, ${sf} ${sf === 1 ? 'pieza' : 'piezas'} sin ficha` : ''}`;
  return <button className={'btn matb ' + cls} onClick={() => ui.modal({ k: 'material' })} title={tit} aria-label={tit}>
    <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h18M3 12h18M3 17h18M6 5v4M10 10v4M15 15v4" /></svg><b>{stock.error ? '—' : f || r || '✓'}</b></button>;
}
// Alerta flotante cuando algún ítem no alcanza: aparece sobre la app hasta que la veas o la pospongas.
// "Ahora no" la oculta hasta mañana o hasta que se sume otro ítem que no alcanza.
const MAT_AL_K = 'produccionapp-mat-alerta';
function MatAlerta() {
  const { NE, ui } = useApp(); const [, rep] = useState(0);
  if (!NE || !NE.n.falta) return null;
  const fl = NE.L.filter(r => r.est === 'falta'), sig = fl.map(r => r.it.id).sort().join('|'), hoy = E.today();
  let g = {}; try { g = JSON.parse(localStorage.getItem(MAT_AL_K) || '{}'); } catch (e) { }
  const vistos = new Set((g.sig || '').split('|'));
  if (g.dia === hoy && fl.every(r => vistos.has(r.it.id))) return null;
  const posponer = () => { try { localStorage.setItem(MAT_AL_K, JSON.stringify({ sig, dia: hoy })); } catch (e) { } rep(x => x + 1); };
  return <div className="matal" role="alert">
    <div className="matal-h"><span className="matal-ic" aria-hidden="true">!</span><b>Falta material</b><button className="btn ghost sm" onClick={posponer} aria-label="Cerrar la alerta">✕</button></div>
    <p>{fl.length === 1 ? 'Un ítem no alcanza' : `${fl.length} ítems no alcanzan`} para lo que está cargado para fabricar, aunque se use lo reservado:</p>
    <ul>{fl.slice(0, 4).map(r => <li key={r.it.id}><b>{nomIt(r.it)}</b> · faltan {fQ(r.nec - r.stock)} {uIt(r.it)}{r.ped ? ' · pedido en curso' : ''}</li>)}{fl.length > 4 && <li className="mut">y {fl.length - 4} más</li>}</ul>
    <div className="matal-b"><button className="btn" onClick={posponer}>Ahora no</button><button className="btn danger-b" onClick={() => { posponer(); ui.modal({ k: 'material' }); }}>Ver detalle</button></div>
  </div>;
}
function MaterialDlg({ onClose }) { return <Modal title="Material para lo que falta fabricar" wide onClose={onClose}><MaterialVista /></Modal>; }
// tarjeta plegable de Producción: solo los ítems con problemas y lo que falta cargar
function MaterialCard() {
  const { stock, NE, ui, pm } = useApp(); const [ab, setAb] = useState(() => prefG('mat-card', true)); const tog = () => { setAb(!ab); guardaG('mat-card', !ab); };
  if (!stock || !(pm.admin || pm.rep || pm.proy)) return null;
  return <section className="card matc"><div className="sec-h"><button className="dgrp-t" aria-expanded={ab} onClick={tog}><span className="car">{ab ? '▾' : '▸'}</span><h2>Material</h2></button>
    <div className="row"><button className="btn sm" onClick={() => ui.modal({ k: 'material' })}>Ver todo</button></div></div>
    {ab && <MaterialVista corta />}</section>;
}
function MaterialVista({ corta }) {
  const { S, V, ui, pm, stock, NE } = useApp(); const [fil, setFil] = useState('prob'); const [ab, setAb] = useState([]); const [imp, setImp] = useState(null); const [verSF, setVerSF] = useState(false); const [abG, setAbG] = useState([]); const [orden, setOrden0] = useState(() => prefG('mat-orden', 'mat'));
  const setOrden = o => { setOrden0(o); guardaG('mat-orden', o); }, togG = k => setAbG(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]);
  if (!stock) return null;
  if (stock.error) return <p className="note">{stock.error === 'sinacceso' ? 'Con este usuario no se puede leer el stock de StockApp. Para ver el aviso de material, pedí que te agreguen como usuario en StockApp (alcanza con un usuario de consulta).' : 'No se pudo leer el stock de StockApp: ' + (stock.msg || 'error de conexión')}</p>;
  if (!NE) return <p className="mut">Leyendo el stock de StockApp…</p>;
  const tog = id => setAb(a => a.includes(id) ? a.filter(x => x !== id) : [...a, id]);
  const L = NE.L.filter(r => fil === 'todo' || (fil === 'prob' ? r.est !== 'ok' : r.est === fil));
  const porProy = !corta && orden === 'proy';
  // Ordenar por proyecto (15/12): un renglón por proyecto / caso de Post Venta, Taller y Repuestos, con los ítems que necesita; el estado del ítem es el general (todo lo cargado contra el stock)
  const ORDM = { falta: 0, res: 1, ok: 2 };
  const P = porProy ? (() => { const m = new Map(); L.forEach(r => gruposMat(S, r.piezas).forEach(g => { let x = m.get(g.k); if (!x) { x = { ...g, mats: [], np: 0 }; delete x.piezas; m.set(g.k, x); } x.mats.push({ r, tot: g.tot, piezas: g.piezas }); x.np += g.piezas.length; }));
    return [...m.values()].map(x => ({ ...x, mats: x.mats.sort((a, b) => ORDM[a.r.est] - ORDM[b.r.est] || nomIt(a.r.it).localeCompare(nomIt(b.r.it))), est: x.mats.reduce((e, mm) => ORDM[mm.r.est] < ORDM[e] ? mm.r.est : e, 'ok') }))
      .sort((a, b) => CLASE_MAT[a.cl][0] - CLASE_MAT[b.cl][0] || a.nom.localeCompare(b.nom)); })() : [];
  const filasP = (piezas, u, rep) => piezas.map(p => <tr key={p.id}><td>{p.nombre}{rep && <small className="mut matg-ov"> · {dondeMat(S, V, p)}</small>}</td><td className="mut">{p.estado === 'proximo' ? 'próximo a realizar' : 'pendiente'}</td><td className="num">{fN(p.cant)}</td><td>{fQ(p.c.q)} {u} <small className="mut">({consTxt(p.c)})</small></td><td className="num"><b>{fQ(p.tot)}</b> {u}</td>
    {pm.admin && <td><button className="btn sm" onClick={() => cargar(p)}>Ficha</button></td>}</tr>);
  const cabP = <thead><tr><th>Pieza</th><th>Estado</th><th className="num">Cant.</th><th>Consumo por unidad</th><th className="num">Total</th>{pm.admin && <th></th>}</tr></thead>;
  const notaIt = (r, u) => <>{r.est === 'res' && <p className="note">Alcanza solo usando material reservado en StockApp: {(r.it.reservas || []).map(x => `${fQ(x.cantidad)} ${u} para ${x.destino}`).join(' · ')}. Faltan {fQ(r.nec - r.libre)} {u} de material libre: si lo usás, hay que reponerlo.</p>}
    {r.est === 'falta' && <p className="note bad">Faltan {fQ(r.nec - r.stock)} {u} aunque se use todo lo reservado.{r.ped ? ' Hay un pedido en curso en StockApp.' : ''}</p>}</>;
  const agrupa = l => { const m = new Map(); l.forEach(p => { let x = m.get(p.k); if (!x) { x = { k: p.k, nombre: p.nombre, cant: 0, donde: new Set(), it: p.it }; m.set(p.k, x); } x.cant += p.cant; x.donde.add(dondeMat(S, V, p)); }); return [...m.values()].sort((a, b) => a.k.localeCompare(b.k)); };
  const SF = agrupa(NE.sinFicha), SC = agrupa(NE.sinConsumo), NI = agrupa(NE.noIt);   // para los contadores (una por código)
  const cargar = x => ui.ficha({ key: x.k, nombre: x.nombre });   // se abre encima: al cerrarla sigue la ventana de material
  const filaSF = (x, conDonde) => <div key={x.k} className="matsf-f"><span><b>{x.nombre}</b><small className="mut"> · {fN(x.cant)} u.{conDonde ? ' · ' + [...x.donde].join(', ') : ''}</small></span>{pm.admin && <button className="btn sm" onClick={() => cargar(x)}>Cargar ficha</button>}</div>;
  // 18/12: en la ventana completa, las piezas de cada lista van agrupadas por proyecto / caso de Post Venta / Taller / Repuestos (plegables, cerradas al entrar); la tarjeta corta sigue en una lista
  const lista = (tit, raw, txt, key) => { const l = agrupa(raw); if (!l.length) return null;
    const G = corta ? [] : gruposMat(S, raw.map(p => ({ ...p, tot: p.cant })));
    return <div className="matsf"><b>{tit} <small className="mut">{l.length}</small></b><span className="mut">{txt}</span>
      {corta ? <><div className="matsf-l">{l.slice(0, 6).map(x => filaSF(x, true))}</div>{l.length > 6 && <span className="mut">y {l.length - 6} más (Ver todo)</span>}</>
        : <div className="sfd">{G.map(g => { const gk = key + '|' + g.k, on = abG.includes(gk), gl = agrupa(g.piezas); return <div key={g.k} className="sfd-g">
          <button type="button" className={'matg sfd-h ' + g.cl} aria-expanded={on} onClick={() => togG(gk)}><span className="car">{on ? '▾' : '▸'}</span> {g.cl !== 'rep' && g.cl !== 'tl' && <span className="matg-c">{CLASE_MAT[g.cl][1]}</span>}<b>{g.nom}</b><small className="mut"> · {gl.length} {gl.length === 1 ? 'pieza' : 'piezas'}</small></button>
          {on && <div className="matsf-l">{gl.map(x => filaSF(x, g.cl === 'rep' || g.cl === 'tl'))}</div>}</div>; })}</div>}</div>; };
  // planilla para completar: todas las piezas pendientes (una fila por código) con lo que ya tienen cargado, más la lista de ítems de StockApp
  const planilla = () => { if (!window.XLSX) { ui.toast('No se pudo cargar el generador de Excel'); return; } const X = window.XLSX, wb = X.utils.book_new(), IT = new Map(stock.items.map(i => [i.id, i]));
    const todas = agrupa([...NE.sinFicha, ...NE.sinConsumo, ...NE.noIt, ...NE.chapa, ...NE.L.flatMap(r => r.piezas)]);
    const filas = todas.map(x => { const f = E.fichaDe(S, x.k) || {}, it = IT.get(f.stockId); return { 'Código': x.k.toUpperCase(), 'Descripción': x.nombre.replace(/^TPF[\w\-./]*\s*/i, ''), 'Ítem StockApp': it ? it.codigo || '' : '', 'Largo plano (mm)': f.largoU ?? '', 'Corte (mm)': f.corteU ?? '', 'Chapa (nesting)': f.chapa ? 'Sí' : '', 'Sin material': f.noMat ? 'Sí' : '', 'Cant. pendiente': x.cant }; });
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet(filas), 'Fichas');
    X.utils.book_append_sheet(wb, X.utils.json_to_sheet([...stock.items].sort((a, b) => (a.codigo || '').localeCompare(b.codigo || '')).map(i => ({ 'Código': i.codigo || '', 'Descripción': i.descripcion || '', Formato: i.formato || '', Unidad: i.unidad || '', Stock: i.stock }))), 'Ítems StockApp');
    saveFile(`fichas-material-${E.today()}.xlsx`, X.write(wb, { type: 'array', bookType: 'xlsx' }), ui.toast); };
  const leer = e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; if (!window.XLSX) { ui.toast('No se pudo cargar el lector de Excel'); return; }
    const fr = new FileReader(); fr.onload = () => { try { const wb = window.XLSX.read(fr.result, { type: 'array' }); const h = wb.Sheets[wb.SheetNames.find(n => n.trim().toLowerCase() === 'fichas') || wb.SheetNames[0]];
      setImp({ archivo: f.name, rows: window.XLSX.utils.sheet_to_json(h, { defval: '' }) }); } catch (err) { ui.toast('No se pudo leer el archivo. Tiene que ser .xlsx'); } }; fr.readAsArrayBuffer(f); };
  const n = NE.n;
  return <div className="matv">
    <div className="matk">
      <button className={'matk-i bad' + (fil === 'falta' ? ' on' : '')} onClick={() => setFil(fil === 'falta' ? 'prob' : 'falta')}><b>{n.falta}</b><span>No alcanza</span></button>
      <button className={'matk-i warn' + (fil === 'res' ? ' on' : '')} onClick={() => setFil(fil === 'res' ? 'prob' : 'res')}><b>{n.res}</b><span>Usa material reservado</span></button>
      <button className={'matk-i ok' + (fil === 'ok' ? ' on' : '')} onClick={() => setFil(fil === 'ok' ? 'prob' : 'ok')}><b>{n.ok}</b><span>Alcanza</span></button>
      <div className="matk-i gris"><b>{SF.length + SC.length + NI.length}</b><span>{SF.length + SC.length + NI.length === 1 ? 'Pieza sin verificar' : 'Piezas sin verificar'}</span></div>
    </div>
    {!corta && <p className="mut">Cuenta las piezas pendientes y próximas a realizar: cantidad × consumo por unidad (largo del plano + corte de serrucho). Las que ya están En proceso no suman: se toma que su material ya salió del depósito{NE.enCurso ? ` (hoy son ${NE.enCurso}; si alguna no tiene el egreso cargado en StockApp, el stock real es menor)` : ''}. No entran las piezas de chapa ({new Set(NE.chapa.map(p => p.k)).size}), que se controlan con el nesting, las marcadas "no consume material" ({NE.noMat}) ni las tercerizadas. Libre = stock − reservado en StockApp.</p>}
    {!corta && <div className="togs tops"><button className={'togb' + (fil === 'prob' ? ' on' : '')} onClick={() => setFil('prob')}>Con problemas <small>{n.falta + n.res}</small></button><button className={'togb' + (fil === 'todo' ? ' on' : '')} onClick={() => setFil('todo')}>Todos <small>{NE.L.length}</small></button>
      <span className="mut matord-l">Ordenar por:</span><button className={'togb' + (orden !== 'proy' ? ' on' : '')} onClick={() => setOrden('mat')}>Material</button><button className={'togb' + (orden === 'proy' ? ' on' : '')} onClick={() => setOrden('proy')}>Proyecto</button></div>}
    {L.length === 0 ? <Vacio chico ic="ok" t={NE.L.length ? (fil === 'prob' ? 'Alcanza el material para todo lo cargado' : 'Ningún ítem en este grupo') : 'Todavía no hay piezas con ficha de material'}>{NE.L.length ? 'Según el stock actual de StockApp y las fichas cargadas.' : 'Cargá en cada pieza el ítem de StockApp y el largo del plano.'}</Vacio>
      : porProy ? <div className="scroll"><table className="tt tmat tmatpr"><thead><tr><th>Estado</th><th>Proyecto / Repuestos</th><th className="num">Ítems</th><th className="num">No alcanzan</th><th className="num">Piezas</th></tr></thead>
        <tbody>{P.map(g => { const gk = 'p|' + g.k, on = abG.includes(gk), nf = g.mats.filter(mm => mm.r.est === 'falta').length, nr = g.mats.filter(mm => mm.r.est === 'res').length; return <React.Fragment key={g.k}>
          <tr className={'matr ' + g.est} onClick={() => togG(gk)}><td><span className="matdot" style={{ background: EST_MAT[g.est][1] }} />{EST_MAT[g.est][0]}</td>
            <td><span className="car">{on ? '▾' : '▸'}</span> {g.cl !== 'rep' && g.cl !== 'tl' && <span className="matg-c">{CLASE_MAT[g.cl][1]}</span>}<b>{g.nom}</b></td>
            <td className="num" data-l="Ítems">{g.mats.length}</td><td className={'num' + (nf ? ' c-bad' : '')} data-l="No alcanzan"><b>{nf}</b>{nr ? <small className="c-warn"> + {nr} con reservado</small> : null}</td><td className="num" data-l="Piezas">{g.np}</td></tr>
          {on && <tr className="matdet"><td colSpan={5}>
            <table className="tt tmat tmatpi"><thead><tr><th>Estado</th><th>Ítem de StockApp</th><th className="num">Necesita acá</th><th className="num">Necesita en total</th><th className="num">Libre</th><th className="num">Diferencia</th></tr></thead>
              <tbody>{g.mats.map(mm => { const r = mm.r, u = uIt(r.it), mk = gk + '|' + r.it.id, mon = abG.includes(mk); return <React.Fragment key={r.it.id}>
                <tr className={'matr ' + r.est} onClick={() => togG(mk)}><td><span className="matdot" style={{ background: EST_MAT[r.est][1] }} />{EST_MAT[r.est][0]}</td>
                  <td><span className="car">{mon ? '▾' : '▸'}</span> <b>{nomIt(r.it)}</b>{r.ped && <span className="tag">pedido en curso</span>}<small className="mut"> · {mm.piezas.length} {mm.piezas.length === 1 ? 'pieza' : 'piezas'}</small></td>
                  <td className="num" data-l="Necesita acá"><b>{fQ(mm.tot)}</b> {u}</td><td className="num" data-l="En total">{fQ(r.nec)} {u}</td><td className="num" data-l="Libre">{fQ(r.libre)}</td>
                  <td className={'num ' + (r.dif < 0 ? 'c-bad' : 'c-ok')} data-l="Diferencia"><b>{r.dif > 0 ? '+' : ''}{fQ(r.dif)}</b> {u}</td></tr>
                {mon && <tr className="matdet"><td colSpan={6}>{notaIt(r, u)}{mm.tot < r.nec - 1e-9 && <p className="mut matpi-n">El resto ({fQ(r.nec - mm.tot)} {u}) lo necesitan otros proyectos o repuestos.</p>}
                  <table className="tt tdg tmatg">{cabP}<tbody>{filasP(mm.piezas, u, g.cl === 'rep')}</tbody></table></td></tr>}
              </React.Fragment>; })}</tbody></table></td></tr>}
        </React.Fragment>; })}</tbody></table></div>
      : <div className="scroll"><table className="tt tmat"><thead><tr><th>Estado</th><th>Ítem de StockApp</th><th className="num">Necesita</th><th className="num">Stock</th><th className="num">Reservado</th><th className="num">Libre</th><th className="num">Diferencia</th></tr></thead>
        <tbody>{L.map(r => { const u = uIt(r.it), on = ab.includes(r.it.id); return <React.Fragment key={r.it.id}>
          <tr className={'matr ' + r.est} onClick={() => tog(r.it.id)}><td><span className="matdot" style={{ background: EST_MAT[r.est][1] }} />{EST_MAT[r.est][0]}</td>
            <td><span className="car">{on ? '▾' : '▸'}</span> <b>{nomIt(r.it)}</b>{r.ped && <span className="tag">pedido en curso</span>}<small className="mut"> · {r.piezas.length} {r.piezas.length === 1 ? 'pieza' : 'piezas'}</small></td>
            <td className="num" data-l="Necesita"><b>{fQ(r.nec)}</b> {u}</td><td className="num" data-l="Stock">{fQ(r.stock)}</td><td className="num" data-l="Reservado">{r.res ? fQ(r.res) : '—'}</td><td className="num" data-l="Libre">{fQ(r.libre)}</td>
            <td className={'num ' + (r.dif < 0 ? 'c-bad' : 'c-ok')} data-l="Diferencia"><b>{r.dif > 0 ? '+' : ''}{fQ(r.dif)}</b> {u}</td></tr>
          {on && <tr className="matdet"><td colSpan={7}>
            {notaIt(r, u)}
            <table className="tt tdg tmatg">{cabP}
              {gruposMat(S, r.piezas).map(g => { const gk = 'm|' + r.it.id + '|' + g.k, gab = abG.includes(gk); return <tbody key={g.k}>
                <tr className={'matg ' + g.cl} onClick={() => togG(gk)}><td colSpan={pm.admin ? 6 : 5}><span className="car">{gab ? '▾' : '▸'}</span> {g.cl !== 'rep' && g.cl !== 'tl' && <span className="matg-c">{CLASE_MAT[g.cl][1]}</span>}<b>{g.nom}</b><small className="mut"> · {g.piezas.length} {g.piezas.length === 1 ? 'pieza' : 'piezas'} · </small><b>{fQ(g.tot)}</b> {u}</td></tr>
                {gab && filasP(g.piezas, u, g.cl === 'rep')}</tbody>; })}</table></td></tr>}
        </React.Fragment>; })}</tbody></table></div>}
    {lista('Piezas sin ficha de material', NE.sinFicha, 'Pendientes sin ítem de StockApp: no se puede saber si alcanza el material. Si una pieza no consume material de stock (plegado, pulido, armado…), marcalo en su ficha y deja de aparecer acá.', 'sf')}
    {lista('Falta el largo', NE.sinConsumo, 'Tienen el ítem pero no el largo del plano (o el peso, si el ítem va en kg).', 'sc')}
    {lista('El ítem ya no existe en StockApp', NE.noIt, 'Se borró en StockApp: elegí otro en la ficha.', 'ni')}
    {!corta && pm.admin && <div className="row matimp"><button className="btn" onClick={planilla} title="Planilla con todas las piezas pendientes para completar ítem y largo en Excel">Descargar planilla para completar (.xlsx)</button>
      <label className="btn">Importar fichas (.xlsx)<input type="file" accept=".xlsx,.xls" hidden onChange={leer} /></label></div>}
    {imp && <ImportFichas d={imp} onClose={() => setImp(null)} />}
  </div>;
}
// Importar fichas: columnas Código, Ítem StockApp (código de StockApp), Largo plano (mm), Corte (mm), Chapa (nesting) y Sin material. Solo cambia esos datos de la ficha.
// Lee la hoja Fichas (filas como objetos por título de columna). Columnas por el comienzo del título: Código, Ítem, Largo, Corte, Chapa, Sin material / No consume.
// Celda vacía = no se toca lo que ya tenía la ficha; "Sí" / "No" marcan o desmarcan. Devuelve solo las piezas en las que algo cambia (cambian) y cuántas ya estaban iguales.
function leerFichas(S, rows, items) {
  const IT = items ? new Map(items.map(i => [(i.codigo || '').trim().toUpperCase(), i])) : null, col = (r, ...ns) => { const k = Object.keys(r).find(x => ns.some(n => x.trim().toLowerCase().startsWith(n))); return k ? r[k] : ''; };
  const ok = [], err = [], vistos = new Set(); let iguales = 0, sinStock = 0;
  rows.forEach((r, i) => { const cod = String(col(r, 'código', 'codigo')).trim(); if (!cod) return; const k = E.claveCod(cod), ic = String(col(r, 'ítem', 'item')).trim().toUpperCase();
    const sn = v => { const x = String(v).trim(); return !x ? null : /^(s[ií]|x|1|true)$/i.test(x); }, largo = xNum(col(r, 'largo')), corte = xNum(col(r, 'corte')), chapa = sn(col(r, 'chapa')), noMat = sn(col(r, 'sin material', 'no consume'));
    if (!ic && largo == null && corte == null && chapa == null && noMat == null) return;
    let it = null; if (ic) { if (!IT) sinStock++; else { it = IT.get(ic); if (!it) { err.push(`Fila ${i + 2}: ${cod} → el ítem ${ic} no existe en StockApp`); return; } } }
    const ant = E.fichaDe(S, k) || {};
    const patch = { ...(it ? { stockId: it.id } : {}), ...(largo != null ? { largoU: largo } : {}), ...(corte != null ? { corteU: corte } : {}), ...(chapa != null ? { chapa } : {}), ...(noMat != null ? { noMat } : {}) };
    if (!Object.keys(patch).length) return;
    if (vistos.has(k)) return; vistos.add(k);
    if (Object.keys(patch).every(x => (ant[x] ?? (x === 'chapa' || x === 'noMat' ? false : null)) === patch[x])) { iguales++; return; }   // ya estaba igual: no se repite
    ok.push({ k, cod, patch, it, ya: !!(ant.stockId || ant.largoU || ant.chapa || ant.noMat) }); });
  return { ok, err, iguales, sinStock };
}
function ImportFichas({ d, onClose }) {
  const { S, up, ui, stock } = useApp();
  const R = useMemo(() => leerFichas(S, d.rows, stock && stock.items), [d, stock, S.fichas]);
  const aplicar = () => { up(s => R.ok.reduce((a, x) => conFicha(a, x.k, x.patch), s)); ui.toast(`Fichas actualizadas: ${R.ok.length} ${R.ok.length === 1 ? 'pieza' : 'piezas'}`); onClose(); };
  return <Modal title="Importar fichas de material" onClose={onClose} foot={<><span className="mut">{d.archivo}</span><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!R.ok.length} onClick={aplicar}>Aplicar a {R.ok.length} {R.ok.length === 1 ? 'pieza' : 'piezas'}</button></>}>
    <p><b>{R.ok.length}</b> {R.ok.length === 1 ? 'pieza cambia' : 'piezas cambian'}{R.ok.filter(x => x.ya).length ? ` (${R.ok.filter(x => x.ya).length} ya tenían datos: se actualizan)` : ''}{R.iguales ? ` · ${R.iguales} ya estaban iguales (no se tocan)` : ''}. Solo se cambian ítem, largo, corte, chapa y sin material; el material y el peso para el costo quedan como estaban. Se deshace con Ctrl+Z.</p>
    {R.err.length > 0 && <div className="note bad">{R.err.slice(0, 15).map(e => <div key={e}>{e}</div>)}{R.err.length > 15 && <div>y {R.err.length - 15} más</div>}</div>}
    <div className="scroll"><table className="tt"><thead><tr><th>Código</th><th>Ítem</th><th className="num">Largo mm</th><th className="num">Corte mm</th><th>Chapa</th><th>Sin material</th></tr></thead>
      <tbody>{R.ok.slice(0, 200).map(x => <tr key={x.k}><td>{x.cod}{x.ya && <small className="mut"> · reemplaza</small>}</td><td>{x.it ? nomIt(x.it) : <span className="mut">—</span>}</td><td className="num">{x.patch.largoU ?? '—'}</td><td className="num">{x.patch.corteU ?? <span className="mut">auto</span>}</td><td>{x.patch.chapa ? 'Sí' : ''}</td><td>{x.patch.noMat ? 'Sí' : ''}</td></tr>)}</tbody></table></div>
  </Modal>;
}
// línea de la ficha de Tiempos y Costos: a qué ítem de StockApp va y cuánto consume
function FichaStockLinea({ k, nombre }) {
  const { S, ui, pm, stock } = useApp(); const f = E.fichaDe(S, k) || {}; const it = stock && stock.items ? stock.items.find(i => i.id === f.stockId) : null, c = E.consumoU(S, f, it);
  return <span className="mut fstk">{f.chapa ? <>Material: sale de chapa (nesting){it ? <> · <b>{nomIt(it)}</b>{f.rectA > 0 && f.rectB > 0 ? ` · rectángulo ${fN(f.rectA)} × ${fN(f.rectB)} mm` : f.pesoU ? ` · ${fN(f.pesoU)} kg por unidad` : ' · falta el rectángulo o el peso'}</> : ''}.</> : f.noMat ? 'No consume material de stock.' : f.stockId ? <>StockApp: <b>{it ? nomIt(it) : stock && stock.items ? 'ítem borrado en StockApp' : 'ítem vinculado'}</b>{c ? ` · consume ${fQ(c.q)} ${uIt(it)} por unidad (${consTxt(c)})` : f.largoU ? ` · largo ${fN(f.largoU)} mm` : ' · falta el largo'}</> : 'Sin ítem de StockApp (no entra al aviso de material).'}{f.deFam && <span className="tag fam">de la familia</span>}
    {E.fichaOps(S, k).length > 0 && <span className="fops-res"> · Operaciones: {E.fichaOps(S, k).map(o => (o.nom ? o.nom + ' · ' : '') + operName(S, o.operacionId) + (Number(o.hhU) > 0 ? ` (${fHM(o.hhU)})` : '')).join(' → ')}</span>}
    <button type="button" className="btn sm" onClick={() => ui.ficha({ key: k, nombre })}>{pm.admin ? '✎ Editar ficha' : 'Ver ficha'}</button></span>;
}
// Ficha de la pieza completa: ítem de StockApp, largo del plano, corte, chapa, y material y peso para el costo
function FichaDlg({ k, nombre, nueva, onClose }) {
  const { S, up, ui, pm, stock, STK } = useApp(); const f0 = E.fichaPropia(S, k) || {};
  const [f, setF] = useState({ stockId: f0.stockId || '', largoU: f0.largoU ?? '', corteU: f0.corteU ?? '', chapa: !!f0.chapa, noMat: !!f0.noMat, consumoU: f0.consumoU ?? '', material: f0.material || '', pesoU: f0.pesoU ?? '', uniones: f0.uniones ?? '', rectA: f0.rectA ?? '', rectB: f0.rectB ?? '' });
  const [q, setQ] = useState(''); const set = p => setF(x => ({ ...x, ...p }));
  const [fops, setFops] = useState(() => (Array.isArray(f0.ops) ? f0.ops : []).map(o => ({ operacionId: o.operacionId || '', nom: o.nom || '', hhU: o.hhU ?? '' })));   // 17/12: operaciones por defecto, en orden
  // familia de tiempo: la pieza comparte el tiempo y, si no elige otro, el material de la familia (el largo y el peso son de cada pieza)
  const FAMS = famOrden(S), sgF = useMemo(() => !f0.familia ? E.sugerirFamilia(S, k, nombre) : null, []);
  const [famId, setFamId] = useState(f0.familia || ''); const [famNueva, setFamNueva] = useState(''); const [tipoNueva, setTipoNueva] = useState('');
  const fam = FAMS.find(x => x.id === famId) || null, esUn = famId === '+' ? tipoNueva === 'union' : E.porUnion(fam), fb = fam && fam.ficha && (fam.ficha.stockId || fam.ficha.chapa || fam.ficha.noMat) ? fam.ficha : null;
  const [usarFam, setUsarFam] = useState(() => !E.matPropio(f0)); const conFam = !!fb && usarFam;
  const [paraFam, setParaFam] = useState(false);
  const [abMat, setAbMat] = useState(() => !conFam && !f0.stockId && !f0.chapa && !f0.noMat);   // el selector de material se abre solo si todavía no hay material elegido
  const fv = conFam ? { ...f, stockId: fb.stockId || '', chapa: !!fb.chapa, noMat: !!fb.noMat, corteU: f.corteU === '' && fb.corteU != null ? fb.corteU : f.corteU } : f;   // lo que vale para la pieza
  const items = stock && stock.items ? stock.items : [], it = items.find(i => i.id === fv.stockId);
  // lo que quedó elegido, a la vista arriba de la ficha (desplegable como la familia)
  const matTxt = fv.noMat ? 'No consume material de stock' : fv.chapa ? 'Sale de chapa (nesting)' + (it ? ' · ' + nomIt(it) : ' · falta elegir la chapa') : it ? nomIt(it) + ' · ' + uIt(it) : fv.stockId ? 'Ítem de StockApp (no se encuentra)' : '';
  const qq = q.trim().toLowerCase(), lst = items.filter(i => !qq || `${i.codigo} ${i.descripcion} ${i.formato || ''}`.toLowerCase().includes(qq)).sort((a, b) => (a.codigo || '').localeCompare(b.codigo || '')).slice(0, 80);
  const num = v => v === '' || v == null ? null : Number(v);
  const ff = { ...fv, uniones: num(f.uniones), largoU: num(f.largoU), corteU: fv.corteU === '' || fv.corteU == null ? null : Number(fv.corteU), consumoU: num(f.consumoU), pesoU: num(f.pesoU), rectA: num(f.rectA), rectB: num(f.rectB), material: f.material || (fam && fam.ficha && fam.ficha.material) || '' };
  const c = !fv.chapa && !fv.noMat && it ? E.consumoU(S, ff, it) : null, u = uIt(it);
  const ms = !fv.noMat ? E.matStock(S, ff, STK) : null, pU = E.pesoUDe(S, ff, it);
  // Chapa por unidad (03/12): los dos lados del rectángulo de corte dan la fracción de chapa que ocupa la pieza (el costo sale de ahí; sin ellos, del peso)
  const rectUI = fv.chapa && it ? <div className="fichad-rect">
    {E.esKgU(u) ? <p className="mut">Esta chapa se cuenta en kg: el costo sale del peso por unidad (abajo).</p> : <>
      <div className="dos">
        <label>Rectángulo de corte: lado 1 (mm)<input type="number" min="0" step="0.1" disabled={!pm.admin} value={f.rectA} onChange={e => set({ rectA: e.target.value })} placeholder="por ejemplo 250" /></label>
        <label>Lado 2 (mm)<input type="number" min="0" step="0.1" disabled={!pm.admin} value={f.rectB} onChange={e => set({ rectB: e.target.value })} placeholder="por ejemplo 180" /></label>
      </div>
      {ms && ms.ch ? <p className={ms.ch.entra ? 'mut' : 'note bad'}>{ms.ch.entra ? <>Ocupa el <b>{fN(ms.ch.base * 100)} %</b> de la chapa ({fN(ms.ch.a)} × {fN(ms.ch.b)} mm de {fN(ms.ch.A)} × {fN(ms.ch.L)} mm){ms.ch.sob > 0 ? <> + {fN(ms.ch.sob)} % de sobrante de Configuración = <b>{fN(ms.ch.frac * 100)} %</b></> : ''}.</> : <>El rectángulo de {fN(ms.ch.a)} × {fN(ms.ch.b)} mm no entra en la chapa de {fN(ms.ch.A)} × {fN(ms.ch.L)} mm: revisá los lados.</>}</p>
        : ms && ms.falta && Number(ff.rectA) > 0 && Number(ff.rectB) > 0 ? <p className="note">Falta {ms.falta}: cargalo en StockApp para calcular la fracción de chapa.</p>
        : <p className="mut">Cargá los dos lados del rectángulo que contempla el desperdicio de la pieza: el costo sale de la fracción de chapa que ocupa. Sin ellos se usa el peso por unidad.</p>}</>}
  </div> : null;
  // la chapa guarda su ítem solo para el costo (no entra al aviso de material)
  const guardar = () => {
    if (famId === '+' && !famNueva.trim()) { ui.toast('Poné el nombre de la familia nueva'); return; }
    if (esUn && !(Number(f.uniones) > 0)) { ui.toast('Cargá cuántas uniones tiene la pieza'); return; }
    const propio = { ...ff, material: f.material, corteU: f.corteU === '' ? null : Number(f.corteU), stockId: fv.noMat ? '' : fv.stockId, ...(fv.chapa || fv.noMat ? { largoU: null, corteU: null, consumoU: null } : {}), ...(!fv.chapa ? { rectA: null, rectB: null } : {}) };
    if (conFam) Object.assign(propio, { stockId: '', chapa: false, noMat: false });   // hereda el material de la familia
    const aFam = !conFam && !!fichaFam(propio) && (famId === '+' || (!!famId && (paraFam || !fb)));   // el material de esta pieza pasa a ser el de la familia
    up(s => { let a = s, id = famId;
      if (famId === '+') [a, id] = nuevaFam(a, famNueva, aFam ? fichaFam(propio) : null, tipoNueva);
      else if (aFam) a = { ...a, familias: (a.familias || []).map(x => x.id === id ? { ...x, ficha: fichaFam(propio) } : x) };
      return conFicha(a, k, { ...propio, ...(aFam ? { stockId: '', chapa: false, noMat: false, material: '' } : {}), familia: id || '', ops: fops.filter(o => o.operacionId).map(o => ({ operacionId: o.operacionId, ...(E.limpiaProc(o.nom) ? { nom: E.limpiaProc(o.nom) } : {}), hhU: Number(String(o.hhU).replace(',', '.')) > 0 ? Math.round(Number(String(o.hhU).replace(',', '.')) * 1000) / 1000 : null })) }); });
    ui.toast(famId === '+' ? `Ficha guardada · familia ${famNueva.trim()} creada` : 'Ficha guardada'); onClose(); };
  return <Modal arriba title={'Ficha de ' + nombre} onClose={onClose} foot={<><span className="mut">Vale para todas las veces que se fabrica.</span><span className="sp" /><button className="btn canc-b" onClick={onClose}>{nueva ? 'Más tarde' : 'Cancelar'}</button><button className="btn pri-b" disabled={!pm.admin} onClick={guardar}>Guardar</button></>}>
    {nueva && <p className="note fnueva">Pieza nueva sin material: elegí el ítem de StockApp, «Sale de chapa (nesting)» o «No consume material de stock», así entra al control de material. Si tocás «Más tarde», queda en Material → «Piezas sin ficha de material».</p>}
    <div className="fichad">
      <div className="fichad-fam">
        <div className="fsel-campo"><span>Familia de tiempo <small className="mut">piezas que se fabrican igual y llevan el mismo tiempo</small></span>
          <FamSelect S={S} FAMS={FAMS} value={famId} disabled={!pm.admin} onChange={v => { setFamId(v); setParaFam(false); }} antes={[{ v: '', t: '— Sin familia (tiempo propio)' }]} /></div>
        {famId === '+' && <><input autoFocus placeholder="Nombre de la familia (por ejemplo Eje motor cinta, motor 1,5 HP)" value={famNueva} onChange={e => setFamNueva(e.target.value)} /><TipoFam v={tipoNueva} set={setTipoNueva} /></>}
        {esUn && <label className="fichad-un">Uniones (Joints) <small className="mut">uniones soldadas de esta pieza; el largo no cuenta</small><input type="number" min="1" step="1" disabled={!pm.admin} value={f.uniones} onChange={e => set({ uniones: e.target.value })} placeholder="por ejemplo 4" /></label>}
        {!famId && sgF && <small className="hint">¿Es de la familia <b>{sgF.fam.nombre}</b>? <button type="button" className="lnk sm" onClick={() => setFamId(sgF.fam.id)}>Elegirla</button></small>}
        {fam && esUn && (() => { const fu = E.famUnion(S, fam), un = Number(f.uniones) || 0; return <small className="mut">{fu && fu.porUnion != null ? <>Tiempo de la familia: <b>{fHM(fu.porUnion)}</b> por unión ({baseTxt(fu)}{fu.nPiezas ? `, ${fu.nPiezas} ${fu.nPiezas === 1 ? 'pieza' : 'piezas'}` : ''}){un > 0 ? <> → esta pieza: <b>{fHM(fu.porUnion * un)}</b> por unidad ({un} {un === 1 ? 'unión' : 'uniones'}).</> : '. Cargá las uniones para calcular el de esta pieza.'}{fu.sinUn > 0 ? ` ${fu.sinUn} ${fu.sinUn === 1 ? 'fabricación no cuenta' : 'fabricaciones no cuentan'}: a su pieza le faltan las uniones.` : ''}</> : 'La familia todavía no tiene fabricaciones con uniones ni base medida (cargala en Familias).'}</small>; })()}
        {fam && !esUn && (() => { const h = E.historial(S, nombre && E.claveCod(nombre) === k ? nombre : k); return <small className="mut">{h && h.fam && h.fam.id === fam.id ? <>Tiempo de la familia: <b>{fHM(h.porUnidad)}</b> por unidad (promedio de {h.n} {h.n === 1 ? 'vez' : 'veces'}, {h.nPiezas} {h.nPiezas === 1 ? 'pieza' : 'piezas'}).</> : famId !== f0.familia ? 'Al guardar, esta pieza toma el tiempo de la familia.' : 'La familia todavía no tiene fabricaciones.'}</small>; })()}
      </div>
      <div className="fichad-ops"><span>Operaciones por defecto <small className="mut">en orden; al volver a cargar la pieza (a mano, importada o por receta) la app ya le arma estos procesos</small></span>
        {fops.map((o, i) => <div key={i} className="fops-f"><b className="mut">{i + 1}.</b>
          <select aria-label={'Operación ' + (i + 1)} disabled={!pm.admin} value={o.operacionId} onChange={e => setFops(l => l.map((y, j) => j === i ? { ...y, operacionId: e.target.value } : y))}><option value="">— Elegí —</option>{(S.operaciones || []).map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
          <ProcNoms id={'dl-f' + i} op={o.operacionId} /><input className="fops-nom" list={'dl-f' + i} aria-label={'Nombre del proceso ' + (i + 1)} disabled={!pm.admin} value={o.nom} maxLength={60} placeholder="Nombre, ej. Chavetero" onChange={e => setFops(l => l.map((y, j) => j === i ? { ...y, nom: e.target.value } : y))} />
          <label>h por unidad <small className="mut">(opcional)</small><input type="number" min="0" step="0.05" disabled={!pm.admin} value={o.hhU} placeholder="estimado" onChange={e => setFops(l => l.map((y, j) => j === i ? { ...y, hhU: e.target.value } : y))} /></label>
          {pm.admin && <><button type="button" className="btn sm ghost" disabled={i === 0} title="Subir" aria-label="Subir" onClick={() => setFops(l => { const c = [...l]; [c[i - 1], c[i]] = [c[i], c[i - 1]]; return c; })}>▲</button><button type="button" className="btn sm ghost" title="Quitar" aria-label="Quitar operación" onClick={() => setFops(l => l.filter((y, j) => j !== i))}>✕</button></>}</div>)}
        {pm.admin && <div><button type="button" className="btn sm" onClick={() => setFops(l => [...l, { operacionId: '', nom: '', hhU: '' }])}>+ Operación</button>{fops.length === 0 && <small className="mut"> Por ejemplo, un eje: Torneado y después Fresado (chavetero).</small>}{fops.some(o => Number(o.hhU) > 0) && <small className="mut"> Suma: {fHM(fops.reduce((a, o) => a + (Number(o.hhU) || 0), 0))} por unidad (se usa para estimar mientras no haya registros reales).</small>}</div>}
      </div>
      <div className={'fichad-mat ' + (matTxt ? 'ok' : 'vacio')}>
        <label>Material de la pieza <small className="mut">lo que se descuenta de StockApp</small>
          <button type="button" className="fichad-matsel" aria-expanded={abMat && !conFam} aria-label={'Material de la pieza: ' + (matTxt || 'sin material elegido')} disabled={conFam || !pm.admin} onClick={() => setAbMat(v => !v)}>
            <span className="fm-ic" aria-hidden="true">{matTxt ? '✓' : '!'}</span><span className="fm-tx">{conFam ? 'De la familia: ' : ''}{matTxt || '— Sin material elegido (tocá para elegirlo)'}</span>{!conFam && <span className="fm-car" aria-hidden="true">{abMat ? '▴' : '▾'}</span>}</button></label>
      </div>
      {conFam ? <div className="fichad-famat"><p>Material de la familia: <b>{fb.noMat ? 'no consume material de stock' : (fb.chapa ? 'sale de chapa · ' : '') + (it ? nomIt(it) : fb.stockId ? 'ítem de StockApp' : '—')}</b></p>
        {pm.admin && <button type="button" className="btn sm" onClick={() => { setUsarFam(false); set({ stockId: fb.stockId || '', chapa: !!fb.chapa, noMat: !!fb.noMat }); }}>Elegir otro material para esta pieza</button>}
        {!fb.chapa && !fb.noMat && <><div className="dos">
          <label>Largo del plano (mm)<input type="number" min="0" step="1" value={f.largoU} onChange={e => set({ largoU: e.target.value })} placeholder="pieza terminada" /></label>
          <label>Corte de serrucho (mm)<input type="number" min="0" step="0.5" value={f.corteU} onChange={e => set({ corteU: e.target.value })} placeholder={fb.corteU != null ? `${fN(fb.corteU)} (de la familia)` : it ? `${fN(E.corteDe(S, it))} (de Configuración)` : 'de Configuración'} /></label>
        </div>
        {it && <p className={c ? 'mut' : 'note'}>{c ? <>Consume <b>{fQ(c.q)} {u}</b> por unidad ({consTxt(c)}).</> : u.toLowerCase() === 'kg' ? 'Este ítem va en kg: cargá el peso por unidad abajo.' : 'Falta el largo del plano de esta pieza.'}</p>}</>}{fb.chapa && rectUI}</div>
      : <>{fam && pm.admin && <label className="chk"><input type="checkbox" checked={paraFam || (!fb && famId !== '')} disabled={!fb} onChange={e => setParaFam(e.target.checked)} /> {fb ? 'Guardar este material también como el de la familia' : 'Este material queda como el de la familia (todavía no tiene)'}</label>}
        {fb && <button type="button" className="lnk sm" onClick={() => setUsarFam(true)}>Usar el material de la familia</button>}
      {abMat && <div className="fichad-tipo" role="radiogroup" aria-label="Tipo de material de la pieza">{[['stock', 'Barra o material de StockApp'], ['chapa', 'Sale de chapa (nesting)'], ['no', 'No consume material de stock']].map(([v, l]) => { const on = v === 'chapa' ? f.chapa : v === 'no' ? f.noMat : !f.chapa && !f.noMat;
        return <label key={v} className={'togb' + (on ? ' on' : '')}><input type="radio" name="tipomat" checked={on} onChange={() => { set({ chapa: v === 'chapa', noMat: v === 'no' }); if (v === 'no') setAbMat(false); }} hidden />{l}</label>; })}</div>}
      {abMat && f.chapa && <p className="mut">Se controla con el programa de nesting: no entra al aviso de material. Elegí la chapa de StockApp y cargá los dos lados del rectángulo de corte: el costo sale de la fracción de chapa que ocupa. Si la chapa va en kg, o no cargás el rectángulo, se usa el peso por unidad (Propiedades físicas / Mass Properties de SolidWorks).</p>}
      {abMat && f.noMat && <p className="mut">Por ejemplo un plegado, pulido o armado sobre una pieza que ya salió de stock, o un servicio: no entra al aviso ni a "sin verificar".</p>}
      {!f.noMat && <>
        {abMat && <h3>Material de StockApp</h3>}
        {!items.length ? !abMat ? null : <p className="note">{stock && stock.error ? 'No se puede leer StockApp con este usuario.' : 'No hay ítems en StockApp.'}</p> : <>
          {abMat && <><input type="search" placeholder="Buscar en StockApp: código, descripción o diámetro (por ejemplo Ø20 304)" value={q} onChange={e => setQ(e.target.value)} />
          <select size={7} className="fichad-it" value={f.stockId} onChange={e => { set({ stockId: e.target.value }); if (e.target.value && !f.chapa) setAbMat(false); }} aria-label="Ítem de StockApp">{it && !lst.includes(it) && <option value={it.id}>{nomIt(it)} · {it.unidad}</option>}{lst.map(i => <option key={i.id} value={i.id}>{nomIt(i)} · {i.unidad}{E.esChapaIt(i) ? ' (chapa)' : ''}</option>)}</select></>}
          {abMat && it && <p className="mut">Elegido: <b>{nomIt(it)}</b> · se cuenta en <b>{u}</b> · stock {fQ(it.stock)} {u}{E.medidaIt(it) ? ` · medida ${fN(E.medidaIt(it))} mm` : ''}{Number(it.kgm) > 0 ? ` · ${fN(it.kgm)} kg/m` : ''}{E.esChapaIt(it) && !f.chapa ? ' · es una chapa: ¿no conviene tildar "Sale de chapa"?' : ''}</p>}{f.chapa && rectUI}</>}
        {!f.chapa && <><div className="dos">
          <label>Largo del plano (mm)<input type="number" min="0" step="1" value={f.largoU} onChange={e => set({ largoU: e.target.value })} placeholder="pieza terminada" /></label>
          <label>Corte de serrucho (mm)<input type="number" min="0" step="0.5" value={f.corteU} onChange={e => set({ corteU: e.target.value })} placeholder={it ? `${fN(E.corteDe(S, it))} (de Configuración)` : 'de Configuración'} /></label>
        </div>
        {it && u.toLowerCase() !== 'm' && <label>Consumo por unidad a mano ({u}) <small className="mut">opcional: manda sobre el largo</small><input type="number" min="0" step="0.001" value={f.consumoU} onChange={e => set({ consumoU: e.target.value })} /></label>}
        {it && <p className={c ? 'mut' : 'note'}>{c ? <>Consume <b>{fQ(c.q)} {u}</b> por unidad ({consTxt(c)}).</> : u.toLowerCase() === 'kg' ? 'Este ítem va en kg: cargá el peso por unidad abajo.' : 'Falta el largo del plano.'}</p>}</>}
      </>}
      </>}
      <h3>Para el costo</h3>
      {fv.noMat ? <p className="mut">Sin costo de material.</p> : <>
        {ms && ms.usdU != null ? <p className="mut">Material por unidad: <b>{fPlata(ms.usdU)}</b> ({precioTxt(ms)}). Precio de StockApp: lo actualiza ComprasApp con cada OC.</p>
          : ms ? <p className="note">StockApp: falta {ms.falta}. Mientras tanto se usa el material genérico de abajo (si lo tiene).</p>
          : <p className="note">Sin ítem de StockApp: se usa el material genérico de abajo (respaldo).</p>}
        <div className="dos">
          <label>Material genérico (respaldo, USD/kg)<select value={f.material} onChange={e => set({ material: e.target.value })}><option value="">—</option>{(S.materiales || []).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
          <label>Peso por unidad (kg) {pU && pU.auto && <small className="mut">auto: {fN(pU.kgm)} kg/m</small>}{(() => { const pa = pU && !pU.auto && E.pesoUDe(S, { ...ff, pesoU: null }, it); return pa && Math.abs(pa.kg - pU.kg) / pa.kg > 0.05 ? <small className="tfal c-bad"> con el kg/m de StockApp da {fN(pa.kg)} kg: <button type="button" className="lnk sm" onClick={() => set({ pesoU: '' })}>usar ese</button></small> : null; })()}<input type="number" min="0" step="0.01" value={f.pesoU} placeholder={pU && pU.auto ? fN(pU.kg) : fv.chapa ? (ms && ms.ch ? 'opcional: solo para el peso total' : 'obligatorio sin rectángulo de corte') : ''} onChange={e => set({ pesoU: e.target.value })} /></label>
        </div></>}
      {!pm.admin && <p className="note">Solo un administrador edita las fichas.</p>}
    </div>
  </Modal>;
}

/* ================= TIEMPOS ================= */
// Costo por unidad de una pieza (11/12): materiales (ítem, cantidad y costo), cada proceso (tiempo promedio por unidad y su costo) y el total.
// Al abrir el tiempo de un proceso se ven todas las veces que se hizo, por fecha. Todo sale de E.costoDesglose y E.procesosGrupo.
function CostoUnidad({ g, origen, cu }) {
  const { S, STK } = useApp(); const [ab, setAb] = useState([]);
  const D = useMemo(() => E.costoDesglose(S, g, STK), [S.tareas, S.historico, S.operaciones, S.tarifas, S.fichas, S.materiales, S.cfg, STK, g]);
  if (!D || !g.n || !(D.procs.length || D.hijas.length)) return null;
  const pu = h => h < 1 ? `${h * 60 >= 10 ? Math.round(h * 60) : fN(h * 60)} min` : fHM(h);   // tiempo por unidad: en minutos si es menos de una hora
  const tog = k => setAb(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]);
  const dif = cu != null && D.total > 0 && Math.abs(D.total - cu) / cu > 0.02;
  // operarios de la app y, si en la misma fila hay veces cargadas de la planilla, también los que figuran ahí (28/12)
  const quienes = x => { const l = x.ops.map(o => opName(S, o)); x.regs.forEach(y => { const n = !y.ops.length && y.r.opsTxt; if (n && (y.cuenta || !l.length) && !x.ops.some(o => { const p = partesOp(S.operarios.find(z => z.id === o) || {}), m = n.toLowerCase(); return [`${p.nom} ${p.ape}`, `${p.ape} ${p.nom}`].some(z => z.trim().toLowerCase().startsWith(m)); })) l.push(n); }); return l.join(', '); };
  return <div className="tproc"><b>Costo por unidad</b> <small className="mut">· promedio de las veces fabricadas, con los precios y tarifas de hoy</small>
    <div className="scroll"><table className="tt tprt"><thead><tr><th>Concepto</th><th>Cantidad / tiempo</th><th className="num">Costo</th></tr></thead>
      <tbody>
        <tr className="tsec"><td colSpan={3}>Materiales</td></tr>
        {D.mats.length ? D.mats.map((m, i) => <tr key={'m' + i}><td><b>{m.nombre}</b>{m.generico && <small className="mut"> · precio genérico</small>}{m.de && <small className="mut"> · de {m.de}</small>}</td>
          <td>{m.ch ? `${fN(m.q * 100)} % de la chapa` : `${fQ(m.q)} ${m.u}`}</td><td className="num">{fPlata(m.usd)}</td></tr>)
          : <tr><td colSpan={3} className="mut">Sin material con precio (cargalo en la ficha de la pieza).</td></tr>}
        <tr className="tsub"><td colSpan={2}>Total de materiales</td><td className="num">{fPlata(D.mat)}</td></tr>
        <tr className="tsec"><td colSpan={3}>Procesos (mano de obra)</td></tr>
        {D.procs.map(x => { const on = ab.includes(x.k), multi = x.regs.length > 1;
          return <React.Fragment key={x.k}><tr>
            <td><b>{x.nombre}</b><small className="mut tdesg">{x.n}{x.nTot > x.n ? ' de ' + x.nTot : ''} {x.nTot === 1 ? 'vez' : 'veces'}{quienes(x) ? ' · ' + quienes(x) : ''}{x.vh ? ` · ${fPlata(x.vh.valor)}/h` : ''}</small></td>
            <td>{x.hu != null ? <b>{pu(x.hu)}</b> : <span className="mut">sin promedio</span>}{multi ? <button type="button" className="lnk sm tdesg-b" aria-expanded={on} aria-label={`Ver los ${x.regs.length} registros de ${x.nombre}`} onClick={() => tog(x.k)}>{on ? '▾' : '▸'} {x.regs.length} registros</button> : <small className="mut"> · {x.regs[0].fecha ? fFecha(x.regs[0].fecha) : 'sin fecha'}</small>}</td>
            <td className="num">{x.usd != null ? fPlata(x.usd) : <span className="mut">—</span>}</td></tr>
            {(x.det || []).map(d => <tr key={'d' + d.c} className="tnom"><td>└ {d.nom || 'Sin nombre'}<small className="mut"> · {d.n} {d.n === 1 ? 'vez' : 'veces'}</small></td><td>{pu(d.prom)}</td><td className="num">{x.vh ? fPlata(d.prom * x.vh.valor) : '—'}</td></tr>)}
            {multi && on && <tr className="desg"><td colSpan={3}><div className="desgbox"><table className="tt tprr"><thead><tr><th>Fecha</th><th>Origen</th><th className="num">Cant.</th><th>Operarios</th><th className="num">HH</th><th className="num">Por unidad</th></tr></thead>
              <tbody>{x.regs.map(y => <tr key={y.id} className={y.cuenta ? '' : 'fuera'}>
                <td>{y.r.sinF ? <span className="tag">sin fecha</span> : fFecha(y.fecha)}</td><td>{origen(y.r)}</td><td className="num">{fN(y.cant)}</td>
                <td>{y.ops.length ? y.ops.map(o => opName(S, o)).join(', ') : y.r.opsTxt ? y.r.opsTxt : <span className="mut">—</span>}</td>
                <td className="num">{fH2(y.hh)}</td><td className="num"><b>{pu(y.hu)}</b>{!y.cuenta && <small className="mut"> · no cuenta</small>}</td></tr>)}</tbody></table></div></td></tr>}
          </React.Fragment>; })}
        {D.hijas.map((h, i) => <tr key={'h' + i}><td><b>{h.nombre}</b><small className="mut tdesg">pieza hija{h.terc ? ' · tercerizada' : ''} · según la última vez</small></td><td>{h.hu > 0 ? <b>{pu(h.hu)}</b> : <span className="mut">—</span>}</td><td className="num">{fPlata(h.usd)}</td></tr>)}
        <tr className="tsub"><td colSpan={2}>Total de mano de obra</td><td className="num">{fPlata(D.mo)}</td></tr>
        <tr className="ttot"><td><b>Total por unidad</b></td><td><b>{pu(D.tiempo)}</b> <small className="mut">tiempo total</small></td><td className="num"><b>{fPlata(D.total)}</b></td></tr>
      </tbody></table></div>
    <small className="mut">Costo total = materiales + mano de obra (cada proceso con su tarifa).{D.procs.some(x => (x.det || []).length) && ' Las filas con └ abren cada operación por nombre de proceso: es el promedio de las veces que se hizo ese proceso y ya está incluido en la operación.'}{D.falta.length > 0 && <span className="c-bad"> Falta: {D.falta.join(', ')}.</span>}{dif && <> El costo de arriba (≈ {fPlata(cu)}) usa la tarifa de la operación de la pieza para todas sus horas, por eso puede diferir.</>}</small></div>;
}
// Tiempos por proceso (22/12): cuánto suele llevar cada proceso con nombre (Fresado → Rectificado, Agujereado…) y en qué piezas
function ProcesosDlg({ onClose }) {
  const { S } = useApp(); const L = useMemo(() => E.tiemposProceso(S), [S.tareas, S.historico, S.operaciones]);
  const [fop, setFop] = useState(''), [q, setQ] = useState(''), [ab, setAb] = useState([]), [solo, setSolo] = useState(true);
  const pu = h => h < 1 ? `${h * 60 >= 10 ? Math.round(h * 60) : fN(h * 60)} min` : fHM(h), qq = E.claveProc(q);
  const rango = x => x.n > 1 && x.max - x.min > 0.005 ? `${pu(x.min)} a ${pu(x.max)}` : '—';
  const tog = k => setAb(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]);
  const con = L.filter(o => o.procesos.some(x => x.c)), base = solo ? con : L;
  const vis = base.filter(o => !fop || o.op === fop).map(o => ({ ...o, ps: o.procesos.filter(x => !qq || E.claveProc(x.nom).includes(qq)) })).filter(o => o.ps.length);
  return <Modal title="Tiempos por proceso" wide onClose={onClose} foot={<><span className="sp" /><button className="btn pri-b" data-enter onClick={onClose}>Listo</button></>}>
    <div className="tpp-f"><input type="search" aria-label="Buscar proceso" placeholder="Buscar proceso (ej. Rectificado)" value={q} onChange={e => setQ(e.target.value)} />
      <label className="chk"><input type="checkbox" checked={solo} onChange={e => { setSolo(e.target.checked); setFop(''); }} /> Solo operaciones con procesos con nombre</label></div>
    {base.length > 1 && <div className="togs tops" aria-label="Filtrar por operación"><button className={'togb' + (!fop ? ' on' : '')} onClick={() => setFop('')}>Todas</button>{base.map(o => <button key={o.op} className={'togb' + (fop === o.op ? ' on' : '')} onClick={() => setFop(fop === o.op ? '' : o.op)}>{o.nombre}</button>)}</div>}
    {!vis.length ? <Vacio ic="reloj" chico t={qq ? 'Ningún proceso coincide' : 'Todavía no hay procesos con nombre terminados'}>{qq ? 'Probá con otra búsqueda.' : 'Ponele nombre al proceso en la tarea (por ejemplo Rectificado): cuando la pieza se termina con sus horas reales, aparece acá.'}</Vacio>
      : vis.map(o => <section key={o.op} className="tpp"><h3>{o.nombre} <small className="mut">{fHM(o.hh)} en total</small></h3>
        <table className="tt tppt"><thead><tr><th>Proceso</th><th className="num">Veces</th><th className="num">Por unidad</th><th className="num tpp-r">De … a …</th><th className="num">HH totales</th></tr></thead>
          <tbody>{o.ps.map(x => { const k = o.op + '|' + x.c, on = ab.includes(k), pct = o.hh > 0 ? x.hh / o.hh * 100 : 0;
            return <React.Fragment key={k}><tr className={x.c ? '' : 'sinnom'}>
              <td><button type="button" className="dgrp-t" aria-expanded={on} onClick={() => tog(k)}><span className="car">{on ? '▾' : '▸'}</span><b>{x.nom || 'Sin nombre'}</b></button><small className="mut tdesg">{x.piezas.length} {x.piezas.length === 1 ? 'pieza' : 'piezas'}{x.ops.length ? ' · ' + x.ops.map(z => opName(S, z)).join(', ') : ''}</small></td>
              <td className="num">{x.n}{x.n < 3 && <small className="mut tdesg">pocos datos</small>}</td><td className="num"><b>{pu(x.prom)}</b></td><td className="num tpp-r">{rango(x)}</td>
              <td className="num">{fHM(x.hh)}<small className="mut tdesg" title="Parte de las horas de esta operación">{Math.round(pct)}%<span className="tpp-r"> del total</span></small></td></tr>
              {on && x.piezas.map(p => <tr key={p.k} className="tpp-p"><td>{p.nombre}<small className="mut tdesg">última {p.ult ? fFecha(p.ult) : 'sin fecha'}</small></td><td className="num">{p.n}</td><td className="num"><b>{pu(p.prom)}</b></td><td className="num tpp-r">{rango(p)}</td><td className="num">{fHM(p.hh)}</td></tr>)}
            </React.Fragment>; })}</tbody></table></section>)}
  </Modal>;
}
// Tiempos y costos de cada pieza
function Tiempos() {
  const { S, V, up, ui, pm, STK } = useApp(); useTopH();   // 17/12: la parte de arriba fija se pega debajo del encabezado
  const [q, setQ] = useState(''); const [ab, setAb] = useState(() => prefG('tiempos-abiertas', [])); const [cot, setCot] = useState(null);
  useEffect(() => { guardaG('tiempos-abiertas', ab); }, [ab]);
  const G = useMemo(() => E.tiempos(S), [S.tareas, S.cotizaciones, S.codigos, S.historico, S.operaciones, S.fichas, S.familias]);
  const [sel, setSel] = useState([]); const [agr, setAgr] = useState(false); const [vfam, setVfam] = useState(false); const [vrec, setVrec] = useState(false); const [vproc, setVproc] = useState(false);   // familias de tiempo: piezas tildadas para agrupar
  // sub-pestañas TPFR / TPFD (y "Otros" y "Sin código" solo si hay piezas de ese tipo) y filtro por operación
  const [serie, setSerie] = useState(() => prefG('tiempos-serie', 'TPFR')); const [fop, setFop] = useState(() => prefG('tiempos-op', ''));
  useEffect(() => { guardaG('tiempos-serie', serie); guardaG('tiempos-op', fop); }, [serie, fop]);
  const [dcer, setDcer] = useState([]); const [ffich, setFfich] = useState(false);   // fabricaciones con el árbol de hijas cerrado (por defecto va abierto, 03/12)
  const NE = useMemo(() => E.noEntran(S), [S.tareas, S.historico]);   // finalizadas que no entran, con el motivo
  const [orden, setOrden] = useState(() => prefG('tiempos-orden', 'num')); const [soloInc, setSoloInc] = useState(false);
  useEffect(() => { guardaG('tiempos-orden', orden); }, [orden]);
  // costo por unidad de cada pieza: se recalcula solo al cambiar precios de materiales, tarifas o fichas
  const CG = useMemo(() => { const m = {}; G.forEach(g => { m[g.k] = E.costoGrupo(S, g, STK); }); return m; }, [G, S.materiales, S.tarifas, S.operaciones, S.codigos, S.fichas, S.cfg, STK]);
  const setFicha = (k, patch) => up(s => conFicha(s, k, patch));
  // 17/12: estimación de las recetas y de las piezas sin fabricaciones que están en alguna receta
  const EST = useMemo(() => { const m = {}; G.forEach(g => { if (g.rec) m[g.k] = E.estimarReceta(S, g.rec, STK); else if (g.enRec && !g.n && !g.nCot) m[g.k] = E.estimarPieza(S, g.nombre, '', STK); }); return m; }, [G, S.materiales, S.tarifas, S.operaciones, S.codigos, S.fichas, S.familias, S.cfg, STK]);
  const [recEd, setRecEd] = useState(null);
  const series = [['TPFR', 'TPFR'], ['TPFD', 'TPFD'], ...(G.some(g => g.serie === 'Otros') ? [['Otros', 'Otros']] : []), ...(G.some(g => !g.serie) ? [['', 'Sin código']] : [])];
  const enSerie = G.filter(g => g.serie === serie);
  const opsSerie = S.operaciones.map(o => [o, enSerie.filter(g => g.operacionId === o.id).length]).filter(([, n]) => n > 0);
  const incompleto = g => g.n > 0 && (CG[g.k].cu == null || CG[g.k].parcial); const nInc = enSerie.filter(incompleto).length;
  const qq = q.trim().toLowerCase(); const vis0 = enSerie.filter(g => (!fop || g.operacionId === fop) && (!soloInc || incompleto(g)) && (!qq || g.nombre.toLowerCase().includes(qq) || g.k.toLowerCase().includes(qq)));
  const cuDe = g => CG[g.k].cu; const vis = orden === 'num' ? vis0 : [...vis0].sort((a, b) => orden === 'falta' ? (incompleto(b) - incompleto(a)) || a.k.localeCompare(b.k) : (cuDe(a) == null) - (cuDe(b) == null) || (orden === 'costo-d' ? cuDe(b) - cuDe(a) : cuDe(a) - cuDe(b)));
  const tog = k => setAb(a => a.includes(k) ? a.filter(x => x !== k) : [...a, k]);
  // cambiar material, peso o descarte: en la tarea (fabricación) o en la cotización
  const enDesg = (l, id, patch) => (l || []).map(h => h.id === id ? { ...h, ...patch } : h.items ? { ...h, items: enDesg(h.items, id, patch) } : h);
  const setReg = (r, patch) => r.hijaDe ? up(s => ({ ...s, cotizaciones: (s.cotizaciones || []).map(x => x.id === r.hijaDe ? { ...x, desg: enDesg(x.desg, r.hid, patch) } : x) })) : r.hist ? up(s => ({ ...s, historico: (s.historico || []).map(x => x.id === r.id ? { ...x, ...patch } : x) })) : r.cot ? up(s => ({ ...s, cotizaciones: (s.cotizaciones || []).map(x => x.id === r.id ? { ...x, ...patch } : x) })) : up(s => ({ ...s, tareas: s.tareas.map(t => t.id === r.id ? { ...t, ...patch } : t) }));
  const borrarHist = r => { if (confirm(`¿Borrar del historial esta fabricación de "${r.nombre}" (fila ${r.fila} de la planilla)?`)) { up(s => ({ ...s, historico: (s.historico || []).filter(x => x.id !== r.id) })); ui.toast('Fabricación borrada del historial'); } };
  const borrarCot = r => { if (confirm(`¿Borrar la cotización de "${r.nombre}"?`)) { up(s => ({ ...s, cotizaciones: (s.cotizaciones || []).filter(x => x.id !== r.id) })); ui.toast('Cotización borrada'); } };
  const origen = r => { if (r.cot) return <span><span className="tag">cotización</span>{r.hijaDe && <small className="mut" title="Subítem de una cotización: se edita desde el conjunto"> · de {r.padreNom}</small>}</span>; if (r.hist) return <span title={r.obs || undefined}><span className="tag">planilla</span><small className="mut"> · fila {r.fila}</small></span>; const t = V.byId[r.id]; if (!t) return '—';
    if (r.tipo === 'rep') { const rt = V.rootOf(t); return <span>{rt.orden || 'S/N'}<small className="mut"> · {rt.cliente}</small></span>; }
    const p = S.proyectos.find(x => x.id === r.proyId); return <span>{p ? p.nombre : 'Proyecto'}</span>; };
  const nFab = enSerie.reduce((a, g) => a + g.n, 0), conDatos = enSerie.filter(g => g.n > 0).length;
  const faltan = [!(S.tarifas || []).some(t => t.valor > 0) && 'las tarifas de mano de obra'].filter(Boolean);
  const resumen = `${conDatos} ${conDatos === 1 ? 'pieza' : 'piezas'} con historial · ${nFab} ${nFab === 1 ? 'vez fabricada' : 'veces fabricadas'}`;
  return <div className="view tiempos">
    {/* 17/12: la parte de arriba queda fija y solo se desplaza la lista de piezas (en el teléfono queda fijo solo el buscador, tbusca-mov) */}
    <div className="tfija">
      <div className="ptabs tchips" role="tablist">{series.map(([k, l]) => <button key={k || 'sin'} role="tab" aria-selected={serie === k} className={'ptab' + (serie === k ? ' on' : '')} onClick={() => { setSerie(k); setFop(''); }}><b>{l}</b><small className="mut">{G.filter(g => g.serie === k).length}</small></button>)}</div>
      <div className="sec-h"><div className="tit-h"><h2>Tiempos y Costos</h2><AyudaBtn a={ayudaDe('Tiempos y Costos')} titulo="Tiempos y Costos" /><small className="mut tres">{serie || 'Sin código'} · {resumen}</small></div><div className="row tbtns">
        <input id="ti-q" data-busca title="Atajo: Ctrl + B" type="search" placeholder="Buscar código o pieza" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn" onClick={() => setAb(ab.length ? [] : vis.map(g => g.k))}>{ab.length ? 'Cerrar todas' : 'Abrir todas'}</button>
        <select id="ti-ord" aria-label="Ordenar" value={orden} onChange={e => setOrden(e.target.value)}><option value="num">Orden: número correlativo</option><option value="costo-d">Orden: mayor costo</option><option value="costo-a">Orden: menor costo</option><option value="falta">Orden: costo incompleto primero</option></select>
        {pm.admin && sel.length > 0 && <button className="btn pri-b" onClick={() => setAgr(true)} title="Las piezas tildadas pasan a compartir el tiempo estándar">Agrupar en familia (Group) <small>{sel.length}</small></button>}
        <button className="btn" onClick={() => setVproc(true)} title="Cuánto suele llevar cada proceso con nombre (por ejemplo Rectificado o Agujereado en Fresado) y en qué piezas">Procesos</button>
        <button className="btn" onClick={() => setVfam(true)}>Familias{(S.familias || []).length > 0 && <> <small>{(S.familias || []).length}</small></>}</button>
        <button className="btn" onClick={() => setVrec(true)} title="Qué piezas forman cada producto final: al cargar una OV/OC de ese producto se desglosa sola">Recetas{(S.recetas || []).length > 0 && <> <small>{(S.recetas || []).length}</small></>}</button>
        {pm.admin && <button className="btn" onClick={() => setFfich(true)} title="Toma material y peso por unidad de las fabricaciones ya cargadas (historial del Costeador y tareas de la app)">Completar fichas desde el historial</button>}
        {pm.admin && <button className="btn pri-b" onClick={() => setCot({})}>+ Cotizar</button>}
      </div></div>
      {(nInc > 0 || opsSerie.length > 1) && <div className="tfil">
        {nInc > 0 && <div className="togs tops" aria-label="Filtrar por costo"><button className={'togb' + (soloInc ? ' on' : '')} onClick={() => setSoloInc(v => !v)}>Costo incompleto <small>{nInc}</small></button></div>}
        {opsSerie.length > 1 && <div className="togs tops" aria-label="Filtrar por operación"><button className={'togb' + (!fop ? ' on' : '')} onClick={() => setFop('')}>Todas <small>{enSerie.length}</small></button>
          {opsSerie.map(([o, n]) => <button key={o.id} className={'togb' + (fop === o.id ? ' on' : '')} onClick={() => setFop(fop === o.id ? '' : o.id)}>{o.nombre} <small>{n}</small></button>)}</div>}
      </div>}
    </div>
    <div className="tbusca-mov"><input id="ti-q2" data-busca type="search" aria-label="Buscar código o pieza" placeholder="Buscar código o pieza" value={q} onChange={e => setQ(e.target.value)} /></div>
    <section className="tlista">
      {NE.length > 0 && <details className="note tnoent"><summary><b>{NE.length}</b> {NE.length === 1 ? 'pieza finalizada no entra' : 'piezas finalizadas no entran'} a Tiempos y Costos (ver por qué)</summary>
        <ul>{NE.map(x => <li key={x.id}><b>{x.nombre}</b> <span className="tag">{x.serie || 'Sin código'}</span> {x.motivo}. <button type="button" className="lnk sm" onClick={() => ui.modal({ k: 'task', id: x.id })}>Abrir la tarea</button></li>)}</ul></details>}
      {faltan.length > 0 && <p className="note">Para ver costos falta cargar en Configuración: {faltan.join(' y ')}.</p>}
      {vis.length === 0 ? <Vacio ic={qq ? 'buscar' : 'reloj'} t={qq || fop ? 'Ninguna pieza coincide con el filtro' : `Todavía no hay tiempos ${serie === 'Otros' ? 'de otros códigos' : serie ? 'de piezas ' + serie : 'de piezas sin código'}`}>{qq || fop ? 'Probá con otra búsqueda u otra operación.' : 'Aparecen solos cuando se finaliza una tarea con horas reales cargadas.'}</Vacio>
        : <div className="tgrupos">{vis.map(g => { const on = ab.includes(g.k) || (!!qq && vis.length <= 3);
          const { cu, parcial, falta: fl } = CG[g.k], fi = E.fichaDe(S, g.k) || {};
          return <div key={g.k} className={'dgrp tgrp' + (on ? ' on' : '')}>
            <div className="dgrp-h tfila">{pm.admin && <input type="checkbox" className="tsel" aria-label={'Tildar ' + g.nombre} checked={sel.includes(g.k)} onChange={() => setSel(a => a.includes(g.k) ? a.filter(x => x !== g.k) : [...a, g.k])} />}<button className="dgrp-t" aria-expanded={on} onClick={() => tog(g.k)}><span className="car">{on ? '▾' : '▸'}</span><b>{g.nombre}</b></button>
            <div className="tg-res" onClick={() => tog(g.k)}>
              {g.n ? <span><b className="tg-prom">{fHM(g.prom)}</b> por unidad <span className="mut">· promedio de {g.n} {g.n === 1 ? 'vez' : 'veces'}</span></span> : (g.rec || g.enRec) && !g.regs.length ? null : <span className="mut">{g.regs.some(r => r.sinF) ? 'Sin promedio: solo tiene horas estimadas' : 'Sin fabricaciones todavía'}</span>}
              {g.rec && <span className="tag trec" title="Tiene receta: qué piezas lo forman. El estimado suma sus piezas">receta{!g.n ? ' · sin registro real' : ''}</span>}
              {!g.rec && g.enRec && !g.n && <span className="tag trec" title={'Está en la receta de ' + g.enRec.join(', ')}>en receta · sin fabricaciones</span>}
              {EST[g.k] && (() => { const e = EST[g.k], hu = g.rec ? e.huT : e.hu, cu = g.rec ? e.unitT : e.unit, nf = g.rec ? e.faltaN : e.falta.length ? 1 : 0;
                return <span className="test" title={g.rec ? 'Suma de sus piezas: tiempo real promedio (o de su familia, cotización o ficha) y material de cada ficha, con las tarifas y precios de hoy' : 'Estimación: su historial, familia, cotización o tiempos de la ficha'}><span className="mut">estimado</span> {hu > 0 ? <b>{fHM(hu)}</b> : '—'}{cu > 0 && <> · ≈ <b>{fPlata(cu)}</b>{nf > 0 && '*'}</>} <span className="mut">por unidad</span>{nf > 0 && <span className="tag warn">{g.rec ? `falta en ${nf} ${nf === 1 ? 'pieza' : 'piezas'}` : 'falta ' + e.falta.join(', ')}</span>}</span>; })()}
              {g.regs.some(r => r.sinF) && <span className="tag" title="Finalizada sin fecha puntual: se costea con las horas cargadas pero no entra al promedio de tiempos">sin fecha · no cuenta en el promedio</span>}
              {g.n > 0 && g.n < 3 && !(g.fh && g.fh.n >= 3) && <span className="tag warn" title="Con 1 o 2 veces el promedio todavía no es confiable">pocos datos</span>}
              {g.fh ? <span className="tfam"><span className="tag fam">familia {g.fh.fam.nombre}</span> estándar <b>{fHM(g.fh.porUnidad)}</b>{g.fh.porUnion != null && <span className="mut">{unTxt(g.fh)}</span>} <span className="mut">· {g.fh.n} {g.fh.n === 1 ? 'vez' : 'veces'}, {g.fh.nPiezas} {g.fh.nPiezas === 1 ? 'pieza' : 'piezas'}</span>
                {g.prom > 0 && g.fh.nPiezas > 1 && Math.abs(g.prom - g.fh.porUnidad) / g.fh.porUnidad > 0.2 && <span className="tag warn" title="Su promedio propio se aleja más de 20 % del de la familia: revisá si de verdad se fabrica igual">se aleja {Math.round((g.prom - g.fh.porUnidad) / g.fh.porUnidad * 100)}% de la familia</span>}</span>
                : g.sinUn ? <span className="tfam"><span className="tag fam">familia {g.sinUn.nombre}</span> <span className="tag warn" title="Es una familia por unión: abrí la ficha (▸) y cargá cuántas uniones tiene">faltan las uniones</span></span>
                : <SugFam k={g.k} nombre={g.nombre} chico />}
              {(() => { const rc = g.regs.filter(r => r.hc > 0 && !r.fuera && !r.cot); return rc.length > 0 && <span className="mut" title={`Promedio del corte de material en las ${rc.length === 1 ? 'vez' : rc.length + ' veces'} que se cargó aparte (ya está incluido en el promedio de la pieza)`}>✂ corte ≈ {fHM(rc.reduce((a, r) => a + r.hc / Math.max(1, r.cant), 0) / rc.length)} por unidad</span>; })()}
              {cu != null && <span title={parcial ? `Costo parcial: falta ${fl.join(', ')}` : 'Material + mano de obra, con los precios y tarifas de hoy'}>≈ <b>{fPlata(cu)}</b>{parcial && '*'} <span className="mut">por unidad</span></span>}
              {g.n > 0 && parcial && <span className="tag warn" title="Completá la ficha de la pieza (abrila con ▸)">falta {fl.join(', ')}</span>}
              {g.n > 0 && cu == null && <span className="tag warn" title="Completá la ficha de la pieza (abrila con ▸)">sin costo: falta {fl.join(', ') || 'tarifa'}</span>}
              {g.nCot > 0 && <span className="tag">{g.nCot} {g.nCot === 1 ? 'cotización' : 'cotizaciones'}</span>}
              {g.n === 0 && (() => { const q = g.regs.find(r => r.cot); if (!q) return null; const c = E.costo(S, q, STK), hu = q.desg && q.desg.length ? (q.hh + q.desg.reduce((a, h) => a + h.hh, 0)) / q.cant : q.hu; return <span title="Estimación de la cotización más reciente: es tentativa y no cuenta como tiempo estándar"><span className="mut">cotizado (tentativo)</span> {fHM(hu)} por unidad{q.desg && q.desg.length ? ' (con subítems)' : ''}{c.total > 0 && <> · ≈ <b>{fPlata(c.unit)}</b> por unidad</>}</span>; })()}
              <span className="mut">{g.operacionId ? operName(S, g.operacionId) : [...new Set(g.regs.flatMap(r => r.hhCat ? Object.keys(r.hhCat).map(id => (E.tarifaDe(S, id) || {}).nombre).filter(Boolean) : []))].join(' + ') || '—'}{g.ult ? ` · última ${fFecha(g.ult)}` : ''}</span>
            </div></div>
            {on && <div className="ficha"><b>Ficha de la pieza</b>
              {(() => { const ms = fi.noMat ? null : E.matStock(S, fi, STK), pU = E.pesoUDe(S, fi, ms && ms.it);
                if (ms && ms.usdU != null) return <span className="mut">Material por unidad: <b>{fPlata(ms.usdU)}</b> ({precioTxt(ms)}){pU ? ` · ${fN(pU.kg)} kg por unidad${pU.auto ? ' (kg/m de StockApp)' : ''}` : ''}</span>;
                const m = E.materialDe(S, fi.material), pu = pU ? pU.kg : 0;
                return <>{ms && <span className="tag warn" title="Mientras tanto se usa el material genérico, si la ficha lo tiene">StockApp: falta {ms.falta}</span>}
                  <label>Material genérico (respaldo)<select className="ci" aria-label="Material genérico de la pieza" value={fi.material || ''} disabled={!pm.admin} onChange={e => setFicha(g.k, { material: e.target.value })}><option value="">—</option>{(S.materiales || []).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
                  <label>Peso por unidad (kg)<EdIn className="num" type="number" min="0" step="0.01" value={fi.pesoU ?? ''} placeholder={pU && pU.auto ? fN(pU.kg) : undefined} disabled={!pm.admin} onCommit={v => setFicha(g.k, { pesoU: v === '' ? null : Number(v) })} /></label>
                  {m && pu > 0 ? <span className="mut">Material por unidad: <b>{fPlata(pu * (Number(m.precio) || 0))}</b> <span className="tag">precio genérico</span> ({fN(pu)} kg × {fPlata(m.precio)}/kg · al {fFecha(m.fecha)})</span> : <span className="mut">{fi.noMat ? 'No consume material de stock: sin costo de material.' : ms ? 'Mientras el ítem no tenga precio en StockApp, se usa el material genérico × peso.' : 'Elegí el ítem de StockApp en la ficha para tomar su precio.'}</span>}</>; })()}
              <FichaStockLinea k={g.k} nombre={g.nombre} />
            </div>}
            {on && g.rec && <RecetaEstim g={g} e={EST[g.k]} onEditar={() => setRecEd(g.rec)} onCotizar={() => setCot(E.cotDesdeReceta(S, g.rec, STK))} />}
            {on && <CostoUnidad g={g} origen={origen} cu={cu} />}
            {on && g.regs.length > 0 && <div className="scroll"><table className="tt ttiem"><thead><tr><th>Fecha</th><th>Origen</th><th className="num">Cant.</th><th>Operarios</th><th className="num">HH</th><th className="num">Por unidad</th><th>Material</th><th className="num">Peso total kg</th><th className="num">Costo total</th><th className="num">Costo unit.</th><th></th></tr></thead>
              <tbody>{g.regs.map(r => { const c = E.costo(S, r, STK), d = !r.cot && r.plan > 0 ? (r.hh - r.plan) / r.plan * 100 : null, abre = !dcer.includes(r.id);
                return <React.Fragment key={(r.cot ? 'q' : 't') + r.id}><tr className={(r.fuera ? 'fuera ' : '') + (r.cot ? 'cot' : '')}>
                  <td>{r.sinF ? <span className="tag" title="Finalizada sin fecha puntual: horas estimadas, no entra al promedio">sin fecha</span> : fFecha(r.fecha)}</td><td>{origen(r)}</td><td className="num">{fN(r.cant)}</td>
                  <td>{r.ops.length ? r.ops.map(o => opName(S, o)).join(', ') : r.opsTxt ? r.opsTxt : <span className="mut">—</span>}</td>
                  <td className="num" title={r.det || (r.hc ? `De estas, ${fN(r.hc)} HH de corte de material` : undefined)}>{fH2(r.hh)}{r.est && <small className="mut tcor" title="Horas estimadas (planificadas): finalizada sin fecha y sin HH reales">est.</small>}{r.hc > 0 && <small className="mut tcor">✂ {fN(r.hc)}</small>}{d != null && Math.abs(d) >= 1 && <small className={'tdes ' + (d > 0 ? 'c-bad' : 'c-ok')} title={`Planificado: ${fN(r.plan)} HH`}>{d > 0 ? '+' : ''}{Math.round(d)}%</small>}</td>
                  <td className="num"><b>{fHM(r.hu)}</b></td>
                  <td>{c.fuente === 'stock' || c.fuente === 'nomat' ? <span className="mut" title={c.fuente === 'stock' ? precioTxt(c.ms) : undefined}>{c.fuente === 'stock' ? c.ms.it.codigo || c.matNom : 'sin material'}<small> · {c.fuente === 'stock' ? 'StockApp' : 'ficha'}</small></span>
                    : <select className="ci" aria-label="Material" value={r.material || ''} disabled={(r.cot || r.hist) && !pm.admin} onChange={e => setReg(r, { material: e.target.value })}><option value="">{c.deFicha.material && c.m ? `${c.m.nombre} (de la ficha)` : '—'}</option>{(S.materiales || []).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select>}</td>
                  <td className="num"><EdIn className="num" type="number" min="0" step="0.1" value={r.peso ?? ''} placeholder={c.deFicha.peso ? fN(c.peso) : undefined} title={c.deFicha.peso ? 'Peso total tomado de la ficha (por unidad × cantidad)' : undefined} disabled={(r.cot || r.hist) && !pm.admin} onCommit={v => setReg(r, { peso: v === '' ? null : Number(v) })} /></td>
                  <td className="num" title={`Material ${fPlata(c.mat)} + mano de obra ${fPlata(c.mo)}${c.det ? ` (${c.det.map(x => `${x.nombre} ${fN(x.h)} h × ${x.t ? fPlata(x.t.valor) : '?'}/h`).join(' + ')})` : c.vh ? ` (${fN(r.hh)} HH × ${fPlata(c.vh.valor)}/h)` : ''}`}>{c.total > 0 ? fPlata(c.total) : '—'}{c.falta.length > 0 && <small className="mut tfal">falta {c.falta.join(', ')}</small>}{c.hijas && <button type="button" className="lnk sm tdesg" aria-expanded={abre} onClick={() => setDcer(a => a.includes(r.id) ? a.filter(x => x !== r.id) : [...a, r.id])}>{abre ? '▾' : '▸'} incluye {c.hijas.length} {c.hijas.length === 1 ? 'pieza hija' : 'piezas hijas'}</button>}</td>
                  <td className="num"><b>{c.total > 0 ? fPlata(c.unit) : '—'}</b></td>
                  <td><div className="acts">{r.hist ? <>{pm.admin && <button onClick={() => borrarHist(r)} title="Borrar esta fabricación del historial">🗑</button>}<button className={r.fuera ? 'on' : ''} onClick={() => { setReg(r, { tiempoFuera: !r.fuera }); ui.toast(r.fuera ? 'Vuelve a contar en el promedio' : 'Descartada: ya no cuenta en el promedio'); }} title={r.fuera ? 'Volver a contarla en el promedio' : 'Descartar del promedio (por ejemplo, si está mal cargada)'}>{r.fuera ? 'Incluir' : 'Descartar'}</button></>
                    : r.hijaDe ? pm.admin && <button onClick={() => setCot((S.cotizaciones || []).find(x => x.id === r.hijaDe) || {})} title="Editar el conjunto con sus subítems">✎</button>
                    : r.cot ? pm.admin && <><button onClick={() => setCot((S.cotizaciones || []).find(x => x.id === r.id) || r)} title="Editar la cotización">✎</button><button onClick={() => borrarCot(r)} title="Borrar la cotización">🗑</button></>
                    : <><button onClick={() => ui.modal({ k: 'task', id: r.id })} title="Abrir la tarea">✎</button><button className={r.fuera ? 'on' : ''} onClick={() => { setReg(r, { tiempoFuera: !r.fuera }); ui.toast(r.fuera ? 'Vuelve a contar en el promedio' : 'Descartada: ya no cuenta en el promedio'); }} title={r.fuera ? 'Volver a contarla en el promedio' : 'Descartar del promedio (por ejemplo, si salió mal)'}>{r.fuera ? 'Incluir' : 'Descartar'}</button></>}</div></td>
                </tr>
                {c.hijas && abre && <tr className="desg"><td colSpan={11}><DesgCosto r={r} c={c} /></td></tr>}
                </React.Fragment>; })}</tbody></table></div>}
          </div>; })}</div>}
    </section>
    {cot && <CotEditor r={cot} onClose={() => setCot(null)} />}
    {ffich && <FichasHist onClose={() => setFfich(false)} />}
    {agr && <AgruparDlg ks={sel} G={G} onClose={ok => { setAgr(false); if (ok) setSel([]); }} />}
    {vproc && <ProcesosDlg onClose={() => setVproc(false)} />}
    {vfam && <FamiliasDlg G={G} onClose={() => setVfam(false)} />}
    {vrec && <RecetasDlg onClose={() => setVrec(false)} />}
    {recEd && <RecetaEdit r={recEd} onClose={() => setRecEd(null)} />}
  </div>;
}
// Árbol de costos de una fabricación con piezas hijas (03/12): el trabajo propio del padre y cada hija anidada, con su material, mano de obra,
// total y costo por unidad; al pie, el total del lote y por pieza (propio + hijas).
function DesgCosto({ r, c }) {
  const cant = Math.max(1, Number(r.cant) || 1);
  return <div className="desgbox"><div className="mut desgt">Costos de {r.nombre} · {fFecha(r.fecha)} · lote de {fN(r.cant)} u. (trabajo propio + {c.hijas.length} {c.hijas.length === 1 ? 'pieza hija' : 'piezas hijas'})</div>
    <table className="tt tdg tdg2"><thead><tr><th>Pieza</th><th className="num">Cant.</th><th className="num">HH</th><th>Material</th><th className="num">Peso total kg</th><th className="num">Material US$</th><th className="num">Mano de obra US$</th><th className="num">Total US$</th><th className="num">Por unidad US$</th></tr></thead>
      <tbody><tr className="tdg-p"><td><b>{r.nombre}</b> <small className="mut">· trabajo propio</small></td><td data-l="Cant." className="num">{fN(r.cant)}</td><td data-l="HH" className="num">{fH2(r.hh)}</td><td data-l="Material">{c.matNom || <span className="mut">—</span>}</td><td data-l="Peso total kg" className="num">{c.propio.mat > 0 ? fN(c.peso) : '—'}</td><td data-l="Material US$" className="num">{fPlata(c.propio.mat)}</td><td data-l="Mano de obra US$" className="num">{fPlata(c.propio.mo)}</td><td data-l="Total US$" className="num"><b>{fPlata(c.propio.total)}</b></td><td data-l="Por unidad US$" className="num">{fPlata(c.propio.total / cant)}</td></tr>
        {c.hijas.map(h => <tr key={h.id}><td style={{ paddingLeft: 8 + h.nivel * 14 }}><span className="mut">└ </span>{h.nombre}{h.terc && <small className="mut"> · tercerizada (sin costo)</small>}</td><td data-l="Cant." className="num">{fN(h.cant)}</td><td data-l="HH" className="num">{fH2(h.hh)}{h.est && <small className="mut" title="Horas estimadas (planificadas): finalizada sin fecha y sin HH reales"> est.</small>}</td><td data-l="Material">{h.c.matNom || <span className="mut">—</span>}</td><td data-l="Peso total kg" className="num">{h.c.mat > 0 ? fN(h.c.peso) : '—'}</td><td data-l="Material US$" className="num">{fPlata(h.c.mat)}</td><td data-l="Mano de obra US$" className="num">{fPlata(h.c.mo)}{h.c.falta.length > 0 && <small className="mut tfal">falta {h.c.falta.join(', ')}</small>}</td><td data-l="Total US$" className="num">{fPlata(h.c.total)}</td><td data-l="Por unidad US$" className="num">{fPlata(h.c.unit)}</td></tr>)}
        <tr className="tdg-t"><td colSpan={5}><b>Total del lote</b> <span className="mut">(propio + hijas) · {fN(r.cant)} u.</span></td><td className="num" data-l="Material US$">{fPlata(c.mat)}</td><td className="num" data-l="Mano de obra US$">{fPlata(c.mo)}</td><td className="num" data-l="Total del lote US$"><b>{fPlata(c.total)}</b></td><td className="num" data-l="Por pieza US$"><b>{fPlata(c.unit)}</b></td></tr></tbody></table></div>;
}
// 17/12: OV/OC cargada antes de la receta (o desglosada a mano): la desglosa o la vincula, con confirmación
function vincularRec(S, up, ui, t, pm) {
  const pr = E.vincularReceta(S, t.id); if (!pr.ok) return;
  const rc = E.recetaDe(S, t.nombre);
  const texto = pr.desglose ? `Se arma el árbol de «${t.nombre}» según su receta: ${pr.nuevas} ${pr.nuevas === 1 ? 'pieza' : 'piezas'}, con las cantidades multiplicadas por las de la OV/OC.`
    : `Se vinculan a la receta ${pr.vinc} ${pr.vinc === 1 ? 'pieza que ya estaba cargada' : 'piezas que ya estaban cargadas'} (por su código)${pr.nuevas ? ` y se ${pr.nuevas === 1 ? 'agrega 1 pieza que faltaba' : 'agregan ' + pr.nuevas + ' piezas que faltaban'}` : ''}. Así los cambios futuros de la receta le llegan.${pr.sueltas.length ? ' No están en la receta y quedan como están: ' + pr.sueltas.join(', ') + '.' : ''}`;
  ui.confirmar({ titulo: pr.desglose ? '¿Desglosar según la receta?' : '¿Vincular a la receta?', texto: texto + ' Se deshace con ↶.', si: pr.desglose ? 'Sí, desglosar' : 'Sí, vincular',
    onSi: () => { let sIni = null, sFin = null; up(s => { sIni = s; sFin = E.vincularReceta(s, t.id).S; return sFin; }); if (sFin) pedirFichas(sIni, sFin, ui, pm, true); ui.toast(pr.desglose ? `Desglosada según la receta de ${rc.k}` : `Vinculada a la receta de ${rc.k}${pr.nuevas ? ` · ${pr.nuevas} agregadas` : ''}`); } });
}
// ===== Recetas (17/12): producto final → piezas que lo forman (varios niveles). Al cargar un repuesto con ese código, la app arma sola el árbol =====
const recTxt = (S, r) => { const n = E.recetaN(r.items), nv = E.recetaNiv(r.items); return `${n} ${n === 1 ? 'pieza' : 'piezas'}${nv > 1 ? ` en ${nv} niveles` : ''} · ${r.op ? 'trabajo propio: ' + operName(S, r.op) : 'sin trabajo propio'}`; };
const ovsReceta = (S, id) => S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && t.receta === id);
function RecetasDlg({ onClose }) {
  const { S, up, ui, pm } = useApp(); const [ed, setEd] = useState(null), [desde, setDesde] = useState(false), [q, setQ] = useState(''), [ab, setAb] = useState({});
  const R = [...(S.recetas || [])].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }));
  const qq = q.trim().toLowerCase();
  const nH = useMemo(() => { const m = {}; S.tareas.forEach(t => { if (t.parentId && !t.parte && !t.corte) m[t.parentId] = (m[t.parentId] || 0) + 1; }); return m; }, [S.tareas]);   // hijas reales (sin las partes de una pieza partida)
  const conHijas = useMemo(() => S.tareas.filter(t => t.tipo === 'rep' && !t.parentId && nH[t.id]).sort((a, b) => String(b.creada || '').localeCompare(String(a.creada || ''))), [S.tareas, nH]);
  const borrar = r => ui.confirmar({ titulo: '¿Borrar la receta?', texto: `Se borra la receta de «${r.nombre}». Las OV/OC que ya se desglosaron con ella quedan como están. Podés deshacerlo con ↶.`, si: 'Sí, borrar', peligro: true, onSi: () => { up(s => ({ ...s, recetas: (s.recetas || []).filter(x => x.id !== r.id) })); ui.toast('Receta borrada'); } });
  const arbol = (l, niv) => (l || []).map(n => <React.Fragment key={n.id}><li style={{ paddingLeft: niv * 16 }}><span className="mut">{niv ? '└ ' : ''}</span>{n.nombre} <b>× {fN(n.cant)}</b>{n.op ? <small className="mut"> · {operName(S, n.op)}{(n.items || []).length ? ' (trabajo propio)' : ''}</small> : null}</li>{arbol(n.items, niv + 1)}</React.Fragment>);
  return <Modal title="Recetas de productos" wide onClose={onClose} foot={<><span className="sp" /><button className="btn pri-b" data-enter onClick={onClose}>Listo</button></>}>
    <div className="row"><p className="mut" style={{ flex: 1, margin: 0 }}>Cada receta dice qué piezas forman un producto final. Al cargar una OV/OC de ese código (con «+ Repuesto» o «Importar repuestos») la app arma sola el árbol, con las cantidades multiplicadas por las de la OV/OC.</p>
      {pm.admin && <><button className="btn" onClick={() => setDesde(v => !v)} aria-expanded={desde}>Desde un repuesto</button><button className="btn pri-b" onClick={() => setEd({ nueva: true })}>+ Nueva receta</button></>}</div>
    {desde && <div className="rec-desde"><b>Elegí un repuesto ya cargado con sus piezas hijas</b> <span className="mut">(se copia su árbol a una receta nueva, para revisarla antes de guardar)</span>
      <input type="search" placeholder="Buscar OV/OC, cliente o pieza" value={q} onChange={e => setQ(e.target.value)} />
      {conHijas.length === 0 ? <p className="mut">No hay repuestos con piezas hijas.</p> : <ul className="rec-lst">{conHijas.filter(t => !qq || [t.orden, t.cliente, t.nombre].join(' ').toLowerCase().includes(qq)).slice(0, 40).map(t => <li key={t.id}><button className="lnk" onClick={() => { const r = E.recetaDesdeTarea(S, t.id); if (!r || !r.items.length) { ui.toast('Ese repuesto no tiene piezas hijas para copiar'); return; } setDesde(false); setEd({ ...r, nueva: true }); }}>{t.nombre}</button> <span className="mut">· {t.orden || 'S/N'}{t.cliente ? ' · ' + t.cliente : ''} · {nH[t.id]} {nH[t.id] === 1 ? 'hija' : 'hijas'}{E.recetaDe(S, t.nombre) ? ' · ese código ya tiene receta' : ''}</span></li>)}</ul>}
    </div>}
    {R.length === 0 ? <Vacio ic="buscar" t="Todavía no hay recetas">Creá una con «+ Nueva receta» o copiala de un repuesto que ya desglosaste con «Desde un repuesto».</Vacio>
      : <div className="rec-cards">{R.map(r => { const ov = ovsReceta(S, r.id), on = !!ab[r.id]; return <div key={r.id} className={'dgrp rec-card' + (on ? ' on' : '')}>
        <div className="dgrp-h"><button className="dgrp-t" aria-expanded={on} onClick={() => setAb(a => ({ ...a, [r.id]: !a[r.id] }))}><span className="car">{on ? '▾' : '▸'}</span><b>{r.nombre}</b></button>
          <span className="mut rec-res">{recTxt(S, r)}{ov.length ? ` · usada en ${ov.length} OV/OC` : ''}</span>
          {pm.admin && <span className="acts"><button onClick={() => setEd(r)} title="Editar la receta">✎ Editar</button><button onClick={() => borrar(r)} title="Borrar la receta">🗑</button></span>}</div>
        {on && <ul className="rec-arbol">{arbol(r.items, 0)}</ul>}</div>; })}</div>}
    {ed && <RecetaEdit r={ed} onClose={() => setEd(null)} />}
  </Modal>;
}
// 17/12: árbol de la receta en Tiempos y Costos con el tiempo y costo estimado de cada pieza (por 1 unidad del producto)
function RecetaEstim({ g, e, onEditar, onCotizar }) {
  const { S, ui, pm } = useApp(); if (!e) return null;
  const fu = { promedio: 'promedio real', familia: 'familia', 'cotización': 'cotización', ficha: 'ficha', agrupa: 'agrupa' };
  const filas = []; const rec = (n, niv, mult) => { filas.push({ n, niv, mult }); n.items.forEach(h => rec(h, niv + 1, mult * h.cant)); }; rec(e, 0, 1);
  return <div className="recest"><div className="row"><b>Receta · estimado por 1 unidad</b><small className="mut">Cada pieza toma su promedio real (o el de su familia, una cotización o los tiempos de su ficha) y el material de su ficha. Cuando se fabrique, aparecen los registros reales.</small><span className="sp" />{pm.admin && <><button className="btn sm" onClick={onEditar}>✎ Editar receta</button><button className="btn sm pri-b" onClick={onCotizar} title="Abre «Cotizar» con las piezas de la receta como subítems y las horas estimadas">Cotizar</button></>}</div>
    <div className="scroll"><table className="tt tdg tdg2 recest-t"><thead><tr><th>Pieza</th><th className="num">Cant.</th><th>Tiempo por unidad</th><th className="num">Material US$</th><th className="num">Mano de obra US$</th><th className="num">Subtotal US$</th><th></th></tr></thead>
      <tbody>{filas.map(({ n, niv, mult }, i) => { const prop = i === 0 ? (g.rec.op ? 'trabajo propio' : 'agrupa') : null;
        return <tr key={n.id + i} className={i === 0 ? 'tdg-p' : ''}><td style={{ paddingLeft: 8 + niv * 16 }}>{niv ? <span className="mut">└ </span> : null}{i === 0 ? <><b>{n.nombre}</b> <small className="mut">· {prop}</small></> : n.nombre}</td>
          <td data-l="Cant." className="num">{i === 0 ? 1 : fN(mult)}</td>
          <td data-l="Tiempo">{n.fuente === 'agrupa' ? <span className="mut">—</span> : n.hu != null ? <>{fHM(n.hu)} <small className="mut">· {fu[n.fuente] || ''}</small></> : <span className="tag warn">falta {n.falta.join(', ')}</span>}{n.hu != null && n.falta.length > 0 && <small className="mut tfal">falta {n.falta.join(', ')}</small>}</td>
          <td data-l="Material US$" className="num">{n.mat > 0 ? fPlata(n.mat * mult) : '—'}</td><td data-l="Mano de obra US$" className="num">{n.mo > 0 ? fPlata(n.mo * mult) : '—'}</td><td data-l="Subtotal US$" className="num">{n.unit > 0 ? fPlata(n.unit * mult) : '—'}</td>
          <td><button className="lnk sm" onClick={() => ui.ficha({ key: n.k || E.claveCod(n.nombre), nombre: n.nombre })}>✎ Ficha</button></td></tr>; })}
        <tr className="tdg-t"><td colSpan={2}><b>Total por unidad</b>{e.faltaN > 0 && <span className="mut"> · incompleto: falta en {e.faltaN} {e.faltaN === 1 ? 'pieza' : 'piezas'}</span>}</td><td data-l="Tiempo"><b>{fHM(e.huT)}</b></td><td colSpan={2} /><td data-l="Total US$" className="num"><b>{fPlata(e.unitT)}</b></td><td /></tr></tbody></table></div></div>;
}
function RecetaEdit({ r, onClose }) {
  const { S, up, ui } = useApp(); const nueva = !!r.nueva;
  const NOM = useMemo(() => E.nombresPiezas(S), [S.tareas, S.historico, S.cotizaciones]), LN = useMemo(() => [...new Set(Object.values(NOM))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })), [NOM]);
  const nodo = () => ({ id: E.uid(), nombre: '', cant: 1, op: '', items: [] });
  const [nom, setNom] = useState(r.nombre || ''), [op, setOp] = useState(r.op || ''), [items, setItems] = useState(() => (r.items || []).length ? r.items : [nodo()]);
  const mapa = (l, id, f) => l.flatMap(n => n.id === id ? f(n) : [{ ...n, items: mapa(n.items || [], id, f) }]);
  const cambia = (id, p) => setItems(l => mapa(l, id, n => [{ ...n, ...p }]));
  const hija = id => setItems(l => mapa(l, id, n => [{ ...n, items: [...(n.items || []), nodo()] }]));
  const quitar = id => setItems(l => mapa(l, id, () => []));
  const OPS = S.operaciones || [];
  const fila = (n, niv) => <React.Fragment key={n.id}>
    <div className="rec-f" style={{ '--niv': niv }}>
      <span className="rec-ind mut">{niv ? '└' : '•'}</span>
      <input className="rec-nom" list="rec-piezas" aria-label="Pieza (código y descripción)" placeholder="Código y descripción de la pieza" value={n.nombre} onChange={e => cambia(n.id, { nombre: e.target.value })} />
      <label className="rec-c" title={niv ? 'Cuántas lleva 1 unidad de la pieza de arriba' : 'Cuántas lleva 1 unidad del producto'}>Cant.<input type="number" min="0" step="1" value={n.cant} onChange={e => cambia(n.id, { cant: e.target.value })} /></label>
      <select aria-label="Operación" value={n.op || ''} onChange={e => cambia(n.id, { op: e.target.value })}><option value="">{(n.items || []).length ? '— sin trabajo propio —' : '— la de su historial —'}</option>{OPS.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select>
      <button type="button" className="btn sm" disabled={!n.nombre.trim()} onClick={() => ui.ficha({ key: E.claveCod(n.nombre), nombre: n.nombre.trim() })} title="Material, largo, peso, familia y operaciones de la pieza (se guarda por código, aunque no se haya fabricado nunca)">✎ Ficha</button>
      <button type="button" className="btn sm" onClick={() => hija(n.id)} title="Agregar una pieza adentro de esta (por ejemplo, las piezas de un subconjunto soldado)">＋ Hija</button>
      <button type="button" className="btn sm ghost" onClick={() => quitar(n.id)} title="Quitar esta pieza (y las de adentro)" aria-label="Quitar">🗑</button>
    </div>
    {(n.items || []).map(h => fila(h, niv + 1))}</React.Fragment>;
  const limpiar = l => l.filter(n => n.nombre.trim()).map(n => ({ id: n.id, nombre: n.nombre.trim(), cant: Math.max(0.001, Math.round((Number(String(n.cant).replace(',', '.')) || 1) * 1000) / 1000), op: n.op || '', items: limpiar(n.items || []) }));
  const guardar = () => {
    const k = E.claveCod(nom); if (!nom.trim() || !k) { ui.toast('Poné el código y la descripción del producto'); return; }
    const its = limpiar(items); if (!its.length) { ui.toast('Agregá al menos una pieza'); return; }
    const otra = (S.recetas || []).find(x => x.k === k && x.id !== r.id); if (otra) { ui.toast(`Ya hay una receta para ${k}: editá esa («${otra.nombre}»)`); return; }
    const rec = { id: nueva ? E.uid() : r.id, k, nombre: nom.trim(), op, items: its };
    const conRec = s => ({ ...s, recetas: nueva ? [...(s.recetas || []), rec] : (s.recetas || []).map(x => x.id === rec.id ? rec : x) });
    const pr = nueva ? { ovs: [] } : E.aplicarReceta(conRec(S), rec);
    if (!pr.ovs.length) { up(conRec); ui.toast(nueva ? 'Receta guardada: las próximas OV/OC de ' + k + ' se desglosan solas' : 'Receta actualizada'); onClose(); return; }
    const sum = (c) => pr.ovs.reduce((a, o) => a + o[c], 0), nt = pr.ovs.flatMap(o => o.noTocadas.map(x => `${o.orden || 'S/N'}: ${x}`));
    const texto = `La receta se usa en ${pr.ovs.length} OV/OC sin finalizar (${pr.ovs.map(o => o.orden || 'S/N').join(', ')}). Si aplicás el cambio: ${[sum('nuevas') && (sum('nuevas') === 1 ? 'se agrega 1 pieza' : `se agregan ${sum('nuevas')} piezas`), sum('cambiadas') && (sum('cambiadas') === 1 ? 'se ajusta 1' : `se ajustan ${sum('cambiadas')}`), sum('borradas') && (sum('borradas') === 1 ? 'se borra 1 que ya no va' : `se borran ${sum('borradas')} que ya no van`)].filter(Boolean).join(', ') || 'no cambia ninguna pieza'}.${nt.length ? ' No se tocan, porque ya están empezadas: ' + nt.join('; ') + '.' : ''} Lo empezado o finalizado nunca se cambia. Se deshace con ↶.`;
    ui.confirmar({ titulo: '¿Llevar el cambio a las OV/OC sin finalizar?', texto, si: 'Sí, aplicar a las OV/OC', no: 'No, solo la receta',
      onSi: () => { up(s => E.aplicarReceta(conRec(s), rec).S); ui.toast(`Receta actualizada y aplicada a ${pr.ovs.length} OV/OC`); onClose(); },
      onNo: () => { up(conRec); ui.toast('Receta actualizada (las OV/OC ya cargadas quedaron como estaban)'); onClose(); } });
  };
  return <Modal title={nueva ? 'Nueva receta' : 'Editar receta'} wide onClose={onClose} foot={<><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" onClick={guardar}>{nueva ? 'Guardar receta' : 'Guardar cambios'}</button></>}>
    <datalist id="rec-piezas">{LN.map(x => <option key={x} value={x} />)}</datalist>
    <div className="form rec-prod">
      <label className="g2">Producto final (código y descripción, como viene en la OV/OC)<input list="rec-piezas" value={nom} onChange={e => setNom(e.target.value)} placeholder="por ejemplo TPFR-400-100-010-0200 Transmisión de cinta" autoFocus={nueva && !nom} /></label>
      <div className="row rec-fp"><button type="button" className="btn sm" disabled={!nom.trim()} onClick={() => ui.ficha({ key: E.claveCod(nom), nombre: nom.trim() })}>✎ Ficha del producto</button></div>
      <label>Trabajo propio del producto<select value={op} onChange={e => setOp(e.target.value)}><option value="">— sin trabajo propio (solo agrupa) —</option>{OPS.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
    </div>
    {nom.trim() && <p className="mut">Se reconoce por el código <b>{E.claveCod(nom)}</b>. {op ? 'El trabajo propio (por ejemplo el armado o la soldadura final) va en una pieza con el nombre del producto, y adentro sus piezas.' : ''}</p>}
    <div className="row"><b>Piezas</b><small className="mut">Cantidad por 1 unidad de la pieza de arriba. «＋ Hija» arma un subconjunto. La operación y las horas, si no las elegís, salen del historial de cada pieza.</small><span className="sp" /><button type="button" className="btn sm" onClick={() => setItems(l => [...l, nodo()])}>+ Pieza (Add part)</button></div>
    <div className="rec-tree">{items.map(n => fila(n, 0))}</div>
  </Modal>;
}
// Agrupar en familia: las piezas tildadas van a una familia existente o a una nueva
function AgruparDlg({ ks, G, onClose }) {
  const { S, up, ui } = useApp(); const FAMS = famOrden(S);
  const ya = [...new Set(ks.map(k => (E.familiaDe(S, k) || {}).id).filter(Boolean))];
  const [id, setId] = useState(ya.length === 1 ? ya[0] : FAMS.length ? '' : '+'); const [nom, setNom] = useState(''); const [tipo, setTipo] = useState(''); const [base, setBase] = useState(''); const [peso, setPeso] = useState('3');
  const gs = ks.map(k => G.find(g => g.k === k)).filter(Boolean), ops = [...new Set(gs.map(g => g.operacionId).filter(Boolean))];
  // familia por unión (25/11): las uniones de cada pieza se cargan acá mismo (quedan en su ficha)
  const esUn = id === '+' ? tipo === 'union' : E.porUnion(FAMS.find(x => x.id === id));
  const [uns, setUns] = useState(() => Object.fromEntries(ks.map(k => [k, E.unionesDe(S, k) || ''])));
  const n = gs.reduce((a, g) => a + g.n, 0), pu = n ? gs.reduce((a, g) => a + (g.prom || 0) * g.n, 0) / n : null;
  const gu = gs.filter(g => g.n && Number(uns[g.k]) > 0), nu = gu.reduce((a, g) => a + g.n, 0), pj = nu ? gu.reduce((a, g) => a + g.prom / Number(uns[g.k]) * g.n, 0) / nu : null;
  const ok = () => { if (id === '+' && !nom.trim()) { ui.toast('Poné el nombre de la familia'); return; } if (!id) { ui.toast('Elegí la familia'); return; }
    up(s => { let a = s, fid = id; if (id === '+') [a, fid] = nuevaFam(a, nom, null, tipo, Number(base) > 0 ? { base: Math.round(Number(base) * 1000) / 1000, basePeso: Math.max(1, Math.round(Number(peso)) || 3) } : null); a = ponFam(a, ks, fid);
      if (esUn) ks.forEach(k => { const v = Number(uns[k]); a = conFicha(a, k, { uniones: v > 0 ? Math.round(v) : '' }); }); return a; });
    ui.toast(`${ks.length} ${ks.length === 1 ? 'pieza agrupada' : 'piezas agrupadas'} en la familia ${id === '+' ? nom.trim() : (FAMS.find(x => x.id === id) || {}).nombre}`); onClose(true); };
  return <Modal title="Agrupar en familia de tiempo" onClose={() => onClose(false)} foot={<><span className="sp" /><button className="btn canc-b" onClick={() => onClose(false)}>Cancelar</button><button className="btn pri-b" data-enter onClick={ok}>Agrupar</button></>}>
    <p className="mut">{esUn ? 'Familia por unión: el tiempo lo marcan las uniones soldadas, no el largo. La app saca las horas por unión de todas las fabricaciones y a cada pieza le da horas por unión × sus uniones.' : 'Estas piezas se fabrican igual: van a compartir el tiempo estándar (el promedio por unidad de todas juntas).'} El material, el largo y el peso siguen siendo de cada pieza.</p>
    <ul className="famlst">{gs.map(g => <li key={g.k}><b>{g.nombre}</b> <span className="mut">· {g.n ? `${fHM(g.prom)} por unidad (${g.n} ${g.n === 1 ? 'vez' : 'veces'})` : 'sin fabricaciones'}{E.familiaDe(S, g.k) ? ` · hoy en ${E.familiaDe(S, g.k).nombre}` : ''}</span>
      {esUn && <label className="famun">Uniones (Joints) <input type="number" min="1" step="1" value={uns[g.k]} onChange={e => setUns(u => ({ ...u, [g.k]: e.target.value }))} placeholder="—" /></label>}
      {esUn && g.n > 0 && Number(uns[g.k]) > 0 && <span className="mut"> · {fHM(g.prom / Number(uns[g.k]))} por unión</span>}</li>)}</ul>
    {esUn ? pj != null && <p>Medidas juntas: <b>{fHM(pj)}</b> por unión <span className="mut">(sin contar las otras piezas que ya tenga la familia)</span></p>
      : pu != null && <p>Juntas: <b>{fHM(pu)}</b> por unidad <span className="mut">(sin contar las otras piezas que ya tenga la familia)</span></p>}
    {esUn && gs.some(g => !(Number(uns[g.k]) > 0)) && <p className="note">Las piezas sin uniones quedan en la familia pero no cuentan en el promedio ni reciben tiempo estándar hasta que las cargues.</p>}
    {ops.length > 1 && <p className="note">Ojo: tienen operaciones distintas ({ops.map(o => operName(S, o)).join(', ')}). Una familia debería tener una sola.</p>}
    <div className="fsel-campo"><span>Familia</span><FamSelect S={S} FAMS={FAMS} value={id} onChange={setId} antes={FAMS.length ? [{ v: '', t: '— Elegí —' }] : []} /></div>
    {id === '+' && <><label>Nombre de la familia nueva<input autoFocus value={nom} onChange={e => setNom(e.target.value)} placeholder={tipo === 'union' ? 'por ejemplo Bastidor caño 40×40' : 'por ejemplo Eje motor cinta, motor 1,5 HP'} /></label><TipoFam v={tipo} set={setTipo} />
      {tipo === 'union' && <div className="row fambase"><label>Base medida (h por unión) <input type="number" min="0" step="0.01" value={base} onChange={e => setBase(e.target.value)} placeholder="opcional, por ejemplo 0,83" /></label>
        <label>vale como <input type="number" min="1" step="1" value={peso} disabled={!(Number(base) > 0)} onChange={e => setPeso(e.target.value)} /> fabricaciones</label></div>}</>}
  </Modal>;
}
// 14/12: familias ordenadas: primero por tipo (la operación elegida, en el orden de Configuración; sin tipo al final) y después alfabéticamente
const famOrden = S => { const ops = S.operaciones || [], pos = f => { const i = ops.findIndex(o => o.id === f.operacionId); return i < 0 ? 9999 : i; };
  return [...(S.familias || [])].sort((x, y) => pos(x) - pos(y) || (x.nombre || '').localeCompare(y.nombre || '', 'es', { sensitivity: 'base' })); };
// 14/12: selector de familia con los tipos como desplegables (reemplaza al <select> de la ficha, Editar en lote y Agrupar). Usa el orden de famOrden; al abrir, solo queda abierto el tipo de la familia elegida.
// antes: opciones fijas arriba, [{ v: valor, t: texto }]. Se abre hacia abajo dentro de la ventana (no flota), así no se corta en el teléfono.
function FamSelect({ S, FAMS, value, onChange, disabled, antes = [] }) {
  const gOp = f => (S.operaciones || []).some(o => o.id === f.operacionId) ? f.operacionId : '';
  const sel = FAMS.find(f => f.id === value), [abierto, setAbierto] = useState(false), [ab, setAb] = useState({});
  const grupos = []; FAMS.forEach(f => { const g = gOp(f), u = grupos[grupos.length - 1]; if (u && u.g === g) u.l.push(f); else grupos.push({ g, l: [f] }); });
  const txt = value === '+' ? '+ Nueva familia…' : sel ? sel.nombre : (antes.find(a => a.v === value) || { t: '— Elegí —' }).t;
  const alternar = () => { if (!abierto) setAb(sel ? { [gOp(sel)]: true } : {}); setAbierto(!abierto); };
  const elegir = v => { onChange(v); setAbierto(false); };
  const opt = (v, t, extra) => <button key={'o' + v} type="button" role="option" aria-selected={value === v} className={'fsel-o' + (value === v ? ' on' : '')} onClick={() => elegir(v)}>{t}{extra}</button>;
  return <div className="fsel">
    <button type="button" className="fsel-b" disabled={disabled} aria-haspopup="listbox" aria-expanded={abierto} onClick={alternar}><span className="fsel-tx">{txt}</span><span className="car">{abierto ? '▴' : '▾'}</span></button>
    {abierto && <div className="fsel-p" role="listbox">
      {antes.map(a => opt(a.v, a.t))}
      {grupos.map(({ g, l }) => { const op = !!ab[g]; return <div key={'g' + g}>
        <button type="button" className="fsel-g" aria-expanded={op} onClick={() => setAb(a => ({ ...a, [g]: !a[g] }))}><span className="car">{op ? '▾' : '▸'}</span> {g ? operName(S, g) : 'Sin tipo'} <small className="mut">· {l.length} {l.length === 1 ? 'familia' : 'familias'}</small></button>
        {op && l.map(x => opt(x.id, x.nombre, <small className="mut"> · {E.codsFamilia(S, x.id).length} piezas</small>))}</div>; })}
      {opt('+', '+ Nueva familia…')}
    </div>}
  </div>;
}
// Crear o editar una familia de tiempo sin elegir piezas antes (14/12): nombre, tipo (operación) y por pieza / por unión; cada cambio y el borrado piden confirmación
function FamiliaEdit({ x, onClose }) {   // x: la familia a editar, o null para crear una nueva (sin piezas)
  const { S, up, ui } = useApp();
  const [nom, setNom] = useState(x ? x.nombre : ''), [op, setOp] = useState(x && x.operacionId || ''), [tipo, setTipo] = useState(x && E.porUnion(x) ? 'union' : ''), [base, setBase] = useState(''), [peso, setPeso] = useState('3');
  const guardar = () => {
    const n = nom.trim(); if (!n) { ui.toast('Poné el nombre de la familia'); return; }
    if ((S.familias || []).some(f => (!x || f.id !== x.id) && (f.nombre || '').trim().toLowerCase() === n.toLowerCase())) { ui.toast('Ya hay una familia con ese nombre'); return; }
    if (!x) { up(s => { const [a, id] = nuevaFam(s, n, null, tipo, Number(base) > 0 ? { base: Math.round(Number(base) * 1000) / 1000, basePeso: Math.max(1, Math.round(Number(peso)) || 3) } : null); return { ...a, familias: a.familias.map(f => f.id === id && op ? { ...f, operacionId: op } : f) }; });
      ui.toast('Familia creada: ' + n); onClose(op); return; }
    const lin = [], un0 = E.porUnion(x), un1 = tipo === 'union';
    if (n !== x.nombre) lin.push(`nombre "${x.nombre}" → "${n}"`);
    if (op !== (x.operacionId || '')) lin.push(`tipo ${x.operacionId ? operName(S, x.operacionId) : 'sin tipo'} → ${op ? operName(S, op) : 'sin tipo'}`);
    if (un0 !== un1) lin.push(un1 ? 'pasa a familia por unión' : 'pasa a familia por pieza');
    if (!lin.length) { onClose(); return; }
    ui.confirmar({ titulo: '¿Guardar los cambios de la familia?', si: 'Sí, guardar',
      texto: `Familia "${x.nombre}": ${lin.join('; ')}.` + (un0 === un1 ? '' : un1 ? ' Cada pieza va a necesitar sus uniones cargadas para tener tiempo estándar.' : ' Todas sus piezas van a llevar el mismo tiempo por unidad (las uniones quedan guardadas en las fichas).'),
      onSi: () => { up(s => ({ ...s, familias: (s.familias || []).map(f => { if (f.id !== x.id) return f; const r = { ...f, nombre: n }; if (op) r.operacionId = op; else delete r.operacionId; if (un1) r.tipo = 'union'; else delete r.tipo; return r; }) })); ui.toast('Familia actualizada'); onClose(op); } }); };
  const borrar = () => ui.confirmar({ titulo: '¿Borrar la familia?', peligro: true, si: 'Sí, borrar', texto: `Se borra la familia "${x.nombre}". Sus piezas vuelven a tener su tiempo propio y su propio material.`,
    onSi: () => { up(s => ({ ...ponFam(s, E.codsFamilia(s, x.id), ''), familias: (s.familias || []).filter(f => f.id !== x.id) })); ui.toast('Familia borrada'); onClose(); } });
  return <Modal title={x ? 'Editar familia de tiempo' : 'Nueva familia de tiempo'} arriba onClose={onClose} foot={<>{x && <button className="btn" onClick={borrar}>🗑 Borrar</button>}<span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" data-enter onClick={guardar}>{x ? 'Guardar' : 'Crear'}</button></>}>
    <label>Nombre de la familia<input autoFocus value={nom} onChange={e => setNom(e.target.value)} placeholder={tipo === 'union' ? 'por ejemplo Bastidor caño 40×40' : 'por ejemplo Eje motor cinta, motor 1,5 HP'} /></label>
    <label>Tipo (operación)<select value={op} onChange={e => setOp(e.target.value)}><option value="">— Sin tipo —</option>{(S.operaciones || []).map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
    <TipoFam v={tipo} set={setTipo} />
    {!x && tipo === 'union' && <div className="row fambase"><label>Base medida (h por unión) <input type="number" min="0" step="0.01" value={base} onChange={e => setBase(e.target.value)} placeholder="opcional, por ejemplo 0,83" /></label>
      <label>vale como <input type="number" min="1" step="1" value={peso} disabled={!(Number(base) > 0)} onChange={e => setPeso(e.target.value)} /> fabricaciones</label></div>}
    {!x && <p className="mut">Queda vacía: después le sumás piezas desde Tiempos y Costos («Agrupar en familia») o desde la ficha de cada pieza.</p>}
  </Modal>;
}
// Familias: ver sus piezas, cambiarles el nombre, sacar piezas o borrar la familia (las piezas vuelven a su tiempo propio)
function FamiliasDlg({ G, onClose }) {
  const { S, up, ui, pm, stock } = useApp(); const [ed, setEd] = useState(null), [ab, setAb] = useState({}); const FL = famOrden(S), gOp = f => (S.operaciones || []).some(o => o.id === f.operacionId) ? f.operacionId : ''; const NOM = useMemo(() => E.nombresPiezas(S), [S.tareas, S.historico, S.cotizaciones]);
  const sacar = (x, k) => { up(s => ponFam(s, [k], '')); ui.toast('Pieza sacada de la familia ' + x.nombre); };
  const enterBlur = e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); e.target.blur(); } };
  const ponBase = (x, campo, v) => { const n = campo === 'basePeso' ? Math.round(Number(v)) : Math.round(Number(v) * 1000) / 1000; if ((Number(x[campo]) || 0) === (n > 0 ? n : 0)) return;
    up(s => ({ ...s, familias: (s.familias || []).map(f => { if (f.id !== x.id) return f; const r = { ...f }; if (n > 0) r[campo] = n; else delete r[campo]; return r; }) })); };
  const ponUn = (k, v) => { const n = Math.round(Number(v)); if (n === E.unionesDe(S, k) || (!(n > 0) && !E.unionesDe(S, k))) return; up(s => conFicha(s, k, { uniones: n > 0 ? n : '' })); };
  return <Modal title="Familias de tiempo" wide onClose={onClose} foot={<><span className="sp" /><button className="btn pri-b" data-enter onClick={onClose}>Listo</button></>}>
    <div className="row"><p className="mut" style={{ flex: 1, margin: 0 }}>Cada familia junta piezas que se fabrican igual. Van ordenadas por tipo (la operación) y después por nombre. Para sumar piezas: tildalas en Tiempos y Costos y tocá "Agrupar en familia", o elegí la familia en la ficha de la pieza. Para cambiar el material de la familia, abrí la ficha de una de sus piezas.</p>{pm.admin && <button className="btn pri-b" onClick={() => setEd('nueva')}>+ Nueva familia</button>}</div>
    {ed && <FamiliaEdit x={ed === 'nueva' ? null : FL.find(f => f.id === ed) || null} onClose={op => { setEd(null); if (typeof op === 'string') setAb(a => ({ ...a, [op]: true })); }} />}
    {FL.length === 0 && <p className="note">Todavía no hay familias. Creá una con «+ Nueva familia».</p>}
    {FL.map((x, i) => { const ks = E.codsFamilia(S, x.id), un = E.porUnion(x), fu = un ? E.famUnion(S, x) : null, h = !un && ks.length ? E.historial(S, ks[0]) : null, fb = x.ficha || {}, it = fb.stockId && stock && stock.items ? stock.items.find(i => i.id === fb.stockId) : null;
      const g = gOp(x), abierto = !!ab[g], hdr = i === 0 || gOp(FL[i - 1]) !== g ? <button key={'h' + x.id} type="button" aria-expanded={abierto} onClick={() => setAb(a => ({ ...a, [g]: !a[g] }))} style={{ display: 'block', width: '100%', textAlign: 'left', margin: '10px 0 4px', padding: '8px 6px', background: 'transparent', border: 0, borderBottom: '1px solid rgba(255,255,255,.12)', color: 'inherit', font: 'inherit', fontSize: '1.05rem', fontWeight: 600, cursor: 'pointer' }}>{abierto ? '▾' : '▸'} {g ? operName(S, g) : 'Sin tipo'} <small className="mut" style={{ fontWeight: 400 }}>· {FL.filter(f => gOp(f) === g).length} {FL.filter(f => gOp(f) === g).length === 1 ? 'familia' : 'familias'}</small></button> : null;
      if (!abierto) return hdr;
      return [hdr, <div key={x.id} className="famcard"><div className="row"><b>{x.nombre}</b>{un && <span className="tag fam">por unión</span>}<span className="mut">{un ? fu && fu.porUnion != null ? `${fHM(fu.porUnion)} (${fH2(fu.porUnion)} h) por unión · ${baseTxt(fu)}` : 'sin fabricaciones con uniones ni base' : h ? `${fHM(h.porUnidad)} por unidad · ${h.n} ${h.n === 1 ? 'vez' : 'veces'}` : 'sin fabricaciones'}</span><span className="sp" />
        {pm.admin && <button className="btn sm" onClick={() => setEd(x.id)} title="Cambiar el nombre, el tipo o borrar la familia">✎ Editar</button>}</div>
        {un && <div className="row fambase"><label>Base medida (h por unión) <input key={'b' + (x.base || '')} type="number" min="0" step="0.01" disabled={!pm.admin} defaultValue={x.base || ''} placeholder="por ejemplo 0,83" onBlur={e => ponBase(x, 'base', e.target.value)} onKeyDown={enterBlur} /></label>
          <label>vale como <input key={'p' + (x.basePeso || '')} type="number" min="1" step="1" disabled={!pm.admin || !x.base} defaultValue={x.basePeso || 3} onBlur={e => ponBase(x, 'basePeso', e.target.value)} onKeyDown={enterBlur} /> fabricaciones</label>
          <small className="mut">Las horas por unión arrancan en la base y cada fabricación medida las va corrigiendo.</small></div>}
        {un && fu && fu.sinK.length > 0 && <small className="tfal c-bad">{fu.sinK.length} {fu.sinK.length === 1 ? 'pieza sin uniones cargadas: no cuenta' : 'piezas sin uniones cargadas: no cuentan'} ni recibe{fu.sinK.length === 1 ? '' : 'n'} tiempo estándar.</small>}
        <small className="mut">Material de la familia: {fb.noMat ? 'no consume material de stock' : fb.stockId || fb.chapa ? (fb.chapa ? 'sale de chapa' : '') + (it ? (fb.chapa ? ' · ' : '') + nomIt(it) : fb.chapa ? '' : 'ítem de StockApp') : 'sin cargar (cada pieza el suyo)'}</small>
        <ul className="famlst">{ks.map(k => { const g = G.find(y => y.k === k); return <li key={k}><span>{NOM[k] || k.toUpperCase()}</span>{un && <label className="famun">Uniones <input key={E.unionesDe(S, k)} type="number" min="1" step="1" disabled={!pm.admin} defaultValue={E.unionesDe(S, k) || ''} placeholder="—" onBlur={e => ponUn(k, e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); e.target.blur(); } }} /></label>}
          {un && fu && fu.porUnion != null && E.unionesDe(S, k) > 0 && <span className="mut"> → {fHM(fu.porUnion * E.unionesDe(S, k))} por unidad</span>} <span className="mut">· {g && g.n ? `${fHM(g.prom)} propio (${g.n} ${g.n === 1 ? 'vez' : 'veces'})` : 'sin fabricaciones'}{E.matPropio(E.fichaPropia(S, k)) ? ' · material propio' : ''}</span>
          {pm.admin && <button className="lnk sm" onClick={() => sacar(x, k)}>sacar</button>} <button className="lnk sm" onClick={() => ui.ficha({ key: k, nombre: NOM[k] || k })}>ficha</button></li>; })}</ul></div>]; })}
  </Modal>;
}
// Completar fichas desde el historial: vista previa por pieza y se aplica solo con "Aplicar"
function FichasHist({ onClose }) {
  const { S, up, ui } = useApp();
  const L = useMemo(() => E.fichasDesdeHist(S), [S]);
  const [pisar, setPisar] = useState(false); const [q, setQ] = useState(''); const [fuera, setFuera] = useState([]);
  const nueva = x => !x.actual, cambia = x => x.actual && (x.actual.material !== x.material || Number(x.actual.pesoU) !== Number(x.pesoU));
  const vale = x => (nueva(x) || (pisar && cambia(x))) && !fuera.includes(x.k);
  const nN = L.filter(x => nueva(x) && !fuera.includes(x.k)).length, nC = L.filter(x => pisar && cambia(x) && !fuera.includes(x.k)).length, nV = L.filter(x => x.varia && vale(x)).length;
  const qq = q.trim().toLowerCase(); const vis = L.filter(x => !qq || x.k.toLowerCase().includes(qq) || x.nombre.toLowerCase().includes(qq));
  const mN = id => (E.materialDe(S, id) || {}).nombre || '—';
  const fK = v => (Number(v) || 0).toLocaleString('es-AR', { maximumFractionDigits: 3 });
  const aplicar = () => { const ok = L.filter(vale); if (!ok.length) return;
    up(s => { const fs = { ...(s.fichas || {}) }; ok.forEach(x => { fs[x.k] = { ...(fs[x.k] || {}), material: x.material || (fs[x.k] || {}).material || '', pesoU: x.pesoU > 0 ? x.pesoU : (fs[x.k] || {}).pesoU ?? null }; }); return { ...s, fichas: fs }; });
    ui.toast(`Fichas completadas: ${ok.length} ${ok.length === 1 ? 'pieza' : 'piezas'}. Se deshace con Ctrl+Z.`); onClose(); };
  return <Modal title="Completar fichas desde el historial" wide onClose={onClose} foot={<><span className="mut">{nN} nuevas{pisar ? ` · ${nC} se reemplazan` : ''}{nV ? ` · ${nV} con pesos que varían` : ''}</span><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!(nN + nC)} onClick={aplicar}>Aplicar a {nN + nC} {nN + nC === 1 ? 'pieza' : 'piezas'}</button></>}>
    <p className="mut">Sale de las fabricaciones ya cargadas (historial del Costeador y tareas de la app): el material más usado y la mediana de kg ÷ cantidad como peso por unidad. Las descartadas no cuentan. Destildá las piezas que no quieras tomar; después se corrigen a mano en cada ficha.</p>
    <div className="row fhbar"><input type="search" placeholder="Buscar código o pieza" value={q} onChange={e => setQ(e.target.value)} />
      <label className="chk"><input type="checkbox" checked={pisar} onChange={e => setPisar(e.target.checked)} /> Reemplazar también las fichas ya cargadas ({L.filter(cambia).length} distintas)</label></div>
    {!L.length ? <p className="note">No hay fabricaciones con material o kg cargados.</p> : <div className="scroll"><table className="tt tfh"><thead><tr><th></th><th>Pieza</th><th className="num">Fabric.</th><th>Material</th><th className="num">Peso por unidad (kg)</th><th>Ficha actual</th></tr></thead>
      <tbody>{vis.map(x => { const v = vale(x), bloq = !nueva(x) && !(pisar && cambia(x));
        return <tr key={x.k} className={bloq ? 'fh-no' : ''}><td><input type="checkbox" aria-label={'Tomar ' + x.k} disabled={bloq} checked={v} onChange={() => setFuera(f => f.includes(x.k) ? f.filter(y => y !== x.k) : [...f, x.k])} /></td>
          <td>{x.nombre}</td><td className="num">{x.n}</td><td>{x.material ? mN(x.material) : <span className="mut">—</span>}</td>
          <td className="num">{x.pesoU > 0 ? fK(x.pesoU) : '—'}{x.varia && <small className="tfal c-bad" title="Las fabricaciones tienen pesos por unidad distintos o más de un material">varía {x.min != null && x.max != null && x.max > x.min ? `(${fK(x.min)} a ${fK(x.max)})` : ''}</small>}</td>
          <td>{x.actual ? <span className={cambia(x) ? '' : 'mut'}>{mN(x.actual.material)} · {x.actual.pesoU != null ? fK(x.actual.pesoU) + ' kg' : '—'}{!cambia(x) && ' (igual)'}</span> : <span className="mut">sin ficha</span>}</td></tr>; })}</tbody></table></div>}
  </Modal>;
}
// Cotizar una pieza no fabricada (o volver a cotizar una conocida): costos con los precios de hoy
function CotEditor({ r, onClose }) {
  const { S, up, ui, STK } = useApp(); const nueva = !r.id;
  const raw = (S.cotizaciones || []).find(x => x.id === r.id) || r;   // siempre se edita lo guardado (la fila de Tiempos y Costos trae los totales ya multiplicados)
  const mapD = l => (l || []).map(h => ({ id: h.id || E.uid(), nombre: h.nombre || '', cant: h.cant || 1, operacionId: h.operacionId || '', material: h.material || '', peso: h.peso ?? '', hh: h.hh ?? '', items: mapD(h.items) }));   // 17/12: subítems en varios niveles
  const [c, setC] = useState(() => ({ v: raw.id ? (raw.v || 1) : 2, hhPor: raw.hhPor || (raw.id ? 'lote' : 'unidad'), nombre: raw.nombre || '', cant: raw.cant || 1, operacionId: raw.operacionId || '', material: raw.material || '', peso: raw.peso ?? '', hh: raw.hh ?? '', desg: mapD(raw.desg) }));
  const set = (k, v) => setC(p => ({ ...p, [k]: v }));
  const cod = E.codOp(S, c.nombre), op = c.operacionId || (cod && cod.operacionId) || '', hist = c.nombre.trim() ? E.historial(S, c.nombre) : null;
  const m2 = c.v === 2, porU = m2 && c.hhPor === 'unidad', fLote = Math.max(1, Number(c.cant) || 1), hhT = E.cotHH(c);   // m2: cantidades por 1 conjunto; porU: horas por 1 unidad (la app multiplica por el lote)
  const sug = hist ? Math.round(hist.porUnidad * (porU ? 1 : fLote) * 100) / 100 : null;
  const conMat = f => !!f && !!(f.stockId || f.chapa || f.noMat), kP = E.claveCod(c.nombre), matP = !!c.nombre.trim() && conMat(E.fichaDe(S, kP)), verGenP = !c.desg.length && !matP && (!!c.gen || !!c.material || c.peso !== '');   // el material real es el de StockApp (ficha); el genérico por peso solo si se pide, o ya estaba cargado
  const dn = E.cotDesg(S, c.desg, c), k = E.costo(S, { ...c, hh: hhT, operacionId: op, ens: dn.length > 0, desg: dn }, STK);
  const mapT = (l, id, f) => l.flatMap(h => h.id === id ? f(h) : [{ ...h, items: mapT(h.items || [], id, f) }]);
  const nuevoH = () => ({ id: E.uid(), nombre: '', cant: m2 ? 1 : Number(c.cant) || 1, operacionId: '', material: '', peso: '', hh: '', items: [] });
  const setH = (id, patch) => setC(p => ({ ...p, desg: mapT(p.desg, id, h => [{ ...h, ...patch }]) }));
  const agregarH = pid => setC(p => ({ ...p, desg: pid ? mapT(p.desg, pid, h => [{ ...h, items: [...(h.items || []), nuevoH()] }]) : [...p.desg, nuevoH()] }));
  const quitarH = id => setC(p => ({ ...p, desg: mapT(p.desg, id, () => []) }));
  const limpia = l => (l || []).filter(h => String(h.nombre || '').trim()).map(h => { const cd = E.codOp(S, h.nombre), it = limpia(h.items);
    return { id: h.id, nombre: String(h.nombre).trim(), cant: Number(h.cant) > 0 ? Number(h.cant) : 1, operacionId: h.operacionId || (cd && cd.operacionId) || '', material: h.material || '', peso: h.peso === '' || h.peso == null ? null : Number(h.peso), hh: Number(h.hh) || 0, ...(it.length ? { items: it } : {}) }; });
  const fichaHU = nombre => { const fo = nombre.trim() ? E.fichaOps(S, E.claveCod(nombre)) : []; return fo.length && fo.every(o => Number(o.hhU) > 0) ? { hu: fo.reduce((a, o) => a + Number(o.hhU), 0), txt: fo.map(o => operName(S, o.operacionId)).join(' → ') } : null; };
  const guardar = () => { if (!c.nombre.trim()) { ui.toast('Cargá el ítem (código y descripción)'); return; }
    const d = { nombre: c.nombre.trim(), cant: Number(c.cant) || 1, operacionId: op, material: c.material, peso: c.peso === '' ? null : Number(c.peso), hh: Number(c.hh) || 0, v: c.v, ...(m2 ? { hhPor: c.hhPor } : {}), desg: limpia(c.desg) };
    up(s => ({ ...s, cotizaciones: nueva ? [...(s.cotizaciones || []), { id: E.uid(), fecha: E.today(), ...d }] : (s.cotizaciones || []).map(x => x.id === r.id ? { ...x, ...d } : x) }));
    ui.toast(nueva ? 'Cotización guardada en Tiempos y Costos' : 'Cotización actualizada'); onClose(); };
  return <Modal title={nueva ? 'Cotizar' : 'Editar cotización'} onClose={onClose} foot={<><span className="mut">No entra en el promedio de tiempos.</span><span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" onClick={guardar}>Guardar</button></>}>
    <div className="form">
      <label className="g2">Ítem (código - descripción)<input id="co-nom" autoFocus value={c.nombre} placeholder="TPFR-200-040 Buje de bronce Ø40" onChange={e => set('nombre', e.target.value)} />
        {cod && <small className={cod.operacionId ? 'hint ok' : 'hint'}>Código {cod.num} → {cod.operacionId ? operName(S, cod.operacionId) : 'sin operación asignada'}</small>}</label>
      {m2 && <div className="g2 cot-modo"><span className="mut">Las horas que cargo son</span><div className="seg" role="radiogroup" aria-label="Las horas son por unidad o del lote"><button type="button" className={porU ? 'on' : ''} onClick={() => set('hhPor', 'unidad')}>por 1 unidad</button><button type="button" className={!porU ? 'on' : ''} onClick={() => set('hhPor', 'lote')}>del lote completo</button></div>
        <small className="mut">{porU ? 'Cargás lo que lleva UN conjunto (y sus piezas): la app multiplica por la cantidad del lote.' : 'Cargás lo que lleva todo el lote.'}</small></div>}
      {!c.desg.length && <div className="g2 cotficha">{c.nombre.trim() ? <FichaStockLinea k={kP} nombre={c.nombre} /> : <small className="hint">Material real: escribí el código y la descripción, y acá elegís el ítem de StockApp (barra, tubo o chapa).</small>}
        {!matP && !verGenP && <button type="button" className="lnk sm" onClick={() => set('gen', true)}>Usar material genérico por peso</button>}</div>}
      <label>{m2 && c.desg.length ? 'Cantidad del lote (conjuntos)' : 'Cantidad'}<input id="co-cant" type="number" min="1" step="1" value={c.cant} onChange={e => set('cant', e.target.value)} /></label>
      <label>Operación<select id="co-op" value={op} onChange={e => set('operacionId', e.target.value)}><option value="">—</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
      {verGenP && <><label>Material genérico por peso <small className="mut">solo si la pieza no tiene ítem de StockApp</small><select id="co-mat" value={c.material} onChange={e => set('material', e.target.value)}><option value="">—</option>{(S.materiales || []).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
      <label>Peso total (kg)<input id="co-peso" type="number" min="0" step="0.1" value={c.peso} placeholder="de toda la cantidad" onChange={e => set('peso', e.target.value)} /></label></>}
      <label className="g2">{c.desg.length ? 'Horas-hombre propias del conjunto (armado y soldadura)' : 'Horas-hombre'}{m2 ? (porU ? ' · por 1 unidad' : ' · del lote') : ' · totales'}<span className="incalc"><input id="co-hh" type="number" min="0" step="0.5" value={c.hh} onChange={e => set('hh', e.target.value)} /><CalcBtn cant={porU ? 1 : Number(c.cant) || 0} titulo="Horas-hombre de la cotización" onUse={v => set('hh', Math.round(v * 100) / 100)} /></span>
        {hist ? <small className="hint">{hist.n ? <>Se hizo {hist.n} {hist.n === 1 ? 'vez' : 'veces'}</> : 'Base medida, sin fabricaciones todavía'}{hist.fam ? ` (familia ${hist.fam.nombre})` : ''}: {fHM(hist.porUnidad)} por unidad{unTxt(hist)}{porU ? '' : <> × {fN(fLote)} = {fN(sug)} HH</>} {Math.abs(sug - (Number(c.hh) || 0)) > 0.01 ? <button type="button" className="lnk sm" onClick={() => set('hh', sug)}>usar</button> : '(ya aplicado)'}</small>
          : c.nombre.trim() ? (() => { const fh = fichaHU(c.nombre), v = fh ? Math.round(fh.hu * (porU ? 1 : fLote) * 100) / 100 : null; return fh ? <small className="hint">Según la ficha ({fh.txt}): {fHM(fh.hu)} por unidad{porU ? '' : <> × {fN(fLote)} = {fN(v)} HH</>} {Math.abs(v - (Number(c.hh) || 0)) > 0.01 ? <button type="button" className="lnk sm" onClick={() => set('hh', v)}>usar</button> : '(ya aplicado)'}</small> : <small className="hint">Pieza sin historial: estimá las horas-hombre, o cargá sus operaciones y tiempos en la ficha.</small>; })() : null}</label>
    </div>
    <div className="cotsub">
      <div className="row"><b>Subítems (piezas hijas)</b><small className="mut">{m2 ? 'Cantidad por 1 unidad de lo de arriba (en el primer nivel, por 1 conjunto): el total del lote se calcula solo. Con «＋ Adentro» armás subconjuntos. Cada uno queda como ítem propio en Tiempos y Costos.' : 'Cantidad y horas del lote completo. Cada uno queda como ítem propio en Tiempos y Costos.'}</small><span className="sp" /><button type="button" className="btn sm" onClick={() => agregarH(null)}>+ Subítem (Add subitem)</button></div>
      {(() => { const fila = (h, niv) => { const x = dn.find(y => y.id === h.id), kh = x ? E.costo(S, x, STK) : null, hi = h.nombre.trim() ? E.historial(S, h.nombre) : null, abs = x ? x.cant / (m2 ? fLote : 1) : Math.max(1, Number(h.cant) || 1), fac = abs * (m2 && !porU ? fLote : 1), sh = hi ? Math.round(hi.porUnidad * fac * 100) / 100 : null, fh = !hi ? fichaHU(h.nombre) : null, shF = fh ? Math.round(fh.hu * fac * 100) / 100 : null, ch = E.codOp(S, h.nombre), oph = h.operacionId || (ch && ch.operacionId) || '', conH = (h.items || []).length > 0;
        return <React.Fragment key={h.id}><div className={'form cotsub-f' + (niv ? ' cotsub-n' : '')} style={{ '--niv': niv }}>
          <label className="g2">Subítem (código - descripción){conH ? <small className="mut"> · subconjunto: sus piezas van abajo</small> : null}<input value={h.nombre} placeholder="TPFR-200-041 Placa base" onChange={e => setH(h.id, { nombre: e.target.value })} /></label>
          <div className="g2 cotficha">{h.nombre.trim() ? <FichaStockLinea k={E.claveCod(h.nombre)} nombre={h.nombre} /> : <small className="hint">Material real: escribí el código y la descripción, y acá elegís el ítem de StockApp (barra, tubo o chapa).</small>}
            {!conH && !(h.nombre.trim() && conMat(E.fichaDe(S, E.claveCod(h.nombre)))) && !h.gen && !h.material && h.peso === '' && <button type="button" className="lnk sm" onClick={() => setH(h.id, { gen: true })}>Usar material genérico por peso</button>}</div>
          <label>{m2 ? (niv ? 'Cantidad por 1 de arriba' : 'Cantidad por conjunto') : 'Cantidad (del lote)'}<input type="number" min="1" step="1" value={h.cant} onChange={e => setH(h.id, { cant: e.target.value })} /></label>
          <label>Operación{conH ? <small className="mut"> (de su trabajo propio)</small> : null}<select value={oph} onChange={e => setH(h.id, { operacionId: e.target.value })}><option value="">—</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
          {!(h.nombre.trim() && conMat(E.fichaDe(S, E.claveCod(h.nombre)))) && (h.gen || h.material || h.peso !== '') && <><label>Material genérico por peso <small className="mut">solo si no tiene ítem de StockApp</small><select value={h.material} onChange={e => setH(h.id, { material: e.target.value })}><option value="">—</option>{(S.materiales || []).map(m => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
          <label>{m2 ? 'Peso por conjunto (kg)' : 'Peso total (kg)'}<input type="number" min="0" step="0.1" value={h.peso} onChange={e => setH(h.id, { peso: e.target.value })} /></label></>}
          <label>Horas-hombre{conH ? ' propias' : ''}{m2 ? (porU ? ' · por 1 conjunto' : ' · del lote') : ''}<input type="number" min="0" step="0.5" value={h.hh} onChange={e => setH(h.id, { hh: e.target.value })} />
            {hi && !conH && <small className="hint">{fHM(hi.porUnidad)} por unidad × {fN(fac)} = {fN(sh)} HH {Math.abs(sh - (Number(h.hh) || 0)) > 0.01 ? <button type="button" className="lnk sm" onClick={() => setH(h.id, { hh: sh })}>usar</button> : '(ya aplicado)'}</small>}
            {fh && <small className="hint">Según la ficha ({fh.txt}): {fHM(fh.hu)} por unidad × {fN(fac)} = {fN(shF)} HH {Math.abs(shF - (Number(h.hh) || 0)) > 0.01 ? <button type="button" className="lnk sm" onClick={() => setH(h.id, { hh: shF })}>usar</button> : '(ya aplicado)'}</small>}</label>
          <div className="cotsub-t"><span className="mut">{m2 && x && <small>lote: {fN(x.cant)} u. · {fN(x.hh)} h · </small>}{kh && kh.total > 0 ? fPlata(kh.total) : '—'}{kh && kh.fuente && <small> · material {fPlata(kh.mat)}{kh.fuente === 'stock' ? ` (${precioTxt(kh.ms)})` : kh.fuente === 'generico' ? ' (precio genérico por peso)' : ''}</small>}{kh && (conH ? kh.falta.filter(f => f === 'tarifa' && Number(h.hh) > 0) : kh.falta).length > 0 && <small className="mut tfal"> falta {(conH ? kh.falta.filter(f => f === 'tarifa') : kh.falta).join(', ')}</small>}</span>
            {m2 && <button type="button" className="lnk sm" onClick={() => agregarH(h.id)} title="Agregar una pieza adentro de este subítem (subconjunto)">＋ Adentro</button>}<button type="button" className="lnk sm" onClick={() => quitarH(h.id)} title="Quitar este subítem (y lo de adentro)">✕ Quitar</button></div>
        </div>{(h.items || []).map(y => fila(y, niv + 1))}</React.Fragment>; };
        return c.desg.map(h => fila(h, 0)); })()}
    </div>
    <div className="cotres">
      <div><span className="mut">Material</span><b>{k.fuente || k.mat > 0 ? fPlata(k.mat) : '—'}</b><small className="mut">{k.fuente === 'stock' ? `StockApp: ${precioTxt(k.ms)} × ${fN(Number(c.cant) || 1)} u.` : k.fuente === 'nomat' ? 'no consume material de stock' : k.m ? `precio genérico: ${fN(k.peso)} kg × ${fPlata(k.m.precio)}/kg · al ${fFecha(k.m.fecha)}` : dn.length ? 'suma el material de los subítems (cada uno con su ficha)' : 'elegí el material o cargale ítem de StockApp a la ficha'}</small></div>
      <div><span className="mut">Mano de obra</span><b>{k.vh || k.mo > 0 ? fPlata(k.mo) : '—'}</b><small className="mut">{dn.length ? 'conjunto + subítems · ' : ''}{k.vh ? `${fN(hhT)} HH${porU ? ' (' + fN(Number(c.hh) || 0) + ' × ' + fN(fLote) + ')' : ''} × ${fPlata(k.vh.valor)}/h · al ${fFecha(k.vh.fecha)}` : 'sin tarifa para esta operación'}</small></div>
      <div className="tot"><span className="mut">Costo total</span><b>{fPlata(k.total)}</b><small className="mut">{fPlata(k.unit)} por unidad</small></div>
    </div>
  </Modal>;
}

/* ================= APP ================= */
const TABS = [['resumen', 'Producción', 'M4 5h16v15H4zM4 10h16M9 5v15M15 5v15'], ['repuestos', 'Repuestos', 'M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9zM12 9a3 3 0 100 6 3 3 0 000-6z'], ['proyectos', 'Proyectos', 'M4 6h9M8 12h11M5 18h8'], ['postventa', 'Post Venta', 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10'], ['internos', 'Taller', 'M14.5 5.5a4 4 0 00-5.2 5.2L4 16l4 4 5.3-5.3a4 4 0 005.2-5.2l-2.7 2.7-2.3-.7-.7-2.3z'], ['operarios', 'Operarios', 'M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 010 6.5M18 14c1.8.8 3 2.6 3 4.7', 'Operar.'], ['tiempos', 'Tiempos y Costos', 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z', 'Tiempos'], ['estadisticas', 'Estadísticas', 'M4 20V10M10 20V4M16 20v-8M22 20H2', 'Estad.'], ['config', 'Configuración', 'M12 9a3 3 0 100 6 3 3 0 000-6zM19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z', 'Config.']];
// Barra lateral (PC): cada sección con su color, como en StockApp y ComprasApp (Configuración queda gris, abajo de todo)
const TAB_COL = { resumen: '#f2b84b', repuestos: 'var(--s1)', proyectos: 'var(--s2)', postventa: 'var(--ext)', internos: 'var(--s3)', operarios: '#e37fa7', tiempos: '#8fbf5a', estadisticas: '#5ad1e8' };
// Teléfono: 4 pestañas fijas (las primeras de esta lista que el usuario puede ver) y el resto en "Más"
const TABS_TEL = ['resumen', 'repuestos', 'proyectos', 'estadisticas', 'operarios'];
const TAB_DESC = { postventa: 'Casos y envíos', internos: 'Tareas propias', operarios: 'Trabajo del día', tiempos: 'Historial y costos', estadisticas: 'Uso de las horas', config: 'Datos, operarios y usuarios', resumen: 'Semana, carga y alertas', repuestos: 'Órdenes OV y OC', proyectos: 'Equipos y Gantt' };
const AVC = ['#5cc8c0', '#e59a57', '#b08cf0', '#e37fa7', '#8fbf5a', '#6f9df5', '#d9c15a', '#d98a8a', '#58b7e8', '#c9a0dc'];
const Av = ({ o, i, sm }) => <span className={'av' + (sm ? ' sm' : '')} style={{ '--c': AVC[i % AVC.length] }}>{(o.nombre || '?').trim().slice(0, 2).toUpperCase()}</span>;
// Planificar un proyecto completo: reparte las piezas pendientes entre los operarios respetando dependencias y promedios
// Menú "Planificar" (27/11), junto al título: repuestos, proyectos y post venta (todos los activos o cada uno), o todo
// Menú "Planificar" con vista tipo Explorador (27/11): árbol a la izquierda, contenido a la derecha; doble clic o Enter abren la planificación
function PlanMenuDlg({ onClose }) {
  const { S, ui } = useApp(); const act = S.proyectos.filter(p => !p.terminado);
  const proy = act.filter(p => !p.pv && !p.tl), pvs = act.filter(p => p.pv);
  const [nodo, setNodo] = useState('rep'); const [abiertos, setAbiertos] = useState({ proy: true, pv: true, ops: true });
  const abre = m => ui.modal({ k: 'plan', ...m });
  const pid = nodo.startsWith('p:') ? nodo.slice(2) : null, pSel = pid && S.proyectos.find(p => p.id === pid);
  const itemDe = p => ({ alcance: 'proy', proyId: p.id });
  const Fila = ({ k, icono, texto, nivel = 0, cuenta, onDoble, onFlecha }) => <div role="treeitem" aria-selected={nodo === k} tabIndex={0}
    onClick={() => setNodo(k)} onDoubleClick={onDoble} onKeyDown={e => { if (e.key === 'Enter') onDoble(); }}
    style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '5px 8px', paddingLeft: 8 + nivel * 18, borderRadius: 6, cursor: 'pointer', userSelect: 'none', background: nodo === k ? 'rgba(120,170,255,.22)' : 'transparent' }}>
    {onFlecha ? <span onClick={e => { e.stopPropagation(); onFlecha(); }} style={{ width: 14, textAlign: 'center' }}>{onFlecha.abierto ? '▾' : '▸'}</span> : <span style={{ width: 14 }} />}
    <span aria-hidden="true">{icono}</span><span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{texto}</span>
    {cuenta != null && <small className="mut">{cuenta}</small>}</div>;
  const carpeta = (k, titulo, lista) => { const ab = abiertos[k]; const f = () => setAbiertos({ ...abiertos, [k]: !ab }); f.abierto = ab;
    return <>
      <Fila k={k} icono={ab ? '📂' : '📁'} texto={titulo} cuenta={lista.length} onFlecha={f} onDoble={() => setNodo(k)} />
      {ab && lista.map(p => <Fila key={p.id} k={'p:' + p.id} nivel={1} icono="🔧" texto={p.nombre} onDoble={() => abre(itemDe(p))} />)}
    </>; };
  const panel = () => {
    if (nodo === 'rep') return <><h3>Repuestos</h3><p className="mut">Planifica todos los repuestos pendientes.</p><button className="btn ok-b" onClick={() => abre({ alcance: 'rep' })}>Planificar repuestos</button></>;
    if (nodo === 'todo') return <><h3>Planificar todo</h3><p className="mut">Repuestos, proyectos, post venta y taller juntos. En la ventana siguiente podés elegir operarios o procesos.</p><button className="btn pri-b" onClick={() => abre({ alcance: 'todo' })}>Planificar todo</button></>;
    if (nodo === 'proy' || nodo === 'pv') { const lista = nodo === 'proy' ? proy : pvs, titulo = nodo === 'proy' ? 'Proyectos' : 'Post Venta';
      return <><h3>{titulo}</h3>{lista.length === 0 ? <p className="mut">No hay {titulo.toLowerCase()} activos.</p> : <>
        <button className="btn ok-b" onClick={() => abre({ alcance: 'sel', sel: { rep: false, proyIds: lista.map(p => p.id) } })}>Planificar todos los activos ({lista.length})</button>
        <div role="listbox" aria-label={titulo} style={{ marginTop: 10 }}>{lista.map(p => <div key={p.id} role="option" aria-selected={false} tabIndex={0} onDoubleClick={() => abre(itemDe(p))} onKeyDown={e => { if (e.key === 'Enter') abre(itemDe(p)); }} className="row" style={{ justifyContent: 'space-between', padding: '6px 8px', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
          <span>🔧 {p.nombre}</span><button className="btn" onClick={() => abre(itemDe(p))}>Planificar</button></div>)}</div></>}</>; }
    if (nodo === 'ops') { const ops = opsAZ(S).filter(o => o.activo);
      return <><h3>Operarios</h3>{ops.length === 0 ? <p className="mut">No hay operarios activos.</p> : <>
        <p className="mut">Elegí un operario: se planifican las piezas pendientes que puede hacer.</p>
        <div role="listbox" aria-label="Operarios" style={{ marginTop: 10 }}>{ops.map(o => <div key={o.id} role="option" aria-selected={false} tabIndex={0} onDoubleClick={() => abre({ alcance: 'todo', opsIni: [o.id] })} className="row" style={{ justifyContent: 'space-between', padding: '6px 8px', borderBottom: '1px solid rgba(255,255,255,.08)' }}>
          <span>👷 {o.nombre}</span><button className="btn" onClick={() => abre({ alcance: 'todo', opsIni: [o.id] })}>Planificar</button></div>)}</div></>}</>; }
    if (nodo.startsWith('op:')) { const o = S.operarios.find(x => x.id === nodo.slice(3));
      return o ? <><h3>{o.nombre}</h3><p className="mut">Operaciones: {E.opsDeOp(o).map(id => operName(S, id)).join(' · ') || 'sin operación cargada'}</p><button className="btn ok-b" onClick={() => abre({ alcance: 'todo', opsIni: [o.id] })}>Planificar para {o.nombre}</button></> : null; }
    if (pSel) return <><h3>{pSel.nombre}</h3><p className="mut">{pSel.pv ? 'Post Venta' : 'Proyecto'} · planifica solo las piezas de este caso.</p><button className="btn ok-b" onClick={() => abre(itemDe(pSel))}>Planificar este {pSel.pv ? 'caso' : 'proyecto'}</button></>;
    return null; };
  const opN = nodo.startsWith('op:') ? S.operarios.find(x => x.id === nodo.slice(3)) : null;
  const ruta = nodo === 'rep' ? 'Repuestos' : nodo === 'todo' ? 'Todo' : nodo === 'ops' ? 'Operarios' : opN ? 'Operarios › ' + opN.nombre : nodo === 'proy' ? 'Proyectos' : nodo === 'pv' ? 'Post Venta' :`${pSel && pSel.pv ? 'Post Venta' : 'Proyectos'} › ${pSel ? pSel.nombre : ''}`;
  return <Modal title={'Planificar · ' + ruta} onClose={onClose} wide>
    <div style={{ display: 'flex', gap: 12, minHeight: 360 }}>
      <nav role="tree" aria-label="Planificar" style={{ width: 280, flexShrink: 0, borderRight: '1px solid rgba(255,255,255,.1)', paddingRight: 8, overflow: 'auto', maxHeight: 460 }}>
        <Fila k="rep" icono="📦" texto="Repuestos" onDoble={() => abre({ alcance: 'rep' })} />
        {carpeta('proy', 'Proyectos', proy)}
        {carpeta('pv', 'Post Venta', pvs)}
        {(() => { const ab = abiertos.ops; const f = () => setAbiertos({ ...abiertos, ops: !ab }); f.abierto = ab; const ops = opsAZ(S).filter(o => o.activo);
          return <><Fila k="ops" icono={ab ? '📂' : '📁'} texto="Operarios" cuenta={ops.length} onFlecha={f} onDoble={() => setNodo('ops')} />
            {ab && ops.map(o => <Fila key={o.id} k={'op:' + o.id} nivel={1} icono="👷" texto={o.nombre} onDoble={() => abre({ alcance: 'todo', opsIni: [o.id] })} />)}</>; })()}
        <Fila k="todo" icono="⚡" texto="Todo" onDoble={() => abre({ alcance: 'todo' })} />
      </nav>
      <section style={{ flex: 1, minWidth: 0, overflow: 'auto', maxHeight: 460 }}>{panel()}</section>
    </div>
  </Modal>;
}
function PlanificarDlg({ proyId, alcance, onClose, sel, opsIni }) {
  const { S, up, ui, pm, stock } = useApp(); const p = S.proyectos.find(x => x.id === proyId);
  const [hs, setHs] = useState({}); const [todas, setTodas] = useState(false); const [op, setOp] = useState(''); const [forz, setForz] = useState({}); const [opsSel, setOpsSel] = useState(opsIni || []); const [calSel, setCalSel] = useState(null);
  const [excl, setExcl] = useState([]);   // 15/12: piezas destildadas (no se planifican)
  const run = (s, h) => { const o = { todas, op, forzar: forz, operarios: opsSel, excluir: excl }; return alcance === 'rep' ? E.planificarRepuestos(s, h, o) : alcance === 'pv' ? E.planificarPV(s, h, o) : alcance === 'tl' ? E.planificarTL(s, h, o) : alcance === 'todo' ? E.planificarTodo(s, h, o) : alcance === 'sel' ? E.planificarSeleccion(s, sel || {}, h, o) : E.planificarProyecto(s, proyId, h, o); };
  const horas = useMemo(() => { const o = {}; Object.entries(hs).forEach(([k, v]) => { const n = Number(String(v).replace(',', '.')); if (n > 0) o[k] = n; }); return o; }, [hs]);
  const r = useMemo(() => run(S, horas), [S, proyId, alcance, sel, horas, todas, op, forz, opsSel, excl]);
  const aplicar = () => { let n = 0; up(s => { const x = run(s, horas); n = x.plan.length; return n ? x.S : s; }); const fq = r.faltan.length; ui.toast(n ? `Plan aplicado: ${n} ${n === 1 ? 'pieza' : 'piezas'} en el Gantt${fq ? ` (${fq} sin horas ${fq === 1 ? 'quedó' : 'quedaron'} afuera)` : ''}. Podés deshacerlo.` : 'No había nada para planificar'); onClose(); };
  // 15/12: elegir qué piezas entran al plan (casillas) y cargar ahí mismo horas, familia y ficha de las que no tienen horas
  const tildar = (id, si) => setExcl(l => si ? l.filter(x => x !== id) : l.includes(id) ? l : [...l, id]);
  const todosIds = [...r.plan.map(x => x.id), ...r.faltan.map(x => x.id), ...r.noPudo.filter(x => x.id).map(x => x.id)];
  const kP = n => E.claveCod((n || '').replace(/\s*\(parte \d+\)\s*$/i, ''));
  // las que no tenían horas siguen en su lista aunque ya les hayas escrito horas (así se pueden corregir)
  const sinH = useMemo(() => { const ids = [...new Set([...r.faltan.map(x => x.id), ...Object.keys(hs)])].filter(id => !excl.includes(id));
    const pos = new Map(S.tareas.map((t, i) => [t.id, i]));   // orden fijo (el de carga), así el renglón no salta al escribir
    return ids.filter(id => pos.has(id)).sort((a, b) => pos.get(a) - pos.get(b)).map(id => S.tareas[pos.get(id)]); }, [r, hs, excl, S.tareas]);
  const sugDe = t => E.sugerirHoras(S, t), FAMS = famOrden(S), ORIG_SUG = { familia: 'familia', promedio: 'promedio', cotizacion: 'cotización, tentativo' };
  const conSug = sinH.filter(t => !(Number(String(hs[t.id] || '').replace(',', '.')) > 0) && sugDe(t));
  const usarSug = l => setHs(h => { const o = { ...h }; l.forEach(t => { const g = sugDe(t); if (g) o[t.id] = String(g.hh).replace('.', ','); }); return o; });
  const ponerFam = (t, v) => { const k = kP(t.nombre); if (!k) return; if (v === '+') { ui.ficha({ key: k, nombre: t.nombre }); return; }
    up(s => ponFam(s, [k], v === '-' ? '' : v)); ui.toast(v && v !== '-' ? 'Familia guardada en la ficha de ' + t.nombre : 'Pieza sin familia'); };
  const matTxt = t => { const f = E.fichaDe(S, kP(t.nombre)) || {}, it = stock && stock.items ? stock.items.find(i => i.id === f.stockId) : null;
    return f.noMat ? ['No consume material', true] : f.chapa ? ['Sale de chapa', true] : f.stockId ? [it ? nomIt(it) : 'Ítem de StockApp', true] : ['Sin material', false]; };
  const donde = t => { const pa = t.parentId && S.tareas.find(x => x.id === t.parentId), pr = t.tipo !== 'rep' && S.proyectos.find(x => x.id === t.proyId);
    return [t.tipo === 'rep' ? 'Repuesto' + (t.orden ? ' · ' + t.orden : '') : pr ? pr.nombre : '', pa ? pa.nombre : ''].filter(Boolean).join(' › '); };
  const lista = x => opsAZ(S).filter(o => o.activo).map(o => ({ o, n: E.nivelOp(o, x.opId) || 4 })).sort((a, b) => a.n - b.n || porApellido(a.o, b.o));
  const orig = { cargada: 'cargada ahora', manual: 'cargada', promedio: 'promedio' };
  // calendario a la derecha: el operario elegido (o el primero del plan), con su estado planificado en vivo
  const Vplan = useMemo(() => E.derive(r.S), [r]);
  const calOp = calSel || opsSel[0] || (r.plan[0] ? r.plan[0].op : null);
  const mesPlan = r.plan.length ? r.plan.reduce((a, x) => x.ini.slice(0, 10) < a ? x.ini.slice(0, 10) : a, '9999').slice(0, 7) : undefined;
  return <Modal title={alcance === 'rep' ? 'Planificar repuestos' : alcance === 'pv' ? 'Planificar todos los casos de Post Venta' : alcance === 'tl' ? 'Planificar todos los trabajos de Taller' : alcance === 'todo' ? 'Planificar todo' : alcance === 'sel' ? 'Planificar los elegidos' : 'Planificar proyecto' + (p ? ' · ' + p.nombre : '')} onClose={onClose} full foot={<>{r.faltan.length > 0 && r.plan.length > 0 && <span className="mut">{r.faltan.length} sin horas {r.faltan.length === 1 ? 'queda' : 'quedan'} afuera</span>}<span className="sp" /><button className="btn canc-b" onClick={onClose}>Cancelar</button><button className="btn pri-b" disabled={!r.plan.length} onClick={aplicar}>Aplicar plan{r.plan.length ? ` (${r.plan.length})` : ''}</button></>}>
    <div className="plan3">
      {/* 1) Piezas: filtros, avisos y la lista con su operario, inicio, fin y horas */}
      <section className="plan3-c plan3-piezas"><h3>Piezas</h3>
        <label className="row">Operación<select value={op} onChange={e => setOp(e.target.value)} aria-label="Operación a planificar"><option value="">Todas las operaciones</option>{S.operaciones.map(o => <option key={o.id} value={o.id}>{o.nombre}</option>)}</select></label>
        <label className="row"><input type="checkbox" checked={todas} onChange={e => setTodas(e.target.checked)} /> Volver a planificar también las piezas que ya tienen día y operario</label>
        {r.avisos && r.avisos.length > 0 && <div className="aviso-b"><b>Ojo con las dependencias</b>{r.avisos.map((x, i) => <p key={i} className="mut">• {x.nombre} depende de «{x.pred}», que todavía no está planificada: el plan no la espera.</p>)}</div>}
        {todosIds.length + r.excluidas.length > 1 && <div className="row plan3-sel"><span className="mut">Entran al plan <b>{todosIds.length}</b> de {todosIds.length + r.excluidas.length} piezas</span><button type="button" className="lnk sm" onClick={() => setExcl([])}>Tildar todas</button><button type="button" className="lnk sm" onClick={() => setExcl(l => [...new Set([...l, ...todosIds])])}>Destildar todas</button></div>}
        {sinH.length > 0 && <div className="aviso-b plan3-sinh"><b>Sin horas: cargalas acá para que entren al plan</b>
          <p className="mut">Mientras no tengan horas, quedan afuera y el resto se planifica igual. La familia y la ficha se guardan en el momento.</p>
          {conSug.length > 1 && <p><button type="button" className="btn sm" onClick={() => usarSug(conSug)}>Usar la sugerencia en las {conSug.length}</button></p>}
          {sinH.map(t => { const g = sugDe(t), k = kP(t.nombre), fm = E.familiaDe(S, k), [mt, mOk] = matTxt(t), h = Number(String(hs[t.id] || '').replace(',', '.'));
            return <div key={t.id} className="plan3-sh">
              <div className="plan3-shn"><input type="checkbox" checked aria-label={'Incluir ' + t.nombre} onChange={() => tildar(t.id, false)} /><b title={t.nombre}>{t.nombre}</b>{(t.cant || 1) > 1 && <span className="mut"> ×{t.cant}</span>}{h > 0 ? <span className="tag ok">entra al plan</span> : <span className="tag">sin horas</span>}</div>
              {donde(t) && <small className="mut plan3-shw">{donde(t)}</small>}
              <div className="plan3-shd">
                <label className="row">Horas<input inputMode="decimal" style={{ width: 70 }} placeholder="h" value={hs[t.id] || ''} onChange={e => setHs({ ...hs, [t.id]: e.target.value })} aria-label={'Horas de ' + t.nombre} /></label>
                {g && !(h > 0) && <button type="button" className="btn sm" onClick={() => usarSug([t])}>Usar {fN(g.hh)} h <small className="mut">({ORIG_SUG[g.fuente] || g.fuente})</small></button>}
                {pm.admin ? <div className="plan3-fam"><span className="mut">Familia</span><FamSelect S={S} FAMS={FAMS} value={fm ? fm.id : '-'} onChange={v => ponerFam(t, v)} antes={[{ v: '-', t: '— Sin familia —' }]} /></div> : fm && <span className="mut">Familia: {fm.nombre}</span>}
                <div className="plan3-matr"><span className="mut">Material</span><span className={'plan3-mat' + (mOk ? '' : ' falta')} title={mt}>{mOk ? mt : 'sin cargar'}</span>
                <button type="button" className="btn sm" onClick={() => ui.ficha({ key: k, nombre: t.nombre })}>{pm.admin ? '✎ Ficha' : 'Ver ficha'}</button></div></div></div>; })}</div>}
        {r.noPudo.length > 0 && <div className="aviso-b"><b>{r.plan.length ? 'No se planificaron (el resto sí se puede aplicar):' : 'No se pueden planificar:'}</b>{r.noPudo.map(x => <p key={x.id} className="mut">{x.id ? <input type="checkbox" checked aria-label={'Incluir ' + x.nombre} onChange={() => tildar(x.id, false)} /> : '• '}{x.nombre}: {x.motivo}</p>)}</div>}
        {r.plan.length > 0 && <><p className="mut">Cada pieza va al operario que la termine antes, detrás de lo que ya tiene y después de las piezas de las que depende. Termina el <b>{fDT(r.fin)}</b>. Si cambiás el operario de una pieza, el resto se recalcula.</p>{Object.keys(forz).length > 0 && <p><button className="btn" onClick={() => setForz({})}>Volver a lo que sugiere el plan</button></p>}
          <div className="plan3-lista">{r.plan.map(x => <div key={x.id} className={'plan3-p' + (x.op === calOp ? ' on' : '')} onClick={() => setCalSel(x.op)}>
            <div className="plan3-pn" title={x.nombre}><input type="checkbox" checked aria-label={'Incluir ' + x.nombre} onClick={e => e.stopPropagation()} onChange={() => tildar(x.id, false)} /> {x.nombre}</div>
            <div className="plan3-pd">
              <select value={x.op} onClick={e => e.stopPropagation()} onChange={e => setForz({ ...forz, [x.id]: e.target.value })} aria-label={'Operario de ' + x.nombre}>{lista(x).map(({ o, n }) => <option key={o.id} value={o.id}>{o.nombre}{n === 2 ? ' (sec.)' : n === 3 ? ' (terc.)' : n === 4 ? ' · sin esa operación' : ''}</option>)}</select>{forz[x.id] && <small className="mut">a mano</small>}
              <span className="plan3-f">{fDT(x.ini)} → {fDT(x.fin)}</span>
              <b className="plan3-h">{fN(x.hh)} h <small className="mut">{orig[x.origen]}</small></b></div></div>)}</div></>}
        {r.excluidas.length > 0 && <details className="plan3-exc"><summary><b>No incluidas</b> <span className="cnt">{r.excluidas.length}</span> <span className="mut">las destildaste: no se planifican</span></summary>
          {r.excluidas.map(x => <label key={x.id} className="row"><input type="checkbox" checked={false} onChange={() => tildar(x.id, true)} /> {x.nombre}{x.cant > 1 ? ` ×${x.cant}` : ''} <span className="mut">{x.hh > 0 ? fN(x.hh) + ' h' : 'sin horas'}</span></label>)}</details>}
        {!r.plan.length && !r.faltan.length && !r.noPudo.length && !r.excluidas.length && <p className="mut">No hay piezas pendientes sin planificar{op ? ' de esa operación' : ''}{todas ? '' : ' (las que ya tienen día y operario no se tocan)'}.</p>}
      </section>
      {/* 2) Operarios: filtro (casilla) y resumen del plan de cada uno; tocar el nombre muestra su calendario */}
      <section className="plan3-c plan3-ops"><h3>Operarios</h3>
        <p className="mut">Tildá para usar solo esos operarios (sin tildar, van todos). Tocá un nombre para ver su calendario.</p>
        {opsAZ(S).filter(o => o.activo).map(o => { const mios = r.plan.filter(x => x.op === o.id), h = mios.reduce((a, x) => a + (Number(x.hh) || 0), 0), f = mios.reduce((a, x) => x.fin > a ? x.fin : a, '');
          return <div key={o.id} className={'plan3-o' + (o.id === calOp ? ' on' : '') + (mios.length ? '' : ' vacio')}>
            <input type="checkbox" checked={opsSel.includes(o.id)} onChange={() => setOpsSel(opsSel.includes(o.id) ? opsSel.filter(x => x !== o.id) : [...opsSel, o.id])} aria-label={'Usar a ' + o.nombre} />
            <button type="button" className="plan3-on" onClick={() => setCalSel(o.id)}><b>{o.nombre}</b><small className="mut">{mios.length ? `${mios.length} ${mios.length === 1 ? 'pieza' : 'piezas'} · ${fN(h)} h · hasta ${fDT(f)}` : 'sin piezas en este plan'}</small></button></div>; })}
      </section>
      {/* 3) Calendario mensual del operario elegido, con el plan en vivo */}
      <section className="plan3-c plan3-cal">{calOp ? <><h3>Calendario · {(S.operarios.find(x => x.id === calOp) || {}).nombre}</h3><CalOperarios compacto cab={null} S={r.S} V={Vplan} opFija={calOp} mesIni={mesPlan} /></> : <p className="mut">Elegí un operario para ver su calendario.</p>}</section>
    </div>
  </Modal>;
}
/* ================= ESTADÍSTICAS ================= */
const COL_EST = { rep: 'var(--s1)', proy: 'var(--s2)', pv: 'var(--ext)', tl: 'var(--s3)', sin: 'var(--sinc)' };
const NOM_EST = { rep: 'Repuestos', proy: 'Proyectos', pv: 'Post Venta', tl: 'Taller', sin: 'Sin cargar' };
const pcE = v => v == null || isNaN(v) ? '—' : (Math.round(v * 10) / 10).toLocaleString('es-AR') + ' %';
const usdE = v => 'US$ ' + Math.round(v || 0).toLocaleString('es-AR');
const labMes = k => `${E.MESES[Number(k.slice(5)) - 1]} ${k.slice(2, 4)}`;
const TE = ['rep', 'proy', 'pv', 'tl'];
// Estadísticas → Horas por operario: por mes, cuánto dedicó cada operario a cada tipo y cuánto le quedó sin cargar (h y % de sus horas disponibles).
// Gráfico (por defecto) o tabla. "Todos": una barra por operario con el reparto del período. Un operario: su reparto del período y una barra por mes.
function EstOperarios({ R, ms }) {
  const { S } = useApp(); const [sel, setSel] = useState(''); const [tabla, setTabla] = useState(false); const [abierta, setAbierta] = useState(null); const [hov, setHov] = useState(null);
  const Z = { rep: 0, proy: 0, pv: 0, tl: 0, total: 0, disp: 0, sinCargar: 0, exceso: 0 }; const LS = [...TE, 'sin'];
  const hv = (d, k) => k === 'sin' ? d.sinCargar : d[k], base = d => d.total + d.sinCargar, pc = (d, k) => base(d) > 0 ? hv(d, k) / base(d) * 100 : null;
  const sumar = l => l.reduce((a, d) => { const r = {}; Object.keys(Z).forEach(x => { r[x] = a[x] + d[x]; }); return r; }, { ...Z });
  const ops = opsAZ(S).map(o => { const pm = ms.map(k => ({ k, ...Z, ...((R.opMes || {})[o.id] || {})[k] })); return { o, pm, per: sumar(pm) }; }).filter(x => x.per.total > 0.005 || x.per.disp > 0.005);
  const uno = ops.find(x => x.o.id === sel); const ver = id => { setSel(id); setAbierta(null); setHov(null); };
  const filas = uno ? [...uno.pm.map(d => ({ ...d, id: d.k, nom: labMes(d.k) })), ...(uno.pm.length > 1 ? [{ ...uno.per, id: 'per', nom: 'Período', tot: true }] : [])] : [...ops.map(x => ({ ...x.per, id: x.o.id, nom: x.o.nombre, ir: true })), ...(ops.length > 1 ? [{ ...sumar(ops.map(x => x.per)), id: 'tot', nom: 'Todos', tot: true }] : [])];
  const color = k => k === 'sin' ? undefined : COL_EST[k];
  // detalle de una barra (se abre al tocarla): horas y % de cada tipo
  const detalle = d => <div className="est-ohdet">{LS.map(k => <span key={k}><i className={'est-dot' + (k === 'sin' ? ' est-sin' : '')} style={{ background: color(k) }} />{NOM_EST[k]} <b>{fN(hv(d, k))} h</b> {pcE(pc(d, k))}</span>)}{d.exceso > 0.05 && <span className="c-bad">Cargadas de más: {fN(d.exceso)} h</span>}</div>;
  // una fila de barra horizontal al 100 % de las disponibles
  const barra = d => <div key={d.id} className={'est-ohr' + (d.tot ? ' tot' : '')}>
    <span className="est-ohn">{d.ir ? <button className="lnk" onClick={() => ver(d.id)} title="Ver mes a mes">{d.nom}</button> : <b>{d.nom}</b>}</span>
    <button className="est-ohb" onClick={() => setAbierta(a => a === d.id ? null : d.id)} aria-expanded={abierta === d.id} aria-label={`${d.nom}: ` + LS.map(k => `${NOM_EST[k]} ${fN(hv(d, k))} h (${pcE(pc(d, k))})`).join(', ')}>
      {LS.map(k => hv(d, k) > 0.005 && <i key={k} className={k === 'sin' ? 'est-sin' : ''} style={{ width: pc(d, k) + '%', background: color(k) }}>{pc(d, k) >= 9 && <em>{Math.round(pc(d, k))} %</em>}</i>)}</button>
    <span className="est-ohd"><b>{d.disp > 0 ? fN(d.disp) : '—'}</b> h</span>
    {abierta === d.id && detalle(d)}</div>;
  // una barra por mes (un operario): altura = horas disponibles del mes
  const meses = () => { const pm = uno.pm, H = 170, top = Math.max(10, Math.ceil(Math.max(0, ...pm.map(d => Math.max(d.disp, base(d)))) / 20) * 20);
    return <div className="bc"><div className="bc-y" style={{ height: H }}>{[top, top / 2, 0].map(v => <span key={v} style={{ bottom: v / top * H }}>{v}</span>)}</div>
      <div className="bc-main"><div className="bc-plot" style={{ height: H }}>
        {[top, top / 2].map(v => <i key={v} className="bc-grid" style={{ bottom: v / top * H }} />)}
        {pm.map(d => { const alto = base(d); return <div key={d.k} className={'bc-g' + (hov === d.k ? ' on' : '')} onMouseEnter={() => setHov(d.k)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(d.k)} onBlur={() => setHov(null)} tabIndex="0" aria-label={`${labMes(d.k)}: ${fN(d.disp)} h disponibles; ` + LS.map(k => `${NOM_EST[k]} ${fN(hv(d, k))} h`).join(', ')}>
          <div className="est-stack" style={{ height: alto / top * H }}><b className="est-tot">{d.disp > 0 ? fN(d.disp) : ''}</b>{d.sinCargar > 0 && <div className="est-sin" style={{ height: d.sinCargar / Math.max(alto, 0.0001) * 100 + '%' }} />}{[...TE].reverse().map(k => d[k] > 0 && <div key={k} style={{ height: d[k] / Math.max(alto, 0.0001) * 100 + '%', background: COL_EST[k] }} />)}</div>
          {d.disp > 0 && <i className="est-disp" style={{ bottom: d.disp / top * H }} />}
          {hov === d.k && <div className="bc-tip"><b>{labMes(d.k)}</b><span>Disponibles <em>{fN(d.disp)} h</em></span>{LS.map(k => <span key={k}><i className={k === 'sin' ? 'est-sin' : ''} style={{ background: color(k) }} />{NOM_EST[k]} <em>{fN(hv(d, k))} h · {pcE(pc(d, k))}</em></span>)}{d.exceso > 0.05 && <span className="c-bad">Cargadas de más: {fN(d.exceso)} h</span>}</div>}
        </div>; })}</div>
        <div className="bc-x">{pm.map(d => <span key={d.k}>{labMes(d.k)}</span>)}</div></div></div>; };
  return <section className="chart"><div className="sec-h"><h3>Horas por operario{uno ? ': ' + uno.o.nombre : ''}</h3>
    <div className="row"><label className="row">Operario<select value={uno ? sel : ''} onChange={e => ver(e.target.value)} aria-label="Operario"><option value="">Todos</option>{ops.map(x => <option key={x.o.id} value={x.o.id}>{x.o.nombre}</option>)}</select></label>
      <button className="btn sm" onClick={() => setTabla(!tabla)}>{tabla ? 'Ver gráfico' : 'Ver tabla'}</button></div></div>
    <div className="lgd">{TE.map(k => <span key={k}><i style={{ background: COL_EST[k] }} />{NOM_EST[k]}</span>)}<span><i className="est-sin" />Sin cargar</span>{uno && !tabla && <span><i className="est-dl" />Disponibles</span>}</div>
    {!ops.length ? <p className="mut">No hay horas ni disponibilidad de operarios en este período.</p>
      : tabla ? <div className="scroll"><table className="tt est-ot"><thead><tr><th>{uno ? 'Mes' : 'Operario'}</th><th>Reparto</th><th className="num">Disponibles</th>{LS.map(k => <th key={k} className="num">{NOM_EST[k]}</th>)}<th className="num">Cargadas de más</th></tr></thead>
        <tbody>{filas.map(d => <tr key={d.id} className={d.tot ? 'par' : ''}><td>{d.ir ? <button className="lnk" onClick={() => ver(d.id)} title="Ver mes a mes">{d.nom}</button> : d.tot ? <b>{d.nom}</b> : d.nom}</td>
          <td><span className="est-ob" role="img" aria-label={LS.map(k => `${NOM_EST[k]} ${pcE(pc(d, k))}`).join(', ')}>{LS.map(k => hv(d, k) > 0 && <i key={k} className={k === 'sin' ? 'est-sin' : ''} style={{ width: pc(d, k) + '%', background: color(k) }} title={`${NOM_EST[k]}: ${fN(hv(d, k))} h · ${pcE(pc(d, k))}`} />)}</span></td>
          <td className="num"><b>{d.disp > 0 ? fN(d.disp) : '—'}</b></td>{LS.map(k => <td key={k} className="num">{fN(hv(d, k))} h <small className="mut">{pcE(pc(d, k))}</small></td>)}
          <td className={'num' + (d.exceso > 0.05 ? ' c-bad' : '')}>{d.exceso > 0.05 ? fN(d.exceso) + ' h' : '—'}</td></tr>)}</tbody></table></div>
      : uno ? <><div className="est-oh"><div className="est-ohh"><span>Período</span><span /><span>Disponibles</span></div>{barra({ ...uno.per, id: 'per', nom: ms.length > 1 ? `${labMes(ms[0])} a ${labMes(ms[ms.length - 1])}` : labMes(ms[0] || '') , tot: false })}</div>
          {uno.pm.length > 1 ? <><h3 className="est-oh-t">Mes a mes</h3>{meses()}</> : null}</>
      : <div className="est-oh"><div className="est-ohh"><span>Operario</span><span>% de sus horas disponibles</span><span>Disponibles</span></div>{filas.map(barra)}</div>}
    <p className="mut">{uno ? <button className="lnk" onClick={() => ver('')}>← Volver a todos los operarios</button> : 'Tocá el nombre de un operario para verlo mes a mes, o su barra para ver las horas de cada tipo.'} El % es sobre las horas disponibles de cada operario (lo cargado más lo que quedó sin cargar). Son las mismas horas del calendario mensual de Operarios, donde se ven día por día.</p>
  </section>;
}
function Estadisticas() {
  const { S, V } = useApp(); const [n, setN] = useState(6); const [tabla, setTabla] = useState(false); const [hov, setHov] = useState(null); const [ft, setFt] = useState(''); const [mt, setMt] = useState(''); const [modo, setModo] = useState('pct');
  const R = useMemo(() => E.estadisticas(S, V), [S, V]); const [tabla2, setTabla2] = useState(false); const [hov2, setHov2] = useState(null);
  // meses seguidos (aunque alguno no tenga horas), los últimos n o todos
  const todos = []; if (R.meses.length) { let [y, m] = R.meses[0].split('-').map(Number); const fin = R.meses[R.meses.length - 1]; for (let g = 0; g < 120; g++) { const k = `${y}-${E.pad(m)}`; todos.push(k); if (k >= fin) break; m++; if (m > 12) { m = 1; y++; } } }
  const ms = n ? todos.slice(-n) : todos;
  const CERO = { rep: 0, proy: 0, pv: 0, tl: 0, total: 0, costo: 0, disp: 0, sinCargar: 0, exceso: 0, glob: 0 };
  const dm = ms.map(k => ({ k, ...CERO, ...R.mes[k] }));
  const per = dm.reduce((a, d) => { const r = {}; Object.keys(CERO).forEach(x => { r[x] = a[x] + d[x]; }); return r; }, { ...CERO });
  const pct = (v, t) => t > 0 ? v / t * 100 : null;
  const top = Math.max(10, Math.ceil(Math.max(0, ...dm.map(d => d.total)) / 20) * 20), H = 170;
  const opNom = k => k === '_' ? 'Sin operación' : k === '_glob' ? 'Carga global (sin operación)' : operName(S, k);
  const oper = k => (S.operarios.find(o => o.id === k) || {}).nombre || '—';
  const lista = (obj, nom) => { const l = Object.entries(obj).map(([k, h]) => ({ k, nom: nom(k), h })).sort((a, b) => b.h - a.h); const mx = Math.max(1, ...l.map(x => x.h)); return l.length ? l.map(x => <div key={x.k} className="est-bar"><span className="est-bn" title={x.nom}>{x.nom}</span><span className="pbar big"><i style={{ width: x.h / mx * 100 + '%', background: 'var(--accent)' }} /></span><b>{fN(x.h)} h</b></div>) : <p className="mut">Todavía no hay horas reales cargadas.</p>; };
  const gr = R.grupos.filter(g => !ft || g.tipo === ft);
  const totPl = R.totales.rep + R.totales.proy + R.totales.pv + R.totales.tl;
  if (!R.grupos.length) return <div className="view"><section><h2>Estadísticas</h2><p className="mut">Todavía no hay horas reales cargadas en las piezas. Las estadísticas se arman con las HH reales (Operarios, editor de la pieza, HH reales previas o carga global).</p></section></div>;
  return <div className="view">
    <section><div className="sec-h"><h2>Estadísticas de horas-hombre</h2>
      <div className="seg">{[[1, 'Último mes'], [3, '3 meses'], [6, '6 meses'], [12, '12 meses'], [0, 'Todo']].map(([k, l]) => <button key={k} className={n === k ? 'on' : ''} onClick={() => setN(k)}>{l}</button>)}</div></div>
      <div className="kpis">
        <div className="kpi grow"><span>Total del período</span><b>{fN(per.total)} h</b><em>{ms.length ? `${labMes(ms[0])} a ${labMes(ms[ms.length - 1])}` : ''}{per.disp > 0 ? ` · ${pcE(pct(per.total, per.disp))} de las horas disponibles` : ''}</em></div>
        {TE.map(k => <div key={k} className="kpi"><span><i className="est-dot" style={{ background: COL_EST[k] }} />{NOM_EST[k]}</span><b>{fN(per[k])} h</b><em>{pcE(pct(per[k], per.total))} del período · Total histórico {fN(R.totales[k])} h</em></div>)}
        <div className={'kpi' + (per.sinCargar > 0.05 ? ' warn' : '')}><span><i className="est-dot est-sin" />Sin cargar</span><b>{fN(per.sinCargar)} h</b><em>{pcE(pct(per.sinCargar, per.disp))} de las horas disponibles</em></div>
      </div>
      {per.glob > 0.05 && <p className="note">{fN(per.glob)} h del período vienen de cargas globales (horas asignadas a mano en Operarios → Calendario mensual).</p>}
      {R.sinFecha > 0 && <p className="note">{fN(R.sinFecha)} h no entran en los meses porque no tienen día: HH reales previas de proyectos viejos y piezas finalizadas sin día puntual. Sí suman en los totales de cada proyecto.</p>}</section>

    <section className="chart"><div className="sec-h"><h3>Mes a mes: cómo se usaron las horas disponibles</h3>
      <div className="seg">{[['pct', '% de las disponibles'], ['h', 'Horas']].map(([k, l]) => <button key={k} className={modo === k ? 'on' : ''} onClick={() => setModo(k)}>{l}</button>)}</div></div>
      <div className="lgd">{TE.map(k => <span key={k}><i style={{ background: COL_EST[k] }} />{NOM_EST[k]}</span>)}<span><i className="est-sin" />Sin cargar</span>{modo === 'h' && <span><i className="est-dl" />Disponibles</span>}</div>
      {dm.length < 2 ? <p className="mut est-uno">Con un solo mes no hay evolución para mostrar: el reparto de ese mes está en la torta de más abajo. Elegí 3 meses o más para ver las líneas.</p> : (() => { const W = 600, Hh = 200, L = 38, Rr = 12, T = 12, B = 24; const LS = [...TE, 'sin'], hv = (d, k) => k === 'sin' ? d.sinCargar : d[k], base = d => d.total + d.sinCargar;
        const val = (d, k) => modo === 'pct' ? (base(d) > 0 ? hv(d, k) / base(d) * 100 : 0) : hv(d, k);
        const mx = modo === 'pct' ? 100 : Math.max(10, Math.ceil(Math.max(0, ...dm.flatMap(d => [d.disp, ...LS.map(k => hv(d, k))])) / 50) * 50);
        const x = i => dm.length > 1 ? L + i * (W - L - Rr) / (dm.length - 1) : (W + L) / 2, y = v => T + (Hh - T - B) * (1 - Math.min(v, mx) / mx);
        return <svg className="est-line" viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label="Evolución mensual de las horas disponibles">
          {[0, .5, 1].map(f => <g key={f}><line x1={L} x2={W - Rr} y1={y(mx * f)} y2={y(mx * f)} stroke="currentColor" strokeOpacity=".15" /><text x={L - 4} y={y(mx * f) + 3} textAnchor="end" fontSize="10" fill="currentColor" opacity=".7">{Math.round(mx * f)}{modo === 'pct' ? '%' : ''}</text></g>)}
          {modo === 'h' && <polyline fill="none" stroke="currentColor" strokeOpacity=".8" strokeWidth="1.5" strokeDasharray="5 4" points={dm.map((d, i) => `${x(i)},${y(d.disp)}`).join(' ')}><title>Horas disponibles</title></polyline>}
          {LS.map(k => <g key={k}><polyline fill="none" stroke={COL_EST[k]} strokeWidth="2.5" strokeDasharray={k === 'sin' ? '6 4' : undefined} points={dm.map((d, i) => `${x(i)},${y(val(d, k))}`).join(' ')} />
            {dm.map((d, i) => <circle key={d.k} cx={x(i)} cy={y(val(d, k))} r="3.5" fill={COL_EST[k]}><title>{labMes(d.k)} · {NOM_EST[k]}: {fN(hv(d, k))} h ({pcE(base(d) > 0 ? hv(d, k) / base(d) * 100 : null)} de las {fN(base(d))} h)</title></circle>)}</g>)}
          {dm.map((d, i) => <text key={d.k} x={x(i)} y={Hh - 8} textAnchor="middle" fontSize="10" fill="currentColor" opacity=".8">{labMes(d.k)}</text>)}</svg>; })()}
      <p className="mut">El 100 % son todas las horas disponibles del mes: lo cargado en cada tipo más lo que quedó sin cargar. Pasá el dedo o el mouse sobre un punto para ver las horas y el %.</p>
    </section>

    <section className="chart"><div className="sec-h"><h3>Horas-hombre por mes</h3><button className="btn sm" onClick={() => setTabla(!tabla)}>{tabla ? 'Ver gráfico' : 'Ver tabla'}</button></div>
      <div className="lgd">{TE.map(k => <span key={k}><i style={{ background: COL_EST[k] }} />{NOM_EST[k]}</span>)}</div>
      {tabla ? <div className="scroll"><table className="tt"><thead><tr><th>Mes</th><th className="num">Repuestos</th><th className="num">% Rep.</th><th className="num">Proyectos</th><th className="num">% Proy.</th><th className="num">Post Venta</th><th className="num">% PV</th><th className="num">Taller</th><th className="num">% Taller</th><th className="num">Total HH</th><th className="num">Disponibles</th><th className="num">Uso</th><th className="num">Mano de obra</th></tr></thead>
        <tbody>{dm.map(d => <tr key={d.k}><td>{labMes(d.k)}</td><td className="num">{fN(d.rep)}</td><td className="num">{pcE(pct(d.rep, d.total))}</td><td className="num">{fN(d.proy)}</td><td className="num">{pcE(pct(d.proy, d.total))}</td><td className="num">{fN(d.pv)}</td><td className="num">{pcE(pct(d.pv, d.total))}</td><td className="num">{fN(d.tl)}</td><td className="num">{pcE(pct(d.tl, d.total))}</td><td className="num"><b>{fN(d.total)}</b></td><td className="num">{d.disp > 0 ? fN(d.disp) : '—'}</td><td className="num">{pcE(pct(d.total, d.disp))}</td><td className="num">{usdE(d.costo)}</td></tr>)}
          <tr className="par"><td><b>Período</b></td><td className="num">{fN(per.rep)}</td><td className="num">{pcE(pct(per.rep, per.total))}</td><td className="num">{fN(per.proy)}</td><td className="num">{pcE(pct(per.proy, per.total))}</td><td className="num">{fN(per.pv)}</td><td className="num">{pcE(pct(per.pv, per.total))}</td><td className="num">{fN(per.tl)}</td><td className="num">{pcE(pct(per.tl, per.total))}</td><td className="num"><b>{fN(per.total)}</b></td><td className="num">{per.disp > 0 ? fN(per.disp) : '—'}</td><td className="num">{pcE(pct(per.total, per.disp))}</td><td className="num">{usdE(per.costo)}</td></tr></tbody></table></div>
        : <div className="bc"><div className="bc-y" style={{ height: H }}>{[top, top / 2, 0].map(v => <span key={v} style={{ bottom: v / top * H }}>{v}</span>)}</div>
          <div className="bc-main"><div className="bc-plot" style={{ height: H }}>
            {[top, top / 2].map(v => <i key={v} className="bc-grid" style={{ bottom: v / top * H }} />)}
            {dm.map(d => <div key={d.k} className={'bc-g' + (hov === d.k ? ' on' : '')} onMouseEnter={() => setHov(d.k)} onMouseLeave={() => setHov(null)} onFocus={() => setHov(d.k)} onBlur={() => setHov(null)} tabIndex="0" aria-label={`${labMes(d.k)}: ${fN(d.total)} horas-hombre`}>
              <div className="est-stack" style={{ height: d.total / top * H }}><b className="est-tot">{d.total > 0 ? fN(d.total) : ''}</b>{[...TE].reverse().map(k => d[k] > 0 && <div key={k} style={{ height: d[k] / d.total * 100 + '%', background: COL_EST[k] }} />)}</div>
              {hov === d.k && <div className="bc-tip"><b>{labMes(d.k)}</b>{TE.map(k => <span key={k}><i style={{ background: COL_EST[k] }} />{NOM_EST[k]} <em>{fN(d[k])} h · {pcE(pct(d[k], d.total))}</em></span>)}{d.disp > 0 && <span className="mut">Usó {pcE(pct(d.total, d.disp))} de {fN(d.disp)} h disponibles</span>}</div>}
            </div>)}</div>
            <div className="bc-x">{dm.map(d => <span key={d.k}>{labMes(d.k)}</span>)}</div></div></div>}
    </section>

    <section className="chart"><div className="sec-h"><h3>Horas disponibles: en qué se usaron</h3><button className="btn sm" onClick={() => setTabla2(!tabla2)}>{tabla2 ? 'Ver gráfico' : 'Ver tabla'}</button></div>
      <div className="lgd">{TE.map(k => <span key={k}><i style={{ background: COL_EST[k] }} />{NOM_EST[k]}</span>)}<span><i className="est-sin" />Sin cargar</span><span><i className="est-dl" />Disponibles</span></div>
      {(() => { const top2 = Math.max(10, Math.ceil(Math.max(0, ...dm.map(d => Math.max(d.disp, d.total + d.sinCargar))) / 50) * 50);
        if (tabla2) return <div className="scroll"><table className="tt"><thead><tr><th>Mes</th><th className="num">Disponibles</th>{TE.map(k => <th key={k} className="num">{NOM_EST[k]}</th>)}<th className="num">Sin cargar</th><th className="num">Cargadas de más</th></tr></thead>
          <tbody>{[...dm, { ...per, k: 'per' }].map(d => <tr key={d.k} className={d.k === 'per' ? 'par' : ''}><td>{d.k === 'per' ? <b>Período</b> : labMes(d.k)}</td><td className="num"><b>{d.disp > 0 ? fN(d.disp) : '—'}</b></td>{TE.map(k => <td key={k} className="num">{fN(d[k])} <small className="mut">{pcE(pct(d[k], d.disp))}</small></td>)}<td className="num">{fN(d.sinCargar)} <small className="mut">{pcE(pct(d.sinCargar, d.disp))}</small></td><td className={'num' + (d.exceso > 0.05 ? ' c-bad' : '')}>{d.exceso > 0.05 ? fN(d.exceso) : '—'}</td></tr>)}</tbody></table></div>;
        return <div className="bc"><div className="bc-y" style={{ height: H }}>{[top2, top2 / 2, 0].map(v => <span key={v} style={{ bottom: v / top2 * H }}>{v}</span>)}</div>
          <div className="bc-main"><div className="bc-plot" style={{ height: H }}>
            {[top2, top2 / 2].map(v => <i key={v} className="bc-grid" style={{ bottom: v / top2 * H }} />)}
            {dm.map(d => { const alto = d.total + d.sinCargar; return <div key={d.k} className={'bc-g' + (hov2 === d.k ? ' on' : '')} onMouseEnter={() => setHov2(d.k)} onMouseLeave={() => setHov2(null)} onFocus={() => setHov2(d.k)} onBlur={() => setHov2(null)} tabIndex="0" aria-label={`${labMes(d.k)}: ${fN(d.disp)} h disponibles, ${fN(d.sinCargar)} sin cargar`}>
              <div className="est-stack" style={{ height: alto / top2 * H }}><b className="est-tot">{d.disp > 0 ? fN(d.disp) : ''}</b>{d.sinCargar > 0 && <div className="est-sin" style={{ height: d.sinCargar / Math.max(alto, 0.0001) * 100 + '%' }} />}{[...TE].reverse().map(k => d[k] > 0 && <div key={k} style={{ height: d[k] / Math.max(alto, 0.0001) * 100 + '%', background: COL_EST[k] }} />)}</div>
              {d.disp > 0 && <i className="est-disp" style={{ bottom: d.disp / top2 * H }} />}
              {hov2 === d.k && <div className="bc-tip"><b>{labMes(d.k)}</b><span>Disponibles <em>{fN(d.disp)} h</em></span>{TE.map(k => <span key={k}><i style={{ background: COL_EST[k] }} />{NOM_EST[k]} <em>{fN(d[k])} h · {pcE(pct(d[k], d.disp))}</em></span>)}<span><i className="est-sin" />Sin cargar <em>{fN(d.sinCargar)} h · {pcE(pct(d.sinCargar, d.disp))}</em></span>{d.exceso > 0.05 && <span className="c-bad">Cargadas de más: {fN(d.exceso)} h</span>}</div>}
            </div>; })}</div>
            <div className="bc-x">{dm.map(d => <span key={d.k}>{labMes(d.k)}</span>)}</div></div></div>; })()}
      <p className="mut">El número de arriba y la raya son las horas disponibles del mes. «Sin cargar» es lo que cada operario tenía disponible y no tiene horas cargadas, sumado día por día (por ejemplo, un operario sin tarea asignada). Si la barra pasa la raya, hubo días con horas cargadas de más: revisalos en Operarios → Calendario mensual.</p>
    </section>

    <section className="chart"><div className="sec-h"><h3>Reparto de las horas disponibles</h3><span className="mut">{ms.length > 1 ? 'El período elegido y los últimos meses' : 'El mes elegido'}</span></div>
      <div className="est-pies">{[...(ms.length > 1 ? [{ ...per, k: 'per', tit: 'Período ' + (ms.length ? `${labMes(ms[0])} a ${labMes(ms[ms.length - 1])}` : '') }] : []), ...dm.slice(-3).reverse().map(d => ({ ...d, tit: labMes(d.k) }))].map(b => {
        const LS = [...TE, 'sin'], hv = k => k === 'sin' ? b.sinCargar : b[k], base = b.total + b.sinCargar; let acc = 0;
        const arcs = LS.map(k => { const v = base > 0 ? hv(k) / base * 100 : 0; const a = { k, v, off: 25 - acc }; acc += v; return a; });
        return <div key={b.k} className={'est-pc2' + (b.k === 'per' ? ' per' : '')}><b className="est-pt">{b.tit}</b>
          <svg viewBox="-1 -1 38 38" role="img" aria-label={`Reparto de ${b.tit}`}><circle cx="18" cy="18" r="15.9155" fill="none" stroke="var(--line, #8883)" strokeWidth="5" />
            {arcs.map(a => a.v > 0 && <circle key={a.k} cx="18" cy="18" r="15.9155" fill="none" stroke={a.k === 'sin' ? 'var(--sinc)' : COL_EST[a.k]} strokeOpacity={a.k === 'sin' ? .55 : 1} strokeWidth="5" strokeDasharray={`${a.v} ${100 - a.v}`} strokeDashoffset={a.off}><title>{NOM_EST[a.k]}: {fN(hv(a.k))} h · {pcE(a.v)}</title></circle>)}
            <text x="18" y="17.6" textAnchor="middle" fontSize="4.4" fontWeight="700" fill="currentColor">{fN(base)} h</text><text x="18" y="22" textAnchor="middle" fontSize="2.6" fill="currentColor" opacity=".7">disponibles</text></svg>
          <div className="est-pl">{arcs.map(a => <div key={a.k}><i className={'est-dot' + (a.k === 'sin' ? ' est-sin' : '')} style={a.k === 'sin' ? undefined : { background: COL_EST[a.k] }} /><span className="est-pn">{NOM_EST[a.k]}</span><span>{fN(hv(a.k))} h</span><em>{pcE(a.v)}</em></div>)}</div>
          {b.exceso > 0.05 && <p className="mut c-bad">{fN(b.exceso)} h cargadas de más</p>}</div>; })}</div>
    </section>

    <EstOperarios R={R} ms={ms} />

    <section><h3>Cómo leer estos gráficos</h3>
      <p className="mut"><b>Barras por mes:</b> cada barra es un mes y su altura son las horas-hombre (HH) de ese mes. Los colores muestran cuánto fue de cada tipo; el número de arriba es el total del mes. Si una barra es más alta que otra, se trabajó más ese mes; si cambian los colores, cambió el reparto.</p>
      <p className="mut"><b>Disponibles, en qué se usaron:</b> cada barra es todo lo que la planta podía trabajar en el mes, separado en lo que se dedicó a cada tipo y lo que quedó sin cargar. Sirve para ver cuánto se usó de la capacidad y si faltan horas por cargar.</p>
      <p className="mut"><b>Tortas:</b> la primera es el período elegido y las otras, los últimos meses. Cada una reparte el 100 % de las horas disponibles entre Repuestos, Proyectos, Post Venta, Taller y lo que quedó sin cargar.</p>
      <p className="mut"><b>Líneas (arriba de todo):</b> siguen cada tipo y las horas sin cargar mes a mes. En «% de las disponibles» las cinco suman 100 % en cada mes; en «Horas» muestran las horas absolutas y la línea punteada blanca son las disponibles.</p>
      <p className="mut"><b>Horas disponibles:</b> lo que los operarios activos podían trabajar en el mes (jornada normal más extras habilitadas, menos ausencias, feriados y días en que no vienen), hasta hoy. Las cargas globales suman como horas reales de su destino. <b>Uso</b> = HH reales ÷ horas disponibles. Ojo: las HH reales son horas-hombre, así que si dos operarios hacen una pieza juntos cuentan las dos.</p>
    </section>

    <section><div className="sec-h"><h2>Repuestos, proyectos, post venta y taller</h2>
      <div className="seg">{[['', 'Todos'], ['rep', 'Repuestos'], ['proy', 'Proyectos'], ['pv', 'Post Venta'], ['tl', 'Taller']].map(([k, l]) => <button key={k} className={ft === k ? 'on' : ''} onClick={() => setFt(k)}>{l}</button>)}</div></div>
      <p className="mut">El % es la parte de todas las horas de la planta que se llevó cada proyecto entre su primer inicio y su último fin. El desvío compara lo real contra lo proyectado, solo en piezas ya finalizadas.</p>
      <div className="scroll"><table className="tt"><thead><tr><th>Nombre</th><th>Período</th><th className="num">HH reales</th><th>% de la planta en su período</th><th className="num">Proyectado</th><th className="num">Desvío</th><th className="num">Mano de obra</th></tr></thead>
        <tbody>{gr.map(g => <tr key={g.k}><td><i className="est-dot" style={{ background: COL_EST[g.tipo] }} />{g.nombre}{g.previas > 0 && <small className="mut"> · incluye {fN(g.previas)} h previas</small>}{g.glob > 0 && <small className="mut"> · incluye {fN(g.glob)} h de carga global</small>}</td>
          <td>{g.ini ? `${E.fD(g.ini)} → ${E.fD(g.fin)}` : '—'}</td><td className="num"><b>{fN(g.total)}</b></td>
          <td>{g.pct == null ? <span className="mut">{g.tipo === 'rep' ? `${pcE(pct(g.total, totPl))} del total histórico` : '—'}</span> : <span className="est-pc"><span className="pbar big"><i style={{ width: Math.min(100, g.pct) + '%', background: COL_EST[g.tipo] }} /></span><b>{pcE(g.pct)}</b></span>}</td>
          <td className="num">{g.plan > 0 ? fN(g.plan) : '—'}</td><td className={'num ' + (g.desvio == null ? '' : g.desvio > 2 ? 'c-bad' : g.desvio < -2 ? 'c-ok' : '')}>{g.desvio == null ? '—' : (g.desvio > 0 ? '+' : '') + pcE(g.desvio)}</td>
          <td className="num">{usdE(g.costo)}{g.sinTarifa > 0 && <small className="mut" title="Horas de piezas sin operación o sin tarifa cargada"> *</small>}</td></tr>)}</tbody></table></div>
      {gr.some(g => g.sinTarifa > 0) && <p className="note">* Hay horas de piezas sin operación o sin tarifa cargada: no suman a la mano de obra. Se corrigen en Configuración → Tarifas y Operaciones.</p>}
    </section>

    <section className="cfg">
      <div className="card"><h3>HH por operación</h3>{lista(R.ops, opNom)}</div>
      <div className="card"><h3>HH por operario</h3><p className="mut">Cuando una pieza la hacen varios, sus horas se reparten en partes iguales.</p>{lista(R.opers, oper)}</div>
    </section>
  </div>;
}
export function App({ db, ses, S0 }) {
  const [Sg, setS] = useState(() => S0 || db.inicial()); const ref = useRef(Sg);   // Sg = datos como se guardan
  const opsV = useMemo(() => { filtrosApe(Sg.operarios); return conApe(Sg.operarios); }, [Sg.operarios]), S = useMemo(() => ({ ...Sg, operarios: opsV }), [Sg, opsV]);   // S = lo que se muestra: apellido primero
  const opsVR = useRef(opsV); opsVR.current = opsV;
  const hist = useRef([]); const fut = useRef([]); const local = useRef(false); const malas = useRef(null); const prevT = useRef(null); const [nh, setNh] = useState(0); const [nf, setNf] = useState(0);
  const [tab, setTab] = useState(() => { let h = (location.hash || '').slice(1); if (h === 'taller') h = 'operarios'; /* la pestaña Taller de antes ahora es Operarios */ return TABS.some(t => t[0] === h) ? h : 'resumen'; });
  const [modal, setModal] = useState(null); const [toast, setToast] = useState(null); const [aviso, setAviso] = useState(null); const [sugSeg, setSugSeg] = useState(null); const prevSeg = useRef(null); const [sig, setSig] = useState(null); const prevSig = useRef(null);
  const [uid, setUid] = useState(() => { try { return localStorage.getItem(KEY + '-uid') || 'u1'; } catch (e) { return 'u1'; } });
  const yo = ses ? (S.usuarios.find(u => u.email === ses.email) || (ses.dueno ? { id: ses.email, email: ses.email, nombre: ses.nombre || 'Dueño', admin: true } : { id: ses.email, email: ses.email, nombre: ses.email, admin: false, rep: 'ver', proy: 'ver' }))
    : (S.usuarios.find(u => u.id === uid) || S.usuarios.find(u => u.admin) || S.usuarios[0]);
  if (ses && ses.dueno) yo.admin = true;
  const pm = { admin: !!yo.admin, rep: !!yo.admin || yo.rep === 'editar', proy: !!yo.admin || yo.proy === 'editar' }; const pmRef = useRef(pm); pmRef.current = pm; const yoRef = useRef(yo); yoRef.current = yo;
  const [tk, setTk] = useState(0); useEffect(() => { const i = setInterval(() => setTk(x => x + 1), 60000); return () => clearInterval(i); }, []);
  const V = useMemo(() => E.derive(S), [S, tk]);   // tk: al pasar el tiempo, "sigue en proceso" se recalcula
  useCopiaDrive(Sg, ses, tk, setToast);   // copia diaria a Drive (solo el dueño y si la activó en Configuración → Datos)
  // una pieza en proceso que se pasó de hora sigue ocupando el día: corre lo que viene detrás (solo el admin; no entra al deshacer)
  useEffect(() => { if (!pmRef.current.admin) return; const p = ref.current, r = E.sostener(p); if (!r.n) return; ref.current = r.S; setS(r.S); db.escribir(p, r.S, setToast); }, [S, tk]);
  // al poner una pieza "en proceso" o "próximo a realizar" (cambio propio), sugiere hacer seguidas las que tienen el mismo código en otro lugar
  useEffect(() => { const tp = prevSeg.current; prevSeg.current = S.tareas; if (!tp || tp === S.tareas || !local.current) return;
    const antes = new Map(tp.map(t => [t.id, t])), cam = S.tareas.filter(t => { const o = antes.get(t.id); return o && t.estado !== 'terminada' && ((t.estado === 'en proceso' && o.estado !== 'en proceso') || (E.esProximo(t) && !E.esProximo(o) && !E.recienPlanificada(o, t))); });   // al planificarla pasa sola a próximo: ahí no se sugiere
    if (!cam.length || cam.length > 3) return; const sg = E.seguidasDe(S, cam[0]); if (sg) setSugSeg(sg); }, [S.tareas]);
  // Seguir con… (17/12): al finalizar una tarea (cambio propio, de a una hasta 3), muestra con qué sigue cada operario que la hacía
  // o, si no tiene más, sugiere tareas sin operario de su operación principal, secundaria y terciaria. Al pausar o frenar (se crea una parte nueva) no aparece.
  useEffect(() => { const tp = prevSig.current; prevSig.current = S.tareas; if (!tp || tp === S.tareas || !local.current) return;
    const antes = new Map(tp.map(t => [t.id, t])); if (S.tareas.some(t => !antes.has(t.id))) return;
    const fin = S.tareas.filter(t => { const o = antes.get(t.id); return o && t.estado === 'terminada' && o.estado !== 'terminada' && !t.tercerizada && (t.ops || []).length; });
    if (!fin.length || fin.length > 3) return; const sg = E.siguienteDe(S, fin[fin.length - 1].id); if (sg) { setSugSeg(null); setSig(sg); } }, [S.tareas]);
  // Partida entre operarios (31/12): al finalizar la parte de uno (cambio propio, sin pausar ni frenar), pregunta si se terminó toda la tarea
  const prevRep = useRef(null);
  useEffect(() => { const tp = prevRep.current; prevRep.current = S.tareas; if (!tp || tp === S.tareas || !local.current) return;
    const antes = new Map(tp.map(t => [t.id, t])); if (S.tareas.some(t => !antes.has(t.id))) return;
    const fin = S.tareas.filter(t => { const o = antes.get(t.id); return o && t.reparto && t.estado === 'terminada' && o.estado !== 'terminada'; }); if (!fin.length) return;
    const x = fin[fin.length - 1], R = E.repartoAbierto(S, x.id); if (!R || !R.padre) return;
    const qn = l => l.map(o => opName(S, o)).join(' y ');
    setConf({ titulo: '¿Se terminó toda la tarea?', texto: `${qn(x.ops) || 'El operario'} finalizó su parte de "${R.padre.nombre}" con ${fHM(x.hhReal)}. Quedan abiertas: ${R.otras.map(y => `${qn(y.t.ops) || 'sin operario'} (${y.lleva > 0 ? `lleva ${fHM(y.lleva)} de ${fHM(y.t.hh)}` : 'sin empezar'})`).join(', ')}. Si se terminó toda, se cierran con las horas que llevan.`,
      si: 'Sí, se terminó toda', onSi: () => { up(s => E.cerrarReparto(s, x.id)); setToast(`"${R.padre.nombre}" quedó finalizada`); }, no: 'No, los demás siguen', onNo: () => { } }); }, [S.tareas]);
  // Cerrar el lote solo (18/12): cuando un cambio propio finaliza la última pieza abierta de un lote planificado, reparte las horas y las encadena
  const prevLote = useRef(null);
  useEffect(() => { const tp = prevLote.current; prevLote.current = S.tareas; if (!tp || tp === S.tareas || !local.current || !pmRef.current.admin) return;
    const antes = new Map(tp.map(t => [t.id, t])), lotes = [...new Set(S.tareas.filter(t => { const o = antes.get(t.id); return t.lote && !t.loteCerrado && t.estado === 'terminada' && o && o.estado !== 'terminada'; }).map(t => t.lote))];
    for (const l of lotes) { let r = null; up(s => { r = E.cerrarLoteAuto(s, l); return r ? r.S : s; });
      if (r) { setToast(`Lote «${r.nom}» cerrado: ${r.n} piezas, ${fN(r.T)} h repartidas según ${r.base === 'fam' ? 'la familia' : 'la cantidad'} y ubicadas una detrás de la otra.${r.apretada ? ' Ojo: las horas no entran entre el inicio y el fin del lote; revisalas.' : ''} Podés deshacerlo arriba.`); break; } } }, [S.tareas]);
  useEffect(() => { if (!sugSeg) return; const t = setTimeout(() => setSugSeg(null), 45000); return () => clearTimeout(t); }, [sugSeg]);
  // si un cambio propio deja una tarea en horas extra sin extras habilitadas, se ofrece habilitarlas
  useEffect(() => { const ahora = new Set(S.tareas.filter(t => t.turno === 'extra' && t.ops.length && t.inicio && t.estado !== 'terminada' && V.D[t.id] && !V.D[t.id].parent && !V.D[t.id].ok).map(t => t.id));
    const antes = malas.current; malas.current = ahora; const tp = prevT.current; prevT.current = S.tareas; if (!antes || !local.current) { local.current = false; return; } local.current = false;
    if (tp) { const vie = new Set(tp); if (S.tareas.filter(t => !vie.has(t)).length > 30) return; } /* cambios masivos (restaurar, importar): no se pregunta */
    const nuevas = [...ahora].filter(i => !antes.has(i)); if (nuevas.length && nuevas.length <= 8) setAviso(nuevas); /* muchas de golpe (restaurar una copia, importar): se ven con la marca !h */ }, [V]);
  const up = useCallback((fn, { estadoAMano } = {}) => { const p = ref.current; let n = fn(p); if (n === p) return; if (!estadoAMano) n = E.planificadasAProximo(p, n); /* 30/12: con operario asignado pasa a Próximo a realizar (estadoAMano: el estado se eligió a mano o se restaura una copia) */ if (n.operarios === opsVR.current) n = { ...n, operarios: p.operarios }; /* lo calculado sobre la vista (Planificar) no cambia los operarios guardados */ const err = permiso(p, n, pmRef.current); if (err) { setToast(err); return; } const d = describir(p, n); let n2 = n.log === p.log ? n : { ...n, log: p.log };
    if (d) { const yo = yoRef.current, now = Date.now(), log = p.log || [], junta = log[0] && log[0].uid === yo.id && log[0].k === d.k && now - log[0].ts < 90000, e = { id: junta ? log[0].id : now + '-' + E.uid(), ts: now, uid: yo.id, email: yo.email || '', quien: yo.nombre, k: d.k, txt: d.txt }; n2 = { ...n2, log: junta ? [e, ...log.slice(1)] : [e, ...log].slice(0, 300) }; }
    local.current = true; hist.current = [...hist.current.slice(-39), { s: p, txt: d ? d.txt : 'último cambio' }]; fut.current = []; setNf(0); ref.current = n2; setS(n2); setNh(hist.current.length); db.escribir(p, n2, setToast); }, []);
  const undo = useCallback(() => { const h = hist.current.pop(); if (!h) return; const p = ref.current; fut.current.push({ s: p, txt: h.txt }); ref.current = h.s; setS(h.s); setNh(hist.current.length); setNf(fut.current.length); db.escribir(p, h.s, setToast); setToast('Deshecho: ' + h.txt.slice(0, 120)); }, []);
  const redo = useCallback(() => { const h = fut.current.pop(); if (!h) return; const p = ref.current; hist.current.push({ s: p, txt: h.txt }); ref.current = h.s; setS(h.s); setNh(hist.current.length); setNf(fut.current.length); db.escribir(p, h.s, setToast); setToast('Rehecho: ' + h.txt.slice(0, 120)); }, []);
  // Ctrl+Z / Ctrl+Y (y Ctrl+Mayús+Z). Mientras escribís en un campo, deshace lo escrito en ese campo, como siempre.
  useEffect(() => { const k = e => { if (!(e.ctrlKey || e.metaKey) || e.altKey) return; const key = e.key.toLowerCase(); if (key !== 'z' && key !== 'y') return;
      const el = e.target; const campo = el && (el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && !['checkbox', 'radio', 'range', 'file'].includes(el.type) && (!el.classList.contains('ci') || el.dataset.sucio)));
      if (campo) return; e.preventDefault(); if (document.activeElement && document.activeElement.blur && el.tagName === 'INPUT') document.activeElement.blur();
      if (key === 'y' || (key === 'z' && e.shiftKey)) redo(); else undo(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [undo, redo]);
  // Ctrl+B: salta al buscador de la pantalla (Repuestos, Proyectos, Post Venta, Taller, Tiempos); no actúa con una ventana abierta
  useEffect(() => { const k = e => { if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'b') return;
      if (document.querySelector('.ovl')) return;
      const el = [...document.querySelectorAll('[data-busca]')].find(x => x.offsetParent !== null); if (!el) return;
      e.preventDefault(); el.focus(); el.select(); if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest' }); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  // cambios que llegan de otros usuarios (Firebase): se muestran al instante; el deshacer se reinicia para no pisar lo ajeno
  useEffect(() => db.escuchar ? db.escuchar((R, remoto) => { ref.current = R; setS(R); if (remoto) { hist.current = []; fut.current = []; setNh(0); setNf(0); } }) : undefined, []);
  useEffect(() => { document.documentElement.style.setProperty('--accent', S.cfg.accent); }, [S.cfg.accent]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3200); return () => clearTimeout(t); }, [toast]);
  const [conf, setConf] = useState(null);
  const [fichaAb, setFichaAb] = useState(null);   // ficha de material abierta encima de cualquier ventana
  const ui = useMemo(() => ({ modal: setModal, toast: setToast, confirmar: setConf, ficha: setFichaAb, tab: k => { setTab(k); try { history.replaceState(null, '', '#' + k); } catch (e) { } } }), []);
  const close = useCallback(() => setModal(null), []);
  const [tema, setTema] = useState(leerTema); useEffect(() => { ponerTema(tema); }, [tema]);
  const cambiarTema = useCallback(n => { setTema(n); try { localStorage.setItem(TEMA_K, n); } catch (e) { } }, []); const [mas, setMas] = useState(false);
  const act = E.seasonNow(S), h = S.cfg.horarios[act];
  const verT = pm.admin || pm.rep || pm.proy;   // Tiempos: solo quienes planifican (no los de solo consulta)
  const soloT = k => k === 'tiempos' || k === 'estadisticas'; const tabs = TABS.filter(t => !soloT(t[0]) || verT); const tabV = soloT(tab) && !verT ? 'resumen' : tab;
  // stock de StockApp (solo lectura) para el aviso de material: solo para quienes planifican
  const [stock, setStock] = useState(null);
  useEffect(() => { if (!db.stock || !verT) { setStock(null); return; } return db.stock(setStock); }, [verT]);
  const NE = useMemo(() => stock && stock.items ? E.necesidades(S, stock.items) : null, [S.tareas, S.fichas, S.proyectos, S.cfg, stock]);
  const STK = useMemo(() => E.stkIdx(stock), [stock]);   // ítems de StockApp con su precio y el dólar, para el costo de material
  const fijas = TABS_TEL.filter(k => tabs.some(t => t[0] === k)).slice(0, 4); const irA = k => { setMas(false); setTab(k); try { history.replaceState(null, '', '#' + k); } catch (e) { } };
  return <Ctx.Provider value={{ S, Sg, V, up, ui, ses, pm, tema, cambiarTema, stock, NE, STK }}>
    <div className="app" style={{ '--accent': S.cfg.accent }}>
      <header className="top">
        <h1><Logo />Producción<span>App</span></h1>
        <button className="btn plan-top" onClick={() => ui.modal({ k: 'planmenu' })} title="Planificar repuestos, proyectos, post venta o todo">Planificar</button>
        <nav className="tabs">{tabs.map(([k, l, d, c]) => <button key={k} className={(tabV === k ? 'on' : '') + (fijas.includes(k) ? '' : ' nf') + (k === 'config' ? ' cfg' : '')} style={TAB_COL[k] ? { '--c': TAB_COL[k] } : undefined} onClick={() => irA(k)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg><span className="tl">{l}</span><span className="ts">{c || l}</span></button>)}
          <button className={'mas' + (fijas.includes(tabV) ? '' : ' on') + (mas ? ' ab' : '')} onClick={() => setMas(m => !m)} aria-expanded={mas} aria-label="Más secciones"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6h.01M12 6h.01M19 6h.01M5 12h.01M12 12h.01M19 12h.01M5 18h.01M12 18h.01M19 18h.01" /></svg><span className="tl">Más</span></button></nav>
        <div className="top-r">{S.ejemplo !== false && <span className="tag ej">Datos de ejemplo</span>}
          {ses ? <span className="tag yo" title={yo.email}>{yo.nombre}</span> : <label className="inl vercomo" title="En esta vista previa elegís el usuario a mano para probar los permisos. En la etapa 2 lo decide el mail con el que cada uno inicia sesión.">Ver como<select id="ver-como" value={yo.id} onChange={e => { setUid(e.target.value); try { localStorage.setItem(KEY + '-uid', e.target.value); } catch (err) { } }}>{S.usuarios.map(u => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select></label>}
          {!pm.admin && <span className="tag warn">{pm.rep && pm.proy ? 'Edita todo, sin configuración' : pm.rep ? 'Edita Repuestos y Producción' : pm.proy ? 'Edita Proyectos' : 'Solo consulta'}</span>}
          <span className="undo"><button className="btn" onClick={undo} disabled={!nh} title={nh ? 'Deshacer (Ctrl+Z): ' + hist.current[hist.current.length - 1].txt : 'Nada para deshacer'} aria-label="Deshacer">↶</button><button className="btn" onClick={redo} disabled={!nf} title={nf ? 'Rehacer (Ctrl+Y): ' + fut.current[fut.current.length - 1].txt : 'Nada para rehacer'} aria-label="Rehacer">↷</button></span>{verT && <MatBtn />}<Hermanas /></div>
      </header>
      {mas && <div className="mas-ovl" onClick={() => setMas(false)}><div className="mas-hoja" role="dialog" aria-label="Más secciones" onClick={e => e.stopPropagation()}><i className="mas-grab" /><h3>Más secciones</h3>
        {tabs.filter(t => !fijas.includes(t[0])).map(([k, l, d]) => <button key={k} className={'mas-it' + (tabV === k ? ' on' : '')} onClick={() => irA(k)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg><span><b>{l}</b><small>{TAB_DESC[k]}</small></span></button>)}</div></div>}
      <main>{tabV === 'resumen' ? <Resumen /> : tabV === 'repuestos' ? <Repuestos /> : tabV === 'proyectos' ? <Proyectos key="proy" /> : tabV === 'postventa' ? <Proyectos key="pv" pv /> : tabV === 'internos' ? <TallerLista /> : tabV === 'operarios' ? <Operarios /> : tabV === 'tiempos' ? <Tiempos /> : tabV === 'estadisticas' ? <Estadisticas /> : <Config />}</main>
      {modal && modal.k === 'task' && <TaskEditor key={modal.id || modal.draft.id} id={modal.id} draft={modal.draft} onClose={close} />}
      {modal && modal.k === 'op' && <OperarioPanel id={modal.id} onClose={close} />}
      {modal && modal.k === 'pick' && <Picker {...modal} onClose={close} />}
      {modal && modal.k === 'hoy' && <Hoy onClose={close} />}
      {modal && modal.k === 'planeq' && <PlanEquipoDlg onClose={close} />}
      {modal && modal.k === 'frenar' && <FrenarDlg id={modal.id} pausa={false} onClose={close} />}
      {modal && modal.k === 'tercerizar' && <TercerizarDlg id={modal.id} ids={modal.ids} onClose={close} />}
      {modal && modal.k === 'cierreLote' && <CierreLoteDlg ids={modal.ids} onClose={close} />}
      {modal && modal.k === 'abiertas' && <AbiertasDlg onClose={close} />}
      {modal && modal.k === 'repetidos' && <RepetidosDlg onClose={close} />}
      {modal && modal.k === 'lotes' && <LotesDlg onClose={close} />}
      {modal && modal.k === 'fechaFin' && <FechaFinDlg ids={modal.ids} sin={modal.sin} onClose={close} />}
      {modal && modal.k === 'retomar' && <RetomarDlg id={modal.id} onClose={close} />}
      {modal && modal.k === 'proceso' && <ProcesoDlg id={modal.id} onClose={close} />}
      {modal && modal.k === 'partirOps' && <PartirOpsDlg id={modal.id} onClose={close} />}
      {modal && modal.k === 'meter' && <MeterDlg {...modal} onClose={close} />}
      {modal && modal.k === 'extras' && <ExtrasAviso ids={modal.ids} onClose={close} />}
      {aviso && <ExtrasAviso ids={aviso} onClose={() => setAviso(null)} />}
      {sig && !aviso && <SeguirCon sig={sig} onClose={() => setSig(null)} />}
      {sugSeg && !aviso && !sig && <SugSeguidas sug={sugSeg} onClose={() => setSugSeg(null)} />}
      {modal && modal.k === 'lote' && <LoteEditor ids={modal.ids} titulo={modal.titulo} onClose={close} />}
      {modal && modal.k === 'imp' && <Importer mode={modal.mode} proyId={modal.proyId} onClose={close} />}
      {modal && modal.k === 'asig' && <AsigDlg {...modal} onClose={close} />}
      {modal && modal.k === 'prearm' && <PrearmDlg pre={modal.pre} onClose={close} />}
      {modal && modal.k === 'prearmcfg' && <PrearmCfgDlg onClose={close} />}
      {modal && modal.k === 'hueco' && <HuecoDlg h={modal.h} onClose={close} />}
      {modal && modal.k === 'calop' && <CalOpDlg onClose={close} />}
      {modal && modal.k === 'salida' && <SalidaDlg key={modal.id || 'nueva'} {...modal} onClose={close} />}
      {modal && modal.k === 'retiro' && <RetiroDlg opId={modal.opId} onClose={close} />}
      {modal && modal.k === 'material' && <MaterialDlg onClose={close} />}
      {modal && modal.k === 'sinficha' && <SinFichaDlg lista={modal.lista} onClose={close} />}
      {modal && modal.k === 'planmenu' && <PlanMenuDlg onClose={close} />}
      {modal && modal.k === 'plan' && <PlanificarDlg proyId={modal.proyId} alcance={modal.alcance} sel={modal.sel} opsIni={modal.opsIni} onClose={close} />}
      {fichaAb && <FichaDlg k={fichaAb.key} nombre={fichaAb.nombre} nueva={!!fichaAb.nueva} onClose={() => setFichaAb(null)} />}
      {verT && !modal && !fichaAb && <MatAlerta />}
      {conf && <ConfirmarDlg {...conf} onClose={() => setConf(null)} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  </Ctx.Provider>;
}

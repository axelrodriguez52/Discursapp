/* ==========================================================================
   MONITOR EN TIEMPO REAL
   Lectura ligera (SOLO LECTURA) de las hojas de congregación para detectar
   las asignaciones que se están registrando en Google Sheets.

   Reglas de diseño:
   • No escribe en la hoja.
   • No modifica globalSpeakers / allAssignments / registeredCongs: mantiene
     su propia copia (monitorState) para no interferir con el funcionamiento
     normal de la app.
   • Solo hace polling mientras la vista Monitor está visible.
   ========================================================================== */

const MONITOR_CFG_KEY = 'discursapp_monitor_config';
const MONITOR_MAX_EVENTS = 80;
const MONITOR_MAX_ROWS = 300;

window.monitorState = {
  live: true,          // polling activo
  polling: false,      // hay una lectura en curso
  connected: false,    // última lectura correcta
  error: '',
  lastOk: 0,
  lastTry: 0,
  intervalMs: 15000,
  metaLoaded: false,
  metaAll: [],         // todas las pestañas del libro (incluidas ocultas)
  sheets: [],          // solo congregaciones visibles
  assignments: [],     // asignaciones leídas de la hoja
  events: [],          // feed de cambios detectados
  activity: {},        // congregación -> timestamp del último cambio
  prev: {},            // hoja -> Map(fila -> asignación) del último snapshot
  firstSnapshot: true,
  dedup: {},           // clave suave -> timestamp (evita duplicados app/hoja)
  selected: '',        // congregación seleccionada en el grafo
  pos: null,           // posiciones (viewBox) del último dibujo del grafo
  radios: null,        // radio de cada nodo en el grafo
  graphEdges: null,    // aristas ya dibujadas (para animar las nuevas)
  graphCongs: null,    // nodos ya dibujados (para animar los nuevos)
  zoom: { k: 1, x: 0, y: 0 },
  localKeys: null,     // último snapshot de allAssignments (eventos locales)
  mesFiltro: ''        // filtro de mes activo ('' = todos)
};

try {
  const cfg = JSON.parse(localStorage.getItem(MONITOR_CFG_KEY) || '{}');
  if (Number(cfg.intervalMs) >= 5000) monitorState.intervalMs = Number(cfg.intervalMs);
  if (cfg.live === false) monitorState.live = false;
} catch (e) { /* configuración corrupta: usar valores por defecto */ }

// ── Utilidades internas ───────────────────────────────────────────
function monitorGuardarConfig() {
  try {
    localStorage.setItem(MONITOR_CFG_KEY, JSON.stringify({
      intervalMs: monitorState.intervalMs,
      live: monitorState.live
    }));
  } catch (e) { /* almacenamiento no disponible */ }
}

function monitorToken() {
  try {
    return (typeof gapi !== 'undefined' && gapi?.client?.getToken?.()?.access_token) || '';
  } catch (e) {
    return '';
  }
}

function monitorAvisar() {
  try {
    window.dispatchEvent(new CustomEvent('discursapp:monitor'));
  } catch (e) { /* sin CustomEvent */ }
}

function monitorHoraCorta(ts) {
  try {
    return new Date(ts).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  } catch (e) {
    return '';
  }
}

// Convierte fecha de celda (serial de Excel, Date, ISO o "15 de marzo de 2026")
// a timestamp. 0 si no se puede interpretar.
function monitorFechaTs(v) {
  if (v === null || v === undefined || v === '') return 0;
  if (v instanceof Date) {
    const t = v.getTime();
    return isNaN(t) ? 0 : t;
  }
  const txt = v.toString().trim();
  const num = Number(txt.replace(',', '.'));
  if (!isNaN(num) && num > 1000 && /^\d+([.,]\d+)?$/.test(txt)) {
    return new Date(1899, 11, 30).getTime() + Math.round(num) * 86400000;
  }
  const normal = normalizeStr(txt);
  const dmy = normal.match(/(\d{1,2})\s*(?:de\s*)?([a-z]+)\s*(?:de\s*)?(\d{4})/);
  if (dmy) {
    const mi = MESES.findIndex(m => normalizeStr(m).startsWith(dmy[2].slice(0, 3)));
    if (mi >= 0) {
      const t = new Date(Number(dmy[3]), mi, Number(dmy[1])).getTime();
      if (!isNaN(t)) return t;
    }
  }
  const iso = normal.match(/(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (iso) {
    const t = new Date(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3])).getTime();
    if (!isNaN(t)) return t;
  }
  return 0;
}

// Quita el sufijo redundante " de Marzo" que añade el registro local
// ("domingo, 15 de marzo de 2026 de Marzo" → "domingo, 15 de marzo de 2026").
function monitorNormalizarFecha(f) {
  let s = (f === null || f === undefined) ? '' : f.toString().trim();
  if (!s || !/\d{4}/.test(s)) return s;
  s = s.replace(/\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s*$/i, '');
  return s.trim();
}

// Parser puro de una hoja de congregación. Devuelve las asignaciones sin tocar
// ninguna variable global. Reproduce la misma heurística que parseBlockSheet():
// bloque "Nombre" + 14 filas; columnas I (destino), J (tema), L (fecha), M (hora)
// y G (mes, usado para completar fechas sin año).
function monitorParseHoja(rows, congName) {
  const out = [];
  if (!Array.isArray(rows) || !rows.length) return out;
  const destSkip = ['destino', 'discursara en', 'discursara', '—', ''];
  const fechaSkip = ['fecha', '—', ''];

  for (let i = 0; i < rows.length; i++) {
    const fila = rows[i];
    if (!fila) continue;
    if (safeStr(fila[0], '').toLowerCase() !== 'nombre') continue;

    const filaOrador = rows[i + 1];
    if (!filaOrador) continue;
    const nombre = safeStr(filaOrador[0], '');
    if (!nombre || nombre.toLowerCase() === 'nombre') continue;

    for (let sub = i; sub < Math.min(i + 14, rows.length); sub++) {
      const sr = rows[sub];
      if (!sr) continue;

      const dest  = safeStr(sr[8], '');
      const tema  = safeTemaNum(sr[9]);
      const fechaV = sr[11];
      const hora  = safeStr(sr[12], '—');
      const mes   = safeStr(sr[6], '');

      if (!dest || destSkip.includes(normalizeStr(dest))) continue;
      if (celdaVacia(fechaV)) continue;
      if (fechaSkip.includes(normalizeStr(safeStr(fechaV, '')))) continue;

      const fecha = safeExcelDate(fechaV, mes);
      if (fecha === '—') continue;

      const destino = /^\d+$/.test(dest) ? '' : dest;
      if (!destino) continue;

      const horaTxt = hora === '—' ? '' : hora;
      out.push({
        row: sub + 1,
        origen: congName,
        nombre,
        destino,
        tema: tema || '',
        mes,
        fecha,
        fechaTs: monitorFechaTs(fechaV),
        hora: horaTxt,
        sig: `${destino}|${tema || ''}|${fecha}|${horaTxt}`
      });
    }
  }
  return out;
}

// Añade un evento al feed. Devuelve true si se añadió.
// La clave suave evita mostrar dos veces el mismo cambio (app + hoja).
function monitorPushEvento(ev) {
  const ahora = Date.now();
  const clave = ev.clave || [
    normalizeStr(ev.origen || ''), normalizeStr(ev.nombre || ''),
    normalizeStr(ev.destino || ''), ev.tema || '', normalizeStr(monitorNormalizarFecha(ev.fecha))
  ].join('|');
  const previo = monitorState.dedup[clave];
  if (previo && ahora - previo < 90000) return false;
  monitorState.dedup[clave] = ahora;

  // Limpieza periódica del mapa de duplicados
  const claves = Object.keys(monitorState.dedup);
  if (claves.length > 500) {
    claves.forEach(k => {
      if (ahora - monitorState.dedup[k] > 300000) delete monitorState.dedup[k];
    });
  }

  ev.id = 'mon_' + ahora.toString(36) + '_' + Math.random().toString(36).slice(2, 7);
  ev.ts = ahora;
  monitorState.events.unshift(ev);
  if (monitorState.events.length > MONITOR_MAX_EVENTS) {
    monitorState.events.length = MONITOR_MAX_EVENTS;
  }
  monitorState.activity[ev.origen || '—'] = ahora;
  return true;
}

// Metadatos del libro (una sola llamada y se cachea).
async function monitorGetSheetMeta(force) {
  if (monitorState.metaLoaded && !force) {
    return { all: monitorState.metaAll, congs: monitorState.sheets };
  }
  if (typeof gapi === 'undefined' || !gapi?.client?.sheets?.spreadsheets) {
    throw new Error('Google Sheets aún no está disponible.');
  }
  const resp = await retryGapiCall(() => gapi.client.sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID
  }));
  const all = (resp?.result?.sheets || [])
    .map(s => ({
      title: s?.properties?.title ? s.properties.title.toString().trim() : '',
      id: s?.properties?.sheetId,
      hidden: !!s?.properties?.hidden,
      index: Number(s?.properties?.index) || 0
    }))
    .filter(s => s.title)
    .sort((a, b) => a.index - b.index);

  monitorState.metaAll = all;
  // Solo congregaciones visibles: mismas reglas que el resto de la app.
  monitorState.sheets = all.filter(s => !s.hidden && esHojaCongregacion(s.title));
  monitorState.metaLoaded = true;
  return { all, congs: monitorState.sheets };
}

// Lectura + diff. manual = true cuando la pide el usuario (botón).
async function monitorLeer(manual) {
  if (monitorState.polling) return;
  monitorState.lastTry = Date.now();

  if (!monitorToken()) {
    monitorState.connected = false;
    monitorState.error = 'Conecta Google Sheets para ver la actividad en vivo.';
    monitorAvisar();
    return;
  }

  monitorState.polling = true;
  try {
    const meta = await monitorGetSheetMeta();
    if (!meta.congs.length) {
      throw new Error('No se encontraron hojas de congregación en el libro.');
    }

    const ranges = meta.congs.map(s => `'${sanitizeSheetName(s.title)}'!A1:M${MONITOR_MAX_ROWS}`);
    const resp = await retryGapiCall(() => gapi.client.sheets.spreadsheets.values.batchGet({
      spreadsheetId: SPREADSHEET_ID,
      ranges,
      valueRenderOption: 'UNFORMATTED_VALUE'
    }));

    const valueRanges = resp?.result?.valueRanges || [];
    const asignaciones = [];
    const habiaPrev = !monitorState.firstSnapshot;

    meta.congs.forEach((sh, idx) => {
      const rows = valueRanges[idx]?.values || [];
      const parsed = monitorParseHoja(rows, sh.title);
      asignaciones.push(...parsed);

      const actual = new Map(parsed.map(a => [a.row, a]));
      const anterior = monitorState.prev[sh.title];

      if (habiaPrev && anterior) {
        // Nuevas y modificadas
        actual.forEach((a, row) => {
          const antes = anterior.get(row);
          if (!antes) {
            monitorPushEvento({
              tipo: 'nueva', row, origen: sh.title, nombre: a.nombre,
              destino: a.destino, tema: a.tema, fecha: a.fecha, hora: a.hora,
              mes: a.mes, fuente: 'sheets'
            });
          } else if (antes.sig !== a.sig) {
            monitorPushEvento({
              tipo: 'cambio', row, origen: sh.title, nombre: a.nombre,
              destino: a.destino, tema: a.tema, fecha: a.fecha, hora: a.hora,
              mes: a.mes, fuente: 'sheets',
              anterior: `${antes.destino} · #${antes.tema || '—'}`
            });
          }
        });
        // Liberadas (se borró la selección)
        anterior.forEach((a, row) => {
          if (!actual.has(row)) {
            monitorPushEvento({
              tipo: 'liberada', row, origen: sh.title, nombre: a.nombre,
              destino: a.destino, tema: a.tema, fecha: a.fecha, hora: a.hora,
              mes: a.mes, fuente: 'sheets'
            });
          }
        });
      }

      monitorState.prev[sh.title] = actual;
    });

    monitorState.assignments = asignaciones;
    monitorState.firstSnapshot = false;
    monitorState.connected = true;
    monitorState.error = '';
    monitorState.lastOk = Date.now();
  } catch (err) {
    monitorState.connected = false;
    const msg = err?.result?.error?.message || err?.message || 'Error de conexión';
    monitorState.error = 'No se pudo leer la hoja: ' + msg;
    console.warn('monitorLeer:', err);
  } finally {
    monitorState.polling = false;
    monitorAvisar();
  }
}

// ── Polling ───────────────────────────────────────────────────────
let _monitorTimer = null;

function monitorStartPolling(inmediato) {
  if (monitorState.live === false) return;
  if (_monitorTimer) return;
  const tick = () => {
    if (!monitorState.live) return;
    if (document.visibilityState === 'hidden') return;
    monitorLeer();
  };
  if (inmediato !== false) tick();
  _monitorTimer = setInterval(tick, monitorState.intervalMs);
}

function monitorStopPolling() {
  if (_monitorTimer) {
    clearInterval(_monitorTimer);
    _monitorTimer = null;
  }
}

function monitorSetIntervalMs(ms) {
  const n = Math.max(5000, Math.min(120000, Number(ms) || 15000));
  monitorState.intervalMs = n;
  monitorGuardarConfig();
  if (_monitorTimer) {
    clearInterval(_monitorTimer);
    _monitorTimer = null;
    monitorStartPolling(false);
  }
  if (typeof monitorRender === 'function') monitorRender();
}

function monitorToggleLive() {
  monitorState.live = !monitorState.live;
  monitorGuardarConfig();
  if (monitorState.live) {
    monitorStartPolling(true);
  } else {
    monitorStopPolling();
  }
  if (typeof monitorRender === 'function') monitorRender();
}

function monitorForzarLectura() {
  return monitorLeer(true);
}

function monitorSetMesFiltro(mes) {
  monitorState.mesFiltro = mes || '';
  if (typeof monitorRender === 'function') monitorRender();
}

// ── Eventos de la propia app (registro desde esta pestaña) ─────────
function monitorVigilarLocales() {
  const lista = window.allAssignments;
  if (!Array.isArray(lista)) return;
  const mapa = new Map();
  lista.forEach(a => {
    if (!a || !a.destino) return;
    const clave = [
      normalizeStr(a.origen || ''), normalizeStr(a.nombre || ''),
      normalizeStr(a.destino || ''), a.temaNum || '', normalizeStr(a.fecha || '')
    ].join('|');
    mapa.set(clave, a);
  });
  if (!mapa.size) return;

  if (!monitorState.localKeys) {
    monitorState.localKeys = mapa;
    return;
  }
  const previo = monitorState.localKeys;
  // Carga masiva (sincronización completa): no generar decenas de avisos.
  if (mapa.size > previo.size + 6) {
    monitorState.localKeys = mapa;
    return;
  }

  let nuevos = 0;
  mapa.forEach((a, clave) => {
    if (nuevos < 6 && !previo.has(clave)) {
      nuevos++;
      monitorPushEvento({
        tipo: 'nueva', row: 0, origen: a.origen || '—', nombre: a.nombre || '—',
        destino: a.destino || '—', tema: a.temaNum || '', fecha: monitorNormalizarFecha(a.fecha || ''),
        hora: a.hora || '', mes: a.mes || '', fuente: 'app'
      });
    }
  });
  monitorState.localKeys = mapa;
  if (nuevos) monitorAvisar();
}

let _monitorLocalTimer = null;

function monitorStartLocalWatch() {
  if (_monitorLocalTimer) return;
  monitorVigilarLocales();
  _monitorLocalTimer = setInterval(monitorVigilarLocales, 2500);
}

function monitorStopLocalWatch() {
  if (_monitorLocalTimer) {
    clearInterval(_monitorLocalTimer);
    _monitorLocalTimer = null;
  }
}

// ── Puente con el resto de la app ─────────────────────────────────
Object.assign(window, {
  monitorState,
  monitorGuardarConfig,
  monitorToken,
  monitorAvisar,
  monitorHoraCorta,
  monitorFechaTs,
  monitorNormalizarFecha,
  monitorParseHoja,
  monitorPushEvento,
  monitorGetSheetMeta,
  monitorLeer,
  monitorStartPolling,
  monitorStopPolling,
  monitorSetIntervalMs,
  monitorToggleLive,
  monitorForzarLectura,
  monitorSetMesFiltro,
  monitorStartLocalWatch,
  monitorStopLocalWatch,
  monitorVigilarLocales
});

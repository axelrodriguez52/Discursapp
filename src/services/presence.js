/* ==========================================================================
   PRESENCIA DE USUARIOS
   • Capa local: BroadcastChannel + localStorage (todas las pestañas/ventanas
     del mismo navegador).
   • Capa compartida (opcional): hoja oculta "_MONITOR" del libro. Permite ver
     usuarios conectados desde otros dispositivos. Se activa a mano y solo
     escribe un latido pequeño cada 20 s.
   No interfiere con las hojas de congregación (se excluye por nombre).
   ========================================================================== */

const PRESENCE_NAME_KEY  = 'discursapp_monitor_user';
const PRESENCE_CLOUD_KEY = 'discursapp_presence_cloud';
const PRESENCE_TABS_KEY  = 'discursapp_presence_tabs';
const PRESENCE_CHANNEL   = 'discursapp_presence';
const PRESENCE_TTL       = 25000;   // pestaña viva si latió en los últimos 25 s
const PRESENCE_CLOUD_TTL = 70000;   // fila compartida válida durante 70 s
const PRESENCE_CLOUD_SHEET = '_MONITOR';

window.presenceState = {
  id: '',
  name: '',
  view: '',
  started: false,
  self: null,
  peers: [],
  cloud: {
    enabled: false,
    wanted: false,
    status: 'off',    // off | waiting | starting | ok | error
    error: '',
    busy: false,
    peers: [],
    lastBeat: 0,
    sheetId: null,
    timer: null
  }
};

// Identificador de la pestaña (persistente solo en la sesión)
(function initPresenceId() {
  try {
    let id = sessionStorage.getItem('discursapp_presence_id');
    if (!id) {
      id = 'p_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      sessionStorage.setItem('discursapp_presence_id', id);
    }
    presenceState.id = id;
  } catch (e) {
    presenceState.id = 'p_' + Math.random().toString(36).slice(2, 12);
  }
})();

function presenceNombreGuardado() {
  try {
    const n = localStorage.getItem(PRESENCE_NAME_KEY);
    if (n && n.trim()) return n.trim();
  } catch (e) { /* sin localStorage */ }
  return matrizCong ? ('Coordinador ' + matrizCong) : 'Coordinador';
}

function presenceSelf() {
  return {
    id: presenceState.id,
    name: (presenceState.name || presenceNombreGuardado()).slice(0, 40),
    cong: matrizCong || '',
    view: presenceState.view || '',
    ts: Date.now(),
    hidden: document.visibilityState === 'hidden'
  };
}

function presenceLeerMapa() {
  try {
    const raw = localStorage.getItem(PRESENCE_TABS_KEY);
    const obj = raw ? JSON.parse(raw) : {};
    return obj && typeof obj === 'object' ? obj : {};
  } catch (e) {
    return {};
  }
}

function presenceVistaActiva() {
  const el = document.getElementById('view-monitor');
  return !!el && el.classList.contains('active');
}

let _presenceCh = null;
let _presenceTimer = null;

function presenceStart() {
  if (presenceState.started) return;
  presenceState.started = true;
  presenceState.name = presenceNombreGuardado();

  try {
    if ('BroadcastChannel' in window) {
      _presenceCh = new BroadcastChannel(PRESENCE_CHANNEL);
      _presenceCh.onmessage = ev => presenceRecibir(ev.data);
    }
  } catch (e) {
    _presenceCh = null;
  }

  window.addEventListener('storage', ev => {
    if (ev.key === PRESENCE_TABS_KEY) presenceRecalcular();
  });
  document.addEventListener('visibilitychange', () => presenceBeat());

  try {
    presenceState.cloud.wanted = localStorage.getItem(PRESENCE_CLOUD_KEY) === '1';
  } catch (e) {
    presenceState.cloud.wanted = false;
  }

  presenceBeat();
  _presenceTimer = setInterval(() => {
    presenceBeat();
    presencePodar();
  }, 8000);
}

function presenceBeat() {
  const self = presenceSelf();
  presenceState.self = self;

  try {
    if (_presenceCh) _presenceCh.postMessage({ type: 'beat', ...self });
  } catch (e) { /* canal cerrado */ }

  try {
    const mapa = presenceLeerMapa();
    mapa[self.id] = self;
    const ahora = Date.now();
    Object.keys(mapa).forEach(k => {
      if (!mapa[k] || ahora - (mapa[k].ts || 0) > PRESENCE_TTL) delete mapa[k];
    });
    localStorage.setItem(PRESENCE_TABS_KEY, JSON.stringify(mapa));
  } catch (e) { /* almacenamiento lleno o bloqueado */ }

  presenceRecalcular();
}

function presencePodar() {
  const ahora = Date.now();
  presenceState.peers = (presenceState.peers || [])
    .filter(p => p && p.id !== presenceState.id && ahora - (p.ts || 0) <= PRESENCE_TTL);
}

function presenceRecibir(msg) {
  if (!msg || !msg.id || msg.id === presenceState.id) return;
  if (msg.type === 'hello') {
    presenceBeat();
    return;
  }
  const existente = presenceState.peers.find(p => p.id === msg.id);
  const peer = {
    id: msg.id,
    name: (msg.name || 'Usuario').slice(0, 40),
    cong: msg.cong || '',
    view: msg.view || '',
    ts: Date.now(),
    hidden: !!msg.hidden
  };
  if (existente) Object.assign(existente, peer);
  else presenceState.peers.push(peer);
  if (presenceVistaActiva() && typeof monitorRenderPresencia === 'function') monitorRenderPresencia();
}

function presenceRecalcular() {
  const ahora = Date.now();
  const mapa = presenceLeerMapa();
  Object.keys(mapa).forEach(id => {
    const p = mapa[id];
    if (!p || id === presenceState.id) return;
    if (ahora - (p.ts || 0) > PRESENCE_TTL) return;
    const existente = presenceState.peers.find(q => q.id === id);
    if (existente) {
      existente.name = p.name || existente.name;
      existente.cong = p.cong || '';
      existente.view = p.view || '';
      existente.ts = p.ts || existente.ts;
      existente.hidden = !!p.hidden;
    } else {
      presenceState.peers.push({
        id, name: p.name || 'Usuario', cong: p.cong || '',
        view: p.view || '', ts: p.ts || 0, hidden: !!p.hidden
      });
    }
  });
  presencePodar();
  if (presenceVistaActiva() && typeof monitorRenderPresencia === 'function') monitorRenderPresencia();
}

function presenceSetView(view) {
  presenceState.view = view || '';
  presenceBeat();
}

function presenceSetName(name) {
  const limpio = (name || '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!limpio) return false;
  presenceState.name = limpio;
  try { localStorage.setItem(PRESENCE_NAME_KEY, limpio); } catch (e) { /* noop */ }
  presenceBeat();
  return true;
}

// ── Capa compartida (hoja oculta _MONITOR) ────────────────────────
async function presenceCloudStart(interactive) {
  const c = presenceState.cloud;

  if (typeof gapi === 'undefined' || !gapi?.client?.sheets?.spreadsheets) {
    c.status = 'error';
    c.error = 'Google Sheets todavía no está disponible.';
    if (interactive) mostrarToast('⚠️ Espera a que Google termine de cargar.', 'error');
    if (typeof monitorRender === 'function') monitorRender();
    return;
  }

  const token = monitorToken();
  if (!token) {
    c.status = 'waiting';
    c.error = '';
    if (interactive) {
      mostrarToast('🔑 Conecta Google Sheets para compartir presencia.', 'error');
      if (typeof solicitarAccesoGoogle === 'function') solicitarAccesoGoogle();
    }
    if (typeof monitorRender === 'function') monitorRender();
    return;
  }

  if (!hasWriteToken) {
    c.status = 'waiting';
    if (interactive && typeof solicitarTokenEscritura === 'function') {
      mostrarToast('🔑 Solicitando permiso para compartir presencia…', 'success');
      solicitarTokenEscritura(() => presenceCloudStart(false));
    }
    if (typeof monitorRender === 'function') monitorRender();
    return;
  }

  c.status = 'starting';
  c.error = '';
  if (typeof monitorRender === 'function') monitorRender();

  try {
    const meta = await monitorGetSheetMeta(true);
    let hoja = meta.all.find(s => s.title === PRESENCE_CLOUD_SHEET);

    if (!hoja) {
      const resp = await retryGapiCall(() => gapi.client.sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        resource: {
          requests: [{
            addSheet: {
              properties: {
                title: PRESENCE_CLOUD_SHEET,
                hidden: true,
                gridProperties: { rowCount: 80, columnCount: 5 }
              }
            }
          }]
        }
      }));
      const props = resp?.result?.replies?.[0]?.addSheet?.properties || {};
      hoja = { title: PRESENCE_CLOUD_SHEET, id: props.sheetId, hidden: true };
      await retryGapiCall(() => gapi.client.sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${sanitizeSheetName(PRESENCE_CLOUD_SHEET)}'!A1:E1`,
        valueInputOption: 'RAW',
        resource: { values: [['id', 'nombre', 'congregacion', 'vista', 'ts']] }
      }));
      monitorState.metaLoaded = false;
    }

    c.sheetId = hoja.id;
    c.enabled = true;
    c.wanted = true;
    c.status = 'ok';
    c.error = '';
    try { localStorage.setItem(PRESENCE_CLOUD_KEY, '1'); } catch (e) { /* noop */ }

    await presenceCloudBeat();
    if (!c.timer) c.timer = setInterval(presenceCloudBeat, 20000);
    if (interactive) mostrarToast('🌐 Presencia compartida activada.', 'success');
  } catch (err) {
    c.status = 'error';
    c.error = err?.result?.error?.message || err?.message || 'No se pudo activar';
    c.enabled = false;
    console.warn('presenceCloudStart:', err);
    if (interactive) mostrarToast('❌ No se pudo activar la presencia compartida.', 'error');
  }

  if (typeof monitorRender === 'function') monitorRender();
}

async function presenceCloudBeat() {
  const c = presenceState.cloud;
  if (!c.enabled || c.busy) return;
  c.busy = true;

  try {
    const rango = `'${sanitizeSheetName(PRESENCE_CLOUD_SHEET)}'!A2:E80`;
    const resp = await retryGapiCall(() => gapi.client.sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: rango,
      valueRenderOption: 'UNFORMATTED_VALUE'
    }));

    const filas = resp?.result?.values || [];
    const ahora = Date.now();
    const peers = [];
    let slot = 0;

    filas.forEach((fila, idx) => {
      const id = String(fila?.[0] || '').trim();
      const ts = Number(fila?.[4] || 0);
      if (id === presenceState.id) {
        slot = idx + 2;
        return;
      }
      if (id && String(fila?.[1] || '').trim() && ts && ahora - ts < PRESENCE_CLOUD_TTL) {
        peers.push({
          id,
          name: String(fila[1]).slice(0, 40),
          cong: String(fila[2] || ''),
          view: String(fila[3] || ''),
          ts,
          cloud: true
        });
      }
    });

    // Elegir fila: la propia, una libre o una caducada
    if (!slot) {
      const total = Math.max(filas.length, 1);
      for (let idx = 0; idx < total && !slot; idx++) {
        const fila = filas[idx] || [];
        const id = String(fila[0] || '').trim();
        const ts = Number(fila[4] || 0);
        if (!id || !ts || ahora - ts > PRESENCE_CLOUD_TTL) slot = idx + 2;
      }
    }
    if (!slot) slot = 2 + Math.floor(Math.random() * 70);

    const self = presenceSelf();
    await retryGapiCall(() => gapi.client.sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${sanitizeSheetName(PRESENCE_CLOUD_SHEET)}'!A${slot}:E${slot}`,
      valueInputOption: 'RAW',
      resource: {
        values: [[presenceState.id, self.name, self.cong, self.view, String(Date.now())]]
      }
    }));

    c.peers = peers;
    c.lastBeat = Date.now();
    c.status = 'ok';
    c.error = '';
  } catch (err) {
    c.status = 'error';
    c.error = err?.result?.error?.message || err?.message || 'Error al compartir presencia';
  } finally {
    c.busy = false;
    if (presenceVistaActiva() && typeof monitorRenderPresencia === 'function') monitorRenderPresencia();
  }
}

function presenceCloudStop() {
  const c = presenceState.cloud;
  c.enabled = false;
  c.wanted = false;
  c.status = 'off';
  c.error = '';
  c.peers = [];
  if (c.timer) {
    clearInterval(c.timer);
    c.timer = null;
  }
  try { localStorage.setItem(PRESENCE_CLOUD_KEY, '0'); } catch (e) { /* noop */ }
  mostrarToast('Presencia compartida desactivada.', 'success');
  if (typeof monitorRender === 'function') monitorRender();
}

function presenceCloudToggle() {
  if (presenceState.cloud.enabled || presenceState.cloud.status === 'starting') {
    presenceCloudStop();
  } else {
    presenceCloudStart(true);
  }
}

// Al entrar al Monitor: si estaba activada, reintentar sin molestar.
function presenceCloudAutoStart() {
  const c = presenceState.cloud;
  if (!c.wanted || c.enabled || c.status === 'starting') return;
  if (!monitorToken()) return;
  presenceCloudStart(false);
}

// ── Puente con el resto de la app ─────────────────────────────────
Object.assign(window, {
  presenceState,
  presenceStart,
  presenceBeat,
  presenceRecalcular,
  presenceSetView,
  presenceSetName,
  presenceNombreGuardado,
  presenceCloudStart,
  presenceCloudBeat,
  presenceCloudStop,
  presenceCloudToggle,
  presenceCloudAutoStart
});

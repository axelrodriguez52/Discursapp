/* ==========================================================================
   VISTA MONITOR — render del panel en tiempo real
   Depende de monitorState (services/realtime.js) y presenceState
   (services/presence.js). No modifica datos de la app.
   ========================================================================== */

let _monitorGrafoBound = false;
let _monitorPan = null;

function monitorEstaActivo() {
  const el = document.getElementById('view-monitor');
  return !!el && el.classList.contains('active');
}

function monitorHace(ts) {
  if (!ts) return '—';
  const s = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (s < 5) return 'ahora';
  if (s < 60) return 'hace ' + s + ' s';
  const m = Math.floor(s / 60);
  if (m < 60) return 'hace ' + m + ' min';
  const h = Math.floor(m / 60);
  if (h < 24) return 'hace ' + h + ' h';
  try {
    return new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' });
  } catch (e) {
    return '—';
  }
}

function monitorIniciales(nombre) {
  return (nombre || '?').toString().trim().split(/\s+/).slice(0, 2)
    .map(x => x.charAt(0)).join('').toUpperCase() || '?';
}

// Color estable por congregación (mismo nombre → mismo color)
function monitorColor(nombre) {
  let h = 0;
  const s = (nombre || '').toString();
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return `hsl(${h} 68% 55%)`;
}

// ── Entrada / salida de la vista ──────────────────────────────────
function monitorOnEnter() {
  if (typeof monitorStartLocalWatch === 'function') monitorStartLocalWatch();
  monitorBindGrafo();
  if (monitorState.live) monitorStartPolling(true);
  if (typeof presenceCloudAutoStart === 'function') presenceCloudAutoStart();
  monitorRender();
}

function monitorOnLeave() {
  if (typeof monitorStopPolling === 'function') monitorStopPolling();
}

// ── Estado de la barra superior ───────────────────────────────────
function monitorRenderEstado() {
  const dot = document.getElementById('monitor-status-dot');
  const txt = document.getElementById('monitor-status-text');
  const last = document.getElementById('monitor-last-sync');
  const btn = document.getElementById('monitor-live-btn');
  if (!txt) return;

  let estado = 'off';
  let texto = 'Esperando conexión con Google Sheets…';

  if (!monitorState.live) {
    estado = 'pausa';
    texto = 'En pausa · pulsa «En vivo» para reanudar';
  } else if (monitorState.polling) {
    estado = 'sync';
    texto = 'Leyendo la hoja de cálculo…';
  } else if (monitorState.error) {
    estado = 'error';
    texto = monitorState.error;
  } else if (monitorState.connected) {
    estado = 'ok';
    texto = `En vivo · ${monitorState.sheets.length} hojas · ${monitorState.assignments.length} asignaciones`;
  }

  if (dot) dot.className = 'monitor-dot ' + estado;
  txt.textContent = texto;
  txt.title = monitorState.error || texto;
  if (last) {
    last.textContent = monitorState.lastOk
      ? 'Última lectura: ' + monitorHoraCorta(monitorState.lastOk)
      : (monitorState.lastTry ? 'Intentando leer…' : 'Sin lecturas todavía');
  }
  if (btn) {
    btn.textContent = monitorState.live ? '● En vivo' : '⏸ En pausa';
    btn.classList.toggle('is-live', monitorState.live);
    btn.setAttribute('aria-pressed', monitorState.live ? 'true' : 'false');
  }
}

// ── Usuarios conectados ───────────────────────────────────────────
function monitorTarjetaUsuario(u, etiqueta, tipo) {
  const yo = tipo === 'self';
  const oculto = u.hidden && !yo;
  return `<div class="monitor-user ${yo ? 'is-self' : ''} ${oculto ? 'is-hidden-tab' : ''}">
    <div class="monitor-avatar" style="background:${yo ? 'var(--accent-grad)' : monitorColor(u.name)}">
      ${escHtml(monitorIniciales(u.name))}
      <span class="monitor-user-dot ${tipo === 'cloud' ? 'cloud' : (oculto ? 'idle' : '')}"></span>
    </div>
    <div class="monitor-user-info">
      <div class="monitor-user-name">${escHtml(u.name || 'Usuario')}${yo ? ' <span class="monitor-user-you">tú</span>' : ''}</div>
      <div class="monitor-user-meta">${escHtml(u.cong || 'Sin congregación')} · ${escHtml(etiqueta)}</div>
    </div>
    <div class="monitor-user-time">${monitorHace(u.ts || Date.now())}</div>
  </div>`;
}

function monitorRenderUsuarios() {
  const box = document.getElementById('monitor-users');
  if (!box) return;

  const self = (typeof presenceSelf === 'function' ? presenceSelf() : null) || presenceState.self;
  const peers = (presenceState.peers || []).filter(p => p.id !== self?.id);
  const nube = (presenceState.cloud.peers || []).filter(p => p.id !== self?.id);

  let html = '';
  if (self) html += monitorTarjetaUsuario(self, 'este dispositivo', 'self');
  peers.forEach(p => { html += monitorTarjetaUsuario(p, 'otra pestaña', 'tab'); });
  nube.forEach(p => { html += monitorTarjetaUsuario(p, 'otro dispositivo', 'cloud'); });

  if (!peers.length && !nube.length) {
    html += `<div class="monitor-empty monitor-empty--slim">
      Nadie más conectado en este momento.<br>
      <span class="monitor-muted">Activa la presencia compartida para ver otros dispositivos.</span>
    </div>`;
  }
  box.innerHTML = html;

  const count = document.getElementById('monitor-users-count');
  if (count) count.textContent = String(1 + peers.length + nube.length);

  // Nombre editable (no pisar mientras se escribe)
  const inp = document.getElementById('monitor-user-name');
  if (inp && document.activeElement !== inp) {
    inp.value = presenceState.name || (typeof presenceNombreGuardado === 'function' ? presenceNombreGuardado() : '');
  }
}

function monitorGuardarNombre() {
  const inp = document.getElementById('monitor-user-name');
  if (!inp) return;
  if (presenceSetName(inp.value)) {
    mostrarToast('✓ Nombre actualizado.', 'success');
    monitorRender();
  } else {
    mostrarToast('⚠️ Escribe un nombre válido.', 'error');
  }
}

function monitorRenderNube() {
  const txt = document.getElementById('monitor-cloud-text');
  const btn = document.getElementById('monitor-cloud-btn');
  if (!txt || !btn) return;

  const c = presenceState.cloud;
  let texto = 'Inactiva · solo se ven las pestañas de este navegador.';
  let label = '🌐 Activar';

  if (c.enabled) {
    const n = (c.peers || []).length;
    texto = 'Activa' + (n ? ` · ${n} usuario(s) en otros dispositivos` : ' · sin otros dispositivos todavía');
    label = 'Desactivar';
    if (c.status === 'error') {
      texto = 'Con error: ' + (c.error || 'sin conexión');
    }
  } else if (c.status === 'starting') {
    texto = 'Preparando la hoja _MONITOR…';
    label = '…';
  } else if (c.status === 'waiting') {
    texto = 'Conecta Google Sheets para compartir presencia.';
  } else if (c.status === 'error') {
    texto = 'Error: ' + (c.error || 'no se pudo activar');
  }

  txt.textContent = texto;
  txt.title = texto;
  btn.textContent = label;
  btn.classList.toggle('is-on', c.enabled);
  btn.disabled = c.status === 'starting';
}

// ── Actividad por congregación ────────────────────────────────────
function monitorRenderActividad() {
  const box = document.getElementById('monitor-cong-activity');
  if (!box) return;

  const ahora = Date.now();
  const mapa = {};
  monitorState.events.forEach(ev => {
    if (ahora - ev.ts > 30 * 60000) return;
    const k = ev.origen || '—';
    if (!mapa[k]) mapa[k] = { cong: k, count: 0, last: 0, nueva: 0 };
    mapa[k].count++;
    mapa[k].last = Math.max(mapa[k].last, ev.ts);
    if (ev.tipo === 'nueva') mapa[k].nueva++;
  });

  const lista = Object.values(mapa).sort((a, b) => b.last - a.last).slice(0, 8);
  if (!lista.length) {
    box.innerHTML = `<div class="monitor-empty monitor-empty--slim">
      Sin movimientos en los últimos 30 minutos.<br>
      <span class="monitor-muted">Los cambios de la hoja aparecerán aquí.</span>
    </div>`;
    return;
  }

  const max = Math.max.apply(null, lista.map(x => x.count)) || 1;
  box.innerHTML = lista.map(x => `
    <div class="monitor-activity-row" title="${escHtml(x.cong)} · ${x.count} cambio(s) · último ${monitorHace(x.last)}">
      <div class="monitor-activity-top">
        <span class="monitor-activity-cong">${escHtml(x.cong)}</span>
        <span class="monitor-activity-count">${x.count}</span>
      </div>
      <div class="monitor-activity-bar"><span style="width:${Math.max(8, Math.round((x.count / max) * 100))}%;background:${monitorColor(x.cong)}"></span></div>
      <div class="monitor-activity-time">${monitorHace(x.last)}${x.nueva ? ` · ${x.nueva} nueva(s)` : ''}</div>
    </div>`).join('');
}

// ── Resumen ───────────────────────────────────────────────────────
function monitorRenderResumen() {
  const box = document.getElementById('monitor-summary');
  if (!box) return;

  const asigs = monitorState.assignments || [];
  const pares = new Set();
  const destinos = {};
  const congs = new Set();
  asigs.forEach(a => {
    if (!a || !a.origen || !a.destino) return;
    pares.add(a.origen + ' → ' + a.destino);
    congs.add(a.origen);
    congs.add(a.destino);
    destinos[a.destino] = (destinos[a.destino] || 0) + 1;
  });
  const ahora = Date.now();
  const recientes = monitorState.events.filter(e => ahora - e.ts < 30 * 60000).length;
  const top = Object.entries(destinos).sort((a, b) => b[1] - a[1])[0];

  const item = (valor, etiqueta, tono) => `
    <div class="monitor-stat ${tono || ''}">
      <div class="monitor-stat-value">${escHtml(String(valor))}</div>
      <div class="monitor-stat-label">${escHtml(etiqueta)}</div>
    </div>`;

  box.innerHTML = `
    <div class="monitor-stats">
      ${item(asigs.length, 'Asignaciones')}
      ${item(pares.size, 'Conexiones')}
      ${item(congs.size, 'Congregaciones')}
      ${item(recientes, 'Cambios 30 min')}
    </div>
    <div class="monitor-summary-line">
      <span class="monitor-summary-key">Destino más solicitado</span>
      <span class="monitor-summary-val">${top ? escHtml(top[0]) + ' · ' + top[1] : '—'}</span>
    </div>
    <div class="monitor-summary-line">
      <span class="monitor-summary-key">Fuente</span>
      <span class="monitor-summary-val">Google Sheets + app</span>
    </div>`;
}

// ── Feed de selecciones ───────────────────────────────────────────
function monitorRenderFeed() {
  const box = document.getElementById('monitor-feed');
  const count = document.getElementById('monitor-feed-count');
  if (!box) return;

  if (count) count.textContent = String(monitorState.events.length);

  if (!monitorState.events.length) {
    box.innerHTML = `<div class="monitor-empty">
      Aún no hay selecciones nuevas.<br>
      <span class="monitor-muted">Cuando alguien registre o cambie una asignación en la hoja, aparecerá aquí.</span>
    </div>`;
    return;
  }

  const desplazamiento = box.scrollTop;
  box.innerHTML = monitorState.events.map(ev => {
    const tones = { nueva: 'nueva', cambio: 'cambio', liberada: 'liberada' };
    const tone = tones[ev.tipo] || 'cambio';
    const tags = { nueva: 'Nueva', cambio: 'Cambio', liberada: 'Liberada' };
    const titulo = ev.tipo === 'liberada'
      ? `<b>${escHtml(ev.nombre)}</b> liberó <b>${escHtml(ev.origen)}</b>`
      : `<b>${escHtml(ev.nombre)}</b> <span class="monitor-event-arrow">→</span> <b>${escHtml(ev.destino)}</b>`;
    const meta = [
      ev.tema ? '#' + escHtml(ev.tema) : '',
      ev.fecha ? escHtml(monitorNormalizarFecha(ev.fecha)) : '',
      'desde ' + escHtml(ev.origen),
      ev.fuente === 'app' ? 'desde la app' : 'en la hoja'
    ].filter(Boolean).join(' · ');
    const extra = ev.tipo === 'cambio' && ev.anterior
      ? `<div class="monitor-event-before">antes: ${escHtml(ev.anterior)}</div>`
      : '';
    return `<div class="monitor-event tipo-${tone}">
      <span class="monitor-event-dot"></span>
      <div class="monitor-event-body">
        <div class="monitor-event-head">
          <span class="monitor-event-title">${titulo}</span>
          <span class="monitor-event-tag tag-${tone}">${tags[tone]}</span>
          <span class="monitor-event-time">${monitorHace(ev.ts)}</span>
        </div>
        <div class="monitor-event-meta">${meta}</div>
        ${extra}
      </div>
    </div>`;
  }).join('');
  box.scrollTop = desplazamiento;
}

function monitorLimpiarFeed() {
  monitorState.events = [];
  monitorRenderFeed();
  if (typeof monitorRenderActividad === 'function') monitorRenderActividad();
}

// ── Grafo de conexiones ───────────────────────────────────────────
function monitorAsignacionesGrafo() {
  const mesFiltro = monitorState.mesFiltro || '';

  const propias = (monitorState.assignments || [])
    .filter(a => a && a.origen && a.destino)
    .filter(a => !mesFiltro || (a.mes || '').toLowerCase() === mesFiltro.toLowerCase())
    .map(a => ({
      origen: String(a.origen), destino: String(a.destino),
      nombre: a.nombre || '', tema: a.tema || '', fecha: a.fecha || a.fechaStr || '', mes: a.mes || ''
    }));
  if (propias.length) return propias;

  // Respaldo: lo que la app ya tenga cargado
  return (typeof allAssignments !== 'undefined' && Array.isArray(allAssignments) ? allAssignments : [])
    .filter(a => a && a.origen && a.destino)
    .filter(a => !mesFiltro || (a.mes || '').toLowerCase() === mesFiltro.toLowerCase())
    .map(a => ({
      origen: String(a.origen), destino: String(a.destino),
      nombre: a.nombre || '', tema: a.temaNum || '', fecha: monitorNormalizarFecha(a.fecha), mes: a.mes || ''
    }));
}

function monitorRenderGrafo() {
  const layer = document.getElementById('monitor-graph-layer');
  const empty = document.getElementById('monitor-graph-empty');
  if (!layer) return;

  const asigs = monitorAsignacionesGrafo();
  const congsSet = new Set();
  (monitorState.sheets || []).forEach(s => congsSet.add(s.title));
  asigs.forEach(a => { congsSet.add(a.origen); congsSet.add(a.destino); });

  if (!congsSet.size) {
    layer.innerHTML = '';
    if (empty) empty.style.display = 'flex';
    monitorRenderDetalleNodo();
    return;
  }
  if (empty) empty.style.display = 'none';

  const congs = Array.from(congsSet).sort((a, b) => a.localeCompare(b, 'es'));
  const ahora = Date.now();
  const esActiva = c => (monitorState.activity[c] || 0) > ahora - 10 * 60000;
  const sel = monitorState.selected || '';

  // Grados
  const grado = {};
  congs.forEach(c => { grado[c] = { out: 0, in: 0 }; });
  asigs.forEach(a => {
    if (grado[a.origen]) grado[a.origen].out++;
    if (grado[a.destino]) grado[a.destino].in++;
  });

  // Posiciones en círculo
  const W = 1040, H = 680, cx = W / 2, cy = H / 2;
  const N = congs.length;
  const R = N <= 1 ? 0 : Math.min(W, H) / 2 - (N > 16 ? 70 : 96);
  const pos = {};
  if (N === 1) {
    pos[congs[0]] = { x: cx, y: cy };
  } else {
    congs.forEach((c, i) => {
      const ang = -Math.PI / 2 + i * (2 * Math.PI / N);
      pos[c] = { x: cx + Math.cos(ang) * R, y: cy + Math.sin(ang) * R };
    });
  }

  // Agrupar hilos origen → destino
  const grupos = new Map();
  asigs.forEach(a => {
    if (!pos[a.origen] || !pos[a.destino] || a.origen === a.destino) return;
    const k = a.origen + '\u0000' + a.destino;
    if (!grupos.has(k)) grupos.set(k, { origen: a.origen, destino: a.destino, items: [] });
    grupos.get(k).items.push(a);
  });

  // Vecinos del nodo seleccionado (para atenuar el resto)
  const vecinos = new Set();
  if (sel) {
    grupos.forEach(g => {
      if (g.origen === sel) vecinos.add(g.destino);
      if (g.destino === sel) vecinos.add(g.origen);
    });
  }

  // Novedades desde el último dibujo: se animan al aparecer
  const clavesAristas = new Set(grupos.keys());
  const aristasPrevias = monitorState.graphEdges;
  const nuevasAristas = aristasPrevias
    ? new Set(Array.from(clavesAristas).filter(k => !aristasPrevias.has(k)))
    : new Set();
  const congsPrevias = monitorState.graphCongs;
  const nuevasCongs = congsPrevias ? new Set(congs.filter(c => !congsPrevias.has(c))) : new Set();

  const recientes = monitorState.events.filter(e => ahora - e.ts < 30000);
  const esReciente = (o, d) => recientes.some(e => e.origen === o && e.destino === d && e.tipo !== 'liberada');

  let svg = '';

  // Fondo: anillos concéntricos
  if (R > 0) {
    svg += '<g class="monitor-grid-lines" aria-hidden="true">';
    [1, 2, 3].forEach(i => {
      svg += `<circle cx="${cx}" cy="${cy}" r="${(R * i / 3).toFixed(1)}" />`;
    });
    svg += `<line x1="${cx}" y1="${(cy - R).toFixed(1)}" x2="${cx}" y2="${(cy + R).toFixed(1)}" />`;
    svg += `<line x1="${(cx - R).toFixed(1)}" y1="${cy}" x2="${(cx + R).toFixed(1)}" y2="${cy}" />`;
    svg += '</g>';
  }

  // Hilos
  svg += '<g class="monitor-edges">';
  grupos.forEach((g, k) => {
    const p1 = pos[g.origen], p2 = pos[g.destino];
    const dx = p2.x - p1.x, dy = p2.y - p1.y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const r1 = 24 + Math.min(10, Math.log2(grado[g.origen].out + 1) * 4);
    const r2 = 24 + Math.min(10, Math.log2(grado[g.destino].in + 1) * 4);

    const x1 = p1.x + ux * (r1 + 2), y1 = p1.y + uy * (r1 + 2);
    const x2 = p2.x - ux * (r2 + 9), y2 = p2.y - uy * (r2 + 9);
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const curv = 22 + Math.min(46, g.items.length * 6);
    const cxp = mx + (-uy) * curv, cyp = my + ux * curv;
    const d = `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${cxp.toFixed(1)} ${cyp.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;

    // Punta de flecha orientada al destino
    const ang = Math.atan2(y2 - cyp, x2 - cxp);
    const ax = x2 - Math.cos(ang) * 8, ay = y2 - Math.sin(ang) * 8;
    const a1x = ax + Math.cos(ang + 2.5) * 7, a1y = ay + Math.sin(ang + 2.5) * 7;
    const a2x = ax + Math.cos(ang - 2.5) * 7, a2y = ay + Math.sin(ang - 2.5) * 7;

    const color = monitorColor(g.origen);
    const grosor = Math.min(6, 1.6 + Math.log2(g.items.length + 1) * 1.7);
    const atenuado = sel && sel !== g.origen && sel !== g.destino;
    const caliente = esReciente(g.origen, g.destino);
    const esNueva = nuevasAristas.has(k);

    svg += `<g class="monitor-edge-group ${atenuado ? 'is-dim' : ''}">
      <path class="monitor-edge ${caliente && !esNueva ? 'is-hot' : ''} ${esNueva ? 'is-new' : ''}"
        d="${d}" stroke="${color}" stroke-width="${grosor.toFixed(2)}" data-hot="${caliente ? '1' : '0'}" />
      <path class="monitor-edge-hit" d="${d}" />
      <polygon class="monitor-arrow" points="${x2.toFixed(1)},${y2.toFixed(1)} ${a1x.toFixed(1)},${a1y.toFixed(1)} ${a2x.toFixed(1)},${a2y.toFixed(1)}" fill="${color}" />
      ${caliente ? `<circle class="monitor-edge-pulse" r="2.4" fill="${color}">
        <animateMotion dur="${(2 + (g.items.length % 3) * 0.35).toFixed(1)}s" repeatCount="indefinite" path="${d}" />
      </circle>` : ''}
      <title>${escHtml(g.origen)} → ${escHtml(g.destino)} · ${g.items.length} asignación(es)</title>
    </g>`;
  });
  svg += '</g>';

  // Nodos
  const radios = {};
  const totales = congs.map(c => (grado[c] || { out: 0, in: 0 }).out + (grado[c] || { out: 0, in: 0 }).in);
  const maxTotal = Math.max(...totales, 1);
  const MIN_R = 16;
  const MAX_R = 38;
  svg += '<g class="monitor-nodes">';
  congs.forEach(c => {
    const p = pos[c];
    const gr = grado[c] || { out: 0, in: 0 };
    const total = gr.out + gr.in;
    const radio = MIN_R + (MAX_R - MIN_R) * (total / maxTotal);
    radios[c] = radio;
    const activa = esActiva(c);
    const esSel = sel === c;
    const atenuado = sel && !esSel && !vecinos.has(c);
    const color = monitorColor(c);
    const etiqueta = c.length > 17 ? c.slice(0, 16) + '…' : c;

    svg += `<g class="monitor-node ${activa ? 'is-active' : ''} ${esSel ? 'is-selected' : ''} ${atenuado ? 'is-dim' : ''} ${nuevasCongs.has(c) ? 'is-new-node' : ''}"
      data-cong="${escHtml(c)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" style="color:${color}">
      ${activa ? `<circle class="monitor-node-halo" r="${(radio + 9).toFixed(1)}" fill="none" stroke="${color}" />` : ''}
      <circle class="monitor-node-bg" r="${radio.toFixed(1)}" fill="${color}" fill-opacity="0.16" stroke="${color}" stroke-width="2" />
      <text class="monitor-node-initials" text-anchor="middle" dy="4.5" font-size="${Math.max(11, radio * 0.5).toFixed(1)}" fill="${color}">${escHtml(monitorIniciales(c))}</text>
      <text class="monitor-node-label" text-anchor="middle" y="${(radio + 15).toFixed(1)}" font-size="11">${escHtml(etiqueta)}</text>
      ${gr.out ? `<text class="monitor-node-badge" text-anchor="middle" x="${(radio * 0.62).toFixed(1)}" y="${(-radio * 0.38).toFixed(1)}" font-size="10">${gr.out}</text>` : ''}
      <title>${escHtml(c)} · ${gr.out} salida(s) · ${gr.in} entrada(s)</title>
    </g>`;
  });
  svg += '</g>';

  layer.innerHTML = svg;
  monitorState.pos = pos;
  monitorState.radios = radios;
  monitorState.graphEdges = clavesAristas;
  monitorState.graphCongs = new Set(congs);

  // Dibuja sobre la marcha las conexiones que acaban de aparecer
  layer.querySelectorAll('.monitor-edge.is-new').forEach(p => {
    let largo = 0;
    try { largo = p.getTotalLength(); } catch (e) { largo = 0; }
    if (!largo) return;
    p.style.strokeDasharray = String(largo);
    p.style.strokeDashoffset = String(largo);
    requestAnimationFrame(() => {
      p.style.transition = 'stroke-dashoffset 0.9s ease-out';
      p.style.strokeDashoffset = '0';
    });
    setTimeout(() => {
      p.classList.remove('is-new');
      p.style.strokeDasharray = '';
      p.style.strokeDashoffset = '';
      p.style.transition = '';
      if (p.getAttribute('data-hot') === '1') p.classList.add('is-hot');
    }, 1250);
  });

  monitorAplicarZoom();
  monitorRenderDetalleNodo();
}

function monitorRolOrador(nombre) {
  try {
    if (typeof globalSpeakers !== 'undefined' && Array.isArray(globalSpeakers)) {
      const n = normalizeStr(nombre || '');
      const o = globalSpeakers.find(s => normalizeStr(s.nombre) === n);
      if (o && o.rol) return o.rol;
    }
  } catch (e) { /* sin datos de la app */ }
  return '';
}

// "domingo, 15 de marzo de 2026" → "15 de marzo de 2026"
function monitorFechaCorta(fecha) {
  const f = monitorNormalizarFecha(fecha || '');
  return f.replace(/^[^,]+,\s*/, '');
}

// Resalta/quita resaltado de una arista origen→destino
function monitorResaltarArista(origen, destino, resaltar) {
  const layer = document.getElementById('monitor-graph-layer');
  if (!layer) return;
  const grupos = layer.querySelectorAll('.monitor-edge-group');
  grupos.forEach(g => {
    const title = g.querySelector('title');
    if (!title) return;
    const txt = title.textContent;
    const match = txt.match(/^(.+?)\s*→\s*(.+?)\s*·/);
    if (match && match[1] === origen && match[2] === destino) {
      const edge = g.querySelector('.monitor-edge');
      if (edge) {
        if (resaltar) edge.classList.add('is-hover-highlight');
        else edge.classList.remove('is-hover-highlight');
      }
      const arrow = g.querySelector('.monitor-arrow');
      if (arrow) {
        if (resaltar) arrow.classList.add('is-hover-highlight');
        else arrow.classList.remove('is-hover-highlight');
      }
    }
  });
}

// Tarjeta que se abre junto a la congregación seleccionada
function monitorRenderDetalleNodo() {
  const pop = document.getElementById('monitor-node-pop');
  const legacy = document.getElementById('monitor-node-detail');
  if (legacy) {
    legacy.style.display = 'none';
    legacy.innerHTML = '';
  }
  if (!pop) return;

  const sel = monitorState.selected;
  if (!sel || !monitorState.pos || !monitorState.pos[sel]) {
    pop.style.display = 'none';
    pop.innerHTML = '';
    return;
  }

  const asigs = monitorAsignacionesGrafo().filter(a => a.origen === sel || a.destino === sel);
  const salen = asigs.filter(a => a.origen === sel);
  const entran = asigs.filter(a => a.destino === sel);

  const fila = (a, salida) => {
    const otro = salida ? a.destino : a.origen;
    const rol = monitorRolOrador(a.nombre);
    const meta = [
      otro,
      a.tema ? '#' + a.tema : '',
      monitorFechaCorta(a.fecha),
      a.hora || ''
    ].filter(Boolean).join(' · ');
    const origen = salida ? sel : otro;
    const destino = salida ? otro : sel;
    // Usamos data-atributos para identificar la arista al hacer hover
    const dataAttr = `data-arista-origen="${escHtml(origen)}" data-arista-destino="${escHtml(destino)}"`;
    return `<div class="monitor-pop-item" ${dataAttr}>
      <span class="monitor-pop-dir ${salida ? 'out' : 'in'}">${salida ? '→' : '←'}</span>
      <div class="monitor-pop-info">
        <div class="monitor-pop-name" ${dataAttr}>${escHtml(a.nombre || '—')}${rol ? `<span class="monitor-pop-role">${escHtml(rol)}</span>` : ''}</div>
        <div class="monitor-pop-meta">${escHtml(meta)}</div>
      </div>
    </div>`;
  };

  pop.innerHTML = `
    <div class="monitor-pop-head">
      <span class="monitor-pop-chip" style="background:${monitorColor(sel)}">${escHtml(monitorIniciales(sel))}</span>
      <div class="monitor-pop-titles">
        <div class="monitor-pop-title">${escHtml(sel)}</div>
        <div class="monitor-pop-sub">${salen.length} salida(s) · ${entran.length} entrada(s)</div>
      </div>
      <button class="monitor-icon-btn monitor-pop-close" onclick="monitorSeleccionarNodo('')" title="Cerrar">✕</button>
    </div>
    <div class="monitor-pop-body">
      ${salen.length ? `<div class="monitor-pop-sec">
        <div class="monitor-pop-sec-title">Discursantes que salen <span>${salen.length}</span></div>
        ${salen.map(a => fila(a, true)).join('')}
      </div>` : ''}
      ${entran.length ? `<div class="monitor-pop-sec">
        <div class="monitor-pop-sec-title">Discursantes que reciben <span>${entran.length}</span></div>
        ${entran.map(a => fila(a, false)).join('')}
      </div>` : ''}
      ${!asigs.length ? '<div class="monitor-empty monitor-empty--slim">Todavía no hay discursantes asignados.</div>' : ''}
    </div>`;

  // Añadir listeners de hover a los nombres de discursantes
  pop.querySelectorAll('.monitor-pop-name').forEach(el => {
    el.addEventListener('mouseenter', () => {
      const origen = el.getAttribute('data-arista-origen');
      const destino = el.getAttribute('data-arista-destino');
      if (origen && destino) monitorResaltarArista(origen, destino, true);
    });
    el.addEventListener('mouseleave', () => {
      const origen = el.getAttribute('data-arista-origen');
      const destino = el.getAttribute('data-arista-destino');
      if (origen && destino) monitorResaltarArista(origen, destino, false);
    });
  });

  pop.style.display = 'flex';
}

function monitorToggleFullscreen() {
  const card = document.getElementById('monitor-graph-card');
  if (!card) return;

  if (document.fullscreenElement) {
    if (document.exitFullscreen) document.exitFullscreen();
    return;
  }

  const pedir = card.requestFullscreen || card.webkitRequestFullscreen;
  if (!pedir) {
    mostrarToast('⚠️ Este navegador no permite pantalla completa.', 'error');
    return;
  }
  try {
    const r = pedir.call(card);
    if (r && typeof r.catch === 'function') r.catch(() => {});
  } catch (e) { /* sin permiso */ }
}

function monitorSeleccionarNodo(cong) {
  monitorState.selected = monitorState.selected === cong ? '' : (cong || '');
  monitorRenderGrafo();
}

// ── Zoom / paneo del grafo ────────────────────────────────────────
function monitorAplicarZoom() {
  const layer = document.getElementById('monitor-graph-layer');
  if (!layer) return;
  const z = monitorState.zoom || { k: 1, x: 0, y: 0 };
  layer.setAttribute('transform', `translate(${z.x.toFixed(2)} ${z.y.toFixed(2)}) scale(${z.k.toFixed(3)})`);
}

function monitorZoomGrafo(factor, evt) {
  const svg = document.getElementById('monitor-graph');
  if (!svg) return;
  const z = monitorState.zoom || (monitorState.zoom = { k: 1, x: 0, y: 0 });
  const nk = Math.max(0.55, Math.min(2.6, z.k * factor));
  if (nk === z.k) return;

  if (evt) {
    const ctm = svg.getScreenCTM();
    if (ctm) {
      const punto = svg.createSVGPoint();
      punto.x = evt.clientX;
      punto.y = evt.clientY;
      const local = punto.matrixTransform(ctm.inverse());
      z.x = local.x - (local.x - z.x) * (nk / z.k);
      z.y = local.y - (local.y - z.y) * (nk / z.k);
    }
  }
  z.k = nk;
  monitorAplicarZoom();
}

function monitorResetZoom() {
  monitorState.zoom = { k: 1, x: 0, y: 0 };
  monitorAplicarZoom();
}

function monitorBindGrafo() {
  if (_monitorGrafoBound) return;
  const svg = document.getElementById('monitor-graph');
  if (!svg) return;
  _monitorGrafoBound = true;

  svg.addEventListener('click', e => {
    const nodo = e.target.closest('[data-cong]');
    if (nodo) {
      monitorSeleccionarNodo(nodo.getAttribute('data-cong'));
      return;
    }
    monitorSeleccionarNodo('');
  });

  document.addEventListener('fullscreenchange', () => {
    const btn = document.getElementById('monitor-full-btn');
    if (btn) btn.textContent = document.fullscreenElement ? '⤢' : '⛶';
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && monitorEstaActivo() && monitorState.selected && !document.fullscreenElement) {
      monitorSeleccionarNodo('');
    }
  });

  svg.addEventListener('wheel', e => {
    if (!e.target.closest('#monitor-graph')) return;
    e.preventDefault();
    monitorZoomGrafo(e.deltaY > 0 ? 0.9 : 1.1, e);
  }, { passive: false });

  svg.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return; // en móvil se permite el scroll vertical
    if (e.target.closest('.monitor-node')) return;
    const ctm = svg.getScreenCTM();
    if (!ctm || !ctm.a) return;
    const paso = 1 / ctm.a;
    _monitorPan = {
      x: e.clientX, y: e.clientY,
      ox: monitorState.zoom.x, oy: monitorState.zoom.y,
      sx: paso, sy: paso
    };
    svg.classList.add('is-panning');
  });

  svg.addEventListener('pointermove', e => {
    if (!_monitorPan) return;
    monitorState.zoom.x = _monitorPan.ox + (e.clientX - _monitorPan.x) * _monitorPan.sx;
    monitorState.zoom.y = _monitorPan.oy + (e.clientY - _monitorPan.y) * _monitorPan.sy;
    monitorAplicarZoom();
  });

  const fin = () => {
    _monitorPan = null;
    svg.classList.remove('is-panning');
  };
  svg.addEventListener('pointerup', fin);
  svg.addEventListener('pointercancel', fin);
  svg.addEventListener('pointerleave', () => { if (_monitorPan) fin(); });
}

// ── Render general ────────────────────────────────────────────────
function monitorRenderPresencia() {
  if (!monitorEstaActivo()) return;
  monitorRenderUsuarios();
  monitorRenderNube();
}

function monitorRender() {
  if (!monitorEstaActivo()) return;
  monitorRenderEstado();
  monitorRenderUsuarios();
  monitorRenderNube();
  monitorRenderActividad();
  monitorRenderResumen();
  monitorRenderFeed();
  monitorRenderGrafo();

  const selInt = document.getElementById('monitor-interval');
  if (selInt) selInt.value = String(monitorState.intervalMs);
}

// Re-render al cambiar datos (polling / presencia)
window.addEventListener('discursapp:monitor', () => {
  if (monitorEstaActivo()) monitorRender();
});

// Refresco suave del "hace X s" mientras la vista está abierta
setInterval(() => {
  if (!monitorEstaActivo()) return;
  monitorRenderEstado();
  monitorRenderFeed();
}, 15000);

// ── Puente con el resto de la app ─────────────────────────────────
Object.assign(window, {
  monitorOnEnter,
  monitorOnLeave,
  monitorRender,
  monitorRenderPresencia,
  monitorRenderGrafo,
  monitorRenderDetalleNodo,
  monitorSeleccionarNodo,
  monitorToggleFullscreen,
  monitorZoomGrafo,
  monitorResetZoom,
  monitorBindGrafo,
  monitorLimpiarFeed,
  monitorGuardarNombre,
  monitorHace
});

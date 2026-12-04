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
  monitorState.hover = '';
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
  const propias = (monitorState.assignments || [])
    .filter(a => a && a.origen && a.destino)
    .map(a => ({
      origen: String(a.origen), destino: String(a.destino),
      nombre: a.nombre || '', tema: a.tema || '', fecha: a.fecha || a.fechaStr || ''
    }));
  if (propias.length) return propias;

  // Respaldo: lo que la app ya tenga cargado
  return (typeof allAssignments !== 'undefined' && Array.isArray(allAssignments) ? allAssignments : [])
    .filter(a => a && a.origen && a.destino)
    .map(a => ({
      origen: String(a.origen), destino: String(a.destino),
      nombre: a.nombre || '', tema: a.temaNum || '', fecha: monitorNormalizarFecha(a.fecha)
    }));
}

// ── Grafo de conexiones (estilo red neuronal / Obsidian) ─────────
// Posiciones estables por congregación (misma semilla → mismo sitio)
function monitorHashNombre(s) {
  let h = 2166136261;
  const t = String(s || '');
  for (let i = 0; i < t.length; i++) {
    h ^= t.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function monitorRadioNodo(gradoTotal) {
  return 7 + Math.min(16, Math.log2(gradoTotal + 1) * 5.2);
}

// Simulación de fuerzas determinista. Se guarda el resultado para que el
// mapa no "salte" en cada lectura de la hoja.
function monitorCalcularLayout(congs, grupos, firma) {
  const W = 1040, H = 680, cx = W / 2, cy = H / 2;
  const prev = monitorState.layout;
  const n = congs.length;

  const pos = {};
  const vel = {};
  const grado = {};
  congs.forEach(c => { grado[c] = 0; });

  const links = [];
  grupos.forEach(g => {
    const w = g.items.length;
    grado[g.origen] += w;
    grado[g.destino] += w;
    links.push({ s: g.origen, t: g.destino, w });
  });

  const radio = {};
  congs.forEach(c => { radio[c] = monitorRadioNodo(grado[c]); });

  const nuevos = new Set();
  congs.forEach((c, i) => {
    if (prev && prev.pos && prev.pos[c]) {
      // Se conserva el sitio ya calculado (estable entre lecturas)
      pos[c] = { x: prev.pos[c].x, y: prev.pos[c].y };
    } else {
      nuevos.add(c);
      // Colocar la congregación nueva junto a sus vecinas ya situadas
      let sx = 0, sy = 0, k = 0;
      grupos.forEach(g => {
        if (g.origen === c && pos[g.destino]) { sx += pos[g.destino].x; sy += pos[g.destino].y; k++; }
        else if (g.destino === c && pos[g.origen]) { sx += pos[g.origen].x; sy += pos[g.origen].y; k++; }
      });
      if (k) {
        const h1 = monitorHashNombre(c), h2 = monitorHashNombre(c + '#');
        pos[c] = { x: sx / k + (h1 - 0.5) * 74, y: sy / k + (h2 - 0.5) * 74 };
      } else if (n === 1) {
        pos[c] = { x: cx, y: cy };
      } else {
        // Espiral áurea + ruido estable por nombre
        const h = monitorHashNombre(c);
        const ang = i * 2.399963229728653 + h * Math.PI * 2;
        const rad = 90 + Math.sqrt((i + 0.5) / n) * 220;
        pos[c] = { x: cx + Math.cos(ang) * rad, y: cy + Math.sin(ang) * rad };
      }
    }
    vel[c] = { x: 0, y: 0 };
  });

  // Las congregaciones ya situadas se quedan quietas: solo se acomodan las
  // nuevas, así el mapa no cambia de golpe con cada asignación.
  const fijo = c => !nuevos.has(c) && !!(prev && prev.pos && prev.pos[c]);
  const iter = !prev ? 420 : (nuevos.size ? 140 : 0);

  if (iter) {
    for (let it = 0; it < iter; it++) {
      const frio = 1 - (it / iter) * 0.72;

      // Repulsión entre todos los nodos (como carga eléctrica)
      for (let i = 0; i < n; i++) {
        const a = congs[i], pa = pos[a];
        for (let j = i + 1; j < n; j++) {
          const b = congs[j], pb = pos[b];
          const dx = pb.x - pa.x, dy = pb.y - pa.y;
          const d = Math.hypot(dx, dy) || 1;
          const rep = (7000 * frio) / (d * d);
          const fx = (dx / d) * rep, fy = (dy / d) * rep;
          vel[a].x -= fx; vel[a].y -= fy;
          vel[b].x += fx; vel[b].y += fy;

          // Colisión suave para que los círculos no se pisen
          const minD = radio[a] + radio[b] + 50;
          if (d < minD) {
            const emp = (minD - d) * 0.085 * frio;
            const ex = (dx / d) * emp, ey = (dy / d) * emp;
            vel[a].x -= ex; vel[a].y -= ey;
            vel[b].x += ex; vel[b].y += ey;
          }
        }
      }

      // Muelles: cada hilo atrae a sus congregaciones
      links.forEach(l => {
        const pa = pos[l.s], pb = pos[l.t];
        const dx = pb.x - pa.x, dy = pb.y - pa.y;
        const d = Math.hypot(dx, dy) || 1;
        const objetivo = 132 + Math.min(110, Math.log2(l.w + 1) * 34);
        const f = (d - objetivo) * 0.010 * frio * (1 + Math.log2(l.w + 1) * 0.25);
        const fx = (dx / d) * f, fy = (dy / d) * f;
        vel[l.s].x += fx; vel[l.s].y += fy;
        vel[l.t].x -= fx; vel[l.t].y -= fy;
      });

      // Gravedad central + amortiguación + límites
      congs.forEach(c => {
        const v = vel[c];
        if (fijo(c)) { v.x = 0; v.y = 0; return; }
        const p = pos[c];
        v.x += (cx - p.x) * 0.008 * frio;
        v.y += (cy - p.y) * 0.008 * frio;
        v.x *= 0.80; v.y *= 0.80;
        p.x += Math.max(-26, Math.min(26, v.x));
        p.y += Math.max(-26, Math.min(26, v.y));
        p.x = Math.max(60, Math.min(W - 60, p.x));
        p.y = Math.max(50, Math.min(H - 50, p.y));
      });
    }
  }

  // Encajar la red en todo el lienzo sin deformarla (solo la primera vez)
  if (!prev) {
    if (n > 1) {
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      congs.forEach(c => {
        minX = Math.min(minX, pos[c].x); maxX = Math.max(maxX, pos[c].x);
        minY = Math.min(minY, pos[c].y); maxY = Math.max(maxY, pos[c].y);
      });
      const bw = Math.max(1, maxX - minX), bh = Math.max(1, maxY - minY);
      const padX = 96, padY = 82;
      const esc = Math.max(0.55, Math.min(2.1, Math.min((W - padX * 2) / bw, (H - padY * 2) / bh)));
      const offX = (W - bw * esc) / 2 - minX * esc;
      const offY = (H - bh * esc) / 2 - minY * esc;
      congs.forEach(c => {
        pos[c].x = pos[c].x * esc + offX;
        pos[c].y = pos[c].y * esc + offY;
      });
    } else if (n === 1) {
      pos[congs[0]] = { x: cx, y: cy };
    }
  }

  monitorState.layout = { firma, congs: congs.join('|'), pos };
  return { pos, radio, grado };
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
    monitorState.layout = null;
    monitorRenderDetalleNodo();
    return;
  }
  if (empty) empty.style.display = 'none';

  const congs = Array.from(congsSet).sort((a, b) => a.localeCompare(b, 'es'));
  const ahora = Date.now();
  const esActiva = c => (monitorState.activity[c] || 0) > ahora - 10 * 60000;
  const sel = monitorState.selected || '';
  const hover = monitorState.hover || '';
  const foco = hover || sel;

  // Agrupar hilos origen → destino
  const grupos = new Map();
  asigs.forEach(a => {
    if (!a.origen || !a.destino || a.origen === a.destino) return;
    const k = a.origen + '\u0000' + a.destino;
    if (!grupos.has(k)) grupos.set(k, { origen: a.origen, destino: a.destino, items: [] });
    grupos.get(k).items.push(a);
  });

  // Firma: nodos + peso de cada hilo (solo recalcula si cambia de verdad)
  const firma = congs.join('|') + '::' + Array.from(grupos.values())
    .map(g => g.origen + '>' + g.destino + ':' + g.items.length)
    .sort().join(',');

  const { pos, radio } = monitorCalcularLayout(congs, grupos, firma);

  // Salidas/entradas por congregación (para el globo de información)
  const grados = {};
  congs.forEach(c => { grados[c] = { out: 0, in: 0 }; });
  asigs.forEach(a => {
    if (grados[a.origen]) grados[a.origen].out++;
    if (grados[a.destino]) grados[a.destino].in++;
  });

  // Vecindad para resaltar el foco
  const adj = {};
  congs.forEach(c => { adj[c] = new Set(); });
  grupos.forEach(g => {
    if (!adj[g.origen] || !adj[g.destino]) return;
    adj[g.origen].add(g.destino);
    adj[g.destino].add(g.origen);
  });
  monitorState.adj = adj;

  const vecinos = foco ? adj[foco] : null;
  const recientes = monitorState.events.filter(e => ahora - e.ts < 30000);
  const esReciente = (o, d) => recientes.some(e => e.origen === o && e.destino === d && e.tipo !== 'liberada');

  let svg = `<defs>
    <filter id="monitor-glow" x="-90%" y="-90%" width="280%" height="280%">
      <feGaussianBlur stdDeviation="4.5" />
    </filter>
  </defs>`;

  // ── Hilos ──
  svg += '<g class="monitor-edges">';
  Array.from(grupos.values())
    .sort((a, b) => a.items.length - b.items.length)
    .forEach(g => {
      const p1 = pos[g.origen], p2 = pos[g.destino];
      if (!p1 || !p2) return;

      const dx = p2.x - p1.x, dy = p2.y - p1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = dx / len, uy = dy / len;
      const r1 = radio[g.origen], r2 = radio[g.destino];

      const x1 = p1.x + ux * (r1 + 3), y1 = p1.y + uy * (r1 + 3);
      const x2 = p2.x - ux * (r2 + 7), y2 = p2.y - uy * (r2 + 7);
      const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
      const reversa = grupos.has(g.destino + '\u0000' + g.origen);
      const lado = g.origen < g.destino ? 1 : -1;
      const curv = (reversa ? 22 : 7) + Math.min(20, g.items.length * 2);
      const cxp = mx + (-uy) * curv * lado;
      const cyp = my + ux * curv * lado;
      const d = `M${x1.toFixed(1)} ${y1.toFixed(1)} Q${cxp.toFixed(1)} ${cyp.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`;

      // Punta de flecha discreta sobre la curva
      const ang = Math.atan2(y2 - cyp, x2 - cxp);
      const ax = x2 - Math.cos(ang) * 7.5, ay = y2 - Math.sin(ang) * 7.5;
      const a1x = ax + Math.cos(ang + 2.5) * 5.4, a1y = ay + Math.sin(ang + 2.5) * 5.4;
      const a2x = ax + Math.cos(ang - 2.5) * 5.4, a2y = ay + Math.sin(ang - 2.5) * 5.4;

      const color = monitorColor(g.origen);
      const grosor = Math.min(3.4, 0.9 + Math.log2(g.items.length + 1) * 1.15);
      const caliente = esReciente(g.origen, g.destino);

      svg += `<g class="monitor-edge-group" data-origen="${escHtml(g.origen)}" data-destino="${escHtml(g.destino)}">
        <path class="monitor-edge ${caliente ? 'is-hot' : ''}" d="${d}" stroke="${color}" stroke-width="${grosor.toFixed(2)}" />
        <path class="monitor-edge-hit" d="${d}" />
        <polygon class="monitor-arrow" points="${x2.toFixed(1)},${y2.toFixed(1)} ${a1x.toFixed(1)},${a1y.toFixed(1)} ${a2x.toFixed(1)},${a2y.toFixed(1)}" fill="${color}" />
        <title>${escHtml(g.origen)} → ${escHtml(g.destino)} · ${g.items.length} asignación(es)</title>
      </g>`;
    });
  svg += '</g>';

  // ── Nodos ── (los más grandes se pintan al final, quedan encima)
  svg += '<g class="monitor-nodes">';
  congs.slice().sort((a, b) => (radio[a] || 0) - (radio[b] || 0)).forEach(c => {
    const p = pos[c];
    if (!p) return;
    const gr = grados[c] || { out: 0, in: 0 };
    const r = radio[c] || 8;
    const activa = esActiva(c);
    const esSel = sel === c;
    const cerca = !!foco && (c === foco || (vecinos && vecinos.has(c)));
    const atenuado = !!foco && !cerca;
    const color = monitorColor(c);
    const etiqueta = c.length > 18 ? c.slice(0, 17) + '…' : c;

    svg += `<g class="monitor-node ${activa ? 'is-active' : ''} ${esSel ? 'is-selected' : ''} ${cerca ? 'is-focus' : ''} ${atenuado ? 'is-dim' : ''}"
      data-cong="${escHtml(c)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" style="color:${color}">
      ${activa ? `<circle class="monitor-node-halo" r="${(r + 7).toFixed(1)}" fill="none" stroke="${color}" />` : ''}
      <circle class="monitor-node-glow" r="${(r * 1.9).toFixed(1)}" fill="${color}" fill-opacity="0.16" filter="url(#monitor-glow)" />
      <circle class="monitor-node-bg" r="${r.toFixed(1)}" fill="${color}" />
      <text class="monitor-node-label" text-anchor="middle" y="${(r + 13).toFixed(1)}">${escHtml(etiqueta)}</text>
      <title>${escHtml(c)} · ${gr.out} salida(s) · ${gr.in} entrada(s)</title>
    </g>`;
  });
  svg += '</g>';

  layer.innerHTML = svg;
  monitorAplicarZoom();
  monitorAplicarFoco(foco);
  monitorRenderDetalleNodo();
}

// Resalta el nodo bajo el puntero (o el seleccionado) y atenúa el resto,
// igual que el grafo de Obsidian.
function monitorHoverNodo(cong) {
  const nuevo = cong || '';
  if (monitorState.hover === nuevo) return;
  monitorState.hover = nuevo;
  monitorAplicarFoco(nuevo || monitorState.selected || '');
}

function monitorAplicarFoco(cong) {
  const layer = document.getElementById('monitor-graph-layer');
  if (!layer) return;
  const adj = monitorState.adj || {};
  const vecinos = (cong && adj[cong]) ? adj[cong] : null;

  layer.querySelectorAll('.monitor-edge-group').forEach(el => {
    const o = el.getAttribute('data-origen') || '';
    const d = el.getAttribute('data-destino') || '';
    const toca = !!cong && (o === cong || d === cong);
    el.classList.toggle('is-focus', toca);
    el.classList.toggle('is-dim', !!cong && !toca);
  });

  layer.querySelectorAll('.monitor-node').forEach(el => {
    const c = el.getAttribute('data-cong') || '';
    const cerca = !!cong && (c === cong || !!(vecinos && vecinos.has(c)));
    el.classList.toggle('is-focus', cerca);
    el.classList.toggle('is-dim', !!cong && !cerca);
    el.classList.toggle('is-selected', monitorState.selected === c);
  });
}

function monitorRenderDetalleNodo() {
  const box = document.getElementById('monitor-node-detail');
  if (!box) return;

  const sel = monitorState.selected;
  if (!sel) {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const asigs = monitorAsignacionesGrafo().filter(a => a.origen === sel || a.destino === sel);
  const salen = asigs.filter(a => a.origen === sel).length;
  const entran = asigs.filter(a => a.destino === sel).length;

  box.style.display = '';
  box.innerHTML = `
    <div class="monitor-node-detail-head">
      <span class="monitor-node-chip" style="background:${monitorColor(sel)}">${escHtml(monitorIniciales(sel))}</span>
      <div>
        <div class="monitor-node-detail-title">${escHtml(sel)}</div>
        <div class="monitor-node-detail-sub">${salen} salida(s) · ${entran} entrada(s)</div>
      </div>
      <button class="monitor-icon-btn" onclick="monitorSeleccionarNodo('')" title="Quitar selección">✕</button>
    </div>
    <div class="monitor-node-detail-list">
      ${asigs.length ? asigs.slice(0, 14).map(a => `
        <div class="monitor-node-detail-item">
          <span class="monitor-dir ${a.origen === sel ? 'out' : 'in'}">${a.origen === sel ? '→' : '←'}</span>
          <span class="monitor-node-detail-text">${escHtml(a.origen === sel ? a.destino : a.origen)} · ${escHtml(a.nombre || '—')}</span>
          <span class="monitor-node-detail-meta">${a.tema ? '#' + escHtml(String(a.tema)) : ''}${a.fecha ? ' · ' + escHtml(monitorNormalizarFecha(a.fecha)) : ''}</span>
        </div>`).join('') : '<div class="monitor-empty monitor-empty--slim">Sin asignaciones para esta congregación.</div>'}
      ${asigs.length > 14 ? `<div class="monitor-muted" style="padding:6px 2px">y ${asigs.length - 14} más…</div>` : ''}
    </div>`;
}

function monitorSeleccionarNodo(cong) {
  monitorState.selected = monitorState.selected === cong ? '' : (cong || '');
  monitorState.hover = '';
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
    const rect = svg.getBoundingClientRect();
    const vb = svg.viewBox.baseVal;
    if (rect.width && rect.height) {
      const px = ((evt.clientX - rect.left) / rect.width) * vb.width;
      const py = ((evt.clientY - rect.top) / rect.height) * vb.height;
      z.x = px - (px - z.x) * (nk / z.k);
      z.y = py - (py - z.y) * (nk / z.k);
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

  // Foco tipo Obsidian: al pasar el ratón se ilumina el vecindario
  svg.addEventListener('pointerover', e => {
    const nodo = e.target.closest('.monitor-node');
    if (nodo) monitorHoverNodo(nodo.getAttribute('data-cong'));
  });

  svg.addEventListener('pointerout', e => {
    const nodo = e.target.closest('.monitor-node');
    if (!nodo) return;
    const siguiente = e.relatedTarget && e.relatedTarget.closest
      ? e.relatedTarget.closest('.monitor-node')
      : null;
    if (siguiente === nodo) return;
    monitorHoverNodo('');
  });

  svg.addEventListener('pointerleave', () => monitorHoverNodo(''));

  svg.addEventListener('wheel', e => {
    if (!e.target.closest('#monitor-graph')) return;
    e.preventDefault();
    monitorZoomGrafo(e.deltaY > 0 ? 0.9 : 1.1, e);
  }, { passive: false });

  svg.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') return; // en móvil se permite el scroll vertical
    if (e.target.closest('.monitor-node')) return;
    const vb = svg.viewBox.baseVal;
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    _monitorPan = {
      x: e.clientX, y: e.clientY,
      ox: monitorState.zoom.x, oy: monitorState.zoom.y,
      sx: vb.width / rect.width, sy: vb.height / rect.height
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
  monitorHoverNodo,
  monitorAplicarFoco,
  monitorZoomGrafo,
  monitorResetZoom,
  monitorBindGrafo,
  monitorLimpiarFeed,
  monitorGuardarNombre,
  monitorHace
});

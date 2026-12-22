/* Mapa del Monitor en Tiempo Real, estilo Obsidian (canvas + simulación de fuerzas).
   Solo dibuja: lee los datos que ya tiene el monitor y delega la selección en la app.
   No envía nada fuera del dispositivo. */
(function () {
  'use strict';
  var W = window, D = document;
  if (W.__obsGrafo) return;
  W.__obsGrafo = true;

  var CFG_KEY = 'obs_graph_cfg_v1';
  var cfg = { spk: false, users: true, labels: true, arrows: true, particles: true, nodeSize: 1, linkW: 1, repel: 1, linkDist: 1, center: 1, theme: 'dark' };
  try { var sv = JSON.parse(W.localStorage.getItem(CFG_KEY) || 'null'); if (sv) for (var k0 in sv) if (k0 in cfg) cfg[k0] = sv[k0]; } catch (e) {}
  function saveCfg() { try { W.localStorage.setItem(CFG_KEY, JSON.stringify(cfg)); } catch (e) {} }

  var VW = 1040, VH = 680, CX = 520, CY = 340;
  var wrap, svg, canvas, ctx, tip, pop, panel, gear, legend, touchBtn, viewEl;
  var cw = 0, ch = 0, dpr = 1, S0 = 0.6, B = { x0: 0, x1: VW, y0: 0, y1: VH };
  var nodes = [], byId = {}, links = [], posMem = {}, lastSig = '';
  var sim = { alpha: 0.8 }, dirty = true, hoverId = null, hoverEdge = null, dragging = null, panning = null, search = '', searchSet = null;
  var pulses = [], seenEv = {}, ptrs = {}, pinch = null, raf = 0, timer = 0, touchMode = false;

  /* ---------- utilidades ---------- */
  function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function hueOf(s) { var t = 0; s = String(s || ''); for (var i = 0; i < s.length; i++) t = (31 * t + s.charCodeAt(i)) % 360; return t; }
  function th() {
    return cfg.theme === 'dark'
      ? { bg0: '#171a22', bg1: '#0b0c10', link: '150,162,190', linkA: 0.3, label: '#d9deea', halo: '#0b0c10', online: '#4ade80', dim: '#8b93a5', L: 60 }
      : { bg0: '#ffffff', bg1: '#edeff5', link: '70,82,105', linkA: 0.3, label: '#262b36', halo: '#f4f5f9', online: '#16a34a', dim: '#6b7385', L: 46 };
  }
  function hsla(h, a, l) { return 'hsla(' + h + ',68%,' + (l == null ? th().L : l) + '%,' + a + ')'; }
  function MS() { return typeof monitorState !== 'undefined' ? monitorState : null; }

  /* ---------- datos (mismos criterios que la app) ---------- */
  function assignmentsNow() {
    var ms = MS() || {}, f = ms.mesFiltro || '';
    var a = (ms.assignments || []).filter(function (e) { return e && e.origen && e.destino; })
      .filter(function (t) { return !f || (t.mes || '').toLowerCase() === f.toLowerCase(); })
      .map(function (e) { return { origen: String(e.origen), destino: String(e.destino), nombre: e.nombre || '', tema: e.tema || '', fecha: e.fecha || e.fechaStr || '', mes: e.mes || '' }; });
    if (a.length) return a;
    var all = typeof allAssignments !== 'undefined' && Array.isArray(allAssignments) ? allAssignments : [];
    return all.filter(function (e) { return e && e.origen && e.destino; })
      .filter(function (t) { return !f || (t.mes || '').toLowerCase() === f.toLowerCase(); })
      .map(function (e) { return { origen: String(e.origen), destino: String(e.destino), nombre: e.nombre || '', tema: e.temaNum || '', fecha: typeof monitorNormalizarFecha === 'function' ? monitorNormalizarFecha(e.fecha) : (e.fecha || ''), mes: e.mes || '' }; });
  }
  function presenceUsers() {
    var ps = typeof presenceState !== 'undefined' ? presenceState : null;
    if (!ps) return [];
    var self = (typeof presenceSelf === 'function' ? presenceSelf() : null) || ps.self, out = [], seen = {};
    function add(u, kind) { if (!u || !u.id || seen[u.id]) return; seen[u.id] = 1; out.push({ id: u.id, name: String(u.name || 'Usuario').slice(0, 24), kind: kind, vista: u.vista || '' }); }
    add(self, 'self');
    (ps.peers || []).forEach(function (u) { add(u, 'tab'); });
    ((ps.cloud && ps.cloud.peers) || []).forEach(function (u) { add(u, 'cloud'); });
    return out;
  }

  function build() {
    var ms = MS() || {}, asg = assignmentsNow(), now = Date.now(), nn = [], idx = {}, inC = {}, outC = {}, cs = {};
    (ms.sheets || []).forEach(function (s) { if (s && s.title) cs[s.title] = 1; });
    asg.forEach(function (a) { cs[a.origen] = 1; cs[a.destino] = 1; outC[a.origen] = (outC[a.origen] || 0) + 1; inC[a.destino] = (inC[a.destino] || 0) + 1; });
    function add(n) { idx[n.id] = n; nn.push(n); }
    Object.keys(cs).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      add({ id: 'c:' + c, type: 'cong', label: c, cong: c, hue: hueOf(c), out: outC[c] || 0, in: inC[c] || 0, act: ((ms.activity || {})[c] || 0) > now - 6e5 });
    });
    var hot = (ms.events || []).filter(function (e) { return now - e.ts < 3e4 && e.tipo !== 'liberada'; });
    function isHot(o, d) { return hot.some(function (e) { return e.origen === o && e.destino === d; }); }
    var lk = {}, ln = [];
    asg.forEach(function (a) {
      if (a.origen === a.destino) return;
      var k = a.origen + '\0' + a.destino;
      if (!lk[k]) { lk[k] = { a: 'c:' + a.origen, b: 'c:' + a.destino, type: 'asig', n: 0, origen: a.origen, destino: a.destino, hot: isHot(a.origen, a.destino) }; ln.push(lk[k]); }
      lk[k].n++;
    });
    if (cfg.spk) {
      var sk = {};
      asg.forEach(function (a) {
        if (!a.nombre) return;
        var id = 's:' + a.nombre + '|' + a.origen;
        if (!idx[id]) { add({ id: id, type: 'spk', label: a.nombre, cong: a.origen, hue: idx['c:' + a.origen].hue, items: [] }); ln.push({ a: id, b: 'c:' + a.origen, type: 'member', n: 1 }); }
        idx[id].items.push(a);
        var k2 = id + '\0' + a.destino;
        if (a.destino !== a.origen && !sk[k2]) { sk[k2] = 1; ln.push({ a: id, b: 'c:' + a.destino, type: 'spkdest', n: 1, hot: isHot(a.origen, a.destino), origen: a.origen, destino: a.destino }); }
      });
    }
    var users = cfg.users ? presenceUsers() : [];
    if (users.length) {
      add({ id: 'h:online', type: 'hub', label: 'En línea', hue: 140, count: users.length });
      users.forEach(function (u) { add({ id: 'u:' + u.id, type: 'user', label: u.name, hue: 140, kind: u.kind, vista: u.vista }); ln.push({ a: 'u:' + u.id, b: 'h:online', type: 'user', n: 1 }); });
    }
    nn.forEach(function (n, i) {
      var d = 0; ln.forEach(function (l) { if (l.a === n.id || l.b === n.id) d++; });
      n.deg = d;
      if (n.type === 'cong') n.r = 4.5 + 1.7 * Math.sqrt(n.in + n.out) + 0.5 * Math.sqrt(d);
      else if (n.type === 'spk') n.r = 3.2;
      else if (n.type === 'user') n.r = n.kind === 'self' ? 6 : 5;
      else n.r = 4;
      var m = posMem[n.id];
      if (m) { n.x = m.x; n.y = m.y; n.vx = 0; n.vy = 0; }
      else {
        var ang = (i * 2.399963) % (2 * Math.PI), par = n.type === 'spk' ? posMem['c:' + n.cong] : null, rx = (B.x1 - B.x0) * 0.34, ry = (B.y1 - B.y0) * 0.34;
        if (n.type === 'cong') { ang = -Math.PI / 2 + 2 * Math.PI * i / Math.max(1, nn.length); n.x = CX + Math.cos(ang) * rx; n.y = CY + Math.sin(ang) * ry; }
        else { n.x = (par ? par.x : CX) + Math.cos(ang) * (par ? 30 : 60 + (i % 5) * 18); n.y = (par ? par.y : CY) + Math.sin(ang) * (par ? 30 : 60 + (i % 5) * 18); }
        n.vx = 0; n.vy = 0;
      }
    });
    nodes = nn; byId = idx; links = ln;
    links.forEach(function (l) { l.sa = byId[l.a]; l.sb = byId[l.b]; });
    links = links.filter(function (l) { return l.sa && l.sb; });
    // pulsos por eventos nuevos
    (ms.events || []).forEach(function (e) {
      var key = e.ts + '|' + e.nombre + '|' + e.origen + '|' + e.destino;
      if (seenEv[key]) return; seenEv[key] = 1;
      if (now - e.ts > 15e3) return;
      var col = e.tipo === 'liberada' ? 0 : e.tipo === 'cambio' ? 38 : 150;
      if (e.tipo !== 'liberada') pulses.push({ id: 'c:' + e.destino, t0: now, h: col });
      pulses.push({ id: 'c:' + e.origen, t0: now, h: col });
    });
    sim.alpha = Math.max(sim.alpha, 0.55); dirty = true;
  }
  function signature() {
    var ms = MS() || {}, a = ms.assignments || [], ev = ms.events || [], us = cfg.users ? presenceUsers().map(function (u) { return u.id + u.name; }).join(',') : '';
    return [ms.mesFiltro, a.length, a.length ? (a[a.length - 1].nombre || '') + (a[a.length - 1].destino || '') : '', (ms.sheets || []).length, ev.length, ev.length ? ev[0].ts : 0, us, cfg.spk, cfg.users,
      typeof allAssignments !== 'undefined' && allAssignments ? allAssignments.length : 0].join('|');
  }

  /* ---------- física ---------- */
  function step() {
    if (sim.alpha < 0.004 && !dragging) return false;
    var N = nodes.length, a = sim.alpha, i, j, n, m, dx, dy, d2, d, f;
    for (i = 0; i < N; i++) {
      n = nodes[i];
      for (j = i + 1; j < N; j++) {
        m = nodes[j]; dx = n.x - m.x; dy = n.y - m.y; d2 = dx * dx + dy * dy;
        if (d2 > 160000) continue;
        if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; }
        var cn = n.type === 'cong' ? 2.4 : n.type === 'spk' ? 0.5 : 1.7, cm = m.type === 'cong' ? 2.4 : m.type === 'spk' ? 0.5 : 1.7;
        d = Math.sqrt(d2); f = 150 * cfg.repel * cn * cm / d * a; if (f > 7) f = 7; n.vx += dx / d * f; n.vy += dy / d * f; m.vx -= dx / d * f; m.vy -= dy / d * f;
        var minD = n.r + m.r + 6;
        if (d < minD) { var p = (minD - d) * 0.06; n.vx += dx / d * p; n.vy += dy / d * p; m.vx -= dx / d * p; m.vy -= dy / d * p; }
      }
    }
    links.forEach(function (l) {
      var s = l.sa, t = l.sb, L, k;
      if (l.type === 'asig') { L = 150 * cfg.linkDist; k = 0.008; }
      else if (l.type === 'member') { L = 30 * cfg.linkDist; k = 0.09; }
      else if (l.type === 'spkdest') { L = 160 * cfg.linkDist; k = 0.0035; }
      else { L = 40 / S0 * cfg.linkDist; k = 0.07; }
      dx = t.x - s.x; dy = t.y - s.y; d = Math.sqrt(dx * dx + dy * dy) || 1;
      f = (d - L) / d * k * Math.max(a, 0.12) * 10; dx *= f; dy *= f;
      s.vx += dx; s.vy += dy; t.vx -= dx; t.vy -= dy;
    });
    for (i = 0; i < N; i++) {
      n = nodes[i];
      var cx = CX, cy = CY, g = 0.0035 * cfg.center;
      if (n.type === 'hub' || n.type === 'user') { cx = B.x1 - 120 / S0; cy = B.y1 - 120 / S0; g = 0.012 * cfg.center; }
      n.vx += (cx - n.x) * g * Math.max(a, 0.2); n.vy += (cy - n.y) * g * Math.max(a, 0.2);
      if (n.fx != null) { n.x = n.fx; n.y = n.fy; n.vx = 0; n.vy = 0; continue; }
      n.vx *= 0.8; n.vy *= 0.8;
      n.x += n.vx; n.y += n.vy;
      var mx = 56 / S0, my0 = 36 / S0, my1 = 56 / S0;
      if (n.x < B.x0 + mx) { n.x = B.x0 + mx; n.vx = 0; } else if (n.x > B.x1 - mx) { n.x = B.x1 - mx; n.vx = 0; }
      if (n.y < B.y0 + my0) { n.y = B.y0 + my0; n.vy = 0; } else if (n.y > B.y1 - my1) { n.y = B.y1 - my1; n.vy = 0; }
    }
    if (!dragging) sim.alpha *= 0.985;
    nodes.forEach(function (q) { posMem[q.id] = { x: q.x, y: q.y }; });
    var ms = MS(); if (ms) { ms.pos = ms.pos || {}; nodes.forEach(function (q) { if (q.type === 'cong') ms.pos[q.cong] = { x: q.x, y: q.y }; }); }
    return true;
  }

  /* ---------- vista (misma convención que el SVG de la app) ---------- */
  function vb() { var b = svg && svg.viewBox && svg.viewBox.baseVal; return b && b.width ? { w: b.width, h: b.height } : { w: VW, h: VH }; }
  function view() {
    var z = (MS() && MS().zoom) || { k: 1, x: 0, y: 0 }, b = vb(), s0 = Math.min(cw / b.w, ch / b.h);
    return { s0: s0, ox: (cw - b.w * s0) / 2, oy: (ch - b.h * s0) / 2, k: z.k, zx: z.x, zy: z.y };
  }
  function toScreen(x, y, v) { return { x: v.ox + v.s0 * (v.zx + v.k * x), y: v.oy + v.s0 * (v.zy + v.k * y) }; }
  function toWorld(px, py, v) { return { x: ((px - v.ox) / v.s0 - v.zx) / v.k, y: ((py - v.oy) / v.s0 - v.zy) / v.k }; }

  /* ---------- foco / resaltado ---------- */
  function focusSet() {
    var ms = MS() || {}, ids = {}, any = false;
    function addNeighbors(id) { ids[id] = 1; any = true; links.forEach(function (l) { if (l.sa.id === id) ids[l.sb.id] = 1; else if (l.sb.id === id) ids[l.sa.id] = 1; }); }
    if (hoverId && byId[hoverId]) addNeighbors(hoverId);
    else if (ms.selected && byId['c:' + ms.selected]) addNeighbors('c:' + ms.selected);
    if (searchSet) { any = true; Object.keys(searchSet).forEach(function (id) { ids[id] = 1; }); }
    return any ? ids : null;
  }
  function focusId() { var ms = MS() || {}; return hoverId || (ms.selected && byId['c:' + ms.selected] ? 'c:' + ms.selected : null); }

  /* ---------- dibujo ---------- */
  function draw(ts) {
    var T = th(), v = view(), fs = focusSet(), fid = focusId(), now = Date.now();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var g = ctx.createRadialGradient(cw / 2, ch / 2, 10, cw / 2, ch / 2, Math.max(cw, ch) * 0.75);
    g.addColorStop(0, T.bg0); g.addColorStop(1, T.bg1);
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
    var lw = cfg.linkW;
    // enlaces
    links.forEach(function (l) {
      var s = toScreen(l.sa.x, l.sa.y, v), t = toScreen(l.sb.x, l.sb.y, v);
      var inFocus = !fs || (fid ? (l.sa.id === fid || l.sb.id === fid) : (fs[l.sa.id] && fs[l.sb.id]));
      var edgeHi = hoverEdge && l.type === 'asig' && l.origen === hoverEdge.o && l.destino === hoverEdge.d;
      var A = (inFocus ? T.linkA * (fs ? 2.6 : 1) : T.linkA * 0.25);
      if (l.type === 'member') A *= 0.7;
      var col = 'rgba(' + T.link + ',' + Math.min(0.9, A) + ')';
      if (l.type === 'asig' && (l.hot || edgeHi || (fid && inFocus))) col = hsla(l.sa.hue, edgeHi ? 0.95 : fs ? 0.85 : 0.6);
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(t.x, t.y);
      ctx.lineWidth = (l.type === 'asig' ? 0.9 + Math.min(3.2, 0.9 * Math.log2(l.n + 1)) : 0.8) * lw * (edgeHi ? 1.8 : 1);
      ctx.strokeStyle = col; ctx.stroke();
      if (cfg.arrows && l.type === 'asig') {
        var dx = t.x - s.x, dy = t.y - s.y, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d, rr = (l.sb.r * cfgSize()) * v.k * v.s0 + 4;
        var ax = t.x - ux * rr, ay = t.y - uy * rr, sz = 5.5 * Math.max(0.85, lw * 0.9);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(ax - ux * sz - uy * sz * 0.5, ay - uy * sz + ux * sz * 0.5); ctx.lineTo(ax - ux * sz + uy * sz * 0.5, ay - uy * sz - ux * sz * 0.5); ctx.closePath();
        ctx.fillStyle = col; ctx.fill();
      }
      if (cfg.particles && (l.hot || edgeHi) && (l.type === 'asig' || l.type === 'spkdest')) {
        for (var q = 0; q < 3; q++) {
          var p = ((ts / 1900) + q / 3) % 1, px = s.x + (t.x - s.x) * p, py = s.y + (t.y - s.y) * p;
          ctx.beginPath(); ctx.arc(px, py, 2.4, 0, 6.283); ctx.fillStyle = hsla(l.sa.hue, 0.95, 70); ctx.shadowColor = hsla(l.sa.hue, 1, 60); ctx.shadowBlur = 8; ctx.fill(); ctx.shadowBlur = 0;
        }
      }
    });
    // pulsos
    pulses = pulses.filter(function (p) { return now - p.t0 < 1600; });
    pulses.forEach(function (p) {
      var n = byId[p.id]; if (!n) return; var s = toScreen(n.x, n.y, v), k = (now - p.t0) / 1600;
      ctx.beginPath(); ctx.arc(s.x, s.y, (n.r * cfgSize() + 4) * v.k * v.s0 + k * 46, 0, 6.283);
      ctx.strokeStyle = 'hsla(' + p.h + ',85%,62%,' + (0.85 * (1 - k)) + ')'; ctx.lineWidth = 2.2 * (1 - k) + 0.5; ctx.stroke();
    });
    // nodos
    var order = nodes.slice().sort(function (a, b) { return (a.type === 'cong' ? 2 : a.type === 'spk' ? 0 : 1) - (b.type === 'cong' ? 2 : b.type === 'spk' ? 0 : 1); });
    var labelsToDraw = [];
    order.forEach(function (n) {
      var s = toScreen(n.x, n.y, v), r = n.r * cfgSize() * Math.max(0.75, Math.min(1.5, v.k)) * Math.min(1.2, Math.max(0.7, v.s0 * 1.05));
      var inF = !fs || fs[n.id], isF = fid === n.id, sel = n.type === 'cong' && MS() && MS().selected === n.cong;
      var al = inF ? 1 : 0.16;
      if (n.type === 'user' || n.type === 'hub') {
        var pu = 0.5 + 0.5 * Math.sin(ts / 420 + (n.id.length || 1));
        ctx.beginPath(); ctx.arc(s.x, s.y, r + 3 + 3 * pu, 0, 6.283); ctx.strokeStyle = 'rgba(74,222,128,' + (0.28 * al) + ')'; ctx.lineWidth = 1.2; ctx.stroke();
      }
      if (n.type === 'cong' && n.act) {
        var ph = (ts / 1400) % 1; ctx.beginPath(); ctx.arc(s.x, s.y, r + 4 + ph * 12, 0, 6.283); ctx.strokeStyle = hsla(n.hue, 0.5 * (1 - ph) * al); ctx.lineWidth = 1.6; ctx.stroke();
      }
      ctx.beginPath(); ctx.arc(s.x, s.y, r, 0, 6.283);
      if (isF || sel) { ctx.shadowColor = hsla(n.hue, 0.9, 62); ctx.shadowBlur = 18; }
      ctx.fillStyle = n.type === 'user' || n.type === 'hub' ? 'rgba(74,222,128,' + al + ')' : hsla(n.hue, al);
      ctx.fill(); ctx.shadowBlur = 0;
      if (sel || isF) { ctx.lineWidth = 2; ctx.strokeStyle = cfg.theme === 'dark' ? 'rgba(255,255,255,.9)' : 'rgba(0,0,0,.75)'; ctx.stroke(); }
      else if (n.type === 'cong') { ctx.lineWidth = 1; ctx.strokeStyle = hsla(n.hue, 0.9 * al, th().L + 14); ctx.stroke(); }
      var showL = cfg.labels && ((n.type === 'cong') || n.type === 'user' || n.type === 'hub' || (n.type === 'spk' && (v.k >= 1.55 || isF || (fs && fs[n.id]))));
      if (showL && (inF || isF)) labelsToDraw.push({ n: n, s: s, r: r, al: al });
    });
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    labelsToDraw.forEach(function (o) {
      var n = o.n, txt = n.type === 'hub' ? 'En línea · ' + n.count : n.label.length > 22 ? n.label.slice(0, 21) + '…' : n.label;
      var size = n.type === 'cong' ? 12 : n.type === 'spk' ? 10.5 : 11;
      ctx.font = (n.type === 'cong' ? '600 ' : '500 ') + size + 'px -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif';
      var y = o.s.y + o.r + 4;
      ctx.lineWidth = 3.2; ctx.strokeStyle = T.halo; ctx.globalAlpha = Math.min(1, o.al + 0.1); ctx.strokeText(txt, o.s.x, y);
      ctx.fillStyle = n.type === 'user' || n.type === 'hub' ? T.online : T.label; ctx.fillText(txt, o.s.x, y); ctx.globalAlpha = 1;
    });
    dirty = false;
  }
  function cfgSize() { return cfg.nodeSize; }
  function animating() {
    if (dragging || panning || pulses.length || sim.alpha >= 0.004) return true;
    var ms = MS() || {}; if (hoverEdge) return true;
    for (var i = 0; i < nodes.length; i++) { var n = nodes[i]; if (n.act || n.type === 'user' || n.type === 'hub') return true; }
    return cfg.particles && links.some(function (l) { return l.hot; });
  }
  function isActive() { return viewEl && viewEl.classList.contains('active') && canvas.offsetParent !== null; }
  function loop(ts) {
    raf = 0;
    if (!isActive()) { timer = setTimeout(function () { timer = 0; schedule(); }, 400); return; }
    if (sim.alpha >= 0.004 || dragging) step();
    if (dirty || animating()) draw(ts);
    schedule();
  }
  function schedule() {
    if (raf || timer) return;
    if (dirty || animating() || !isActive()) raf = requestAnimationFrame(loop);
    else timer = setTimeout(function () { timer = 0; schedule(); }, 250);
  }

  /* ---------- interacción ---------- */
  function hit(px, py) {
    var v = view(), best = null, bd = 1e9;
    for (var i = nodes.length - 1; i >= 0; i--) {
      var n = nodes[i], s = toScreen(n.x, n.y, v), r = n.r * cfgSize() * Math.max(0.75, Math.min(1.5, v.k)) * Math.min(1.2, Math.max(0.7, v.s0 * 1.05)) + (touchMode ? 10 : 5), d = Math.hypot(px - s.x, py - s.y);
      if (d <= r && d < bd) { best = n; bd = d; }
    }
    return best;
  }
  function local(e) { var b = canvas.getBoundingClientRect(); return { x: e.clientX - b.left, y: e.clientY - b.top }; }
  function showTip(n, e) {
    if (!n) { tip.style.display = 'none'; return; }
    var html = '';
    if (n.type === 'cong') html = '<b>' + esc(n.label) + '</b><br>' + n.out + ' salida(s) · ' + n.in + ' entrada(s)';
    else if (n.type === 'spk') html = '<b>' + esc(n.label) + '</b><br>' + esc(n.cong) + ' · ' + n.items.length + ' asignación(es)';
    else if (n.type === 'user') html = '<b>' + esc(n.label) + '</b><br>' + ({ self: 'este dispositivo', tab: 'otra pestaña', cloud: 'otro dispositivo' }[n.kind] || '') + (n.vista ? ' · ' + esc(n.vista) : '');
    else html = '<b>En línea</b><br>' + n.count + ' usuario(s) activo(s)';
    tip.innerHTML = html; tip.style.display = 'block';
    var b = wrap.getBoundingClientRect(), x = e.clientX - b.left + 14, y = e.clientY - b.top + 14;
    tip.style.left = Math.min(x, b.width - tip.offsetWidth - 6) + 'px'; tip.style.top = Math.min(y, b.height - tip.offsetHeight - 6) + 'px';
  }
  function openPop(n, e) {
    var items = (n.items || []).slice(0, 8).map(function (a) { return '<div class="obs-pop-row">→ <b>' + esc(a.destino) + '</b>' + (a.tema ? ' · #' + esc(a.tema) : '') + (a.fecha ? ' · ' + esc(String(a.fecha).replace(/^[^,]+,\s*/, '')) : '') + '</div>'; }).join('');
    pop.innerHTML = '<div class="obs-pop-h"><span>' + esc(n.label) + '</span><button type="button" data-x="1" aria-label="Cerrar">✕</button></div><div class="obs-pop-s">' + esc(n.cong) + '</div>' + items + (typeof openModal === 'function' ? '<button type="button" class="obs-pop-btn" data-ficha="1">Ver ficha</button>' : '');
    pop.style.display = 'block'; pop._n = n;
    var b = wrap.getBoundingClientRect(), x = e.clientX - b.left + 12, y = e.clientY - b.top + 12;
    pop.style.left = Math.max(6, Math.min(x, b.width - pop.offsetWidth - 6)) + 'px'; pop.style.top = Math.max(6, Math.min(y, b.height - pop.offsetHeight - 6)) + 'px';
  }
  function closePop() { pop.style.display = 'none'; pop._n = null; }
  function zoomBy(f, e) {
    if (typeof monitorZoomGrafo === 'function') { monitorZoomGrafo(f, e); dirty = true; return; }
    var ms = MS(); if (!ms) return; var z = ms.zoom || (ms.zoom = { k: 1, x: 0, y: 0 }); z.k = Math.max(0.55, Math.min(2.6, z.k * f)); dirty = true;
  }
  function onDown(e) {
    var p = local(e); canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId);
    ptrs[e.pointerId] = { x: p.x, y: p.y, cx: e.clientX, cy: e.clientY };
    var ids = Object.keys(ptrs);
    if (ids.length === 2) { dragging && (dragging.node.fx = null, dragging.node.fy = null); dragging = null; panning = null; var a = ptrs[ids[0]], b = ptrs[ids[1]]; pinch = { d: Math.hypot(a.cx - b.cx, a.cy - b.cy) }; return; }
    var n = hit(p.x, p.y); closePop();
    if (n) { dragging = { node: n, moved: false, sx: p.x, sy: p.y, id: e.pointerId }; }
    else { var z = (MS() && MS().zoom) || (MS().zoom = { k: 1, x: 0, y: 0 }); panning = { sx: p.x, sy: p.y, ox: z.x, oy: z.y, moved: false, id: e.pointerId }; canvas.style.cursor = 'grabbing'; }
  }
  function onMove(e) {
    var p = local(e);
    if (ptrs[e.pointerId]) { ptrs[e.pointerId].x = p.x; ptrs[e.pointerId].y = p.y; ptrs[e.pointerId].cx = e.clientX; ptrs[e.pointerId].cy = e.clientY; }
    if (pinch) { var ids = Object.keys(ptrs); if (ids.length === 2) { var a = ptrs[ids[0]], b = ptrs[ids[1]], d = Math.hypot(a.cx - b.cx, a.cy - b.cy); if (pinch.d > 0 && d > 0) zoomBy(d / pinch.d, { clientX: (a.cx + b.cx) / 2, clientY: (a.cy + b.cy) / 2 }); pinch.d = d; } return; }
    if (dragging) {
      if (Math.hypot(p.x - dragging.sx, p.y - dragging.sy) > 4) dragging.moved = true;
      if (dragging.moved) { var w = toWorld(p.x, p.y, view()); dragging.node.fx = w.x; dragging.node.fy = w.y; sim.alpha = Math.max(sim.alpha, 0.35); dirty = true; tip.style.display = 'none'; }
      return;
    }
    if (panning) {
      var v = view(), z = MS().zoom;
      if (Math.hypot(p.x - panning.sx, p.y - panning.sy) > 3) panning.moved = true;
      z.x = panning.ox + (p.x - panning.sx) / v.s0; z.y = panning.oy + (p.y - panning.sy) / v.s0; dirty = true; return;
    }
    var h = hit(p.x, p.y), id = h ? h.id : null;
    if (id !== hoverId) { hoverId = id; dirty = true; canvas.style.cursor = h ? 'pointer' : 'grab'; }
    showTip(h, e);
  }
  function onUp(e) {
    delete ptrs[e.pointerId];
    if (pinch) { if (Object.keys(ptrs).length < 2) pinch = null; return; }
    if (dragging) {
      var n = dragging.node, moved = dragging.moved; n.fx = null; n.fy = null; dragging = null;
      if (!moved) {
        if (n.type === 'cong') { if (typeof monitorSeleccionarNodo === 'function') monitorSeleccionarNodo(n.cong); }
        else if (n.type === 'spk') openPop(n, e);
        dirty = true;
      }
      return;
    }
    if (panning) {
      var wasMoved = panning.moved; panning = null; canvas.style.cursor = 'grab';
      if (!wasMoved && MS() && MS().selected && typeof monitorSeleccionarNodo === 'function') monitorSeleccionarNodo('');
      dirty = true;
    }
  }
  function onLeave() { hoverId = null; tip.style.display = 'none'; dirty = true; }
  function setTouchMode(on) { touchMode = on; canvas.style.touchAction = on ? 'none' : 'pan-y'; if (touchBtn) { touchBtn.classList.toggle('on', on); touchBtn.title = on ? 'Gestos activados: mover y acercar el mapa' : 'Toca para mover y acercar el mapa con los dedos'; } }

  /* ---------- panel de ajustes (como el de Obsidian) ---------- */
  function mkPanel() {
    function chk(id, label) { return '<label class="obs-row"><input type="checkbox" data-k="' + id + '"' + (cfg[id] ? ' checked' : '') + '><span>' + label + '</span></label>'; }
    function sld(id, label, min, max, step) { return '<label class="obs-row obs-sl"><span>' + label + '</span><input type="range" data-k="' + id + '" min="' + min + '" max="' + max + '" step="' + step + '" value="' + cfg[id] + '"></label>'; }
    panel.innerHTML = '<div class="obs-sec">Buscar</div><input type="search" class="obs-search" placeholder="Buscar nodo…" aria-label="Buscar nodo">' +
      '<div class="obs-sec">Mostrar</div>' + chk('spk', 'Discursantes') + chk('users', 'Usuarios en línea') + chk('labels', 'Etiquetas') + chk('arrows', 'Flechas') + chk('particles', 'Partículas en vivo') +
      '<div class="obs-sec">Apariencia</div><label class="obs-row obs-sl"><span>Tema</span><select data-k="theme"><option value="dark">Oscuro</option><option value="light">Claro</option></select></label>' +
      sld('nodeSize', 'Tamaño de nodos', 0.6, 1.8, 0.05) + sld('linkW', 'Grosor de enlaces', 0.5, 2.5, 0.05) +
      '<div class="obs-sec">Fuerzas</div>' + sld('center', 'Fuerza central', 0, 2.5, 0.05) + sld('repel', 'Fuerza de repulsión', 0.2, 3, 0.05) + sld('linkDist', 'Distancia de enlaces', 0.4, 2.2, 0.05) +
      '<button type="button" class="obs-reset">Restablecer</button>';
    panel.querySelector('select[data-k="theme"]').value = cfg.theme;
  }
  function applyTheme() {
    var dark = cfg.theme === 'dark';
    wrap.setAttribute('data-obs', dark ? 'dark' : 'light'); D.documentElement.classList.toggle('obs-on', true);
    wrap.style.background = dark ? '#0b0c10' : '#edeff5'; wrap.style.borderColor = dark ? '#22252e' : '';
    dirty = true;
  }

  /* ---------- montaje ---------- */
  var CSS = [
    '.obs-on #monitor-graph{opacity:0;pointer-events:none}',
    '.monitor-graph-wrap{--obs-p:rgba(22,24,31,.92);--obs-t:#e6e9f2;--obs-b:rgba(255,255,255,.12)}',
    '.monitor-graph-wrap[data-obs=light]{--obs-p:rgba(255,255,255,.95);--obs-t:#1d1f27;--obs-b:rgba(0,0,0,.12)}',
    '.monitor-graph-wrap[data-obs=dark] #monitor-graph-empty{color:#9aa3b2}',
    '#obs-canvas{position:absolute;inset:0;width:100%;height:100%;display:block;z-index:1;cursor:grab;-webkit-user-select:none;user-select:none;outline:none}',
    '#monitor-graph-empty{z-index:3}',
    '.obs-btn{position:absolute;z-index:4;width:32px;height:32px;border-radius:10px;border:1px solid var(--obs-b);background:var(--obs-p);color:var(--obs-t);cursor:pointer;display:flex;align-items:center;justify-content:center;font-size:15px;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}',
    '.obs-btn.on{border-color:#4f9dff;color:#4f9dff}',
    '#obs-gear{top:10px;right:10px}#obs-touch{top:10px;right:50px;display:none}',
    '@media (hover:none) and (pointer:coarse){#obs-touch{display:flex}}',
    '#obs-panel{position:absolute;z-index:5;top:50px;right:10px;width:228px;max-width:calc(100% - 20px);max-height:calc(100% - 64px);overflow:auto;padding:10px 12px 12px;border-radius:14px;border:1px solid var(--obs-b);background:var(--obs-p);color:var(--obs-t);font-size:12.5px;-webkit-backdrop-filter:blur(14px);backdrop-filter:blur(14px);display:none;box-shadow:0 12px 36px rgba(0,0,0,.35)}',
    '#obs-panel.open{display:block}',
    '.obs-sec{margin:10px 0 6px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;opacity:.6}.obs-sec:first-child{margin-top:0}',
    '.obs-row{display:flex;align-items:center;gap:8px;padding:3px 0;cursor:pointer}.obs-row input[type=checkbox]{accent-color:#4f9dff;width:15px;height:15px}',
    '.obs-sl{flex-direction:column;align-items:stretch;gap:2px}.obs-sl input[type=range]{width:100%;accent-color:#4f9dff}.obs-sl select{width:100%;padding:5px 6px;border-radius:8px;border:1px solid var(--obs-b);background:transparent;color:inherit;font-size:12.5px}',
    '.obs-search{width:100%;box-sizing:border-box;padding:7px 10px;border-radius:9px;border:1px solid var(--obs-b);background:rgba(127,127,127,.12);color:inherit;font-size:16px;outline:none}',
    '.obs-reset{margin-top:10px;width:100%;padding:7px;border-radius:9px;border:1px solid var(--obs-b);background:transparent;color:inherit;cursor:pointer;font-size:12px}',
    '#obs-tip{position:absolute;z-index:6;display:none;pointer-events:none;padding:6px 9px;border-radius:9px;background:rgba(10,11,15,.92);color:#e6e9f2;font-size:12px;line-height:1.35;max-width:230px;box-shadow:0 6px 18px rgba(0,0,0,.35)}',
    '#obs-pop{position:absolute;z-index:6;display:none;min-width:190px;max-width:250px;padding:10px 12px;border-radius:12px;border:1px solid var(--obs-b);background:var(--obs-p);color:var(--obs-t);font-size:12.5px;box-shadow:0 12px 36px rgba(0,0,0,.4);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px)}',
    '.obs-pop-h{display:flex;justify-content:space-between;align-items:center;gap:8px;font-weight:700;font-size:13.5px}.obs-pop-h button{border:0;background:transparent;color:inherit;cursor:pointer;opacity:.6;font-size:13px}',
    '.obs-pop-s{opacity:.65;margin:2px 0 6px}.obs-pop-row{padding:2px 0}.obs-pop-btn{margin-top:8px;width:100%;padding:6px;border-radius:9px;border:0;background:#0071e3;color:#fff;font-weight:600;cursor:pointer}',
    '#obs-legend{position:absolute;z-index:2;left:12px;bottom:10px;font-size:11.5px;color:#8b93a5;pointer-events:none;text-shadow:0 1px 2px rgba(0,0,0,.35)}',
    '.monitor-graph-wrap[data-obs=light] #obs-legend{color:#6b7385;text-shadow:none}'
  ].join('');

  function legendText() {
    var c = nodes.filter(function (n) { return n.type === 'cong'; }).length, s = nodes.filter(function (n) { return n.type === 'spk'; }).length, u = nodes.filter(function (n) { return n.type === 'user'; }).length;
    var short = cw < 460, cx = links.filter(function (l) { return l.type === 'asig'; }).length;
    legend.textContent = short ? c + ' cong.' + (s ? ' · ' + s + ' disc.' : '') + (u ? ' · ' + u + ' en línea' : '') : c + ' congregaciones' + (s ? ' · ' + s + ' discursantes' : '') + (u ? ' · ' + u + ' en línea' : '') + ' · ' + cx + ' conexiones';
  }
  function resize() {
    var b = wrap.getBoundingClientRect(); dpr = Math.min(2.5, W.devicePixelRatio || 1);
    cw = Math.max(1, Math.round(b.width)); ch = Math.max(1, Math.round(b.height));
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    var bb = vb(), s0 = Math.min(cw / bb.w, ch / bb.h), ox = (cw - bb.w * s0) / 2, oy = (ch - bb.h * s0) / 2;
    S0 = s0; B = { x0: -ox / s0, x1: (cw - ox) / s0, y0: -oy / s0, y1: (ch - oy) / s0 }; sim.alpha = Math.max(sim.alpha, 0.5); dirty = true; if (legend && nodes.length) legendText(); schedule();
  }
  function sync(force) {
    var sg = signature();
    if (force || sg !== lastSig) { lastSig = sg; build(); legendText(); schedule(); }
  }
  function mount() {
    wrap = D.querySelector('.monitor-graph-wrap'); svg = D.getElementById('monitor-graph'); viewEl = D.getElementById('view-monitor');
    if (!wrap || !svg || !viewEl || D.getElementById('obs-canvas')) return !!D.getElementById('obs-canvas');
    var st = D.createElement('style'); st.textContent = CSS; D.head.appendChild(st);
    canvas = D.createElement('canvas'); canvas.id = 'obs-canvas'; canvas.tabIndex = 0; canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Mapa de congregaciones, discursantes y usuarios en línea');
    ctx = canvas.getContext('2d');
    tip = D.createElement('div'); tip.id = 'obs-tip'; pop = D.createElement('div'); pop.id = 'obs-pop'; panel = D.createElement('div'); panel.id = 'obs-panel'; legend = D.createElement('div'); legend.id = 'obs-legend';
    gear = D.createElement('button'); gear.type = 'button'; gear.id = 'obs-gear'; gear.className = 'obs-btn'; gear.title = 'Ajustes del mapa'; gear.setAttribute('aria-label', 'Ajustes del mapa'); gear.textContent = '⚙';
    touchBtn = D.createElement('button'); touchBtn.type = 'button'; touchBtn.id = 'obs-touch'; touchBtn.className = 'obs-btn'; touchBtn.setAttribute('aria-label', 'Activar gestos táctiles'); touchBtn.textContent = '✋';
    [canvas, legend, touchBtn, gear, panel, tip, pop].forEach(function (el) { wrap.appendChild(el); });
    mkPanel(); applyTheme(); setTouchMode(false);
    canvas.addEventListener('pointerdown', onDown); canvas.addEventListener('pointermove', onMove); canvas.addEventListener('pointerup', onUp); canvas.addEventListener('pointercancel', onUp); canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('wheel', function (e) { e.preventDefault(); zoomBy(e.deltaY > 0 ? 0.9 : 1.1, e); }, { passive: false });
    canvas.addEventListener('dblclick', function () { if (typeof monitorResetZoom === 'function') monitorResetZoom(); dirty = true; });
    gear.addEventListener('click', function () { panel.classList.toggle('open'); gear.classList.toggle('on', panel.classList.contains('open')); });
    touchBtn.addEventListener('click', function () { setTouchMode(!touchMode); });
    pop.addEventListener('click', function (e) {
      if (e.target.closest('[data-x]')) closePop();
      else if (e.target.closest('[data-ficha]') && pop._n && typeof openModal === 'function') { var n = pop._n; closePop(); openModal(n.label, n.cong); }
    });
    panel.addEventListener('input', function (e) {
      var t = e.target;
      if (t.classList.contains('obs-search')) {
        search = norm(t.value).trim(); searchSet = null;
        if (search) { searchSet = {}; nodes.forEach(function (n) { if (norm(n.label).indexOf(search) >= 0) searchSet[n.id] = 1; }); if (!Object.keys(searchSet).length) searchSet = { '__none__': 1 }; }
        dirty = true; schedule(); return;
      }
      var k = t.getAttribute('data-k'); if (!k) return;
      cfg[k] = t.type === 'checkbox' ? t.checked : t.type === 'range' ? parseFloat(t.value) : t.value; saveCfg();
      if (k === 'theme') applyTheme();
      if (k === 'spk' || k === 'users') sync(true); else { sim.alpha = Math.max(sim.alpha, 0.5); dirty = true; schedule(); }
    });
    panel.addEventListener('change', function (e) { if (e.target.getAttribute('data-k') === 'theme') { cfg.theme = e.target.value; saveCfg(); applyTheme(); schedule(); } });
    panel.querySelector('.obs-reset').addEventListener('click', function () {
      var keep = { spk: false, users: true, labels: true, arrows: true, particles: true, nodeSize: 1, linkW: 1, repel: 1, linkDist: 1, center: 1, theme: cfg.theme };
      for (var k in keep) cfg[k] = keep[k]; saveCfg(); mkPanel(); sync(true); sim.alpha = 0.8;
    });
    D.addEventListener('mouseover', function (e) { var el = e.target.closest && e.target.closest('.monitor-pop-name[data-arista-origen]'); if (el) { hoverEdge = { o: el.getAttribute('data-arista-origen'), d: el.getAttribute('data-arista-destino') }; dirty = true; schedule(); } });
    D.addEventListener('mouseout', function (e) { var el = e.target.closest && e.target.closest('.monitor-pop-name[data-arista-origen]'); if (el) { hoverEdge = null; dirty = true; } });
    D.addEventListener('fullscreenchange', function () { setTimeout(resize, 120); if (D.fullscreenElement) setTouchMode(true); });
    if (typeof ResizeObserver === 'function') new ResizeObserver(resize).observe(wrap); else W.addEventListener('resize', resize);
    W.addEventListener('discursapp:monitor', function () { sync(false); });
    new MutationObserver(function () { dirty = true; schedule(); }).observe(D.getElementById('monitor-graph-layer') || svg, { childList: true });
    setInterval(function () { sync(false); if (isActive()) { dirty = dirty || false; schedule(); } }, 1500);
    resize(); sync(true);
    return true;
  }
  function boot() {
    /* Se monta solo al abrir la pestaña del monitor y con la página ya hidratada:
       tocar el DOM antes provocaría un error de hidratación de React. */
    function attempt() {
      var v = D.getElementById('view-monitor');
      if (!v || !v.classList.contains('active')) return false;
      if (D.readyState !== 'complete' || (W.performance && performance.now() < 4000)) return false;
      return mount();
    }
    var mo = null, iv = setInterval(function () { if (attempt()) { clearInterval(iv); if (mo) mo.disconnect(); } }, 400);
    var v0 = D.getElementById('view-monitor');
    if (v0 && typeof MutationObserver === 'function') {
      mo = new MutationObserver(function () { if (attempt()) { clearInterval(iv); mo.disconnect(); } });
      mo.observe(v0, { attributes: true, attributeFilter: ['class'] });
    }
  }
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot); else boot();
  W.__obsGrafoApi = { sync: function () { sync(true); }, state: function () { return { nodes: nodes, links: links, cfg: cfg }; } };
})();

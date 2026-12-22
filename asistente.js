/* Asistente local de DiscursApp: responde con los datos ya cargados en la app.
   Sin IA activada no usa red ni servicios externos. Con IA (Google Gemini, opcional)
   solo salen la pregunta y los datos relevantes a ella. Solo lectura: nunca edita la hoja. */
(function () {
  'use strict';
  var W = typeof window !== 'undefined' ? window : globalThis;

  /* ---------- utilidades ---------- */
  function norm(s) {
    if (typeof W.normalizeStr === 'function') {
      try { return String(W.normalizeStr(s == null ? '' : s)).toLowerCase().trim(); } catch (e) {}
    }
    return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  }
  function clean(s) { return norm(s).replace(/[^a-z0-9ñ\s]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  var MESES = (W.MESES && W.MESES.length === 12) ? W.MESES : ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
  var STOP = {};
  ('de del la el los las en a al que quien quienes cual cuales cuando cuantos cuantas como donde por para con y o un una unos unas es son hay esta este estos estas mes proximo proximos siguiente ' +
   'telefono numero celular whatsapp contacto encargado coordinador horario hora tiene tienen dime dame muestrame mostrar ver lista listar listado informacion info datos sobre mi me se lo le ' +
   'disponible disponibles libre libres asignado asignados asignacion asignaciones discurso discursos discursante discursantes orador oradores tema temas bosquejo bosquejos congregacion congregaciones ' +
   'anciano ancianos siervo siervos ministerial ministeriales hoy ahora semana pasado pasados ultimo ultimos proxima agenda calendario salida salidas visita visitas va vienen viene habla hablan ' +
   'todos todas todo toda puede pueden puedo hacer cuanto total resumen nota notas anotacion anotaciones observacion observaciones adicional adicionales verificar revisar ficha cantico canticos cancion canciones vendra vendran venir visitara visitan visitaran llega llegara ira iran sale salen saldra salida salidas donde nos recibe recibira recibimos semana semanas fin dia dias meses ano anos dentro ayer redacta redactame mensaje whatsapp recordatorio plantilla compara comparar sustituto reemplazo').split(' ').forEach(function (w) { STOP[w] = 1; });

  var DIAS = ['domingo', 'lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado'];
  MESES.forEach(function (m) { STOP[clean(m)] = 1; }); DIAS.forEach(function (d) { STOP[d] = 1; STOP[d + 's'] = 1; });
  var MES_ALT = MESES.map(clean).concat(['setiembre']).join('|');
  var ACT = /(no (puede|podra|estara|disponible|asist|viaj)|ocupad|trabaj|viaj|evento|actividad|reunion|asamblea|congreso|boda|cita\b|compromiso|cumple|ausente|fuera|vacacion|examen|hospital|operacion|cirug|turno|guardia|clase|visita|salida|pautad|programad)/;
  var ABBR = { ene: 'enero', feb: 'febrero', mar: 'marzo', abr: 'abril', may: 'mayo', jun: 'junio', jul: 'julio', ago: 'agosto', sep: 'septiembre', sept: 'septiembre', set: 'septiembre', oct: 'octubre', nov: 'noviembre', dic: 'diciembre' };
  /* «disponibles en ene» → «disponibles en enero»: solo si la abreviatura va tras una preposición o un número */
  function expandAbbr(t) {
    return String(t == null ? '' : t).replace(/(\b(?:en|de|del|para|durante|desde|hasta|a)\s+|\b\d{1,2}\s*(?:de\s+)?)(ene|feb|mar|abr|may|jun|jul|ago|sept?|set|oct|nov|dic)\b\.?/gi, function (m, pre, ab) { return pre + ABBR[ab.toLowerCase()]; });
  }
  function plain(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
  function mkDate(y, m, d) { var x = new Date(y, m, d); return (x.getMonth() === m && x.getDate() === d) ? x : null; }
  function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
  function isoDay(d) { function z(n) { return (n < 10 ? '0' : '') + n; } return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); }
  function monthIdx(w) { w = clean(w); if (w === 'setiembre') w = 'septiembre'; for (var i = 0; i < 12; i++) if (clean(MESES[i]) === w) return i; return -1; }
  function fmtLong(d) { try { return d.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return d.toDateString(); } }
  function detectDate(p) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var Y = today.getFullYear(), m;
    function infer(mi, d, yy) { var dt = mkDate(yy || Y, mi, d); if (!dt) return null; if (!yy && dt < today) dt = mkDate(Y + 1, mi, d); return dt; }
    for (var i = 0; i < 12; i++) {
      m = p.match(new RegExp('\\b(\\d{1,2})\\s*(?:de\\s+)?' + clean(MESES[i]) + '(?:\\s*(?:de|del)?\\s*(\\d{4}))?'));
      if (m) { var r = infer(i, +m[1], m[2] ? +m[2] : 0); if (r) return r; }
    }
    m = p.match(/\b(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?:\s*[\/\-.]\s*(\d{2,4}))?(?!\d)/);
    if (m) {
      var dd = +m[1], mm = +m[2], yy = m[3] ? (+m[3] < 100 ? 2000 + (+m[3]) : +m[3]) : 0;
      if (mm >= 1 && mm <= 12 && dd >= 1 && dd <= 31) { var r2 = infer(mm - 1, dd, yy); if (r2) return r2; }
    }
    if (/\bhoy\b/.test(p)) return today;
    if (/\bpasado manana\b/.test(p)) { var t3 = new Date(today); t3.setDate(t3.getDate() + 2); return t3; }
    if (/\bmanana\b/.test(p)) { var t = new Date(today); t.setDate(t.getDate() + 1); return t; }
    m = p.match(/\b(?:en|dentro de)\s+(\d{1,3})\s+dias?\b/);
    if (m) { var t4 = new Date(today); t4.setDate(t4.getDate() + (+m[1])); return t4; }
    for (var k = 0; k < 7; k++) {
      if (new RegExp('\\b' + DIAS[k] + '\\b').test(p)) {
        var t2 = new Date(today), diff = (k - t2.getDay() + 7) % 7;
        if (/\b(?:proxim[oa]|que viene|siguiente|otro)\b/.test(p) && diff === 0) diff = 7;
        else if (/\bel otro\b/.test(p) && diff > 0) diff += 7;
        t2.setDate(t2.getDate() + diff); return t2;
      }
    }
    return null;
  }
  function segsOf(n) { return String(n == null ? '' : n).split(/\r?\n|;|\.(?=\s|$)/).map(function (t) { return t.trim(); }).filter(Boolean); }
  function scanNotes(notas, date) {
    var out = { strong: [], soft: [] };
    if (!notas || String(notas).trim() === '—') return out;
    var mi = date.getMonth(), d = date.getDate(), Y = date.getFullYear(), mName = clean(MESES[mi]), wd = DIAS[date.getDay()];
    segsOf(notas).forEach(function (seg) {
      var n = plain(seg).replace(/,/g, ' '), strong = false, other = false, m;
      var re = new RegExp('(\\d{1,2})\\s*(?:de\\s+)?(' + MES_ALT + ')\\b', 'g');
      while ((m = re.exec(n))) { if (monthIdx(m[2]) === mi && +m[1] === d) strong = true; else other = true; }
      var rn = /(\d{1,2})\s*[\/\-.]\s*(\d{1,2})(?!\d)/g;
      while ((m = rn.exec(n))) { if (+m[2] >= 1 && +m[2] <= 12 && +m[1] <= 31) { if (+m[1] === d && +m[2] === mi + 1) strong = true; else other = true; } }
      var rg = /\bdel?\s*(\d{1,2})(?:\s*de\s*([a-z]+))?\s*(?:al?|hasta(?:\s*el)?)\s*(\d{1,2})(?:\s*de\s*([a-z]+))?/g;
      while ((m = rg.exec(n))) {
        var a = +m[1], b = +m[3], m1 = m[2] ? monthIdx(m[2]) : -1, m2 = m[4] ? monthIdx(m[4]) : -1;
        if (m1 < 0 && m2 < 0) { if (new RegExp('\\b' + mName + '\\b').test(n)) { m1 = m2 = mi; } else continue; }
        else if (m1 < 0) m1 = m2; else if (m2 < 0) m2 = m1;
        var st = mkDate(Y, m1, a), en = mkDate(Y, m2, b);
        if (!st || !en) continue;
        if (en < st) en = mkDate(Y + 1, m2, b);
        if (en && date >= st && date <= en) strong = true; else other = true;
      }
      if (strong) { out.strong.push(seg); return; }
      var soft = !other && new RegExp('\\b' + mName + '\\b').test(n);
      if (!soft && !other && new RegExp('\\b' + wd + 's?\\b').test(n) && ACT.test(n)) soft = true;
      if (soft) out.soft.push(seg);
    });
    return out;
  }
  function notesMonth(notas, mi) {
    if (!notas || String(notas).trim() === '—') return [];
    var mName = clean(MESES[mi]);
    return segsOf(notas).filter(function (seg) { return new RegExp('\\b' + mName + '\\b').test(plain(seg)); });
  }
  function estadoMes(s, mi) {
    var d = s.disponibilidad || {}, r = '';
    Object.keys(d).forEach(function (k) { if (clean(k) === clean(MESES[mi])) r = clean(d[k]); });
    return r;
  }
  function eventsOn(date) {
    var evs = [], iso = isoDay(date);
    try { evs = typeof W.cargarEventos === 'function' ? (W.cargarEventos() || []) : []; } catch (e) {}
    return evs.filter(function (e) { return e && e.fechaInicio && iso >= e.fechaInicio && iso <= (e.fechaFin || e.fechaInicio); });
  }
  function evLine(e) { return 'Evento del calendario: <b>' + esc(e.nombre) + '</b>' + (e.tipo ? ' (' + esc(e.tipo) + ')' : '') + (e.bloquea ? ' · bloquea asignaciones' : '') + (e.notas ? ' — ' + esc(e.notas) : ''); }

  function speakers() {
    var list = Array.isArray(W.globalSpeakers) ? W.globalSpeakers : [];
    var seen = {}, out = [];
    list.forEach(function (s) {
      if (!s || !s.nombre) return;
      var k = norm(s.nombre) + '|' + norm(s.congregacion);
      if (seen[k]) return; seen[k] = 1; out.push(s);
    });
    return out;
  }
  function congNames() {
    var set = {}, out = [];
    function add(n) { n = String(n || '').trim(); if (n.length < 3) return; var k = norm(n); if (!set[k]) { set[k] = 1; out.push(n); } }
    try { (W.registeredCongs ? Array.from(W.registeredCongs) : []).forEach(add); } catch (e) {}
    try { (W.destinationCongs ? Array.from(W.destinationCongs) : []).forEach(add); } catch (e) {}
    try { Object.keys(W.contactsMap || {}).forEach(function (k) { add((W.contactsMap[k] || {}).displayName || k); }); } catch (e) {}
    speakers().forEach(function (s) { add(s.congregacion); });
    return out;
  }
  function cantOf(sp, n) { var c = sp && sp.canticos ? sp.canticos[String(n)] : ''; return c ? String(c) : ''; }
  function contactOf(cong) {
    var m = W.contactsMap || {};
    return m[norm(cong)] || null;
  }
  function assignments() {
    var out = [];
    try {
      if (typeof W.getAsignacionesConFecha === 'function') return W.getAsignacionesConFecha() || [];
    } catch (e) {}
    (W.allAssignments || []).forEach(function (a) { out.push(a); });
    return out;
  }
  function fmtDate(d) {
    if (!(d instanceof Date) || isNaN(d)) return '—';
    var o = { weekday: 'short', day: 'numeric', month: 'short' };
    if (d.getFullYear() !== new Date().getFullYear()) o.year = 'numeric';
    try { return d.toLocaleDateString('es-ES', o).replace(/\./g, ''); } catch (e) { return d.toDateString(); }
  }
  function themeTitle(n) {
    var t = (W.themesMap || {})[String(n)];
    return t ? String(t) : '';
  }
  function telLink(t) {
    t = String(t || '').trim();
    if (!t || t === '—') return '';
    var digits = t.replace(/[^\d+]/g, '');
    return digits.length >= 7 ? '<a href="tel:' + esc(digits) + '">' + esc(t) + '</a>' : esc(t);
  }
  function limitList(items, max) {
    return items.join('');
  }

  /* ---------- datos extendidos de toda la app (solo lectura) ---------- */
  function ratingVal(nombre, cong) {
    var r = (W.speakerRatings || {})[String(nombre) + '|' + String(cong)];
    return r ? String(r) : 'B';
  }
  function ratingLabel(v) {
    var opts = W.RATING_OPTIONS || [];
    for (var i = 0; i < opts.length; i++) if (opts[i] && opts[i].val === v) return opts[i].label || v;
    return String(v || '');
  }
  function blockInfo(n) {
    var b = (W.blockedThemes || {})[String(n)];
    if (!b) return '';
    if (typeof b === 'string') return b && b !== '1' ? 'bloqueado — ' + b : 'bloqueado';
    var parts = [];
    if (b.fromMonth === 'TODOS') parts.push('bloqueado todos los meses');
    else if (b.fromMonth) parts.push('bloqueado desde ' + b.fromMonth);
    else parts.push('bloqueado');
    if (b.reason) parts.push('motivo: ' + b.reason);
    return parts.join(' · ');
  }
  var RATING_SCORE = { 'A+': 100, 'A': 92, 'A-': 85, 'B+': 78, 'B': 70, 'B-': 60, 'C+': 50, 'C': 40, 'C-': 30, 'NR': -100, 'ND': -100 };
  function ratingScore(v) {
    v = String(v || 'B').trim().toUpperCase();
    return Object.prototype.hasOwnProperty.call(RATING_SCORE, v) ? RATING_SCORE[v] : 70;
  }
  function isBlockedInMonth(n, mi) {
    var k = String(n), b = (W.blockedThemes || {})[k];
    if (!b) return false;
    if (typeof W.isThemeBlockedForMonth === 'function' && mi >= 0 && mi < 12) {
      try { return !!W.isThemeBlockedForMonth(k, MESES[mi]); } catch (e) {}
    }
    if (typeof b === 'string') return true;
    if (b.fromMonth === 'TODOS') return true;
    if (!b.fromMonth) return true;
    var bi = monthIdx(b.fromMonth);
    if (mi < 0 || mi > 11 || bi < 0) return true;
    return mi >= bi;
  }
  function themeHolders(n) {
    var k = String(n);
    return speakers().filter(function (s) { return (s.temas || []).map(String).indexOf(k) >= 0; }).length;
  }
  function absencesOf(sp) {
    if (!sp) return [];
    var nm = clean(sp.nombre), cg = clean(sp.congregacion);
    return absList().filter(function (a) { return clean(a.nombre) === nm && (!a.origen || clean(a.origen) === cg); });
  }
  function waDigits(tel) {
    var d = String(tel || '').replace(/\D/g, '');
    if (d.length === 10 && /^(809|829|849)/.test(d)) d = '1' + d;
    return d.length >= 10 ? d : '';
  }
  function fillReminder(a, sp, destContact) {
    var tpl = reminderTemplate();
    if (!tpl || !a) return '';
    var dest = a.destino || '', mat = matrizActual();
    var c = destContact || contactOf(dest) || contactOf(mat) || {};
    var tema = a.temaNum ? '#' + a.temaNum + (themeTitle(a.temaNum) ? ' - ' + themeTitle(a.temaNum) : '') : 'por confirmar';
    var cn = cantOf(sp, a.temaNum);
    if (cn) tema += ' (Cántico ' + cn + ')';
    var fecha = a._date ? fmtLong(a._date) : (a.fecha || 'por confirmar');
    var hora = (a.hora && a.hora !== '—') ? a.hora : (c.horario || 'por confirmar');
    var enc = encargadoDe(mat) || encargadoDe(dest) || (c.encargado || '');
    return tpl
      .replace(/\{hermano\}|\{nombre\}/gi, a.nombre || (sp ? sp.nombre : ''))
      .replace(/\{tema\}/gi, tema)
      .replace(/\{fecha\}/gi, fecha)
      .replace(/\{hora\}/gi, hora)
      .replace(/\{congregacion\}/gi, dest || mat || '')
      .replace(/\{encargado\}/gi, enc || '');
  }
  function sustTxt(v) {
    var p = String(v || '').split('|');
    return p[0] + (p[1] ? ' (' + p[1] + ')' : '');
  }
  function absList() {
    var ab = W.speakerAbsences || {}, out = [];
    Object.keys(ab).forEach(function (k) {
      var p = String(k).split('|'), inf = ab[k] || {};
      out.push({
        key: k, nombre: p[0] || k, origen: p[1] || '', destino: p[2] || '', fecha: p[3] || '', tema: p[4] || '',
        motivo: inf.motivo || '', sustituto: inf.sustituto || '', temaSust: inf.temaSust || '', date: inf.date || ''
      });
    });
    return out;
  }
  function absCtx(a) {
    var l = a.nombre + ' (' + (a.origen || '?') + (a.destino ? '→' + a.destino : '') + ')';
    if (a.fecha) l += ' · ' + a.fecha;
    if (a.tema) l += ' · tema ' + a.tema + (themeTitle(a.tema) ? ' ' + themeTitle(a.tema) : '');
    if (a.motivo) l += ' · motivo: ' + a.motivo;
    if (a.sustituto) l += ' · sustituto: ' + sustTxt(a.sustituto);
    if (a.temaSust) l += ' · tema del sustituto: ' + a.temaSust + (themeTitle(a.temaSust) ? ' ' + themeTitle(a.temaSust) : '');
    return l;
  }
  function absBody(a) {
    return '<b>' + esc(a.nombre) + '</b> <span class="dsa-dim">· ' + esc(a.origen || '') + (a.destino ? ' → ' + esc(a.destino) : '') + (a.fecha ? ' · ' + esc(a.fecha) : '') + '</span>' +
      (a.tema ? '<br><span class="dsa-dim">Tema: #' + esc(a.tema) + (themeTitle(a.tema) ? ' ' + esc(themeTitle(a.tema)) : '') + '</span>' : '') +
      (a.motivo ? '<br><span class="dsa-dim">Motivo: ' + esc(a.motivo) + '</span>' : '') +
      (a.sustituto ? '<br>Sustituido por <b>' + esc(sustTxt(a.sustituto)) + '</b>' + (a.temaSust ? ' <span class="dsa-dim">· tema #' + esc(a.temaSust) + (themeTitle(a.temaSust) ? ' ' + esc(themeTitle(a.temaSust)) : '') + '</span>' : '') : '');
  }
  function absLine(a) { return '<li>' + absBody(a) + '</li>'; }
  function eventsAll() {
    var evs = [];
    try { evs = (typeof W.cargarEventos === 'function' ? W.cargarEventos() : []) || []; } catch (e) {}
    return evs.filter(function (e) { return e && e.fechaInicio; });
  }

  /* ---------- detección de entidades ---------- */
  function detectMonth(q) {
    var now = new Date(), m = now.getMonth();
    if (/\bproximo mes\b|\bmes que viene\b|\bsiguiente mes\b/.test(q)) return { idx: (m + 1) % 12, explicit: true };
    if (/\bmes pasado\b|\bmes anterior\b/.test(q)) return { idx: (m + 11) % 12, explicit: true };
    if (/\beste mes\b|\bmes actual\b/.test(q)) return { idx: m, explicit: true };
    var rel = q.match(/\b(?:en|dentro de)\s+(\d{1,2})\s+mes(?:es)?\b/);
    if (rel) return { idx: (m + (+rel[1])) % 12, explicit: true };
    for (var i = 0; i < 12; i++) if (new RegExp('\\b' + clean(MESES[i]) + '\\b').test(q)) return { idx: i, explicit: true };
    return { idx: m, explicit: false };
  }
  function detectCong(q) {
    var best = null, bestScore = 0;
    congNames().forEach(function (name) {
      var n = clean(name);
      if (!n) return;
      var score = 0;
      if (new RegExp('(^|\\s)' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\\s|$)').test(q)) score = 100 + n.length;
      else {
        var toks = n.split(' ').filter(function (t) { return t.length >= 3 && t !== 'congregacion'; });
        if (toks.length && toks.every(function (t) { return (' ' + q + ' ').indexOf(' ' + t + ' ') >= 0; })) score = 10 + toks.join('').length;
      }
      if (score > bestScore) { bestScore = score; best = name; }
    });
    return best;
  }
  function removeCong(q, cong) {
    if (!cong) return q;
    var n = clean(cong);
    var out = (' ' + q + ' ').split(' ' + n + ' ').join(' ');
    if (out === ' ' + q + ' ') n.split(' ').forEach(function (t) { out = out.split(' ' + t + ' ').join(' '); });
    return out.replace(/\s+/g, ' ').trim();
  }
  function detectSpeakers(q) {
    var qt = q.split(' ').filter(Boolean), qset = {};
    qt.forEach(function (t) { qset[t] = 1; });
    var res = [];
    speakers().forEach(function (s) {
      var toks = clean(s.nombre).split(' ').filter(function (t) { return t.length >= 3 && !STOP[t]; });
      if (!toks.length) return;
      var hit = toks.filter(function (t) { return qset[t]; }).length;
      if (hit) res.push({ s: s, hit: hit, full: hit === toks.length, n: toks.length });
    });
    if (!res.length) {
      var qtoks = qt.filter(function (t) { return t.length >= 4 && !STOP[t] && !/^\d+$/.test(t); });
      if (!qtoks.length) return [];
      var best = 3, cands = [];
      speakers().forEach(function (sp) {
        var bd = 3;
        clean(sp.nombre).split(' ').filter(function (t) { return t.length >= 4 && !STOP[t]; }).forEach(function (nt) {
          qtoks.forEach(function (qk) { var d = lev(nt, qk), lim = nt.length >= 7 ? 2 : 1; if (d <= lim && d < bd) bd = d; });
        });
        if (bd < 3) { if (bd < best) { best = bd; cands = [sp]; } else if (bd === best) cands.push(sp); }
      });
      if (cands.length) cands.fuzzy = true;
      return cands;
    }
    var maxHit = Math.max.apply(null, res.map(function (r) { return r.hit; }));
    res = res.filter(function (r) { return r.hit === maxHit; });
    var fulls = res.filter(function (r) { return r.full; });
    if (fulls.length) res = fulls;
    return res.map(function (r) { return r.s; });
  }
  function roleLabel(role) {
    return role === 'anciano' ? 'ancianos' : role === 'publicador' ? 'publicadores' : 'siervos ministeriales';
  }
  function roleFilter(q) {
    if (/\bancian/.test(q)) return 'anciano';
    if (/ministerial|\bsiervo/.test(q)) return 'siervo';
    if (/publicador/.test(q)) return 'publicador';
    return '';
  }
  function rolMatch(rol, role) {
    if (!role) return true;
    var r = clean(rol || '');
    if (role === 'anciano') return /ancian/.test(r);
    if (role === 'siervo') return /ministerial|siervo/.test(r);
    if (role === 'publicador') return /publicador/.test(r);
    return true;
  }

  /* ---------- respuestas ---------- */
  var CHIPS = ['Disponibles este mes', 'Próximos discursos', 'Bosquejos', 'Estadísticas', 'Contactos', 'PDF de discursos', '¿Qué puedes hacer?'];

  function matrizActual() {
    var m = String(W.matrizCong || '').trim();
    if (!m) { try { m = (localStorage.getItem(W.MATRIZ_KEY || 'circ16_matriz_cong') || '').trim(); } catch (e) {} }
    return m;
  }
  function encargadoDe(cong) {
    var c = contactOf(cong), e = c && c.encargado ? String(c.encargado).trim() : '';
    return /^(no (registrado|definido)|—|-)?$/i.test(e) ? '' : e;
  }
  function saludo() {
    var m = matrizActual(), out = 'Hola 👋';
    if (!m) out += '<br>Aún no hay una congregación matriz seleccionada.';
    else if (!Object.keys(W.contactsMap || {}).length) out += '<br>Congregación matriz: <b>' + esc(m) + '</b> (los contactos aún no están cargados).';
    else {
      var e = encargadoDe(m);
      out += '<br>Encargado de discursos de <b>' + esc(m) + '</b>: ' + (e ? '<b>' + esc(e) + '</b>' : 'no registrado');
    }
    return out + '<br><span class="dsa-dim">Pregúntame por disponibilidad, discursos, contactos, bosquejos, estadísticas, notas o conteos. Escribe «ayuda» para ver ejemplos.</span>';
  }

  function helpText() {
    var iaNote = (typeof ai !== 'undefined' && ai && ai.on) ? '<li><b>IA:</b> escribe con tus propias palabras; la IA (Gemini, en la nube) entiende cada pregunta y la traduce a estos mismos datos — solo salen los datos relevantes a tu pregunta, nunca el dataset completo</li>' : '';
    return '<b>Puedo responder con los datos cargados en la app:</b><ul>' + iaNote +
      '<li>Disponibles: <i>«discursantes disponibles en marzo»</i>, <i>«ancianos disponibles este mes de Aguayo»</i></li>' +
      '<li>Recomendar: <i>«recomiéndame un orador para el 20 de diciembre»</i> (ordena por tiempo sin discursar y sugiere bosquejos)</li>' +
      '<li>Revisar: <i>«revisa los conflictos de enero»</i>, <i>«resumen de esta semana»</i></li>' +
      '<li>Combinar: <i>«ancianos disponibles en marzo con el bosquejo 45 y el cántico 88»</i></li>' +
      '<li>Seguimiento: después de una pregunta, <i>«¿y su teléfono?»</i>, <i>«¿y en enero?»</i>, <i>«¿y de Castillo?»</i></li>' +
      '<li>Visitas: <i>«¿quién vendrá a Aguayo el 20 de diciembre?»</i>, <i>«salidas de Aguayo en enero»</i>, <i>«quién viene este fin de semana»</i></li>' +
      '<li>Agenda: <i>«próximos discursos»</i>, <i>«quién discursa en abril»</i>, <i>«salidas de Aguayo»</i></li>' +
      '<li>Personas: <i>«teléfono de Juan Pérez»</i>, <i>«ficha de Juan Pérez de Aguayo»</i> (con la congregación si hay nombres repetidos)</li>' +
      '<li>Fecha concreta: <i>«¿Juan Pérez de Aguayo puede el 14 de marzo?»</i> (revisa hoja, salidas, calendario y notas), <i>«quién puede el sábado 14 de marzo»</i></li>' +
      '<li>Notas: <i>«notas de Juan Pérez de Aguayo»</i>, <i>«discursantes con notas»</i>, <i>«notas de Aguayo»</i></li>' +
      '<li>Congregaciones: <i>«encargado de Aguayo»</i>, <i>«horario de Aguayo»</i></li>' +
      '<li>Bosquejos y cánticos: <i>«indícame los bosquejos»</i>, <i>«catálogo de bosquejos»</i>, <i>«temas bloqueados»</i>, <i>«tema 45»</i>, <i>«cánticos de Juan Pérez de Aguayo»</i>, <i>«quiénes tienen la canción 88»</i>, <i>«cántico 88 en Aguayo»</i>, <i>«cánticos más usados»</i>, <i>«lista de cánticos»</i></li>' +
      '<li><b>Toda la app:</b> con la IA pide en tus palabras lo que necesites de cualquier sección (oradores, fichas, contactos, bosquejos y bloqueos, cánticos, calificaciones, ausencias, eventos, estadísticas, recordatorios): filtra solo lo relevante a tu pregunta y nunca envía el dataset completo</li>' +
      '<li>Conteos: <i>«cuántos ministeriales hay»</i>, <i>«cuántos ancianos en Aguayo»</i>, <i>«cuántas congregaciones»</i>, <i>«lista de congregaciones»</i>, <i>«cuántos discursantes hay»</i></li>' +
      '<li>Buscar en todo: <i>«busca viaje»</i> (notas), <i>«bosquejos sobre la familia»</i>, <i>«de quién es el 849-754-5533»</i>, <i>«busca asamblea»</i>; filtra con <i>«busca boda ancianos de Aguayo»</i></li>' +
      '<li>Estado: <i>«temas bloqueados»</i>, <i>«calificaciones»</i>, <i>«cuántas ausencias hay»</i>, <i>«contactos»</i>, <i>«próximos eventos»</i>, <i>«eventos de marzo»</i>, <i>«estadísticas»</i>, <i>«recordatorio»</i></li>' +
      '<li>PDF: <i>«pdf de discursos»</i> (próximos), <i>«pdf de discursos de marzo»</i>, <i>«pdf de todos los discursos»</i>: solicitados por la matriz y los de la matriz solicitados por otras congregaciones</li>' +
      '<li>No disponibles: <i>«quiénes no pueden en febrero»</i>, <i>«no disponibles en marzo de Aguayo»</i></li>' +
      '<li>Historial: <i>«quién lleva más tiempo sin discursar»</i>, <i>«quién ha discursado más veces»</i>, <i>«discursos pasados de Aguayo»</i></li>' +
      '<li>Resumen: <i>«resumen»</i></li></ul>';
  }

  function ansDisponibles(q, mes, cong, role) {
    var mName = MESES[mes.idx], mKey = clean(mName);
    var list = speakers().filter(function (s) {
      if (cong && clean(s.congregacion) !== clean(cong)) return false;
      if (role && !rolMatch(s.rol, role)) return false;
      var d = s.disponibilidad || {}, ok = false;
      Object.keys(d).forEach(function (k) { if (clean(k) === mKey && clean(d[k]) === 'disponible') ok = true; });
      return ok;
    });
    var head = 'Disponibles en <b>' + esc(mName) + '</b>' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleLabel(role) : '');
    if (!list.length) return head + ': ninguno.';
    var by = {};
    list.forEach(function (s) { (by[s.congregacion] = by[s.congregacion] || []).push(s); });
    var items = [];
    Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      items.push('<li class="dsa-grp">' + esc(c) + ' (' + by[c].length + ')</li>');
      by[c].sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (s) {
        var nh = notesMonth(s.notas, mes.idx);
        items.push('<li>' + esc(s.nombre) + (s.rol && !role ? ' <span class="dsa-dim">· ' + esc(s.rol) + '</span>' : '') + (hasNotes(s) ? ' 📝' : '') +
          (nh.length ? '<br><span class="dsa-dim">⚠ Nota: «' + esc(nh.join(' / ')) + '»</span>' : '') + '</li>');
      });
    });
    return head + ': <b>' + list.length + '</b><ul>' + limitList(items, 45) + '</ul>';
  }

  function asigLine(a) {
    var t = a.temaNum ? ' · tema ' + esc(a.temaNum) + (themeTitle(a.temaNum) ? ' (' + esc(themeTitle(a.temaNum)) + ')' : '') : '';
    var cn = cantOf(spOf(a.nombre, a.origen), a.temaNum); if (cn) t += ' · ♪ ' + esc(cn);
    var h = a.hora && a.hora !== '—' ? ' · ' + esc(a.hora) : '';
    return '<li><b>' + esc(a._date ? fmtDate(a._date) : a.fecha) + '</b> — ' + esc(a.nombre) + ' <span class="dsa-dim">(' + esc(a.origen) + ')</span> → ' + esc(a.destino) + t + h + '</li>';
  }
  function ansAsignaciones(q, mes, cong, spk) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var past = /\bhistorial\b|\bpasad|\bultim|\banterior/.test(q);
    var ym = String(q || '').match(/\b(20\d{2})\b/), targetYear = ym ? +ym[1] : 0;
    var list = assignments().filter(function (a) {
      if (!a._date) return false;
      if (cong && clean(a.destino) !== clean(cong) && clean(a.origen) !== clean(cong)) return false;
      if (spk && clean(a.nombre) !== clean(spk.nombre)) return false;
      if (mes.explicit) return a._date.getMonth() === mes.idx && (!targetYear || a._date.getFullYear() === targetYear);
      if (targetYear) return a._date.getFullYear() === targetYear;
      return past ? a._date < today : a._date >= today;
    });
    list.sort(function (a, b) { return past ? b._date - a._date : a._date - b._date; });
    var head = (past ? 'Discursos pasados' : 'Discursos') + (mes.explicit ? ' de <b>' + esc(MESES[mes.idx]) + (targetYear ? ' ' + targetYear : '') + '</b>' : targetYear ? ' de <b>' + targetYear + '</b>' : (past ? '' : ' próximos')) + (cong ? ' · ' + esc(cong) : '') + (spk ? ' · ' + esc(spk.nombre) : '');
    if (!list.length) return head + ': no hay registros.';
    return head + ': <b>' + list.length + '</b><ul>' + limitList(list.map(asigLine), 15) + '</ul>';
  }

  var pickSets = [], pending = null;
  function hasNotes(s) { var n = String(s.notas == null ? '' : s.notas).trim(); return n && n !== '—' && n !== '-'; }
  function notesHtml(s) {
    return hasNotes(s)
      ? '<div class="dsa-notes"><b>Notas adicionales:</b><br>' + esc(String(s.notas).trim()).replace(/\r?\n/g, '<br>') + '</div>'
      : '<div class="dsa-dim">Sin notas adicionales.</div>';
  }
  function pickList(cands, q, head, ctx) {
    var id = pickSets.push({ c: cands, q: q, ctx: ctx || {} }) - 1; pending = id;
    var items = cands.map(function (s, i) {
      var tel = s.telefono && s.telefono !== '—' ? ' · ' + esc(s.telefono) : '';
      return '<li><button type="button" class="dsa-pick" data-set="' + id + '" data-i="' + i + '">' + esc(s.nombre) + '</button> <span class="dsa-dim">· ' + esc(s.congregacion) + ' · ' + esc(s.rol || 'Anciano') + tel + '</span></li>';
    });
    return head + '<ul>' + items.join('') + '</ul><span class="dsa-dim">Toca uno o escribe la congregación.</span>';
  }
  function elegir(id, i) {
    var set = pickSets[id];
    if (!set || !set.c[i]) return null;
    pending = null; last.spk = set.c[i]; last.raw = set.q; last.cong = '';
    return { label: set.c[i].nombre + ' · ' + set.c[i].congregacion, html: ficha(set.c[i], set.q, set.ctx) };
  }

  function ansPersona(s, q) {
    var wantContact = /telefon|numero|celular|whatsapp|llamar|contacto|correo|email/.test(q);
    var wantAsig = /asign|discurs|proxim|cuando|agenda|salida/.test(q);
    var wantDisp = /disponib|libre/.test(q);
    var wantNotes = /nota|anotacion|observacion/.test(q);
    var wantTemas = /tema|bosquejo|cantic|cancion/.test(q);
    var out = '<b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.rol || 'Anciano') + ' · ' + esc(s.congregacion) + '</span><br>';
    var rval = ratingVal(s.nombre, s.congregacion);
    var hasOwnRating = !!(W.speakerRatings || {})[String(s.nombre) + '|' + String(s.congregacion)];
    out += 'Calificación: <b>' + esc(ratingLabel(rval)) + '</b>' + (hasOwnRating ? '' : ' <span class="dsa-dim">(por defecto)</span>') + '<br>';
    if (/ausent|ausenc|\bfaltas?\b|sustitut/.test(q)) return out + ansAusencias('', '', s);
    if (wantNotes && !wantContact && !wantAsig && !wantDisp) return out + notesHtml(s);
    if (wantTemas && !wantContact && !wantAsig && !wantDisp) {
      var tl = (s.temas || []).map(function (t) { return Number(t); }).filter(function (t) { return !isNaN(t); }).sort(function (a, b) { return a - b; });
      return out + 'Bosquejos (' + tl.length + '):' + (tl.length ? '<ul>' + limitList(tl.map(function (t) { return '<li><b>' + t + '</b>' + (cantOf(s, t) ? ' · ♪ Cántico <b>' + esc(cantOf(s, t)) + '</b>' : '') + (themeTitle(t) ? ' <span class="dsa-dim">· ' + esc(themeTitle(t)) + '</span>' : '') + '</li>'; }), 30) + '</ul>' : ' ninguno.<br>') + notesHtml(s);
    }
    var tel = telLink(s.telefono), mail = s.email && s.email !== '—' ? esc(s.email) : '';
    out += 'Teléfono: ' + (tel || '—') + (mail ? '<br>Email: ' + mail : '') + '<br>';
    if (wantContact && !wantAsig && !wantDisp) return out + notesHtml(s);
    var d = s.disponibilidad || {}, disp = [], asg = [];
    MESES.forEach(function (m) {
      Object.keys(d).forEach(function (k) {
        if (clean(k) !== clean(m)) return;
        var v = clean(d[k]);
        if (v === 'disponible') disp.push(m); else if (v === 'asignado') asg.push(m);
      });
    });
    if (!wantAsig) {
      out += 'Disponible: ' + (disp.length ? esc(disp.join(', ')) : '—') + '<br>';
      if (asg.length) out += 'Asignado: ' + esc(asg.join(', ')) + '<br>';
    }
    if (!wantDisp) {
      var temas = (s.temas || []).map(function (t) { return Number(t); }).filter(function (t) { return !isNaN(t); });
      if (!wantAsig && temas.length) out += 'Bosquejos (' + temas.length + ', ♪ = cántico): ' + esc(temas.map(function (t) { return t + (cantOf(s, t) ? ' (♪' + cantOf(s, t) + ')' : ''); }).join(', ')) + '<br>';
      var mine = assignments().filter(function (a) { return clean(a.nombre) === clean(s.nombre) && clean(a.origen) === clean(s.congregacion); }).sort(function (a, b) { return a._date - b._date; });
      var today = new Date(); today.setHours(0, 0, 0, 0);
      var up = mine.filter(function (a) { return a._date >= today; }), old = mine.filter(function (a) { return a._date < today; });
      if (up.length) out += 'Próximos discursos:<ul>' + limitList(up.map(asigLine), 6) + '</ul>';
      else if (old.length) out += 'Último discurso:<ul>' + asigLine(old[old.length - 1]) + '</ul>';
      else out += 'Sin discursos registrados.<br>';
    }
    return out + notesHtml(s);
  }

  function ansNotas(cong) {
    var list = speakers().filter(function (s) { return hasNotes(s) && (!cong || clean(s.congregacion) === clean(cong)); });
    var head = 'Discursantes con notas' + (cong ? ' · ' + esc(cong) : '');
    if (!list.length) return head + ': ninguno.';
    list.sort(function (a, b) { return a.congregacion.localeCompare(b.congregacion, 'es') || a.nombre.localeCompare(b.nombre, 'es'); });
    var items = list.map(function (s) {
      return '<li><b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.congregacion) + '</span><br>' + esc(String(s.notas).trim()).replace(/\r?\n/g, '<br>') + '</li>';
    });
    return head + ': <b>' + list.length + '</b><ul>' + limitList(items, 20) + '</ul>';
  }

  function checkDate(s, date, skipEvents) {
    var mi = date.getMonth(), r = { hard: [], soft: [], ok: [], estado: estadoMes(s, mi) };
    var today = new Date(); today.setHours(0, 0, 0, 0);
    if (date < today) r.soft.push('La fecha ya pasó.');
    if (!r.estado) r.soft.push('La hoja no tiene dato de disponibilidad para ' + esc(MESES[mi]) + '.');
    else if (r.estado === 'disponible') r.ok.push('Hoja: disponible en ' + esc(MESES[mi]) + '.');
    else if (r.estado === 'asignado') r.hard.push('Hoja: ya figura <b>asignado</b> en ' + esc(MESES[mi]) + '.');
    else r.hard.push('Hoja: figura «' + esc(r.estado) + '» en ' + esc(MESES[mi]) + '.');
    assignments().filter(function (a) { return a._date && clean(a.nombre) === clean(s.nombre) && clean(a.origen) === clean(s.congregacion); }).forEach(function (a) {
      var diff = Math.round((a._date - date) / 864e5);
      if (diff === 0) r.hard.push('Ya tiene un discurso ese día: → ' + esc(a.destino) + (a.temaNum ? ' (tema ' + esc(a.temaNum) + ')' : '') + '.');
      else if (Math.abs(diff) <= 6) r.hard.push('Tiene otra salida el ' + esc(fmtDate(a._date)) + ' → ' + esc(a.destino) + ' (' + Math.abs(diff) + ' día(s) de diferencia; la app lo marca como conflicto de semana).');
    });
    if (!skipEvents) eventsOn(date).forEach(function (e) { (e.bloquea ? r.hard : r.soft).push(evLine(e)); });
    var sc = scanNotes(s.notas, date);
    sc.strong.forEach(function (t) { r.hard.push('Nota que menciona esa fecha: «' + esc(t) + '»'); });
    sc.soft.forEach(function (t) { r.soft.push('Nota que menciona el mes o el día (verifica): «' + esc(t) + '»'); });
    return r;
  }
  function verdict(r) {
    if (r.hard.length) return '🔴 <b>No recomendable</b>';
    if (r.soft.length) return '🟡 <b>Verificar antes de asignar</b>';
    if (r.estado === 'disponible') return '🟢 <b>Disponible</b>, sin conflictos en la hoja, el calendario ni las notas';
    return '🟡 <b>Verificar</b>';
  }
  function ansPersonaFecha(s, date) {
    var r = checkDate(s, date);
    var out = '<b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.rol || 'Anciano') + ' · ' + esc(s.congregacion) + '</span><br>Fecha: <b>' + esc(fmtLong(date)) + '</b><br>' + verdict(r) + '<ul>';
    r.hard.forEach(function (t) { out += '<li>🔴 ' + t + '</li>'; });
    r.soft.forEach(function (t) { out += '<li>🟡 ' + t + '</li>'; });
    r.ok.forEach(function (t) { out += '<li>🟢 ' + t + '</li>'; });
    return out + '</ul>' + notesHtml(s);
  }
  function ansPersonaMes(s, mes) {
    var mi = mes.idx, est = estadoMes(s, mi), hits = notesMonth(s.notas, mi);
    var out = '<b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.rol || 'Anciano') + ' · ' + esc(s.congregacion) + '</span><br>';
    out += 'En <b>' + esc(MESES[mi]) + '</b>: ' + (est ? esc(est) : 'sin dato en la hoja') + '<br>';
    if (hits.length) out += '<div class="dsa-notes">⚠ Las notas mencionan ' + esc(MESES[mi]) + ':<br>' + hits.map(function (t) { return '«' + esc(t) + '»'; }).join('<br>') + '</div>';
    return out + notesHtml(s);
  }
  function ansDisponiblesFecha(date, cong, role) {
    var mi = date.getMonth(), cands = speakers().filter(function (s) {
      if (cong && clean(s.congregacion) !== clean(cong)) return false;
      if (role && !rolMatch(s.rol, role)) return false;
      return true;
    });
    var disp = cands.filter(function (s) { return estadoMes(s, mi) === 'disponible'; });
    var head = 'Disponibilidad el <b>' + esc(fmtLong(date)) + '</b>' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleLabel(role) : '') + '<br>';
    var evs = eventsOn(date);
    evs.forEach(function (e) { head += '⚠ ' + evLine(e) + '<br>'; });
    if (!disp.length) return head + 'Nadie figura como disponible en ' + esc(MESES[mi]) + ' en la hoja.';
    var green = [], yellow = [], red = [];
    disp.forEach(function (s) {
      var c = checkDate(s, date, true), row = { s: s, c: c };
      (c.hard.length ? red : (c.soft.length ? yellow : green)).push(row);
    });
    function srt(a, b) { return a.s.congregacion.localeCompare(b.s.congregacion, 'es') || a.s.nombre.localeCompare(b.s.nombre, 'es'); }
    function line(x, withWhy) {
      var why = withWhy ? '<br><span class="dsa-dim">' + x.c.hard.concat(x.c.soft).join('<br>') + '</span>' : '';
      return '<li>' + esc(x.s.nombre) + ' <span class="dsa-dim">· ' + esc(x.s.congregacion) + '</span>' + (hasNotes(x.s) && !withWhy ? ' 📝' : '') + why + '</li>';
    }
    var out = head;
    out += '🟢 Sin alertas: <b>' + green.length + '</b>' + (green.length ? '<ul>' + limitList(green.sort(srt).map(function (x) { return line(x, false); }), 30) + '</ul>' : '<br>');
    if (yellow.length) out += '🟡 Verificar: <b>' + yellow.length + '</b><ul>' + limitList(yellow.sort(srt).map(function (x) { return line(x, true); }), 15) + '</ul>';
    if (red.length) out += '🔴 Con conflicto: <b>' + red.length + '</b><ul>' + limitList(red.sort(srt).map(function (x) { return line(x, true); }), 10) + '</ul>';
    if (green.some(function (x) { return hasNotes(x.s); })) out += '<span class="dsa-dim">📝 tiene notas adicionales; pregunta por su nombre para leerlas.</span>';
    return out;
  }
  function ansAsigFecha(date, cong) {
    var list = assignments().filter(function (a) { return a._date && sameDay(a._date, date) && (!cong || clean(a.origen) === clean(cong) || clean(a.destino) === clean(cong)); });
    var out = 'Discursos el <b>' + esc(fmtLong(date)) + '</b>' + (cong ? ' · ' + esc(cong) : '') + ': ';
    out += list.length ? '<b>' + list.length + '</b><ul>' + limitList(list.map(asigLine), 20) + '</ul>' : 'no hay registros.';
    eventsOn(date).forEach(function (e) { out += '<br>⚠ ' + evLine(e); });
    return out;
  }
  /* ---------- visitas / salidas por congregación y período ---------- */
  function detectRange(p) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    function addD(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
    var mon = addD(today, -((today.getDay() + 6) % 7));
    if (/\besta semana\b/.test(p)) return { start: mon, end: addD(mon, 6), label: 'esta semana' };
    if (/\bproxima semana\b|\bsemana que viene\b|\bsiguiente semana\b/.test(p)) return { start: addD(mon, 7), end: addD(mon, 13), label: 'la próxima semana' };
    if (/\bfin de semana\b/.test(p)) {
      var sat = today.getDay() === 0 ? addD(today, -1) : addD(today, (6 - today.getDay() + 7) % 7);
      return { start: sat, end: addD(sat, 1), label: 'este fin de semana' };
    }
    return null;
  }
  function dirVerb(q0) {
    if (/\bsale\b|\bsalen\b|\bsaldr|\bsalidas?\b/.test(q0)) return 'orig';
    if (/\bvendr|\bvien|\bvenir\b|\bvisit|\bllega|\brecib/.test(q0)) return 'dest';
    return 'any';
  }
  function dirOf(q0, cong) {
    var n = clean(cong).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (new RegExp('\\b(de|desde)\\s+(la\\s+)?(congregacion\\s+)?' + n + '\\b').test(q0)) return 'orig';
    if (new RegExp('\\b(a|en|para|hacia)\\s+(la\\s+)?(congregacion\\s+)?' + n + '\\b').test(q0)) return 'dest';
    return dirVerb(q0);
  }
  function yearForMonth(idx, yearOpt) {
    if (yearOpt) return yearOpt;
    var today = new Date(), ys = {}; today.setHours(0, 0, 0, 0);
    assignments().forEach(function (a) { if (a._date && a._date.getMonth() === idx) ys[a._date.getFullYear()] = 1; });
    var arr = Object.keys(ys).map(Number).sort();
    return arr.filter(function (y) { return new Date(y, idx + 1, 0) >= today; })[0] || (idx >= today.getMonth() ? today.getFullYear() : today.getFullYear() + 1);
  }
  function asigCard(a) {
    var sp = spOf(a.nombre, a.origen), cn = cantOf(sp, a.temaNum);
    var tema = a.temaNum ? '#' + esc(a.temaNum) + (themeTitle(a.temaNum) ? ' · ' + esc(themeTitle(a.temaNum)) : '') + (cn ? ' · ♪ Cántico <b>' + esc(cn) + '</b>' : '') : 'tema no indicado';
    var tel = sp ? telLink(sp.telefono) : '';
    return '<b>' + esc(fmtLong(a._date)) + '</b>' + (a.hora && a.hora !== '—' ? ' · ' + esc(a.hora) : '') + '<br>' +
      'Orador: <b>' + esc(a.nombre) + '</b>' + (sp ? ' <span class="dsa-dim">· ' + esc(sp.rol || 'Anciano') + '</span>' : '') + '<br>' +
      'De: ' + esc(a.origen) + ' → Discursa en: <b>' + esc(a.destino) + '</b><br>' +
      'Discurso: ' + tema + (tel ? '<br>Teléfono: ' + tel : '');
  }
  function ansVisita(q0, spec, cong, dir, spks) {
    var matriz = matrizActual(), assumed = false;
    if (!cong && dir !== 'any') {
      if (!matriz) return 'Indica la congregación (por ejemplo «quién viene a Aguayo el 20 de diciembre») o selecciona la matriz en la app.';
      cong = matriz; assumed = true;
    }
    var m = cong ? clean(cong) : '';
    var base = assignments().filter(function (a) {
      if (!a._date) return false;
      if (m) {
        var d = clean(a.destino) === m, o = clean(a.origen) === m;
        if (dir === 'dest' ? !d : dir === 'orig' ? !o : !(d || o)) return false;
      }
      if (spks && spks.length && !spks.some(function (x) { return clean(a.nombre) === clean(x.nombre) && clean(a.origen) === clean(x.congregacion); })) return false;
      return true;
    }).sort(function (a, b) { return a._date - b._date; });
    var today = new Date(), lo, hi, per; today.setHours(0, 0, 0, 0);
    if (spec.kind === 'day') { lo = hi = spec.date; per = 'el <b>' + esc(fmtLong(spec.date)) + '</b>'; }
    else if (spec.kind === 'range') { lo = spec.start; hi = spec.end; per = esc(spec.label) + ' (' + esc(fmtDate(spec.start)) + ' al ' + esc(fmtDate(spec.end)) + ')'; }
    else if (spec.kind === 'month') { var y = yearForMonth(spec.idx, spec.year); lo = new Date(y, spec.idx, 1); hi = new Date(y, spec.idx + 1, 0); per = 'en <b>' + esc(MESES[spec.idx]) + ' ' + y + '</b>'; }
    else { lo = today; hi = null; per = '(próximos)'; }
    var list = base.filter(function (a) { return a._date >= lo && (!hi || a._date <= hi || sameDay(a._date, hi)); });
    if (spec.kind === 'day') list = base.filter(function (a) { return sameDay(a._date, spec.date); });
    var what = dir === 'dest' ? 'Visitas a' : dir === 'orig' ? 'Salidas de' : 'Discursos de/en';
    var who = spks && spks.length ? ' · ' + esc(spks[0].nombre) : '';
    var head = (cong ? what + ' <b>' + esc(cong) + '</b>' + (assumed ? ' <span class="dsa-dim">(matriz)</span>' : '') : 'Discursos') + who + ' ' + per + ':';
    var out = head;
    
    if (list.length) {
      out += ' <b>' + list.length + '</b><br>';
      out += list.length <= 3 ? list.map(asigCard).join('<hr class="dsa-hr">') : '<ul>' + limitList(list.map(asigLine), 20) + '</ul>';
    } else {
      out += ' <b>no hay discursos registrados</b>.';
      var ref = hi || lo, nxt = base.filter(function (a) { return a._date > ref; })[0], prv = base.filter(function (a) { return a._date < lo; }).pop();
      if (nxt || prv) {
        out += '<br>' + (nxt ? 'Siguiente registrado:<ul>' + asigLine(nxt) + '</ul>' : '') + (prv ? 'Anterior registrado:<ul>' + asigLine(prv) + '</ul>' : '');
      }
      if (spec.kind === 'day') out += '<span class="dsa-dim">Para ver quién puede esa fecha: «quién puede el ' + spec.date.getDate() + ' de ' + MESES[spec.date.getMonth()].toLowerCase() + '».</span>';
    }
    if (spec.kind === 'day') eventsOn(spec.date).forEach(function (e) { out += '<br>⚠ ' + evLine(e); });
    return out;
  }
  function ansPersonaAsigFecha(s, date) {
    var mine = assignments().filter(function (a) { return a._date && clean(a.nombre) === clean(s.nombre) && clean(a.origen) === clean(s.congregacion); }).sort(function (a, b) { return a._date - b._date; });
    var hit = mine.filter(function (a) { return sameDay(a._date, date); });
    var out = '<b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.rol || 'Anciano') + ' · ' + esc(s.congregacion) + '</span><br>';
    if (hit.length) return out + hit.map(asigCard).join('<hr class="dsa-hr">');
    out += 'No tiene discurso registrado el <b>' + esc(fmtLong(date)) + '</b>.';
    var nx = mine.filter(function (a) { return a._date > date; })[0], pv = mine.filter(function (a) { return a._date < date; }).pop();
    if (nx) out += '<br>Siguiente:<ul>' + asigLine(nx) + '</ul>';
    if (pv) out += 'Anterior:<ul>' + asigLine(pv) + '</ul>';
    return out;
  }

  /* ---------- búsqueda por cántico ---------- */
  function songQuery(q0) {
    var m = q0.match(/\b(?:cantico|canticos|cancion|canciones|can)\b(.*)$/);
    if (!m) return null;
    var r = m[1].match(/^\s*(?:(?:de|del|la|el|los|las|numero|num|no|n)\s+)*(\d{1,3})((?:\s*(?:,|y|o|e)\s*\d{1,3})*)/);
    if (!r) return null;
    var nums = [r[1]].concat((r[2] || '').match(/\d{1,3}/g) || []).map(function (x) { return String(parseInt(x, 10)); });
    return nums.filter(function (x, i) { return nums.indexOf(x) === i; });
  }
  function shortTitle(n) { var t = themeTitle(n); return t ? (t.length > 60 ? t.slice(0, 57) + '...' : t) : ''; }
  function haveSongs() { return speakers().some(function (x) { return x.canticos && Object.keys(x.canticos).length; }); }
  var NOSONGS = 'Aún no hay cánticos cargados. Sincroniza Google Sheets (o vuelve a cargar el Excel) para leer las columnas «Can.».';
  function ansCantico(nums, tm, cong, role) {
    if (!haveSongs()) return NOSONGS;
    var set = {}; nums.forEach(function (n) { set[n] = 1; });
    var rows = [], total = 0;
    speakers().forEach(function (x) {
      if (cong && clean(x.congregacion) !== clean(cong)) return;
      if (role && !rolMatch(x.rol, role)) return;
      var hits = Object.keys(x.canticos || {}).filter(function (t) { return set[String(parseInt(x.canticos[t], 10))] && (!tm || String(t) === String(tm)); }).sort(function (a, b) { return a - b; });
      if (hits.length) { rows.push({ s: x, hits: hits }); total += hits.length; }
    });
    var head = (nums.length > 1 ? 'Cánticos <b>' + esc(nums.join(', ')) + '</b>' : 'Cántico <b>' + esc(nums[0]) + '</b>') + (tm ? ' · bosquejo ' + esc(tm) : '') + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleLabel(role) : '');
    if (!rows.length) return head + ': nadie lo tiene registrado.';
    var by = {};
    rows.forEach(function (r) { (by[r.s.congregacion] = by[r.s.congregacion] || []).push(r); });
    var items = [];
    Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      items.push('<li class="dsa-grp">' + esc(c) + ' (' + by[c].length + ')</li>');
      by[c].sort(function (a, b) { return a.s.nombre.localeCompare(b.s.nombre, 'es'); }).forEach(function (r) {
        items.push('<li><b>' + esc(r.s.nombre) + '</b>' + (r.s.rol && !role ? ' <span class="dsa-dim">· ' + esc(r.s.rol) + '</span>' : '') + '<br>' + r.hits.map(function (t) {
          return '#' + esc(t) + (shortTitle(t) ? ' ' + esc(shortTitle(t)) : '') + (nums.length > 1 ? ' <span class="dsa-dim">(♪' + esc(r.s.canticos[t]) + ')</span>' : '');
        }).join('<br>') + '</li>');
      });
    });
    return head + ': <b>' + rows.length + '</b> discursante(s) · <b>' + total + '</b> bosquejo(s)<ul>' + limitList(items, 60) + '</ul>';
  }
  function ansCanticosTop(cong) {
    if (!haveSongs()) return NOSONGS;
    var cnt = {};
    speakers().forEach(function (x) {
      if (cong && clean(x.congregacion) !== clean(cong)) return;
      Object.keys(x.canticos || {}).forEach(function (t) {
        var c = String(parseInt(x.canticos[t], 10)); (cnt[c] = cnt[c] || { b: 0, sp: {} }); cnt[c].b++; cnt[c].sp[clean(x.nombre) + '|' + clean(x.congregacion)] = 1;
      });
    });
    var arr = Object.keys(cnt).map(function (c) { return { c: c, b: cnt[c].b, d: Object.keys(cnt[c].sp).length }; }).sort(function (a, b) { return b.b - a.b || b.d - a.d || a.c - b.c; }).slice(0, 10);
    return 'Cánticos más usados' + (cong ? ' · ' + esc(cong) : '') + ':<ul>' + arr.map(function (x) { return '<li>♪ <b>' + esc(x.c) + '</b> — ' + x.b + ' bosquejo(s), ' + x.d + ' discursante(s)</li>'; }).join('') + '</ul>';
  }

  function ficha(s, q, ctx) {
    ctx = ctx || {};
    var wc = /telefon|numero|celular|whatsapp|llamar|contacto|correo|email/.test(q);
    var wa = /asign|discurs|proxim|cuando|agenda|salida/.test(q);
    var wd = /disponib|libre/.test(q);
    var askWhere = /donde|\bira\b|\bva\b|\bvan\b|discursar|habl|presenta|\bdara\b|tiene (un )?discurso|tiene programad/.test(q);
    if (ctx.date && askWhere && !wd && !/pued|podr|ocupad|libre|conflicto/.test(q)) return ansPersonaAsigFecha(s, ctx.date);
    if (ctx.date && !(wc && !wd) && !(wa && !wd && !/pued|podr|ocupad|actividad|conflicto|compromiso|pautad|tiene algo/.test(q))) return ansPersonaFecha(s, ctx.date);
    if (!ctx.date && ctx.mes && ctx.mes.explicit && wd && !wa) return ansPersonaMes(s, ctx.mes);
    return ansPersona(s, q);
  }

  function ansCong(cong, q) {
    var c = contactOf(cong), all = speakers().filter(function (s) { return clean(s.congregacion) === clean(cong); });
    var out = '<b>' + esc(cong) + '</b><br>';
    out += 'Encargado: ' + esc(c && c.encargado ? c.encargado : 'No registrado') + '<br>';
    out += 'Teléfono: ' + (c ? (telLink(c.telefono) || '—') : '—') + '<br>';
    out += 'Horario: ' + esc(c && c.horario ? c.horario : '—') + '<br>';
    if (!/telefon|encargado|horario|hora|contacto|coordinador|numero|celular/.test(q) || /discursant|orador|lista/.test(q)) {
      out += 'Discursantes: <b>' + all.length + '</b>';
      if (all.length && all.length <= 25) out += '<ul>' + all.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).map(function (s) { return '<li>' + esc(s.nombre) + ' <span class="dsa-dim">· ' + esc(s.rol || '') + '</span></li>'; }).join('') + '</ul>';
    }
    return out;
  }

  function ansTema(num) {
    var title = themeTitle(num);
    var holders = speakers().filter(function (s) { return (s.temas || []).some(function (t) { return Number(t) === Number(num); }); });
    var asg = assignments().filter(function (a) { return Number(a.temaNum) === Number(num); }).sort(function (a, b) { return b._date - a._date; });
    var out = '<b>Tema ' + esc(num) + '</b>' + (title ? ': ' + esc(title) : '') + '<br>';
    var blk = blockInfo(num);
    if (blk) out += '🔒 <b>Bloqueo:</b> ' + esc(blk) + '<br>';
    out += 'Lo tienen <b>' + holders.length + '</b> discursante(s)';
    if (holders.length) out += '<ul>' + limitList(holders.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).map(function (s) { return '<li>' + esc(s.nombre) + ' <span class="dsa-dim">· ' + esc(s.congregacion) + '</span>' + (cantOf(s, num) ? ' · ♪ Cántico <b>' + esc(cantOf(s, num)) + '</b>' : '') + '</li>'; }), 15) + '</ul>';
    if (asg.length) out += 'Últimas veces presentado:<ul>' + limitList(asg.map(asigLine), 4) + '</ul>';
    return out;
  }

  function ansStats(cong) {
    var sp = filtSp(cong, ''), cs = {}, byCong = {};
    sp.forEach(function (s) {
      cs[clean(s.congregacion)] = 1;
      var c = s.congregacion || '—';
      var g = byCong[c] = byCong[c] || { n: 0, a: 0, m: 0, p: 0, o: 0 };
      g.n++;
      var r = clean(s.rol || '');
      if (/ancian/.test(r)) g.a++; else if (/ministerial|siervo/.test(r)) g.m++; else if (/publicador/.test(r)) g.p++; else g.o++;
    });
    function rc(re) { return sp.filter(function (s) { return re.test(clean(s.rol || '')); }).length; }
    var anc = rc(/ancian/), min = rc(/ministerial|siervo/), pub = rc(/publicador/), otro = sp.length - anc - min - pub;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var asgsAll = assignments();
    var asgs = cong ? asgsAll.filter(function (a) { return clean(a.origen) === clean(cong) || clean(a.destino) === clean(cong); }) : asgsAll;
    var up = asgs.filter(function (a) { return a._date >= today; }).length;
    var evs = eventsAll();
    var stored = Object.keys(W.speakerRatings || {}).length;
    var out = 'Discursantes' + (cong ? ' de <b>' + esc(cong) + '</b>' : '') + ': <b>' + sp.length + '</b> (ancianos: ' + anc + ' · siervos ministeriales: ' + min + ' · publicadores: ' + pub + (otro > 0 ? ' · otros: ' + otro : '') + ')<br>' +
      'Congregaciones con discursantes: <b>' + Object.keys(cs).length + '</b><br>Discursos próximos registrados: <b>' + up + '</b>' +
      (evs.length ? '<br>Eventos en el calendario: <b>' + evs.length + '</b>' : '') +
      (stored ? '<br>Discursantes con calificación propia: <b>' + stored + '</b>' : '');
    // Por congregación (roles)
    var cgs = Object.keys(byCong).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    if (cgs.length) out += '<br><b>Por congregación:</b><ul>' + limitList(cgs.map(function (c) {
      var g = byCong[c];
      return '<li><b>' + esc(c) + '</b>: ' + g.n + ' discursante(s) <span class="dsa-dim">(ancianos ' + g.a + ', siervos ' + g.m + ', publicadores ' + g.p + (g.o ? ', otros ' + g.o : '') + ')</span></li>';
    }), 20) + '</ul>';
    // Envíos y recibos por congregación
    var flow = {}, flowList = cong ? [cong] : congNames();
    flowList.forEach(function (c) { flow[clean(c)] = { name: c, env: 0, rec: 0 }; });
    asgs.forEach(function (a) {
      var ko = clean(a.origen), kd = clean(a.destino);
      if (ko) { if (!flow[ko]) flow[ko] = { name: a.origen, env: 0, rec: 0 }; flow[ko].env++; }
      if (kd) { if (!flow[kd]) flow[kd] = { name: a.destino, env: 0, rec: 0 }; flow[kd].rec++; }
    });
    var fl = Object.keys(flow).map(function (k) { return flow[k]; }).filter(function (x) { return x.env || x.rec; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    if (fl.length) out += '<b>Envíos y recibos por congregación:</b><ul>' + limitList(fl.map(function (x) {
      return '<li><b>' + esc(x.name) + '</b>: ' + x.env + ' salida(s) · ' + x.rec + ' recibo(s)</li>';
    }), 20) + '</ul>';
    // Temas más usados
    var tcnt = {};
    asgs.forEach(function (a) { var n = parseInt(a.temaNum, 10); if (!isNaN(n)) tcnt[String(n)] = (tcnt[String(n)] || 0) + 1; });
    var tks = Object.keys(tcnt).sort(function (a, b) { return tcnt[b] - tcnt[a] || parseInt(a, 10) - parseInt(b, 10); });
    if (tks.length) out += '<b>Bosquejos más solicitados:</b><ul>' + limitList(tks.map(function (n) {
      return '<li><b>#' + esc(n) + '</b>' + (themeTitle(n) ? ' ' + esc(themeTitle(n)) : '') + ' — ' + tcnt[n] + ' asignación(es)</li>';
    }), 20) + '</ul>';
    // Oradores más activos
    var acnt = {};
    asgs.forEach(function (a) {
      var k = clean(a.nombre) + '|' + clean(a.origen);
      var x = acnt[k] = acnt[k] || { nombre: a.nombre, origen: a.origen, n: 0 };
      x.n++;
    });
    var aks = Object.keys(acnt).sort(function (a, b) { return acnt[b].n - acnt[a].n || acnt[a].nombre.localeCompare(acnt[b].nombre, 'es'); });
    if (aks.length) out += '<b>Discursantes más activos:</b><ul>' + limitList(aks.map(function (k) {
      var x = acnt[k];
      return '<li><b>' + esc(x.nombre) + '</b> <span class="dsa-dim">· ' + esc(x.origen) + '</span> — ' + x.n + (x.n === 1 ? ' discurso' : ' discursos') + '</li>';
    }), 20) + '</ul>';
    // Cánticos más usados
    var songCnt = {};
    sp.forEach(function (s) { Object.keys(s.canticos || {}).forEach(function (t) { var c = parseInt(s.canticos[t], 10); if (!isNaN(c)) songCnt[c] = (songCnt[c] || 0) + 1; }); });
    var sks = Object.keys(songCnt).map(Number).sort(function (a, b) { return songCnt[b] - songCnt[a] || a - b; });
    if (sks.length) out += '<b>Cánticos más usados:</b><ul>' + limitList(sks.map(function (c) { return '<li>♪ <b>' + c + '</b> — ' + songCnt[c] + ' bosquejo(s)</li>'; }), 20) + '</ul>';
    // Estado adicional
    var cat = W.themesMap || {}, bk = Object.keys(W.blockedThemes || {}).length, ab = absList().length;
    var rcnt = {};
    sp.forEach(function (s) { var v = ratingVal(s.nombre, s.congregacion); rcnt[v] = (rcnt[v] || 0) + 1; });
    var rks = (W.RATING_OPTIONS || []).filter(function (o) { return rcnt[o.val]; }).map(function (o) { return esc(o.label) + ': ' + rcnt[o.val]; });
    out += '<b>Más datos de la app:</b><ul>' +
      '<li>Bosquejos en el catálogo: <b>' + Object.keys(cat).length + '</b> · bloqueados: <b>' + bk + '</b></li>' +
      '<li>Ausencias registradas: <b>' + ab + '</b></li>' +
      '<li>Contactos de congregaciones: <b>' + Object.keys(W.contactsMap || {}).length + '</b></li>' +
      (rks.length ? '<li>Calificaciones: ' + rks.join(' · ') + '</li>' : '') +
      '<li>Recordatorios: plantilla de mensaje ' + (reminderTemplate() ? 'disponible' : 'no guardada') + '</li></ul>';
    return out;
  }

  /* ---------- respuestas añadidas: no disponibles, conteos, ranking, historial ---------- */
  function filtSp(cong, role) {
    return speakers().filter(function (s) {
      if (cong && clean(s.congregacion) !== clean(cong)) return false;
      if (role && !rolMatch(s.rol, role)) return false;
      return true;
    });
  }
  function roleTxt(role) { return role === 'anciano' ? 'ancianos' : role ? 'siervos ministeriales' : ''; }
  function ansNoDisponibles(mes, cong, role) {
    var mi = mes.idx, mName = MESES[mi], nodata = 0;
    var list = filtSp(cong, role).filter(function (s) {
      var e = estadoMes(s, mi);
      if (!e) { nodata++; return false; }
      return e !== 'disponible';
    });
    var head = 'No disponibles en <b>' + esc(mName) + '</b>' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleTxt(role) : '');
    var tail = nodata ? '<br><span class="dsa-dim">' + nodata + ' sin dato en la hoja para ' + esc(mName) + '.</span>' : '';
    if (!list.length) return head + ': ninguno.' + tail;
    var by = {}, items = [];
    list.forEach(function (s) { (by[s.congregacion] = by[s.congregacion] || []).push(s); });
    Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      items.push('<li class="dsa-grp">' + esc(c) + ' (' + by[c].length + ')</li>');
      by[c].sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (s) {
        var nh = notesMonth(s.notas, mi);
        items.push('<li>' + esc(s.nombre) + ' <span class="dsa-dim">· ' + esc(estadoMes(s, mi)) + '</span>' + (nh.length ? '<br><span class="dsa-dim">Nota: «' + esc(nh.join(' / ')) + '»</span>' : '') + '</li>');
      });
    });
    return head + ': <b>' + list.length + '</b><ul>' + limitList(items, 45) + '</ul>' + tail;
  }
  function lastTalk(s, before) {
    var best = null;
    assignments().forEach(function (a) {
      if (!a._date || a._date > before) return;
      if (clean(a.nombre) !== clean(s.nombre) || clean(a.origen) !== clean(s.congregacion)) return;
      if (!best || a._date > best) best = a._date;
    });
    return best;
  }
  function ansSinDiscursar(cong, role) {
    var today = startOfDay(new Date());
    var rows = filtSp(cong, role).map(function (s) {
      var d = lastTalk(s, today);
      return { s: s, d: d, days: d ? Math.round((today - d) / 864e5) : null };
    });
    rows.sort(function (a, b) {
      if (a.days == null && b.days == null) return a.s.nombre.localeCompare(b.s.nombre, 'es');
      if (a.days == null) return -1; if (b.days == null) return 1; return b.days - a.days;
    });
    var head = 'Más tiempo sin discursar' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleTxt(role) : '');
    if (!rows.length) return head + ': no hay discursantes.';
    var items = rows.map(function (r) {
      return '<li><b>' + esc(r.s.nombre) + '</b> <span class="dsa-dim">(' + esc(r.s.congregacion) + ')</span> — ' + (r.days == null ? 'sin salidas registradas' : 'hace ' + r.days + ' días (' + esc(fmtDate(r.d)) + ')') + '</li>';
    });
    return head + ':<ul>' + items.join('') + '</ul><span class="dsa-dim">Solo cuenta las salidas registradas en la app.</span>';
  }
  function ansRanking(cong, role) {
    var cnt = {}, today = startOfDay(new Date());
    assignments().forEach(function (a) {
      if (!a._date || a._date > today) return;
      var k = clean(a.nombre) + '|' + clean(a.origen);
      (cnt[k] = cnt[k] || { n: 0, nombre: a.nombre, cong: a.origen }).n++;
    });
    var okSp = {}; filtSp(cong, role).forEach(function (s) { okSp[clean(s.nombre) + '|' + clean(s.congregacion)] = 1; });
    var rows = Object.keys(cnt).filter(function (k) { return okSp[k]; }).map(function (k) { return cnt[k]; }).sort(function (a, b) { return b.n - a.n || a.nombre.localeCompare(b.nombre, 'es'); });
    var head = 'Quiénes han discursado más veces' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleTxt(role) : '');
    if (!rows.length) return head + ': no hay discursos pasados registrados.';
    return head + ':<ul>' + rows.map(function (r) { return '<li><b>' + esc(r.nombre) + '</b> <span class="dsa-dim">(' + esc(r.cong) + ')</span> — ' + r.n + (r.n === 1 ? ' discurso' : ' discursos') + '</li>'; }).join('') + '</ul>';
  }
  function ansConteo(cong, role) {
    var sp = filtSp(cong, ''), el = sp.filter(function (s) { return rolMatch(s.rol, 'anciano'); }).length;
    var mi = sp.filter(function (s) { return rolMatch(s.rol, 'siervo'); }).length;
    var pb = sp.filter(function (s) { return rolMatch(s.rol, 'publicador'); }).length;
    var ot = sp.length - el - mi - pb;
    var n = role === 'anciano' ? el : role === 'siervo' ? mi : role === 'publicador' ? pb : sp.length;
    var lbl = role === 'anciano' ? (n === 1 ? 'anciano' : 'ancianos') : role === 'siervo' ? (n === 1 ? 'siervo ministerial' : 'siervos ministeriales') : role === 'publicador' ? (n === 1 ? 'publicador' : 'publicadores') : (n === 1 ? 'discursante' : 'discursantes');
    return 'Hay <b>' + n + '</b> ' + lbl + (cong ? ' en <b>' + esc(cong) + '</b>' : '') + '.' +
      (role ? '' : '<br><span class="dsa-dim">Ancianos: ' + el + ' · Siervos ministeriales: ' + mi + ' · Publicadores: ' + pb + (ot > 0 ? ' · Otros: ' + ot : '') + '</span>');
  }
  function ansCongs() {
    var names = congNames().sort(function (a, b) { return a.localeCompare(b, 'es'); }), mz = matrizActual();
    if (!names.length) return 'Aún no hay congregaciones cargadas.';
    var items = names.map(function (c) {
      var n = filtSp(c, '').length, e = encargadoDe(c);
      return '<li><b>' + esc(c) + '</b>' + (mz && clean(c) === clean(mz) ? ' <span class="dsa-dim">(matriz)</span>' : '') + ' <span class="dsa-dim">· ' + n + ' discursante(s)' + (e ? ' · ' + esc(e) : '') + '</span></li>';
    });
    return 'Congregaciones: <b>' + names.length + '</b><ul>' + limitList(items, 40) + '</ul>';
  }
  function fallbackHtml(date, mes, cong) {
    var sug = [];
    if (cong) { sug.push('Encargado de ' + cong); sug.push('Salidas de ' + cong); }
    if (date) { sug.push('Quién puede el ' + fmtLong(date)); sug.push('Recomiéndame un orador para el ' + fmtLong(date)); }
    else if (mes && mes.explicit) { sug.push('Disponibles en ' + MESES[mes.idx]); sug.push('No disponibles en ' + MESES[mes.idx]); }
    ['Disponibles este mes', 'Próximos discursos', 'Quién lleva más tiempo sin discursar'].forEach(function (x) { if (sug.length < 4 && sug.indexOf(x) < 0) sug.push(x); });
    return 'No encontré eso en los datos de la app. Prueba con un nombre completo, una congregación, un mes o una fecha.<br><span class="dsa-dim">Quizás quisiste preguntar:</span><br>' +
      sug.slice(0, 4).map(function (x) { return '<button type="button" class="dsa-pick" data-q="' + esc(x) + '">' + esc(x) + '</button>'; }).join(' ') +
      '<br><span class="dsa-dim">Escribe «ayuda» para ver todos los ejemplos.</span>';
  }

  /* ---------- PDF sin dependencias (texto + tablas) ---------- */
  var HW_REG = '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'.split(' ');
  var HW_BOLD = '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'.split(' ');
  var WIN = { 8211: 150, 8212: 151, 8216: 145, 8217: 146, 8220: 147, 8221: 148, 8230: 133, 8226: 149 };
  function pdfChar(c) {
    if (c === 40 || c === 41 || c === 92) return '\\' + String.fromCharCode(c);
    if (c >= 32 && c < 127) return String.fromCharCode(c);
    var w = WIN[c] || ((c >= 160 && c <= 255) ? c : 0);
    return w ? '\\' + ('00' + w.toString(8)).slice(-3) : '?';
  }
  function pdfEsc(str) { var o = ''; for (var i = 0; i < str.length; i++) o += pdfChar(str.charCodeAt(i)); return o; }
  function cw(ch, bold) {
    var c = ch.charCodeAt(0);
    if (c > 126 || c < 32) { var b = ch.normalize('NFD').charAt(0); c = b.charCodeAt(0); if (c > 126 || c < 32) return 556; }
    return +(bold ? HW_BOLD : HW_REG)[c - 32];
  }
  function tw(str, size, bold) { var w = 0; for (var i = 0; i < str.length; i++) w += cw(str.charAt(i), bold); return w * size / 1000; }
  function wrapText(text, width, size, bold, maxLines) {
    var words = String(text == null ? '' : text).replace(/\s+/g, ' ').trim().split(' '), lines = [], cur = '';
    function push(l) { lines.push(l); }
    words.forEach(function (w) {
      while (tw(w, size, bold) > width) {
        var k = w.length; while (k > 1 && tw(w.slice(0, k), size, bold) > width) k--;
        if (cur) { push(cur); cur = ''; }
        push(w.slice(0, k)); w = w.slice(k);
      }
      var t = cur ? cur + ' ' + w : w;
      if (tw(t, size, bold) <= width) cur = t; else { push(cur); cur = w; }
    });
    if (cur || !lines.length) push(cur);
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      var last = lines[maxLines - 1];
      while (last.length > 1 && tw(last + '...', size, bold) > width) last = last.slice(0, -1);
      lines[maxLines - 1] = last + '...';
    }
    return lines;
  }
  function buildPdf(model) {
    var PW = 842, PH = 595, M = 36, pages = [], cur, y, F = function (n) { return (Math.round(n * 100) / 100).toString(); };
    function newPage() { cur = []; pages.push(cur); y = PH - M; }
    function text(x, yy, str, size, bold, gray) {
      cur.push('BT ' + (gray != null ? F(gray) + ' g ' : '0 g ') + '/F' + (bold ? 2 : 1) + ' ' + size + ' Tf ' + F(x) + ' ' + F(yy) + ' Td (' + pdfEsc(str) + ') Tj ET');
    }
    function rule(yy) { cur.push('0.78 G 0.5 w ' + M + ' ' + F(yy) + ' m ' + (PW - M) + ' ' + F(yy) + ' l S'); }
    var cols = model.cols, total = cols.reduce(function (a, c) { return a + c.w; }, 0), k = (PW - 2 * M) / total;
    cols = cols.map(function (c) { return { h: c.h, w: c.w * k }; });
    function header(sec) {
      cur.push('0.92 g ' + M + ' ' + F(y - 16) + ' ' + F(PW - 2 * M) + ' 16 re f');
      var x = M; cols.forEach(function (c, i) { text(x + 4, y - 11.5, i === 3 ? sec.h3 : c.h, 8.5, true); x += c.w; });
      y -= 16;
    }
    newPage();
    text(M, y - 14, model.title, 16, true); y -= 22;
    model.sub.forEach(function (l) { text(M, y - 9, l, 9, false, 0.35); y -= 12; });
    y -= 8;
    model.sections.forEach(function (sec) {
      if (y - 70 < M + 20) newPage();
      text(M, y - 11, sec.title, 12, true); y -= 18;
      if (!sec.rows.length) { text(M, y - 9, sec.empty, 9, false, 0.4); y -= 20; return; }
      header(sec);
      sec.rows.forEach(function (r) {
        var cells = r.map(function (c, i) { return wrapText(c, cols[i].w - 8, 8.5, false, 3); });
        var n = Math.max.apply(null, cells.map(function (c) { return c.length; })), h = n * 10.5 + 6;
        if (y - h < M + 22) { newPage(); header(sec); }
        var x = M;
        cells.forEach(function (lines, i) { lines.forEach(function (l, j) { text(x + 4, y - 10 - j * 10.5, l, 8.5, false); }); x += cols[i].w; });
        y -= h; rule(y);
      });
      y -= 16;
    });
    var N = pages.length;
    pages.forEach(function (pg, i) {
      cur = pg;
      text(M, 20, model.footer, 8, false, 0.45);
      var t = 'Página ' + (i + 1) + ' de ' + N; text(PW - M - tw(t, 8, false), 20, t, 8, false, 0.45);
    });
    var objs = ['', '<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'];
    var kids = [];
    pages.forEach(function (pg, i) {
      var cn = 5 + i * 2, pn = 6 + i * 2, body = pg.join('\n');
      objs[cn] = '<< /Length ' + body.length + ' >>\nstream\n' + body + '\nendstream';
      objs[pn] = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + PW + ' ' + PH + '] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + cn + ' 0 R >>';
      kids.push(pn + ' 0 R');
    });
    objs[2] = '<< /Type /Pages /Kids [' + kids.join(' ') + '] /Count ' + N + ' >>';
    var out = '%PDF-1.4\n', offs = [];
    for (var i = 1; i < objs.length; i++) { offs[i] = out.length; out += i + ' 0 obj\n' + objs[i] + '\nendobj\n'; }
    var xr = out.length;
    out += 'xref\n0 ' + objs.length + '\n0000000000 65535 f \n';
    for (var j = 1; j < objs.length; j++) out += ('0000000000' + offs[j]).slice(-10) + ' 00000 n \n';
    out += 'trailer\n<< /Size ' + objs.length + ' /Root 1 0 R >>\nstartxref\n' + xr + '\n%%EOF';
    var bytes = new Uint8Array(out.length);
    for (var b = 0; b < out.length; b++) bytes[b] = out.charCodeAt(b) & 255;
    return { bytes: bytes, pages: N };
  }
  function fmtPdfDate(d) {
    try { return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/[.,]/g, ''); } catch (e) { return d.toDateString(); }
  }
  function spOf(nombre, cong) { return speakers().filter(function (x) { return clean(x.nombre) === clean(nombre) && clean(x.congregacion) === clean(cong); })[0]; }
  function phoneOf(nombre, cong) {
    var f = speakers().filter(function (x) { return clean(x.nombre) === clean(nombre) && clean(x.congregacion) === clean(cong); })[0];
    return f && f.telefono && f.telefono !== '—' ? f.telefono : '';
  }
  function ansPdf(q0, mes) {
    var matriz = matrizActual();
    if (!matriz) return 'Primero selecciona la <b>congregación matriz</b> en la app para generar el listado.';
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var all = assignments().filter(function (a) { return a._date; });
    var ym = q0.match(/\b(20\d{2})\b/), label, keep;
    if (/\btodos?\b|historial|completo/.test(q0)) { label = 'Todos los registros'; keep = function () { return true; }; }
    else if (mes.explicit) {
      var years = {}; all.forEach(function (a) { if (a._date.getMonth() === mes.idx) years[a._date.getFullYear()] = 1; });
      var ys = Object.keys(years).map(Number).sort(), yr = ym ? +ym[1] : null;
      if (!yr) { yr = ys.filter(function (y) { return new Date(y, mes.idx + 1, 0) >= today; })[0] || ys[ys.length - 1] || (mes.idx >= today.getMonth() ? today.getFullYear() : today.getFullYear() + 1); }
      label = MESES[mes.idx] + ' ' + yr; keep = function (a) { return a._date.getMonth() === mes.idx && a._date.getFullYear() === yr; };
    } else if (ym) { label = 'Año ' + ym[1]; keep = function (a) { return a._date.getFullYear() === +ym[1]; }; }
    else { label = 'Próximos discursos (desde hoy)'; keep = function (a) { return a._date >= today; }; }
    var m = clean(matriz), per = all.filter(keep).sort(function (a, b) { return a._date - b._date; });
    var recib = per.filter(function (a) { return clean(a.destino) === m && clean(a.origen) !== m; });
    var salen = per.filter(function (a) { return clean(a.origen) === m && clean(a.destino) !== m; });
    var internos = per.filter(function (a) { return clean(a.origen) === m && clean(a.destino) === m; }).length;
    function row(a, other) {
      return [fmtPdfDate(a._date), a.hora && a.hora !== '—' ? a.hora : '', a.nombre, other, a.temaNum ? '#' + a.temaNum + (themeTitle(a.temaNum) ? ' ' + themeTitle(a.temaNum) : '') + (cantOf(spOf(a.nombre, a.origen), a.temaNum) ? ' · Cántico ' + cantOf(spOf(a.nombre, a.origen), a.temaNum) : '') : '', phoneOf(a.nombre, a.origen)];
    }
    var now = new Date();
    var model = {
      title: 'Discursos · ' + matriz,
      sub: ['Período: ' + label, 'Encargado de discursos: ' + (encargadoDe(matriz) || 'no registrado')],
      footer: 'DiscursApp · Generado el ' + fmtPdfDate(now) + ' ' + ('0' + now.getHours()).slice(-2) + ':' + ('0' + now.getMinutes()).slice(-2),
      cols: [{ h: 'Fecha', w: 105 }, { h: 'Hora', w: 55 }, { h: 'Orador', w: 150 }, { h: '', w: 150 }, { h: 'Tema', w: 235 }, { h: 'Teléfono', w: 75 }],
      sections: []
    };
    function sec(title, rows, h3, other) {
      model.sections.push({ title: title + ' (' + rows.length + ')', h3: h3, empty: 'Sin discursos en este período.', rows: rows.map(function (a) { return row(a, other(a)); }) });
    }
    sec('Solicitados por ' + matriz + ' (oradores de otras congregaciones que la visitan)', recib, 'Congregación del orador', function (a) { return a.origen; });
    sec('De ' + matriz + ' solicitados por otras congregaciones (oradores que salen)', salen, 'Congregación solicitante', function (a) { return a.destino; });
    var pdf = buildPdf(model), fname = ('Discursos_' + matriz + '_' + label).replace(/[^A-Za-z0-9ÁÉÍÓÚáéíóúÑñ]+/g, '_').replace(/^_|_$/g, '') + '.pdf';
    var url = '';
    try { url = URL.createObjectURL(new Blob([pdf.bytes], { type: 'application/pdf' })); } catch (e) {}
    W.__dsUltimoPdf = { bytes: pdf.bytes, name: fname };
    var out = 'Listado de <b>' + esc(matriz) + '</b> · ' + esc(label) + '<ul><li>Solicitados por ' + esc(matriz) + ': <b>' + recib.length + '</b></li><li>De ' + esc(matriz) + ' solicitados por otras congregaciones: <b>' + salen.length + '</b></li></ul>';
    if (internos) out += '<span class="dsa-dim">' + internos + ' discurso(s) dentro de la propia matriz no se incluyen.</span><br>';
    if (url) out += '<a class="dsa-pick" href="' + url + '" download="' + esc(fname) + '">⬇ Descargar PDF</a> <a class="dsa-pick" href="' + url + '" target="_blank" rel="noopener">Abrir</a>';
    else out += 'No pude crear el archivo en este navegador.';
    if (!recib.length && !salen.length) out += '<br><span class="dsa-dim">No hay discursos en ese período; prueba «pdf de todos los discursos» o indica un mes.</span>';
    return out;
  }

  /* ---------- eventos del calendario ---------- */
  function ansEventos(mes, q0) {
    var evs = [];
    try { evs = (typeof W.cargarEventos === 'function' ? W.cargarEventos() : []) || []; } catch (e) {}
    evs = evs.filter(function (e) { return e && e.fechaInicio; });
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var iso = isoDay(today), list, all = /\btodos\b|\btodas\b|historial|pasados?|calendario/.test(q0 || '');
    if (mes && mes.explicit) list = evs.filter(function (e) { return +String(e.fechaInicio).slice(5, 7) === mes.idx + 1; });
    else if (all) list = evs.slice();
    else list = evs.filter(function (e) { return String(e.fechaFin || e.fechaInicio) >= iso; });
    list = list.slice().sort(function (a, b) { return String(a.fechaInicio).localeCompare(String(b.fechaInicio)); });
    var head = 'Eventos del calendario' + (mes && mes.explicit ? ' en <b>' + esc(MESES[mes.idx]) + '</b>' : (all ? '' : ' (próximos)'));
    if (!list.length) return head + ': no hay registros.';
    return head + ': <b>' + list.length + '</b><ul>' + limitList(list.map(function (e) {
      var per = esc(e.fechaInicio) + (e.fechaFin && e.fechaFin !== e.fechaInicio ? ' al ' + esc(e.fechaFin) : '');
      return '<li><b>' + esc(e.nombre) + '</b>' + (e.tipo ? ' <span class="dsa-dim">· ' + esc(e.tipo) + '</span>' : '') +
        '<br><span class="dsa-dim">' + per + (e.bloquea ? ' · ⚠ bloquea asignaciones' : '') + '</span>' +
        (e.notas ? '<br><span class="dsa-dim">' + esc(e.notas) + '</span>' : '') + '</li>';
    }), 20) + '</ul>';
  }

  /* ---------- toda la app: contactos, calificaciones, ausencias, catálogo, cánticos, estadísticas, recordatorio ---------- */
  function ansContactos() {
    var cm = W.contactsMap || {}, ks = Object.keys(cm);
    if (!ks.length) return 'Aún no hay contactos de congregaciones cargados.';
    ks.sort(function (a, b) {
      var A = cm[a] || {}, B = cm[b] || {};
      return String(A.displayName || a).localeCompare(String(B.displayName || b), 'es');
    });
    var items = ks.map(function (k) {
      var c = cm[k] || {};
      return '<li><b>' + esc(c.displayName || k) + '</b>' +
        '<br><span class="dsa-dim">Encargado: ' + esc(c.encargado || '—') + '</span>' +
        '<br>Teléfono: ' + (telLink(c.telefono) || '—') +
        (c.horario ? '<br><span class="dsa-dim">Horario: ' + esc(c.horario) + '</span>' : '') + '</li>';
    });
    return 'Contactos de congregaciones: <b>' + ks.length + '</b><ul>' + limitList(items, 40) + '</ul>';
  }
  function ansCalificaciones(cong, role) {
    var list = filtSp(cong, role), stored = W.speakerRatings || {}, own = 0, byv = {};
    list.forEach(function (sp) {
      var k = String(sp.nombre) + '|' + String(sp.congregacion);
      var v = stored[k] ? String(stored[k]) : 'B';
      if (stored[k]) own++;
      (byv[v] = byv[v] || []).push(sp);
    });
    var opts = (W.RATING_OPTIONS || []).slice(), known = {};
    opts.forEach(function (o) { if (o && o.val) known[o.val] = 1; });
    Object.keys(byv).forEach(function (v) { if (!known[v]) opts.push({ val: v, label: v }); });
    var items = [];
    opts.forEach(function (o) {
      var arr = byv[o.val]; if (!arr || !arr.length) return;
      var names = arr.slice().sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).map(function (sp) { return sp.nombre + ' (' + sp.congregacion + ')'; });
      items.push('<li><b>' + esc(o.label || o.val) + '</b> (' + esc(o.val) + '): <b>' + arr.length + '</b> — ' + esc(names.join(', ')) + '</li>');
    });
    var head = 'Calificaciones de discursantes' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleLabel(role) : '');
    return head + ' · con calificación propia distinta de «B»: <b>' + own + '</b>' +
      (items.length ? '<ul>' + limitList(items, 30) + '</ul>' : '.') +
      '<span class="dsa-dim">La calificación por defecto es «B Promedio».</span>';
  }
  function ansAusencias(cong, role, spk) {
    var list = absList();
    if (spk) list = list.filter(function (a) { return clean(a.nombre) === clean(spk.nombre) && (!spk.congregacion || clean(a.origen) === clean(spk.congregacion)); });
    else {
      if (cong) list = list.filter(function (a) { return clean(a.origen) === clean(cong) || clean(a.destino) === clean(cong); });
      if (role) {
        var ok = {};
        filtSp(cong, role).forEach(function (s) { ok[clean(s.nombre) + '|' + clean(s.congregacion)] = 1; ok[clean(s.nombre)] = 1; });
        list = list.filter(function (a) { return ok[clean(a.nombre) + '|' + clean(a.origen)] || ok[clean(a.nombre)]; });
      }
    }
    var head = 'Ausencias registradas' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleLabel(role) : '');
    if (!list.length) return 'No hay ausencias registradas' + (cong ? ' en ' + esc(cong) : '') + '.';
    return head + ': <b>' + list.length + '</b><ul>' + limitList(list.map(absLine), 20) + '</ul>';
  }
  function ansBosquejos(q0) {
    var cat = W.themesMap || {}, keys = Object.keys(cat);
    if (!keys.length) return 'Aún no hay bosquejos cargados en el catálogo.';
    var asgs = assignments(), cnt = {}, sps = speakers();
    asgs.forEach(function (a) { var n = parseInt(a.temaNum, 10); if (!isNaN(n)) cnt[String(n)] = (cnt[String(n)] || 0) + 1; });
    var wantPop = /mas usad|solicitad|popular|frecuen/.test(q0 || '');
    keys.sort(function (a, b) {
      if (wantPop) { var d = (cnt[String(parseInt(b, 10))] || 0) - (cnt[String(parseInt(a, 10))] || 0); if (d) return d; }
      return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0);
    });
    var items = keys.map(function (n) {
      var holders = sps.filter(function (s) { return (s.temas || []).map(String).indexOf(String(n)) >= 0; }).length;
      var used = cnt[String(parseInt(n, 10))] || 0;
      var blk = blockInfo(n);
      return '<li><b>#' + esc(n) + '</b> — ' + esc(cat[n] || '(sin título)') +
        ' <span class="dsa-dim">· ' + holders + (holders === 1 ? ' discursante lo tiene' : ' discursantes lo tienen') +
        ' · ' + used + (used === 1 ? ' asignación' : ' asignaciones') + '</span>' +
        (blk ? ' <span class="dsa-dim">· 🔒 ' + esc(blk) + '</span>' : '') + '</li>';
    });
    return 'Catálogo de bosquejos: <b>' + keys.length + '</b>' + (wantPop ? ' (ordenados por uso)' : '') + '<ul>' + limitList(items, 30) + '</ul>';
  }
  function ansCanticos(cong, role) {
    if (!haveSongs()) return NOSONGS;
    var list = filtSp(cong, role).filter(function (s) { return s.canticos && Object.keys(s.canticos).length; });
    if (!list.length) return 'No hay cánticos registrados' + (cong ? ' en ' + esc(cong) : '') + '.';
    var distinct = {};
    list.forEach(function (s) { Object.keys(s.canticos || {}).forEach(function (t) { var c = parseInt(s.canticos[t], 10); if (!isNaN(c)) distinct[c] = 1; }); });
    var darr = Object.keys(distinct).map(Number).sort(function (a, b) { return a - b; });
    list.sort(function (a, b) { return a.congregacion.localeCompare(b.congregacion, 'es') || a.nombre.localeCompare(b.nombre, 'es'); });
    var items = list.map(function (s) {
      var pairs = Object.keys(s.canticos || {}).map(function (t) {
        var c = parseInt(s.canticos[t], 10);
        return isNaN(c) ? '' : '#' + t + (themeTitle(t) ? ' ' + shortTitle(t) : '') + ' → ♪' + c;
      }).filter(Boolean);
      return '<li><b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.congregacion) + (s.rol && !role ? ' · ' + esc(s.rol) : '') + '</span>: ' + esc(pairs.join(', ')) + '</li>';
    });
    return 'Cánticos distintos: <b>' + darr.length + '</b> <span class="dsa-dim">(♪ ' + esc(darr.join(', ')) + ')</span><br>Cánticos por discursante:<ul>' + limitList(items, 30) + '</ul>';
  }
  function reminderTemplate() {
    try { if (typeof W.cargarPlantillaRecordatorio === 'function') { var t = W.cargarPlantillaRecordatorio(); if (t) return String(t); } } catch (e) {}
    try { var l = W.localStorage.getItem(W.REC_PLANTILLA_KEY || 'discursapp_recordatorio_plantilla'); if (l) return String(l); } catch (e2) {}
    if (typeof W.recPlantillaDesdeIDB === 'string' && W.recPlantillaDesdeIDB.trim()) return W.recPlantillaDesdeIDB;
    return typeof W.REC_PLANTILLA_DEFAULT === 'string' ? W.REC_PLANTILLA_DEFAULT : '';
  }
  function ansRecordatorio() {
    var t = reminderTemplate();
    if (!t) return 'No hay plantilla de recordatorio guardada.';
    return 'Plantilla de recordatorio actual:<div class="dsa-notes">' + esc(t).replace(/\r?\n/g, '<br>') + '</div>' +
      '<span class="dsa-dim">Variables disponibles: {hermano}, {nombre}, {tema}, {fecha}, {hora}, {congregacion}, {encargado}. Puedes editarla desde la app (Recordatorio).</span>';
  }

  /* ---------- conteos: «¿cuántos X hay?» ---------- */
  function ansCuenta(q0, q, cong, role, mes) {
    if (!/\bcuant[oa]s\b|\bcuanto\b|\bcantidad\b|\btotal\b|bloquead|calificaci|calificad|\brating\b|ausent|ausenc|\beventos?\b/.test(q0)) return null;
    var spk0 = detectSpeakers(q);
    if (spk0.length) return /\bdiscurso/.test(q0) ? ansAsignaciones(q0, mes, cong, spk0[0]) : null;
    var scoped = speakers();
    if (cong) scoped = scoped.filter(function (s) { return clean(s.congregacion) === clean(cong); });
    if (role) scoped = scoped.filter(function (s) { return rolMatch(s.rol, role); });
    var whereC = cong ? ' en <b>' + esc(cong) + '</b>' : '';
    var where = whereC + (role ? ' · ' + roleLabel(role) : '');
    function groupList(list, max) {
      var by = {};
      list.forEach(function (s) { (by[s.congregacion] = by[s.congregacion] || []).push(s); });
      var items = [];
      Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
        items.push('<li class="dsa-grp">' + esc(c) + ' (' + by[c].length + ')</li>');
        by[c].sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (s) {
          items.push('<li>' + esc(s.nombre) + (s.rol && !role ? ' <span class="dsa-dim">· ' + esc(s.rol) + '</span>' : '') + '</li>');
        });
      });
      return items.length ? '<ul>' + limitList(items, max || 45) + '</ul>' : '';
    }
    function roleCount(re, label) {
      var l = scoped.filter(function (s) { return re.test(clean(s.rol || '')); });
      return label + whereC + ': <b>' + l.length + '</b>' + (l.length ? groupList(l) : '.');
    }
    if (/\bdiscurso/.test(q0)) return ansAsignaciones(q0, mes, cong, null);
    if (/\bdisponib|\blibre\b/.test(q0)) return ansDisponibles(q0, mes, cong, role);
    var mAnc = /\bancian/.test(q0), mMin = /ministerial|\bsiervo/.test(q0), mPub = /publicador/.test(q0);
    if ((mAnc ? 1 : 0) + (mMin ? 1 : 0) + (mPub ? 1 : 0) > 1) {
      var baseR = speakers().filter(function (s) { return !cong || clean(s.congregacion) === clean(cong); });
      function cnt(re) { return baseR.filter(function (s) { return re.test(clean(s.rol || '')); }).length; }
      var parts = [];
      if (mAnc) parts.push('Ancianos: <b>' + cnt(/ancian/) + '</b>');
      if (mMin) parts.push('Siervos ministeriales: <b>' + cnt(/ministerial|siervo/) + '</b>');
      if (mPub) parts.push('Publicadores: <b>' + cnt(/publicador/) + '</b>');
      return (cong ? 'En <b>' + esc(cong) + '</b> · ' : '') + parts.join(' · ');
    }
    if (mMin) return roleCount(/ministerial|siervo/, 'Siervos ministeriales');
    if (mAnc) return roleCount(/ancian/, 'Ancianos');
    if (mPub) return roleCount(/publicador/, 'Publicadores');
    if (/contacto|encargado|coordinador/.test(q0)) {
      if (cong) return null;
      var cm = W.contactsMap || {}, ks = Object.keys(cm);
      var conTel = ks.filter(function (k) { var c = cm[k] || {}; return c.telefono && c.telefono !== '—'; });
      return 'Congregaciones con contacto: <b>' + ks.length + '</b>' + (conTel.length ? ' · con teléfono: <b>' + conTel.length + '</b>' : '') +
        '<ul>' + limitList(ks.sort().map(function (k) {
          var c = cm[k] || {};
          return '<li>' + esc(c.displayName || k) + (c.encargado ? ' <span class="dsa-dim">· ' + esc(c.encargado) + '</span>' : '') + (c.telefono && c.telefono !== '—' ? ' <span class="dsa-dim">· ' + esc(c.telefono) + '</span>' : '') + (c.horario ? ' <span class="dsa-dim">· ' + esc(c.horario) + '</span>' : '') + '</li>';
        }), 30) + '</ul>';
    }
    if (/congregacion/.test(q0)) {
      var names = congNames().slice().sort(function (a, b) { return a.localeCompare(b, 'es'); });
      return 'Congregaciones: <b>' + names.length + '</b><ul>' + limitList(names.map(function (n) { return '<li>' + esc(n) + '</li>'; }), 40) + '</ul>';
    }
    if (/\bdiscursantes?\b|\boradores?\b|\bpersonas?\b/.test(q0)) {
      return 'Discursantes' + where + ': <b>' + scoped.length + '</b>' + (scoped.length ? groupList(scoped) : '.');
    }
    if (/bloquead/.test(q0)) {
      var bt = W.blockedThemes || {}, bk = Object.keys(bt);
      if (!bk.length) return 'No hay temas bloqueados en este momento.';
      return 'Temas bloqueados: <b>' + bk.length + '</b><ul>' + limitList(bk.sort(function (a, b) { return a - b; }).map(function (n) {
        var why = blockInfo(n);
        return '<li>#' + esc(n) + (W.themesMap && W.themesMap[n] ? ' <span class="dsa-dim">· ' + esc(W.themesMap[n]) + '</span>' : '') + (why ? ' <span class="dsa-dim">· 🔒 ' + esc(why) + '</span>' : '') + '</li>';
      }), 30) + '</ul>';
    }
    if (/calificaci|rating|calificad/.test(q0)) return ansCalificaciones(cong, role);
    if (/ausent|ausenc|\bfaltas\b/.test(q0)) return ansAusencias(cong, role);
    if (/\btemas?\b|\bbosquejos?\b/.test(q0)) {
      var cat = W.themesMap || {}, cn = Object.keys(cat).length;
      var tset = {};
      scoped.forEach(function (s) { (s.temas || []).forEach(function (t) { var n = Number(t); if (!isNaN(n)) tset[n] = 1; }); });
      var tarr = Object.keys(tset).map(Number).sort(function (a, b) { return a - b; });
      return 'Bosquejos: <b>' + cn + '</b> en el catálogo · distintos que tienen los discursantes' + where + ': <b>' + tarr.length + '</b>' +
        (tarr.length ? '<br><span class="dsa-dim">♪ ' + esc(tarr.join(', ')) + '</span>' : '.');
    }
    if (/\bcanticos?\b|\bcanciones\b/.test(q0)) {
      var cs = {};
      speakers().forEach(function (s) { Object.keys(s.canticos || {}).forEach(function (t) { var c = parseInt(s.canticos[t], 10); if (!isNaN(c)) cs[c] = 1; }); });
      var carr = Object.keys(cs).map(Number).sort(function (a, b) { return a - b; });
      if (!carr.length) return 'Aún no hay cánticos cargados. Sincroniza Google Sheets (o vuelve a cargar el Excel) para leer las columnas «Can.».';
      return 'Cánticos distintos usados en los bosquejos: <b>' + carr.length + '</b><br><span class="dsa-dim">♪ ' + esc(carr.join(', ')) + '</span>';
    }
    if (/\beventos?\b/.test(q0)) return ansEventos(mes, q0);
    if (/\bnotas?\b|anotacion|observacion/.test(q0)) return ansNotas(cong);
    return null;
  }


  /* ---------- memoria de conversación (solo en memoria; no se guarda) ---------- */
  var last = { raw: '', spk: null, cong: '' }, noteOut = '', weakHit = false;
  function lev(a, b) {
    if (a === b) return 0;
    var m = a.length, n = b.length, d = [], i, j;
    if (Math.abs(m - n) > 2) return 3;
    for (i = 0; i <= m; i++) d[i] = [i];
    for (j = 1; j <= n; j++) d[0][j] = j;
    for (i = 1; i <= m; i++) for (j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
    return d[m][n];
  }
  function stripDate(p) {
    var D = '(?:domingo|lunes|martes|miercoles|jueves|viernes|sabado)';
    return p.replace(new RegExp('\\b(?:el|para el|del|desde el)?\\s*\\d{1,2}\\s*(?:de\\s+)?(?:' + MES_ALT + ')(?:\\s*(?:de|del)?\\s*\\d{4})?', 'g'), ' ')
      .replace(/\b\d{1,2}\s*[\/\-.]\s*\d{1,2}(?:\s*[\/\-.]\s*\d{2,4})?/g, ' ')
      .replace(new RegExp('\\b(?:en|de|para|durante)\\s+(?:' + MES_ALT + ')\\b', 'g'), ' ')
      .replace(new RegExp('\\b(?:' + MES_ALT + ')\\b', 'g'), ' ')
      .replace(/\b(?:en|dentro de)\s+\d{1,3}\s+(?:dias?|mes(?:es)?)\b/g, ' ')
      .replace(/\b(?:este|proximo|proxima|el|la)?\s*(?:mes pasado|mes que viene|mes actual|este mes|proximo mes|esta semana|proxima semana|semana que viene|fin de semana|pasado manana|hoy|manana)\b/g, ' ')
      .replace(new RegExp('\\b(?:este|proximo|el otro|el)?\\s*' + D + '(?:\\s+que viene)?\\b', 'g'), ' ')
      .replace(/\b20\d{2}\b/g, ' ')
      .replace(/\s+/g, ' ').trim();
  }
  var INTENT_W = /quien|pued|disponib|viene|vendr|visit|sale|salida|discurs|asign|libre|cantic|tema|bosquejo|telefon|nota|pdf|ficha|recomien|sugier|revis|resumen|conflict|problema|verific|cuant|total|busca|encuentra|localiza|menciona|sobre|trata|habla/;
  function plainQ(r) { return plain(r).replace(/[¿?¡!]/g, ' ').replace(/\s+/g, ' ').trim(); }
  function followUp(raw) {
    if (!last.raw) return raw;
    var p = plainQ(raw), q0 = clean(raw);
    if (!q0) return raw;
    var toks = q0.split(' ').filter(Boolean);
    if (toks.length > 9) return raw;
    var cg = detectCong(q0), spk = detectSpeakers(removeCong(q0, cg)), dt = detectDate(p) || detectRange(p), mm = detectMonth(q0).explicit;
    var startsY = /^y\b/.test(q0);
    var pron = /\b(su|sus|ella|ese|esa|esos|esas|esta persona|ese discursante|esa persona)\b/.test(q0) && !/\bquien|\btodos\b|\bancianos?\b|\bsiervos?\b/.test(q0);
    var personIntent = /telefon|numero|celular|correo|email|nota|anotacion|disponib|libre|tema|bosquejo|cantic|cancion|discurs|asign|proxim|ficha|informacion|datos|recordatorio/.test(q0);
    if (last.spk && !spk.length && !cg && (pron || startsY) && personIntent) return p.replace(/^y\s+/, '') + ' de ' + last.spk.nombre + ' de ' + last.spk.congregacion;
    if ((dt || mm) && !cg && !spk.length && !INTENT_W.test(q0) && toks.length <= 6) return (stripDate(plainQ(last.raw)) + ' ' + p.replace(/^y\s+/, '')).trim();
    if (startsY && cg && !spk.length && !dt && !mm && !INTENT_W.test(q0)) {
      var lp = plainQ(last.raw), lc = last.cong ? clean(last.cong) : '';
      return lc && lp.indexOf(lc) >= 0 ? lp.split(lc).join(clean(cg)) : lp + ' de ' + clean(cg);
    }
    if (startsY && spk.length === 1 && !cg && last.spk && !INTENT_W.test(q0)) {
      var lp2 = plainQ(last.raw).split(clean(last.spk.nombre)).join(' ').split(clean(last.spk.congregacion)).join(' ');
      lp2 = lp2.replace(/\s+/g, ' ').replace(/\b(?:de|del)(?:\s+(?:de|del))+\b/g, 'de').trim().replace(/\s+(?:de|del)$/, '').trim();
      return (lp2 + ' de ' + spk[0].nombre + ' de ' + spk[0].congregacion).replace(/\s+/g, ' ').trim();
    }
    return raw;
  }
  function remember(raw) {
    var q0 = clean(raw), cg = detectCong(q0), sp = detectSpeakers(removeCong(q0, cg));
    if (cg) { var f = sp.filter(function (x) { return clean(x.congregacion) === clean(cg); }); if (f.length) sp = f; }
    last.raw = raw; last.cong = cg || '';
    if (sp.length === 1) last.spk = sp[0];
  }

  /* ---------- recomendación de orador ---------- */
  function startOfDay(d) { var x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
  function addDays(d, n) { var x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function nextSaturday() { var t = startOfDay(new Date()); t.setDate(t.getDate() + ((6 - t.getDay() + 7) % 7)); return t; }
  function ansRecomendar(q0, date, cong, dir, role) {
    var assumed = false;
    if (!date) { date = nextSaturday(); assumed = true; }
    var dest = '', orig = '';
    if (cong && dir === 'orig') orig = cong; else if (cong) dest = cong;
    if (!dest) dest = matrizActual();
    var mi = date.getMonth(), all = assignments().filter(function (a) { return a._date; }), cands = [], exEst = 0, exCon = 0, exRat = 0;
    speakers().forEach(function (sp) {
      if (orig && clean(sp.congregacion) !== clean(orig)) return;
      if (role && !rolMatch(sp.rol, role)) return;
      if (dest && clean(sp.congregacion) === clean(dest)) return;
      var rval = ratingVal(sp.nombre, sp.congregacion), rsc = ratingScore(rval);
      if (rsc < 0) { exRat++; return; }
      if (estadoMes(sp, mi) !== 'disponible') { exEst++; return; }
      var c = checkDate(sp, date, true);
      if (c.hard.length) { exCon++; return; }
      var before = all.filter(function (a) { return clean(a.nombre) === clean(sp.nombre) && clean(a.origen) === clean(sp.congregacion) && a._date < date; }).sort(function (a, b) { return b._date - a._date; });
      var days = before.length ? Math.round((date - before[0]._date) / 864e5) : null;
      var r90 = before.filter(function (a) { return (date - a._date) / 864e5 <= 90; }).length;
      var vis = dest ? before.filter(function (a) { return clean(a.destino) === clean(dest); }) : [];
      var dv = vis.length ? Math.round((date - vis[0]._date) / 864e5) : null;
      var abs = absencesOf(sp).length;
      var rBonus = (rsc - 70) * 0.45;
      var score = 100 + (days == null ? 50 : Math.min(60, days / 3.5)) + rBonus - r90 * 8 - c.soft.length * 25 - Math.min(12, abs * 3) + (dest ? (dv == null || dv > 180 ? 15 : (dv < 60 ? -20 : 0)) : 0);
      cands.push({ s: sp, c: c, days: days, r90: r90, dv: dv, abs: abs, rval: rval, score: score });
    });
    cands.sort(function (a, b) { return b.score - a.score; });
    var used = {};
    if (dest) all.forEach(function (a) { var d = (date - a._date) / 864e5; if (clean(a.destino) === clean(dest) && d >= 0 && d <= 365 && a.temaNum) used[String(a.temaNum)] = 1; });
    var head = 'Recomendación para <b>' + esc(fmtLong(date)) + '</b>' + (assumed ? ' <span class="dsa-dim">(asumí el próximo sábado)</span>' : '') + (dest ? ' · destino: ' + esc(dest) : '') + (orig ? ' · de ' + esc(orig) : '') + (role ? ' · ' + roleLabel(role) : '') + '<br>';
    eventsOn(date).forEach(function (e) { head += '⚠ ' + evLine(e) + '<br>'; });
    if (!cands.length) return head + 'Nadie cumple las condiciones: ' + exEst + ' no figuran disponibles en ' + esc(MESES[mi]) + ', ' + exCon + ' tienen conflicto' + (exRat ? ', ' + exRat + ' marcados NR/ND' : '') + '.';
    var items = cands.map(function (x, i) {
      var sp = x.s, sug = (sp.temas || []).filter(function (t) { return !used[String(t)] && !isBlockedInMonth(t, mi); }).slice(0, 3).map(function (t) {
        return '#' + esc(t) + (cantOf(sp, t) ? ' (♪' + esc(cantOf(sp, t)) + ')' : '') + (shortTitle(t) ? ' ' + esc(shortTitle(t)) : '');
      });
      var why = [x.days == null ? 'sin salidas registradas' : 'última salida hace ' + x.days + ' días'];
      if (x.rval !== 'B') why.push('calif. ' + x.rval);
      if (x.r90) why.push(x.r90 + ' salida(s) en 90 días');
      if (x.abs) why.push(x.abs + ' ausencia(s) previa(s)');
      if (dest) why.push(x.dv == null ? 'sin visitas registradas a ' + esc(dest) : 'última visita a ' + esc(dest) + ' hace ' + x.dv + ' días');
      var tel = telLink(sp.telefono);
      return '<li><b>' + (i + 1) + '. ' + esc(sp.nombre) + '</b> <span class="dsa-dim">· ' + esc(sp.congregacion) + ' · ' + esc(sp.rol || 'Anciano') + ' · ' + esc(x.rval) + '</span>' + (tel ? ' · ' + tel : '') + '<br>' +
        (x.c.soft.length ? '🟡 ' + x.c.soft.join('; ') + '<br>' : '🟢 Sin conflictos<br>') + esc(why.join(' · ')) +
        '<br>Bosquejos sugeridos: ' + (sug.length ? sug.join('; ') : 'ninguno nuevo/desbloqueado para ' + esc(dest || 'ese destino')) + '</li>';
    });
    return head + '<ul>' + items.join('') + '</ul><span class="dsa-dim">Criterio: disponible en la hoja, sin conflictos y sin calificación NR/ND; prioriza tiempo sin discursar, calificación, pocas salidas recientes y bosquejos no bloqueados ni usados en el destino en el último año. Descartados: ' + exEst + ' no disponibles, ' + exCon + ' con conflicto' + (exRat ? ', ' + exRat + ' NR/ND' : '') + '.</span>';
  }

  /* ---------- revisión de conflictos ---------- */
  function ansRevision(spec, cong) {
    var today = startOfDay(new Date()), lo, hi, per;
    if (spec.kind === 'day') { lo = hi = spec.date; per = esc(fmtLong(spec.date)); }
    else if (spec.kind === 'range') { lo = spec.start; hi = spec.end; per = esc(spec.label); }
    else if (spec.kind === 'month') { var y = yearForMonth(spec.idx, spec.year); lo = new Date(y, spec.idx, 1); hi = new Date(y, spec.idx + 1, 0); per = esc(MESES[spec.idx]) + ' ' + y; }
    else { lo = today; hi = addDays(today, 60); per = 'los próximos 60 días'; }
    var all = assignments().filter(function (a) { return a._date; }), m = cong ? clean(cong) : '';
    var list = all.filter(function (a) { return a._date >= lo && a._date <= addDays(hi, 0) && (!m || clean(a.destino) === m || clean(a.origen) === m); }).sort(function (a, b) { return a._date - b._date; });
    var head = 'Revisión de <b>' + per + '</b>' + (cong ? ' · ' + esc(cong) : '') + ': <b>' + list.length + '</b> discurso(s)<br>';
    if (!list.length) return head + 'No hay discursos registrados en ese período.';
    var issues = [], seen = {};
    function add(a, txt) { issues.push('<li><b>' + esc(fmtDate(a._date)) + '</b> — ' + esc(a.nombre) + ' → ' + esc(a.destino) + '<br><span class="dsa-dim">' + txt + '</span></li>'); }
    list.forEach(function (a) {
      var sp = spOf(a.nombre, a.origen), key = clean(a.nombre) + '|' + clean(a.origen);
      all.forEach(function (b) {
        if (b === a || clean(b.nombre) !== clean(a.nombre) || clean(b.origen) !== clean(a.origen)) return;
        var d = Math.abs(Math.round((b._date - a._date) / 864e5));
        if (d <= 6) { var k = key + '|' + Math.min(a._date, b._date) + '|' + Math.max(a._date, b._date); if (!seen[k]) { seen[k] = 1; add(a, '🔴 Otra salida el ' + esc(fmtDate(b._date)) + ' → ' + esc(b.destino) + ' (' + d + ' día(s); conflicto de semana)'); } }
      });
      if (sp) {
        var est = estadoMes(sp, a._date.getMonth());
        if (est && est !== 'disponible' && est !== 'asignado') add(a, '🔴 La hoja lo marca «' + esc(est) + '» en ' + esc(MESES[a._date.getMonth()]));
        var rval = ratingVal(sp.nombre, sp.congregacion);
        if (ratingScore(rval) < 0) add(a, '🟡 Calificación: ' + esc(ratingLabel(rval)));
        scanNotes(sp.notas, a._date).strong.forEach(function (t) { add(a, '🔴 Nota: «' + esc(t) + '»'); });
      }
      eventsOn(a._date).filter(function (e) { return e.bloquea; }).forEach(function (e) { add(a, '🔴 ' + evLine(e)); });
      if (a.temaNum) {
        if (isBlockedInMonth(a.temaNum, a._date.getMonth())) add(a, '🔴 El tema #' + esc(a.temaNum) + ' está bloqueado en ' + esc(MESES[a._date.getMonth()]) + ' (' + esc(blockInfo(a.temaNum)) + ')');
        all.forEach(function (b) {
          if (b !== a && clean(b.destino) === clean(a.destino) && String(b.temaNum) === String(a.temaNum) && Math.abs(b._date - a._date) / 864e5 <= 365 && b._date < a._date) add(a, '🟡 El tema ' + esc(a.temaNum) + ' ya se presentó en ' + esc(a.destino) + ' el ' + esc(fmtDate(b._date)));
        });
      } else add(a, '🟡 Sin tema indicado');
    });
    var load = {};
    list.forEach(function (a) { var k = a.nombre + ' (' + a.origen + ')'; load[k] = (load[k] || 0) + 1; });
    var top = Object.keys(load).sort(function (a, b) { return load[b] - load[a]; }).filter(function (k) { return load[k] > 1; });
    var out = head + (issues.length ? '<b>' + issues.length + '</b> alerta(s):<ul>' + limitList(issues, 25) + '</ul>' : '🟢 Sin conflictos detectados en la hoja, las salidas, las notas ni el calendario.<br>');
    if (top.length) out += 'Más salidas en el período: ' + top.map(function (k) { return esc(k) + ' ×' + load[k]; }).join('; ');
    return out;
  }

  /* ---------- disponibilidad con filtros combinados ---------- */
  function ansDispFiltrada(mes, date, cong, role, tema, songs) {
    if (songs && !haveSongs()) return NOSONGS;
    var mi = mes.idx, rows = [], excl = 0, set = {};
    (songs || []).forEach(function (n) { set[n] = 1; });
    speakers().forEach(function (sp) {
      if (cong && clean(sp.congregacion) !== clean(cong)) return;
      if (role && !rolMatch(sp.rol, role)) return;
      if (estadoMes(sp, mi) !== 'disponible') return;
      var hits = (sp.temas || []).map(String).filter(function (t) {
        if (tema && t !== tema) return false;
        if (songs && !set[String(parseInt(cantOf(sp, t), 10))]) return false;
        return true;
      });
      if (!hits.length) return;
      var c = date ? checkDate(sp, date, true) : null;
      if (c && c.hard.length) { excl++; return; }
      rows.push({ s: sp, hits: hits, c: c });
    });
    var head = 'Disponibles ' + (date ? 'el <b>' + esc(fmtLong(date)) + '</b>' : 'en <b>' + esc(MESES[mi]) + '</b>') + (tema ? ' con el bosquejo <b>' + esc(tema) + '</b>' : '') + (songs ? (tema ? ' y ' : ' con ') + (songs.length > 1 ? 'los cánticos ' : 'el cántico ') + '<b>' + esc(songs.join(', ')) + '</b>' : '') + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + roleLabel(role) : '');
    if (tema && isBlockedInMonth(tema, mi)) head += '<br>🔒 <span class="dsa-dim">Aviso: el bosquejo #' + esc(tema) + ' está ' + esc(blockInfo(tema)) + '.</span>';
    if (!rows.length) return head + ': nadie' + (excl ? ' (' + excl + ' descartados por conflicto)' : '') + '.';
    var by = {};
    rows.forEach(function (r) { (by[r.s.congregacion] = by[r.s.congregacion] || []).push(r); });
    var items = [];
    Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (cn) {
      items.push('<li class="dsa-grp">' + esc(cn) + ' (' + by[cn].length + ')</li>');
      by[cn].sort(function (a, b) { return a.s.nombre.localeCompare(b.s.nombre, 'es'); }).forEach(function (r) {
        items.push('<li><b>' + esc(r.s.nombre) + '</b>' + (r.c && r.c.soft.length ? ' 🟡' : '') + (hasNotes(r.s) ? ' 📝' : '') + '<br>' + r.hits.map(function (t) { return '#' + esc(t) + (isBlockedInMonth(t, mi) ? ' 🔒' : '') + (shortTitle(t) ? ' ' + esc(shortTitle(t)) : '') + (cantOf(r.s, t) ? ' <span class="dsa-dim">(♪' + esc(cantOf(r.s, t)) + ')</span>' : ''); }).join('<br>') + '</li>');
      });
    });
    return head + ': <b>' + rows.length + '</b><ul>' + limitList(items, 60) + '</ul>' + (excl ? '<span class="dsa-dim">' + excl + ' descartado(s) por conflicto en esa fecha.</span>' : '');
  }

  /* ---------- búsqueda global en todos los datos de la app ---------- */
  var GS_STOP = {};
  (function () {
    Object.keys(STOP).forEach(function (k) { GS_STOP[k] = 1; });
    MESES.forEach(function (m) { delete GS_STOP[clean(m)]; });
    DIAS.forEach(function (d) { delete GS_STOP[d]; delete GS_STOP[d + 's']; });
    'busca buscar buscame busquen encuentra encontrar localiza aparece aparecen dice dicen menciona mencionan mencionado contiene palabra palabras sobre acerca trata tratan hablan relacionado relacionados anotado anotada anotados hay quien quienes tiene tienen esta estan alguien algun alguna algo cosas dime muestrame mostrar ya si no me te se le lo mi tu yo ni ha he es'.split(' ').forEach(function (w) { GS_STOP[w] = 1; });
  })();
  var PHONE_RE = /\+?\d[\d\s().\-]{5,}\d/g, EMAIL_RE = /[\w.+\-]+@[\w\-]+(?:\.[\w\-]+)+/g;
  function digitsOf(x) { return String(x == null ? '' : x).replace(/\D/g, ''); }
  function stemW(w) { return w.length >= 6 ? w.slice(0, w.length - 2) : w.length >= 4 ? w.slice(0, w.length - 1) : w; }
  function fieldMatch(t, text) {
    var best = 0, ws = clean(text).split(' ');
    for (var i = 0; i < ws.length; i++) {
      var w = ws[i]; if (!w) continue;
      var m = w === t ? 2 : (t.length >= 3 && w.indexOf(t) === 0) ? 1.6 : (t.length >= 4 && stemW(w) === stemW(t)) ? 1.4 : (t.length >= 5 && Math.abs(w.length - t.length) <= 1 && lev(w, t) <= 1) ? 1 : 0;
      if (m > best) best = m;
    }
    return best;
  }
  function gsSnippet(text, terms) {
    var t = String(text), pl = plain(t), at = -1;
    for (var i = 0; i < terms.length && at < 0; i++) { at = pl.indexOf(terms[i]); if (at < 0 && terms[i].length >= 5) at = pl.indexOf(terms[i].slice(0, terms[i].length - 1)); }
    if (at < 0) at = 0;
    var a = Math.max(0, at - 30), b = Math.min(t.length, at + 60);
    return (a > 0 ? '…' : '') + esc(t.slice(a, b).trim()) + (b < t.length ? '…' : '');
  }
  function dispResumen(sp) {
    var d = sp.disponibilidad || {}, parts = [];
    MESES.forEach(function (m) {
      Object.keys(d).forEach(function (k) { if (clean(k) === clean(m) && d[k]) parts.push(m + ': ' + d[k]); });
    });
    return parts.join(', ');
  }
  function cantResumen(sp) {
    var c = sp.canticos || {};
    return Object.keys(c).map(function (t) { return '#' + t + '=♪' + c[t]; }).join(', ');
  }
  function gsDocs(hint) {
    var docs = [], bt = W.blockedThemes || {};
    if (!hint || hint === 'notas' || hint === 'tel' || hint === 'persona' || hint === 'ausencia') speakers().forEach(function (sp) {
      var rv = ratingVal(sp.nombre, sp.congregacion);
      var ownR = !!(W.speakerRatings || {})[String(sp.nombre) + '|' + String(sp.congregacion)];
      docs.push({ t: 'persona', s: sp, f: [['nombre', sp.nombre, 3], ['congregación', sp.congregacion, 1.5], ['rol', sp.rol, 1], ['teléfono', sp.telefono, 3, 'phone'], ['email', sp.email, 3, 'email'], ['notas', hasNotes(sp) ? sp.notas : '', 2], ['bosquejos', (sp.temas || []).join(' '), 1], ['disponibilidad', dispResumen(sp), 1.2], ['cánticos', cantResumen(sp), 1.4], ['calificación', ratingLabel(rv) + (ownR ? '' : ' (por defecto)'), 1.2]] });
    });
    if (!hint || hint === 'tema') Object.keys(W.themesMap || {}).forEach(function (n) {
      var blk = blockInfo(n);
      docs.push({ t: 'tema', n: n, blocked: bt[n] !== undefined, blk: blk, f: [['título', W.themesMap[n], 3], ['número', n, 3], ['bloqueo', blk, 1.6]] });
    });
    if (!hint || hint === 'tel' || hint === 'cong') congNames().forEach(function (c) {
      var k = contactOf(c) || {};
      docs.push({ t: 'cong', c: c, k: k, f: [['nombre', c, 3], ['encargado', k.encargado, 3], ['teléfono', k.telefono, 2.5, 'phone'], ['horario', k.horario, 1.5]] });
    });
    if (!hint || hint === 'ausencia') absList().forEach(function (a) {
      docs.push({ t: 'ausencia', a: a, f: [['orador', a.nombre, 3], ['origen', a.origen, 1], ['destino', a.destino, 1], ['fecha', a.fecha, 1.5], ['tema', a.tema + ' ' + themeTitle(a.tema), 1.2], ['motivo', a.motivo, 2.5], ['sustituto', sustTxt(a.sustituto), 3], ['tema del sustituto', a.temaSust + ' ' + themeTitle(a.temaSust), 1]] });
    });
    if (!hint) assignments().forEach(function (a) {
      docs.push({ t: 'discurso', a: a, f: [['orador', a.nombre, 2], ['origen', a.origen, 1], ['destino', a.destino, 1], ['fecha', (a._date ? fmtLong(a._date) : '') + ' ' + (a.fecha || ''), 1], ['hora', a.hora, 0.5], ['tema', (a.temaNum || '') + ' ' + themeTitle(a.temaNum), 1.5]] });
    });
    if (!hint || hint === 'evento') eventsAll().forEach(function (e) { if (e) docs.push({ t: 'evento', e: e, f: [['nombre', e.nombre, 3], ['tipo', e.tipo, 2], ['notas', e.notas, 1.5], ['fecha', e.fechaInicio + ' ' + (e.fechaFin || ''), 1], ['bloqueo', e.bloquea ? 'bloquea asignaciones' : '', 0.8]] }); });
    return docs;
  }
  function gsLine(d, terms) {
    var h = d.hits.filter(function (x) { return x[0] !== 'nombre' && x[1]; })[0], why = h ? '<br><span class="dsa-dim">' + esc(h[0]) + ': ' + gsSnippet(h[1], terms) + '</span>' : '';
    function btn(q, label) { return ' <button type="button" class="dsa-pick" data-q="' + esc(q) + '">' + esc(label) + '</button>'; }
    if (d.t === 'persona') { var sp = d.s; return '<li><b>' + esc(sp.nombre) + '</b> <span class="dsa-dim">· ' + esc(sp.congregacion) + ' · ' + esc(sp.rol || 'Anciano') + '</span>' + why + btn('ficha de ' + sp.nombre + ' de ' + sp.congregacion, 'Ver ficha') + '</li>'; }
    if (d.t === 'tema') {
      var n = d.n, holders = themeHolders(n);
      return '<li><b>#' + esc(n) + '</b> ' + esc(shortTitle(n) || themeTitle(n)) + ' <span class="dsa-dim">· ' + holders + ' discursante(s)' + (d.blk ? ' · 🔒 ' + esc(d.blk) : '') + '</span>' + btn('tema ' + n, 'Ver quiénes') + '</li>';
    }
    if (d.t === 'cong') return '<li><b>' + esc(d.c) + '</b> <span class="dsa-dim">· Encargado: ' + esc(d.k.encargado || 'no registrado') + (d.k.telefono ? ' · ' + esc(d.k.telefono) : '') + (d.k.horario ? ' · ' + esc(d.k.horario) : '') + '</span>' + why + btn('encargado de ' + d.c, 'Ver') + '</li>';
    if (d.t === 'ausencia') return '<li>' + absBody(d.a) + why + '</li>';
    if (d.t === 'discurso') return asigLine(d.a);
    if (d.t === 'evento') return '<li><b>' + esc(d.e.fechaInicio) + (d.e.fechaFin && d.e.fechaFin !== d.e.fechaInicio ? ' → ' + esc(d.e.fechaFin) : '') + '</b> — ' + esc(d.e.nombre) + (d.e.tipo ? ' <span class="dsa-dim">(' + esc(d.e.tipo) + ')</span>' : '') + (d.e.bloquea ? ' · bloquea' : '') + why + '</li>';
    return '';
  }
  function buscarGlobal(raw, auto) {
    var phones = (String(raw).match(PHONE_RE) || []).map(digitsOf).filter(function (x) { return x.length >= 6; });
    var emails = (String(raw).match(EMAIL_RE) || []).map(function (x) { return x.toLowerCase(); });
    var body = String(raw).replace(EMAIL_RE, ' ').replace(PHONE_RE, ' '), q0 = clean(body);
    var cong = detectCong(q0), role = roleFilter(q0), mesF = detectMonth(q0), availW = /disponib|libre|\bpued/.test(q0);
    var hint = /\bnota|anotad|anotacion|observacion|\bmenciona/.test(q0) ? 'notas' : /bosquejo|\btema|titulo|trata|\bhabla|sobre/.test(q0) && !/\bdiscursante|\bhermano|\borador/.test(q0) ? 'tema' : /telefono|celular|\bcel\b|\bnumero\b|\bcorreo|\bemail/.test(q0) || phones.length || emails.length ? 'tel' : /\bausenci|ausent|\bfaltas?\b|\bsustitut/.test(q0) ? 'ausencia' : /\bevento|actividad|asamblea|congreso|conmemoracion/.test(q0) ? 'evento' : '';
    var rest = removeCong(q0, cong);
    function toks(x) { return x.split(' ').filter(function (t) { return t && !GS_STOP[t] && (t.length >= 2 || /^\d+$/.test(t)) && !(availW && mesF.explicit && clean(MESES[mesF.idx]) === t); }); }
    var terms = toks(rest), useCong = !!cong && (terms.length > 0 || role || (availW && mesF.explicit));
    if (hint === 'ausencia') terms = terms.filter(function (t) { return !/^(ausenci|ausente|falta|sustitut)/.test(t); });
    if (!terms.length && cong && !useCong) terms = toks(q0);
    if (hint === 'ausencia') terms = terms.filter(function (t) { return !/^(ausenci|ausente|falta|sustitut)/.test(t); });
    if (cong && !useCong) cong = '';
    terms = terms.filter(function (t) { return !/^(anciano|ancianos|siervo|siervos|ministerial|ministeriales)$/.test(t); });
    if (!terms.length && !phones.length && !emails.length && !(role || useCong || (availW && mesF.explicit)) && hint !== 'ausencia') return null;
    var docs = gsDocs(hint === 'tel' && (phones.length || emails.length) ? 'tel' : hint), res = [];
    docs.forEach(function (d) {
      if (d.t === 'persona') {
        if (useCong && clean(d.s.congregacion) !== clean(cong)) return;
        if (role && !rolMatch(d.s.rol, role)) return;
        if (availW && mesF.explicit && estadoMes(d.s, mesF.idx) !== 'disponible') return;
      } else if (d.t === 'discurso' && useCong && clean(d.a.origen) !== clean(cong) && clean(d.a.destino) !== clean(cong)) return;
      else if ((role || (availW && mesF.explicit)) && d.t !== 'persona' && (terms.length || phones.length || emails.length)) { if (role) return; }
      var fields = d.f.filter(function (f) { return f[1] && (hint !== 'notas' || f[0] === 'notas' || f[0] === 'descripción'); });
      var total = 0, matched = 0, hits = [];
      terms.forEach(function (t) {
        var best = 0, bf = null;
        fields.forEach(function (f) { var m = fieldMatch(t, f[1]); if (m && m * f[2] > best) { best = m * f[2]; bf = f; } });
        if (best) { matched++; total += best; hits.push(bf); }
      });
      phones.forEach(function (ph) { fields.forEach(function (f) { if (f[3] === 'phone' && digitsOf(f[1]).indexOf(ph) >= 0) { matched++; total += 6; hits.push(f); } }); });
      emails.forEach(function (em) { fields.forEach(function (f) { if (f[3] === 'email' && String(f[1]).toLowerCase().indexOf(em) >= 0) { matched++; total += 6; hits.push(f); } }); });
      var need = terms.length + (phones.length ? 1 : 0) + (emails.length ? 1 : 0);
      if (!need) { res.push({ d: d, total: 1, hits: [], full: true }); return; }
      if (matched >= need) res.push({ d: d, total: total, hits: hits, full: true });
      else if (need >= 2 && matched >= Math.ceil(need / 2) && matched > 0) res.push({ d: d, total: total * 0.4, hits: hits, full: false });
    });
    var full = res.filter(function (x) { return x.full; }), usePart = !full.length;
    var list = (usePart ? res : full).sort(function (a, b) { return b.total - a.total; });
    if (!list.length) return null;
    list.forEach(function (x) { x.d.hits = x.hits; });
    if (!usePart && list.length === 1 && list[0].d.t === 'persona' && !phones.length && !emails.length) {
      var h1 = list[0].hits.filter(function (x) { return x[0] !== 'nombre' && x[1]; })[0];
      return (h1 ? '<span class="dsa-dim">Coincide en ' + esc(h1[0]) + ': ' + gsSnippet(h1[1], terms) + '</span><br>' : '') + ficha(list[0].d.s, 'ficha', { date: null, mes: null });
    }
    var order = ['persona', 'tema', 'cong', 'ausencia', 'discurso', 'evento'], names = { persona: 'Personas', tema: 'Bosquejos', cong: 'Congregaciones', ausencia: 'Ausencias', discurso: 'Discursos', evento: 'Eventos' };
    var shown = terms.concat(phones, emails).map(function (x) { return x; });
    var out = (usePart ? 'Coincidencias parciales' : 'Encontré <b>' + list.length + '</b> resultado(s)') + (shown.length ? ' para «' + esc(shown.join(' ')) + '»' : '') + (useCong ? ' · ' + esc(cong) : '') + (role ? ' · ' + (role === 'anciano' ? 'ancianos' : 'siervos ministeriales') : '') + (availW && mesF.explicit ? ' · disponibles en ' + esc(MESES[mesF.idx]) : '') + ':';
    order.forEach(function (ty) {
      var g = list.filter(function (x) { return x.d.t === ty; });
      if (!g.length) return;
      out += '<br><b>' + names[ty] + ' (' + g.length + ')</b><ul>' + limitList(g.map(function (x) { return gsLine(x.d, terms); }), 5) + '</ul>';
    });
    return out;
  }
  function sinResultados(raw) {
    return 'No encontré «' + esc(String(raw).replace(/\s+/g, ' ').trim().slice(0, 60)) + '» en personas, notas, bosquejos, congregaciones, contactos, cánticos, calificaciones, ausencias, discursos ni eventos de la app.<br><span class="dsa-dim">Prueba con otra palabra, un número de teléfono, un título de bosquejo o parte de un nombre.</span>';
  }
  var SEARCH_VERB = /^(busca|buscar|buscame|busquen|encuentra|encontrar|localiza|donde (aparece|esta|dice|se menciona)|que hay (de|sobre|con)|quien (menciona|tiene anotado|dice)|menciona|con la palabra|contiene|de quien es)\b/;
  var TOPIC_Q = /\b(bosquejos?|temas?|notas?|anotaciones?|discursos?)\b.*\b(sobre|acerca de|trata(n)? de|habla(n)? de|relacionad[oa]s? con|menciona(n)?|que dice(n)?)\b|\bquien(es)? (menciona|tiene anotado|dice)\b/;

  function core(raw) {
    var q0 = clean(raw);
    if (!q0) return '';
    if (!speakers().length && !(W.allAssignments || []).length) {
      return 'Aún no hay datos cargados. Sincroniza Google Sheets o carga el Excel y vuelve a preguntar.';
    }
    if (/^(hola|buenas?|buenos dias|saludos)\b/.test(q0)) return saludo();
    if (/\bpdf\b|exportar|descargar|imprimir/.test(q0)) return ansPdf(q0, detectMonth(q0));
    if (/\bayuda\b|que puedes|que sabes|como funcionas/.test(q0)) return helpText();

    if (pending !== null && pickSets[pending]) {
      var ps = pickSets[pending], pc = detectCong(q0);
      if (pc) {
        var pf = ps.c.filter(function (x) { return clean(x.congregacion) === clean(pc); });
        if (pf.length) {
          pending = null;
          return pf.map(function (x) { return ficha(x, ps.q, ps.ctx); }).join('<hr class="dsa-hr">');
        }
      }
      pending = null;
    }
    if (SEARCH_VERB.test(q0) || (TOPIC_Q.test(q0) && !(/\bnota|anotacion/.test(q0) && detectSpeakers(removeCong(q0, detectCong(q0))).length))) {
      var gs0 = buscarGlobal(raw, false);
      return gs0 || sinResultados(q0.replace(SEARCH_VERB, '').trim() || q0);
    }
    var date = detectDate(plain(raw));
    var mes = date ? { idx: date.getMonth(), explicit: true } : detectMonth(q0);
    var tema = date ? q0.match(/\b(?:tema|bosquejo)\s*(?:n\s*)?(\d{1,3})\b/) : q0.match(/\b(?:tema|bosquejo|discurso|numero|no)\s*(?:n\s*)?(\d{1,3})\b/);
    var ctx = { date: date, mes: mes };
    var range = date ? null : detectRange(plain(raw));
    var cong = detectCong(q0);
    var q = removeCong(q0, cong);
    var role = roleFilter(q0);
    var wantList = /disponib|libre/.test(q0), wantAsig = /asign|discurs|hablar|habla|presenta|visita|proxim|agenda|salida|calendario|cuando|quien va|quien viene/.test(q0);
    var wantContact = /telefon|numero|celular|whatsapp|llamar|contacto|encargado|coordinador|horario|\bhora\b|directorio/.test(q0);

    var availQ = /\bpued(e|en)\b|podr|disponib|libre/.test(q0);
    var notAvailQ = /\bno (estan?|esta|estara|estaran|pued(e|en)|podra|podran|disponibles?|disponen|libres?|asist\w*|puedo)\b|\bocupad[oa]s\b|\bindisponibles?\b|\bsin disponibilidad\b/.test(q0);
    var pastQ = /\bya (se )?(dier|dio|hicier|presentaron|discursaron)|\bhistorial\b|\bque se dieron\b|\bfue el ultimo\b|\bdiscursaron\b|\bdiscursos? (pasad|anterior|de ayer)|\bultimos? discursos\b/.test(q0);
    var noTalkQ = /sin discursar|sin salir|\bno (ha|han|hemos) (discursado|salido|dado|hablado)|\bnunca (ha |han )?(discurs|salid)|mas tiempo (sin|que)|lleva(n)? (mas )?(tiempo|sin)|menos (veces|salidas)/.test(q0);
    var moreQ = /mas (veces|discursos|salidas)|\bel que mas (discurs|sale|ha dado|habla)|mas activ|discurso mas|discurso(o)? mas veces|\bdiscurs(o|ó)? mas\b/.test(q0);
    var spec0 = date ? { kind: 'day', date: date } : range ? { kind: 'range', start: range.start, end: range.end, label: range.label } : mes.explicit ? { kind: 'month', idx: mes.idx, year: (q0.match(/\b(20\d{2})\b/) || [])[1] ? +q0.match(/\b(20\d{2})\b/)[1] : 0 } : { kind: 'upcoming' };
    var songs = songQuery(q0);
    if (songs) {
      var tmq = q0.match(/\b(?:tema|bosquejo)\s*(?:n\s*)?(\d{1,3})\b/), tmN = tmq ? String(parseInt(tmq[1], 10)) : '';
      if (availQ || date) return ansDispFiltrada(mes, date, cong, role, tmN, songs);
      return ansCantico(songs, tmN, cong, role);
    }
    if (/cantic|cancion/.test(q0) && /mas usad|mas comun|frecuen|repet|popular/.test(q0)) return ansCanticosTop(cong);
    var noSpk = !detectSpeakers(removeCong(q0, cong)).length;
    if (noTalkQ && noSpk) return ansSinDiscursar(cong, role);
    if (moreQ && noSpk && !/cantic|cancion/.test(q0)) return ansRanking(cong, role);
    if (/\bcongregaciones\b/.test(q0) && !cong && !/contacto|encargad|coordinador/.test(q0) && /\blista\b|listado|cuales|cuantas|todas|que congregaciones|dime las|muestrame las|nombres de las/.test(q0)) return ansCongs();
    if (notAvailQ && !date && noSpk) return ansNoDisponibles(mes, cong, role);
    if (pastQ && noSpk && !date) return ansAsignaciones(q0 + ' historial', mes, cong, null);
    var cnt = ansCuenta(q0, q, cong, role, mes);
    if (cnt) return cnt;
    if (/\b(?:cuant[oa]s|cuanto|cantidad)\b/.test(q0) && (role || cong) && noSpk && !/\bdiscursos?\b|\bsalidas?\b|\bvisitas?\b/.test(q0)) return ansConteo(cong, role);
    if (tema && availQ) return ansDispFiltrada(mes, date, cong, role, String(parseInt(tema[1], 10)), null);
    if (tema && !/\bmes\b/.test(q0)) return ansTema(parseInt(tema[1], 10));
    var revQ = /\brevis|\bverific|conflicto|problema|inconsisten|alerta|errores|que falta|\bresumen\b/.test(q0);
    if (revQ && !wantList && !/\bpued/.test(q0) && ((date || range || mes.explicit) || /\brevis|\bverific|conflicto|problema|inconsisten|alerta|errores|que falta/.test(q0)) && !detectSpeakers(q).length) return ansRevision(spec0, cong);
    if (/\bcuant[oa]s\b|\btotal\b|\bresumen\b|\bresum|\bestadistic/.test(q0) && noSpk) return ansStats(cong);

    var spk = detectSpeakers(q);
    if (spk.fuzzy) noteOut += '<span class="dsa-dim">Interpreté «' + esc(spk.map(function (x) { return x.nombre; }).join(' / ')) + '».</span><br>';
    var visitIntent = /\bvendr|\bvien|\bvenir\b|\bvisit|\bllega|\brecib|\bsale\b|\bsalen\b|\bsaldr|\bsalidas?\b|\bira\b|\biran\b|quien(es)? (discurs|habl|presenta)|que discursos?|cuales discursos?/.test(q0);
    var avail = /\bpued(e|en)\b|podr|disponib|libre|ocupad|conflicto/.test(q0);
    var spec = date ? { kind: 'day', date: date } : range ? { kind: 'range', start: range.start, end: range.end, label: range.label } : mes.explicit ? { kind: 'month', idx: mes.idx, year: (q0.match(/\b(20\d{2})\b/) || [])[1] ? +q0.match(/\b(20\d{2})\b/)[1] : 0 } : { kind: 'upcoming' };
    var vdir = cong ? dirOf(q0, cong) : dirVerb(q0);
    var recIntent = /recomien|sugier|sugerenc|a quien (asign|pued|conviene|elijo)|mejor (orador|candidato|opcion)|quien me conviene|propon|\b(dame|necesito|busco|quiero|consigue|encuentra|ponme)\b.*\b(un|una|algun|alguien)\b.*\b(orador|discursante|candidato|hermano|anciano|siervo)\b|\b(necesito|busco|dame|quiero)\s+(a\s+)?alguien\b|\b(orador|discursante)\b.*\bpara\b.*\b(el|este|proximo)\b/.test(q0) && !/\bquienes? (son|hay)\b|\blos (oradores|discursantes)\b/.test(q0);
    if (recIntent && !spk.length) return ansRecomendar(q0, date, cong, vdir, role);
    if (spk.length && cong && vdir === 'dest' && (wantAsig || visitIntent) && !avail) return ansVisita(q0, spec, cong, 'dest', spk);
    var wantNotes = /nota|anotacion|observacion/.test(q0);
    if (spk.length && cong) {
      var sf = spk.filter(function (x) { return clean(x.congregacion) === clean(cong); });
      if (!sf.length) {
        return pickList(spk, q0, 'No encontré a esa persona en <b>' + esc(cong) + '</b>. Hay ' + spk.length + ' con ese nombre en otra congregación:', ctx);
      }
      spk = sf;
    }
    if (cong && wantContact && !spk.length) return ansCong(cong, q0);

    if (spk.length) {
      if (spk.length === 1) return ficha(spk[0], q0, ctx);
      if (cong) return 'Hay <b>' + spk.length + '</b> con ese nombre en ' + esc(cong) + ':<br>' + spk.map(function (x) { return ficha(x, q0, ctx); }).join('<hr class="dsa-hr">');
      return pickList(spk, q0, 'Encontré <b>' + spk.length + '</b> personas con ese nombre:', ctx);
    }
    if (/\b(bosquejos?|temas?|catalogo)\b/.test(q0) && !/sobre|habla|trata|bloquead|calificaci/.test(q0)) return ansBosquejos(q0);
    if (/\b(canticos?|canciones)\b/.test(q0)) return ansCanticos(cong, role);
    if (!cong && /encargad|coordinador/.test(q0) && matrizActual()) return ansCong(matrizActual(), q0);
    if (wantContact && !cong) return ansContactos();
    if (date && (wantList || /\bpued(e|en)\b|podr|ocupad|conflicto|compromiso|hay alguien/.test(q0))) return ansDisponiblesFecha(date, cong, role);
    if (!avail && (visitIntent || ((date || range) && wantAsig))) return ansVisita(q0, spec, cong, vdir);
    if (date && wantAsig) return ansAsigFecha(date, cong);
    if (wantNotes) return ansNotas(cong);
    if (wantList || (availQ && mes.explicit)) return ansDisponibles(q0, mes, cong, role);
    var nTok = q0.split(' ').filter(Boolean).length;
    if (wantAsig) { if (nTok >= 5 && !date && !range && !mes.explicit) weakHit = true; return ansAsignaciones(q0, mes, cong, null); }
    if (cong) { if (nTok >= 5 && !wantContact) weakHit = true; return ansCong(cong, q0); }
    if (/cuant|total|resumen|estadistic/.test(q0)) return ansStats(cong);
    if (/recordatorio|plantilla/.test(q0)) return ansRecordatorio();
    var gsAuto = buscarGlobal(raw, true);
    if (gsAuto) return gsAuto;
    return fallbackHtml(date, mes, cong);
  }

  var CHARLA = /^(muchas |mil )?(gracias|ok|okay|vale|listo|perfecto|genial|excelente|buenisimo|dale|entendido|de acuerdo|chao|adios|hasta luego|nos vemos|que bien|muy bien|bien|bueno|super|claro)( (gracias|amigo|claude))?$/;
  function responder(raw) {
    noteOut = ''; weakHit = false;
    raw = expandAbbr(raw);
    if (CHARLA.test(clean(raw))) return '¡Con gusto! 😊 Aquí estoy si necesitas algo más.';
    var r0 = raw;
    if (pending === null) { r0 = followUp(raw); if (r0 !== raw) noteOut = '<span class="dsa-dim">Entendí: «' + esc(r0) + '»</span><br>'; }
    var out = core(r0);
    if (!isFallback(out)) remember(r0);
    return noteOut + out;
  }

  /* ---------- IA en la nube (Google Gemini, gratis): planifica con herramientas locales y sintetiza SOLO con tus datos ---------- */
  var ai = { on: false, pref: 'ask', key: '', model: '', models: [], err: '', onIdle: null };
  var CLOUD_BASE = 'https://generativelanguage.googleapis.com/v1beta';
  var CLOUD_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3-flash-preview', 'gemini-3.1-flash-lite', 'gemini-2.5-pro'];
  var AI_TIMEOUT_MS = 25000;
  var AI_HISTORY_MAX = 6;
  var chatHistory = [];
  var convEpoch = 0;

  try {
    var LS = W.localStorage;
    if (LS) {
      ai.key = String(LS.getItem('dsa_gemini_key') || '');
      ai.model = String(LS.getItem('dsa_ai_model') || '');
      var pv = String(LS.getItem('dsa_ai') || '');
      ai.pref = pv === '0' ? 'off' : (ai.key ? 'on' : 'ask');
      try { if (LS.getItem('dsa_ai_key')) LS.removeItem('dsa_ai_key'); } catch (e0) {}
    }
  } catch (e) {}
  if (!ai.model) ai.model = CLOUD_MODELS[0];
  ai.on = !!ai.key && ai.pref !== 'off';
  function aiSave() { ai.pref = ai.on ? 'on' : 'off'; try { W.localStorage.setItem('dsa_ai', ai.on ? '1' : '0'); } catch (e) {} }
  function aiKeySave(k) { ai.key = k; try { W.localStorage.setItem('dsa_gemini_key', k); } catch (e) {} }
  function aiKeyDel() { ai.key = ''; ai.model = CLOUD_MODELS[0]; ai.models = []; try { W.localStorage.removeItem('dsa_gemini_key'); W.localStorage.removeItem('dsa_ai_model'); } catch (e) {} }
  function aiModelSave(m) { ai.model = m; try { W.localStorage.setItem('dsa_ai_model', m); } catch (e) {} }
  function aiSupported() { return typeof fetch === 'function'; }
  function isFallback(html) { return String(html).indexOf('No encontré eso en los datos') >= 0; }

  function htmlToPlain(html, maxLen) {
    var s = String(html == null ? '' : html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/li>/gi, '\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<hr[^>]*>/gi, '\n---\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (maxLen && s.length > maxLen) s = s.slice(0, maxLen) + '…';
    return s;
  }
  function pushHistory(userText, botHtml) {
    if (!userText) return;
    chatHistory.push({ role: 'user', text: String(userText).trim().slice(0, 400) });
    if (botHtml) chatHistory.push({ role: 'assistant', text: htmlToPlain(botHtml, 650) });
    while (chatHistory.length > AI_HISTORY_MAX * 2) chatHistory.shift();
  }
  function clearHistory() {
    chatHistory = [];
    last = { raw: '', spk: null, cong: '' };
    pending = null;
    convEpoch++;
  }
  function historyBlock() {
    if (!chatHistory.length) return '';
    return chatHistory.slice(-8).map(function (m) {
      return (m.role === 'user' ? 'Usuario' : 'Asistente') + ': ' + m.text;
    }).join('\n');
  }
  function todayInfo() {
    var d = startOfDay(new Date());
    var nextSat = nextSaturday();
    var nextSun = addDays(nextSat, 1);
    return {
      iso: isoDay(d),
      largo: fmtLong(d),
      diaSemana: DIAS_ES[d.getDay()],
      mes: MESES[d.getMonth()],
      anio: d.getFullYear(),
      proximoSabado: fmtLong(nextSat) + ' (' + isoDay(nextSat) + ')',
      proximoDomingo: fmtLong(nextSun) + ' (' + isoDay(nextSun) + ')'
    };
  }

  function geminiSchema(s) {
    if (!s || typeof s !== 'object') return s;
    if (Array.isArray(s)) return s.map(geminiSchema);
    var o = {}, k;
    for (k in s) {
      if (!Object.prototype.hasOwnProperty.call(s, k) || k === 'additionalProperties') continue;
      if (k === 'type' && typeof s[k] === 'string') o[k] = s[k].toUpperCase();
      else if (k === 'properties' && s[k] && typeof s[k] === 'object') { o[k] = {}; for (var p in s[k]) o[k][p] = geminiSchema(s[k][p]); }
      else o[k] = geminiSchema(s[k]);
    }
    return o;
  }
  async function aiHttp(url, opts) {
    var ac = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = null;
    var fetchOpts = Object.assign({}, opts || {});
    if (ac) {
      fetchOpts.signal = ac.signal;
      timer = setTimeout(function () { try { ac.abort(); } catch (e) {} }, AI_TIMEOUT_MS);
    }
    try {
      var r = await fetch(url, fetchOpts);
      if (!r.ok) {
        var t = '';
        try { t = (await r.text()).slice(0, 600); } catch (e) {}
        var msg = t;
        try { var jj = JSON.parse(t); if (jj && jj.error && jj.error.message) msg = jj.error.message; } catch (e1) {}
        var er = new Error('HTTP ' + r.status + (msg ? ' ' + msg.slice(0, 180) : ''));
        er.status = r.status; throw er;
      }
      return await r.json();
    } catch (e) {
      if (e && e.name === 'AbortError') {
        var te = new Error('Tiempo de espera agotado (' + Math.round(AI_TIMEOUT_MS / 1000) + 's)');
        te.status = 504; te.timeout = true; throw te;
      }
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  function aiGeminiPayload(body) {
    var msgs = Array.isArray(body.messages) ? body.messages : [];
    var sys = [], contents = [];
    msgs.forEach(function (m) {
      if (!m) return;
      var txt = String(m.content == null ? '' : m.content);
      if (m.role === 'system') { sys.push(txt); return; }
      contents.push({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: txt }] });
    });
    var out = { contents: contents };
    if (sys.length) out.system_instruction = { parts: [{ text: sys.join('\n\n') }] };
    var gc = {};
    if (typeof body.temperature === 'number') gc.temperature = body.temperature;
    if (body.max_tokens) gc.maxOutputTokens = body.max_tokens;
    if (body.response_format && body.response_format.schema) {
      try { var sch = typeof body.response_format.schema === 'string' ? JSON.parse(body.response_format.schema) : body.response_format.schema; gc.responseMimeType = 'application/json'; gc.responseSchema = geminiSchema(sch); } catch (e) {}
    }
    if (body.thinking) {
      if (body.thinking.type === 'disabled') gc.thinkingConfig = { thinkingBudget: 0 };
      else if (body.thinking.type === 'enabled' && body.thinking.budget > 0) gc.thinkingConfig = { thinkingBudget: body.thinking.budget };
    }
    if (Object.keys(gc).length) out.generationConfig = gc;
    return out;
  }
  function aiModelCandidates() {
    var base = ai.models && ai.models.length ? ai.models : CLOUD_MODELS;
    return [ai.model].concat(base, CLOUD_MODELS).filter(function (m, i, a) { return m && a.indexOf(m) === i; });
  }
  async function aiPost(body) {
    var payload = aiGeminiPayload(body);
    var cands = aiModelCandidates(), lastErr = null;
    for (var i = 0; i < cands.length; i++) {
      var model = cands[i];
      try {
        var res = await aiHttp(CLOUD_BASE + '/models/' + encodeURIComponent(model) + ':generateContent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ai.key },
          body: JSON.stringify(payload)
        });
        if (ai.model !== model) aiModelSave(model);
        return res;
      } catch (e) {
        lastErr = e;
        var msg = String((e && e.message) || '');
        var rotate = !!e && (e.status === 404 || e.status === 429 || e.status === 500 || e.status === 502 || e.status === 503 || e.status === 504 || e.timeout || (e.status === 400 && !/api key|invalid json|generationconfig|thinking|schema|field/i.test(msg) && /not found|not supported|unsupported|not available|does not exist|deprecated|no longer/i.test(msg)));
        if (!rotate || i >= cands.length - 1) throw e;
      }
    }
    throw lastErr;
  }
  async function aiListModels() {
    var res = await aiHttp(CLOUD_BASE + '/models', { headers: { 'x-goog-api-key': ai.key } });
    var arr = (res && res.models) || [], avail = {};
    arr.forEach(function (m) {
      var n = String((m && m.name) || '').replace(/^models\//, '');
      var meth = (m && m.supportedGenerationMethods) || [];
      if (n && (!meth.length || meth.indexOf('generateContent') >= 0)) avail[n] = 1;
    });
    var ordered = [];
    CLOUD_MODELS.forEach(function (n) { if (avail[n]) { ordered.push(n); delete avail[n]; } });
    Object.keys(avail).forEach(function (n) { if (/^gemini-/.test(n) && !/image|tts|embedding|audio|live|native|veo|imagen|robotics/i.test(n) && ordered.indexOf(n) < 0) ordered.push(n); });
    ai.models = ordered.length ? ordered : CLOUD_MODELS.slice();
    return ai.models;
  }
  function aiText(res) {
    var c = res && res.candidates && res.candidates[0];
    var parts = c && c.content && c.content.parts;
    if (!parts || !parts.length) return '';
    return parts.filter(function (p) { return p && typeof p.text === 'string' && !p.thought; }).map(function (p) { return p.text; }).join('');
  }
  var DIAS_ES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
  function fechaTxt(d) { return d.getDate() + ' de ' + MESES[d.getMonth()].toLowerCase(); }

  /* ---------- compatibilidad Etapa 1: intents clásicos ---------- */
  var AI_INTENTS = ['disponibles', 'no_disponibles', 'quien_puede', 'visitas', 'salidas', 'persona_fecha', 'persona_agenda', 'ficha', 'telefono', 'notas', 'canticos_persona', 'tema', 'cantico', 'canticos_top', 'canticos_lista', 'bosquejos', 'bloqueados', 'calificaciones', 'ausencias', 'contactos', 'estadisticas', 'eventos', 'recordatorio', 'recomendar', 'revisar', 'pdf', 'proximos', 'encargado', 'sin_discursar', 'mas_veces', 'conteo', 'congregaciones', 'buscar', 'ninguno'];
  var AI_CUANDO = ['', 'hoy', 'manana', 'pasado_manana', 'proximo_sabado', 'proximo_domingo', 'esta_semana', 'proxima_semana', 'fin_de_semana'];
  var CU_TEXT = { hoy: 'hoy', manana: 'mañana', pasado_manana: 'pasado mañana', proximo_sabado: 'el próximo sábado', proximo_domingo: 'el próximo domingo', esta_semana: 'esta semana', proxima_semana: 'la próxima semana', fin_de_semana: 'este fin de semana' };

  function aiSchema() {
    var meses = [''].concat(MESES.map(function (m) { return m.toLowerCase(); }));
    return { type: 'object', additionalProperties: false,
      properties: { intent: { type: 'string', enum: AI_INTENTS }, nombre: { type: 'string' }, congregacion: { type: 'string' }, mes: { type: 'string', enum: meses }, dia: { type: 'integer' }, cuando: { type: 'string', enum: AI_CUANDO }, rol: { type: 'string', enum: ['', 'anciano', 'siervo', 'publicador'] }, tema: { type: 'integer' }, cantico: { type: 'integer' }, texto: { type: 'string' } },
      required: ['intent', 'nombre', 'congregacion', 'mes', 'dia', 'cuando', 'rol', 'tema', 'cantico', 'texto'] };
  }
  function fullSlots(o) { var b = { intent: 'ninguno', nombre: '', congregacion: '', mes: '', dia: 0, cuando: '', rol: '', tema: 0, cantico: 0, texto: '' }; for (var k in o) b[k] = o[k]; return b; }
  var AI_BANK = [
    ['¿quién puede discursar pasado mañana?', { intent: 'quien_puede', cuando: 'pasado_manana' }],
    ['quiénes están libres en marzo', { intent: 'disponibles', mes: 'marzo' }],
    ['ancianos libres en febrero de Castillo con el bosquejo 45', { intent: 'disponibles', mes: 'febrero', congregacion: 'Castillo', rol: 'anciano', tema: 45 }],
    ['quién puede el 14 de marzo', { intent: 'quien_puede', dia: 14, mes: 'marzo' }],
    ['quiénes no pueden en abril', { intent: 'no_disponibles', mes: 'abril' }],
    ['quién viene a Aguayo el sábado', { intent: 'visitas', congregacion: 'Aguayo', cuando: 'proximo_sabado' }],
    ['qué hermano llega a Aguayo el 20 de diciembre', { intent: 'visitas', congregacion: 'Aguayo', dia: 20, mes: 'diciembre' }],
    ['quién sale de Castillo en enero', { intent: 'salidas', congregacion: 'Castillo', mes: 'enero' }],
    ['a dónde va Pedro Gómez el 5 de enero', { intent: 'persona_agenda', nombre: 'Pedro Gómez', dia: 5, mes: 'enero' }],
    ['Pedro Gómez está libre el 14 de marzo', { intent: 'persona_fecha', nombre: 'Pedro Gómez', dia: 14, mes: 'marzo' }],
    ['disponibilidad de Pedro Gómez en marzo', { intent: 'persona_fecha', nombre: 'Pedro Gómez', mes: 'marzo' }],
    ['pásame el cel de gabrel matos', { intent: 'telefono', nombre: 'gabrel matos' }],
    ['dame los datos de juan perez de los rios', { intent: 'ficha', nombre: 'juan perez', congregacion: 'los rios' }],
    ['cuándo le toca a Gabriel Matos', { intent: 'ficha', nombre: 'Gabriel Matos' }],
    ['qué notas tiene israel de castro', { intent: 'notas', nombre: 'israel de castro' }],
    ['qué cánticos usa gabriel matos', { intent: 'canticos_persona', nombre: 'gabriel matos' }],
    ['quiénes tienen el cántico 88', { intent: 'cantico', cantico: 88 }],
    ['de qué trata el tema 45', { intent: 'tema', tema: 45 }],
    ['cuáles son los cánticos que más se repiten', { intent: 'canticos_top' }],
    ['recomiéndame a alguien para el sábado que viene', { intent: 'recomendar', cuando: 'proximo_sabado' }],
    ['necesito un orador para el 3 de abril en Aguayo', { intent: 'recomendar', dia: 3, mes: 'abril', congregacion: 'Aguayo' }],
    ['hay conflictos en las asignaciones de enero', { intent: 'revisar', mes: 'enero' }],
    ['cómo vamos esta semana', { intent: 'revisar', cuando: 'esta_semana' }],
    ['hazme el pdf de discursos de marzo', { intent: 'pdf', mes: 'marzo' }],
    ['qué discursos vienen', { intent: 'proximos' }],
    ['quién es el encargado de Aguayo', { intent: 'encargado', congregacion: 'Aguayo' }],
    ['quién lleva más tiempo sin salir', { intent: 'sin_discursar' }],
    ['quién ha dado más discursos', { intent: 'mas_veces' }],
    ['cuántos ancianos tiene Castillo', { intent: 'conteo', congregacion: 'Castillo', rol: 'anciano' }],
    ['cuántos publicadores hay', { intent: 'conteo', rol: 'publicador' }],
    ['qué congregaciones hay', { intent: 'congregaciones' }],
    ['qué bosquejos hablan de la familia', { intent: 'buscar', texto: 'familia' }],
    ['quién tiene anotado que viaja', { intent: 'buscar', texto: 'viaja' }],
    ['de quién es el 849-754-5533', { intent: 'buscar', texto: '849-754-5533' }],
    ['indícame los bosquejos', { intent: 'bosquejos' }],
    ['qué temas están bloqueados', { intent: 'bloqueados' }],
    ['muéstrame las estadísticas', { intent: 'estadisticas' }],
    ['dame las calificaciones', { intent: 'calificaciones' }],
    ['qué ausencias hay registradas', { intent: 'ausencias' }],
    ['dame los contactos de las congregaciones', { intent: 'contactos' }],
    ['qué eventos hay en marzo', { intent: 'eventos', mes: 'marzo' }],
    ['qué eventos hay', { intent: 'eventos' }],
    ['cuál es el recordatorio actual', { intent: 'recordatorio' }],
    ['lista de cánticos', { intent: 'canticos_lista' }],
    ['qué temas bloqueados hay en Castillo', { intent: 'bloqueados', congregacion: 'Castillo' }],
    ['cuántas ausencias hay en Aguayo', { intent: 'ausencias', congregacion: 'Aguayo' }],
    ['cuál es la capital de Francia', { intent: 'ninguno' }]
  ];
  function aiExamples(q) {
    var qt = {}; clean(q).split(' ').forEach(function (t) { if (t.length >= 3 && !STOP[t]) qt[t] = 1; });
    var sc = AI_BANK.map(function (e, i) {
      var n = 0; clean(e[0]).split(' ').forEach(function (t) { if (qt[t]) n++; });
      return { e: e, i: i, n: n };
    });
    var top = sc.slice().sort(function (a, b) { return b.n - a.n || a.i - b.i; }).slice(0, 4);
    var picked = top.map(function (x) { return x.e; });
    var none = AI_BANK[AI_BANK.length - 1];
    if (picked.indexOf(none) < 0) picked.push(none);
    return picked.reverse();
  }
  function aiMessages(q) {
    var td = todayInfo(), matriz = matrizActual() || '(sin definir)';
    var hist = historyBlock();
    var sys = 'Extrae los datos de la pregunta de una app de discursos públicos y responde SOLO un JSON. ' +
      'Hoy es ' + td.largo + ' (' + td.iso + '). Próximo sábado: ' + td.proximoSabado + '. Congregación matriz: ' + matriz + '. ' +
      'intent: disponibles=quién está libre en un mes; quien_puede=quién puede en una fecha; no_disponibles; visitas=quién viene a una congregación; salidas=quién sale de una congregación; persona_fecha=disponibilidad de una persona; persona_agenda=a dónde va una persona; ficha, telefono, notas, canticos_persona=datos de una persona; tema=un bosquejo; cantico=quién usa un cántico; canticos_top; canticos_lista=cánticos por discursante; bosquejos=catálogo de bosquejos; bloqueados=temas bloqueados; calificaciones; ausencias; contactos=directorio de congregaciones; estadisticas=resumen y conteos de toda la app; eventos=calendario de eventos; recordatorio=plantilla de recordatorio; recomendar=sugerir un orador; revisar=conflictos o resumen; pdf; proximos=próximos discursos; encargado; sin_discursar; mas_veces; conteo; congregaciones; buscar=buscar una palabra, teléfono, correo o título en toda la app (usa texto); ninguno=no tiene relación con la app. ' +
      'Copia nombres y congregaciones tal como están escritos en la pregunta (o en la conversación reciente si la pregunta usa pronombres como "su", "él", "esa congregación"). Usa cuando solo para fechas relativas; si hay día y mes usa dia y mes.' +
      (hist ? '\n\nConversación reciente:\n' + hist : '');
    var msgs = [{ role: 'system', content: sys }];
    aiExamples(q).forEach(function (e) { msgs.push({ role: 'user', content: e[0] }); msgs.push({ role: 'assistant', content: JSON.stringify(fullSlots(e[1])) }); });
    msgs.push({ role: 'user', content: String(q) });
    return msgs;
  }
  function aiParse(txt) {
    var t = String(txt == null ? '' : txt), m = t.match(/\{[\s\S]*\}/);
    if (!m) return null;
    try { var o = JSON.parse(m[0]); return o && typeof o === 'object' ? o : null; } catch (e) { return null; }
  }
  function resolveCong(str) {
    var c = String(str || '').trim();
    if (!c) return { ok: true, name: '' };
    var q = clean(c);
    if (/^(la\s+)?matriz$|^mi congregacion$|^nuestra congregacion$/.test(q)) {
      var mz = matrizActual();
      return mz ? { ok: true, name: mz } : { ok: false, name: '' };
    }
    var cg = detectCong(q);
    if (cg) return { ok: true, name: cg };
    var best = '', bd = 3;
    congNames().forEach(function (n) { var d = lev(clean(n), q); if (d < bd) { bd = d; best = n; } });
    return best && bd <= 2 ? { ok: true, name: best } : { ok: false, name: '' };
  }
  function aiQuery(o, text) {
    if (!o || AI_INTENTS.indexOf(o.intent) < 0 || o.intent === 'ninguno') return null;
    var mes = ''; if (o.mes && MESES.some(function (m) { return m.toLowerCase() === String(o.mes).toLowerCase(); })) mes = String(o.mes).toLowerCase();
    var dia = (+o.dia >= 1 && +o.dia <= 31 && mes) ? +o.dia : 0;
    var F = dia ? 'el ' + dia + ' de ' + mes : (CU_TEXT[o.cuando] || '');
    var cr = resolveCong(o.congregacion); if (!cr.ok) return null;
    var C = cr.name, N = String(o.nombre || '').trim();
    var R = o.rol === 'anciano' ? 'ancianos' : o.rol === 'siervo' ? 'siervos ministeriales' : o.rol === 'publicador' ? 'publicadores' : '';
    var tema = +o.tema > 0 ? +o.tema : 0, can = +o.cantico > 0 ? +o.cantico : 0, q = null;
    var needN = ['persona_fecha', 'persona_agenda', 'ficha', 'telefono', 'notas', 'canticos_persona'];
    if (needN.indexOf(o.intent) >= 0 && !N) return null;
    switch (o.intent) {
      case 'disponibles': q = F && dia ? 'quién puede ' + F : 'disponibles ' + (mes ? 'en ' + mes : (F ? F : 'este mes')) + (R ? ' ' + R : '') + (tema ? ' con el bosquejo ' + tema : '') + (can ? ' con el cántico ' + can : ''); if (C) q += ' de ' + C; break;
      case 'quien_puede': q = 'quién puede ' + (F || (mes ? 'en ' + mes : 'este sábado')) + (C ? ' de ' + C : '') + (R ? ' ' + R : ''); break;
      case 'no_disponibles': q = 'no disponibles en ' + (mes || 'este mes') + (C ? ' de ' + C : '') + (R ? ' ' + R : ''); break;
      case 'visitas': q = 'quién viene' + (C ? ' a ' + C : '') + (F ? ' ' + F : mes ? ' en ' + mes : ''); break;
      case 'salidas': q = (C ? 'salidas de ' + C : 'quién sale') + (F ? ' ' + F : mes ? ' en ' + mes : ''); break;
      case 'persona_fecha': q = N + (C ? ' de ' + C : '') + ' disponible' + (F ? ' ' + F : mes ? ' en ' + mes : ' este mes'); break;
      case 'persona_agenda': q = F ? 'a dónde va ' + N + (C ? ' de ' + C : '') + ' ' + F : 'próximos discursos de ' + N + (C ? ' de ' + C : ''); break;
      case 'ficha': q = 'ficha de ' + N + (C ? ' de ' + C : ''); break;
      case 'telefono': q = 'teléfono de ' + N + (C ? ' de ' + C : ''); break;
      case 'notas': q = 'notas de ' + N + (C ? ' de ' + C : ''); break;
      case 'canticos_persona': q = 'cánticos de ' + N + (C ? ' de ' + C : ''); break;
      case 'tema': if (!tema) return null; q = 'tema ' + tema; break;
      case 'cantico': if (!can) return null; q = 'cántico ' + can + (tema ? ' en el tema ' + tema : '') + (C ? ' en ' + C : '') + (R ? ' ' + R : ''); break;
      case 'canticos_top': q = 'cánticos más usados' + (C ? ' en ' + C : ''); break;
      case 'canticos_lista': q = 'cánticos' + (C ? ' de ' + C : '') + (R ? ' ' + R : ''); break;
      case 'bosquejos': q = 'catálogo de bosquejos'; break;
      case 'bloqueados': q = 'temas bloqueados' + (C ? ' en ' + C : ''); break;
      case 'calificaciones': q = 'calificaciones' + (C ? ' de ' + C : '') + (R ? ' ' + R : ''); break;
      case 'ausencias': q = 'ausencias' + (C ? ' de ' + C : '') + (R ? ' ' + R : ''); break;
      case 'contactos': q = C ? 'contactos de ' + C : 'contactos'; break;
      case 'estadisticas': q = 'estadísticas' + (C ? ' de ' + C : ''); break;
      case 'eventos': q = mes ? 'eventos de ' + mes : 'próximos eventos'; break;
      case 'recordatorio': q = 'recordatorio'; break;
      case 'recomendar': q = 'recomiéndame un orador' + (F ? ' para ' + F : '') + (C ? ' en ' + C : '') + (R ? ' ' + R : ''); break;
      case 'revisar': q = 'revisa los conflictos de ' + (mes || CU_TEXT[o.cuando] || 'los próximos días'); break;
      case 'pdf': q = 'pdf de discursos' + (mes ? ' de ' + mes : ''); break;
      case 'proximos': q = 'próximos discursos' + (C ? ' de ' + C : ''); break;
      case 'encargado': q = C ? 'encargado de ' + C : 'quién es el encargado de discursos'; break;
      case 'sin_discursar': q = 'quién lleva más tiempo sin discursar' + (C ? ' en ' + C : '') + (R ? ' ' + R : ''); break;
      case 'mas_veces': q = 'quién ha discursado más veces' + (C ? ' en ' + C : ''); break;
      case 'conteo': var qc = clean(text), Rt = R; if (!Rt) Rt = /ministerial|\bsiervos?\b/.test(qc) ? 'siervos ministeriales' : /\bancian/.test(qc) ? 'ancianos' : /publicador/.test(qc) ? 'publicadores' : ''; q = 'cuántos ' + (Rt || 'discursantes') + ' hay' + (C ? ' en ' + C : ''); break;
      case 'congregaciones': q = 'lista de congregaciones'; break;
      case 'buscar': if (!String(o.texto || '').trim()) return null; q = 'busca ' + String(o.texto).trim() + (C ? ' en ' + C : '') + (R ? ' ' + R : ''); break;
    }
    return q && aiSafe(text, q) ? q.replace(/\s+/g, ' ').trim() : null;
  }
  var TPL_WORDS = 'busca manana pasado hoy sabado domingo la matriz no veces sin tiempo lleva discursar discursado pasados historial lista congregaciones cuantos disponibles disponible quien puede viene vendra salidas salida ficha telefono notas cantico canticos tema temas recomiendame orador para conflictos revisa resumen esta semana proximos proxima discursos encargado pdf mes anciano ancianos siervo siervos con bosquejo bosquejos discursantes hay mas usados ministeriales ministerial catalogo calificacion calificaciones ausencia ausencias contactos estadisticas evento eventos recordatorio plantilla bloqueado bloqueados directorio cantidad publicador publicadores asignacion asignaciones este ano dias'.split(' ');
  function aiSafe(q, rew) {
    var allowed = {}, qtoks = clean(q).split(' ').filter(Boolean);
    function addAll(str) { clean(str).split(' ').forEach(function (t) { if (t) allowed[t] = 1; }); }
    qtoks.forEach(function (t) { allowed[t] = 1; });
    TPL_WORDS.forEach(function (t) { allowed[t] = 1; });
    Object.keys(STOP).forEach(function (t) { allowed[t] = 1; });
    DIAS.forEach(function (t) { allowed[t] = 1; });
    congNames().forEach(addAll); addAll(matrizActual() || '');
    if (last.spk) { addAll(last.spk.nombre); addAll(last.spk.congregacion); }
    chatHistory.forEach(function (m) { addAll(m.text); });
    return clean(rew).split(' ').every(function (t) {
      if (t.length < 4 || /^\d+$/.test(t) || allowed[t]) return true;
      return qtoks.some(function (k) { return lev(t, k) <= 2; });
    });
  }

  /* ---------- Planificador Agéntico (Etapa 1 inteligente -> herramientas locales -> síntesis Etapa 2) ---------- */
  var AI_TOOLS = ['disponibles', 'no_disponibles', 'persona', 'asignaciones', 'recomendar', 'revisar_conflictos', 'bosquejos', 'canticos', 'ausencias', 'calificaciones', 'contactos', 'eventos', 'estadisticas', 'recordatorio', 'buscar_todo', 'pdf'];
  var COMPLEX_RE = /\b(compara|comparacion|comparar|diferencia|diferencias|por\s*que|explica|explicame|analiza|analisis|equilibr|desequilibr|balance|planifica|plan\b|cronograma|programa\s+el|redacta|redactame|escribe|escribeme|prepara|preparame|whatsapp|mensaje|correo|email|sustituto|reemplazo|reemplaza|cubre|cubrir|prioriza|mejor(?:es)?\s+opcion|peor(?:es)?|no\s+haya|no\s+han|sin\s+haber|nunca\s+ha|frente\s+a|vs\.?|versus|ventaja|desventaja|recomendacion\s+detallada|conviene|tendria\s+que|deberia|deberian|resumen\s+ejecutivo|cuanto\s+falta|falta\s+por|disponible\s+y\s+que|excluye|excepto|menos\s+los|pero\s+no|ademas)\b/;
  var ACTION_DRAFT_RE = /\b(redacta|redactame|escribe|escribeme|prepara|preparame|mensaje|whatsapp|recordatorio\s+para|recordarle)\b/;

  function aiPlanSchema() {
    var meses = [''].concat(MESES.map(function (m) { return m.toLowerCase(); }));
    var toolArgs = {
      type: 'object',
      properties: {
        nombre: { type: 'string' },
        congregacion: { type: 'string' },
        origen: { type: 'string' },
        destino: { type: 'string' },
        direccion: { type: 'string', enum: ['', 'destino', 'origen'] },
        rol: { type: 'string', enum: ['', 'anciano', 'siervo', 'publicador'] },
        mes: { type: 'string', enum: meses },
        anio: { type: 'integer' },
        dia: { type: 'integer' },
        cuando: { type: 'string', enum: AI_CUANDO },
        tema: { type: 'integer' },
        cantico: { type: 'integer' },
        calificacion: { type: 'string' },
        tipo: { type: 'string', enum: ['', 'proximas', 'pasadas', 'todas', 'conflictos'] },
        texto: { type: 'string' },
        solo_bloqueados: { type: 'boolean' },
        mas_usados: { type: 'boolean' },
        no_usados_en: { type: 'string' },
        excluir_conflictos: { type: 'boolean' },
        incluir_sin_discursar: { type: 'boolean' },
        todos: { type: 'boolean' }
      }
    };
    return {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['direct', 'synthesize', 'chat'] },
        rewritten: { type: 'string' },
        tools: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', enum: AI_TOOLS },
              args: toolArgs
            },
            required: ['name']
          }
        }
      },
      required: ['mode', 'rewritten', 'tools']
    };
  }
  function aiPlanMessages(text) {
    var td = todayInfo(), matriz = matrizActual() || '(sin definir)';
    var hist = historyBlock();
    var sys =
      'Eres el planificador del asistente de DiscursApp (solo lectura, gestión de discursos públicos). ' +
      'Hoy es ' + td.largo + ' (' + td.iso + '). Próximo sábado: ' + td.proximoSabado + '. Próximo domingo: ' + td.proximoDomingo + '. ' +
      'Congregación matriz: ' + matriz + '.\n' +
      'Decide qué herramientas locales consultar (1 a 4 llamadas) para responder con datos 100% reales. NUNCA respondas datos tú mismo en esta fase; solo devuelve JSON.\n\n' +
      'Herramientas disponibles:\n' +
      '- disponibles: discursantes disponibles (args: mes, dia, cuando, congregacion, rol, tema, cantico, excluir_conflictos)\n' +
      '- no_disponibles: no disponibles en un mes (args: mes, congregacion, rol)\n' +
      '- persona: ficha completa + historial + conflictos + notas + ausencias (args: nombre, congregacion, mes, dia, cuando)\n' +
      '- asignaciones: salidas/visitas/agenda (args: origen, destino, congregacion, nombre, mes, anio, dia, cuando, tipo=proximas|pasadas|todas|conflictos)\n' +
      '- recomendar: ranking inteligente para una fecha considerando rotación, calificación, conflictos, NR/ND, ausencias y temas no usados/desbloqueados (args: congregacion, direccion=destino|origen, rol, mes, dia, cuando, tema, cantico)\n' +
      '- revisar_conflictos: detecta conflictos de semana, hoja no disponible, notas, eventos bloqueantes, temas bloqueados, temas repetidos en <1 año y NR/ND (args: congregacion, mes, anio, dia, cuando)\n' +
      '- bosquejos: catálogo, tema específico, bloqueados, más usados o NO usados en una congregación (args: tema, texto, solo_bloqueados, mas_usados, no_usados_en)\n' +
      '- canticos: búsqueda por número de cántico, tema, congregación, rol o más usados (args: cantico, tema, congregacion, rol, mas_usados)\n' +
      '- ausencias: ausencias y sustitutos (args: nombre, congregacion, rol)\n' +
      '- calificaciones: lista por calificación A+/A/B/C/NR/ND (args: congregacion, rol, calificacion)\n' +
      '- contactos: encargado, teléfono y horario de congregaciones (args: congregacion)\n' +
      '- eventos: calendario de eventos (args: mes, dia, cuando, todos)\n' +
      '- estadisticas: resumen, balance de salidas/recibos por congregación, conteos por rol, rankings y quién lleva más tiempo sin discursar (args: congregacion, incluir_sin_discursar)\n' +
      '- recordatorio: plantilla de recordatorio y borrador personalizado con la asignación de un orador (args: nombre, congregacion, mes, dia, cuando)\n' +
      '- buscar_todo: búsqueda libre en notas, teléfonos, correos, títulos de bosquejos, ausencias, discursos y eventos (args: texto, congregacion, rol)\n' +
      '- pdf: genera PDF descargable de la matriz (args: mes, anio, todos)\n\n' +
      'Modos:\n' +
      '- "direct": consulta simple y exacta que 1 sola herramienta o el motor local responde directo sin razonamiento extra (p. ej. "teléfono de Juan Pérez", "disponibles en marzo", "pdf de marzo", "contactos").\n' +
      '- "synthesize": pregunta compleja, comparativa, analítica, con varias restricciones, planificación, redacción de mensaje/recordatorio, explicación de "por qué", sustituto, o que requiera combinar 2+ herramientas.\n' +
      '- "chat": saludo, pregunta fuera del ámbito de la app, o solicitud de editar/borrar/agregar datos (la app es solo lectura).\n' +
      'Copia nombres y congregaciones tal como los escribió el usuario o la conversación reciente. Resuelve referencias ("él", "su teléfono", "esa congregación", "de esos") en rewritten y en args.' +
      (hist ? '\n\nConversación reciente:\n' + hist : '');
    return [
      { role: 'system', content: sys },
      { role: 'user', content: String(text) }
    ];
  }

  function resolveDateFromArgs(args) {
    args = args || {};
    var mesIdx = args.mes ? monthIdx(args.mes) : -1;
    var dia = +args.dia || 0;
    var anio = +args.anio || 0;
    if (mesIdx >= 0 && dia >= 1 && dia <= 31) {
      var today = startOfDay(new Date()), y = anio || today.getFullYear();
      var dt = mkDate(y, mesIdx, dia);
      if (dt && !anio && dt < today) dt = mkDate(y + 1, mesIdx, dia);
      if (dt) return { date: dt, range: null, mes: { idx: mesIdx, explicit: true }, anio: dt.getFullYear() };
    }
    var cu = CU_TEXT[args.cuando] || '';
    if (cu) {
      var dt2 = detectDate(plain(cu));
      var rg = dt2 ? null : detectRange(plain(cu));
      if (dt2) return { date: dt2, range: null, mes: { idx: dt2.getMonth(), explicit: true }, anio: dt2.getFullYear() };
      if (rg) return { date: null, range: rg, mes: { idx: rg.start.getMonth(), explicit: false }, anio: rg.start.getFullYear() };
    }
    return { date: null, range: null, mes: { idx: mesIdx >= 0 ? mesIdx : new Date().getMonth(), explicit: mesIdx >= 0 }, anio: anio };
  }
  function resolveSpeakerMatches(nombre, cong) {
    var nq = clean(nombre || '');
    if (!nq) return [];
    var m = detectSpeakers(nq);
    if (cong) {
      var cf = m.filter(function (s) { return clean(s.congregacion) === clean(cong); });
      if (cf.length) return cf;
    }
    return m;
  }
  function spDetailedCtx(sp, date, mesF) {
    var all = assignments().filter(function (a) { return a._date; });
    var today = startOfDay(new Date());
    var mine = all.filter(function (a) { return clean(a.nombre) === clean(sp.nombre) && clean(a.origen) === clean(sp.congregacion); }).sort(function (a, b) { return a._date - b._date; });
    var past = mine.filter(function (a) { return a._date < today; });
    var up = mine.filter(function (a) { return a._date >= today; });
    var lastT = past.length ? past[past.length - 1] : null;
    var days = lastT ? Math.round((today - lastT._date) / 864e5) : null;
    var rval = ratingVal(sp.nombre, sp.congregacion);
    var ownR = !!(W.speakerRatings || {})[sp.nombre + '|' + sp.congregacion];
    var mi = mesF && mesF.explicit ? mesF.idx : (date ? date.getMonth() : today.getMonth());
    var lines = [
      'FICHA: ' + sp.nombre + ' | ' + (sp.rol || 'Anciano') + ' | ' + (sp.congregacion || '—'),
      'Calificación: ' + ratingLabel(rval) + ' (' + rval + (ownR ? '' : ', por defecto') + ')',
      'Teléfono: ' + (sp.telefono && sp.telefono !== '—' ? sp.telefono : '—') + (sp.email && sp.email !== '—' ? ' | Email: ' + sp.email : ''),
      'Disponibilidad: ' + (dispResumen(sp) || 'sin datos'),
      'Salidas totales pasadas: ' + past.length + (lastT ? ' (última: ' + fmtDate(lastT._date) + ' → ' + lastT.destino + ', hace ' + days + ' días)' : ' (sin salidas pasadas registradas)')
    ];
    var temas = (sp.temas || []).map(function (t) { return Number(t); }).filter(function (t) { return !isNaN(t); }).sort(function (a, b) { return a - b; });
    if (temas.length) {
      lines.push('Bosquejos (' + temas.length + '): ' + temas.map(function (t) {
        var blk = isBlockedInMonth(t, mi) ? ' [BLOQUEADO: ' + blockInfo(t) + ']' : '';
        var cn = cantOf(sp, t) ? ' ♪' + cantOf(sp, t) : '';
        return '#' + t + (themeTitle(t) ? ' ' + themeTitle(t) : '') + cn + blk;
      }).join('; '));
    }
    if (hasNotes(sp)) lines.push('Notas adicionales: ' + String(sp.notas).trim());
    if (date) {
      var chk = checkDate(sp, date);
      lines.push('Evaluación para ' + fmtLong(date) + ' (' + isoDay(date) + '): ' +
        (chk.hard.length ? 'NO RECOMENDABLE' : chk.soft.length ? 'VERIFICAR' : 'DISPONIBLE SIN CONFLICTOS'));
      chk.hard.forEach(function (x) { lines.push('  - [BLOQUEO/CONFLICTO] ' + htmlToPlain(x)); });
      chk.soft.forEach(function (x) { lines.push('  - [ADVERTENCIA] ' + htmlToPlain(x)); });
      chk.ok.forEach(function (x) { lines.push('  - [OK] ' + htmlToPlain(x)); });
    }
    if (up.length) lines.push('Próximas asignaciones (' + up.length + '): ' + up.map(asigCtx).join(' | '));
    if (past.length) lines.push('Historial reciente (' + Math.min(past.length, 10) + ' de ' + past.length + '): ' + past.slice(-10).reverse().map(asigCtx).join(' | '));
    var abs = absencesOf(sp);
    if (abs.length) lines.push('Ausencias (' + abs.length + '): ' + abs.map(absCtx).join(' | '));
    return lines.join('\n');
  }

  function runTool(tool, rawText) {
    var name = tool && tool.name || '';
    var a = (tool && tool.args) || {};
    var td = resolveDateFromArgs(a);
    var cr = resolveCong(a.congregacion);
    var cong = cr.ok ? cr.name : '';
    var oCr = resolveCong(a.origen), dCr = resolveCong(a.destino);
    var orig = oCr.ok ? oCr.name : '', dest = dCr.ok ? dCr.name : '';
    var role = a.rol === 'anciano' || a.rol === 'siervo' || a.rol === 'publicador' ? a.rol : '';
    var allAsg = assignments().filter(function (x) { return x._date; });
    var today = startOfDay(new Date());

    if (name === 'disponibles') {
      var mi = td.date ? td.date.getMonth() : td.mes.idx;
      var tema = +a.tema > 0 ? String(+a.tema) : '';
      var can = +a.cantico > 0 ? String(+a.cantico) : '';
      var rows = [], excl = 0, exNR = 0;
      speakers().forEach(function (sp) {
        if (cong && clean(sp.congregacion) !== clean(cong)) return;
        if (role && !rolMatch(sp.rol, role)) return;
        if (estadoMes(sp, mi) !== 'disponible') return;
        if (tema && (sp.temas || []).map(String).indexOf(tema) < 0) return;
        if (can) {
          var hasC = Object.keys(sp.canticos || {}).some(function (t) {
            return String(parseInt(sp.canticos[t], 10)) === can && (!tema || String(t) === tema);
          });
          if (!hasC) return;
        }
        var rv = ratingVal(sp.nombre, sp.congregacion);
        var chk = td.date ? checkDate(sp, td.date, true) : null;
        if (a.excluir_conflictos && chk && chk.hard.length) { excl++; return; }
        if (a.excluir_conflictos && ratingScore(rv) < 0) { exNR++; return; }
        var lt = lastTalk(sp, td.date || today);
        var days = lt ? Math.round(((td.date || today) - lt) / 864e5) : null;
        var line = sp.nombre + ' | ' + sp.congregacion + ' | ' + (sp.rol || 'Anciano') + ' | calif: ' + rv;
        if (sp.telefono && sp.telefono !== '—') line += ' | tel: ' + sp.telefono;
        line += ' | última salida: ' + (days == null ? 'ninguna' : 'hace ' + days + ' días (' + fmtDate(lt) + ')');
        if (chk) {
          line += ' | estado fecha: ' + (chk.hard.length ? 'CONFLICTO (' + chk.hard.map(htmlToPlain).join('; ') + ')' : chk.soft.length ? 'VERIFICAR (' + chk.soft.map(htmlToPlain).join('; ') + ')' : 'OK');
        }
        if (tema) {
          var cn = cantOf(sp, tema);
          line += ' | tema #' + tema + (cn ? ' ♪' + cn : '') + (isBlockedInMonth(tema, mi) ? ' [BLOQUEADO]' : '');
        }
        if (hasNotes(sp)) line += ' | notas: ' + String(sp.notas).trim();
        rows.push(line);
      });
      var head = 'DISPONIBLES ' + (td.date ? 'el ' + fmtLong(td.date) : 'en ' + MESES[mi]) +
        (cong ? ' · ' + cong : '') + (role ? ' · ' + roleLabel(role) : '') +
        (tema ? ' · tema #' + tema + (themeTitle(tema) ? ' ' + themeTitle(tema) : '') + (isBlockedInMonth(tema, mi) ? ' [BLOQUEADO: ' + blockInfo(tema) + ']' : '') : '') +
        (can ? ' · cántico ♪' + can : '') + ': ' + rows.length +
        (excl ? ' (' + excl + ' excluidos por conflicto)' : '') + (exNR ? ' (' + exNR + ' NR/ND excluidos)' : '');
      if (td.date) eventsOn(td.date).forEach(function (e) { head += '\n- EVENTO EN ESA FECHA: ' + evCtx(e); });
      return head + (rows.length ? '\n- ' + rows.join('\n- ') : '\n(Ninguno)');
    }

    if (name === 'no_disponibles') {
      var mi2 = td.mes.idx, nodata = 0, out2 = [];
      filtSp(cong, role).forEach(function (sp) {
        var e = estadoMes(sp, mi2);
        if (!e) { nodata++; return; }
        if (e !== 'disponible') {
          var nh = notesMonth(sp.notas, mi2);
          out2.push(sp.nombre + ' | ' + sp.congregacion + ' | ' + (sp.rol || '') + ' | estado: ' + e + (nh.length ? ' | nota del mes: ' + nh.join(' / ') : ''));
        }
      });
      return 'NO DISPONIBLES en ' + MESES[mi2] + (cong ? ' · ' + cong : '') + (role ? ' · ' + roleLabel(role) : '') + ': ' + out2.length +
        (nodata ? ' (' + nodata + ' sin dato en hoja)' : '') + (out2.length ? '\n- ' + out2.join('\n- ') : '');
    }

    if (name === 'persona') {
      var matches = resolveSpeakerMatches(a.nombre || rawText, cong);
      if (!matches.length) return 'No se encontró al discursante «' + (a.nombre || '') + '».';
      return matches.map(function (sp) { return spDetailedCtx(sp, td.date, td.mes); }).join('\n\n');
    }

    if (name === 'asignaciones') {
      var tipo = a.tipo || '';
      var spF = a.nombre ? resolveSpeakerMatches(a.nombre, orig || cong) : [];
      var list = allAsg.filter(function (x) {
        if (orig && clean(x.origen) !== clean(orig)) return false;
        if (dest && clean(x.destino) !== clean(dest)) return false;
        if (!orig && !dest && cong) {
          if (a.direccion === 'origen' && clean(x.origen) !== clean(cong)) return false;
          else if (a.direccion === 'destino' && clean(x.destino) !== clean(cong)) return false;
          else if (!a.direccion && clean(x.origen) !== clean(cong) && clean(x.destino) !== clean(cong)) return false;
        }
        if (spF.length && !spF.some(function (sp) { return clean(sp.nombre) === clean(x.nombre) && clean(sp.congregacion) === clean(x.origen); })) return false;
        if (td.date) return sameDay(x._date, td.date);
        if (td.range) return x._date >= td.range.start && x._date <= td.range.end;
        if (td.mes.explicit) return x._date.getMonth() === td.mes.idx && (!td.anio || x._date.getFullYear() === td.anio);
        if (td.anio) return x._date.getFullYear() === td.anio;
        if (tipo === 'pasadas') return x._date < today;
        if (tipo === 'todas' || tipo === 'conflictos') return true;
        return x._date >= today;
      });
      list.sort(function (x, y) { return tipo === 'pasadas' ? y._date - x._date : x._date - y._date; });
      if (!list.length) return 'ASIGNACIONES: no hay registros para ese filtro.';
      return 'ASIGNACIONES (' + list.length + '):\n- ' + list.map(function (x) {
        var sp = spOf(x.nombre, x.origen);
        var cn = cantOf(sp, x.temaNum);
        var blk = x.temaNum && isBlockedInMonth(x.temaNum, x._date.getMonth()) ? ' [TEMA BLOQUEADO]' : '';
        return isoDay(x._date) + ' (' + fmtDate(x._date) + ')' + (x.hora && x.hora !== '—' ? ' ' + x.hora : '') + ' | ' +
          x.nombre + ' (' + x.origen + ') → ' + x.destino +
          ' | tema #' + (x.temaNum || '?') + (themeTitle(x.temaNum) ? ' ' + themeTitle(x.temaNum) : '') + (cn ? ' ♪' + cn : '') + blk +
          (sp && sp.telefono && sp.telefono !== '—' ? ' | tel: ' + sp.telefono : '');
      }).join('\n- ');
    }

    if (name === 'recomendar') {
      var rDate = td.date || nextSaturday();
      var rDest = '', rOrig = '';
      if (cong && a.direccion === 'origen') rOrig = cong; else if (cong) rDest = cong;
      if (!rDest) rDest = matrizActual();
      var rmi = rDate.getMonth(), temaReq = +a.tema > 0 ? String(+a.tema) : '', canReq = +a.cantico > 0 ? String(+a.cantico) : '';
      var used = {};
      if (rDest) allAsg.forEach(function (x) { var d = (rDate - x._date) / 864e5; if (clean(x.destino) === clean(rDest) && d >= 0 && d <= 365 && x.temaNum) used[String(x.temaNum)] = 1; });
      var cands = [], exEst = 0, exCon = 0, exRat = 0, exFiltro = 0;
      speakers().forEach(function (sp) {
        if (rOrig && clean(sp.congregacion) !== clean(rOrig)) return;
        if (role && !rolMatch(sp.rol, role)) return;
        if (rDest && clean(sp.congregacion) === clean(rDest)) return;
        if (temaReq && (sp.temas || []).map(String).indexOf(temaReq) < 0) { exFiltro++; return; }
        if (canReq && !Object.keys(sp.canticos || {}).some(function (t) { return String(parseInt(sp.canticos[t], 10)) === canReq && (!temaReq || String(t) === temaReq); })) { exFiltro++; return; }
        var rv = ratingVal(sp.nombre, sp.congregacion), rsc = ratingScore(rv);
        if (rsc < 0) { exRat++; return; }
        if (estadoMes(sp, rmi) !== 'disponible') { exEst++; return; }
        var chk = checkDate(sp, rDate, true);
        if (chk.hard.length) { exCon++; return; }
        var before = allAsg.filter(function (x) { return clean(x.nombre) === clean(sp.nombre) && clean(x.origen) === clean(sp.congregacion) && x._date < rDate; }).sort(function (x, y) { return y._date - x._date; });
        var days = before.length ? Math.round((rDate - before[0]._date) / 864e5) : null;
        var r90 = before.filter(function (x) { return (rDate - x._date) / 864e5 <= 90; }).length;
        var vis = rDest ? before.filter(function (x) { return clean(x.destino) === clean(rDest); }) : [];
        var dv = vis.length ? Math.round((rDate - vis[0]._date) / 864e5) : null;
        var abs = absencesOf(sp).length;
        var score = Math.round(100 + (days == null ? 50 : Math.min(60, days / 3.5)) + (rsc - 70) * 0.45 - r90 * 8 - chk.soft.length * 25 - Math.min(12, abs * 3) + (rDest ? (dv == null || dv > 180 ? 15 : (dv < 60 ? -20 : 0)) : 0));
        var sugTemas = (sp.temas || []).filter(function (t) { return !used[String(t)] && !isBlockedInMonth(t, rmi); }).map(function (t) {
          return '#' + t + (cantOf(sp, t) ? ' ♪' + cantOf(sp, t) : '') + (themeTitle(t) ? ' ' + themeTitle(t) : '');
        });
        cands.push({ sp: sp, rv: rv, score: score, days: days, r90: r90, dv: dv, abs: abs, soft: chk.soft, sug: sugTemas });
      });
      cands.sort(function (x, y) { return y.score - x.score; });
      var outR = 'RECOMENDACIONES para ' + fmtLong(rDate) + ' (' + isoDay(rDate) + ')' + (rDest ? ' · destino: ' + rDest : '') + (rOrig ? ' · de: ' + rOrig : '') + (role ? ' · ' + roleLabel(role) : '') + (temaReq ? ' · tema #' + temaReq : '') + (canReq ? ' · cántico ♪' + canReq : '') +
        '\nDescartados: ' + exEst + ' no disponibles, ' + exCon + ' con conflicto, ' + exRat + ' NR/ND' + (exFiltro ? ', ' + exFiltro + ' sin tema/cántico pedido' : '') + '.';
      eventsOn(rDate).forEach(function (e) { outR += '\nEVENTO EN ESA FECHA: ' + evCtx(e); });
      if (!cands.length) return outR + '\nNingún candidato cumple todas las condiciones.';
      return outR + '\nCandidatos (' + cands.length + '):\n- ' + cands.map(function (x, i) {
        return (i + 1) + '. [score ' + x.score + '] ' + x.sp.nombre + ' (' + x.sp.congregacion + ', ' + (x.sp.rol || 'Anciano') + ', calif ' + x.rv + ')' +
          (x.sp.telefono && x.sp.telefono !== '—' ? ' | tel ' + x.sp.telefono : '') +
          ' | última salida: ' + (x.days == null ? 'ninguna' : 'hace ' + x.days + 'd') +
          ' | 90d: ' + x.r90 +
          (rDest ? ' | última visita a ' + rDest + ': ' + (x.dv == null ? 'nunca' : 'hace ' + x.dv + 'd') : '') +
          (x.abs ? ' | ausencias: ' + x.abs : '') +
          (x.soft.length ? ' | ADVERTENCIAS: ' + x.soft.map(htmlToPlain).join('; ') : ' | sin conflictos') +
          (hasNotes(x.sp) ? ' | notas: ' + String(x.sp.notas).trim() : '') +
          ' | bosquejos nuevos/no bloqueados: ' + (x.sug.length ? x.sug.slice(0, 5).join('; ') : 'ninguno');
      }).join('\n- ');
    }

    if (name === 'revisar_conflictos') {
      var spec = td.date ? { kind: 'day', date: td.date } : td.range ? { kind: 'range', start: td.range.start, end: td.range.end, label: td.range.label } : td.mes.explicit ? { kind: 'month', idx: td.mes.idx, year: td.anio } : { kind: 'upcoming' };
      return 'REVISIÓN DE CONFLICTOS:\n' + htmlToPlain(ansRevision(spec, cong));
    }

    if (name === 'bosquejos') {
      if (a.no_usados_en) {
        var ncr = resolveCong(a.no_usados_en), nc = ncr.ok ? ncr.name : cong;
        if (!nc) return 'Indica la congregación para ver qué bosquejos no se han presentado ahí.';
        var usedT = {};
        allAsg.forEach(function (x) {
          if (clean(x.destino) === clean(nc) && x.temaNum && (!td.anio || x._date.getFullYear() === td.anio)) usedT[String(parseInt(x.temaNum, 10))] = 1;
        });
        var cat = W.themesMap || {}, noUs = Object.keys(cat).filter(function (n) { return !usedT[String(parseInt(n, 10))]; }).sort(function (x, y) { return (+x) - (+y); });
        return 'BOSQUEJOS NO PRESENTADOS EN ' + nc + (td.anio ? ' en ' + td.anio : ' (historial completo)') + ': ' + noUs.length + '\n- ' +
          noUs.map(function (n) { return '#' + n + ' ' + cat[n] + ' (' + themeHolders(n) + ' discursante(s))' + (blockInfo(n) ? ' [' + blockInfo(n) + ']' : ''); }).join('\n- ');
      }
      if (+a.tema > 0) return ctxCatalog(String(+a.tema), false);
      if (a.solo_bloqueados) return ctxCatalog('', true);
      if (a.texto) {
        var tq = clean(a.texto), cat2 = W.themesMap || {};
        var hits = Object.keys(cat2).filter(function (n) { return fieldMatch(tq, cat2[n]) || clean(cat2[n]).indexOf(tq) >= 0; }).sort(function (x, y) { return (+x) - (+y); });
        return hits.length ? 'BOSQUEJOS que coinciden con «' + a.texto + '» (' + hits.length + '):\n- ' + hits.map(function (n) { return '#' + n + ' ' + cat2[n] + ' (' + themeHolders(n) + ' discursante(s))' + (blockInfo(n) ? ' [' + blockInfo(n) + ']' : ''); }).join('\n- ') : 'No hay bosquejos que coincidan con «' + a.texto + '».';
      }
      return ctxCatalog('', false);
    }

    if (name === 'canticos') {
      if (a.mas_usados) return htmlToPlain(ansCanticosTop(cong));
      return ctxSongs(cong, role, +a.cantico > 0 ? String(+a.cantico) : '');
    }

    if (name === 'ausencias') {
      var spA = a.nombre ? resolveSpeakerMatches(a.nombre, cong) : [];
      return ctxAbsences(cong, role, spA.length ? spA : null);
    }

    if (name === 'calificaciones') {
      if (a.calificacion) {
        var rvF = String(a.calificacion).trim().toUpperCase();
        var listR = filtSp(cong, role).filter(function (sp) { return ratingVal(sp.nombre, sp.congregacion).toUpperCase() === rvF; });
        return 'DISCURSANTES CON CALIFICACIÓN ' + rvF + (cong ? ' · ' + cong : '') + (role ? ' · ' + roleLabel(role) : '') + ': ' + listR.length +
          (listR.length ? '\n- ' + listR.map(function (sp) { return sp.nombre + ' (' + sp.congregacion + ', ' + (sp.rol || '') + ')'; }).join('\n- ') : '');
      }
      return ctxRatings(cong, role);
    }

    if (name === 'contactos') return ctxContacts(cong);

    if (name === 'eventos') {
      var evs = eventsAll();
      var hoyIso = isoDay(today);
      var pick = td.date ? evs.filter(function (e) { var iso = isoDay(td.date); return iso >= e.fechaInicio && iso <= (e.fechaFin || e.fechaInicio); }) :
        td.mes.explicit ? evs.filter(function (e) { return +String(e.fechaInicio).slice(5, 7) === td.mes.idx + 1; }) :
        a.todos ? evs.slice() : evs.filter(function (e) { return String(e.fechaFin || e.fechaInicio) >= hoyIso; });
      pick.sort(function (x, y) { return String(x.fechaInicio).localeCompare(String(y.fechaInicio)); });
      return 'EVENTOS (' + pick.length + '):\n' + (pick.length ? '- ' + pick.map(evCtx).join('\n- ') : '(Ninguno)');
    }

    if (name === 'estadisticas') {
      var stOut = ctxStats(cong);
      if (a.incluir_sin_discursar) {
        var rowsS = filtSp(cong, role).map(function (sp) {
          var lt = lastTalk(sp, today);
          return { sp: sp, d: lt, days: lt ? Math.round((today - lt) / 864e5) : null };
        }).sort(function (x, y) {
          if (x.days == null && y.days == null) return x.sp.nombre.localeCompare(y.sp.nombre, 'es');
          if (x.days == null) return -1; if (y.days == null) return 1; return y.days - x.days;
        });
        stOut += '\n\nMÁS TIEMPO SIN DISCURSAR:\n- ' + rowsS.map(function (x) {
          return x.sp.nombre + ' (' + x.sp.congregacion + '): ' + (x.days == null ? 'sin salidas registradas' : 'hace ' + x.days + ' días (' + fmtDate(x.d) + ')');
        }).join('\n- ');
      }
      return stOut;
    }

    if (name === 'recordatorio') {
      var tpl = reminderTemplate();
      if (!a.nombre) return tpl ? 'PLANTILLA DE RECORDATORIO:\n' + tpl : 'No hay plantilla de recordatorio guardada.';
      var spM = resolveSpeakerMatches(a.nombre, cong);
      if (!spM.length) return (tpl ? 'PLANTILLA DE RECORDATORIO:\n' + tpl + '\n\n' : '') + 'No encontré al discursante «' + a.nombre + '».';
      var blocks = spM.map(function (sp) {
        var mine = allAsg.filter(function (x) { return clean(x.nombre) === clean(sp.nombre) && clean(x.origen) === clean(sp.congregacion); }).sort(function (x, y) { return x._date - y._date; });
        var target = td.date ? mine.filter(function (x) { return sameDay(x._date, td.date); })[0] : mine.filter(function (x) { return x._date >= today; })[0];
        if (!target) return sp.nombre + ' (' + sp.congregacion + ', tel: ' + (sp.telefono || '—') + '): no tiene discurso próximo registrado' + (td.date ? ' el ' + fmtLong(td.date) : '') + '.';
        var msg = fillReminder(target, sp, contactOf(target.destino));
        return 'ORADOR: ' + sp.nombre + ' (' + sp.congregacion + ') | tel: ' + (sp.telefono || '—') + '\n' +
          'ASIGNACIÓN: ' + asigCtx(target) + '\n' +
          'BORRADOR COMPLETO DE RECORDATORIO:\n' + msg;
      });
      return blocks.join('\n\n');
    }

    if (name === 'buscar_todo') {
      var bRes = buscarGlobal(String(a.texto || rawText) + (cong ? ' en ' + cong : '') + (role ? ' ' + roleLabel(role) : ''), false);
      return bRes ? htmlToPlain(bRes) : 'Sin coincidencias en toda la app para «' + (a.texto || rawText) + '».';
    }

    if (name === 'pdf') {
      var pq = 'pdf de discursos' + (a.todos ? ' de todos' : td.mes.explicit ? ' de ' + MESES[td.mes.idx].toLowerCase() : '') + (td.anio ? ' ' + td.anio : '');
      return { isHtml: true, html: ansPdf(pq, td.mes) };
    }

    return '';
  }

  /* ---------- contexto filtrado (respaldo y compatibilidad con W.__dsAsistente.ai.context) ---------- */
  function fichaCtx(sp) {
    var l = [sp.nombre + ' | ' + (sp.rol || '—') + ' | ' + (sp.congregacion || '—')];
    if (sp.telefono && sp.telefono !== '—') l.push('tel: ' + sp.telefono);
    if (sp.email && sp.email !== '—') l.push('email: ' + sp.email);
    if (hasNotes(sp)) l.push('notas: ' + String(sp.notas || '').trim());
    var av = [], dk;
    for (dk in (sp.disponibilidad || {})) av.push(dk + ': ' + sp.disponibilidad[dk]);
    if (av.length) l.push('disponibilidad: ' + av.join(', '));
    if ((sp.temas || []).length) l.push('bosquejos: ' + sp.temas.map(function (t) { return '#' + t + (themeTitle(t) ? ' ' + themeTitle(t) : '') + (blockInfo(t) ? ' [BLOQUEADO]' : ''); }).join(', '));
    var ck = Object.keys(sp.canticos || {});
    if (ck.length) l.push('cánticos: ' + ck.map(function (n) { return '#' + n + '=♪' + sp.canticos[n]; }).join(', '));
    var rt = ratingVal(sp.nombre, sp.congregacion);
    l.push('calificación: ' + ratingLabel(rt) + ' (' + rt + ')');
    var lt = lastTalk(sp, startOfDay(new Date()));
    if (lt) l.push('última salida: ' + fmtDate(lt) + ' (hace ' + Math.round((startOfDay(new Date()) - lt) / 864e5) + ' días)');
    return l.join(' · ');
  }
  function asigCtx(a) {
    var dStr = a._date instanceof Date ? isoDay(a._date) + ' (' + fmtDate(a._date) + ')' : (a.fecha || '—');
    return dStr + ' ' + a.nombre + ' (' + (a.origen || '?') + '→' + (a.destino || '?') + ') tema ' + (a.temaNum || '?') + (themeTitle(a.temaNum) ? ' ' + themeTitle(a.temaNum) : '') + (a.hora && a.hora !== '—' ? ' · ' + a.hora : '');
  }
  function evCtx(e) {
    return e.fechaInicio + (e.fechaFin && e.fechaFin !== e.fechaInicio ? '→' + e.fechaFin : '') + ' ' + e.nombre + (e.tipo ? ' (' + e.tipo + ')' : '') + (e.bloquea ? ' · bloquea asignaciones' : '') + (e.notas ? ' — ' + e.notas : '');
  }
  function ctxTerms(q0) {
    return q0.split(' ').filter(function (t) { return t && !GS_STOP[t] && (t.length >= 3 || /^\d+$/.test(t)); });
  }
  function ctxSpeakerLine(sp, opt) {
    opt = opt || {};
    var l = sp.nombre + ' | ' + (sp.rol || '—') + ' | ' + (sp.congregacion || '—');
    if (opt.tel && sp.telefono && sp.telefono !== '—') l += ' | tel ' + sp.telefono;
    if (opt.not && hasNotes(sp)) l += ' | notas: ' + String(sp.notas || '').trim();
    if (opt.disp) { var dr = dispResumen(sp); if (dr) l += ' | disponibilidad: ' + dr; }
    if (opt.tem && (sp.temas || []).length) l += ' | bosquejos: ' + sp.temas.map(function (t) { return '#' + t + (themeTitle(t) ? ' ' + themeTitle(t) : ''); }).join(', ');
    if (opt.cant) { var cr = cantResumen(sp); if (cr) l += ' | cánticos: ' + cr; }
    return l;
  }
  function ctxStats(cong) {
    var sp = filtSp(cong, ''), anc = 0, min = 0, pub = 0, otro = 0, cs = {}, byCong = {};
    sp.forEach(function (s) {
      cs[clean(s.congregacion)] = 1;
      var c = s.congregacion || '—';
      var g = byCong[c] = byCong[c] || { n: 0, a: 0, m: 0, p: 0, o: 0 };
      g.n++;
      var r = clean(s.rol || '');
      if (/ancian/.test(r)) { g.a++; anc++; } else if (/ministerial|siervo/.test(r)) { g.m++; min++; } else if (/publicador/.test(r)) { g.p++; pub++; } else { g.o++; otro++; }
    });
    var asgsAll = assignments();
    var asgs = cong ? asgsAll.filter(function (a) { return clean(a.origen) === clean(cong) || clean(a.destino) === clean(cong); }) : asgsAll;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var up = asgs.filter(function (a) { return a._date instanceof Date && a._date >= today; }).length;
    var lines = [];
    lines.push('Discursantes' + (cong ? ' de ' + cong : '') + ': ' + sp.length + ' (ancianos: ' + anc + ', siervos ministeriales: ' + min + ', publicadores: ' + pub + (otro ? ', otros: ' + otro : '') + ')');
    lines.push('Congregaciones con discursantes: ' + Object.keys(cs).length);
    lines.push('Asignaciones registradas: ' + asgs.length + ' (próximas: ' + up + ')');
    lines.push('Eventos en el calendario: ' + eventsAll().length);
    lines.push('Bosquejos en el catálogo: ' + Object.keys(W.themesMap || {}).length + ' · bloqueados: ' + Object.keys(W.blockedThemes || {}).length);
    lines.push('Ausencias registradas: ' + absList().length);
    lines.push('Contactos de congregaciones: ' + Object.keys(W.contactsMap || {}).length);
    lines.push('Discursantes con calificación propia guardada: ' + Object.keys(W.speakerRatings || {}).length);
    var cgs = Object.keys(byCong).sort(function (a, b) { return a.localeCompare(b, 'es'); });
    if (cgs.length) lines.push('Por congregación: ' + cgs.map(function (c) { var g = byCong[c]; return c + ' ' + g.n + ' (ancianos ' + g.a + ', siervos ' + g.m + ', publicadores ' + g.p + (g.o ? ', otros ' + g.o : '') + ')'; }).join('; '));
    var flow = {}, flowList = cong ? [cong] : congNames();
    flowList.forEach(function (c) { flow[clean(c)] = { name: c, env: 0, rec: 0 }; });
    asgs.forEach(function (a) {
      var ko = clean(a.origen), kd = clean(a.destino);
      if (ko) { if (!flow[ko]) flow[ko] = { name: a.origen, env: 0, rec: 0 }; flow[ko].env++; }
      if (kd) { if (!flow[kd]) flow[kd] = { name: a.destino, env: 0, rec: 0 }; flow[kd].rec++; }
    });
    var fl = Object.keys(flow).map(function (k) { return flow[k]; }).filter(function (x) { return x.env || x.rec; }).sort(function (a, b) { return a.name.localeCompare(b.name, 'es'); });
    if (fl.length) lines.push('Envíos y recibos (balance = recibos - salidas): ' + fl.map(function (x) { var bal = x.rec - x.env; return x.name + ': ' + x.env + ' salida(s), ' + x.rec + ' recibo(s) [balance ' + (bal >= 0 ? '+' : '') + bal + ']'; }).join('; '));
    var tcnt = {};
    asgs.forEach(function (a) { var n = parseInt(a.temaNum, 10); if (!isNaN(n)) tcnt[String(n)] = (tcnt[String(n)] || 0) + 1; });
    var tks = Object.keys(tcnt).sort(function (a, b) { return tcnt[b] - tcnt[a] || parseInt(a, 10) - parseInt(b, 10); });
    if (tks.length) lines.push('Bosquejos más solicitados: ' + tks.map(function (n) { return '#' + n + (themeTitle(n) ? ' ' + themeTitle(n) : '') + ' (' + tcnt[n] + ')'; }).join('; '));
    var acnt = {};
    asgs.forEach(function (a) { var k = clean(a.nombre) + '|' + clean(a.origen); var x = acnt[k] = acnt[k] || { nombre: a.nombre, origen: a.origen, n: 0 }; x.n++; });
    var aks = Object.keys(acnt).sort(function (a, b) { return acnt[b].n - acnt[a].n || acnt[a].nombre.localeCompare(acnt[b].nombre, 'es'); });
    if (aks.length) lines.push('Discursantes con más asignaciones: ' + aks.map(function (k) { var x = acnt[k]; return x.nombre + ' (' + x.origen + ') ' + x.n; }).join('; '));
    var songCnt = {};
    sp.forEach(function (s) { Object.keys(s.canticos || {}).forEach(function (t) { var c = parseInt(s.canticos[t], 10); if (!isNaN(c)) songCnt[c] = (songCnt[c] || 0) + 1; }); });
    var sks = Object.keys(songCnt).map(Number).sort(function (a, b) { return songCnt[b] - songCnt[a] || a - b; });
    if (sks.length) lines.push('Cánticos más usados: ' + sks.map(function (c) { return '♪' + c + ' (' + songCnt[c] + ')'; }).join(', '));
    return 'Estadísticas' + (cong ? ' de ' + cong : '') + ':\n- ' + lines.join('\n- ');
  }
  function ctxCatalog(only, onlyBlocked) {
    var cat = W.themesMap || {}, keys = Object.keys(cat);
    if (only) keys = keys.filter(function (n) { return String(n) === String(only); });
    if (onlyBlocked) keys = keys.filter(function (n) { return (W.blockedThemes || {})[n] !== undefined; });
    if (!keys.length) return onlyBlocked ? 'Temas bloqueados: ninguno.' : (only ? 'Tema #' + only + ': no está en el catálogo.' : 'Catálogo de bosquejos: vacío.');
    keys.sort(function (a, b) { return (parseInt(a, 10) || 0) - (parseInt(b, 10) || 0); });
    var sps = speakers(), asgs = assignments(), cnt = {};
    asgs.forEach(function (a) { var n = parseInt(a.temaNum, 10); if (!isNaN(n)) cnt[String(n)] = (cnt[String(n)] || 0) + 1; });
    var lines = keys.map(function (n) {
      var holders = 0, names = [], songs = [];
      sps.forEach(function (s) {
        if ((s.temas || []).map(String).indexOf(String(n)) >= 0) {
          holders++;
          var c = cantOf(s, n);
          names.push(s.nombre + ' (' + s.congregacion + (c ? ', ♪' + c : '') + ')');
          if (c && songs.indexOf(c) < 0) songs.push(c);
        }
      });
      var l = '#' + n + ' ' + (cat[n] || '(sin título)') + ' — lo tienen ' + holders + ' discursante(s) — asignaciones: ' + (cnt[String(parseInt(n, 10))] || 0);
      if (names.length) l += ' — ' + names.join(', ');
      if (songs.length) l += ' — cánticos: ' + songs.join(', ');
      var blk = blockInfo(n); if (blk) l += ' — 🔒 ' + blk;
      return l;
    });
    if (only) return 'Tema #' + only + ' en el catálogo:\n- ' + lines.join('\n- ');
    if (onlyBlocked) return 'Temas bloqueados (' + lines.length + '):\n- ' + lines.join('\n- ');
    return 'Catálogo de bosquejos (' + keys.length + '):\n- ' + lines.join('\n- ');
  }
  function ctxRatings(cong, role) {
    var list = filtSp(cong, role), stored = W.speakerRatings || {};
    if (!list.length) return 'Calificaciones: no hay discursantes.';
    var byv = {}, opts = (W.RATING_OPTIONS || []).slice(), known = {};
    opts.forEach(function (o) { if (o && o.val) known[o.val] = 1; });
    list.forEach(function (sp) {
      var k = String(sp.nombre) + '|' + String(sp.congregacion);
      var v = stored[k] ? String(stored[k]) : 'B';
      (byv[v] = byv[v] || []).push(sp.nombre + ' (' + sp.congregacion + ')');
      if (!known[v]) { known[v] = 1; opts.push({ val: v, label: v }); }
    });
    var lines = [];
    opts.forEach(function (o) {
      if (!byv[o.val] || !byv[o.val].length) return;
      lines.push((o.label || o.val) + ' (' + o.val + '): ' + byv[o.val].slice().sort(function (a, b) { return a.localeCompare(b, 'es'); }).join(', '));
    });
    return 'Calificaciones de discursantes' + (cong ? ' · ' + cong : '') + (role ? ' · ' + roleLabel(role) : '') + ' (por defecto B Promedio):\n- ' + lines.join('\n- ');
  }
  function ctxAbsences(cong, role, spks) {
    var list = absList();
    if (spks && spks.length) {
      var okSp = {};
      spks.forEach(function (s) { okSp[clean(s.nombre) + '|' + clean(s.congregacion)] = 1; });
      list = list.filter(function (a) { return okSp[clean(a.nombre) + '|' + clean(a.origen)]; });
    } else {
      if (cong) list = list.filter(function (a) { return clean(a.origen) === clean(cong) || clean(a.destino) === clean(cong); });
      if (role) {
        var okr = {};
        filtSp(cong, role).forEach(function (s) { okr[clean(s.nombre) + '|' + clean(s.congregacion)] = 1; });
        list = list.filter(function (a) { return okr[clean(a.nombre) + '|' + clean(a.origen)]; });
      }
    }
    var head = 'Ausencias registradas' + (cong ? ' · ' + cong : '') + (role ? ' · ' + roleLabel(role) : '');
    if (!list.length) return head + ': ninguna.';
    return head + ' (' + list.length + '):\n- ' + list.map(absCtx).join('\n- ');
  }
  function ctxContacts(cong) {
    var cm = W.contactsMap || {}, ks = Object.keys(cm);
    if (cong) {
      var kc = contactOf(cong);
      if (!kc) return 'Contacto de ' + cong + ': no registrado.';
      return 'Contacto de ' + cong + ': encargado ' + (kc.encargado || '—') + (kc.telefono && kc.telefono !== '—' ? ' · tel ' + kc.telefono : '') + (kc.horario ? ' · horario ' + kc.horario : '');
    }
    if (!ks.length) return 'Contactos de congregaciones: ninguno.';
    ks.sort(function (a, b) {
      var A = cm[a] || {}, B = cm[b] || {};
      return String(A.displayName || a).localeCompare(String(B.displayName || b), 'es');
    });
    return 'Contactos de congregaciones (' + ks.length + '):\n- ' + ks.map(function (k) {
      var c = cm[k] || {};
      return (c.displayName || k) + ' | encargado: ' + (c.encargado || '—') + (c.telefono && c.telefono !== '—' ? ' | tel: ' + c.telefono : '') + (c.horario ? ' | horario: ' + c.horario : '');
    }).join('\n- ');
  }
  function ctxSongs(cong, role, onlySong) {
    var list = filtSp(cong, role).filter(function (s) { return s.canticos && Object.keys(s.canticos).length; });
    if (!list.length) return 'Cánticos: no hay cánticos registrados.';
    var distinct = {}, found = 0;
    var lines = list.slice().sort(function (a, b) { return String(a.congregacion || '').localeCompare(String(b.congregacion || ''), 'es') || a.nombre.localeCompare(b.nombre, 'es'); }).map(function (s) {
      var pairs = Object.keys(s.canticos).map(function (t) {
        var c = parseInt(s.canticos[t], 10);
        if (isNaN(c)) return '';
        if (onlySong && String(c) !== String(onlySong)) return '';
        distinct[c] = 1; found++;
        return '#' + t + (themeTitle(t) ? ' ' + themeTitle(t) : '') + ' → ♪' + c;
      }).filter(Boolean);
      return pairs.length ? s.nombre + ' (' + s.congregacion + '): ' + pairs.join('; ') : '';
    }).filter(Boolean);
    var darr = Object.keys(distinct).map(Number).sort(function (a, b) { return a - b; });
    if (onlySong) {
      if (!found) return 'Cántico ♪' + onlySong + ': ningún bosquejo lo usa' + (cong ? ' en ' + cong : '') + '.';
      return 'Cántico ♪' + onlySong + ' — ' + found + ' bosquejo(s):\n- ' + lines.join('\n- ');
    }
    return 'Cánticos distintos usados: ' + darr.length + ' (♪ ' + darr.join(', ') + ')\nCánticos por discursante:\n- ' + lines.join('\n- ');
  }
  function ctxAvail(cong, role, mesF) {
    var list = filtSp(cong, role);
    if (!list.length) return 'Disponibilidad: no hay discursantes.';
    var lines = list.map(function (sp) {
      if (mesF && mesF.explicit) return sp.nombre + ' (' + sp.congregacion + '): ' + MESES[mesF.idx] + ': ' + (estadoMes(sp, mesF.idx) || 'sin dato');
      var r = dispResumen(sp);
      return sp.nombre + ' (' + sp.congregacion + '): ' + (r || 'sin datos de disponibilidad');
    });
    return 'Disponibilidad' + (mesF && mesF.explicit ? ' en ' + MESES[mesF.idx] : '') + ' (' + list.length + '):\n- ' + lines.join('\n- ');
  }
  function ctxNotes(cong, role) {
    var list = filtSp(cong, role).filter(function (s) { return hasNotes(s); });
    if (!list.length) return 'Notas de discursantes: ninguna.';
    return 'Notas de discursantes (' + list.length + '):\n- ' + list.map(function (sp) { return sp.nombre + ' (' + sp.congregacion + '): ' + String(sp.notas).trim(); }).join('\n- ');
  }
  function ctxRecordatorio() {
    var t = reminderTemplate();
    return t ? 'Plantilla de recordatorio actual:\n' + t : 'Plantilla de recordatorio: no guardada.';
  }
  function aiContext(text) {
    var q0 = clean(text);
    var dateF = detectDate(plain(text));
    var spks = detectSpeakers(q0), cg = detectCong(q0), mesF = dateF ? { idx: dateF.getMonth(), explicit: true } : detectMonth(q0), role = roleFilter(q0);
    var ym = q0.match(/\b(20\d{2})\b/), targetYear = ym ? +ym[1] : 0;
    if (spks.length && cg) {
      var sf = spks.filter(function (sp) { return clean(sp.congregacion) === clean(cg); });
      if (sf.length) spks = sf;
    }
    var asigs = [], evs = [];
    try { asigs = assignments(); } catch (e) {}
    try { evs = eventsAll(); } catch (e) {}
    var sect = [];
    var td = todayInfo();
    var askAbs = /ausenci|ausent|sustitut|reemplaz|\bfaltas?\b/.test(q0);
    var askRat = /calificaci|\brating\b|puntuaci/.test(q0);
    var askCat = /bosquej|\btemas?\b|catalogo|bloquead/.test(q0);
    var askStats = /estadistic|\bresumen\b|\bresume\b|\bcuant[oa]s\b|\bcantidad\b|\btotal\b|panorama|\bcomo vamos\b|equilibr|balance|estado (del|de la) (circuito|app|registro)/.test(q0);
    var askContact = /contact|directorio|encargad|coordinador|telefon|celular|whatsapp|horario|correo|email/.test(q0);
    var askSongs = /cantic|cancion|♪/.test(q0);
    var askDisp = /disponib|\blibre\b|ocupad|asignad|\bpuede\b|\bpueden\b|\bpodra\b/.test(q0);
    var askNotes = /notas?|anotacion|observacion|menciona/.test(q0);
    var askEv = /evento|calendario|actividad|asamblea|congreso|conmemoracion|reuni/.test(q0);
    var askRec = /recordatorio|plantilla|whatsapp|redact/.test(q0);
    var askCmp = /compara|demas|otros de|sustituto|reemplazo/.test(q0);
    var broad = /toda la app|toda la informacion|todo sobre la app|que hay en la app|que informacion hay|informacion general|datos generales|que datos hay|todo el sistema|toda la aplicacion/.test(q0);
    var temaOnly = (q0.match(/\b(?:tema|bosquejo)\s*#?\s*(\d{1,3})\b/) || [])[1] || '';
    var onlyBlocked = askCat && /bloquead/.test(q0) && !/catalogo|todos los (temas|bosquejos)/.test(q0);
    var onlySong = (q0.match(/\b(?:cantico|cancion|♪)\s*(?:n(?:um(?:ero)?)?\.?\s*)?#?\s*(\d{1,3})\b/) || [])[1] || '';
    var onlySection = !!(askCat || askRat || askAbs || askSongs || askContact || askStats || askRec) && !broad &&
      !/asign|discurs|event|calendario|agenda|proxim|estado|resumen|resume|revis|disponib|libre|puede|pueden|podra|visita|salida|compara/.test(q0);
    sect.push({ p: 1, s: 'Fecha de hoy: ' + td.largo + ' (' + td.iso + ')\nCongregación matriz: ' + (matrizActual() || '(sin definir)') + (cg ? '\nCongregación consultada: ' + cg : '') });
    var ids = {};
    if (spks.length) {
      spks.forEach(function (sp) {
        ids[norm(sp.nombre) + '|' + norm(sp.congregacion)] = 1;
        sect.push({ p: 2, s: spDetailedCtx(sp, dateF, mesF) });
      });
    }
    var needCongRoster = !spks.length || askCmp || askDisp;
    if (cg && needCongRoster) {
      sect.push({ p: 2, s: ctxContacts(cg) });
      var rc = speakers().filter(function (sp) { return clean(sp.congregacion) === clean(cg); });
      if (rc.length) sect.push({ p: 3, s: 'Discursantes de ' + cg + ' (' + rc.length + '):\n- ' + rc.map(function (sp) {
        return ctxSpeakerLine(sp, { tel: true, not: true, disp: askDisp || broad || askCmp, tem: askCat || broad, cant: askSongs || broad });
      }).join('\n- ') });
    }
    if (!spks.length || askCmp) {
      var qLow = clean(q0);
      var wantListCtx = (/(list|todos|todas|cuales|cuantos|cuantas)/.test(qLow) && /(discursant|orador|persona|gente|hermano|todos|todas)/.test(qLow)) || /(discursantes|oradores)/.test(qLow);
      if (wantListCtx) {
        var wantTel = /telefono|celular|contact/.test(qLow), wantNot = /nota|anoto|observacion/.test(qLow);
        var allSp = speakers();
        if (allSp.length) sect.push({ p: 4, s: 'Discursantes del circuito (' + allSp.length + '):\n- ' + allSp.map(function (sp) {
          return ctxSpeakerLine(sp, { tel: wantTel, not: wantNot, disp: askDisp, tem: askCat, cant: askSongs });
        }).join('\n- ') });
      }
      var sel = [];
      if (!onlySection) {
        if (mesF.explicit) sel = asigs.filter(function (a) { return a._date instanceof Date && a._date.getMonth() === mesF.idx && (!targetYear || a._date.getFullYear() === targetYear); });
        if (!sel.length) { var hoyD = startOfDay(new Date()); sel = asigs.filter(function (a) { return a._date instanceof Date && a._date >= hoyD; }); }
        if (!sel.length) sel = asigs;
      }
      if (sel.length) sect.push({ p: mesF.explicit ? 3 : 5, s: (mesF.explicit ? 'Asignaciones de ' + MESES[mesF.idx] + (targetYear ? ' ' + targetYear : '') : 'Próximas asignaciones') + ':\n- ' + sel.map(asigCtx).join('\n- ') });
    }
    if (!onlySection || askEv || dateF) {
      var hoyIso = isoDay(startOfDay(new Date()));
      var evPick;
      if (askEv) evPick = mesF.explicit ? evs.filter(function (e) { return +String(e.fechaInicio).slice(5, 7) === mesF.idx + 1; }) : evs.slice();
      else evPick = evs.filter(function (e) { return e && String(e.fechaFin || e.fechaInicio) >= hoyIso; });
      evPick = evPick.slice().sort(function (a, b) { return String(a.fechaInicio).localeCompare(String(b.fechaInicio)); });
      if (evPick.length) sect.push({ p: askEv ? 3 : 5, s: (askEv ? (mesF.explicit ? 'Eventos de ' + MESES[mesF.idx] : 'Eventos del calendario') : 'Próximos eventos') + ':\n- ' + evPick.map(evCtx).join('\n- ') });
    }
    if (askCat || broad) sect.push({ p: 2, s: ctxCatalog(temaOnly, onlyBlocked) });
    if (askStats || broad) sect.push({ p: 2, s: ctxStats(cg) });
    if (askRat) sect.push({ p: 2, s: ctxRatings(cg, role) });
    if (askAbs) sect.push({ p: 2, s: ctxAbsences(cg, role, spks.length && !askCmp ? spks : null) });
    if (askContact && !cg) sect.push({ p: 2, s: ctxContacts('') });
    if (askSongs && !spks.length) sect.push({ p: 3, s: ctxSongs(cg, role, onlySong) });
    if (askDisp && !spks.length) sect.push({ p: 3, s: ctxAvail(cg, role, mesF) });
    if (askNotes && !spks.length) sect.push({ p: 3, s: ctxNotes(cg, role) });
    if ((askRec || broad) && reminderTemplate()) {
      sect.push({ p: 3, s: ctxRecordatorio() });
      if (spks.length) sect.push({ p: 2, s: runTool({ name: 'recordatorio', args: { nombre: spks[0].nombre, congregacion: spks[0].congregacion, mes: dateF ? MESES[dateF.getMonth()].toLowerCase() : '', dia: dateF ? dateF.getDate() : 0 } }, text) });
    }
    var terms = ctxTerms(removeCong(q0, cg));
    if (terms.length) {
      var nameToks = {};
      spks.forEach(function (sp) { clean(sp.nombre).split(' ').forEach(function (t) { nameToks[t] = 1; }); });
      var mesesC = MESES.map(function (m) { return clean(m); });
      terms = terms.filter(function (t) { return !nameToks[t] && !/^(anciano|ancianos|siervo|siervos|ministerial|ministeriales|publicador|publicadores)$/.test(t) && mesesC.indexOf(t) < 0; });
    }
    if (terms.length) {
      var hits = [], allowAbsHit = askAbs || /busca|buscar|buscame|encuentra|localiza|menciona|contiene|palabra|de quien/.test(q0);
      gsDocs(null).forEach(function (d) {
        if (d.t === 'ausencia' && !allowAbsHit) return;
        var why = '';
        (d.f || []).forEach(function (f) {
          if (why || !f[1]) return;
          for (var ti = 0; ti < terms.length; ti++) {
            if (fieldMatch(terms[ti], f[1])) {
              why = f[0] + ': ' + htmlToPlain(gsSnippet(f[1], terms));
              break;
            }
          }
        });
        if (!why) return;
        if (d.t === 'persona') hits.push(d.s.nombre + ' (' + d.s.congregacion + ') — ' + why);
        else if (d.t === 'tema') hits.push('Tema #' + d.n + ' ' + (themeTitle(d.n) || '') + ' — ' + why);
        else if (d.t === 'cong') hits.push('Congregación ' + d.c + ' — ' + why);
        else if (d.t === 'ausencia') hits.push('Ausencia: ' + absCtx(d.a) + ' — ' + why);
        else if (d.t === 'discurso') hits.push(asigCtx(d.a) + ' — ' + why);
        else if (d.t === 'evento' && d.e) hits.push(evCtx(d.e) + ' — ' + why);
      });
      if (hits.length) sect.push({ p: 4, s: 'Coincidencias con «' + terms.join(' ') + '»:\n- ' + hits.join('\n- ') });
    }
    if (sect.length <= 1) {
      var all = speakers(), an = 0, sv = 0, pb = 0;
      all.forEach(function (sp) { var r = sp.rol || ''; if (/ancian/i.test(r)) an++; else if (/siervo|ministerial/i.test(r)) sv++; else if (/publicador/i.test(r)) pb++; });
      sect.push({ p: 6, s: 'Resumen: ' + all.length + ' discursantes (ancianos: ' + an + ', siervos ministeriales: ' + sv + ', publicadores: ' + pb + '), ' + congNames().length + ' congregaciones, ' + asigs.length + ' asignaciones.' });
    }
    sect.sort(function (a, b) { return a.p - b.p; });
    var kept = sect.slice();
    while (kept.length > 1 && kept.map(function (x) { return x.s; }).join('\n\n').length > 40000) kept.pop();
    var out = kept.map(function (x) { return x.s; }).join('\n\n');
    if (out.length <= 40000) return out;
    var cut = out.lastIndexOf('\n', 40000);
    return out.slice(0, cut > 0 ? cut : 40000);
  }

  function aiDirectMessages(text, ctx) {
    var td = todayInfo(), hist = historyBlock();
    var sys =
      'Eres el asistente inteligente de DiscursApp, una app de gestión de discursos públicos. ' +
      'Hoy es ' + td.largo + ' (' + td.iso + '). Próximo sábado: ' + td.proximoSabado + '. Congregación matriz: ' + (matrizActual() || '(sin definir)') + '.\n' +
      'Tu única fuente de verdad es el CONTEXTO con datos reales de la app (pre-filtrados y pre-calculados localmente: fichas, disponibilidad, conflictos, asignaciones, bosquejos y bloqueos, cánticos, calificaciones, ausencias, contactos, eventos, estadísticas y recordatorios).\n' +
      'Reglas estrictas:\n' +
      '1. Responde en español, claro, útil y bien estructurado, usando HTML simple (<b>, <br>, <ul><li>, <p>).\n' +
      '2. NUNCA inventes nombres, teléfonos, fechas, notas, motivos, calificaciones ni cifras. Si un dato no está en el contexto, di exactamente: «No encuentro eso en los datos de la app».\n' +
      '3. Cuando el usuario pida una lista o enumeración, enumera TODOS los elementos que aparezcan en el contexto, aunque sean muchos: jamás uses «y otros», «y N más» ni puntos suspensivos.\n' +
      '4. Si analizas recomendaciones, planes o conflictos, señala alertas importantes (conflictos de semana, temas bloqueados, notas con fechas, calificaciones NR/ND, ausencias previas y equilibrio de salidas/recibos).\n' +
      '5. Si el usuario pide redactar un recordatorio o mensaje de WhatsApp, usa el borrador/plantilla real del contexto y conserva exactamente los datos.\n' +
      '6. Eres de solo lectura: si piden modificar, borrar o agregar datos, aclara amablemente que no puedes editar la hoja ni la app.\n' +
      '7. No menciones que eres una IA ni hables de procesos internos, herramientas ni JSON.' +
      (hist ? '\n\nCONVERSACIÓN RECIENTE:\n' + hist : '');
    return [
      { role: 'system', content: sys },
      { role: 'user', content: 'CONTEXTO (datos reales de la app):\n' + ctx + '\n\nPREGUNTA DEL USUARIO: ' + text }
    ];
  }

  function mdToSimpleHtml(t) {
    var s = String(t == null ? '' : t);
    // Si no viene con etiquetas de bloque HTML, convierte listas y negritas Markdown comunes
    s = s.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
    s = s.replace(/__([^_\n]+)__/g, '<b>$1</b>');
    s = s.replace(/^#{1,4}\s+(.+)$/gm, '<b>$1</b>');
    var lines = s.split(/\r?\n/), out = [], inUl = false, inOl = false;
    function closeLists() {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (inOl) { out.push('</ol>'); inOl = false; }
    }
    lines.forEach(function (ln) {
      var trimmed = ln.trim();
      var mUl = /^[-*•]\s+(.+)$/.exec(trimmed);
      var mOl = /^\d+[.)]\s+(.+)$/.exec(trimmed);
      if (mUl && !/<ul>/i.test(s)) {
        if (inOl) { out.push('</ol>'); inOl = false; }
        if (!inUl) { out.push('<ul>'); inUl = true; }
        out.push('<li>' + mUl[1] + '</li>');
      } else if (mOl && !/<ol>/i.test(s) && !/<ul>/i.test(s)) {
        if (inUl) { out.push('</ul>'); inUl = false; }
        if (!inOl) { out.push('<ol>'); inOl = true; }
        out.push('<li>' + mOl[1] + '</li>');
      } else {
        closeLists();
        if (trimmed) out.push(ln);
        else if (out.length && out[out.length - 1] !== '<br>') out.push('<br>');
      }
    });
    closeLists();
    return out.join('\n').replace(/\n*(<\/?(?:ul|ol|li)>)\n*/gi, '$1').replace(/\n+/g, '<br>').replace(/(<br>\s*){3,}/g, '<br><br>');
  }
  function aiSan(t) {
    var s2 = String(t == null ? '' : t);
    s2 = s2.replace(/<\s*(script|style|iframe|object|embed|svg)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '');
    s2 = mdToSimpleHtml(s2);
    s2 = s2.replace(/<[^>]*>/g, function (m) {
      var x = m.replace(/\s*\/\s*$/, '>').replace(/\s+/g, '');
      return /^<\/?(?:b|i|u|br|hr|strong|em|ul|ol|li|p|span|code|pre)>$/i.test(x) ? m : '';
    });
    return s2.replace(/\son\w+\s*=\s*"[^"]*"/gi, '').replace(/\son\w+\s*=\s*'[^']*'/gi, '').trim();
  }

  function buildSmartActions(text, plan) {
    var btns = [], seen = {};
    function addBtn(q, label) {
      if (!q || seen[q] || btns.length >= 3) return;
      seen[q] = 1;
      btns.push('<button type="button" class="dsa-pick" data-q="' + esc(q) + '">' + esc(label) + '</button>');
    }
    var spk = (plan && plan.tools || []).map(function (t) { return t.args && t.args.nombre; }).filter(Boolean)[0] || '';
    var spObjs = spk ? resolveSpeakerMatches(spk, '') : [];
    var sp = spObjs.length === 1 ? spObjs[0] : (last.spk || null);
    var tools = (plan && plan.tools || []).map(function (t) { return t.name; });
    if (tools.indexOf('recomendar') >= 0) {
      addBtn('Revisa los conflictos de este mes', 'Revisar conflictos');
      if (matrizActual()) addBtn('Quién viene a ' + matrizActual() + ' este mes', 'Visitas a ' + matrizActual());
    }
    if (tools.indexOf('recordatorio') >= 0 && sp) {
      var td = startOfDay(new Date());
      var nxt = assignments().filter(function (x) { return x._date && x._date >= td && clean(x.nombre) === clean(sp.nombre) && clean(x.origen) === clean(sp.congregacion); }).sort(function (x, y) { return x._date - y._date; })[0];
      if (nxt) {
        var wd = waDigits(sp.telefono);
        var msg = fillReminder(nxt, sp, contactOf(nxt.destino));
        if (wd && msg) btns.push('<a class="dsa-pick" href="https://wa.me/' + esc(wd) + '?text=' + encodeURIComponent(msg) + '" target="_blank" rel="noopener">📲 Abrir en WhatsApp</a>');
      }
      addBtn('Ficha de ' + sp.nombre + ' de ' + sp.congregacion, 'Ver ficha');
    } else if (tools.indexOf('persona') >= 0 && sp) {
      addBtn('Redáctame el recordatorio de ' + sp.nombre + ' de ' + sp.congregacion, 'Redactar recordatorio');
      addBtn('Cánticos de ' + sp.nombre + ' de ' + sp.congregacion, 'Sus cánticos');
    } else if (tools.indexOf('revisar_conflictos') >= 0) {
      addBtn('Recomiéndame un orador para el próximo sábado', 'Recomendar orador');
    } else if (tools.indexOf('estadisticas') >= 0) {
      addBtn('Quién lleva más tiempo sin discursar', 'Más tiempo sin salir');
      addBtn('Temas bloqueados', 'Temas bloqueados');
    }
    return btns.length ? '<div class="dsa-sugs">' + btns.join(' ') + '</div>' : '';
  }

  async function aiSynthesize(text, ctx, complex) {
    if (!ctx) return '';
    var msgs = aiDirectMessages(text, ctx);
    var body = {
      messages: msgs,
      temperature: complex ? 0.2 : 0,
      max_tokens: 4096,
      thinking: complex ? { type: 'enabled', budget: 1024 } : { type: 'disabled' }
    };
    var res;
    try { res = await aiPost(body); }
    catch (e) {
      if (e && (e.status === 400 || e.status === 422)) { delete body.thinking; res = await aiPost(body); }
      else throw e;
    }
    return aiSan(aiText(res));
  }
  async function aiDirect(text) {
    var ctx = aiContext(text);
    if (!ctx) return '';
    var h = await aiSynthesize(text, ctx, COMPLEX_RE.test(clean(text)));
    if (!h) return '';
    return '<span class="dsa-dim">Respuesta con IA (solo con tus datos):</span><br>' + h;
  }

  async function aiPlan(text) {
    var msgs = aiPlanMessages(text);
    var req = { messages: msgs, temperature: 0, max_tokens: 600, thinking: { type: 'disabled' } };
    var attempts = [
      function () { var b = Object.assign({}, req); b.response_format = { type: 'json_object', schema: JSON.stringify(aiPlanSchema()) }; return b; },
      function () { return Object.assign({}, req); },
      function () { var b = Object.assign({}, req); delete b.thinking; return b; },
      function () { return { messages: msgs }; }
    ];
    var res = null;
    for (var i = 0; i < attempts.length; i++) {
      try { res = await aiPost(attempts[i]()); break; }
      catch (e) { if (!((e && (e.status === 400 || e.status === 422)) && i < attempts.length - 1)) throw e; }
    }
    var p = aiParse(aiText(res));
    if (!p || !Array.isArray(p.tools)) return null;
    p.tools = p.tools.filter(function (t) { return t && AI_TOOLS.indexOf(t.name) >= 0; }).slice(0, 4);
    if (['direct', 'synthesize', 'chat'].indexOf(p.mode) < 0) p.mode = p.tools.length > 1 ? 'synthesize' : 'direct';
    return p;
  }

  async function aiRewrite(text) {
    var msgs = aiMessages(text);
    var req = { messages: msgs, temperature: 0, max_tokens: 400, thinking: { type: 'disabled' } };
    var attempts = [
      function () { var b = Object.assign({}, req); b.response_format = { type: 'json_object', schema: JSON.stringify(aiSchema()) }; return b; },
      function () { return Object.assign({}, req); },
      function () { var b = Object.assign({}, req); delete b.thinking; return b; },
      function () { return { messages: msgs }; }
    ];
    var res = null;
    for (var i = 0; i < attempts.length; i++) {
      try { res = await aiPost(attempts[i]()); break; }
      catch (e) { if (!((e && (e.status === 400 || e.status === 422)) && i < attempts.length - 1)) throw e; }
    }
    var raw = aiText(res);
    return aiQuery(aiParse(raw), text);
  }
  function snapshot() { return { raw: last.raw, spk: last.spk, cong: last.cong }; }
  function restore(sn) { last.raw = sn.raw; last.spk = sn.spk; last.cong = sn.cong; }

  async function aiAnswer(text, fallbackHtml) {
    if (!ai.on) return fallbackHtml;
    var sn = snapshot(), qLow = clean(text), isComplex = COMPLEX_RE.test(qLow) || ACTION_DRAFT_RE.test(qLow);
    var plan = null, s1err = null;
    try { plan = await aiPlan(text); } catch (e) { s1err = e; }

    var skipFallback = s1err && ([401, 402, 403, 429].indexOf(s1err.status) >= 0 || (s1err.status === 400 && /api key/i.test(String(s1err.message || ''))));
    if (plan) {
      var rew = String(plan.rewritten || '').trim();
      if (plan.mode === 'chat' && !plan.tools.length) {
        if (/\b(agrega|agregar|edita|editar|modifica|modificar|cambia|cambiar|borra|borrar|elimina|eliminar|actualiza|actualizar|guarda|guardar)\b/.test(qLow)) {
          return 'El asistente es de <b>solo lectura</b>: puedo consultar y analizar todos los datos de la app, pero no modifico la hoja de cálculo ni los registros.';
        }
        if (/\b(ayuda|que puedes|como funcionas|que sabes)\b/.test(qLow)) return helpText();
        return fallbackHtml;
      }
      // Si el plan pide PDF, ejecutarlo directo
      var pdfTool = plan.tools.filter(function (t) { return t.name === 'pdf'; })[0];
      if (pdfTool) {
        var pdfOut = runTool(pdfTool, text);
        if (pdfOut && pdfOut.isHtml) {
          pushHistory(text, pdfOut.html);
          return '<span class="dsa-dim">Generado con IA:</span><br>' + pdfOut.html;
        }
      }
      // Si es simple (1 herramienta, no complejo), intentar respuesta exacta local rápida
      var wantSynth = plan.mode === 'synthesize' || plan.tools.length > 1 || isComplex || ACTION_DRAFT_RE.test(qLow);
      if (!wantSynth && rew) {
        var localOut = '';
        if (aiSafe(text, rew)) {
          localOut = responder(rew);
          if (localOut && !isFallback(localOut) && !weakHit) {
            var acts = buildSmartActions(text, plan);
            pushHistory(text, localOut);
            return '<span class="dsa-dim">Entendí con IA: «' + esc(rew) + '»</span><br>' + localOut + acts;
          }
        }
        restore(sn);
      }
      // Ejecutar herramientas locales elegidas por el planificador y sintetizar con Gemini
      if (plan.tools.length) {
        var chunks = [];
        plan.tools.forEach(function (t) {
          try {
            var r = runTool(t, text);
            if (r && r.isHtml) chunks.push(htmlToPlain(r.html));
            else if (r) chunks.push(String(r));
          } catch (eTool) { console.warn('Tool error:', t.name, eTool); }
        });
        var toolCtx = chunks.filter(Boolean).join('\n\n---\n\n');
        if (toolCtx) {
          if (toolCtx.length > 40000) {
            var cut = toolCtx.lastIndexOf('\n', 40000);
            toolCtx = toolCtx.slice(0, cut > 0 ? cut : 40000);
          }
          // Actualizar memoria de persona/congregación si el plan la detectó
          plan.tools.forEach(function (t) {
            var ta = t.args || {};
            if (ta.nombre) {
              var ms = resolveSpeakerMatches(ta.nombre, ta.congregacion || '');
              if (ms.length === 1) last.spk = ms[0];
            }
            if (ta.congregacion) {
              var rc = resolveCong(ta.congregacion);
              if (rc.ok && rc.name) last.cong = rc.name;
            }
          });
          try {
            var synth = await aiSynthesize(text, toolCtx, wantSynth);
            if (synth) {
              var acts2 = buildSmartActions(text, plan);
              pushHistory(text, synth);
              return '<span class="dsa-dim">Asistente IA (datos verificados):</span><br>' + synth + acts2;
            }
          } catch (eSynth) { if (!s1err) s1err = eSynth; }
        }
      }
    }

    // Respaldo: Etapa 1 clásica + Etapa 2 contexto filtrado
    if (!skipFallback) {
      try {
        var rew2 = await aiRewrite(text);
        if (rew2) {
          var out2 = responder(rew2);
          if (!isFallback(out2) && !weakHit) {
            pushHistory(text, out2);
            return '<span class="dsa-dim">Entendí con IA: «' + esc(rew2) + '»</span><br>' + out2;
          }
          restore(sn);
        }
      } catch (eR) { if (!s1err) s1err = eR; }
      try {
        var d = await aiDirect(text);
        if (d) {
          pushHistory(text, d);
          return d;
        }
      } catch (e2) { if (!s1err) s1err = e2; }
    }
    if (s1err) {
      ai.err = String((s1err && s1err.message) || s1err);
      return fallbackHtml + '<br><span class="dsa-dim">La IA no está disponible ahora (' + esc(ai.err.slice(0, 90)) + ').</span>';
    }
    return fallbackHtml;
  }

  W.__dsAsistente = {
    buscar: buscarGlobal, responder: responder, elegir: elegir, saludo: saludo,
    weak: function () { return weakHit; },
    ai: {
      state: ai, rewrite: aiRewrite, answer: aiAnswer, messages: aiMessages,
      query: aiQuery, parse: aiParse, schema: aiSchema, safe: aiSafe,
      context: aiContext, direct: aiDirect, san: aiSan, isFallback: isFallback,
      snapshot: snapshot, restore: restore,
      plan: aiPlan, runTool: runTool, synthesize: aiSynthesize,
      history: function () { return chatHistory.slice(); },
      clearHistory: clearHistory, fillReminder: fillReminder
    }
  };
  if (typeof document === 'undefined') return;

  /* ---------- interfaz ---------- */
  var CSS = [
    "#dsa-fab{position:fixed;right:16px;bottom:calc(20px + env(safe-area-inset-bottom,0px));width:56px;height:56px;border-radius:50%;border:0;cursor:pointer;z-index:900;color:#fff;background:var(--accent-grad,linear-gradient(135deg,#2b8cff,#0071e3));box-shadow:0 10px 28px -8px rgba(0,113,227,.55),0 2px 8px rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent;transition:transform .18s ease,box-shadow .18s ease;animation:dsaPulse 2.4s ease-out 2}",
    "#dsa-fab:hover{transform:scale(1.06)}#dsa-fab:active{transform:scale(.95)}#dsa-fab:focus-visible,#dsa-panel button:focus-visible{outline:2px solid var(--accent,#0071e3);outline-offset:2px}",
    "@keyframes dsaPulse{0%{box-shadow:0 10px 28px -8px rgba(0,113,227,.55),0 0 0 0 rgba(0,113,227,.4)}100%{box-shadow:0 10px 28px -8px rgba(0,113,227,.55),0 0 0 18px rgba(0,113,227,0)}}",
    "@keyframes dsaIn{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}",
    "@keyframes dsaPop{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}",
    "@keyframes dsaDot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-3px)}}",
    "#dsa-panel{--dsa-acc:var(--accent,#0071e3);--dsa-grad:var(--accent-grad,linear-gradient(135deg,#2b8cff,#0071e3));--dsa-line:var(--border-hi,rgba(0,0,0,.1));--dsa-card:var(--bg-card-alt,rgba(255,255,255,.7));--dsa-dim:var(--text-2,#6e6e73);position:fixed;right:14px;bottom:calc(90px + env(safe-area-inset-bottom,0px));width:min(430px,calc(100vw - 28px));height:min(74vh,640px);z-index:901;display:none;flex-direction:column;border-radius:24px;overflow:hidden;background:var(--bg-glass-heavy,rgba(255,255,255,.94));-webkit-backdrop-filter:blur(28px) saturate(1.6);backdrop-filter:blur(28px) saturate(1.6);border:.5px solid var(--dsa-line);box-shadow:0 24px 64px -16px rgba(0,0,0,.35),0 2px 10px rgba(0,0,0,.08);color:var(--text-1,#1d1d1f);font-family:inherit}",
    "#dsa-panel.dsa-open{display:flex;animation:dsaPop .24s cubic-bezier(.2,.9,.3,1)}",
    ".dsa-head{display:flex;align-items:center;gap:10px;padding:14px 12px 12px 14px;border-bottom:.5px solid var(--border,rgba(0,0,0,.08));background:linear-gradient(180deg,rgba(0,113,227,.09),rgba(0,113,227,0))}",
    ".dsa-avatar{flex:none;width:36px;height:36px;border-radius:12px;background:var(--dsa-grad);display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px -4px rgba(0,113,227,.6)}",
    ".dsa-htxt{flex:1;min-width:0;display:flex;flex-direction:column;line-height:1.2}.dsa-htxt span{font-size:15px;font-weight:700;letter-spacing:-.01em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.dsa-htxt small{font-size:11.5px;color:var(--dsa-dim);margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
    ".dsa-head button{border:0;background:transparent;color:var(--dsa-dim);cursor:pointer;border-radius:50%;width:32px;height:32px;display:flex;align-items:center;justify-content:center;padding:0;transition:background .15s,color .15s}.dsa-head button:hover{background:rgba(127,127,127,.14);color:var(--text-1,#1d1d1f)}",
    ".dsa-head #dsa-ai{width:auto;height:28px;padding:0 11px;border-radius:999px;border:1px solid var(--dsa-line);font-size:12px;font-weight:700;letter-spacing:.01em}",
    "#dsa-ai.on{color:var(--dsa-acc);border-color:var(--dsa-acc);background:rgba(0,113,227,.1)}",
    "#dsa-msgs{flex:1;overflow-y:auto;padding:16px 14px 8px;display:flex;flex-direction:column;gap:10px;scroll-behavior:smooth;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:thin}",
    ".dsa-m{max-width:88%;padding:10px 13px;border-radius:18px;font-size:13.5px;line-height:1.5;word-wrap:break-word;overflow-wrap:anywhere;animation:dsaIn .22s ease-out both}",
    ".dsa-u{align-self:flex-end;background:var(--dsa-grad);color:#fff;border-bottom-right-radius:6px;box-shadow:0 4px 12px -4px rgba(0,113,227,.45)}",
    ".dsa-b{align-self:flex-start;background:var(--dsa-card);border:.5px solid var(--dsa-line);border-bottom-left-radius:6px;box-shadow:0 1px 4px rgba(0,0,0,.05)}",
    ".dsa-m ul{margin:6px 0 2px;padding-left:18px}.dsa-m li{margin:3px 0}.dsa-m a{color:var(--dsa-acc);text-decoration:none;font-weight:600}.dsa-u a{color:#fff;text-decoration:underline}",
    ".dsa-dim{color:var(--dsa-dim)}.dsa-u .dsa-dim{color:rgba(255,255,255,.8)}",
    ".dsa-grp{list-style:none;margin-left:-18px;margin-top:10px!important;font-weight:700;font-size:11px;letter-spacing:.05em;text-transform:uppercase;color:var(--dsa-acc)}.dsa-more{list-style:none;margin-left:-18px;color:var(--dsa-dim);font-size:12px}",
    ".dsa-hr{border:0;border-top:.5px solid var(--dsa-line);margin:10px 0}",
    ".dsa-notes{margin-top:8px;padding:8px 11px;border-radius:12px;border-left:3px solid var(--dsa-acc);background:rgba(0,113,227,.07)}",
    ".dsa-pick{border:0;background:rgba(0,113,227,.1);color:var(--dsa-acc);border-radius:999px;padding:4px 12px;font-size:12.5px;font-weight:650;cursor:pointer;font-family:inherit;margin:2px 2px 2px 0;transition:background .15s,transform .1s}.dsa-pick:hover{background:rgba(0,113,227,.2)}.dsa-pick:active{transform:scale(.96)}",
    ".dsa-sugs{display:flex;flex-wrap:wrap;gap:5px;margin-top:8px;padding-top:7px;border-top:.5px solid var(--dsa-line)}",
    ".dsa-m input,.dsa-m select{width:100%;box-sizing:border-box;margin:6px 0;padding:9px 11px;border-radius:12px;border:1px solid var(--dsa-line);background:var(--bg-card,rgba(255,255,255,.85));color:var(--text-1,#1d1d1f);font-size:14px;font-family:inherit;outline:none}.dsa-m input{font-size:16px}.dsa-m input:focus,.dsa-m select:focus{border-color:var(--dsa-acc);box-shadow:0 0 0 3px rgba(0,113,227,.18)}",
    ".dsa-typing{display:inline-flex;gap:4px;vertical-align:middle;padding:2px 0}.dsa-typing i{width:6px;height:6px;border-radius:50%;background:var(--dsa-acc);animation:dsaDot 1.1s infinite ease-in-out}.dsa-typing i:nth-child(2){animation-delay:.15s}.dsa-typing i:nth-child(3){animation-delay:.3s}",
    "#dsa-chips{display:flex;gap:7px;flex-wrap:nowrap;overflow-x:auto;padding:4px 14px 10px;scrollbar-width:none;-webkit-overflow-scrolling:touch}#dsa-chips::-webkit-scrollbar{display:none}",
    "#dsa-chips button{flex:none;border:.5px solid var(--dsa-line);background:var(--dsa-card);color:var(--text-1,#1d1d1f);border-radius:999px;padding:7px 13px;font-size:12.5px;font-weight:550;cursor:pointer;white-space:nowrap;font-family:inherit;transition:background .15s,transform .1s}#dsa-chips button:hover{background:rgba(0,113,227,.1);color:var(--dsa-acc)}#dsa-chips button:active{transform:scale(.96)}",
    "#dsa-form{display:flex;align-items:center;gap:8px;padding:10px 12px calc(12px + env(safe-area-inset-bottom,0px));border-top:.5px solid var(--border,rgba(0,0,0,.08))}",
    "#dsa-in{flex:1;min-width:0;border:1px solid var(--dsa-line);background:var(--dsa-card);color:var(--text-1,#1d1d1f);border-radius:999px;padding:11px 16px;font-size:16px;outline:none;font-family:inherit;transition:border-color .15s,box-shadow .15s}#dsa-in:focus{border-color:var(--dsa-acc);box-shadow:0 0 0 3px rgba(0,113,227,.16)}#dsa-in::placeholder{color:var(--dsa-dim)}",
    "#dsa-send{flex:none;width:42px;height:42px;border:0;border-radius:50%;padding:0;color:#fff;cursor:pointer;background:var(--dsa-grad);display:flex;align-items:center;justify-content:center;box-shadow:0 4px 12px -4px rgba(0,113,227,.55);transition:opacity .15s,transform .1s}#dsa-send:active{transform:scale(.92)}#dsa-send.dsa-empty{opacity:.4;box-shadow:none}",
    "@media (max-width:520px){#dsa-panel{left:0;right:0;bottom:0;width:auto;height:86vh;height:86dvh;border-radius:24px 24px 0 0}html.dsa-opened #dsa-fab{display:none}.dsa-m{max-width:92%}}",
    "@media (prefers-reduced-motion:reduce){#dsa-fab,#dsa-panel.dsa-open,.dsa-m,.dsa-typing i{animation:none!important}#dsa-msgs{scroll-behavior:auto}}",
    "@media print{#dsa-fab,#dsa-panel{display:none!important}}"
  ].join('');

  function mount() {
    if (document.getElementById('dsa-fab')) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var fab = document.createElement('button');
    fab.id = 'dsa-fab'; fab.type = 'button'; fab.title = 'Asistente'; fab.setAttribute('aria-label', 'Abrir asistente'); fab.innerHTML = "<svg viewBox=\"0 0 24 24\" width=\"26\" height=\"26\" fill=\"#fff\" aria-hidden=\"true\"><path d=\"M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z\"/><path d=\"M19 3l.9 2.1L22 6l-2.1.9L19 9l-.9-2.1L16 6l2.1-.9z\" opacity=\".85\"/></svg>";
    var p = document.createElement('div');
    p.id = 'dsa-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Asistente');
    p.innerHTML = "<div class=\"dsa-head\"><div class=\"dsa-avatar\"><svg viewBox=\"0 0 24 24\" width=\"19\" height=\"19\" fill=\"#fff\" aria-hidden=\"true\"><path d=\"M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z\"/><path d=\"M19 3l.9 2.1L22 6l-2.1.9L19 9l-.9-2.1L16 6l2.1-.9z\" opacity=\".85\"/></svg></div><div class=\"dsa-htxt\"><span>Asistente</span><small>Pregunta por cualquier dato de la app</small></div><button type=\"button\" id=\"dsa-ai\" title=\"IA\">IA</button><button type=\"button\" id=\"dsa-clear\" title=\"Limpiar conversación\" aria-label=\"Limpiar conversación\"><svg viewBox=\"0 0 24 24\" width=\"17\" height=\"17\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.9\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 002 2h6a2 2 0 002-2l1-12M9 7V4h6v3\"/></svg></button><button type=\"button\" id=\"dsa-close\" aria-label=\"Cerrar\"><svg viewBox=\"0 0 24 24\" width=\"18\" height=\"18\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"2.1\" stroke-linecap=\"round\" aria-hidden=\"true\"><path d=\"M6 6l12 12M18 6L6 18\"/></svg></button></div><div id=\"dsa-msgs\" role=\"log\" aria-live=\"polite\"></div><div id=\"dsa-chips\"></div><form id=\"dsa-form\" autocomplete=\"off\"><input id=\"dsa-in\" type=\"text\" placeholder=\"Escribe tu pregunta…\" enterkeyhint=\"send\" aria-label=\"Pregunta\"><button id=\"dsa-send\" class=\"dsa-empty\" type=\"submit\" aria-label=\"Enviar\"><svg viewBox=\"0 0 24 24\" width=\"19\" height=\"19\" fill=\"none\" stroke=\"#fff\" stroke-width=\"2.4\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 19V5M5.5 11.5L12 5l6.5 6.5\"/></svg></button></form>";
    document.body.appendChild(fab); document.body.appendChild(p);
    var msgs = p.querySelector('#dsa-msgs'), input = p.querySelector('#dsa-in'), chips = p.querySelector('#dsa-chips');
    function add(html, cls) {
      var d = document.createElement('div'); d.className = 'dsa-m ' + cls; d.innerHTML = html; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight; return d;
    }
    var aiBtn = p.querySelector('#dsa-ai');
    var titleEl = p.querySelector('.dsa-head span');
    ai.onIdle = function () { aiBtnState(); };
    function aiBtnState(st) {
      st = st || (ai.on ? 'ready' : 'off');
      aiBtn.className = ai.on ? 'on' : '';
      aiBtn.textContent = st === 'ready' ? 'IA ●' : st === 'loading' ? 'IA …' : st === 'error' ? 'IA !' : 'IA';
      aiBtn.title = st === 'ready' ? 'IA (Gemini en la nube) activa' : st === 'loading' ? 'Validando la clave…' : st === 'error' ? 'La IA no respondió: ' + (ai.err || '') : 'IA (Gemini) — pega tu clave gratis para activarla';
      titleEl.textContent = ai.on ? 'Asistente IA' : 'Asistente';
    }
    function aiConsent() {
      add('<b>Asistente con IA (Google Gemini en la nube)</b><br>La IA entiende preguntas complejas, recuerda el hilo de la conversación, analiza conflictos, redacta recordatorios y consulta varias secciones a la vez. <b>Solo salen los datos relevantes a tu pregunta</b> (nunca el dataset completo). Necesitas una clave API <b>gratis</b> de <b>Google AI Studio</b>: entra a <a href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a>, pulsa «Crear clave de API», cópiala y pégala aquí.<br><input id="dsa-key-in" type="password" placeholder="Pega tu clave API (AIza…)" autocomplete="off" style="width:100%;margin:8px 0;padding:8px;border:.5px solid var(--border-hi,#0000001a);border-radius:8px;background:var(--bg-2,#fff);color:var(--text-1,#111);font-size:13px"><button type="button" class="dsa-pick" data-act="ai-key">Guardar y activar</button> <button type="button" class="dsa-pick" data-act="ai-no">Ahora no</button>', 'dsa-b');
    }
    function modelSelectHtml() {
      var list = aiModelCandidates();
      if (!list.length) return '';
      return '<div style="margin:6px 0"><label class="dsa-dim" style="font-size:11.5px;display:block">Modelo activo:</label><select id="dsa-model-sel" aria-label="Modelo de Gemini">' +
        list.map(function (m) { return '<option value="' + esc(m) + '"' + (m === ai.model ? ' selected' : '') + '>' + esc(m) + '</option>'; }).join('') +
        '</select></div>';
    }
    function aiPanel() {
      if (!aiSupported()) { add('Este navegador no soporta la IA en la nube. El asistente sigue funcionando sin ella.', 'dsa-b'); return; }
      if (!ai.on) {
        if (ai.key) add('IA <b>desactivada</b> (tu clave sigue guardada en este dispositivo).<br><button type="button" class="dsa-pick" data-act="ai-key2">Reactivar</button> <button type="button" class="dsa-pick" data-act="ai-del">Borrar clave</button>', 'dsa-b');
        else aiConsent();
        return;
      }
      var box = add('IA <b>activa</b> (Google Gemini en la nube · <b>' + esc(ai.model) + '</b>).' + modelSelectHtml() +
        '<button type="button" class="dsa-pick" data-act="ai-refresh">Actualizar modelos</button> <button type="button" class="dsa-pick" data-act="ai-off">Desactivar</button> <button type="button" class="dsa-pick" data-act="ai-del">Borrar clave</button>', 'dsa-b');
      var sel = box.querySelector('#dsa-model-sel');
      if (sel) sel.addEventListener('change', function () {
        var m = sel.value;
        if (m) { aiModelSave(m); aiBtnState(); add('Modelo cambiado a <b>' + esc(m) + '</b>.', 'dsa-b'); }
      });
    }
    async function aiActivate() {
      var inp = p.querySelector('#dsa-key-in'), k = inp ? String(inp.value || '').trim() : '';
      if (!k) { add('Pega tu clave API para activar la IA.', 'dsa-b'); return; }
      var prevKey = ai.key, prevModel = ai.model;
      ai.key = k; aiBtnState('loading');
      var m = add('Validando la clave con Gemini…', 'dsa-b');
      try {
        var models = await aiListModels();
        var okModel = '', lastErr = null;
        for (var i = 0; i < models.length && i < 6; i++) {
          ai.model = models[i];
          try {
            try { await aiPost({ messages: [{ role: 'user', content: 'ok' }], max_tokens: 32, thinking: { type: 'disabled' } }); }
            catch (e1) { if (e1 && (e1.status === 400 || e1.status === 422)) await aiPost({ messages: [{ role: 'user', content: 'ok' }], max_tokens: 32 }); else throw e1; }
            okModel = models[i]; break;
          } catch (e2) {
            lastErr = e2;
            if (e2 && (e2.status === 400 || e2.status === 422 || e2.status === 404 || e2.status === 429 || e2.status === 503)) continue;
            throw e2;
          }
        }
        if (!okModel) throw lastErr || new Error('Sin modelos disponibles para esta clave');
        aiKeySave(k); aiModelSave(okModel); ai.on = true; aiSave(); aiBtnState();
        if (inp) inp.value = '';
        m.innerHTML = '✅ IA lista (Google Gemini · <b>' + esc(okModel) + '</b>). Ahora recuerda el hilo de la conversación, combina herramientas locales, detecta conflictos, recomienda con calificaciones y redacta recordatorios.';
      } catch (e) {
        ai.key = prevKey; ai.model = prevModel; aiBtnState();
        m.innerHTML = 'No pude validar la clave: ' + esc(String((e && e.message) || e).slice(0, 160)) + '.<br>Revisa que sea una clave de Google AI Studio (empieza por «AIza») e inténtalo otra vez.';
      }
    }
    async function aiRefreshModels() {
      var m = add('Consultando modelos disponibles en Gemini…', 'dsa-b');
      try {
        var list = await aiListModels();
        m.innerHTML = 'Modelos disponibles (' + list.length + '): <b>' + esc(list.slice(0, 8).join(', ')) + '</b>. Pulsa <b>IA</b> para elegir otro.';
      } catch (e) {
        m.innerHTML = 'No pude actualizar la lista de modelos: ' + esc(String((e && e.message) || e).slice(0, 120));
      }
    }
    function aiDelete() {
      aiKeyDel(); ai.on = false; aiSave(); aiBtnState();
      add('Clave borrada de este dispositivo. La IA queda desactivada.', 'dsa-b');
    }
    aiBtnState();
    function greet() { add(saludo(), 'dsa-b'); msgs.lastChild.setAttribute('data-greet', '1'); }
    function ask(text) {
      text = String(text || '').trim(); if (!text) return;
      add(esc(text), 'dsa-u');
      var sn = snapshot(), ans, wasPending = pending !== null, myEpoch = convEpoch;
      try { ans = responder(text); } catch (e) { console.warn('Asistente:', e); ans = 'Ocurrió un error al procesar la pregunta.'; }
      // La IA es quien atiende: cada pregunta pasa por ella (salvo charla, elección de homónimo o PDF directo).
      var accion = /\bpdf\b|exportar|descargar|imprimir/.test(clean(text));
      if (ai.on && aiSupported() && !wasPending && pending === null && !CHARLA.test(clean(text)) && !accion) {
        restore(sn);
        var pm = add('<span class="dsa-typing"><i></i><i></i><i></i></span> <span class="dsa-dim">Pensando…</span>', 'dsa-b');
        aiAnswer(text, ans).then(function (html) {
          if (myEpoch !== convEpoch) return;
          pm.innerHTML = html; msgs.scrollTop = msgs.scrollHeight;
        }).catch(function (err) {
          if (myEpoch !== convEpoch) return;
          pm.innerHTML = ans + '<br><span class="dsa-dim">La IA no respondió (' + esc(String((err && err.message) || err).slice(0, 80)) + ').</span>';
          msgs.scrollTop = msgs.scrollHeight;
        });
        return;
      }
      if (!CHARLA.test(clean(text))) pushHistory(text, ans);
      add(ans, 'dsa-b');
    }
    msgs.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.dsa-pick') : null;
      if (!b || b.tagName === 'A') return;
      var dq = b.getAttribute('data-q');
      if (dq) { ask(dq); return; }
      var act = b.getAttribute('data-act');
      if (act) {
        if (act === 'ai-key') aiActivate();
        else if (act === 'ai-key2') { ai.on = true; aiSave(); aiBtnState(); add('IA reactivada.', 'dsa-b'); }
        else if (act === 'ai-refresh') aiRefreshModels();
        else if (act === 'ai-off') { ai.on = false; aiSave(); aiBtnState(); add('IA desactivada. Tu clave sigue guardada; puedes reactivarla con el botón <b>IA</b>.', 'dsa-b'); }
        else if (act === 'ai-del') aiDelete();
        else { ai.on = false; aiSave(); aiBtnState(); add('De acuerdo, el asistente sigue con el motor normal. Puedes activar la IA cuando quieras con el botón <b>IA</b>.', 'dsa-b'); }
        return;
      }
      var r = elegir(+b.getAttribute('data-set'), +b.getAttribute('data-i'));
      if (!r) return;
      pushHistory(r.label, r.html);
      add(esc(r.label), 'dsa-u'); add(r.html, 'dsa-b');
    });
    CHIPS.forEach(function (c) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = c;
      b.addEventListener('click', function () { ask(c); }); chips.appendChild(b);
    });
    function toggle(open) {
      var o = typeof open === 'boolean' ? open : !p.classList.contains('dsa-open');
      p.classList.toggle('dsa-open', o); document.documentElement.classList.toggle('dsa-opened', o);
      if (o) { if (!msgs.children.length) { greet(); if (ai.pref === 'ask' && aiSupported()) aiConsent(); } else if (msgs.children.length === 1 && msgs.firstChild.getAttribute('data-greet')) msgs.firstChild.innerHTML = saludo(); setTimeout(function () { input.focus(); }, 50); }
    }
    fab.addEventListener('click', function () { toggle(); });
    p.querySelector('#dsa-close').addEventListener('click', function () { toggle(false); });
    aiBtn.addEventListener('click', aiPanel);
    p.querySelector('#dsa-clear').addEventListener('click', function () { clearHistory(); msgs.innerHTML = ''; greet(); });
    var sendBtn = p.querySelector('#dsa-send');
    function syncSend() { sendBtn.classList.toggle('dsa-empty', !input.value.trim()); }
    input.addEventListener('input', syncSend);
    p.querySelector('#dsa-form').addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; syncSend(); ask(v); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();
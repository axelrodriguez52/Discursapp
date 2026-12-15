/* Asistente local de DiscursApp: responde con los datos ya cargados en la app.
   No usa red ni servicios externos; nada sale del dispositivo. */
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
   'todos todas todo toda puede pueden puedo hacer cuanto total resumen nota notas anotacion anotaciones observacion observaciones adicional adicionales verificar revisar ficha').split(' ').forEach(function (w) { STOP[w] = 1; });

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
    if (items.length <= max) return items.join('');
    return items.slice(0, max).join('') + '<li class="dsa-more">y ' + (items.length - max) + ' más…</li>';
  }

  /* ---------- detección de entidades ---------- */
  function detectMonth(q) {
    var now = new Date(), m = now.getMonth();
    if (/\bproximo mes\b|\bmes que viene\b|\bsiguiente mes\b/.test(q)) return { idx: (m + 1) % 12, explicit: true };
    if (/\bmes pasado\b|\bmes anterior\b/.test(q)) return { idx: (m + 11) % 12, explicit: true };
    if (/\beste mes\b|\bmes actual\b/.test(q)) return { idx: m, explicit: true };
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
    if (!res.length) return [];
    var maxHit = Math.max.apply(null, res.map(function (r) { return r.hit; }));
    res = res.filter(function (r) { return r.hit === maxHit; });
    var fulls = res.filter(function (r) { return r.full; });
    if (fulls.length) res = fulls;
    return res.map(function (r) { return r.s; });
  }
  function roleFilter(q) {
    if (/\bancian/.test(q)) return 'anciano';
    if (/\bsiervo/.test(q)) return 'siervo';
    return '';
  }

  /* ---------- respuestas ---------- */
  var CHIPS = ['Disponibles este mes', 'Próximos discursos', '¿Qué puedes hacer?'];

  function helpText() {
    return '<b>Puedo responder con los datos cargados en la app:</b><ul>' +
      '<li>Disponibles: <i>«discursantes disponibles en marzo»</i>, <i>«ancianos disponibles este mes de Aguayo»</i></li>' +
      '<li>Agenda: <i>«próximos discursos»</i>, <i>«quién discursa en abril»</i>, <i>«salidas de Aguayo»</i></li>' +
      '<li>Personas: <i>«teléfono de Juan Pérez»</i>, <i>«ficha de Juan Pérez de Aguayo»</i> (con la congregación si hay nombres repetidos)</li>' +
      '<li>Notas: <i>«notas de Juan Pérez de Aguayo»</i>, <i>«discursantes con notas»</i>, <i>«notas de Aguayo»</i></li>' +
      '<li>Congregaciones: <i>«encargado de Aguayo»</i>, <i>«horario de Aguayo»</i></li>' +
      '<li>Bosquejos: <i>«tema 45»</i>, <i>«quién tiene el bosquejo 45»</i></li>' +
      '<li>Resumen: <i>«cuántos discursantes hay»</i></li></ul>';
  }

  function ansDisponibles(q, mes, cong, role) {
    var mName = MESES[mes.idx], mKey = clean(mName);
    var list = speakers().filter(function (s) {
      if (cong && clean(s.congregacion) !== clean(cong)) return false;
      if (role && clean(s.rol).indexOf(role) < 0) return false;
      var d = s.disponibilidad || {}, ok = false;
      Object.keys(d).forEach(function (k) { if (clean(k) === mKey && clean(d[k]) === 'disponible') ok = true; });
      return ok;
    });
    var head = 'Disponibles en <b>' + esc(mName) + '</b>' + (cong ? ' · ' + esc(cong) : '') + (role ? ' · ' + (role === 'anciano' ? 'ancianos' : 'siervos ministeriales') : '');
    if (!list.length) return head + ': ninguno.';
    var by = {};
    list.forEach(function (s) { (by[s.congregacion] = by[s.congregacion] || []).push(s); });
    var items = [];
    Object.keys(by).sort(function (a, b) { return a.localeCompare(b, 'es'); }).forEach(function (c) {
      items.push('<li class="dsa-grp">' + esc(c) + ' (' + by[c].length + ')</li>');
      by[c].sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).forEach(function (s) {
        items.push('<li>' + esc(s.nombre) + (s.rol && !role ? ' <span class="dsa-dim">· ' + esc(s.rol) + '</span>' : '') + '</li>');
      });
    });
    return head + ': <b>' + list.length + '</b><ul>' + limitList(items, 45) + '</ul>';
  }

  function asigLine(a) {
    var t = a.temaNum ? ' · tema ' + esc(a.temaNum) + (themeTitle(a.temaNum) ? ' (' + esc(themeTitle(a.temaNum)) + ')' : '') : '';
    var h = a.hora && a.hora !== '—' ? ' · ' + esc(a.hora) : '';
    return '<li><b>' + esc(a._date ? fmtDate(a._date) : a.fecha) + '</b> — ' + esc(a.nombre) + ' <span class="dsa-dim">(' + esc(a.origen) + ')</span> → ' + esc(a.destino) + t + h + '</li>';
  }
  function ansAsignaciones(q, mes, cong, spk) {
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var past = /\bhistorial\b|\bpasad|\bultim|\banterior/.test(q);
    var list = assignments().filter(function (a) {
      if (!a._date) return false;
      if (cong && clean(a.destino) !== clean(cong) && clean(a.origen) !== clean(cong)) return false;
      if (spk && clean(a.nombre) !== clean(spk.nombre)) return false;
      if (mes.explicit) return a._date.getMonth() === mes.idx;
      return past ? a._date < today : a._date >= today;
    });
    list.sort(function (a, b) { return past ? b._date - a._date : a._date - b._date; });
    var head = (past ? 'Discursos pasados' : 'Discursos') + (mes.explicit ? ' de <b>' + esc(MESES[mes.idx]) + '</b>' : (past ? '' : ' próximos')) + (cong ? ' · ' + esc(cong) : '') + (spk ? ' · ' + esc(spk.nombre) : '');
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
  function pickList(cands, q, head) {
    var id = pickSets.push({ c: cands, q: q }) - 1; pending = id;
    var items = cands.slice(0, 8).map(function (s, i) {
      var tel = s.telefono && s.telefono !== '—' ? ' · ' + esc(s.telefono) : '';
      return '<li><button type="button" class="dsa-pick" data-set="' + id + '" data-i="' + i + '">' + esc(s.nombre) + '</button> <span class="dsa-dim">· ' + esc(s.congregacion) + ' · ' + esc(s.rol || 'Anciano') + tel + '</span></li>';
    });
    return head + '<ul>' + items.join('') + '</ul><span class="dsa-dim">Toca uno o escribe la congregación.</span>';
  }
  function elegir(id, i) {
    var set = pickSets[id];
    if (!set || !set.c[i]) return null;
    pending = null;
    return { label: set.c[i].nombre + ' · ' + set.c[i].congregacion, html: ansPersona(set.c[i], set.q) };
  }

  function ansPersona(s, q) {
    var wantContact = /telefon|numero|celular|whatsapp|llamar|contacto|correo|email/.test(q);
    var wantAsig = /asign|discurs|proxim|cuando|agenda|salida/.test(q);
    var wantDisp = /disponib|libre/.test(q);
    var wantNotes = /nota|anotacion|observacion/.test(q);
    var out = '<b>' + esc(s.nombre) + '</b> <span class="dsa-dim">· ' + esc(s.rol || 'Anciano') + ' · ' + esc(s.congregacion) + '</span><br>';
    if (wantNotes && !wantContact && !wantAsig && !wantDisp) return out + notesHtml(s);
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
      if (!wantAsig && temas.length) out += 'Bosquejos (' + temas.length + '): ' + esc(temas.join(', ')) + '<br>';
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
    out += 'Lo tienen <b>' + holders.length + '</b> discursante(s)';
    if (holders.length) out += '<ul>' + limitList(holders.sort(function (a, b) { return a.nombre.localeCompare(b.nombre, 'es'); }).map(function (s) { return '<li>' + esc(s.nombre) + ' <span class="dsa-dim">· ' + esc(s.congregacion) + '</span></li>'; }), 15) + '</ul>';
    if (asg.length) out += 'Últimas veces presentado:<ul>' + limitList(asg.map(asigLine), 4) + '</ul>';
    return out;
  }

  function ansStats() {
    var sp = speakers(), cs = {};
    sp.forEach(function (s) { cs[clean(s.congregacion)] = 1; });
    var el = sp.filter(function (s) { return clean(s.rol).indexOf('anciano') >= 0; }).length;
    var today = new Date(); today.setHours(0, 0, 0, 0);
    var up = assignments().filter(function (a) { return a._date >= today; }).length;
    return 'Discursantes: <b>' + sp.length + '</b> (ancianos: ' + el + ', siervos ministeriales: ' + (sp.length - el) + ')<br>' +
      'Congregaciones con discursantes: <b>' + Object.keys(cs).length + '</b><br>Discursos próximos registrados: <b>' + up + '</b>';
  }

  function responder(raw) {
    var q0 = clean(raw);
    if (!q0) return '';
    if (!speakers().length && !(W.allAssignments || []).length) {
      return 'Aún no hay datos cargados. Sincroniza Google Sheets o carga el Excel y vuelve a preguntar.';
    }
    if (/\bayuda\b|que puedes|que sabes|como funcionas|^hola\b|^buenas?\b/.test(q0)) return helpText();

    if (pending !== null && pickSets[pending]) {
      var ps = pickSets[pending], pc = detectCong(q0);
      if (pc) {
        var pf = ps.c.filter(function (x) { return clean(x.congregacion) === clean(pc); });
        if (pf.length) {
          pending = null;
          return pf.slice(0, 3).map(function (x) { return ansPersona(x, ps.q); }).join('<hr class="dsa-hr">');
        }
      }
      pending = null;
    }
    var mes = detectMonth(q0);
    var tema = q0.match(/\b(?:tema|bosquejo|discurso|numero|no)\s*(?:n\s*)?(\d{1,3})\b/);
    var cong = detectCong(q0);
    var q = removeCong(q0, cong);
    var role = roleFilter(q0);
    var wantList = /disponib|libre/.test(q0), wantAsig = /asign|discurs|hablar|habla|presenta|visita|proxim|agenda|salida|calendario|cuando|quien va|quien viene/.test(q0);
    var wantContact = /telefon|numero|celular|whatsapp|llamar|contacto|encargado|coordinador|horario|\bhora\b/.test(q0);

    if (tema && !/\bmes\b/.test(q0)) return ansTema(parseInt(tema[1], 10));
    if (/\bcuant[oa]s\b|\btotal\b|\bresumen\b|estadistic/.test(q0) && !cong) return ansStats();

    var spk = detectSpeakers(q);
    var wantNotes = /nota|anotacion|observacion/.test(q0);
    if (spk.length && cong) {
      var sf = spk.filter(function (x) { return clean(x.congregacion) === clean(cong); });
      if (!sf.length) {
        return pickList(spk, q0, 'No encontré a esa persona en <b>' + esc(cong) + '</b>. Hay ' + spk.length + ' con ese nombre en otra congregación:');
      }
      spk = sf;
    }
    if (cong && wantContact && !spk.length) return ansCong(cong, q0);

    if (spk.length) {
      if (spk.length === 1) return ansPersona(spk[0], q0);
      if (cong) return 'Hay <b>' + spk.length + '</b> con ese nombre en ' + esc(cong) + ':<br>' + spk.slice(0, 3).map(function (x) { return ansPersona(x, q0); }).join('<hr class="dsa-hr">');
      return pickList(spk, q0, 'Encontré <b>' + spk.length + '</b> personas con ese nombre:');
    }
    if (wantNotes) return ansNotas(cong);
    if (wantList) return ansDisponibles(q0, mes, cong, role);
    if (wantAsig) return ansAsignaciones(q0, mes, cong, null);
    if (cong) return ansCong(cong, q0);
    if (/cuant|total|resumen|estadistic/.test(q0)) return ansStats();
    return 'No encontré eso en los datos de la app. Prueba con otra forma, por ejemplo con un nombre completo, una congregación o un mes.<br><br>' + helpText();
  }

  W.__dsAsistente = { responder: responder, elegir: elegir };
  if (typeof document === 'undefined') return;

  /* ---------- interfaz ---------- */
  var CSS = '' +
    '#dsa-fab{position:fixed;right:16px;bottom:calc(20px + env(safe-area-inset-bottom,0px));width:54px;height:54px;border-radius:50%;border:0;cursor:pointer;z-index:900;color:#fff;font-size:24px;line-height:1;background:var(--accent-grad,linear-gradient(135deg,#147ce5,#0071e3));box-shadow:var(--shadow-glow,0 8px 28px -6px #0071e34d),0 2px 8px #0003;display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent}' +
    '#dsa-panel{position:fixed;right:12px;bottom:calc(84px + env(safe-area-inset-bottom,0px));width:min(420px,calc(100vw - 24px));height:min(70vh,580px);z-index:901;display:none;flex-direction:column;border-radius:20px;overflow:hidden;background:var(--bg-glass-heavy,#fffffff2);-webkit-backdrop-filter:blur(24px);backdrop-filter:blur(24px);border:.5px solid var(--border-hi,#0000001a);box-shadow:var(--shadow-lg,0 12px 40px #0000001a);color:var(--text-1,#1d1d1f);font-family:inherit}' +
    '#dsa-panel.dsa-open{display:flex}' +
    '.dsa-head{display:flex;align-items:center;gap:8px;padding:12px 14px;border-bottom:.5px solid var(--border,#0000000f);font-weight:700;font-size:14px}' +
    '.dsa-head span{flex:1}.dsa-head button{border:0;background:transparent;color:var(--text-2,#6e6e73);font-size:12px;cursor:pointer;padding:4px 6px}' +
    '#dsa-msgs{flex:1;overflow-y:auto;padding:12px;display:flex;flex-direction:column;gap:8px;-webkit-overflow-scrolling:touch}' +
    '.dsa-m{max-width:92%;padding:9px 12px;border-radius:14px;font-size:13px;line-height:1.45;word-wrap:break-word;overflow-wrap:anywhere}' +
    '.dsa-u{align-self:flex-end;background:var(--accent,#0071e3);color:#fff;border-bottom-right-radius:4px}' +
    '.dsa-b{align-self:flex-start;background:var(--bg-card-alt,#ffffff8c);border:.5px solid var(--border-hi,#0000001a);border-bottom-left-radius:4px}' +
    '.dsa-m ul{margin:6px 0 0;padding-left:16px}.dsa-m li{margin:2px 0}.dsa-m a{color:var(--accent,#0071e3)}' +
    '.dsa-dim{color:var(--text-2,#6e6e73)}.dsa-grp{list-style:none;margin-left:-16px;margin-top:8px!important;font-weight:700}.dsa-more{list-style:none;color:var(--text-2,#6e6e73)}' +
    '.dsa-u a{color:#fff}.dsa-hr{border:0;border-top:.5px solid var(--border-hi,#0000001a);margin:10px 0}' +
    '.dsa-notes{margin-top:8px;padding:8px 10px;border-radius:10px;border-left:3px solid var(--accent,#0071e3);background:var(--bg-card-alt,#ffffff8c)}' +
    '.dsa-pick{border:.5px solid var(--border-hi,#0000001a);background:var(--bg-card-alt,#ffffff8c);color:var(--accent,#0071e3);border-radius:10px;padding:3px 9px;font-size:13px;font-weight:600;cursor:pointer;font-family:inherit}' +
    '#dsa-chips{display:flex;gap:6px;flex-wrap:wrap;padding:0 12px 8px}' +
    '#dsa-chips button{border:.5px solid var(--border-hi,#0000001a);background:var(--bg-card-alt,#ffffff8c);color:var(--text-1,#1d1d1f);border-radius:14px;padding:6px 10px;font-size:12px;cursor:pointer}' +
    '#dsa-form{display:flex;gap:8px;padding:10px 12px calc(10px + env(safe-area-inset-bottom,0px));border-top:.5px solid var(--border,#0000000f)}' +
    '#dsa-in{flex:1;min-width:0;border:.5px solid var(--border-hi,#0000001a);background:var(--bg-card-alt,#ffffff8c);color:var(--text-1,#1d1d1f);border-radius:12px;padding:9px 12px;font-size:16px;outline:none;font-family:inherit}' +
    '#dsa-send{border:0;border-radius:12px;padding:0 14px;color:#fff;font-weight:700;cursor:pointer;background:var(--accent-grad,linear-gradient(135deg,#147ce5,#0071e3))}' +
    '@media print{#dsa-fab,#dsa-panel{display:none!important}}';

  function mount() {
    if (document.getElementById('dsa-fab')) return;
    var st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
    var fab = document.createElement('button');
    fab.id = 'dsa-fab'; fab.type = 'button'; fab.title = 'Asistente'; fab.setAttribute('aria-label', 'Abrir asistente'); fab.textContent = '💬';
    var p = document.createElement('div');
    p.id = 'dsa-panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Asistente');
    p.innerHTML = '<div class="dsa-head"><span>Asistente</span><button type="button" id="dsa-clear">Limpiar</button><button type="button" id="dsa-close" aria-label="Cerrar">✕</button></div>' +
      '<div id="dsa-msgs"></div><div id="dsa-chips"></div>' +
      '<form id="dsa-form" autocomplete="off"><input id="dsa-in" type="text" placeholder="Pregunta sobre discursantes, fechas, contactos…" enterkeyhint="send"><button id="dsa-send" type="submit">Enviar</button></form>';
    document.body.appendChild(fab); document.body.appendChild(p);
    var msgs = p.querySelector('#dsa-msgs'), input = p.querySelector('#dsa-in'), chips = p.querySelector('#dsa-chips');
    function add(html, cls) {
      var d = document.createElement('div'); d.className = 'dsa-m ' + cls; d.innerHTML = html; msgs.appendChild(d); msgs.scrollTop = msgs.scrollHeight;
    }
    function greet() { add('Hola. Pregúntame por disponibilidad, discursos, contactos o bosquejos. Uso solo los datos ya cargados en la app.', 'dsa-b'); }
    function ask(text) {
      text = String(text || '').trim(); if (!text) return;
      add(esc(text), 'dsa-u');
      var ans; try { ans = responder(text); } catch (e) { console.warn('Asistente:', e); ans = 'Ocurrió un error al procesar la pregunta.'; }
      add(ans, 'dsa-b');
    }
    msgs.addEventListener('click', function (e) {
      var b = e.target.closest ? e.target.closest('.dsa-pick') : null;
      if (!b) return;
      var r = elegir(+b.getAttribute('data-set'), +b.getAttribute('data-i'));
      if (!r) return;
      add(esc(r.label), 'dsa-u'); add(r.html, 'dsa-b');
    });
    CHIPS.forEach(function (c) {
      var b = document.createElement('button'); b.type = 'button'; b.textContent = c;
      b.addEventListener('click', function () { ask(c); }); chips.appendChild(b);
    });
    function toggle(open) {
      var o = typeof open === 'boolean' ? open : !p.classList.contains('dsa-open');
      p.classList.toggle('dsa-open', o);
      if (o) { if (!msgs.children.length) greet(); setTimeout(function () { input.focus(); }, 50); }
    }
    fab.addEventListener('click', function () { toggle(); });
    p.querySelector('#dsa-close').addEventListener('click', function () { toggle(false); });
    p.querySelector('#dsa-clear').addEventListener('click', function () { msgs.innerHTML = ''; greet(); });
    p.querySelector('#dsa-form').addEventListener('submit', function (e) { e.preventDefault(); var v = input.value; input.value = ''; ask(v); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape') toggle(false); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
})();

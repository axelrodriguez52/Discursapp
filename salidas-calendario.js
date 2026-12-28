/* Exportador al calendario (.ics y Google Calendar) para Salidas del Circuito.
   Permite exportar salidas HACIA la congregación matriz, DESDE la congregación matriz, o ambas.
   Solo lectura: usa únicamente los datos ya cargados en DiscursApp. */
(function () {
  'use strict';
  var W = typeof window !== 'undefined' ? window : globalThis;
  var D = typeof document !== 'undefined' ? document : null;
  if (W.__dsSalidasCal) return;

  var MESES = (W.MESES && W.MESES.length === 12)
    ? W.MESES
    : ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];

  function norm(s) {
    if (typeof W.normalizeStr === 'function') {
      try { return String(W.normalizeStr(s == null ? '' : s)).toLowerCase().trim(); } catch (e) {}
    }
    return String(s == null ? '' : s)
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg, type) {
    if (typeof W.mostrarToast === 'function') {
      try { W.mostrarToast(msg, type || 'success'); return; } catch (e) {}
    }
  }

  function getMatriz() {
    var m = String(W.matrizCong || '').trim();
    if (!m) {
      try { m = (W.localStorage && W.localStorage.getItem(W.MATRIZ_KEY || 'circ16_matriz_cong') || '').trim(); } catch (e) {}
    }
    return m;
  }

  function allCongregations() {
    var set = {}, out = [];
    function add(n) {
      n = String(n || '').trim();
      if (!n || n === '—') return;
      var k = norm(n);
      if (k && !set[k]) { set[k] = 1; out.push(n); }
    }
    add(getMatriz());
    try { (W.registeredCongs ? Array.from(W.registeredCongs) : []).forEach(add); } catch (e) {}
    try { (W.destinationCongs ? Array.from(W.destinationCongs) : []).forEach(add); } catch (e) {}
    try {
      var cm = W.contactsMap || {};
      Object.keys(cm).forEach(function (k) { add((cm[k] && cm[k].displayName) || k); });
    } catch (e) {}
    try { (W.globalSpeakers || []).forEach(function (s) { if (s) add(s.congregacion); }); } catch (e) {}
    try { (W.allAssignments || []).forEach(function (a) { if (a) { add(a.origen); add(a.destino); } }); } catch (e) {}
    return out.sort(function (a, b) { return a.localeCompare(b, 'es'); });
  }

  function parseDateValue(a) {
    if (!a) return null;
    if (a._date instanceof Date && !isNaN(a._date.getTime())) {
      return new Date(a._date.getFullYear(), a._date.getMonth(), a._date.getDate());
    }
    var raw = String(a.fecha || '').trim();
    if (!raw || raw === '—') return null;
    if (typeof W.parseStringToDate === 'function') {
      try {
        var d1 = W.parseStringToDate(raw);
        if (d1 instanceof Date && !isNaN(d1.getTime()) && d1.getFullYear() > 1970) {
          return new Date(d1.getFullYear(), d1.getMonth(), d1.getDate());
        }
      } catch (e) {}
    }
    if (typeof W.parseFechaStr === 'function') {
      try {
        var d2 = W.parseFechaStr(raw);
        if (d2 instanceof Date && !isNaN(d2.getTime()) && d2.getFullYear() > 1970) {
          return new Date(d2.getFullYear(), d2.getMonth(), d2.getDate());
        }
      } catch (e) {}
    }
    var low = raw.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    for (var i = 0; i < 12; i++) {
      var mName = MESES[i].toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      var re = new RegExp('(\\d{1,2})\\s*(?:de\\s+)?' + mName + '(?:\\s*(?:de|del)?\\s*(\\d{4}))?');
      var m = low.match(re);
      if (m) {
        var yr = m[2] ? parseInt(m[2], 10) : new Date().getFullYear();
        var dt = new Date(yr, i, parseInt(m[1], 10));
        if (!isNaN(dt.getTime())) return dt;
      }
    }
    var iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
    var dmy = raw.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
    if (dmy) {
      var y2 = +dmy[3] < 100 ? 2000 + (+dmy[3]) : +dmy[3];
      return new Date(y2, +dmy[2] - 1, +dmy[1]);
    }
    var d3 = new Date(raw);
    return !isNaN(d3.getTime()) && d3.getFullYear() > 1970
      ? new Date(d3.getFullYear(), d3.getMonth(), d3.getDate())
      : null;
  }

  function parseTimeStr(str) {
    var s = String(str || '').trim();
    if (!s || s === '—' || s === '-') return null;
    // Busca patrones como "5:00 PM", "5:00 p. m.", "17:30", "10 a.m.", "9:30am"
    var cleanT = s.toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
    var m = cleanT.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a m|p m)?\b/);
    if (!m) return null;
    var hh = parseInt(m[1], 10);
    var mm = m[2] ? parseInt(m[2], 10) : 0;
    var ap = (m[3] || '').replace(/\s+/g, '');
    if (isNaN(hh) || isNaN(mm) || mm < 0 || mm > 59 || hh > 23) return null;
    // Si no tiene minutos ni am/pm y parece un día del mes suelto dentro de texto, evitar falsos positivos
    if (!m[2] && !ap) return null;
    if (ap === 'pm' && hh < 12) hh += 12;
    else if (ap === 'am' && hh === 12) hh = 0;
    return { h: hh, m: mm };
  }

  function getAssignmentsList() {
    var raw = [];
    if (typeof W.getAsignacionesConFecha === 'function') {
      try { raw = W.getAsignacionesConFecha() || []; } catch (e) {}
    }
    if (!raw.length && Array.isArray(W.allAssignments)) raw = W.allAssignments;
    return raw.map(function (a) {
      return Object.assign({}, a, { _parsedDate: parseDateValue(a) });
    }).filter(function (a) { return !!a._parsedDate; });
  }

  function speakerInfo(nombre, origen) {
    var n = norm(nombre), o = norm(origen);
    var list = Array.isArray(W.globalSpeakers) ? W.globalSpeakers : [];
    for (var i = 0; i < list.length; i++) {
      var s = list[i];
      if (s && norm(s.nombre) === n && (!o || norm(s.congregacion) === o)) return s;
    }
    return null;
  }

  function contactInfo(cong) {
    var cm = W.contactsMap || {};
    return cm[norm(cong)] || null;
  }

  function themeTitle(num) {
    if (!num) return '';
    return String((W.themesMap || {})[String(num)] || '').trim();
  }

  function resolveEventTime(a, destContact) {
    var t1 = parseTimeStr(a.hora);
    if (t1) return { time: t1, label: String(a.hora).trim() };
    var h2 = destContact && destContact.horario ? String(destContact.horario).trim() : '';
    var t2 = parseTimeStr(h2);
    if (t2) return { time: t2, label: h2 };
    return { time: null, label: 'Todo el día' };
  }

  function filterAssignments(opts) {
    opts = opts || {};
    var matriz = String(opts.matriz || getMatriz() || '').trim();
    var mk = norm(matriz);
    var speaker = String(opts.speaker || '');
    if (!mk) return [];
    var dir = opts.direction || 'ambas'; // 'hacia' | 'desde' | 'ambas'
    var includeInternal = !!opts.includeInternal;
    var onlyUpcoming = opts.onlyUpcoming !== false;
    var month = String(opts.month || 'TODOS').toLowerCase().trim();
    var search = norm(opts.search || '');
    var today = new Date();
    today.setHours(0, 0, 0, 0);

    var list = getAssignmentsList().filter(function (a) {
      var ok = norm(a.origen), dk = norm(a.destino);
      // Modo individual: un discursante dentro de la matriz y dirección elegidas
      if (speaker && speakerKey(a.nombre, a.origen) !== speaker) return false;
      var isHacia = dk === mk && (includeInternal || ok !== mk);
      var isDesde = ok === mk && (includeInternal || dk !== mk);
      if (dir === 'hacia' && !isHacia) return false;
      if (dir === 'desde' && !isDesde) return false;
      if (dir === 'ambas' && !isHacia && !isDesde) return false;

      if (onlyUpcoming && a._parsedDate < today) return false;

      if (month && month !== 'todos') {
        var mIdx = MESES.map(function (m) { return norm(m); }).indexOf(norm(month));
        if (mIdx >= 0 && a._parsedDate.getMonth() !== mIdx) return false;
      }

      if (search) {
        var hay = norm([a.nombre, a.origen, a.destino, a.temaNum, themeTitle(a.temaNum)].join(' '));
        if (hay.indexOf(search) < 0) return false;
      }
      return true;
    });

    list.sort(function (a, b) {
      return a._parsedDate - b._parsedDate || String(a.nombre || '').localeCompare(String(b.nombre || ''), 'es');
    });
    return list;
  }

  function speakerKey(nombre, origen) {
    return norm(nombre) + '|' + norm(origen);
  }

  function speakerList(matriz, direction, includeInternal) {
    var map = {};
    filterAssignments({ matriz: matriz, direction: direction, includeInternal: includeInternal, onlyUpcoming: false }).forEach(function (a) {
      if (!norm(a.nombre)) return;
      var k = speakerKey(a.nombre, a.origen);
      if (!map[k]) map[k] = { key: k, nombre: String(a.nombre).trim(), origen: String(a.origen || '').trim() };
    });
    return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) {
      return a.nombre.localeCompare(b.nombre, 'es') || a.origen.localeCompare(b.origen, 'es');
    });
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function fmtIcsDate(d) {
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate());
  }

  function fmtIcsDateTime(d) {
    return fmtIcsDate(d) + 'T' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
  }

  function fmtIcsUtcStamp(d) {
    return '' + d.getUTCFullYear() + pad2(d.getUTCMonth() + 1) + pad2(d.getUTCDate()) +
      'T' + pad2(d.getUTCHours()) + pad2(d.getUTCMinutes()) + pad2(d.getUTCSeconds()) + 'Z';
  }

  function icsEsc(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/\r?\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function foldLine(line) {
    // RFC 5545: líneas de máximo 75 octetos UTF-8
    if (typeof TextEncoder !== 'function') {
      if (line.length <= 74) return line;
      var chunks = [line.slice(0, 74)];
      for (var i = 74; i < line.length; i += 73) chunks.push(' ' + line.slice(i, i + 73));
      return chunks.join('\r\n');
    }
    var enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    var out = [], cur = '', max = 75;
    for (var j = 0; j < line.length; j++) {
      var ch = line.charAt(j);
      var code = line.charCodeAt(j);
      if (code >= 0xD800 && code <= 0xDBFF && j + 1 < line.length) {
        ch += line.charAt(++j);
      }
      if (enc.encode(cur + ch).length > max) {
        out.push(cur);
        cur = ' ' + ch;
        max = 75;
      } else {
        cur += ch;
      }
    }
    if (cur) out.push(cur);
    return out.join('\r\n');
  }

  function stableUid(a) {
    var raw = [norm(a.nombre), norm(a.origen), norm(a.destino), fmtIcsDate(a._parsedDate), String(a.temaNum || '')].join('|');
    var h = 2166136261;
    for (var i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return 'discursapp-' + fmtIcsDate(a._parsedDate) + '-' + (h >>> 0).toString(36) + '@discursapp.local';
  }

  function buildEventMeta(a, matriz, durationMin) {
    var mk = norm(matriz);
    var isHacia = norm(a.destino) === mk;
    var isDesde = norm(a.origen) === mk;
    var relLabel = (isHacia && isDesde)
      ? 'Discurso local en ' + matriz
      : isHacia
        ? 'Visita hacia ' + matriz
        : 'Salida desde ' + (isDesde ? matriz : a.origen);

    var sp = speakerInfo(a.nombre, a.origen);
    var destContact = contactInfo(a.destino);
    var title = themeTitle(a.temaNum);
    var song = sp && sp.canticos && a.temaNum ? sp.canticos[String(a.temaNum)] : '';
    var timeRes = resolveEventTime(a, destContact);

    var temaTag = a.temaNum ? ('#' + a.temaNum + (title ? ' ' + title : '')) : 'Tema por confirmar';
    var summary = (isHacia && !isDesde ? '📥 ' : isDesde && !isHacia ? '📤 ' : '') +
      (isHacia ? ('Visita: ' + a.nombre + ' → ' + a.destino) : ('Salida: ' + a.nombre + ' → ' + a.destino)) +
      (a.temaNum ? ' (#' + a.temaNum + ')' : '');

    var descParts = [
      relLabel,
      'Discursante: ' + a.nombre + (sp && sp.rol ? ' (' + sp.rol + ')' : ''),
      'Origen: ' + a.origen,
      'Destino: ' + a.destino,
      'Bosquejo: ' + temaTag
    ];
    if (song) descParts.push('Cántico: #' + song);
    if (timeRes.label && timeRes.label !== 'Todo el día') descParts.push('Hora: ' + timeRes.label);
    if (sp && sp.telefono && sp.telefono !== '—') descParts.push('Tel. discursante: ' + sp.telefono);
    if (destContact) {
      if (destContact.encargado && destContact.encargado !== '—') descParts.push('Encargado destino: ' + destContact.encargado);
      if (destContact.telefono && destContact.telefono !== '—') descParts.push('Tel. destino: ' + destContact.telefono);
    }

    var start = new Date(a._parsedDate.getFullYear(), a._parsedDate.getMonth(), a._parsedDate.getDate());
    var end = new Date(start.getTime());
    var allDay = !timeRes.time;
    if (allDay) {
      end.setDate(end.getDate() + 1);
    } else {
      start.setHours(timeRes.time.h, timeRes.time.m, 0, 0);
      end = new Date(start.getTime() + (durationMin || 60) * 60000);
    }

    return {
      summary: summary,
      location: 'Congregación ' + a.destino,
      description: descParts.join('\n'),
      start: start,
      end: end,
      allDay: allDay,
      timeLabel: timeRes.label,
      relLabel: relLabel,
      temaTag: temaTag,
      song: song,
      isHacia: isHacia,
      isDesde: isDesde
    };
  }

  function buildIcs(list, opts) {
    opts = opts || {};
    var matriz = String(opts.matriz || getMatriz() || '').trim();
    var durationMin = parseInt(opts.durationMin, 10) || 60;
    var alarmMin = opts.alarmMin != null ? parseInt(opts.alarmMin, 10) : 1440;
    var calName = opts.calName || ('DiscursApp · Salidas ' + matriz);
    var stamp = fmtIcsUtcStamp(new Date());

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//DiscursApp//Salidas del Circuito//ES',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:' + icsEsc(calName)
    ];

    list.forEach(function (a) {
      var ev = buildEventMeta(a, matriz, durationMin);
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + stableUid(a));
      lines.push('DTSTAMP:' + stamp);
      if (ev.allDay) {
        lines.push('DTSTART;VALUE=DATE:' + fmtIcsDate(ev.start));
        lines.push('DTEND;VALUE=DATE:' + fmtIcsDate(ev.end));
      } else {
        lines.push('DTSTART:' + fmtIcsDateTime(ev.start));
        lines.push('DTEND:' + fmtIcsDateTime(ev.end));
      }
      lines.push('SUMMARY:' + icsEsc(ev.summary));
      lines.push('LOCATION:' + icsEsc(ev.location));
      lines.push('DESCRIPTION:' + icsEsc(ev.description));
      lines.push('CATEGORIES:' + icsEsc(ev.isHacia && !ev.isDesde ? 'Hacia Matriz' : ev.isDesde ? 'Desde Matriz' : 'Salida'));
      if (alarmMin > 0) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('DESCRIPTION:' + icsEsc('Recordatorio: ' + ev.summary));
        lines.push('TRIGGER:-PT' + alarmMin + 'M');
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    });

    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }

  function googleCalendarUrl(a, matriz, durationMin) {
    var ev = buildEventMeta(a, matriz, durationMin);
    var dates = ev.allDay
      ? fmtIcsDate(ev.start) + '/' + fmtIcsDate(ev.end)
      : fmtIcsDateTime(ev.start) + '/' + fmtIcsDateTime(ev.end);
    return 'https://calendar.google.com/calendar/render?action=TEMPLATE' +
      '&text=' + encodeURIComponent(ev.summary) +
      '&dates=' + encodeURIComponent(dates) +
      '&location=' + encodeURIComponent(ev.location) +
      '&details=' + encodeURIComponent(ev.description);
  }

  // iPhone / iPad (el iPad moderno se identifica como Mac, pero tiene pantalla táctil)
  function isIOS() {
    var n = W.navigator || {};
    return /iPad|iPhone|iPod/.test(n.userAgent || '') || (/Macintosh/.test(n.userAgent || '') && n.maxTouchPoints > 1);
  }

  function downloadIcs(icsContent, filename) {
    if (!D) return false;
    var blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = D.createElement('a');
    a.href = url;
    // En iOS, sin el atributo download Safari abre la vista de Calendario en vez de solo guardar el archivo
    if (!isIOS()) a.download = filename;
    D.body.appendChild(a);
    a.click();
    D.body.removeChild(a);
    // En iOS se conserva más tiempo para que Calendario alcance a leerlo
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, isIOS() ? 60000 : 1500);
    return true;
  }

  function safeFileSlug(s) {
    return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  }

  function exportToCalendar(opts) {
    opts = opts || {};
    var matriz = String(opts.matriz || getMatriz() || '').trim();
    var speaker = String(opts.speaker || '');
    if (!matriz) {
      toast('⚠️ Selecciona primero la congregación matriz.', 'error');
      return { ok: false, count: 0 };
    }
    var dir = opts.direction || 'ambas';
    var list = filterAssignments(Object.assign({}, opts, { matriz: matriz, direction: dir }));
    if (!list.length) {
      toast('Sin salidas para exportar con los filtros actuales.', 'error');
      return { ok: false, count: 0 };
    }
    var dirTag = dir === 'hacia' ? 'Hacia_' + safeFileSlug(matriz) : dir === 'desde' ? 'Desde_' + safeFileSlug(matriz) : 'Hacia_y_Desde_' + safeFileSlug(matriz);
    var calName = dir === 'hacia'
      ? 'DiscursApp · Hacia ' + matriz
      : dir === 'desde'
        ? 'DiscursApp · Desde ' + matriz
        : 'DiscursApp · Salidas ' + matriz;
    if (speaker) {
      dirTag = safeFileSlug(list[0].nombre) + '_' + dirTag;
      calName = 'DiscursApp · Salidas de ' + list[0].nombre;
    }
    var ics = buildIcs(list, Object.assign({}, opts, { matriz: matriz, calName: calName }));
    var filename = 'Calendario_' + dirTag + '_' + new Date().toISOString().slice(0, 10) + '.ics';
    downloadIcs(ics, filename);
    toast('✓ Calendario .ics exportado (' + list.length + ' evento' + (list.length === 1 ? '' : 's') + ').', 'success');
    return { ok: true, count: list.length, filename: filename, ics: ics };
  }

  function fmtShortDate(d) {
    try {
      return d.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }).replace(/\./g, '');
    } catch (e) { return fmtIcsDate(d); }
  }

  /* ---------- UI Modal ---------- */
  var CSS = [
    '#scal-overlay{position:fixed;inset:0;z-index:1100;background:rgba(15,23,42,.52);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);display:none;align-items:center;justify-content:center;padding:16px}',
    '#scal-overlay.open{display:flex}',
    '#scal-box{width:min(680px,100%);max-height:90vh;display:flex;flex-direction:column;background:var(--bg-card,#fff);color:var(--text-1,#111827);border:1px solid var(--border,rgba(0,0,0,.1));border-radius:20px;box-shadow:0 24px 64px -16px rgba(0,0,0,.38);overflow:hidden;font-family:inherit}',
    '.scal-hd{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;padding:18px 20px 14px;border-bottom:1px solid var(--border,rgba(0,0,0,.08))}',
    '.scal-hd h3{margin:0;font-size:17px;font-weight:750;letter-spacing:-.01em}',
    '.scal-hd p{margin:4px 0 0;font-size:12.5px;color:var(--text-3,#6b7280)}',
    '.scal-x{border:0;background:transparent;color:var(--text-3,#6b7280);width:32px;height:32px;border-radius:50%;cursor:pointer;font-size:16px;display:flex;align-items:center;justify-content:center}.scal-x:hover{background:rgba(127,127,127,.14);color:var(--text-1,#111)}',
    '.scal-bd{padding:16px 20px;overflow-y:auto;display:flex;flex-direction:column;gap:14px}',
    '.scal-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px}',
    '.scal-fld label{display:block;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--text-3,#6b7280);margin-bottom:5px}',
    '.scal-fld select,.scal-fld input{width:100%;box-sizing:border-box;padding:8px 10px;border-radius:10px;border:1px solid var(--border-hi,rgba(0,0,0,.14));background:var(--bg-card-alt,#f9fafb);color:var(--text-1,#111827);font-size:13px;font-family:inherit}',
    '.scal-seg{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}',
    '.scal-seg button{border:1px solid var(--border-hi,rgba(0,0,0,.14));background:var(--bg-card-alt,#f9fafb);color:var(--text-2,#374151);border-radius:12px;padding:10px 10px;cursor:pointer;font-family:inherit;text-align:left;transition:all .15s}',
    '.scal-seg button strong{display:block;font-size:12.5px;font-weight:700}.scal-seg button span{display:block;font-size:11px;color:var(--text-3,#6b7280);margin-top:2px}',
    '.scal-seg button.active{border-color:var(--accent,#0071e3);background:rgba(0,113,227,.1);color:var(--accent,#0071e3)}',
    '.scal-seg button.active span{color:var(--accent,#0071e3);opacity:.9}',
    '.scal-checks{display:flex;flex-wrap:wrap;gap:14px;font-size:12.5px;color:var(--text-2,#374151)}',
    '.scal-checks label{display:inline-flex;align-items:center;gap:6px;cursor:pointer}',
    '.scal-prev-hd{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;font-weight:650;color:var(--text-2,#374151)}',
    '.scal-list{border:1px solid var(--border,rgba(0,0,0,.1));border-radius:12px;max-height:230px;overflow-y:auto;background:var(--bg-card-alt,#f9fafb)}',
    '.scal-item{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 12px;border-bottom:1px solid var(--border,rgba(0,0,0,.06));font-size:12.5px}.scal-item:last-child{border-bottom:0}',
    '.scal-item-main{min-width:0;flex:1}.scal-item-top{font-weight:650;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.scal-item-sub{font-size:11.5px;color:var(--text-3,#6b7280);margin-top:2px}',
    '.scal-gcal{flex:none;text-decoration:none;border:1px solid var(--border-hi,rgba(0,0,0,.14));background:var(--bg-card,#fff);color:var(--accent,#0071e3);border-radius:999px;padding:4px 10px;font-size:11.5px;font-weight:650;white-space:nowrap}.scal-gcal:hover{background:rgba(0,113,227,.1)}',
    '.scal-empty{padding:22px 14px;text-align:center;color:var(--text-3,#6b7280);font-size:12.5px}',
    '.scal-ft{display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center;padding:14px 20px;border-top:1px solid var(--border,rgba(0,0,0,.08));background:var(--bg-card-alt,#f9fafb)}',
    '.scal-ft-actions{display:flex;flex-wrap:wrap;gap:8px;margin-left:auto}',
    '.scal-btn{border:0;border-radius:10px;padding:9px 14px;font-size:12.5px;font-weight:650;cursor:pointer;font-family:inherit;display:inline-flex;align-items:center;gap:6px}',
    '.scal-btn-pri{background:var(--accent,#0071e3);color:#fff}.scal-btn-pri:disabled{opacity:.45;cursor:not-allowed}',
    '.scal-btn-sec{background:var(--bg-card,#fff);color:var(--text-1,#111);border:1px solid var(--border-hi,rgba(0,0,0,.15))}.scal-btn-sec:disabled{opacity:.45;cursor:not-allowed}',
    '@media (max-width:560px){.scal-seg{grid-template-columns:1fr}.scal-hd,.scal-bd,.scal-ft{padding-left:14px;padding-right:14px}}'
  ].join('');

  var modalMounted = false;
  var state = {
    direction: 'ambas', // 'hacia' | 'desde' | 'ambas'
    matriz: '',
    month: 'TODOS',
    onlyUpcoming: true,
    includeInternal: false,
    useTableSearch: true,
    speaker: '',
    durationMin: 60,
    alarmMin: 1440
  };

  function ensureModal() {
    if (!D || modalMounted) return;
    modalMounted = true;
    var st = D.createElement('style');
    st.textContent = CSS;
    D.head.appendChild(st);

    var ov = D.createElement('div');
    ov.id = 'scal-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-labelledby', 'scal-title');
    ov.innerHTML =
      '<div id="scal-box">' +
        '<div class="scal-hd">' +
          '<div><h3 id="scal-title">📅 Exportar Salidas al Calendario</h3><p>Descarga un archivo <b>.ics</b> (Google Calendar, Apple, Outlook) o agrega eventos individuales a Google Calendar.</p></div>' +
          '<button type="button" class="scal-x" id="scal-close" aria-label="Cerrar">✕</button>' +
        '</div>' +
        '<div class="scal-bd">' +
          '<div class="scal-fld" id="scal-matriz-wrap">' +
            '<label for="scal-matriz">Congregación matriz</label>' +
            '<select id="scal-matriz"></select>' +
          '</div>' +
          '<div class="scal-fld" id="scal-dir-wrap">' +
            '<label>¿Qué salidas deseas exportar?</label>' +
            '<div class="scal-seg" id="scal-dir-seg">' +
              '<button type="button" data-dir="hacia"><strong>📥 Hacia la matriz</strong><span id="scal-cnt-hacia">0 salidas</span></button>' +
              '<button type="button" data-dir="desde"><strong>📤 Desde la matriz</strong><span id="scal-cnt-desde">0 salidas</span></button>' +
              '<button type="button" data-dir="ambas" class="active"><strong>🔄 Ambas direcciones</strong><span id="scal-cnt-ambas">0 salidas</span></button>' +
            '</div>' +
          '</div>' +
          '<div class="scal-fld">' +
            '<label for="scal-speaker">Discursante</label>' +
            '<select id="scal-speaker"></select>' +
          '</div>' +
          '<div class="scal-row">' +
            '<div class="scal-fld"><label for="scal-month">Mes</label><select id="scal-month"><option value="TODOS">— Todos los meses —</option>' +
              MESES.map(function (m) { return '<option value="' + m.toLowerCase() + '">' + esc(m) + '</option>'; }).join('') +
            '</select></div>' +
            '<div class="scal-fld"><label for="scal-dur">Duración</label><select id="scal-dur"><option value="45">45 minutos</option><option value="60" selected>1 hora</option><option value="90">1 hora 30 min</option><option value="120">2 horas</option></select></div>' +
            '<div class="scal-fld"><label for="scal-alarm">Recordatorio</label><select id="scal-alarm"><option value="0">Sin aviso</option><option value="60">1 hora antes</option><option value="1440" selected>1 día antes</option><option value="2880">2 días antes</option><option value="10080">1 semana antes</option></select></div>' +
          '</div>' +
          '<div class="scal-checks">' +
            '<label><input type="checkbox" id="scal-upcoming" checked> Solo próximos (desde hoy)</label>' +
            '<label id="scal-internal-wrap"><input type="checkbox" id="scal-internal"> Incluir discursos internos</label>' +
            '<label id="scal-search-wrap" style="display:none"><input type="checkbox" id="scal-usesearch" checked> Aplicar búsqueda: <b id="scal-search-txt"></b></label>' +
          '</div>' +
          '<div class="scal-prev-hd"><span id="scal-prev-title">Vista previa</span><span style="font-size:11.5px;color:var(--text-3,#6b7280)">Compatible con Google, Apple y Outlook</span></div>' +
          '<div class="scal-list" id="scal-list"></div>' +
        '</div>' +
        '<div class="scal-ft">' +
          '<span style="font-size:11.5px;color:var(--text-3,#6b7280)" id="scal-ft-note"></span>' +
          '<div class="scal-ft-actions">' +
            '<button type="button" class="scal-btn scal-btn-sec" id="scal-dl-both-sep" title="Descarga dos archivos .ics separados: uno para salidas hacia la matriz y otro desde la matriz">⬇️ 2 archivos (Hacia + Desde)</button>' +
            '<button type="button" class="scal-btn scal-btn-pri" id="scal-dl-ics">📅 Descargar .ics</button>' +
          '</div>' +
        '</div>' +
      '</div>';

    D.body.appendChild(ov);

    ov.addEventListener('click', function (e) { if (e.target === ov) closeModal(); });
    D.getElementById('scal-close').addEventListener('click', closeModal);
    D.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ov.classList.contains('open')) closeModal(); });

    D.getElementById('scal-dir-seg').addEventListener('click', function (e) {
      var btn = e.target.closest ? e.target.closest('button[data-dir]') : null;
      if (!btn) return;
      state.direction = btn.getAttribute('data-dir');
      refreshModal();
    });
    D.getElementById('scal-speaker').addEventListener('change', function (e) { state.speaker = e.target.value; refreshModal(); });
    D.getElementById('scal-matriz').addEventListener('change', function (e) { state.matriz = e.target.value; refreshModal(); });
    D.getElementById('scal-month').addEventListener('change', function (e) { state.month = e.target.value; refreshModal(); });
    D.getElementById('scal-dur').addEventListener('change', function (e) { state.durationMin = parseInt(e.target.value, 10) || 60; refreshModal(); });
    D.getElementById('scal-alarm').addEventListener('change', function (e) { state.alarmMin = parseInt(e.target.value, 10) || 0; });
    D.getElementById('scal-upcoming').addEventListener('change', function (e) { state.onlyUpcoming = e.target.checked; refreshModal(); });
    D.getElementById('scal-internal').addEventListener('change', function (e) { state.includeInternal = e.target.checked; refreshModal(); });
    D.getElementById('scal-usesearch').addEventListener('change', function (e) { state.useTableSearch = e.target.checked; refreshModal(); });

    D.getElementById('scal-dl-ics').addEventListener('click', function () {
      var res = exportToCalendar(currentOpts(state.direction));
      if (res.ok) closeModal();
    });
    D.getElementById('scal-dl-both-sep').addEventListener('click', function () {
      var r1 = exportToCalendar(currentOpts('hacia'));
      var r2 = exportToCalendar(currentOpts('desde'));
      if (r1.ok || r2.ok) {
        toast('✓ Exportado: ' + (r1.count || 0) + ' hacia la matriz y ' + (r2.count || 0) + ' desde la matriz.', 'success');
        closeModal();
      }
    });
  }

  function currentSearchTerm() {
    if (!D) return '';
    var el = D.getElementById('aguayo-speaker-search');
    return el ? String(el.value || '').trim() : '';
  }

  function currentOpts(dir) {
    return {
      matriz: state.matriz,
      direction: dir || state.direction,
      month: state.month,
      onlyUpcoming: state.onlyUpcoming,
      includeInternal: state.includeInternal,
      speaker: state.speaker,
      search: !state.speaker && state.useTableSearch ? currentSearchTerm() : '',
      durationMin: state.durationMin,
      alarmMin: state.alarmMin
    };
  }

  function fillSpeakers() {
    var speakers = speakerList(state.matriz, state.direction, state.includeInternal);
    if (!speakers.some(function (s) { return s.key === state.speaker; })) state.speaker = '';
    D.getElementById('scal-speaker').innerHTML = '<option value="">— Todos (colectivo) —</option>' +
      speakers.map(function (s) {
        return '<option value="' + esc(s.key) + '"' + (s.key === state.speaker ? ' selected' : '') + '>' + esc(s.nombre + (s.origen ? ' (' + s.origen + ')' : '')) + '</option>';
      }).join('');
  }

  function refreshModal() {
    if (!D) return;
    var buttons = D.querySelectorAll('#scal-dir-seg button[data-dir]');
    buttons.forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-dir') === state.direction); });

    fillSpeakers();
    var optH = currentOpts('hacia'), optD = currentOpts('desde'), optA = currentOpts('ambas');
    var listH = filterAssignments(optH);
    var listD = filterAssignments(optD);
    var listA = filterAssignments(optA);

    D.getElementById('scal-cnt-hacia').textContent = listH.length + ' salida' + (listH.length === 1 ? '' : 's');
    D.getElementById('scal-cnt-desde').textContent = listD.length + ' salida' + (listD.length === 1 ? '' : 's');
    D.getElementById('scal-cnt-ambas').textContent = listA.length + ' salida' + (listA.length === 1 ? '' : 's');

    var solo = !!state.speaker;
    D.getElementById('scal-search-wrap').style.display = !solo && currentSearchTerm() ? 'inline-flex' : 'none';

    var activeList = state.direction === 'hacia' ? listH : state.direction === 'desde' ? listD : listA;
    var dirTxt = state.direction === 'hacia' ? ('Hacia ' + state.matriz) : state.direction === 'desde' ? ('Desde ' + state.matriz) : ('Hacia y desde ' + state.matriz);
    D.getElementById('scal-prev-title').textContent = (state.matriz ? dirTxt + ': ' : '') + activeList.length + ' evento' + (activeList.length === 1 ? '' : 's');

    if (solo) {
      var sel = D.getElementById('scal-speaker');
      var nombreSel = sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].textContent : '';
      D.getElementById('scal-prev-title').textContent = nombreSel + ': ' + activeList.length + ' evento' + (activeList.length === 1 ? '' : 's');
    }

    var listEl = D.getElementById('scal-list');
    if (!state.matriz) {
      listEl.innerHTML = '<div class="scal-empty">Selecciona una congregación matriz arriba para listar las salidas hacia y desde ella.</div>';
    } else if (!activeList.length) {
      listEl.innerHTML = '<div class="scal-empty">No hay salidas con estos filtros. Prueba desmarcar «Solo próximos» o cambiar el mes.</div>';
    } else {
      listEl.innerHTML = activeList.map(function (a) {
        var meta = buildEventMeta(a, state.matriz, state.durationMin);
        var gUrl = googleCalendarUrl(a, state.matriz, state.durationMin);
        var tag = meta.isHacia && !meta.isDesde ? '📥 Hacia matriz' : meta.isDesde && !meta.isHacia ? '📤 Desde matriz' : meta.isHacia && meta.isDesde ? '🏠 Interna' : '📤 Salida';
        return '<div class="scal-item">' +
          '<div class="scal-item-main">' +
            '<div class="scal-item-top">' + esc(fmtShortDate(a._parsedDate)) + ' · ' + esc(meta.timeLabel) + ' — ' + esc(a.nombre) + '</div>' +
            '<div class="scal-item-sub">' + esc(tag) + ' · ' + esc(a.origen) + ' → ' + esc(a.destino) + ' · ' + esc(meta.temaTag) + (meta.song ? ' · ♪' + esc(meta.song) : '') + '</div>' +
          '</div>' +
          '<a class="scal-gcal" href="' + esc(gUrl) + '" target="_blank" rel="noopener" title="Añadir este discurso a Google Calendar">+ Google Cal</a>' +
        '</div>';
      }).join('');
    }

    var dlBtn = D.getElementById('scal-dl-ics');
    var dlSep = D.getElementById('scal-dl-both-sep');
    dlBtn.disabled = !state.matriz || !activeList.length;
    dlBtn.textContent = (isIOS() ? '📅 Añadir al Calendario (' : '📅 Descargar .ics (') + activeList.length + ')';
    dlSep.disabled = !state.matriz || (!listH.length && !listD.length);
    // iOS solo puede abrir un archivo a la vez
    dlSep.style.display = (!isIOS() && listH.length && listD.length) ? 'inline-flex' : 'none';
    D.getElementById('scal-ft-note').textContent = state.matriz
      ? (listH.length + ' hacia · ' + listD.length + ' desde ' + state.matriz)
      : 'Sin congregación matriz seleccionada';
  }

  function openModal(presetDir) {
    ensureModal();
    var congs = allCongregations();
    var mat = getMatriz();
    if (!state.matriz || congs.indexOf(state.matriz) < 0) {
      state.matriz = mat || congs[0] || '';
    }
    if (mat && presetDir) state.matriz = mat;
    if (presetDir) state.direction = presetDir;

    var selMat = D.getElementById('scal-matriz');
    selMat.innerHTML = (congs.length ? congs : ['']).map(function (c) {
      return c
        ? '<option value="' + esc(c) + '"' + (norm(c) === norm(state.matriz) ? ' selected' : '') + '>' + esc(c) + (norm(c) === norm(mat) ? ' (matriz actual)' : '') + '</option>'
        : '<option value="">— Sin congregaciones cargadas —</option>';
    }).join('');

    var tblMonth = D.getElementById('aguayo-month-selector');
    if (tblMonth && tblMonth.value) state.month = tblMonth.value;
    D.getElementById('scal-month').value = state.month;

    var q = currentSearchTerm();
    var sw = D.getElementById('scal-search-wrap');
    if (q) {
      sw.style.display = 'inline-flex';
      D.getElementById('scal-search-txt').textContent = '«' + q + '»';
    } else {
      sw.style.display = 'none';
    }

    refreshModal();
    D.getElementById('scal-overlay').classList.add('open');
  }

  function closeModal() {
    if (!D) return;
    var ov = D.getElementById('scal-overlay');
    if (ov) ov.classList.remove('open');
  }

  function mountButton() {
    if (!D) return false;
    var view = D.getElementById('view-aguayo');
    if (!view || !view.classList.contains('active')) return false;
    if (D.readyState !== 'complete' || (W.performance && performance.now() < 2500)) return false;
    if (typeof W.renderAguayoView !== 'function') return false;
    if (D.getElementById('btn-salidas-cal')) return true;

    var actions = view.querySelector('.actions-container');
    if (!actions) return false;
    var btn = D.createElement('button');
    btn.type = 'button';
    btn.id = 'btn-salidas-cal';
    btn.className = 'btn-print';
    btn.title = 'Exportar al calendario salidas hacia o desde la congregación matriz (.ics / Google Calendar)';
    btn.style.background = '#0284c7';
    btn.style.color = '#fff';
    btn.style.borderColor = '#0284c7';
    btn.textContent = '📅 Exportar al Calendario';
    btn.addEventListener('click', function () { openModal(); });

    var printBtn = actions.querySelector('button[onclick*="print"], .btn-print:last-child');
    if (printBtn && printBtn.parentNode === actions) actions.insertBefore(btn, printBtn);
    else actions.appendChild(btn);
    return true;
  }

  function boot() {
    if (!D) return;
    var iv = setInterval(function () { if (mountButton()) clearInterval(iv); }, 450);
    var v = D.getElementById('view-aguayo');
    if (v && typeof MutationObserver === 'function') {
      var mo = new MutationObserver(function () {
        if (mountButton()) { clearInterval(iv); mo.disconnect(); }
      });
      mo.observe(v, { attributes: true, attributeFilter: ['class'] });
    }
  }

  W.__dsSalidasCal = {
    open: openModal,
    close: closeModal,
    exportToCalendar: exportToCalendar,
    filterAssignments: filterAssignments,
    buildIcs: buildIcs,
    googleCalendarUrl: googleCalendarUrl,
    parseTimeStr: parseTimeStr,
    parseDateValue: parseDateValue
  };

  if (D) {
    if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})();

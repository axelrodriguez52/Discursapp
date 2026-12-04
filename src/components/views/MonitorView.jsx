/* ==========================================================================
   MonitorView
   Panel en tiempo real: usuarios conectados, selecciones que se están
   registrando en Google Sheets y red de asignaciones entre congregaciones.
   El marcado es estático; el contenido lo pinta src/views/monitor.js.
   ========================================================================== */
export default function MonitorView() {
  return (
    <section id="view-monitor" className="view-section">
      <div className="view-header">
        <div className="view-title">
          <h3>📡 Monitor en Tiempo Real</h3>
          <p>Selecciones que se están registrando en Google Sheets, usuarios conectados y la red de asignaciones entre congregaciones.</p>
        </div>
        <div className="monitor-toolbar">
          <button
            id="monitor-live-btn"
            className="monitor-chip is-live"
            title="Pausar o reanudar la lectura automática"
            onClick={() => monitorToggleLive()}
          >● En vivo</button>
          <select
            id="monitor-interval"
            className="filter-select monitor-interval"
            defaultValue="15000"
            title="Frecuencia de actualización"
            onChange={(event) => monitorSetIntervalMs(Number(event.target.value))}
          >
            <option value="10000">Cada 10 s</option>
            <option value="15000">Cada 15 s</option>
            <option value="30000">Cada 30 s</option>
            <option value="60000">Cada 60 s</option>
          </select>
          <select
            id="monitor-mes-filtro"
            className="filter-select monitor-mes-filtro"
            defaultValue=""
            title="Filtrar por mes"
            onChange={(event) => monitorSetMesFiltro(event.target.value)}
          >
            <option value="">Todos los meses</option>
            <option value="Enero">Enero</option>
            <option value="Febrero">Febrero</option>
            <option value="Marzo">Marzo</option>
            <option value="Abril">Abril</option>
            <option value="Mayo">Mayo</option>
            <option value="Junio">Junio</option>
            <option value="Julio">Julio</option>
            <option value="Agosto">Agosto</option>
            <option value="Septiembre">Septiembre</option>
            <option value="Octubre">Octubre</option>
            <option value="Noviembre">Noviembre</option>
            <option value="Diciembre">Diciembre</option>
          </select>
          <button id="monitor-refresh-btn" className="monitor-btn" onClick={() => monitorForzarLectura()}>↻ Actualizar</button>
        </div>
      </div>

      <div className="monitor-status-bar">
        <span id="monitor-status-dot" className="monitor-dot"></span>
        <span id="monitor-status-text">Esperando conexión con Google Sheets…</span>
        <span id="monitor-last-sync" className="monitor-last-sync"></span>
      </div>

      <div className="monitor-grid">
        <div className="monitor-col-main">
          <div id="monitor-graph-card" className="monitor-card">
            <div className="monitor-card-head">
              <h4>Red de asignaciones</h4>
              <span className="monitor-legend">clic en una congregación para ver sus discursantes</span>
              <div className="monitor-graph-tools">
                <button type="button" title="Acercar" onClick={() => monitorZoomGrafo(1.2)}>+</button>
                <button type="button" title="Alejar" onClick={() => monitorZoomGrafo(1 / 1.2)}>−</button>
                <button type="button" title="Restablecer vista" onClick={() => monitorResetZoom()}>⟲</button>
                <button id="monitor-full-btn" type="button" title="Ver a pantalla completa" onClick={() => monitorToggleFullscreen()}>⛶</button>
              </div>
            </div>
            <div className="monitor-graph-body">
              <div className="monitor-graph-wrap">
                <svg
                  id="monitor-graph"
                  viewBox="0 0 1040 680"
                  preserveAspectRatio="xMidYMid meet"
                  role="img"
                  aria-label="Red de asignaciones entre congregaciones"
                >
                  <g id="monitor-graph-layer"></g>
                </svg>
                <div id="monitor-graph-empty" className="monitor-empty" style={{ display: 'none' }}>
                  Sincroniza Google Sheets para dibujar la red de asignaciones.
                </div>
              </div>
              <div id="monitor-node-pop" className="monitor-node-pop" style={{ display: 'none' }}></div>
            </div>
          </div>

          <div className="monitor-card">
            <div className="monitor-card-head">
              <h4>Selecciones en vivo</h4>
              <span id="monitor-feed-count" className="monitor-badge">0</span>
              <button type="button" className="monitor-mini-btn monitor-clear" onClick={() => monitorLimpiarFeed()}>Limpiar</button>
            </div>
            <div id="monitor-feed" className="monitor-feed"></div>
          </div>
        </div>

        <aside className="monitor-col-side">
          <div className="monitor-card">
            <div className="monitor-card-head">
              <h4>Usuarios activos</h4>
              <span id="monitor-users-count" className="monitor-badge">1</span>
            </div>
            <div className="monitor-name-row">
              <input
                id="monitor-user-name"
                className="monitor-input"
                maxLength={40}
                placeholder="Tu nombre"
                defaultValue=""
                onKeyDown={(event) => { if (event.key === 'Enter') monitorGuardarNombre(); }}
              />
              <button type="button" className="monitor-mini-btn" onClick={() => monitorGuardarNombre()}>Guardar</button>
            </div>
            <div id="monitor-users" className="monitor-users"></div>
            <div className="monitor-cloud">
              <div className="monitor-cloud-head">
                <span className="monitor-cloud-icon">🌐</span>
                <div>
                  <div className="monitor-cloud-title">Presencia compartida</div>
                  <div id="monitor-cloud-text" className="monitor-cloud-text">Inactiva · solo se ven las pestañas de este navegador.</div>
                </div>
              </div>
              <button id="monitor-cloud-btn" type="button" className="monitor-mini-btn monitor-cloud-btn" onClick={() => presenceCloudToggle()}>🌐 Activar</button>
              <div className="monitor-cloud-note">Usa una hoja oculta «_MONITOR» del libro para verse entre dispositivos.</div>
            </div>
          </div>

          <div className="monitor-card">
            <div className="monitor-card-head"><h4>Actividad por congregación</h4></div>
            <div id="monitor-cong-activity" className="monitor-activity"></div>
          </div>

          <div className="monitor-card">
            <div className="monitor-card-head"><h4>Resumen</h4></div>
            <div id="monitor-summary"></div>
          </div>
        </aside>
      </div>
    </section>
  );
}

/* Clonar datos de PRODUCCIÓN → PRUEBAS (botón visible solo en el entorno de pruebas).
   Reglas:
   · Solo LECTURA sobre producción: el único POST permitido hacia producción es el inicio/cierre de sesión; todo lo demás es GET.
   · Escribe únicamente en el proyecto de pruebas (el que usa Cloud). Antes de copiar, reemplaza los datos de pruebas.
   · NO copia credenciales SUNAT, tickets del SIRE ni archivos de Storage (lmi_credenciales, lmi_tickets, bucket sire-archivos).
   · La clave y el correo de producción solo viven en memoria durante la operación; no se guardan.
   Copia: lmi_empresas, lmi_datos, lmi_maestros, pl_empresa_cfg, pl_trabajadores, pl_periodos, pl_prestadores4ta, pl_ajustes, lmi_alertas_sunat.
   El usuario de pruebas queda como administrador de todas las empresas clonadas (el trigger de alta lo agrega). */
(function () {
  'use strict';
  var CFG = window.SIRE_CONFIG || {};
  if (CFG.ENTORNO !== 'pruebas' || !CFG.ORIGEN || !window.Cloud) return;
  var PROD = String(CFG.ORIGEN.SUPABASE_URL).replace(/\/+$/, ''), KEY = CFG.ORIGEN.SUPABASE_ANON_KEY;
  if (PROD === String(CFG.SUPABASE_URL).replace(/\/+$/, '')) return;   // seguridad: origen y destino nunca pueden ser el mismo

  var token = null, cache = null;

  /* ---- acceso a producción: SOLO lectura ---- */
  async function prod(metodo, ruta, cuerpo) {
    var esLogin = metodo === 'POST' && ruta === '/auth/v1/token?grant_type=password';
    var esLogout = metodo === 'POST' && ruta === '/auth/v1/logout';
    var esLectura = metodo === 'GET' && ruta.indexOf('/rest/v1/') === 0;
    if (!esLogin && !esLogout && !esLectura) throw new Error('Operación bloqueada: producción es de solo lectura (' + metodo + ' ' + ruta + ').');
    var h = { apikey: KEY };
    if (token && !esLogin) h.Authorization = 'Bearer ' + token;
    if (cuerpo) h['Content-Type'] = 'application/json';
    var r = await fetch(PROD + ruta, { method: metodo, headers: h, body: cuerpo ? JSON.stringify(cuerpo) : undefined });
    var t = await r.text(), j = null; try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
    if (!r.ok) throw new Error((j && (j.message || j.msg || j.error_description)) || ('Error HTTP ' + r.status + ' en producción'));
    return j;
  }
  async function leerTodo(tabla, orden, pagina) {
    var out = [], off = 0, n = pagina || 500;
    for (;;) {
      var f = await prod('GET', '/rest/v1/' + tabla + '?select=*&order=' + orden + '&limit=' + n + '&offset=' + off);
      out = out.concat(f || []); if (!f || f.length < n) break; off += n;
    }
    return out;
  }
  async function conteo(tabla) {
    var r = await fetch(PROD + '/rest/v1/' + tabla + '?select=*&limit=1', { method: 'GET', headers: { apikey: KEY, Authorization: 'Bearer ' + token, Prefer: 'count=exact' } });
    var c = r.headers.get('content-range') || ''; return parseInt(c.split('/')[1], 10) || 0;
  }
  var TABLAS = [   // [tabla, orden de lectura, tamaño de página]
    ['lmi_empresas', 'id', 500], ['lmi_datos', 'empresa_id,clave', 20], ['lmi_maestros', 'clave', 500],
    ['pl_empresa_cfg', 'empresa_id', 500], ['pl_trabajadores', 'id', 200], ['pl_periodos', 'empresa_id,periodo', 100],
    ['pl_prestadores4ta', 'id', 500], ['pl_ajustes', 'clave', 500], ['lmi_alertas_sunat', 'empresa_id,identificador', 200]
  ];
  var QUITAR = { lmi_empresas: ['created_by'], lmi_datos: ['updated_by'], lmi_maestros: ['updated_by'] };   // dueños de producción: no existen en pruebas
  var CONFLICTO = { lmi_empresas: 'id', lmi_datos: 'empresa_id,clave', lmi_maestros: 'clave', pl_empresa_cfg: 'empresa_id', pl_trabajadores: 'id', pl_periodos: 'empresa_id,periodo', pl_prestadores4ta: 'id', pl_ajustes: 'clave', lmi_alertas_sunat: null };   // alertas: INSERT simple (el navegador no puede hacer upsert; tras vaciar no hay conflictos)

  /* ---- escritura en pruebas ---- */
  async function subir(tabla, filas, log) {
    var q = QUITAR[tabla] || [];
    var lote = [], peso = 0, total = 0;
    async function vaciar() { if (!lote.length) return; await Cloud.insert(tabla, lote, CONFLICTO[tabla] ? { upsert: true, onConflict: CONFLICTO[tabla] } : {}); total += lote.length; lote = []; peso = 0; log(tabla + ': ' + total + '/' + filas.length); }
    for (var i = 0; i < filas.length; i++) {
      var f = Object.assign({}, filas[i]); q.forEach(function (c) { delete f[c]; });
      var w = JSON.stringify(f).length; if (peso + w > 1.2e6) await vaciar();
      lote.push(f); peso += w;
    }
    await vaciar();
  }

  /* ---- interfaz ---- */
  var $ = function (id) { return document.getElementById(id); };
  function modal() {
    if ($('clonProdBox')) { $('clonProdBox').style.display = 'flex'; return; }
    var d = document.createElement('div'); d.id = 'clonProdBox';
    d.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.6);display:flex;align-items:center;justify-content:center;padding:12px';
    d.innerHTML = '<div style="background:#fff;color:#0f172a;max-width:560px;width:100%;max-height:92vh;overflow:auto;border-radius:12px;padding:18px 20px;font:14px system-ui,sans-serif;box-shadow:0 20px 60px rgba(0,0,0,.4)">' +
      '<h3 style="margin:0 0 6px;font-size:17px">Clonar datos de producción → pruebas</h3>' +
      '<p style="margin:0 0 10px;color:#475569">Copia las empresas y sus datos reales de <b>producción</b> a este entorno de <b>pruebas</b>. Producción solo se lee: nada se modifica allí. No se copian credenciales SUNAT, tickets del SIRE ni archivos.</p>' +
      '<div id="clonP1"><label style="display:block;margin:6px 0 2px">Correo de producción</label><input id="clonMail" type="email" autocomplete="off" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px">' +
      '<label style="display:block;margin:8px 0 2px">Contraseña de producción</label><input id="clonPass" type="password" autocomplete="off" style="width:100%;padding:7px;border:1px solid #cbd5e1;border-radius:6px">' +
      '<div style="margin-top:12px"><button id="clonLeer" style="padding:8px 14px;border:0;border-radius:6px;background:#1e3a5f;color:#fff;cursor:pointer">Leer producción</button> <button id="clonCerrar1" style="padding:8px 14px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;cursor:pointer">Cancelar</button></div></div>' +
      '<div id="clonP2" style="display:none"><div id="clonResumen" style="background:#f1f5f9;border-radius:8px;padding:8px 10px;margin:6px 0"></div>' +
      '<label style="display:flex;gap:8px;align-items:flex-start;margin:8px 0"><input id="clonOk" type="checkbox" style="margin-top:3px"><span>Entiendo que esto <b>reemplaza todos los datos de pruebas</b> (empresas, períodos, planillas) por una copia de producción.</span></label>' +
      '<button id="clonIr" disabled style="padding:8px 14px;border:0;border-radius:6px;background:#b45309;color:#fff;cursor:pointer;opacity:.5">Clonar ahora</button> <button id="clonCerrar2" style="padding:8px 14px;border:1px solid #cbd5e1;border-radius:6px;background:#fff;cursor:pointer">Cancelar</button></div>' +
      '<pre id="clonLog" style="display:none;margin:10px 0 0;background:#0f172a;color:#e2e8f0;border-radius:8px;padding:8px 10px;max-height:200px;overflow:auto;font-size:12px;white-space:pre-wrap"></pre></div>';
    document.body.appendChild(d);
    var log = function (t, reemplazar) { var p = $('clonLog'); p.style.display = 'block'; if (reemplazar && p.lastChild) p.lastChild.textContent = t; else p.appendChild(document.createTextNode(t)); if (!reemplazar) p.appendChild(document.createTextNode('\n')); p.scrollTop = 1e9; };
    var cerrar = async function () { d.style.display = 'none'; $('clonPass').value = ''; if (token) { try { await prod('POST', '/auth/v1/logout'); } catch (e) { /* ok */ } token = null; } };
    $('clonCerrar1').onclick = cerrar; $('clonCerrar2').onclick = cerrar;
    $('clonOk').onchange = function () { var b = $('clonIr'); b.disabled = !this.checked; b.style.opacity = this.checked ? 1 : .5; };
    $('clonLeer').onclick = async function () {
      var b = this; b.disabled = true;
      try {
        if (!Cloud.logged) throw new Error('Primero inicia sesión en este entorno de pruebas.');
        log('Iniciando sesión en producción (solo lectura)…');
        var j = await prod('POST', '/auth/v1/token?grant_type=password', { email: $('clonMail').value.trim(), password: $('clonPass').value });
        token = j.access_token; $('clonPass').value = '';
        var res = [];
        for (var i = 0; i < TABLAS.length; i++) { var n = await conteo(TABLAS[i][0]); res.push(TABLAS[i][0] + ': ' + n); }
        $('clonResumen').textContent = 'En producción: ' + res.join(' · ');
        $('clonP1').style.display = 'none'; $('clonP2').style.display = 'block'; log('Lectura correcta.');
      } catch (e) { log('✗ ' + e.message); } b.disabled = false;
    };
    $('clonIr').onclick = async function () {
      this.disabled = true; $('clonOk').disabled = true;
      try {
        cache = {};
        for (var i = 0; i < TABLAS.length; i++) { log('Leyendo ' + TABLAS[i][0] + '…'); cache[TABLAS[i][0]] = await leerTodo(TABLAS[i][0], TABLAS[i][1], TABLAS[i][2]); }
        try { await prod('POST', '/auth/v1/logout'); } catch (e) { /* ok */ } token = null;   // ya no se necesita producción
        log('Producción leída y sesión cerrada. Reemplazando datos de pruebas…');
        await Cloud.borrar('lmi_empresas', 'id=not.is.null');   // en cascada: miembros, datos y tablas pl_*
        var aviso = [];
        for (var k = 0; k < TABLAS.length; k++) {
          var t = TABLAS[k][0];
          try { await subir(t, cache[t], log); }
          catch (e) { if (t === 'lmi_maestros' || t === 'pl_ajustes') aviso.push(t + ' (' + e.message + ')'); else throw e; }
        }
        cache = null;
        try { localStorage.setItem('lmi_limpiar_local_pruebas', '1'); } catch (e) { /* ok */ }
        log('✓ Clonación terminada.' + (aviso.length ? ' Avisos: ' + aviso.join('; ') : '') + ' Recargando…');
        setTimeout(function () { location.reload(); }, 1500);
      } catch (e) { cache = null; log('✗ ' + e.message + '\nLos datos de pruebas pueden haber quedado incompletos: vuelve a clonar.'); this.disabled = false; $('clonOk').disabled = false; }
    };
  }
  function boton() {
    var b = document.createElement('button'); b.id = 'clonProdBtn'; b.type = 'button'; b.textContent = '⇩ Clonar datos de producción';
    b.style.cssText = 'position:fixed;right:10px;bottom:30px;z-index:99998;padding:7px 12px;border:0;border-radius:18px;background:#b45309;color:#fff;font:600 12px system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.3)';
    b.onclick = modal; document.body.appendChild(b);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boton); else boton();
})();

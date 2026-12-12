// Configuración pública de Supabase. La clave publishable es pública por diseño: la seguridad la dan RLS y la Edge Function.
// NUNCA pongas aquí service_role ni credenciales SUNAT.
// El mismo código sirve en dos entornos y elige la base según la dirección del sitio:
//   · .../ContaPRo/            → PRODUCCIÓN  (proyecto «Suite Contable PRo»)
//   · .../ContaPRo-pruebas/    → PRUEBAS     (proyecto «Suite Contable PRo - Pruebas», datos separados)
// SUFIJO se agrega a TODOS los nombres de almacenamiento del navegador (IndexedDB y localStorage), porque ambos sitios
// comparten el dominio cpc-paulromero.github.io y el navegador separa el almacenamiento por dominio, no por carpeta.
(function () {
  var PRUEBAS = /\/contapro-pruebas(\/|$)/i.test(location.pathname);
  window.SIRE_CONFIG = PRUEBAS
    ? { SUPABASE_URL: "https://ycmvobhbnfrzofezteha.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_B0buA6f8B3wvyHpYHYv-mw_aeXYHQJH", ENTORNO: "pruebas", SUFIJO: "_pruebas" }
    : { SUPABASE_URL: "https://bninshfcenjsiuyhzyja.supabase.co", SUPABASE_ANON_KEY: "sb_publishable_GhI1PUHKWRcfD709OQUBJw_z9txF9Lc", ENTORNO: "produccion", SUFIJO: "" };
  if (PRUEBAS) {   /* cinta visible para no confundir los entornos */
    document.addEventListener('DOMContentLoaded', function () {
      var c = document.createElement('div');
      c.textContent = 'ENTORNO DE PRUEBAS · los datos no son los de producción';
      c.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;background:#b45309;color:#fff;font:600 12px system-ui,sans-serif;text-align:center;padding:3px 8px;pointer-events:none';
      document.body.appendChild(c);
    });
    try { document.title = '[PRUEBAS] ' + document.title; } catch (e) { /* sin título */ }
  }
})();

/**
 * Refri y despensa: guarda los alimentos de la app en esta hoja de Google Sheets.
 * Pega este código en Extensiones > Apps Script (reemplaza todo) y cambia la CLAVE.
 * Luego: Implementar > Nueva implementación > Aplicación web,
 *   Ejecutar como: Yo · Quién tiene acceso: Cualquier persona.
 * Si ya estaba publicado: Implementar > Administrar implementaciones > lápiz > Nueva versión.
 */
const CLAVE = 'CAMBIA-ESTA-CLAVE';   // la misma que escribirán en la app (larga, mejor). No la subas a GitHub.

const ZONA = 'America/Lima';
const HORA_AVISO = 9;                // hora del aviso diario (0 a 23)
const DIAS_REFRI = 2;                // refri y congelador: avisa desde 2 días antes
const DIAS_DESPENSA = 7;             // despensa: avisa desde 7 días antes
const APP_URL = 'https://diegovalleg.github.io/refri-despensa/';

// Columnas de la hoja y el campo que usa la app.
const CAMPOS = [
  ['id', 'id'], ['alimento', 'name'], ['lugar', 'place'], ['tipo', 'cat'], ['cantidad', 'qty'], ['medida', 'unit'],
  ['cantidad_inicial', 'start'], ['comprado', 'bought'], ['vence', 'exp'], ['fecha_estimada', 'est'],
  ['avisar_cuando_quede', 'min'], ['nota', 'note'], ['compra_habitual', 'pack'], ['actualizado', ''], ['trae_cada_paquete', 'peso'],
  ['ultimo_precio', 'precio'], ['historial_precios', 'precios'] // cada compra: fecha|precio|medida|cantidad
];
const COLS = CAMPOS.map(c => c[0]);
const NUMEROS = ['qty', 'start', 'min', 'pack', 'precio'];
const VERSION = 3; // 2: precios, 3: historial de uso
const COLS_USO = ['fecha', 'alimento', 'cantidad', 'medida', 'que_paso', 'trae_cada_paquete', 'tipo', 'id']; // hoja Uso
const PASOS = { uso: 'Se usó', bote: 'Se botó', ajuste: 'Corrección' };
const LUGARES = { refri: 'Refri', congelador: 'Congelador', despensa: 'Despensa' };
const TIPOS = { verdura: 'Verduras', fruta: 'Frutas', proteina: 'Proteínas', lacteo: 'Lácteos y huevos', guardada: 'Comida guardada', abarrote: 'Abarrotes', liquido: 'Aceites y líquidos', otro: 'Otros' };
const MEDIDAS = { unidad: 'Unidades', g: 'Gramos', kg: 'Kilos', ml: 'Mililitros', L: 'Litros', porcion: 'Porciones', paquete: 'Paquetes' };
const CORTAS = { unidad: 'unid.', g: 'g', kg: 'kg', ml: 'ml', L: 'L', porcion: 'porc.', paquete: 'paq.' };

// Abrir la URL en el navegador solo confirma que el script funciona. No muestra datos.
function doGet() {
  return ContentService.createTextOutput('Refri y despensa: el script está funcionando.');
}

// Todo pasa por POST: así la clave nunca va en la URL.
function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return salida_({ error: 'formato' }); }
  // El celular, al recibir una notificación, pregunta qué mostrar (solo si ya está registrado).
  if (b && b.op === 'paviso') return salida_(mensajePush_(String(b.endpoint || '')));
  if (CLAVE === 'CAMBIA-ESTA-CLAVE') return salida_({ error: 'configura' });
  if (!b || b.clave !== CLAVE) return salida_({ error: 'clave' });

  if (b.op === 'ia') return salida_(preguntarIA_(String(b.prompt || '').slice(0, 14000), !!b.rapido));
  if (b.op === 'pkey') return salida_({ key: vapidPublica_() });
  if (b.op === 'psub') {
    guardarSuscripcion_(b.sub);
    let diario = true;
    try { activarAvisos(); } catch (err) { diario = false; }
    return salida_({ ok: true, diario: diario });
  }
  if (b.op === 'punsub') { borrarSuscripcion_(String(b.endpoint || '')); return salida_({ ok: true }); }
  if (b.op === 'ptest') return salida_(pushPrueba_(String(b.endpoint || '')));

  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return salida_({ error: 'ocupado' });
  try {
    if (b.op === 'lote') {
      (b.cambios || []).forEach(c => { if (c.op === 'set') guardar_(c.x); else if (c.op === 'del') borrar_(String(c.id)); });
      anotarUsos_(b.cambios || []);
      SpreadsheetApp.flush();
    } else if (b.op === 'usos') return salida_({ usos: leerUsos_() });
    else if (b.op !== 'get') return salida_({ error: 'op' });
    return salida_({ items: leer_(), v: VERSION });
  } finally {
    lock.releaseLock();
  }
}

function salida_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function hoja_() {
  const ss = SpreadsheetApp.getActive();
  let h = ss.getSheetByName('Alimentos');
  if (!h) {
    h = ss.insertSheet('Alimentos');
    h.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
    h.setFrozenRows(1);
  } else if (h.getLastColumn() < COLS.length) { // hojas de una versión anterior: agrega las columnas nuevas
    h.getRange(1, 1, 1, COLS.length).setValues([COLS]).setFontWeight('bold');
  }
  return h;
}

const plano_ = s => String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
// Acepta "Refri", "refri", "Lácteos y huevos", "Kilos", "kg"…
function clave_(mapa, v, defecto) {
  const p = plano_(v);
  return Object.keys(mapa).find(k => plano_(k) === p || plano_(mapa[k]) === p) || defecto;
}
// Acepta fechas de la hoja, "2026-12-31" y "31/12/2026".
function fecha_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  const s = String(v == null ? '' : v).trim(), m = s.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
  if (m) return m[3] + '-' + pad_(m[2]) + '-' + pad_(m[1]);
  return /^\d{4}-\d\d-\d\d$/.test(s) ? s : '';
}
function num_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : 0;
  return Number(String(v == null ? '' : v).replace(/[^\d.,-]/g, '').replace(',', '.')) || 0;
}
// Un texto que empieza con = no debe volverse fórmula.
const seguro_ = s => /^[=+\-@']/.test(s) ? "'" + s : s;

function leer_() {
  const h = hoja_(), v = h.getDataRange().getValues(), out = [];
  for (let i = 1; i < v.length; i++) {
    const r = {};
    CAMPOS.forEach((c, j) => { if (c[1]) r[c[1]] = v[i][j]; });
    const name = String(r.name == null ? '' : r.name).trim();
    if (!name) continue;
    let id = String(r.id || '');
    if (!id) { // fila escrita a mano en la hoja: se le pone id
      id = Utilities.getUuid().slice(0, 13);
      h.getRange(i + 1, 1).setNumberFormat('@').setValue(id);
    }
    const qty = Math.max(0, num_(r.qty));
    out.push({
      id: id, name: name, place: clave_(LUGARES, r.place, 'despensa'), cat: clave_(TIPOS, r.cat, 'otro'),
      qty: qty, unit: clave_(MEDIDAS, r.unit, 'unidad'), start: Math.max(num_(r.start), qty) || 1,
      bought: fecha_(r.bought), exp: fecha_(r.exp), est: /^(si|true|verdadero)$/.test(plano_(r.est)),
      min: Math.max(0, num_(r.min)), note: String(r.note == null ? '' : r.note), pack: num_(r.pack), peso: String(r.peso == null ? '' : r.peso),
      precios: String(r.precios == null ? '' : r.precios)
    });
  }
  return out;
}

// ===== Historial de uso: una fila cada vez que se usa o se bota algo =====
function hojaUso_(crear) {
  const ss = SpreadsheetApp.getActive();
  let h = ss.getSheetByName('Uso');
  if (!h && crear) {
    h = ss.insertSheet('Uso');
    h.getRange(1, 1, 1, COLS_USO.length).setValues([COLS_USO]).setFontWeight('bold');
    h.setFrozenRows(1);
  }
  return h;
}
function idsUso_(h) {
  const n = h.getLastRow() - 1;
  return n < 1 ? [] : h.getRange(2, COLS_USO.length, n, 1).getValues().map(f => String(f[0]));
}
function anotarUsos_(cambios) {
  const nuevos = cambios.filter(c => c.op === 'uso' && c.x && c.x.name && num_(c.x.q)), quitar = cambios.filter(c => c.op === 'nouso');
  if (!nuevos.length && !quitar.length) return;
  const h = hojaUso_(true), ids = idsUso_(h);
  const filas = nuevos.filter(c => ids.indexOf(String(c.id)) < 0).map(c => { // si la respuesta se perdió y se reintenta, no se repite
    const x = c.x;
    return [String(x.f || '').slice(0, 16), seguro_(String(x.name).slice(0, 120)), Number(x.q) || 0, MEDIDAS[x.unit] || MEDIDAS.unidad,
      PASOS[x.tipo] || PASOS.uso, seguro_(String(x.peso || '').slice(0, 20)), TIPOS[x.cat] || TIPOS.otro, seguro_(String(c.id).slice(0, 40))];
  });
  if (filas.length) {
    const rango = h.getRange(h.getLastRow() + 1, 1, filas.length, COLS_USO.length);
    rango.setNumberFormats(filas.map(() => ['@', '@', '0.###', '@', '@', '@', '@', '@']));
    rango.setValues(filas);
  }
  quitar.forEach(c => { const i = idsUso_(h).indexOf(String(c.id)); if (i >= 0) h.deleteRow(i + 2); });
}
// Los últimos 600 usos, del más antiguo al más nuevo.
function leerUsos_() {
  const h = hojaUso_(false), n = h ? h.getLastRow() - 1 : 0;
  if (n < 1) return [];
  const k = Math.min(n, 600);
  return h.getRange(2 + n - k, 1, k, COLS_USO.length).getValues().map((f, i) => ({
    f: f[0] instanceof Date ? Utilities.formatDate(f[0], SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm') : String(f[0]),
    name: String(f[1]), q: num_(f[2]), unit: clave_(MEDIDAS, f[3], 'unidad'), tipo: clave_(PASOS, f[4], 'uso'), peso: String(f[5]),
    cat: clave_(TIPOS, f[6], 'otro'), id: String(f[7]) || 'fila' + i
  })).filter(x => x.name && /^\d{4}-\d\d-\d\d/.test(x.f));
}

function buscar_(h, id) {
  const ids = h.getRange(1, 1, Math.max(h.getLastRow(), 1), 1).getValues();
  for (let i = 1; i < ids.length; i++) if (String(ids[i][0]) === id) return i + 1;
  return 0;
}

function guardar_(x) {
  if (!x || !x.id || !x.name) return;
  const h = hoja_(), n = buscar_(h, String(x.id)) || h.getLastRow() + 1;
  const rango = h.getRange(n, 1, 1, COLS.length);
  // Un aparato con la app anterior no manda precios: se conservan los que ya están en la hoja.
  if (x.precios == null) x.precios = String(rango.getValues()[0][COLS.indexOf('historial_precios')] || '');
  x.precios = String(x.precios);
  x.precio = Number((x.precios.split(';').pop() || '').split('|')[1]) || 0;
  rango.setNumberFormats([CAMPOS.map(c => NUMEROS.indexOf(c[1]) >= 0 ? (c[1] === 'precio' ? '0.00' : '0.###') : '@')]);
  rango.setValues([CAMPOS.map(c => {
    const k = c[1], v = x[k];
    if (!k) return Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd HH:mm');
    if (NUMEROS.indexOf(k) >= 0) return (k === 'pack' || k === 'precio') && !v ? '' : num_(v);
    if (k === 'place') return LUGARES[v] || LUGARES.despensa;
    if (k === 'cat') return TIPOS[v] || TIPOS.otro;
    if (k === 'unit') return MEDIDAS[v] || MEDIDAS.unidad;
    if (k === 'est') return v ? 'Sí' : '';
    if (k === 'bought' || k === 'exp') return fecha_(v);
    return seguro_(String(v == null ? '' : v).slice(0, k === 'precios' ? 1500 : 120));
  })]);
}

function borrar_(id) {
  const h = hoja_(), n = buscar_(h, id);
  if (n) h.deleteRow(n);
}

// ===== IA para recetas (opcional) =====
// En Apps Script: Configuración del proyecto > Propiedades del script > agrega una de estas (o las dos):
//   OPENAI_KEY  llave de https://platform.openai.com/api-keys  (de pago por uso)
//   GEMINI_KEY  llave de https://aistudio.google.com/apikey     (tiene nivel gratuito)
// La llave NO se escribe en este código.
// Se prueban en este orden; si un modelo falla o está saturado, sigue el siguiente.
const MODELOS_IA = [
  ['OPENAI_KEY', 'gpt-5.6-luna'],    // el más barato; con poco razonamiento responde rápido
  ['GEMINI_KEY', 'gemini-3.8-flash'], ['GEMINI_KEY', 'gemini-3.5-flash-lite']
];

// rapido = escribir pasos (casi no necesita razonar); si no, razona un poco para elegir bien los platos.
function preguntarIA_(prompt, rapido) {
  const pr = PropertiesService.getScriptProperties();
  let error = 'sin_ia';
  for (const [cual, modelo] of MODELOS_IA) {
    const llave = pr.getProperty(cual);
    if (!llave) continue;
    if (error === 'sin_ia') error = 'ia';
    try {
      const abierto = cual === 'OPENAI_KEY';
      const r = UrlFetchApp.fetch(abierto ? 'https://api.openai.com/v1/chat/completions'
        : 'https://generativelanguage.googleapis.com/v1beta/models/' + modelo + ':generateContent', {
        method: 'post', contentType: 'application/json', muteHttpExceptions: true,
        headers: abierto ? { Authorization: 'Bearer ' + llave.trim() } : { 'x-goog-api-key': llave.trim() },
        payload: JSON.stringify(abierto
          ? { model: modelo, messages: [{ role: 'user', content: prompt }], response_format: { type: 'json_object' }, reasoning_effort: rapido ? 'none' : 'low' }
          : { contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { responseMimeType: 'application/json' } })
      });
      const code = r.getResponseCode();
      if (code === 200) {
        const j = JSON.parse(r.getContentText());
        const texto = abierto ? j.choices[0].message.content
          : j.candidates[0].content.parts.filter(p => !p.thought).map(p => p.text || '').join('');
        if (texto) return { texto: texto };
      }
      if (code === 429) error = 'cupo';
      Logger.log(modelo + ' ' + code + ' ' + r.getContentText().slice(0, 300));
    } catch (e) { Logger.log(modelo + ' ' + e); }
  }
  return { error: error };
}
// Ejecútala desde el editor para comprobar la llave: el resultado sale en "Registro de ejecución".
function probarIA() { Logger.log(JSON.stringify(preguntarIA_('Responde solo este JSON: {"mensaje":"IA lista","recetas":[]}'))); }

// ===== Aviso diario =====
// Se activa solo cuando alguien toca "Activar avisos" en la app.
// Si hiciera falta, se puede ejecutar activarAvisos a mano desde el editor.
function activarAvisos() {
  if (ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'avisar')) return;
  ScriptApp.newTrigger('avisar').timeBased().everyDays(1).atHour(HORA_AVISO).inTimezone(ZONA).create();
}
function desactivarAvisos() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'avisar').forEach(t => ScriptApp.deleteTrigger(t));
}

function armarAviso_(items, hoy, yaAvisados) {
  const dias = x => Math.round((Date.UTC.apply(null, partes_(x.exp)) - Date.UTC.apply(null, partes_(hoy))) / 864e5);
  const cuando = d => d === 0 ? 'vence hoy' : d === 1 ? 'vence mañana' : 'vence en ' + d + ' días';
  const vencen = items.filter(x => x.qty > 0 && x.exp && dias(x) >= 0 && dias(x) <= (x.place === 'despensa' ? DIAS_DESPENSA : DIAS_REFRI))
    .sort((a, b) => a.exp.localeCompare(b.exp));
  // Se suman los envases del mismo alimento: si se acaba uno y queda otro, no hay que comprar.
  const total = {}, vistos = {};
  items.forEach(x => { const k = plano_(x.name); total[k] = (total[k] || 0) + (x.exp && dias(x) < 0 ? 0 : x.qty); });
  const pocos = items.filter(x => { const k = plano_(x.name); return x.cat !== 'guardada' && total[k] <= x.min && !vistos[k] && (vistos[k] = true); });
  const nuevos = pocos.filter(x => yaAvisados.indexOf(x.id) < 0); // cada faltante se avisa una sola vez
  const lineas = vencen.slice(0, 5).map(x => x.name + ' ' + cuando(dias(x)))
    .concat(nuevos.slice(0, 5).map(x => x.name + (x.qty > 0 ? ': queda ' + x.qty + ' ' + CORTAS[x.unit] + (x.unit === 'paquete' && x.peso ? ' de ' + x.peso : '') : ': se acabó')));
  const n = vencen.length + nuevos.length;
  return {
    pocos: pocos.map(x => x.id),
    aviso: n ? {
      title: vencen.length ? 'Usa primero: ' + vencen[0].name.toLowerCase() : 'Hay que comprar: ' + nuevos[0].name.toLowerCase(),
      body: lineas.join('\n') + (n > lineas.length ? '\nY ' + (n - lineas.length) + ' más.' : '')
    } : null
  };
}
function partes_(f) { const p = f.split('-').map(Number); return [p[0], p[1] - 1, p[2]]; }
function pad_(n) { return String(n).padStart(2, '0'); }

function avisar() {
  const eps = Object.keys(suscripciones_());
  if (!eps.length) return;
  const pr = PropertiesService.getScriptProperties();
  const r = armarAviso_(leer_(), Utilities.formatDate(new Date(), ZONA, 'yyyy-MM-dd'), JSON.parse(pr.getProperty('pocos') || '[]'));
  pr.setProperty('pocos', JSON.stringify(r.pocos));
  if (!r.aviso) return;
  eps.forEach(ep => { guardarMensaje_(ep, r.aviso.title, r.aviso.body); Logger.log(JSON.stringify(enviarPush_(ep))); });
}

// ===== Notificaciones Web Push =====
// El script manda un "toque" vacío; el celular pide el texto con op 'paviso' y lo muestra.
function suscripciones_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('push_subs') || '{}'); } catch (e) { return {}; }
}
function guardarSuscripcion_(sub) {
  if (!sub || !/^https:\/\//.test(sub.endpoint || '')) return;
  const subs = suscripciones_();
  subs[sub.endpoint] = { t: Date.now() };
  PropertiesService.getScriptProperties().setProperty('push_subs', JSON.stringify(subs));
}
function borrarSuscripcion_(ep) {
  const subs = suscripciones_(); delete subs[ep];
  PropertiesService.getScriptProperties().setProperty('push_subs', JSON.stringify(subs));
  const m = mensajes_(); delete m[ep];
  PropertiesService.getScriptProperties().setProperty('push_msgs', JSON.stringify(m));
}
function mensajes_() {
  try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('push_msgs') || '{}'); } catch (e) { return {}; }
}
function guardarMensaje_(ep, title, body) {
  const m = mensajes_(); m[ep] = { title: title, body: body, t: Date.now() };
  PropertiesService.getScriptProperties().setProperty('push_msgs', JSON.stringify(m));
}
function mensajePush_(ep) {
  if (!suscripciones_()[ep]) return { error: 'desconocido' };
  const m = mensajes_()[ep];
  if (m && Date.now() - m.t < 36 * 3600 * 1000) return { title: m.title, body: m.body };
  return { title: 'Refri y despensa', body: 'Hay alimentos por revisar. Toca para abrir la app.' };
}
function pushPrueba_(ep) {
  if (!suscripciones_()[ep]) return { error: 'desconocido' };
  guardarMensaje_(ep, 'Prueba de Refri y despensa', 'Si ves esto, las notificaciones funcionan.');
  return enviarPush_(ep);
}

// Envía un push vacío firmado con VAPID (ES256). Si el aparato ya no existe (404/410) se borra.
function enviarPush_(ep) {
  const aud = ep.match(/^https:\/\/[^/]+/)[0];
  const jwt = jwtVapid_(aud);
  const r = UrlFetchApp.fetch(ep, {
    method: 'post', muteHttpExceptions: true, payload: '',
    headers: { TTL: '86400', Authorization: 'vapid t=' + jwt + ', k=' + vapidPublica_() }
  });
  const code = r.getResponseCode();
  if (code === 404 || code === 410) borrarSuscripcion_(ep);
  return { code: code, ok: code >= 200 && code < 300, detalle: code >= 300 ? r.getContentText().slice(0, 200) : '' };
}

function jwtVapid_(aud) {
  const enc = o => b64u_(Utilities.newBlob(JSON.stringify(o)).getBytes());
  const datos = enc({ typ: 'JWT', alg: 'ES256' }) + '.' +
    enc({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: APP_URL });
  const firma = firmarES256_(Utilities.newBlob(datos).getBytes(), vapidPrivada_());
  return datos + '.' + b64u_(firma);
}

// --- Claves VAPID: se crean solas la primera vez y quedan guardadas en el proyecto.
function vapidPrivada_() {
  const pr = PropertiesService.getScriptProperties();
  let h = pr.getProperty('vapid_d');
  if (!h) {
    let d = B0_;
    while (d <= B0_ || d >= EC_.n) {
      const semilla = [1, 2, 3, 4].map(() => Utilities.getUuid()).join('') + Date.now() + Math.random();
      d = bytesAInt_(sha256_(Utilities.newBlob(semilla).getBytes())) % EC_.n;
    }
    h = d.toString(16);
    pr.setProperty('vapid_d', h);
    pr.deleteProperty('vapid_pub');
  }
  return BigInt('0x' + h);
}
function vapidPublica_() {
  const pr = PropertiesService.getScriptProperties();
  let k = pr.getProperty('vapid_pub');
  if (!k) {
    const P = ecMul_(vapidPrivada_(), [EC_.Gx, EC_.Gy]);
    k = b64u_([4].concat(intABytes_(P[0], 32), intABytes_(P[1], 32)));
    pr.setProperty('vapid_pub', k);
  }
  return k;
}

// --- Curva P-256 y firma ECDSA determinística (RFC 6979), con BigInt.
// (Apps Script no acepta números escritos como 0n, por eso se usan estas constantes.)
const B0_ = BigInt(0), B1_ = BigInt(1), B2_ = BigInt(2), B3_ = BigInt(3);
const EC_ = {
  p: BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff'),
  n: BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551'),
  Gx: BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'),
  Gy: BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')
};
function modp_(a, m) { const r = a % m; return r < B0_ ? r + m : r; }
function invp_(a, m) { // inverso con Euclides extendido
  let t = B0_, nt = B1_, r = m, nr = modp_(a, m);
  while (nr !== B0_) { const q = r / nr; [t, nt] = [nt, t - q * nt]; [r, nr] = [nr, r - q * nr]; }
  return modp_(t, m);
}
function ecAdd_(P, Q) {
  const p = EC_.p;
  if (!P) return Q; if (!Q) return P;
  let l;
  if (P[0] === Q[0]) {
    if (modp_(P[1] + Q[1], p) === B0_) return null;
    l = modp_((B3_ * P[0] * P[0] - B3_) * invp_(B2_ * P[1], p), p);
  } else {
    l = modp_((Q[1] - P[1]) * invp_(Q[0] - P[0], p), p);
  }
  const x = modp_(l * l - P[0] - Q[0], p);
  return [x, modp_(l * (P[0] - x) - P[1], p)];
}
function ecMul_(k, P) {
  let R = null, A = P;
  while (k > B0_) { if (k & B1_) R = ecAdd_(R, A); A = ecAdd_(A, A); k >>= B1_; }
  return R;
}
function firmarES256_(msg, d) {
  const n = EC_.n, h = sha256_(msg), z = modp_(bytesAInt_(h), n);
  const x = intABytes_(d, 32), hz = intABytes_(z, 32);
  let V = new Array(32).fill(1), K = new Array(32).fill(0);
  K = hmac_(K, V.concat([0], x, hz)); V = hmac_(K, V);
  K = hmac_(K, V.concat([1], x, hz)); V = hmac_(K, V);
  while (true) {
    V = hmac_(K, V);
    const k = bytesAInt_(V);
    if (k > B0_ && k < n) {
      const r = modp_(ecMul_(k, [EC_.Gx, EC_.Gy])[0], n);
      const s = modp_(invp_(k, n) * (z + r * d), n);
      if (r !== B0_ && s !== B0_) return intABytes_(r, 32).concat(intABytes_(s, 32));
    }
    K = hmac_(K, V.concat([0])); V = hmac_(K, V);
  }
}
function sha256_(b) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, b).map(x => x & 255); }
function hmac_(key, val) { return Utilities.computeHmacSha256Signature(val.map(sb_), key.map(sb_)).map(x => x & 255); }
function sb_(x) { x = x & 255; return x > 127 ? x - 256 : x; }
function bytesAInt_(b) { return BigInt('0x' + (b.map(x => ((x & 255) + 256).toString(16).slice(1)).join('') || '0')); }
function intABytes_(v, len) { let h = v.toString(16); h = h.padStart(len * 2, '0'); const out = []; for (let i = 0; i < len; i++) out.push(parseInt(h.substr(i * 2, 2), 16)); return out; }
function b64u_(b) { return Utilities.base64EncodeWebSafe(b.map(sb_)).replace(/=+$/, ''); }

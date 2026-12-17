/* ============================================================
   MATHVERSE-CORE.JS
   Núcleo compartido para los 18 recursos de profehoracio.
   Se carga con:  <script type="module" src="../mathverse-core.js"></script>
   (mismo dominio, así que funciona igual que un script normal --
   solo que puede usar `import` porque Firebase v10 lo exige)

   Expone todo en window.* con los MISMOS nombres que ya usaba cada
   recurso, para que no haya que tocar el resto del código de cada
   archivo -- solo borrar su bloque de Firebase duplicado y reemplazarlo
   por la etiqueta de arriba.
   ============================================================ */
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-app.js";
import { getAuth, signInAnonymously } from "https://www.gstatic.com/firebasejs/10.0.0/firebase-auth.js";
import {
  getFirestore, doc, getDoc, getDocFromServer, waitForPendingWrites, setDoc, serverTimestamp, increment, runTransaction, onSnapshot,
  collection, query, where, limit, deleteDoc
} from "https://www.gstatic.com/firebasejs/10.0.0/firebase-firestore.js";


const firebaseConfig = {
  apiKey: "AIzaSyDrwcG84h88gOf9FkUlZbECZ2qrO14KhO4",
  authDomain: "profehoracio-online.firebaseapp.com",
  projectId: "profehoracio-online",
  storageBucket: "profehoracio-online.firebasestorage.app",
  messagingSenderId: "TU_SENDER_ID",
  appId: "1:337766647406:web:6f13e95cb71b5f89cfc87f"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
/* misiones.js (cobrar) lo toma de aquí cuando el panel de misiones se abre dentro de un recurso */
window.__mvFS = window.__mvFS || { db, doc, getDoc, runTransaction, increment };

const CLAVE_SESION_COMPARTIDA = 'profehoracio_alumno_actual';

function normalizarUsuarioCompartido(u){
  return u.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-');
}
window.normalizarUsuarioCompartido = normalizarUsuarioCompartido;

/* ------------------------------------------------------------
   LOGIN / SESIÓN
   ------------------------------------------------------------ */
/* Aviso al alumno cuya cuenta pasó de curso (la nota la deja “Pasar de año” en cuentasAnteriores/{usuario viejo}).
   Solo se muestra si escribe su usuario antiguo Y su contraseña antigua. */
async function avisoCuentaMovida(id, password){
  try{
    const s = await getDoc(doc(db, 'cuentasAnteriores', id));
    if(!s.exists()) return false;
    const d = s.data(); if(d.passVieja !== password) return false;
    const clave = d.sigueUsuario ? String(d.nuevo).replace(/-/g, '') : null;
    const ov = document.createElement('div');
    ov.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(8,3,32,.9);font-family:"Baloo 2",system-ui,sans-serif;';
    const caja = document.createElement('div');
    caja.style.cssText = 'max-width:520px;width:100%;text-align:center;color:#fff;border-radius:28px;padding:28px 22px;background:linear-gradient(160deg,#4c1d95,#1e1b4b);box-shadow:0 0 0 3px #fbbf24,0 0 60px rgba(251,191,36,.45);';
    const campo = (t, v) => `<div style="margin:12px 0 0;font-size:1rem;opacity:.85">${t}</div><div style="margin-top:4px;padding:12px;border-radius:16px;background:rgba(255,255,255,.12);font-size:2rem;font-weight:800;letter-spacing:.5px;word-break:break-all">${v}</div>`;
    const titulo = d.egresa ? '¡Felicitaciones, terminaste 8°!' : `¡Felicitaciones, pasaste a ${d.curso}°!`;
    caja.innerHTML = `<div style="font-size:3rem">🎉</div><div style="font-size:1.8rem;font-weight:800;line-height:1.15">${titulo}</div>`
      + `<div style="margin-top:10px;font-size:1.05rem">Tu cuenta cambió. Desde ahora entras así:</div>`
      + campo('Tu nuevo usuario', d.nuevo)
      + (clave ? campo('Tu nueva contraseña', clave) : `<div style="margin-top:14px;font-size:1.05rem">Tu contraseña sigue siendo la misma de siempre.</div>`)
      + `<button type="button" style="margin-top:20px;padding:14px 30px;border:none;border-radius:16px;background:#fbbf24;color:#3b2300;font:inherit;font-weight:800;font-size:1.2rem;cursor:pointer">¡Entendido!</button>`;
    caja.querySelector('button').onclick = () => ov.remove();
    ov.appendChild(caja); document.body.appendChild(ov);
    return true;
  } catch(e){ console.warn('avisoCuentaMovida', e); return false; }
}

window.verificarLoginAlumnoCompartido = async function(usuario, password){
  try{
    await signInAnonymously(auth);
    const id = normalizarUsuarioCompartido(usuario);
    const snap = await getDoc(doc(db, 'alumnosRobot', id));
    if(!snap.exists()){ if(await avisoCuentaMovida(id, password)) return { ok:false, error:'Tu cuenta pasó de curso: mira el aviso e ingresa con tu usuario nuevo.' }; return { ok:false, error:'Ese usuario no existe. Revísalo con tu profesor.' }; }
    const datos = snap.data();
    if(datos.password !== password) return { ok:false, error:'Contraseña incorrecta.' };
    return { ok:true, id, nombre: datos.nombre };
  } catch(err){
    console.error(err);
    return { ok:false, error:'Error de conexión. Intenta de nuevo.' };
  }
};

window.obtenerDatosAlumno = async function(id){
  try{
    await signInAnonymously(auth);
    /* Siempre se lee del SERVIDOR: si se leyera con getDoc normal justo después de guardar algo en el mismo documento
       (por ejemplo el tiempo de práctica), Firestore puede devolver una copia local PARCIAL con solo lo recién escrito
       (sin la criatura equipada ni la XP). Solo si no hay conexión se usa la copia guardada. */
    const ref = doc(db, 'alumnosRobot', id);
    /* Antes de leer, se espera (máx. 6 s) a que el servidor confirme lo que esta página acaba de escribir: mientras haya
       una escritura pendiente en ese documento, Firestore entrega solo esa escritura y no el resto de los campos. */
    try{ await Promise.race([waitForPendingWrites(db), new Promise(res => setTimeout(res, 6000))]); }catch(e){}
    let snap;
    try{ snap = await getDocFromServer(ref); }
    catch(e){ snap = await getDoc(ref); }
    if(!snap.exists()) return null;
    return snap.data();
  } catch(err){
    console.error(err);
    return null;
  }
};

/* ------------------------------------------------------------
   HORA DEL SERVIDOR -- el "día" de los topes (XP diaria, reto del día) lo decide
   el servidor del sitio, no el reloj del computador, para que cambiar la fecha en
   Windows no permita saltarse los límites. Se lee la cabecera "Date" de la propia
   página (GitHub Pages la entrega). Si falla (sin conexión), se usa el reloj local.
   ------------------------------------------------------------ */
let _offsetServidor = null;
const _horaServidorLista = (async () => {
  try{
    const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 4000) : null;
    const r = await fetch(location.href.split('#')[0].split('?')[0], { method:'HEAD', cache:'no-store', signal: ctl ? ctl.signal : undefined });
    if(t) clearTimeout(t);
    const d = r.headers.get('Date');
    const ms = d ? new Date(d).getTime() : NaN;
    if(!isNaN(ms)) _offsetServidor = ms - Date.now();
  } catch(e){}
})();
function _fechaDeHoy(){
  const ms = Date.now() + (_offsetServidor || 0);
  try{
    const partes = new Intl.DateTimeFormat('en-CA', { timeZone:'America/Santiago', year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date(ms));
    const g = t => partes.find(x => x.type === t).value;
    return `${g('year')}-${g('month')}-${g('day')}`;
  } catch(e){
    const f = new Date(ms);
    return `${f.getFullYear()}-${String(f.getMonth()+1).padStart(2,'0')}-${String(f.getDate()).padStart(2,'0')}`;
  }
}

/* ------------------------------------------------------------
   PROGRESO DE PRÁCTICA (tiempo por recurso, por mes) Y RETO DEL DÍA
   ------------------------------------------------------------ */
window.reportarProgresoPractica = async function(id, recurso, deltaCompletados, deltaSegundos){
  if(!id) return;
  const ahora = new Date();
  const mesKey = `${ahora.getFullYear()}-${String(ahora.getMonth()+1).padStart(2,'0')}`;
  try{
    await setDoc(doc(db, 'alumnosRobot', id), {
      practica: {
        [recurso]: {
          [mesKey]: {
            completados: increment(deltaCompletados || 0),
            segundos: increment(deltaSegundos || 0)
          }
        }
      },
      actualizadoPractica: serverTimestamp()
    }, { merge: true });
  } catch(err){
    console.error('No se pudo guardar el progreso de práctica:', err);
  }
};

/* PODIO SEMANAL: cada semana (lunes a domingo, hora de Chile) tiene su propia colección "actividadSemAAAAMMDD" (AAAAMMDD = el lunes).
   Guarda solo nombre y segundos de uso con actividad real; así el inicio lee los 3 primeros sin tocar los datos privados de alumnosRobot. */
function _lunesDeSemana(){
  const [y, m, d] = _fechaDeHoy().split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return dt.toISOString().slice(0, 10).replace(/-/g, '');
}
window.reportarActividadSemanal = async function(id, segundos){
  if(!id || !(segundos > 0)) return;
  let nombre = '';
  try{ const g = JSON.parse(sessionStorage.getItem(CLAVE_SESION_COMPARTIDA) || 'null'); if(g && g.id === id) nombre = String(g.nombre || ''); }catch(e){}
  if(!nombre) return;
  try{
    await setDoc(doc(db, 'actividadSem' + _lunesDeSemana(), id), { nombre: nombre.slice(0, 60), segundos: increment(Math.min(300, Math.round(segundos))) }, { merge: true });
  } catch(err){
    console.warn('No se pudo guardar la actividad semanal:', err);
  }
};

/* ------------------------------------------------------------
   MONEDAS -- con candado antiduplicado por transacción.
   Antes, cada pestaña llevaba su propio contador local; si el
   alumno tenía DOS recursos abiertos a la vez, ambas pestañas
   podían pagar monedas en el mismo minuto real. La transacción
   revisa, en el propio Firestore (el único lugar que ve ambas
   pestañas a la vez), cuándo fue el último pago registrado --
   venga de la pestaña que venga -- y si fue hace menos de 55
   segundos, no paga de nuevo.
   ------------------------------------------------------------ */
window.reportarMonedas = async function(id, cantidad){
  if(!id) return false;
  try{
    const ref = doc(db, 'alumnosRobot', id);
    let pagado = false;
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const datos = snap.exists() ? snap.data() : {};
      const ahora = Date.now();
      /* El candado se compara con el reloj DEL MISMO COMPUTADOR (ultimoPagoMs), no con la hora del servidor:
         si un PC tiene la fecha/hora mal puesta, comparar con la hora del servidor bloqueaba todos los pagos
         siguientes (el alumno quedaba con solo 25 monedas). Con Math.abs también funciona si el reloj retrocede. */
      const ultimo = typeof datos.ultimoPagoMs === 'number' ? datos.ultimoPagoMs : 0;
      if(Math.abs(ahora - ultimo) < 55000) return; // otra pestaña de este mismo PC ya pagó hace menos de 55s
      tx.set(ref, {
        monedas: increment(cantidad),
        ultimoPagoMonedas: serverTimestamp(),
        ultimoPagoMs: ahora
      }, { merge: true });
      pagado = true;
    });
    return pagado;
  } catch(err){
    console.error('No se pudo guardar las monedas:', err);
    return false;
  }
};

/* ------------------------------------------------------------
   HEARTBEAT COMPLETO: tiempo de práctica + monedas + actividad
   real, todo en una sola función que cada recurso llama UNA vez
   con su propio nombre de recurso. Asume que el recurso ya tiene
   en su HTML un elemento id="monedasPill" (ya estandarizado en
   los 18 archivos).
   ------------------------------------------------------------ */
let _monedasActuales = 0;
let _segundosParaMoneda = 0;
let _segActividadSemanal = 0;
let _ultimaActividad = Date.now();
document.addEventListener('click', () => { _ultimaActividad = Date.now(); });
document.addEventListener('keydown', () => { _ultimaActividad = Date.now(); });
document.addEventListener('touchstart', () => { _ultimaActividad = Date.now(); }, { passive:true });   // deslizar con el dedo (2048, etc.) también es actividad
document.addEventListener('pointerdown', () => { _ultimaActividad = Date.now(); }, { passive:true });

function _actualizarPildoraMonedas(){
  /* Si la tarjeta de la mascota ya muestra las monedas, no se dibuja la píldora de abajo */
  if(document.querySelector('.mv-chip .mv-mon')){
    const _p = document.getElementById('monedasPill'); if(_p) _p.style.display = 'none';
    try{ _chips.forEach(_pintarChip); }catch(e){}
    return;
  }
  let pill = document.getElementById('monedasPill');
  if(!pill && document.body){
    /* Recursos que no traen su propio contador de monedas: se crea uno igual al de los demás */
    pill = document.createElement('div');
    pill.id = 'monedasPill';
    pill.style.cssText = 'position:fixed; bottom:12px; right:12px; z-index:99998; background:rgba(30,17,71,.75); backdrop-filter:blur(6px); border:1px solid rgba(251,191,36,.4); border-radius:20px; padding:8px 14px; font-family:var(--font-display, inherit); font-weight:800; font-size:.85rem; color:#fbbf24; box-shadow:0 4px 14px rgba(0,0,0,.35);';
    document.body.appendChild(pill);
  }
  if(!pill) return;
  pill.textContent = `🪙 ${_monedasActuales}`;
  /* más compacta y pegada a la esquina, para tapar lo menos posible */
  pill.style.padding = '5px 11px'; pill.style.fontSize = '.82rem'; pill.style.bottom = '8px'; pill.style.right = '8px';
  pill.classList.remove('hidden');
}

function _mostrarToastMonedas(cantidad){
  const toast = document.createElement('div');
  toast.textContent = `+${cantidad} 🪙`;
  toast.style.cssText = 'position:fixed; bottom:58px; right:12px; z-index:99998; background:#fbbf24; color:#1a0f3d; font-family:var(--font-display, inherit); font-weight:800; font-size:.8rem; padding:5px 12px; border-radius:16px; animation: monedaFlota 2s ease-out forwards; pointer-events:none;';
  document.body.appendChild(toast);
  setTimeout(()=> toast.remove(), 2000);
}

let _toastXp = null, _toastXpTimer = null;
function _mostrarToastXp(cantidad){
  if(!_toastXp){
    _toastXp = document.createElement('div');
    _toastXp.style.cssText = 'position:fixed; bottom:96px; right:12px; z-index:99998; background:#a78bfa; color:#1a0f3d; font-family:var(--font-display, inherit); font-weight:800; font-size:.8rem; padding:5px 12px; border-radius:16px; pointer-events:none;';
  }
  _toastXp.textContent = `+${cantidad} XP`;
  _toastXp.style.animation = 'none'; void _toastXp.offsetWidth;   // reinicia la animación si llegan acertijos seguidos
  _toastXp.style.animation = 'monedaFlota 1.6s ease-out forwards';
  if(!_toastXp.parentNode) document.body.appendChild(_toastXp);
  clearTimeout(_toastXpTimer);
  _toastXpTimer = setTimeout(() => { if(_toastXp && _toastXp.parentNode) _toastXp.remove(); }, 1700);
}

function _mostrarAvisoBono(cantidad){
  const aviso = document.createElement('div');
  aviso.innerHTML = `🎁 Tu profesor te ha regalado <strong>${cantidad} 🪙</strong>`;
  aviso.style.cssText = 'position:fixed; top:16px; left:50%; transform:translateX(-50%); z-index:99999; background:#fbbf24; color:#1a0f3d; font-family:var(--font-display, inherit); font-weight:800; font-size:.9rem; padding:12px 20px; border-radius:16px; box-shadow:0 10px 28px rgba(0,0,0,.4); cursor:pointer; text-align:center; max-width:88vw;';
  aviso.title = 'Toca para cerrar';
  aviso.onclick = () => aviso.remove();
  document.body.appendChild(aviso);
  setTimeout(()=> { if(aviso.parentNode) aviso.remove(); }, 7000);
}

function _mostrarAvisoDiamantes(cantidad){
  const aviso = document.createElement('div');
  aviso.innerHTML = `💎 Tu profesor te ha regalado <strong>${cantidad} 💎</strong>`;
  aviso.style.cssText = 'position:fixed; top:16px; left:50%; transform:translateX(-50%); z-index:99999; background:#67e8f9; color:#0c1a3d; font-family:var(--font-display, inherit); font-weight:800; font-size:.9rem; padding:12px 18px; border-radius:16px; box-shadow:0 8px 24px rgba(0,0,0,.4), 0 0 18px rgba(34,211,238,.6); cursor:pointer; max-width:92vw; text-align:center;';
  aviso.title = 'Toca para cerrar';
  aviso.onclick = () => aviso.remove();
  document.body.appendChild(aviso);
  setTimeout(()=> { if(aviso.parentNode) aviso.remove(); }, 7000);
}

// Se inyecta una única vez, por si el archivo del recurso no trae
// ya esta animación en su propio <style> (los 18 actuales sí la
// traen, pero así este script queda autosuficiente igual).
if(!document.getElementById('mathverse-core-styles')){
  const styleTag = document.createElement('style');
  styleTag.id = 'mathverse-core-styles';
  styleTag.textContent = '@keyframes monedaFlota{ 0%{ transform:translateY(0); opacity:0; } 15%{ opacity:1; } 100%{ transform:translateY(-24px); opacity:0; } }';
  document.head.appendChild(styleTag);
}

async function _otorgarMonedas(alumnoId, cantidad){
  const pagado = await window.reportarMonedas(alumnoId, cantidad);
  if(!pagado) return; // otra pestaña ya cobró este ciclo -- no mostrar aviso ni sumar localmente
  _monedasActuales += cantidad;
  _actualizarPildoraMonedas();
  _mostrarToastMonedas(cantidad);
}

window.cargarMonedasIniciales = async function(alumnoId){
  const datos = await window.obtenerDatosAlumno(alumnoId);
  _monedasActuales = (datos && datos.monedas) || 0;
  _actualizarPildoraMonedas();
  const bonoPendiente = (datos && datos.bonoPendiente) || 0;
  if(bonoPendiente > 0){
    _mostrarAvisoBono(bonoPendiente);
    try{
      await setDoc(doc(db, 'alumnosRobot', alumnoId), { bonoPendiente: 0 }, { merge: true });
    } catch(err){
      console.error('No se pudo limpiar el aviso de bono:', err);
    }
  }
  const diamPendiente = (datos && datos.diamantePendiente) || 0;
  if(diamPendiente > 0){
    _mostrarAvisoDiamantes(diamPendiente);
    try{
      await setDoc(doc(db, 'alumnosRobot', alumnoId), { diamantePendiente: 0 }, { merge: true });
    } catch(err){
      console.error('No se pudo limpiar el aviso de diamantes:', err);
    }
  }
};

/**
 * Llamar UNA vez, apenas se resuelve el login (sesión compartida o
 * manual), pasando el id del alumno y el nombre del recurso actual.
 */
let _heartbeatMathverseIniciado = false;
window.iniciarHeartbeatMathverse = function(alumnoIdProvider, recurso){
  if(_heartbeatMathverseIniciado) return; // ya está corriendo -- no duplicar el intervalo
  _heartbeatMathverseIniciado = true;
  window.cargarMonedasIniciales(typeof alumnoIdProvider === 'function' ? alumnoIdProvider() : alumnoIdProvider);
  setInterval(() => {
    const id = typeof alumnoIdProvider === 'function' ? alumnoIdProvider() : alumnoIdProvider;
    if(!id) return;
    if(document.visibilityState !== 'visible') return;
    window.reportarProgresoPractica(id, recurso, 0, 30);
    const activoReciente = (Date.now() - _ultimaActividad) <= 60000;
    if(!activoReciente){ _segundosParaMoneda = 0; return; }
    _segActividadSemanal += 30;                       // tiempo con actividad real, para el podio semanal del inicio
    if(_segActividadSemanal >= 60){ const n = _segActividadSemanal; _segActividadSemanal = 0; window.reportarActividadSemanal(id, n); }
    _segundosParaMoneda += 30;
    if(_segundosParaMoneda >= 60){
      _segundosParaMoneda -= 60;
      _otorgarMonedas(id, 25);
    }
  }, 30000);
};

/* ------------------------------------------------------------
   TIENDA DE CRIATURAS -- catálogo compartido y funciones de
   compra/equipar. El catálogo vive acá (no en cada página) para
   que el precio y los datos de cada criatura estén en un solo
   lugar si después se agregan más.
   ------------------------------------------------------------ */
/* ------------------------------------------------------------
   COMPAÑERO QUE CRECE -- cada ejercicio acertado en cualquier recurso
   (cada llamada a reportarProgresoPractica con completados > 0) le da
   1 punto de experiencia (XP) a la criatura equipada. La criatura sube
   de etapa al llegar a ciertos puntos y, mientras el alumno practica,
   aparece un momento en una esquina para animarlo.
   Campo en alumnosRobot/{id}:  companeroXpV2: { [criaturaId]: numero }  (V2 = XP ponderada, parte de cero; el campo antiguo companeroXp ya no se usa)
   ------------------------------------------------------------ */
const ETAPAS_COMPANERO = [
  { nivel:1, titulo:'Cría', desde:0 },
  { nivel:2, titulo:'Aprendiz', desde:50 },
  { nivel:3, titulo:'Veterano', desde:150 },
  { nivel:4, titulo:'Legendario', desde:500 },
  { nivel:5, titulo:'Maestro', desde:1000 },
  { nivel:6, titulo:'Mítico', desde:1500 },
  { nivel:7, titulo:'Eterno', desde:2000 },   // al terminar el nivel 6 llega la forma final (archivoEvo2 en el catálogo; las 11 criaturas ya la tienen)
];
/* Imagen según etapa: la evolución aparece al llegar a Legendario (nivel 4, 500 XP).
   Quien ya tenía la evolución antes de ese cambio (150 XP o más) la conserva: se guarda en
   su cuenta como evoHeredada { criaturaId: true } la primera vez que entra. El 3.er argumento
   dice si esa criatura es de las heredadas. */
const XP_EVOLUCION = 500, XP_EVOLUCION_ANTIGUA = 150;
window.archivoCompanero = function(critId, nivel, heredada){
  const c = window.CATALOGO_CRIATURAS && window.CATALOGO_CRIATURAS[critId];
  if(!c) return null;
  if(nivel >= 7 && c.archivoEvo2) return c.archivoEvo2;
  return ((nivel >= 4 || heredada) && c.archivoEvo) ? c.archivoEvo : c.archivo;
};
/* ¿Esta criatura de este alumno (documento d) se ve evolucionada? */
window.evoCompanero = function(d, critId){
  const xp = (d && d.companeroXpV2 && d.companeroXpV2[critId]) || 0;
  if(xp >= XP_EVOLUCION) return true;
  if(d && d.evoHeredada) return !!d.evoHeredada[critId];
  return xp >= XP_EVOLUCION_ANTIGUA;   // cuenta que aún no entró desde el cambio: conserva lo que ya veía
};
window.etapaCompanero = function(xp){
  xp = Math.max(0, xp || 0);
  let e = ETAPAS_COMPANERO[0];
  ETAPAS_COMPANERO.forEach(x => { if(xp >= x.desde) e = x; });
  const sig = ETAPAS_COMPANERO.find(x => x.desde > e.desde) || null;
  return { nivel:e.nivel, titulo:e.titulo, xp, desde:e.desde, hasta:sig ? sig.desde : null, tituloSiguiente:sig ? sig.titulo : null, pct:sig ? (xp - e.desde) / (sig.desde - e.desde) : 1 };
};
/* Marco de la criatura según su etapa (bronce, plata, oro, brillo especial) */
window.marcoCompanero = function(nivel){
  return ({
    1:'border:3px solid #cd7f32;',
    2:'border:3px solid #cbd5e1;',
    3:'border:3px solid #fbbf24; box-shadow:0 0 14px rgba(251,191,36,.55);',
    4:'border:3px solid #f0abfc; box-shadow:0 0 18px rgba(240,171,252,.85), 0 0 34px rgba(56,189,248,.5);',
    5:'border:3px solid #67e8f9; box-shadow:0 0 18px rgba(103,232,249,.85), 0 0 34px rgba(240,171,252,.5);',6:'border:3px solid #fff; box-shadow:0 0 20px rgba(255,255,255,.9), 0 0 38px rgba(244,114,182,.7), 0 0 56px rgba(56,189,248,.6);',
    7:'border:3px solid #fde047; box-shadow:0 0 22px rgba(253,224,71,.95), 0 0 42px rgba(251,146,60,.7), 0 0 64px rgba(244,114,182,.6);',
  })[nivel] || '';
};
const FRASES_COMPANERO = {
  chispo:['¡BZZT! ¡Esa respuesta tuvo potencia!', '¡Tu cerebro acaba de soltar un rayo!', '¡Carga completa! ¿Vamos por otro desafío?', '¡Esa chispa la pusiste tú!'],
  gotin:['¡Glup glup! ¡Vas encontrando tu ritmo!', '¡Hasta el río más grande empieza con una gota!', '¡Fluiste directo a la respuesta!', 'Respira, piensa… ¡y deja que la idea fluya!'],
  ascuin:['¡FUAH! ¡Esa respuesta echó chispas!', '¡Tienes el fuego de quien no se rinde!', '¡Respuesta al rojo vivo!', '¡Que nadie apague esas ganas de aprender!'],
  umbry:['Je, je… sabía que descubrirías el secreto.', 'Desde las sombras, vi esa genialidad.', '¡Caso resuelto! Ni el misterio más oscuro pudo contigo.', 'Pocos lo ven venir… pero tú sí.'],
  brote:['¡Mira cómo florecen tus ideas!', '¡Un acierto más y tus raíces son más fuertes!', 'No hace falta correr para llegar lejos.', '¡Hoy aprendiste algo nuevo! Eso también es crecer.'],
  glacia:['¡Precisión cristalina!', 'Cabeza fría, respuesta brillante.', '¡Ni una grieta en tu razonamiento!', 'Paso a paso, hasta el hielo más duro se rompe.'],
  geoto:['¡Esa respuesta quedó grabada en piedra!', '¡Firme hasta el final!', 'Las grandes montañas se conquistan paso a paso.', '¡Pum! Otro desafío que no pudo contigo.'],
  lumis:['¡Esa idea merece brillar!', '¡Cada desafío ilumina un poco más tu camino!', '¡Qué orgullo verte brillar así!', '¡Incluso una pequeña idea puede iluminarlo todo!'],
  ferrox:['¡Precisión de acero!', '¡Misión cumplida! Sistemas funcionando al cien.', '¡Tu esfuerzo es más fuerte que cualquier obstáculo!', '¡Blindaje listo! El siguiente desafío nos espera.'],
  mystra:['¡Por los números encantados! ¡Lo lograste!', '¡No fue magia… fue tu inteligencia!', '¡Hechizo resuelto con éxito!', 'Abracadabra… ¡una idea brillante acaba de aparecer!'],
  alar:['¡Alas listas! ¡Vamos por otro récord!', '¡Esa respuesta nos llevó hasta las nubes!', '¡Despega, que tus ideas tienen alas!', '¡Viento a favor! ¡Nada nos detiene!'],
};
/* Ánimo cuando se equivoca (aparece con calma: como mucho una vez cada ~12 s) */
const FRASES_ANIMO = {
  chispo:['¡Ups, cortocircuito! Vuelve a intentarlo.', 'Un error es solo una chispa que aún no prende.'],
  gotin:['Tranquilo, glup glup… prueba otra vez.', 'Hasta el agua da vueltas antes de encontrar su camino.'],
  ascuin:['¡Casi! Las llamas también se reavivan.', '¡No te apagues! Inténtalo de nuevo.'],
  umbry:['Je, je… hasta las sombras se equivocan. Otra vez.', 'Mira con calma: la pista está ahí, escondida.'],
  brote:['Sin apuro, ¡así también se crece!', 'Cada intento riega tus ideas. Prueba otra vez.'],
  glacia:['Cabeza fría: revisa la columna otra vez.', 'Una grieta pequeña se arregla paso a paso.'],
  geoto:['Firme: respira y vuelve a intentarlo.', 'Las rocas se pulen con cada intento.'],
  lumis:['Aún no, pero tu idea sigue brillando. ¡Otra vez!', 'Casi lo iluminas. ¡Inténtalo de nuevo!'],
  ferrox:['Ajuste necesario. Revisa y vuelve a la carga.', 'Hasta el acero se templa con cada intento.'],
  mystra:['El hechizo no salió… ¡prueba otra vez!', 'Hasta las magas ensayan antes del truco.'],
  alar:['¡Turbulencia! Ajusta las alas y vuelve a despegar.', 'Todo vuelo empieza con un tropiezo.'],
};
/* Al subir de etapa */
const FRASES_EVOLUCION = {
  chispo:'¡Estoy cargado de energía nueva, gracias a ti!',
  gotin:'¡Glup glup! Ahora soy un río de alegría.',
  ascuin:'¡Mi llama ahora arde más fuerte!',
  umbry:'Ahora mi sombra es más grande… ¡y mi orgullo también!',
  brote:'¡Mira cómo crecí contigo!',
  glacia:'Mi cristal ahora brilla más fuerte.',
  geoto:'¡Más firme que nunca!',
  lumis:'¡Mi luz ahora ilumina el doble!',
  ferrox:'¡Armadura mejorada! Gracias por entrenar conmigo.',
  mystra:'¡Mi magia creció gracias a ti!',
  alar:'¡Mis alas crecieron! Ahora sí vamos lejos.',
};
/* Tope diario de XP (todas las criaturas juntas). Para cambiarlo, solo este número. */
const TOPE_XP_DIARIO = 200;
const _fechaLocal = () => _fechaDeHoy();
const _comp = { id:null, crit:null, herMap:{}, xp:0, sesion:0, aciertos:0, hoy:0, fecha:null, avisoTope:false, cargado:false, cargando:null };
/* Diagnóstico: con ?debug=1 en la dirección, muestra en pantalla qué hace el compañero en cada acierto */
function _dbg(m){ try{ if(!/[?&]debug=1/.test(location.search)) return; let p = document.getElementById('__dbg'); if(!p){ p = document.createElement('div'); p.id='__dbg'; p.style.cssText='position:fixed;left:6px;top:6px;z-index:2147483647;max-width:92vw;max-height:60vh;overflow:hidden;background:rgba(0,0,0,.85);color:#7CFC8A;font:11px/1.35 monospace;padding:6px 8px;border-radius:8px;pointer-events:none;white-space:pre-wrap'; document.body.appendChild(p); } p.textContent += m + '\n'; }catch(e){} }
async function _cargarCompanero(id){
  if(_comp.id === id && _comp.cargado) return;
  if(_comp.id === id && _comp.cargando) return _comp.cargando;
  _comp.id = id; _comp.cargado = false;
  _comp.cargando = (async () => {
    try{
      await _horaServidorLista;
      const d = await window.obtenerDatosAlumno(id);
      if(!d || !d.nombre){ _dbg('lectura incompleta o sin conexión: se reintentará'); _comp.cargando = null; return; }   // todo documento de alumno tiene "nombre"; si no llega, no se da por cargado
      _comp.crit = d.companeroEquipado || null;
      if(d.trofeos > 0 && !(d.insignias && d.insignias['trofeo-sem'])){ try{ window.mvInsignia('trofeo-sem'); }catch(e){} }   // quien ya ganó el trofeo semanal recibe su insignia
      if(d.criaturas && d.criaturas.cosmira && !(d.insignias && d.insignias.cosmira)){ try{ window.mvInsignia('cosmira'); }catch(e){} }   // quien ya tenía a Cosmira recibe su insignia
      if(d.evoHeredada) _comp.herMap = d.evoHeredada;
      else {   // primera entrada desde el cambio de la evolución a los 500 XP: se respeta a quien ya la tenía
        const m = {}; Object.keys(d.companeroXpV2 || {}).forEach(k => { if((d.companeroXpV2[k] || 0) >= XP_EVOLUCION_ANTIGUA) m[k] = true; });
        _comp.herMap = m;
        try{ await setDoc(doc(db, 'alumnosRobot', id), { evoHeredada: m }, { merge:true }); }catch(e){ console.warn('evoHeredada', e); }
      }
      _comp.xp = (_comp.crit && d.companeroXpV2 && d.companeroXpV2[_comp.crit]) || 0;
      _comp.fecha = _fechaLocal(); _comp.hoy = (d && d.xpDiario && d.xpDiario[_comp.fecha]) || 0;
      _dbg(`carga: datos=${d ? 'ok' : 'NULL'} criatura=${_comp.crit} xp=${_comp.xp} hoy=${_comp.hoy} fecha=${_comp.fecha}\ncampos: ${d ? Object.keys(d).join(', ') : '-'}`);
    } catch(e){ _comp.crit = null; _dbg('ERROR al cargar: ' + e); }
    _comp.cargado = true; _comp.cargando = null;
  })();
  return _comp.cargando;
}
function _mostrarCompanero(texto, grande){
  if(document.hidden || /[?&]codigoClase=/.test(location.search)) return;       // en clase online no se distrae
  const cat = window.CATALOGO_CRIATURAS && window.CATALOGO_CRIATURAS[_comp.crit]; if(!cat) return;
  const marco = window.marcoCompanero(window.etapaCompanero(_comp.xp).nivel);
  const url = new URL('assets/mathverse/creatures/' + window.archivoCompanero(_comp.crit, window.etapaCompanero(_comp.xp).nivel, _comp.herMap[_comp.crit]), import.meta.url).href;
  const anc = _chips.map(c => c.host).find(h => { if(!h || !h.offsetParent || !h.querySelector('.mv-av img')) return false; const r = h.getBoundingClientRect(); return r.width > 0 && getComputedStyle(h).visibility !== 'hidden'; });
  if(anc){      // hay una mascota en pantalla: la frase sale como globo junto a ella
    const r = anc.getBoundingClientRect(), g = document.createElement('div');
    g.style.cssText = `position:fixed; z-index:99990; max-width:min(78vw,300px); pointer-events:none; opacity:0; transform:translateY(-6px); transition:opacity .25s, transform .25s; background:#fff; color:#2a1566; font:800 ${grande ? 14.5 : 13}px 'Baloo 2', system-ui, sans-serif; padding:7px 12px; border-radius:14px; box-shadow:0 6px 16px rgba(0,0,0,.4); line-height:1.25; text-align:center;`;
    g.innerHTML = texto; document.body.appendChild(g);
    const w = g.offsetWidth; g.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'; g.style.top = Math.min(innerHeight - g.offsetHeight - 8, r.bottom + 2) + 'px';
    requestAnimationFrame(() => { g.style.opacity = '1'; g.style.transform = 'none'; });
    setTimeout(() => { g.style.opacity = '0'; setTimeout(() => g.remove(), 300); }, grande ? 3400 : 2600);
    return;
  }
  const el = document.createElement('div');
  el.style.cssText = `position:fixed; top:62px; right:8px; z-index:99990; display:flex; align-items:center; gap:8px; pointer-events:none; opacity:0; transform:translateY(-6px); transition:opacity .25s, transform .25s; max-width:78vw;`;
  el.innerHTML = `<div style="background:#fff; color:#2a1566; font:800 ${grande ? 14 : 12.5}px 'Baloo 2', system-ui, sans-serif; padding:6px 11px; border-radius:14px 14px 4px 14px; box-shadow:0 6px 16px rgba(0,0,0,.35); line-height:1.2;">${texto}</div>
    <img src="${url}" alt="" style="width:${grande ? 58 : 46}px; height:${grande ? 58 : 46}px; object-fit:contain; border-radius:50%; background:rgba(30,17,71,.92); padding:3px; flex:none; ${marco}">`;
  document.body.appendChild(el);
  requestAnimationFrame(() => { el.style.opacity = '1'; el.style.transform = 'none'; });
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, grande ? 3200 : 2300);
}
async function _sumarXpCompanero(id, delta){
  _dbg(`acierto +${delta} (id=${id})`);
  await _cargarCompanero(id);
  if(!_comp.cargado){ await new Promise(res => setTimeout(res, 1500)); await _cargarCompanero(id); }   // un reintento si la primera lectura no llegó completa
  if(!_comp.cargado){ _dbg('no se pudo leer el perfil: este acierto no suma XP'); return; }
  if(!_comp.crit){ _dbg('SIN criatura equipada: no se suma'); return; }
  const hoyKey = _fechaLocal();
  if(_comp.fecha !== hoyKey){ _comp.fecha = hoyKey; _comp.hoy = 0; _comp.avisoTope = false; }   // pasó la medianoche con la página abierta
  const margen = Math.max(0, TOPE_XP_DIARIO - _comp.hoy);
  _dbg(`margen del dia=${margen}`);
  if(margen <= 0){
    if(!_comp.avisoTope){ _comp.avisoTope = true; const c = window.CATALOGO_CRIATURAS[_comp.crit]; _mostrarCompanero(`${c.nombre} ya está lleno de energía por hoy. ¡Vuelve mañana!`, true); }
    return;
  }
  delta = Math.min(delta, margen);                       // el último ejercicio del día puede sumar solo una parte
  if(!_chips.length) _mostrarToastXp(delta);
  const antes = window.etapaCompanero(_comp.xp);
  _comp.xp += delta; _comp.hoy += delta; _comp.aciertos++;
  const despues = window.etapaCompanero(_comp.xp), cat = window.CATALOGO_CRIATURAS[_comp.crit];
  _refrescarChips(delta, despues.nivel > antes.nivel);          // la barra y el "+N XP" suben YA; el guardado sigue por detrás
  try{ _dbg('guardando +' + delta + ' ...'); const t0 = Date.now(); await setDoc(doc(db, 'alumnosRobot', id), { companeroXpV2: { [_comp.crit]: increment(delta) }, xpDiario: { [hoyKey]: increment(delta) } }, { merge:true }); _dbg('guardado OK (' + (Date.now() - t0) + ' ms)'); }
  catch(err){ console.error('No se pudo guardar la experiencia del compañero:', err); _dbg('ERROR guardando: ' + (err && err.code) + ' ' + (err && err.message)); }
  if(despues.nivel > antes.nivel) _mostrarCompanero(`🎉 ¡${cat.nombre} ahora es ${despues.titulo}!<br>${FRASES_EVOLUCION[_comp.crit] || ''}`, true);
  // sin frases en cada acierto: la mascota solo salta y suma XP; el texto queda para subidas de nivel y el tope diario
}
/* ------------------------------------------------------------
   PESO DE XP POR RECURSO
   Cada ejercicio acertado suma XP según lo que DEMANDA resolverlo
   (no según el alumno): 1 punto ≈ 15 segundos de trabajo esperado,
   con mínimo 1. Un clic = 1; escribir varios pasos = 5 a 12.
   Un recurso puede pasar su propio peso como 5.º argumento de
   reportarProgresoPractica (así lo hacen Cazador y Geometría);
   si no lo pasa, se usa esta tabla; si no está en la tabla, vale 1.
   ------------------------------------------------------------ */
const PESO_XP = {
  'azar': 5,                      // contar casos / probabilidad, ~40 s
  'tablas-multiplicar': 1,        // una respuesta numérica, ~5 s
  'balanza-ecuaciones': 2,        // arrastrar + comprobar, ~30 s
  'balanza-algebraica': 3,        // varios movimientos, ~45 s
  'detectives-del-movimiento': 2, // observar y elegir, ~30 s
  'patrones-en-accion': 2,        // observar y responder, ~30 s
  'funciones': 4,                 // completar tabla / regla, ~60 s
  'terminos-semejantes': 4,       // reducir escribiendo, ~60 s
  'numeros-40': 3,                // variante hasta 40; el recurso envía su peso por nivel
  'numeros': 5,                   // práctica completa de regiones, ~75 s
  'ecuaciones': 5,                // resolver en varios pasos, ~75 s
  'adicion': 5,                   // algoritmo columna a columna, ~75 s
  'inecuaciones': 6,              // varios pasos + sentido de la desigualdad, ~90 s
  'sustraccion': 6,               // algoritmo con canje, ~90 s
  'proporciones': 8,              // problema de varios pasos, ~2 min
  'division-algoritmo': 10,       // división larga escribiendo cada paso, ~2.5 min
  'multiplicacion-arabe': 10,     // cuadrícula completa, ~2.5 min
  'representacion-division': 12,  // tres estrategias completas, ~3 min
  'transformaciones-geometricas': 5, // por defecto; el recurso envía su peso por etapa
  'taller-fracciones': 3,         // por defecto; cada actividad envía su peso
  'sudoku': 30,                   // tablero completo, ~7 min
  'torres-de-hanoi': 5,           // por defecto; el recurso envía su peso por nivel (5 / 12 / 25)
  'mastermind': 4,                // por defecto; el recurso envía su peso por nivel (4 / 10 / 16)
  'nonogramas': 4,                // por defecto; el recurso envía su peso por tamaño (4 / 12 / 30)
  'los-24': 4,                    // por defecto; el recurso envía su peso por nivel (4 / 7 / 12)
  'taller-medidas-3d': 5,         // por defecto; el recurso envía su peso por actividad (4 / 6 / 6 / 5)
  'batalla-naval': 5,             // solo se gana contra otro alumno en línea (mesas)
  'conecta-4': 5,                 // por defecto; el recurso envía su peso al ganarle al bot (3 / 8) o a otro alumno (5)
  'ajedrez': 5,                   // por defecto; el recurso envía su peso por nivel (3 / 5 / 8) solo al ganarle al compu
  'nim': 3,                       // por defecto; el recurso envía su peso por nivel (3 / 5 / 8)
  'cazador-de-angulos': 3,        // por defecto; el recurso envía su peso por mundo
  'geometria-en-accion': 3,       // por defecto; el recurso envía su peso por módulo
  'promedios': 6,                 // una actividad (~2 min)
  'perimetro': 3,                 // por defecto; el recurso envía su peso por nivel (1 / 3 / 5)
  'creacion-de-teselados': 6,     // una actividad (~2 min)
  'volumen-de-prismas': 8,        // un ejercicio completo (base → fórmula → medir → área → altura → volumen), ~3 min
};
window.PESO_XP = PESO_XP;
{ /* cada ejercicio acertado en cualquier recurso suma experiencia al compañero */
  const _repOriginal = window.reportarProgresoPractica;
  window.reportarProgresoPractica = function(id, recurso, deltaCompletados, deltaSegundos, peso, opciones){
    const soloXp = !!(opciones && opciones.soloXp);   // solo suma XP: no cuenta como ejercicio nuevo (p. ej. 2048: una partida = un ejercicio)
    const r = _repOriginal(id, recurso, soloXp ? 0 : deltaCompletados, deltaSegundos);
    const p = (typeof peso === 'number' && peso > 0) ? peso : (PESO_XP[recurso] || 1);
    if(id && deltaCompletados > 0) _sumarXpCompanero(id, deltaCompletados * p);
    try{ if(!soloXp) _misProgreso(id, recurso, deltaCompletados, deltaSegundos); }catch(e){}
    try{ if(id && deltaCompletados > 0 && !soloXp) _insE.cola = _insE.cola.then(() => _insProgreso(id, recurso, deltaCompletados)).catch(e => console.warn('insignias', e)); }catch(e){}
    return r;
  };
}

/* ============================================================
   INSIGNIAS DE LOGRO  (catálogo y diseño en insignias.js)
   - Se guardan en alumnosRobot/{id}.insignias = { idInsignia: fechaEnMs }  (viajan con la cuenta, una vez ganadas no se pierden).
   - Los recursos solo llaman  window.mvInsignia('f512')  y listo. Constancia, misiones y práctica las calcula este archivo.
   - Si insignias.js no está, el resto del sitio sigue funcionando y solo se desactivan las insignias.
   ============================================================ */
let INS = null;
const _insListo = import('./insignias.js').then(m => { INS = m; }).catch(e => console.warn('insignias.js no disponible', e));
const _insE = { id:null, tengo:null, p:null, racha:null, cont:{}, totalEj:0, recursos:new Set(), cola:Promise.resolve() };
function _insIdActual(){ try{ const g = JSON.parse(sessionStorage.getItem('profehoracio_alumno_actual') || 'null'); return (g && g.id) || null; }catch(e){ return null; } }
async function _insCargar(id){
  if(_insE.id === id && _insE.p) return _insE.p;
  _insE.id = id; _insE.tengo = null;
  _insE.p = (async () => {
    await _insListo;
    const d = (await window.obtenerDatosAlumno(id)) || {};
    const pr = d.practica || {}; let tot = 0; const rs = new Set();
    Object.keys(pr).forEach(r => { let c = 0; Object.values(pr[r] || {}).forEach(m => { if(m && typeof m === 'object') c += m.completados || 0; }); if(c > 0) rs.add(r); tot += c; });
    /* Las insignias de total de ejercicios y de recursos distintos cuentan DESDE que se activaron (no hacia atrás):
       la primera vez se guarda cuántos ejercicios tenía la cuenta (insBase) y se cuenta lo que se sume después. */
    let base = d.insBase && typeof d.insBase.ej === 'number' ? d.insBase.ej : null;
    if(base === null){ base = tot; setDoc(doc(db, 'alumnosRobot', id), { insBase: { ej: base } }, { merge:true }).catch(e => console.warn('insBase', e)); }
    _insE.totalEj = Math.max(0, tot - base); _insE.recursos = new Set(Object.keys(d.insRec || {})); _insE.racha = d.racha || null; _insE.cont = Object.assign({}, d.insCont || {});
    _insE.tengo = Object.assign({}, d.insignias || {});
  })();
  try{ await _insE.p; } catch(e){ _insE.p = null; throw e; }
  return _insE.p;
}
async function _insOtorgar(id, ins, silenciosa){
  await _insCargar(id);
  const x = INS && INS.POR_ID[ins]; if(!x || !_insE.tengo || _insE.tengo[ins]) return false;
  const t = Date.now(); _insE.tengo[ins] = t;
  setDoc(doc(db, 'alumnosRobot', id), { insignias: { [ins]: t } }, { merge:true }).catch(e => console.warn('No se pudo guardar la insignia', e));
  if(!silenciosa){ try{ INS.avisoInsignia(x); }catch(e){} }
  return silenciosa ? x : true;
}
/* Las 3 insignias que el alumno elige lucir en su tarjeta de perfil: alumnosRobot/{id}.insigniasPerfil = ['id1','id2','id3'] */
window.mvGuardarInsigniasPerfil = function(ids){
  const id = _insIdActual(); if(!id) return;
  const lim = (Array.isArray(ids) ? ids : []).filter(x => typeof x === 'string').slice(0, 3);
  setDoc(doc(db, 'alumnosRobot', id), { insigniasPerfil: lim }, { merge:true }).catch(e => console.warn('insigniasPerfil', e));
};
window.mvInsignia = function(ins){
  const id = _insIdActual(); if(!id || !ins) return;
  _insE.cola = _insE.cola.then(() => _insOtorgar(id, ins)).catch(e => console.warn('insignias', e));
};
/* Igual que mvInsignia, pero sin aviso propio: devuelve la insignia (o false) para que quien llama la junte en UN solo aviso. */
function _mvInsigniaSilenciosa(ins){
  const id = _insIdActual(); if(!id || !ins) return Promise.resolve(false);
  const p = _insE.cola.then(() => _insOtorgar(id, ins, true)).catch(e => { console.warn('insignias', e); return false; });
  _insE.cola = p.then(() => {}, () => {});
  return p;
}
/* Cuenta "logros que se suman" (p. ej. 3 torres perfectas): window.mvInsigniaContar('han', 3, 'han-3') */
window.mvInsigniaContar = function(clave, meta, ins){
  const id = _insIdActual(); if(!id || !clave) return;
  _insE.cola = _insE.cola.then(async () => {
    await _insCargar(id);
    const n = (_insE.cont[clave] || 0) + 1; _insE.cont[clave] = n;
    setDoc(doc(db, 'alumnosRobot', id), { insCont: { [clave]: n } }, { merge:true }).catch(e => console.warn('insCont', e));
    if(n >= meta) await _insOtorgar(id, ins);
  }).catch(e => console.warn('insignias', e));
};
async function _insProgreso(id, recurso, dc){
  const primera = !(_insE.id === id && _insE.tengo);
  await _insCargar(id);
  if(!primera) _insE.totalEj += dc;      // la primera carga ya incluye este ejercicio (se lee del servidor tras guardar)
  if(!_insE.recursos.has(recurso)){ _insE.recursos.add(recurso); setDoc(doc(db, 'alumnosRobot', id), { insRec: { [recurso]: true } }, { merge:true }).catch(e => console.warn('insRec', e)); }
  for(const [n, k] of [[100, 'ej-100'], [500, 'ej-500'], [1000, 'ej-1000']]) if(_insE.totalEj >= n) await _insOtorgar(id, k);
  for(const [n, k] of [[5, 'rec-5'], [12, 'rec-12']]) if(_insE.recursos.size >= n) await _insOtorgar(id, k);
  const hoy = _fechaDeHoy(); let r = _insE.racha || {};
  if(r.ult !== hoy){
    const ayer = new Date(Date.parse(hoy + 'T12:00:00Z') - 864e5).toISOString().slice(0, 10);
    const n = (r.ult === ayer) ? (r.n || 0) + 1 : 1;
    r = { ult:hoy, n, max:Math.max(r.max || 0, n) }; _insE.racha = r;
    setDoc(doc(db, 'alumnosRobot', id), { racha: r }, { merge:true }).catch(e => console.warn('racha', e));
  }
  for(const [n, k] of [[3, 'racha-3'], [7, 'racha-7'], [14, 'racha-14']]) if((r.n || 0) >= n) await _insOtorgar(id, k);
}
window.mvRacha = () => (_insE.racha || null);

/* ============================================================
   MISIONES DIARIAS Y SEMANALES
   - Las misiones se eligen por fecha (iguales para todos los alumnos), no se guardan: solo se guarda el avance.
   - El avance sale de reportarProgresoPractica (ejercicios, recurso, segundos), así que ningún recurso necesita cambios.
   - Campo en alumnosRobot/{id}:  misiones: { "2026-11-17": {p:{...}, rs:{recurso:true}, c:{idMision:true}}, "S2026-11-16": {p:{...}, rs:{}, dias:{}, c:{}} }
   - Cada misión paga una sola vez (transacción), igual que el reto diario.
   ============================================================ */
/* misiones.js se carga aparte: si por algún motivo no está, el resto del sitio sigue funcionando y solo se desactivan las misiones */
let MIS = null;
import('./misiones.js').then(m => { MIS = m; }).catch(e => console.warn('misiones.js no disponible', e));
window.mvFechaHoy = () => _fechaDeHoy();
/* Si cobras monedas desde el panel de misiones dentro de un recurso, se ve la ganancia */
window.addEventListener('mv-monedas', ev => { try{ const d = ev.detail && ev.detail.delta; if(d > 0) _mostrarToastMonedas(d); }catch(e){} });
const _mis = { id:null, datos:null, cargando:null, cola:Promise.resolve() };
function _misPer(k){
  const d = _mis.datos || (_mis.datos = {});
  const p = d[k] || (d[k] = {});
  p.p = p.p || {}; p.rs = p.rs || {}; p.dias = p.dias || {}; p.c = p.c || {};
  return p;
}
async function _misCargar(id, forzar){
  if(!forzar && _mis.id === id && _mis.datos) return;
  if(!forzar && _mis.id === id && _mis.cargando) return _mis.cargando;
  _mis.id = id;
  const t = (async () => {
    await _horaServidorLista;
    const d = await window.obtenerDatosAlumno(id);
    _mis.datos = (d && d.misiones) ? JSON.parse(JSON.stringify(d.misiones)) : {};
  })();
  _mis.cargando = t; try{ await t; } finally{ if(_mis.cargando === t) _mis.cargando = null; }
}
function _misAviso(texto, premio, extra, sinCobrar, idAlumno){
  let caja = document.getElementById('mm-avisos');
  if(!caja){ caja = document.createElement('div'); caja.id = 'mm-avisos'; caja.style.cssText = 'position:fixed; top:12px; left:50%; transform:translateX(-50%); z-index:99999; display:flex; flex-direction:column; gap:6px; align-items:center; pointer-events:none; width:max-content; max-width:92vw;'; document.body.appendChild(caja); }
  caja.querySelectorAll('.mm-aviso').forEach(x => x.remove());     // nunca dos avisos a la vez: el nuevo reemplaza al anterior
  const a = document.createElement('div'); a.className = 'mm-aviso';
  a.style.cssText = 'background:linear-gradient(115deg,#7c3aed,#db2777 60%,#f97316); color:#fff; font:800 .92rem var(--font-display, system-ui, sans-serif); padding:10px 18px; border-radius:999px; box-shadow:inset 0 0 0 2px rgba(255,255,255,.7), 0 8px 26px rgba(190,24,93,.55), 0 0 24px rgba(251,113,133,.5); opacity:0; transform:translateY(-14px); transition:opacity .3s, transform .3s; text-align:center; line-height:1.3; pointer-events:auto; cursor:pointer;';
  a.innerHTML = `🎯 ${texto}${extra ? ' · ' + extra : ''} ${sinCobrar ? '' : `<strong style="background:#fde68a;color:#422006;border-radius:999px;padding:.15em .6em;margin-left:4px;white-space:nowrap">${premio ? '+' + premio + ' 🪙' : '¡Cóbrala aquí! 👆'}</strong>`}`;
  /* Al tocar el aviso se abre el panel de misiones ENCIMA del recurso (sin salir de él): se cobra, se cierra y sigues donde estabas. */
  a.onclick = () => { if(sinCobrar || !MIS || !idAlumno) return; a.remove(); MIS.abrirMisiones(idAlumno).catch(e => console.warn('misiones', e)); };
  caja.appendChild(a); requestAnimationFrame(() => { a.style.opacity = '1'; a.style.transform = 'none'; });
  setTimeout(() => { a.style.opacity = '0'; setTimeout(() => a.remove(), 300); }, 5200);
}
async function _misProcesar(id, recurso, dc, ds){
  await _misCargar(id);
  const hoy = _fechaDeHoy(), sem = MIS.semanaKey(hoy), eje = MIS.EJE_REC[recurso] || null;
  const listas = [[hoy, MIS.misDe(MIS.POOL_DIA, hoy), true], [sem, MIS.misDe(MIS.POOL_SEM, sem), false]];
  const antes = listas.map(([p, l]) => l.map(m => MIS.valor(m, _misPer(p), _mis.datos, p) >= m.meta));
  const activoAhora = (Date.now() - _ultimaActividad) <= 60000;
  const pd = _misPer(hoy), ps = _misPer(sem), payD = { p:{}, rs:{} }, payS = { p:{}, rs:{}, dias:{} };
  const sumar = (per, pay, k, v) => { per.p[k] = (per.p[k] || 0) + v; pay.p[k] = increment(v); };
  for(const [per, pay] of [[pd, payD], [ps, payS]]){
    if(ds > 0){ sumar(per, pay, 'seg', ds); if(activoAhora){ per.rs[recurso] = true; pay.rs[recurso] = true; } }   // jugar con actividad real también cuenta como practicar en ese recurso (p. ej. 2048 solo reporta ejercicios al lograr fichas altas)
    if(dc > 0){ sumar(per, pay, 'ej', dc); if(eje) sumar(per, pay, 'eje_' + eje, dc); per.rs[recurso] = true; pay.rs[recurso] = true; }
  }
  if(dc > 0 || ds > 0){ ps.dias[hoy] = true; payS.dias[hoy] = true; }   // cuenta cualquier práctica del día (ejercicios o tiempo)
  try{ await setDoc(doc(db, 'alumnosRobot', id), { misiones: { [hoy]: payD, [sem]: payS } }, { merge:true }); }
  catch(err){ console.error('No se pudo guardar el avance de misiones:', err); }
  /* Las monedas ya NO se pagan solas: el alumno las cobra tocando el premio en el panel de misiones del Inicio.
     Aquí solo se avisa cuando una misión queda lograda y se otorgan las insignias. */
  const nuevas = [], completas = [], insNuevas = [];
  for(const [i, [p, l, esDia]] of listas.entries()){
    const per = _misPer(p), ahora = l.map(m => MIS.valor(m, per, _mis.datos, p) >= m.meta);
    l.forEach((m, j) => { if(!antes[i][j] && ahora[j]) nuevas.push(m.t); });
    if(!antes[i].every(Boolean) && ahora.every(Boolean)) completas.push(esDia ? 'hoy' : 'la semana');
    try{
      const pedir = [];
      if(ahora.some(Boolean)) pedir.push('mis-1');
      if(ahora.every(Boolean)) pedir.push(esDia ? 'mis-dia' : 'mis-sem');
      for(const k of pedir){ const x = await _mvInsigniaSilenciosa(k); if(x && x.n) insNuevas.push(x.n); }
    }catch(e){}
  }
  /* UN solo aviso por práctica, aunque se cumplan varias misiones (o salga una insignia) a la vez. */
  if(nuevas.length || completas.length){
    const texto = completas.length ? '¡Las 3 misiones de ' + completas.join(' y de ') + '!'
      : (nuevas.length === 1 ? 'Misión cumplida: ' + nuevas[0] : '¡' + nuevas.length + ' misiones cumplidas!');
    _misAviso(texto, 0, insNuevas.length ? '🏅 ' + insNuevas.join(', ') : '', false, id);
  } else if(insNuevas.length){
    _misAviso('¡Nueva insignia!', 0, '🏅 ' + insNuevas.join(', '), true, id);
  }
}
function _misProgreso(id, recurso, dc, ds){
  if(!MIS || !id || !recurso || !(dc > 0 || ds > 0)) return;
  _mis.cola = _mis.cola.then(() => _misProcesar(id, recurso, dc || 0, ds || 0)).catch(e => console.warn('misiones', e));
}

window.estadoMisiones = async function(id){ await _misCargar(id, true); return MIS.estado(_mis.datos, _fechaDeHoy()); };
/* Mascota del alumno para el panel del profesor: se guarda en su fila al unirse a una clase online.
   Devuelve { id, nombre, archivo, nivel, titulo } o null (invitado / sin criatura equipada). */
window.mascotaParaClase = async function(){
  try{
    let alumno = null;
    try{ alumno = JSON.parse(sessionStorage.getItem('profehoracio_alumno_actual') || 'null'); }catch(e){}
    if(!alumno || !alumno.id) return null;
    const d = await window.obtenerDatosAlumno(alumno.id);
    const crit = d && d.companeroEquipado;
    const cat = crit && window.CATALOGO_CRIATURAS[crit];
    if(!cat) return null;
    const et = window.etapaCompanero((d.companeroXpV2 && d.companeroXpV2[crit]) || 0);
    return { id:crit, nombre:cat.nombre, archivo:window.archivoCompanero(crit, et.nivel, window.evoCompanero(d, crit)), nivel:et.nivel, titulo:et.titulo };
  } catch(e){ return null; }
};

window.CATALOGO_CRIATURAS = {
  chispo: { nombre:'Chispo', tipo:'⚡ Eléctrico', rareza:'Común', precio:650,
    archivo:'creature_chispo_common.png',
    archivoEvo:'creature_chispo_evo.png',
    archivoEvo2:'creature_chispo_evo2.png',
    descripcion:'Una bolita de estática que no puede quedarse quieta; sus chispas se le escapan cuando se emociona.' },
  gotin: { nombre:'Gotín', tipo:'💧 Agua', rareza:'Común', precio:650,
    archivo:'creature_gotin_common.png',
    archivoEvo:'creature_gotin_evo.png',
    archivoEvo2:'creature_gotin_evo2.png',
    descripcion:'Una gota con cresta que se aplana para deslizarse y se estira para asomarse a mirar.' },
  glacia: { nombre:'Glacia', tipo:'❄️ Hielo', rareza:'Común', precio:650,
    archivo:'creature_glacia_common.png',
    archivoEvo:'creature_glacia_evo.png',
    archivoEvo2:'creature_glacia_evo2.png',
    descripcion:'Una criatura de pelaje escarchado con cristales de hielo que tintinean cuando se emociona.' },
  geoto: { nombre:'Geoto', tipo:'🪨 Tierra', rareza:'Común', precio:650,
    archivo:'creature_geoto_common.png',
    archivoEvo:'creature_geoto_evo.png',
    archivoEvo2:'creature_geoto_evo2.png',
    descripcion:'Un pequeño reptil de roca con cristales de ámbar en el lomo; lento, pero nada lo mueve cuando se decide.' },
  lumis: { nombre:'Lumis', tipo:'✨ Luz', rareza:'Común', precio:650,
    archivo:'creature_lumis_common.png',
    archivoEvo:'creature_lumis_evo.png',
    archivoEvo2:'creature_lumis_evo2.png',
    descripcion:'Un cachorro dorado con halo que ilumina cualquier rincón oscuro y no sabe estar triste.' },
  ascuin: { nombre:'Ascuín', tipo:'🔥 Fuego', rareza:'Poco común', precio:1300,
    archivo:'creature_ascuin_common.png',
    archivoEvo:'creature_ascuin_evo.png',
    archivoEvo2:'creature_ascuin_evo2.png',
    descripcion:'Vive dentro de una piedra pulida y tibia; su brillo sube y baja como una respiración lenta.' },
  umbry: { nombre:'Umbry', tipo:'👻 Sombra', rareza:'Poco común', precio:1300,
    archivo:'creature_umbry_common.png',
    archivoEvo:'creature_umbry_evo.png',
    archivoEvo2:'creature_umbry_evo2.png',
    descripcion:'Solo se anima del todo con poca luz; le encantan los juegos de esconderse.' },
  ferrox: { nombre:'Ferrox', tipo:'⚙️ Metal', rareza:'Poco común', precio:1300,
    archivo:'creature_ferrox_common.png',
    archivoEvo:'creature_ferrox_evo.png',
    archivoEvo2:'creature_ferrox_evo2.png',
    descripcion:'Un lobato blindado con corazón de brasa; protege a los suyos con sus placas de acero.' },
  brote: { nombre:'Brote', tipo:'🌿 Planta', rareza:'Rara', precio:2300,
    archivo:'creature_brote_common.png',
    archivoEvo:'creature_brote_evo.png',
    archivoEvo2:'creature_brote_evo2.png',
    descripcion:'Mitad semilla, mitad brote; paciente y sabio a pesar de su tamaño.' },
  alar: { nombre:'Alar', tipo:'🐉 Dragón', rareza:'Épica', precio:4600,
    archivo:'creature_alar_common.png',
    archivoEvo:'creature_alar_evo.png',
    archivoEvo2:'creature_alar_evo2.png',
    descripcion:'Un dragoncito de runas y viento que todavía no controla bien sus alas -- se tropieza en los despegues.' },
  mystra: { nombre:'Mystra', tipo:'🔮 Magia', rareza:'Épica', precio:4600,
    archivo:'creature_mystra_common.png',
    archivoEvo:'creature_mystra_evo.png',
    archivoEvo2:'creature_mystra_evo2.png',
    descripcion:'Una gatita hechicera que practica sus hechizos con una varita de estrella... y a veces le salen al revés.' },
  /* Legendaria exclusiva: NO se compra con monedas sino con diamantes (moneda:'diamantes'). Sus imágenes tienen nombres no adivinables y la tienda solo muestra una silueta aparte (silueta) hasta que se compra. */
  cosmira: { nombre:'Cosmira', tipo:'🌌 Cosmos', rareza:'Legendaria', precio:100, moneda:'diamantes',
    archivo:'c_3312fae065a805e0.png',
    archivoEvo:'c_e469ef1b61e1b9da.png',
    archivoEvo2:'c_75a0f6b1a8b47a34.png',
    silueta:'s_1f07f21c08a27c3d.png',
    descripcion:'Una zorrita cometa que viaja entre galaxias; cada estrella de su cola es un problema que ya resolvió.' },
};

/**
 * Compra una criatura para el alumno. Usa una transacción para que
 * dos compras casi simultáneas (dos pestañas) nunca dejen el saldo
 * en negativo ni compren la misma criatura dos veces.
 * Devuelve { ok, error } o { ok:true, saldoRestante }.
 */

/* ------------------------------------------------------------
   CÓDIGO DE COMPRAS (candado para gastar monedas)
   El alumno crea un código de 4 números la primera vez que quiere comprar; después se le pide en cada compra.
   Se guarda codificado (SHA-256 con su usuario) en pinGasto. Tras 5 errores seguidos se bloquea 5 minutos.
   El profesor puede borrarlo desde el Panel si el alumno lo olvida.
   ------------------------------------------------------------ */
const PIN_MAX_FALLOS = 5, PIN_BLOQUEO_MS = 5 * 60 * 1000;
async function _hashPin(id, pin){
  const b = new TextEncoder().encode('profehoracio:' + id + ':' + pin);
  const d = await crypto.subtle.digest('SHA-256', b);
  return Array.from(new Uint8Array(d)).map(x => x.toString(16).padStart(2, '0')).join('');
}
function _dialogoPin(titulo, texto, etiquetas, textoOk){
  return new Promise((resolve) => {
    const ov = _crearOverlayDialogo();
    const campo = (et, i) => `<label style="display:block; margin:0 0 12px; color:#c9bdf0; font-weight:700; font-size:.82rem; text-align:center;">${et}
      <input type="password" inputmode="numeric" pattern="[0-9]*" maxlength="4" autocomplete="off" data-i="${i}" placeholder="••••" style="display:block; width:100%; margin-top:5px; padding:10px 8px; border:2px solid rgba(196,181,253,.65); border-radius:14px; background:rgba(255,255,255,.06); color:#fff; text-align:center; letter-spacing:.5em; font-size:1.5rem; font-weight:800; outline:none; box-sizing:border-box;"></label>`;
    ov.innerHTML = `<div style="background:#1a0f3d; border:1px solid rgba(255,255,255,.14); border-radius:22px; padding:22px; max-width:340px; width:100%; box-shadow:0 20px 50px rgba(0,0,0,.5); font-family:var(--font-display, system-ui, sans-serif); text-align:center;">
      <div style="font-size:1.6rem;">🔒</div>
      <h3 style="color:#fff; margin:4px 0 6px; font-size:1.15rem;">${titulo}</h3>
      <p style="color:#d9d0f7; font-size:.85rem; line-height:1.4; margin:0 0 14px;">${texto}</p>
      ${etiquetas.map(campo).join('')}
      <div id="mvPinErr" style="min-height:1.2em; color:#fda4af; font-weight:800; font-size:.82rem; margin-bottom:10px;"></div>
      <div style="display:flex; gap:10px; justify-content:center;">
        <button id="mvPinCancelar" type="button" style="padding:9px 16px; border-radius:999px; border:1px solid rgba(255,255,255,.25); background:transparent; color:#fff; font-weight:700; font-size:.85rem; cursor:pointer;">Cancelar</button>
        <button id="mvPinOk" type="button" style="padding:9px 20px; border-radius:999px; border:none; background:#fbbf24; color:#1a0f3d; font-weight:800; font-size:.85rem; cursor:pointer;">${textoOk}</button>
      </div></div>`;
    document.body.appendChild(ov);
    const inputs = Array.from(ov.querySelectorAll('input')), err = ov.querySelector('#mvPinErr');
    const cerrar = (v) => { ov.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
    const aceptar = () => {
      const vals = inputs.map(i => i.value.trim());
      if(vals.some(v => !/^\d{4}$/.test(v))){ err.textContent = 'Deben ser exactamente 4 números.'; return; }
      if(vals.length === 2 && vals[0] !== vals[1]){ err.textContent = 'Los dos códigos no son iguales.'; return; }
      if(vals.length === 3 && vals[1] !== vals[2]){ err.textContent = 'El código nuevo no coincide al repetirlo.'; return; }
      cerrar(vals);
    };
    const onKey = (e) => { if(e.key === 'Escape') cerrar(null); if(e.key === 'Enter') aceptar(); };
    document.addEventListener('keydown', onKey);
    inputs.forEach(i => i.addEventListener('input', () => { i.value = i.value.replace(/\D/g, '').slice(0, 4); err.textContent = ''; }));
    ov.querySelector('#mvPinCancelar').onclick = () => cerrar(null);
    ov.querySelector('#mvPinOk').onclick = aceptar;
    setTimeout(() => inputs[0] && inputs[0].focus(), 50);
  });
}
/* Dentro de una transacción: revisa el código. Devuelve null si está bien, o { ok:false, error } si no. */
function _verificarCodigoTx(tx, ref, datos, hash){
  if(!datos.pinGasto) return { ok:false, error:'Primero crea tu código de compras.' };
  const ahora = Date.now();
  if((datos.pinBloqueoHasta || 0) > ahora) return { ok:false, error:`Demasiados intentos. Espera ${Math.ceil((datos.pinBloqueoHasta - ahora) / 60000)} minuto(s) para volver a intentarlo.` };
  if(hash !== datos.pinGasto){
    const f = (datos.pinFallos || 0) + 1, bloquea = f >= PIN_MAX_FALLOS;
    tx.set(ref, bloquea ? { pinFallos: 0, pinBloqueoHasta: ahora + PIN_BLOQUEO_MS } : { pinFallos: f }, { merge:true });
    return { ok:false, error: bloquea ? 'Código incorrecto. Por seguridad, espera 5 minutos para volver a intentarlo.' : `Código incorrecto. Te quedan ${PIN_MAX_FALLOS - f} intento(s).` };
  }
  if(datos.pinFallos) tx.set(ref, { pinFallos: 0 }, { merge:true });
  return null;
}
/* Pide el código antes de gastar. Si la cuenta aún no tiene, lo hace crear. Devuelve { ok:true, hash } o { ok:false }. */
window.pedirCodigoGasto = async function(id){
  if(!id) return { ok:false };
  const d = await window.obtenerDatosAlumno(id);
  if(!d){ await window.alertarPersonalizado('No se pudo conectar. Revisa tu internet e inténtalo de nuevo.'); return { ok:false }; }
  const ahora = Date.now();
  if((d.pinBloqueoHasta || 0) > ahora){ await window.alertarPersonalizado(`Demasiados intentos. Espera ${Math.ceil((d.pinBloqueoHasta - ahora) / 60000)} minuto(s) para volver a intentarlo.`); return { ok:false }; }
  if(!d.pinGasto){
    const v = await _dialogoPin('Crea tu código de compras', 'Son 4 números. Te lo pediremos cada vez que gastes monedas, así nadie más puede gastarlas. ¡No se lo cuentes a nadie!', ['Elige 4 números', 'Repítelos'], 'Guardar');
    if(!v) return { ok:false };
    const hash = await _hashPin(id, v[0]);
    try{
      const ref = doc(db, 'alumnosRobot', id);
      let yaExiste = false;
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref), dat = s.exists() ? s.data() : {};
        if(dat.pinGasto){ yaExiste = true; return; }
        tx.set(ref, { pinGasto: hash, pinCreado: serverTimestamp(), pinFallos: 0, pinBloqueoHasta: 0 }, { merge:true });
      });
      if(yaExiste){ await window.alertarPersonalizado('Esta cuenta ya tenía un código. Inténtalo otra vez para ingresarlo.'); return { ok:false }; }
    } catch(err){ console.error(err); await window.alertarPersonalizado('No se pudo guardar el código. Inténtalo de nuevo.'); return { ok:false }; }
    await window.alertarPersonalizado('✅ Código guardado. Recuérdalo: lo necesitarás cada vez que compres.');
    return { ok:true, hash };
  }
  const v = await _dialogoPin('Código de compras', 'Escribe tu código de 4 números para confirmar esta compra.', ['Tu código'], 'Confirmar');
  if(!v) return { ok:false };
  return { ok:true, hash: await _hashPin(id, v[0]) };
};
/* Cambiar el código (pide el actual). Si la cuenta aún no tiene, lo crea. */
window.cambiarCodigoGasto = async function(id){
  if(!id) return false;
  const d = await window.obtenerDatosAlumno(id);
  if(!d){ await window.alertarPersonalizado('No se pudo conectar. Revisa tu internet e inténtalo de nuevo.'); return false; }
  if(!d.pinGasto){ const r = await window.pedirCodigoGasto(id); return !!(r && r.ok); }
  const v = await _dialogoPin('Cambiar mi código', 'Escribe tu código actual y luego el nuevo (4 números).', ['Código actual', 'Código nuevo', 'Repite el nuevo'], 'Cambiar');
  if(!v) return false;
  const [hOld, hNew] = [await _hashPin(id, v[0]), await _hashPin(id, v[1])];
  try{
    const ref = doc(db, 'alumnosRobot', id);
    let res = { ok:false, error:'No se pudo cambiar el código.' };
    await runTransaction(db, async (tx) => {
      const s = await tx.get(ref), dat = s.exists() ? s.data() : {};
      const mal = _verificarCodigoTx(tx, ref, dat, hOld);
      if(mal){ res = mal; return; }
      tx.set(ref, { pinGasto: hNew, pinCreado: serverTimestamp() }, { merge:true });
      res = { ok:true };
    });
    await window.alertarPersonalizado(res.ok ? '✅ Código cambiado.' : res.error);
    return res.ok;
  } catch(err){ console.error(err); await window.alertarPersonalizado('Error de conexión. Intenta de nuevo.'); return false; }
};

window.comprarCriatura = async function(id, criaturaId, codigoHash){
  if(!id) return { ok:false, error:'Sin sesión activa.' };
  const criatura = window.CATALOGO_CRIATURAS[criaturaId];
  if(!criatura) return { ok:false, error:'Esa criatura no existe.' };
  try{
    const ref = doc(db, 'alumnosRobot', id);
    let resultado = { ok:false, error:'No se pudo completar la compra.' };
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const datos = snap.exists() ? snap.data() : {};
      const malCodigo = _verificarCodigoTx(tx, ref, datos, codigoHash);
      if(malCodigo){ resultado = malCodigo; return; }
      if(datos.criaturas && datos.criaturas[criaturaId]){
        resultado = { ok:false, error:'Ya tienes esta criatura.' };
        return;
      }
      const conDiamantes = criatura.moneda === 'diamantes';
      const saldo = conDiamantes ? (datos.diamantes || 0) : (datos.monedas || 0);
      if(saldo < criatura.precio){
        resultado = { ok:false, error: conDiamantes ? 'No te alcanzan los diamantes todavía.' : 'No te alcanzan las monedas todavía.' };
        return;
      }
      tx.set(ref, {
        [conDiamantes ? 'diamantes' : 'monedas']: increment(-criatura.precio),
        criaturas: { [criaturaId]: serverTimestamp() }
      }, { merge:true });
      resultado = { ok:true, saldoRestante: saldo - criatura.precio, moneda: conDiamantes ? 'diamantes' : 'monedas' };
    });
    if(resultado.ok && criaturaId === 'cosmira'){ try{ window.mvInsignia('cosmira'); }catch(e){} }
    return resultado;
  } catch(err){
    console.error('No se pudo comprar la criatura:', err);
    return { ok:false, error:'Error de conexión. Intenta de nuevo.' };
  }
};

/* ------------------------------------------------------------
   FICHAS DEL CASINO: la bolsa de fichas (máx. 100) se repone con monedas, 10 🪙 por ficha (100 fichas = 1.000 🪙).
   Solo se puede comprar lo que falta para llegar a 100: con 73 fichas se pueden comprar 27 (270 🪙).
   La bolsa vive en alumnosRobot/{id}.fichasCasino.
   ------------------------------------------------------------ */
window.CASINO_FICHAS = { tope:100, precioFicha:10 };
window.comprarFichasCasino = async function(id, codigoHash){
  if(!id) return { ok:false, error:'Sin sesión activa.' };
  const { tope, precioFicha } = window.CASINO_FICHAS;
  try{
    const ref = doc(db, 'alumnosRobot', id);
    let resultado = { ok:false, error:'No se pudo completar la compra.' };
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref), datos = snap.exists() ? snap.data() : {};
      const malCodigo = _verificarCodigoTx(tx, ref, datos, codigoHash);
      if(malCodigo){ resultado = malCodigo; return; }
      const actual = (typeof datos.fichasCasino === 'number') ? datos.fichasCasino : tope;
      const falta = tope - actual;
      if(falta <= 0){ resultado = { ok:false, error:'Ya tienes el máximo de fichas (' + tope + ').' }; return; }
      const precio = falta * precioFicha, saldo = datos.monedas || 0;
      if(saldo < precio){ resultado = { ok:false, error:'Te faltan monedas: ' + falta + ' fichas cuestan ' + precio + ' 🪙 y tienes ' + saldo + '.' }; return; }
      tx.set(ref, { monedas: increment(-precio), fichasCasino: tope }, { merge:true });
      resultado = { ok:true, compradas:falta, precio:precio, fichas:tope, saldoRestante: saldo - precio };
    });
    if(resultado.ok){ _monedasActuales = resultado.saldoRestante; try{ _actualizarPildoraMonedas(); }catch(e){} }
    return resultado;
  } catch(err){
    console.error('No se pudieron comprar las fichas:', err);
    return { ok:false, error:'Error de conexión. Intenta de nuevo.' };
  }
};

/* ------------------------------------------------------------
   CAMBIO DE MONEDAS POR DIAMANTES: 1 💎 = 1.000 🪙, máximo 5 💎 por semana
   (la semana parte el lunes, igual que las misiones semanales).
   El contador vive en la ficha del alumno: cambioDiamantes = { sem:'S2026-11-16', n:3 }.
   ------------------------------------------------------------ */
window.CAMBIO_DIAMANTE = { precio:1000, tope:5 };
function _lunesDe(fecha){
  const [y, m, d] = fecha.split('-').map(Number), dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  return 'S' + dt.toISOString().slice(0, 10);
}
window.cambioDiamantesRestante = function(datos){
  const c = (datos && datos.cambioDiamantes) || {}, sem = _lunesDe(_fechaDeHoy());
  return Math.max(0, window.CAMBIO_DIAMANTE.tope - (c.sem === sem ? (c.n || 0) : 0));
};
window.cambiarMonedasPorDiamantes = async function(id, cantidad, codigoHash){
  if(!id) return { ok:false, error:'Sin sesión activa.' };
  cantidad = Math.floor(Number(cantidad) || 0);
  if(cantidad < 1) return { ok:false, error:'Elige cuántos diamantes quieres.' };
  const { precio, tope } = window.CAMBIO_DIAMANTE, sem = _lunesDe(_fechaDeHoy());
  try{
    const ref = doc(db, 'alumnosRobot', id);
    let resultado = { ok:false, error:'No se pudo completar el cambio.' };
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const datos = snap.exists() ? snap.data() : {};
      const malCodigo = _verificarCodigoTx(tx, ref, datos, codigoHash);
      if(malCodigo){ resultado = malCodigo; return; }
      const usados = (datos.cambioDiamantes && datos.cambioDiamantes.sem === sem) ? (datos.cambioDiamantes.n || 0) : 0;
      if(usados + cantidad > tope){ resultado = { ok:false, error: usados >= tope ? 'Ya cambiaste el máximo de esta semana. ¡Vuelve el lunes!' : 'Esta semana solo puedes cambiar ' + (tope - usados) + ' 💎 más.' }; return; }
      const costo = precio * cantidad, monedas = datos.monedas || 0;
      if(monedas < costo){ resultado = { ok:false, error:'No te alcanzan las monedas todavía.' }; return; }
      tx.set(ref, { monedas: increment(-costo), diamantes: increment(cantidad), cambioDiamantes: { sem, n: usados + cantidad } }, { merge:true });
      resultado = { ok:true, monedas: monedas - costo, diamantes: (datos.diamantes || 0) + cantidad, cantidad, costo, sem, n: usados + cantidad };
    });
    return resultado;
  } catch(err){
    console.error('No se pudo cambiar monedas por diamantes:', err);
    return { ok:false, error:'Error de conexión. Intenta de nuevo.' };
  }
};

/**
 * Marca una criatura ya comprada como el compañero equipado
 * (el que se muestra en el perfil). No cobra nada -- equipar es
 * libre entre lo que ya se posee.
 */
window.equiparCompanero = async function(id, criaturaId){
  if(!id) return false;
  try{
    await setDoc(doc(db, 'alumnosRobot', id), {
      companeroEquipado: criaturaId
    }, { merge:true });
    _comp.cargado = false; _comp.cargando = null;
    return true;
  } catch(err){
    console.error('No se pudo equipar el compañero:', err);
    return false;
  }
};

/* ------------------------------------------------------------
   ROPA DEL ROBOT (Robot: Misión Código) -- compra y equipar.
   El catálogo y el dibujo viven en robot-skins.js (window.CATALOGO_SKINS_ROBOT);
   la página que llame a estas funciones debe cargar ese archivo.
   Campos en alumnosRobot/{id}:
     skinsRobot:         { idPrenda: fecha }       (lo que ya compró)
     skinRobotEquipado:  { gorro: id|null, camiseta: id|null }
   ------------------------------------------------------------ */
window.comprarSkinRobot = async function(id, skinId, codigoHash){
  if(!id) return { ok:false, error:'Sin sesión activa.' };
  const skin = (window.CATALOGO_SKINS_ROBOT || {})[skinId];
  if(!skin) return { ok:false, error:'Esa prenda no existe.' };
  try{
    const ref = doc(db, 'alumnosRobot', id);
    let resultado = { ok:false, error:'No se pudo completar la compra.' };
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      const datos = snap.exists() ? snap.data() : {};
      const malCodigo = _verificarCodigoTx(tx, ref, datos, codigoHash);
      if(malCodigo){ resultado = malCodigo; return; }
      if(datos.skinsRobot && datos.skinsRobot[skinId]){
        resultado = { ok:false, error:'Ya tienes esta prenda.' };
        return;
      }
      const saldo = datos.monedas || 0;
      if(saldo < skin.precio){
        resultado = { ok:false, error:'No te alcanzan las monedas todavía.' };
        return;
      }
      tx.set(ref, {
        monedas: increment(-skin.precio),
        skinsRobot: { [skinId]: serverTimestamp() }
      }, { merge:true });
      resultado = { ok:true, saldoRestante: saldo - skin.precio };
    });
    return resultado;
  } catch(err){
    console.error('No se pudo comprar la prenda:', err);
    return { ok:false, error:'Error de conexión. Intenta de nuevo.' };
  }
};

/** Pone (skinId) o quita (null) la prenda de un espacio ('gorro' | 'camiseta'). Es gratis. */
window.equiparSkinRobot = async function(id, slot, skinId){
  if(!id || !slot) return false;
  try{
    await setDoc(doc(db, 'alumnosRobot', id), {
      skinRobotEquipado: { [slot]: skinId || null }
    }, { merge:true });
    return true;
  } catch(err){
    console.error('No se pudo equipar la prenda:', err);
    return false;
  }
};

/* ------------------------------------------------------------
   DIÁLOGOS PROPIOS -- reemplazan confirm()/alert() del navegador
   (esos muestran "Una página insertada en... dice", feo y ajeno
   al sitio). Se usan igual, con await:
     const ok = await window.confirmarPersonalizado('¿Seguro?');
     await window.alertarPersonalizado('Listo.');
   ------------------------------------------------------------ */
function _crearOverlayDialogo(){
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed; inset:0; background:rgba(10,6,30,.72); z-index:999999; display:flex; align-items:center; justify-content:center; padding:20px;';
  return overlay;
}
function _tarjetaDialogo(mensaje, botonesHtml){
  return `
    <div style="background:#1a0f3d; border:1px solid rgba(255,255,255,.14); border-radius:18px; padding:22px; max-width:360px; width:100%; box-shadow:0 20px 50px rgba(0,0,0,.5); font-family:var(--font-display, system-ui, sans-serif);">
      <p style="color:#fff; font-size:.92rem; line-height:1.45; margin:0 0 18px;">${mensaje}</p>
      <div style="display:flex; gap:10px; justify-content:flex-end;">${botonesHtml}</div>
    </div>`;
}
window.confirmarPersonalizado = function(mensaje, opciones){
  opciones = opciones || {};
  const textoAceptar = opciones.textoAceptar || 'Sí, continuar';
  const textoCancelar = opciones.textoCancelar || 'Cancelar';
  const peligroso = !!opciones.peligroso;
  return new Promise((resolve) => {
    const overlay = _crearOverlayDialogo();
    overlay.innerHTML = _tarjetaDialogo(mensaje, `
      <button id="mvDlgCancelar" style="padding:9px 16px; border-radius:10px; border:1px solid rgba(255,255,255,.25); background:transparent; color:#fff; font-weight:700; font-size:.85rem; cursor:pointer;">${textoCancelar}</button>
      <button id="mvDlgAceptar" style="padding:9px 16px; border-radius:10px; border:none; background:${peligroso ? '#ef4444' : '#fbbf24'}; color:${peligroso ? '#fff' : '#1a0f3d'}; font-weight:800; font-size:.85rem; cursor:pointer;">${textoAceptar}</button>
    `);
    document.body.appendChild(overlay);
    const cerrar = (valor) => { overlay.remove(); document.removeEventListener('keydown', onEsc); resolve(valor); };
    const onEsc = (e) => { if(e.key === 'Escape') cerrar(false); };
    document.addEventListener('keydown', onEsc);
    overlay.addEventListener('click', (e) => { if(e.target === overlay) cerrar(false); });
    overlay.querySelector('#mvDlgCancelar').onclick = () => cerrar(false);
    overlay.querySelector('#mvDlgAceptar').onclick = () => cerrar(true);
  });
};
window.alertarPersonalizado = function(mensaje){
  return new Promise((resolve) => {
    const overlay = _crearOverlayDialogo();
    overlay.innerHTML = _tarjetaDialogo(mensaje, `
      <button id="mvDlgOk" style="padding:9px 18px; border-radius:10px; border:none; background:#fbbf24; color:#1a0f3d; font-weight:800; font-size:.85rem; cursor:pointer;">Entendido</button>
    `);
    document.body.appendChild(overlay);
    const cerrar = () => { overlay.remove(); document.removeEventListener('keydown', onEsc); resolve(); };
    const onEsc = (e) => { if(e.key === 'Escape') cerrar(); };
    document.addEventListener('keydown', onEsc);
    overlay.addEventListener('click', (e) => { if(e.target === overlay) cerrar(); });
    overlay.querySelector('#mvDlgOk').onclick = cerrar;
  });
};


/* ------------------------------------------------------------
   AVISO DE DERECHOS DE AUTOR (invisible en pantalla; no afecta el diseño)
   ------------------------------------------------------------ */
try{
  [['author','Profe Horacio'],['copyright','© 2026 Profe Horacio. Todos los derechos reservados.']].forEach(([n,v]) => {
    if(!document.querySelector(`meta[name="${n}"]`)){ const m = document.createElement('meta'); m.name = n; m.content = v; document.head.appendChild(m); }
  });
  console.log('%c© 2026 Profe Horacio · Todos los derechos reservados. Prohibida su copia o distribución sin autorización.', 'font-weight:bold');
}catch(e){}

/* ------------------------------------------------------------
   PASTILLA DEL COMPAÑERO (opt-in) -- una mascota siempre visible con su etapa y su barra de XP.
   Cada recurso la pide con UNA línea:  window.montarChipCompanero(elemento, { grande:false })
   Se actualiza sola con cada acierto (animación + "+N XP"). Sin sesión o sin criatura equipada,
   muestra una invitación a entrar / elegir compañero. Si el elemento no existe, no hace nada.
   ------------------------------------------------------------ */
const _chips = [];
(function(){
  if(document.getElementById('mv-chip-css')) return;
  const st = document.createElement('style'); st.id = 'mv-chip-css';
  st.textContent = `
.mv-chip{ position:relative; display:flex; align-items:center; gap:10px; padding:5px 14px 5px 5px; border-radius:999px; color:#fff; font-family:var(--font-display,'Baloo 2',system-ui,sans-serif); text-decoration:none; min-width:0; max-width:100%;
  background:linear-gradient(150deg, rgba(124,58,237,.55), rgba(44,20,104,.78)); box-shadow:inset 0 0 0 1px rgba(196,181,253,.5), 0 0 16px rgba(124,58,237,.45), 0 6px 14px rgba(0,0,0,.35); backdrop-filter:blur(4px); }
.mv-chip.grande{ padding:7px 20px 7px 7px; gap:14px; }
.mv-av{ flex:none; width:44px; height:44px; border-radius:50%; background:transparent; padding:0; display:grid; place-items:center; transition:transform .3s; }
.mv-chip.grande .mv-av{ width:66px; height:66px; }
.mv-av img{ width:100%; height:100%; object-fit:contain; border-radius:0; display:block; transform:scale(1.1); filter:drop-shadow(0 2px 3px rgba(0,0,0,.4)); }
.mv-info{ min-width:0; flex:1; display:flex; flex-direction:column; gap:3px; }
.mv-top{ display:flex; align-items:baseline; gap:6px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; font-weight:800; font-size:.86rem; line-height:1.1; }
.mv-chip.grande .mv-top{ font-size:1.05rem; }
.mv-et{ font-weight:700; font-size:.72rem; color:#ddd6fe; } .mv-chip.grande .mv-et{ font-size:.82rem; }
.mv-barra{ height:8px; border-radius:99px; background:rgba(0,0,0,.4); box-shadow:inset 0 0 0 1px rgba(255,255,255,.18); overflow:hidden; min-width:70px; }
.mv-chip.grande .mv-barra{ height:11px; }
.mv-barra i{ display:block; height:100%; width:0; border-radius:inherit; background:linear-gradient(90deg,#fbbf24,#f472b6,#a78bfa,#38bdf8); box-shadow:0 0 10px rgba(167,139,250,.9); transition:width .8s cubic-bezier(.2,.8,.2,1); }
.mv-xp{ font-weight:800; font-size:.68rem; color:#e9e2ff; line-height:1; white-space:nowrap; } .mv-chip.grande .mv-xp{ font-size:.78rem; }
.mv-chip.sube .mv-av{ animation:mv-salto .7s ease; } .mv-chip.sube .mv-barra i{ filter:brightness(1.5); }
@keyframes mv-salto{ 0%{ transform:scale(1); } 30%{ transform:scale(1.22) rotate(-6deg); } 60%{ transform:scale(.96) rotate(4deg); } 100%{ transform:scale(1); } }
.mv-pop{ position:absolute; left:26px; top:-4px; padding:3px 10px; border-radius:99px; font-weight:800; font-size:.82rem; color:#1a0f3d; background:linear-gradient(150deg,#fde68a,#fbbf24); box-shadow:0 0 14px rgba(251,191,36,.8); pointer-events:none; animation:mv-pop 1.5s ease-out forwards; z-index:5; white-space:nowrap; }
@keyframes mv-pop{ 0%{ opacity:0; transform:translateY(6px) scale(.8); } 15%{ opacity:1; transform:translateY(-4px) scale(1.08); } 100%{ opacity:0; transform:translateY(-30px) scale(1); } }
.mv-nom{ flex:none; padding:.08em .62em; border-radius:99px; font-size:.8em; color:#2a1608; background:linear-gradient(150deg,#fde68a,#fbbf24); box-shadow:0 0 10px rgba(251,191,36,.55); }
.mv-top{ align-items:center; }
.mv-et{ color:#fde68a; }
.mv-mon{ display:flex; align-items:center; gap:5px; font-weight:800; font-size:1.02rem; line-height:1; color:#fff; text-shadow:0 2px 6px rgba(0,0,0,.45); }
.mv-chip.grande .mv-mon{ font-size:1.3rem; }
.mv-coin{ width:1.2em; height:1.2em; flex:none; display:block; filter:drop-shadow(0 1px 3px rgba(0,0,0,.5)); }
.mv-xp{ color:#ddd6fe; font-size:.76rem; } .mv-chip.grande .mv-xp{ font-size:.9rem; }
.mv-chip.sin{ padding:7px 16px; font-size:.8rem; font-weight:800; } .mv-chip.sin small{ display:block; font-weight:700; color:#ddd6fe; font-size:.68rem; }
@keyframes mv-bien{ 0%{ transform:translateY(0) scale(1); } 30%{ transform:translateY(-12px) scale(1.12) rotate(-5deg); } 60%{ transform:translateY(0) scale(.96,1.04); } 100%{ transform:translateY(0) scale(1); } }
@keyframes mv-mal{ 0%,100%{ transform:translateX(0) rotate(0); } 20%{ transform:translateX(-5px) rotate(-6deg); } 45%{ transform:translateX(5px) rotate(5deg); } 70%{ transform:translateX(-3px) rotate(-3deg); } }
.mv-chip.r-bien .mv-av{ animation:mv-bien .6s ease !important; } .mv-chip.r-mal .mv-av{ animation:mv-mal .5s ease !important; filter:saturate(.7) brightness(.92); }
@media (prefers-reduced-motion:reduce){ .mv-chip.r-bien .mv-av, .mv-chip.r-mal .mv-av{ animation:none !important; } .mv-chip.sube .mv-av, .mv-pop{ animation:none !important; } .mv-barra i{ transition:none; } }`;
  document.head.appendChild(st);
})();
const MV_COIN_SVG = '<svg class="mv-coin" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10.2" fill="#fbbf24" stroke="#92400e" stroke-width="1.6"/><circle cx="12" cy="12" r="6.6" fill="#fde68a" stroke="#b45309" stroke-width="1.2"/><path d="M12 8.2v7.6M9.6 10.2c.5-.9 1.4-1.4 2.4-1.4 1.4 0 2.4.7 2.4 1.7s-1 1.5-2.4 1.8c-1.4.3-2.4.8-2.4 1.8s1 1.7 2.4 1.7c1 0 1.9-.5 2.4-1.4" fill="none" stroke="#92400e" stroke-width="1.3" stroke-linecap="round"/></svg>';
function _pintarChip(c){
  const cat = _comp.crit && window.CATALOGO_CRIATURAS && window.CATALOGO_CRIATURAS[_comp.crit];
  const base = (p) => new URL(p, import.meta.url).href;
  if(!c.alumnoId){
    c.host.innerHTML = `<a class="mv-chip sin ${c.grande ? 'grande' : ''}" href="${base('index.html')}" title="Entra con tu cuenta"><span>🔒 Invitado<small>Entra para ganar XP con tu mascota</small></span></a>`;
    return;
  }
  if(!_comp.cargado){ c.host.innerHTML = `<div class="mv-chip ${c.grande ? 'grande' : ''}"><div class="mv-av"></div><div class="mv-info"><div class="mv-top">Cargando…</div><div class="mv-barra"><i></i></div></div></div>`; return; }
  if(!cat){
    c.host.innerHTML = `<a class="mv-chip sin ${c.grande ? 'grande' : ''}" href="${base('mi-mathverse.html')}"><span>🥚 Sin compañero<small>Elige uno en Mi Mathverse</small></span></a>`;
    return;
  }
  const et = window.etapaCompanero(_comp.xp);
  const archivo = window.archivoCompanero(_comp.crit, et.nivel, _comp.herMap[_comp.crit]);
  const lleno = _comp.hoy >= TOPE_XP_DIARIO;
  const xpTxt = lleno ? '😴 Lleno de energía por hoy' : (et.hasta ? `${et.xp - et.desde} / ${et.hasta - et.desde} XP` : `${et.xp} XP · etapa máxima`);
  if(!c.pintado){
    c.host.innerHTML = `<a class="mv-chip ${c.grande ? 'grande' : ''} ${c.celebra ? 'celebra' : ''}" href="${base('mi-mathverse.html')}" title="Ver mi compañero"><div class="mv-av"><img alt=""></div><div class="mv-info"><div class="mv-top"><span class="mv-nom"></span><span class="mv-et"></span></div><div class="mv-mon"></div><div class="mv-xp"></div></div></a>`;
    c.pintado = true;
  }
  const chip = c.host.firstElementChild, av = chip.querySelector('.mv-av');
  av.style.cssText = window.marcoCompanero(et.nivel);
  const img = av.querySelector('img'); const url = base('assets/mathverse/creatures/' + archivo);
  if(img.getAttribute('src') !== url) img.src = url;
  chip.querySelector('.mv-nom').textContent = `Nv ${et.nivel}`;
  chip.querySelector('.mv-et').textContent = et.titulo;
  chip.querySelector('.mv-mon').innerHTML = `${MV_COIN_SVG}<b>${_monedasActuales}</b>`;
  chip.querySelector('.mv-xp').textContent = lleno ? xpTxt : `${et.xp}${et.hasta ? ' / ' + et.hasta : ''} XP`;
  const _pl = document.getElementById('monedasPill'); if(_pl) _pl.style.display = 'none';   // las monedas ya viven en la tarjeta
}
function _refrescarChips(delta, subio){
  _chips.forEach(c => {
    _pintarChip(c);
    const chip = c.host.firstElementChild; if(!chip || !delta) return;
    chip.classList.remove('sube'); void chip.offsetWidth; chip.classList.add('sube');
    const pop = document.createElement('span'); pop.className = 'mv-pop'; pop.textContent = `+${delta} XP${subio ? ' 🎉' : ''}`;
    chip.appendChild(pop); setTimeout(() => pop.remove(), 1600);
  });
}
/* Reacción breve de la mascota: 'bien' (salto) o 'mal' (se sacude). Cualquier recurso puede llamarla. */
window.reaccionCompanero = function(tipo){
  const cls = tipo === 'mal' ? 'r-mal' : 'r-bien';
  _chips.forEach(c => {
    const chip = c.host && c.host.firstElementChild; if(!chip || !chip.querySelector('.mv-av img')) return;
    chip.classList.remove('r-bien', 'r-mal'); void chip.offsetWidth; chip.classList.add(cls);
    clearTimeout(chip._rt); chip._rt = setTimeout(() => chip.classList.remove(cls), 700);
  });
  if(tipo === 'mal' && _comp.cargado && _comp.crit && Date.now() - (window._ultimoAnimo || 0) > 12000){
    window._ultimoAnimo = Date.now();
    const f = FRASES_ANIMO[_comp.crit]; if(f) _mostrarCompanero(f[Math.floor(Math.random() * f.length)], false);
  }
};
window.montarChipCompanero = function(host, opts){
  if(!host) return false;
  let alumno = null;
  try{ alumno = JSON.parse(sessionStorage.getItem('profehoracio_alumno_actual') || 'null'); }catch(e){}
  const c = { host, grande: !!(opts && opts.grande), celebra: !!(opts && opts.celebra), alumnoId: (alumno && alumno.id) || null, pintado:false };
  _chips.push(c);
  _pintarChip(c);
  if(c.alumnoId){
    (async () => {
      await _cargarCompanero(c.alumnoId);
      if(!_comp.cargado){ await new Promise(res => setTimeout(res, 2000)); await _cargarCompanero(c.alumnoId); }
      _chips.forEach(_pintarChip);
    })();
  }
  return true;
};

/* Botón "Atrás" de los recursos: vuelve a la página desde la que se llegó (el eje); si se entró directo, a la lista de ejes */
window.mvIrAtras = function(){
  try{
    const ref = document.referrer ? new URL(document.referrer) : null;
    if(ref && ref.origin === location.origin && ref.pathname !== location.pathname && history.length > 1){ history.back(); return; }
  }catch(e){}
  location.href = window.mvUrlEje();
};

/* Ejes del sitio: "volver" lleva al eje del recurso (sus recursos), no a la lista de ejes */
window.mvUrlEje = function(){
  const EJE = {
    numeros:['adicion','sustraccion','multiplicacion-arabe','tablas-multiplicar','division-algoritmo','representacion-division','numeros','numeros-40','taller-fracciones','batalla-enteros','promedios'],
    algebra:['patrones-en-accion','terminos-semejantes','multiplicacion-polinomios','ecuaciones','inecuaciones','funciones','proporciones'],
    geometria:['coordenadas','transformaciones-geometricas','detectives-del-movimiento','geometria-en-accion','taller-medidas-3d','volumen-de-prismas','creacion-de-teselados','cazador-de-angulos','perimetro'],
    logica:['sudoku','tangram','robot-mision-codigo','torres-de-hanoi','nim','mastermind','nonogramas','los-24','caza-numeros','2048','memoria-de-luces','buscaminas','casino-de-probabilidades','ajedrez','conecta-4','batalla-naval','threes'],
    datos:['azar']
  };
  try{
    const partes = location.pathname.split('/').filter(Boolean);
    for(let i = partes.length - 1; i >= 0; i--){
      const carpeta = partes[i].replace(/\.html$/, '');
      for(const e in EJE){ if(EJE[e].indexOf(carpeta) >= 0) return '../index.html#eje-' + e; }
    }
  }catch(err){}
  return '../index.html#recursos';
};
document.addEventListener('click', function(ev){
  const a = ev.target && ev.target.closest ? ev.target.closest('a[href$="index.html#recursos"]') : null;
  if(!a || ev.defaultPrevented || ev.button || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
  const u = window.mvUrlEje();
  if(u.indexOf('#eje-') < 0) return;
  ev.preventDefault(); location.href = u;
}, true);

setTimeout(() => _dbg('core versión 2nov (volver al eje)'), 600);


/* ============================================================
   RELOJ DE CLASE ONLINE
   Si el profesor fijó un tiempo en la sesión (campo tiempoActividadMin),
   el alumno ve una cuenta regresiva y, al terminar, la pantalla se
   bloquea. El reloj parte cuando el profesor lo inicia (inicioReloj).
   Sin tiempo fijado no cambia nada. Funciona en todos los recursos
   porque vive aquí, en el núcleo compartido; el Contrarreloj de cada
   recurso no se toca.
   ============================================================ */
let _reloj = null;
function _quienReloj(R){
  let quien = R.nombre;
  if(!quien){ try{ const g = JSON.parse(sessionStorage.getItem(CLAVE_SESION_COMPARTIDA) || 'null'); if(g && (g.id || g.nombre)) quien = g.id || g.nombre; }catch(e){} }
  if(!quien){ try{ quien = new URLSearchParams(location.search).get('invitado'); }catch(e){} }
  return quien || 'anon';
}
function iniIndividual(R){
  const clave = 'mvReloj|' + R.codigo + '|' + _quienReloj(R);
  let v = 0;
  try{ v = +localStorage.getItem(clave) || 0; }catch(e){}
  if(!v) v = R.memIni || 0;
  if(!v){ v = Date.now(); try{ localStorage.setItem(clave, String(v)); }catch(e){} }
  R.memIni = v;
  return v;
}
/* "Intentar de nuevo": el alumno parte su propio tiempo desde cero y entra a un intento nuevo (con aciertos en 0) */
function _reintentarReloj(R){
  try{ localStorage.setItem('mvRelojReintento|' + R.codigo + '|' + _quienReloj(R), String(Date.now())); }catch(e){}
  const u = new URL(location.href);
  u.searchParams.set('codigoClase', R.codigo);
  if(!u.searchParams.get('invitado')){
    const nom = R.nombre || '';
    if(nom.indexOf('Invitado: ') >= 0) u.searchParams.set('invitado', nom.split('Invitado: ').pop());
  }
  location.href = u.href;
}
function _inicioPropioReintento(R){
  try{ return +localStorage.getItem('mvRelojReintento|' + R.codigo + '|' + _quienReloj(R)) || 0; }catch(e){ return 0; }
}
function iniciarRelojClase(codigo, nombre){
  codigo = String(codigo || '').trim().toUpperCase();
  if(!codigo || (_reloj && _reloj.codigo === codigo)) return;
  if(_reloj){ try{ _reloj.unsub(); }catch(e){} clearInterval(_reloj.iv); }
  const R = _reloj = { codigo, nombre:nombre || null, datos:null, unsub:()=>{}, iv:null, pill:null, over:null, bloqueado:false };
  const quitar = () => {
    if(R.pill){ R.pill.remove(); R.pill = null; }
    if(R.over){ R.over.remove(); R.over = null; }
    R.bloqueado = false;
  };
  const pildora = (txt, urgente) => {
    if(!R.pill){
      const p = document.createElement('div');
      p.setAttribute('aria-live', 'off');
      p.style.cssText = 'position:fixed;left:50%;bottom:10px;transform:translateX(-50%);z-index:99995;pointer-events:none;padding:7px 16px;border-radius:999px;font:800 .95rem "Baloo 2","Nunito",system-ui,sans-serif;color:#fff;background:rgba(42,20,102,.92);box-shadow:inset 0 0 0 2px rgba(196,181,253,.55),0 8px 22px rgba(0,0,0,.4);letter-spacing:.02em;';
      document.body.appendChild(p); R.pill = p;
    }
    R.pill.textContent = txt;
    R.pill.style.background = urgente ? 'rgba(190,24,93,.95)' : 'rgba(42,20,102,.92)';
  };
  const bloquear = () => {
    if(R.over) return;
    R.bloqueado = true;
    if(R.pill){ R.pill.remove(); R.pill = null; }
    const o = document.createElement('div');
    o.setAttribute('role', 'alertdialog'); o.setAttribute('aria-label', 'Se acabó el tiempo');
    o.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:24px;text-align:center;background:radial-gradient(circle at 50% 35%,#3b1d82,#150a38 70%);color:#fff;font-family:"Baloo 2","Nunito",system-ui,sans-serif;';
    if(!document.querySelector('link[href*="mathverse-ui.css"]')){ const lk = document.createElement('link'); lk.rel = 'stylesheet'; lk.href = new URL('mathverse-ui.css', import.meta.url).href; document.head.appendChild(lk); }
    o.innerHTML = '<div><div style="font-size:4.2rem;line-height:1">\u23F0</div><h2 style="margin:12px 0 6px;font-size:clamp(1.6rem,6vw,2.6rem)">\u00A1Se acab\u00F3 el tiempo!</h2><p style="margin:0 0 18px;font-size:clamp(1rem,3.6vw,1.3rem);opacity:.85;font-weight:700">Buen trabajo. \u00BFQu\u00E9 quieres hacer ahora?</p>'
      + '<button type="button" class="btn-orbita v-verde" data-a="otra" style="margin:6px"><span class="bola">\uD83D\uDD04</span>Intentar de nuevo</button>'
      + '<button type="button" class="btn-orbita sutil" data-a="inicio" style="margin:6px"><span class="bola">\uD83C\uDFE0</span>Volver al inicio</button></div>';
    o.querySelector('[data-a="otra"]').onclick = () => _reintentarReloj(R);
    o.querySelector('[data-a="inicio"]').onclick = () => { location.href = new URL('index.html', import.meta.url).href; };
    document.body.appendChild(o); R.over = o;
    try{ document.activeElement && document.activeElement.blur(); }catch(e){}
  };
  const render = () => {
    const d = R.datos, min = d ? Number(d.tiempoActividadMin) || 0 : 0;
    if(!d || min <= 0){ quitar(); return; }
    let ini = d.inicioReloj && typeof d.inicioReloj.toMillis === 'function' ? d.inicioReloj.toMillis() : null;
    if(d.relojModo === 'individual'){          // tarea: cada alumno parte su propio tiempo al entrar
      ini = iniIndividual(R);
    }
    if(ini){ const rp = _inicioPropioReintento(R); if(rp > ini) ini = rp; }
    if(!ini){ if(R.over){ R.over.remove(); R.over = null; R.bloqueado = false; } pildora('\u23F3 ' + min + ' min \u00B7 espera la se\u00F1al del profesor', false); return; }
    const rest = Math.ceil((ini + min * 60000 - Date.now()) / 1000);
    if(rest > 0){
      if(R.over){ R.over.remove(); R.over = null; R.bloqueado = false; }      // el profesor sum\u00F3 tiempo
      pildora('\u23F1 ' + Math.floor(rest / 60) + ':' + String(rest % 60).padStart(2, '0'), rest <= 60);
    } else bloquear();
  };
  window.addEventListener('keydown', e => { if(R.bloqueado && !(R.over && R.over.contains(e.target))){ e.stopImmediatePropagation(); e.preventDefault(); } }, true);
  (async () => {
    try{
      await signInAnonymously(auth);
      R.unsub = onSnapshot(doc(db, 'sessions', codigo), snap => { R.datos = snap.exists() ? snap.data() : null; render(); }, err => console.error('Reloj de clase:', err));
    } catch(err){ console.error('Reloj de clase:', err); }
  })();
  R.iv = setInterval(render, 500);
}
window.mvRelojClase = iniciarRelojClase;
/* clase online por enlace (?codigoClase=XXXX): arranca solo */
try{ const _cc = new URLSearchParams(location.search).get('codigoClase'); if(_cc) iniciarRelojClase(_cc); }catch(e){}
/* clase online por código escrito a mano: se engancha a la función de unirse de cada recurso */
(function(){
  const envolver = (f) => (typeof f !== 'function' || f.__mvReloj) ? f : Object.assign(async function(codigo){
    const r = await f.apply(this, arguments);
    if(r && r.ok) iniciarRelojClase(codigo, arguments[1]);
    return r;
  }, { __mvReloj:true });
  let _u = envolver(window.unirseClaseOnline);
  Object.defineProperty(window, 'unirseClaseOnline', { configurable:true, get(){ return _u; }, set(f){ _u = envolver(f); } });
})();

/* ============================================================
   RED DE SEGURIDAD PARA VENTANAS EMERGENTES
   Si algún recurso abre una ventana (modal) que cubre la pantalla y no tiene ningún botón para cerrarla,
   se le agrega una ✕ arriba a la derecha. Así ningún alumno puede quedar atrapado en una ventana.
   ============================================================ */
(function(){
  const NOMBRE = /overlay|modal/i;
  const CIERRE_TXT = /^\s*(✕|×|x|cerrar|cancelar|volver|salir|inicio|cerrar ventana)\s*$/i;
  function nombreClase(el){ const c = el.className; return typeof c === 'string' ? c : ''; }
  function esVentana(el){
    if(!el || el.nodeType !== 1 || el.hasAttribute('data-mv-x-ok')) return false;
    if(el.closest('#mm-ov, #mm-avisos, #mvCierreAuto')) return false;
    if(!NOMBRE.test(nombreClase(el)) && !NOMBRE.test(el.id || '')) return false;
    const cs = getComputedStyle(el); if(cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') return false;
    const r = el.getBoundingClientRect(); return r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9;
  }
  function tieneCierre(el){
    if(el.querySelector('.modal-close-x, .modal-cerrar, [aria-label="Cerrar"], [data-mv-x]')) return true;
    return Array.from(el.querySelectorAll('button, [onclick], a')).some(b => CIERRE_TXT.test((b.textContent || '').trim()));
  }
  function agregarX(el){
    el.setAttribute('data-mv-x-ok', '1'); if(tieneCierre(el)) return;
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('data-mv-x', '1'); b.setAttribute('aria-label', 'Cerrar'); b.textContent = '✕';
    b.style.cssText = 'position:absolute; top:12px; right:12px; width:40px; height:40px; border-radius:50%; border:1px solid rgba(255,255,255,.35); background:rgba(255,255,255,.16); color:#fff; font-size:1.1rem; cursor:pointer; z-index:2147483000; display:flex; align-items:center; justify-content:center;';
    b.onclick = (e) => { e.stopPropagation(); const p = el.parentElement; if(p && /modal-root|modal-slot|modalSlot/i.test(p.id || '') && p.children.length === 1) p.innerHTML = ''; else el.remove(); };
    el.appendChild(b);
  }
  function revisar(nodo){
    if(!nodo || nodo.nodeType !== 1) return;
    const cand = [nodo].concat(Array.from(nodo.querySelectorAll('[class*="overlay"], [class*="modal"], [id*="overlay"], [id*="modal"]')));
    cand.forEach(el => setTimeout(() => { try{ if(el.isConnected && esVentana(el)) agregarX(el); }catch(e){} }, 150));
  }
  function iniciar(){
    new MutationObserver(ms => ms.forEach(m => m.addedNodes.forEach(revisar))).observe(document.body, { childList:true, subtree:true });
  }
  if(document.body) iniciar(); else document.addEventListener('DOMContentLoaded', iniciar);
})();

/* ============================================================
   PC: los menús de nivel (esferas) se agrandan para aprovechar la pantalla
   sin generar scroll. En celular y tablet pequeña no cambia nada.
   ============================================================ */
(function(){ var t=null;
  function fitMenu(){ var l=document.querySelectorAll('.screen'), scr=null;
    for(var i=0;i<l.length;i++){ var s=l[i]; if((s.classList.contains('active')||(!l[i].className.match(/active/)&&s.offsetParent!==null&&getComputedStyle(s).display!=='none'))&&s.querySelector('.mv-niveles')){ scr=s; break; } }
    if(!scr) return;
    var niv=scr.querySelector('.mv-niveles'), card=scr.querySelector('.mv-items-card'), app=scr.querySelector('#app')||document.getElementById('app'); if(!niv||!card||!app) return;
    niv.style.removeProperty('width'); app.style.removeProperty('max-width'); card.style.removeProperty('max-width');
    if(innerWidth<900||innerHeight<560) return;
    var w0=niv.offsetWidth, h0=niv.offsetHeight; if(!w0||!h0) return; var asp=w0/h0;
    app.style.setProperty('max-width','min(1560px,98vw)','important'); card.style.setProperty('max-width','none','important');
    var w=Math.min(niv.parentElement.clientWidth-6,1500);
    niv.style.setProperty('width',Math.round(w)+'px','important'); niv.style.marginLeft='auto'; niv.style.marginRight='auto';
    var doc=document.documentElement;
    for(var i=0;i<8;i++){ var over=doc.scrollHeight-innerHeight; if(over<=0) break; w=w-over*asp-8; niv.style.setProperty('width',Math.round(w)+'px','important'); }
    if(w<=w0+4){ niv.style.removeProperty('width'); app.style.removeProperty('max-width'); card.style.removeProperty('max-width'); } }
  function lanza(){ clearTimeout(t); t=setTimeout(fitMenu,40); }
  function ini(){ window.addEventListener('resize',lanza);
    if(window.MutationObserver) new MutationObserver(lanza).observe(document.body,{attributes:true,attributeFilter:['class'],childList:true,subtree:true});
    if(document.fonts&&document.fonts.ready) document.fonts.ready.then(lanza); lanza(); setTimeout(lanza,600); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',ini); else ini(); })();

/* ---------- AVISO VISUAL DE GANAR / PERDER ----------
   mvResultado(true|false, 'Título', 'Subtítulo'): destello de color + tarjeta grande (🏆 verde con confeti / 💥 roja que tiembla).
   No bloquea el juego: se va sola a los ~2,6 s o al tocarla. */
window.mvResultado = function(gano, titulo, sub){
  try{
    if(!document.getElementById('mvResCss')){
      const st = document.createElement('style'); st.id = 'mvResCss';
      st.textContent = '#mvRes{position:fixed;inset:0;z-index:99990;display:grid;place-items:center;pointer-events:none;font-family:inherit}'
        + '#mvRes .fl{position:absolute;inset:0;opacity:0;animation:mvResFl 1.1s ease-out}'
        + '#mvRes.g .fl{background:radial-gradient(circle at 50% 45%,rgba(52,211,153,.55),rgba(16,185,129,.18) 45%,transparent 70%)}'
        + '#mvRes.p .fl{background:radial-gradient(circle at 50% 45%,rgba(248,113,113,.55),rgba(220,38,38,.2) 45%,transparent 70%)}'
        + '#mvRes .tj{position:relative;pointer-events:auto;cursor:pointer;text-align:center;padding:20px 30px 18px;border-radius:26px;max-width:min(86vw,420px);color:#fff;box-shadow:0 18px 50px rgba(0,0,0,.45),inset 0 0 0 3px rgba(255,255,255,.55);animation:mvResIn .5s cubic-bezier(.2,1.5,.4,1) both}'
        + '#mvRes.g .tj{background:linear-gradient(160deg,#10b981,#047857)}'
        + '#mvRes.p .tj{background:linear-gradient(160deg,#ef4444,#991b1b);animation:mvResIn .5s cubic-bezier(.2,1.5,.4,1) both,mvResSh .5s .45s}'
        + '#mvRes .em{font-size:3.6rem;line-height:1;filter:drop-shadow(0 4px 6px rgba(0,0,0,.35))}'
        + '#mvRes .ti{font-weight:900;font-size:1.5rem;margin-top:6px;text-shadow:0 2px 0 rgba(0,0,0,.25)}'
        + '#mvRes .su{font-weight:700;font-size:.95rem;opacity:.95;margin-top:3px}'
        + '#mvRes .cf{position:absolute;top:-6vh;width:10px;height:14px;border-radius:3px;opacity:0;animation:mvResCf 2.2s ease-in forwards}'
        + '#mvRes.sal .tj,#mvRes.sal .fl{transition:opacity .35s;opacity:0}'
        + '@keyframes mvResFl{0%{opacity:0}20%{opacity:1}100%{opacity:0}}'
        + '@keyframes mvResIn{from{transform:scale(.4);opacity:0}to{transform:none;opacity:1}}'
        + '@keyframes mvResSh{0%,100%{transform:translateX(0)}20%{transform:translateX(-9px)}40%{transform:translateX(8px)}60%{transform:translateX(-6px)}80%{transform:translateX(4px)}}'
        + '@keyframes mvResCf{0%{opacity:1;transform:translateY(0) rotate(0)}100%{opacity:0;transform:translateY(105vh) rotate(540deg)}}'
        + '@media (prefers-reduced-motion:reduce){#mvRes .tj,#mvRes .fl,#mvRes .cf{animation:none!important;opacity:1}#mvRes .cf{display:none}}';
      document.head.appendChild(st);
    }
    const viejo = document.getElementById('mvRes'); if(viejo) viejo.remove();
    const d = document.createElement('div'); d.id = 'mvRes'; d.className = gano ? 'g' : 'p'; d.setAttribute('role', 'status');
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
    d.innerHTML = '<div class="fl"></div><div class="tj"><div class="em">' + (gano ? '🏆' : '💥') + '</div><div class="ti">' + esc(titulo || (gano ? '¡Ganaste!' : 'Perdiste')) + '</div>' + (sub ? '<div class="su">' + esc(sub) + '</div>' : '') + '</div>';
    if(gano){ const col = ['#fbbf24','#f472b6','#60a5fa','#34d399','#a78bfa','#fb923c'];
      for(let i = 0; i < 28; i++){ const c = document.createElement('i'); c.className = 'cf'; c.style.cssText = 'left:' + (Math.random() * 100) + '%;background:' + col[i % col.length] + ';animation-delay:' + (Math.random() * .5).toFixed(2) + 's;animation-duration:' + (1.6 + Math.random() * 1.2).toFixed(2) + 's'; d.appendChild(c); } }
    document.body.appendChild(d);
    const quitar = () => { d.classList.add('sal'); setTimeout(() => d.remove(), 380); };
    d.querySelector('.tj').addEventListener('click', quitar); setTimeout(quitar, 2800);
  }catch(e){}
};

/* ---------- PUESTO EN EL RÁNKING (para la corona del inicio) ----------
   Cada vez que un recurso lee un top-10 (cosa que ya hace al abrir su ránking) anota el puesto del alumno,
   sin leer nada extra de Firebase. El inicio muestra el mejor puesto anotado de cada recurso: 👑 #N. */
window.mvPuesto = function(col, lista, miId){
  try{
    let id = miId;
    if(!id){ const g = JSON.parse(sessionStorage.getItem('profehoracio_alumno_actual') || 'null'); id = g && g.id; }
    if(!id || !Array.isArray(lista)) return;
    const seg = location.pathname.split('/').filter(Boolean).filter(s => !/^index\.html?$/i.test(s));
    let rec = (seg[seg.length - 1] || '').replace(/\.html?$/i, ''); if(!rec) return;
    const clave = 'mvPuesto|' + id + '|' + rec;
    let m = {}; try{ m = JSON.parse(localStorage.getItem(clave) || '{}') || {}; }catch(e){}
    const i = lista.findIndex(f => f && f.id === id);
    m[String(col || '_')] = i >= 0 ? i + 1 : 0;
    localStorage.setItem(clave, JSON.stringify(m));
  }catch(e){}
};


/* Aviso "busca rival" (Mesas): ver mesas.js */
import { iniciarMesas } from './mesas.js';
iniciarMesas({ db, auth, signInAnonymously, fs:{ doc, setDoc, deleteDoc, collection, query, where, limit, onSnapshot } });

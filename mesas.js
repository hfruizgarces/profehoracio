/* ============================================================
   mesas.js -- aviso "busca rival" en todo el sitio.
   Lo cargan mathverse-core.js (todos los recursos) e inicio-del-sitio.html. Súbelo junto a esos archivos, en la raíz.
   ============================================================ */
/* ============================================================
   MESAS: aviso "busca rival" en todo el sitio
   Cuando alguien abre una mesa ABIERTA (Conecta 4, Ajedrez...), se anota en la lista central "mesasAbiertas".
   Todo el que esté en cualquier página del sitio recibe un aviso durante 2 minutos (o hasta que alguien se siente).
   Gasto de Firebase: una sola escucha pequeña por pestaña; lee solo cuando aparece o se retira una mesa.
   ============================================================ */
export function iniciarMesas(ctx){
  const { db, auth, signInAnonymously } = ctx, { doc, setDoc, deleteDoc, collection, query, where, limit, onSnapshot } = ctx.fs;
  const CLAVE_SESION_COMPARTIDA = 'profehoracio_alumno_actual';
  if(window.mvMesas) return;   // ya iniciado en esta página
  /* Interruptor del profesor: pon false para apagar los avisos en todo el sitio. */
  const MESAS_AVISOS = true;
  const COL = 'mesasAbiertas', TTL = 120000;
  const JUEGOS = {
    'conecta-4': { nombre:'Conecta 4', icono:'🔴', ruta:'conecta-4/' },
    'ajedrez':   { nombre:'Ajedrez',   icono:'♟️', ruta:'ajedrez/' },
    'batalla-naval': { nombre:'Batalla naval', icono:'🚢', ruta:'batalla-naval/' },
    'nim':       { nombre:'Nim',       icono:'🪨', ruta:'nim/' }
  };
  const base = new URL('./', import.meta.url).href;
  let lista = [], suscriptores = [], un = null, banner = null, tiempo = null;
  const yoSesion = () => { try{ return JSON.parse(sessionStorage.getItem(CLAVE_SESION_COMPARTIDA) || 'null'); }catch(e){ return null; } };
  const limpio = t => String(t || '').replace(/[<>&"]/g, '');
  const silenciado = () => { try{ return localStorage.getItem('mv_mesas_silencio') === '1'; }catch(e){ return false; } };
  const miUid = () => (auth.currentUser && auth.currentUser.uid) || null;
  async function entrar(){ if(!auth.currentUser) await signInAnonymously(auth); return auth.currentUser.uid; }
  const esMia = m => { const y = yoSesion(); return m.uid === miUid() || !!(y && y.id && m.idAlumno === y.id); };
  const vigentes = () => lista.filter(m => JUEGOS[m.juego] && (Date.now() - (m.ms || 0)) < TTL).sort((a, b) => b.ms - a.ms);
  function avisar(){ suscriptores.forEach(f => { try{ f(vigentes().filter(m => !esMia(m))); }catch(e){} }); }
  function ocupado(){ try{ return typeof window.MV_NO_AVISOS === 'function' && window.MV_NO_AVISOS(); }catch(e){ return false; } }
  function descartadas(){ try{ return JSON.parse(sessionStorage.getItem('mv_mesas_no') || '{}'); }catch(e){ return {}; } }
  function descartar(clave){ try{ const d = descartadas(); d[clave] = 1; sessionStorage.setItem('mv_mesas_no', JSON.stringify(d)); }catch(e){} }

  function css(){
    if(document.getElementById('mvMesasCss')) return;
    const st = document.createElement('style'); st.id = 'mvMesasCss';
    st.textContent = '#mvMesaAviso{position:fixed;left:50%;top:10px;z-index:99990;width:min(94vw,430px);padding:12px 14px;border-radius:20px;background:linear-gradient(150deg,#be185d,#4c1d95 70%);box-shadow:0 0 0 2px #fde68a,0 10px 30px rgba(0,0,0,.55);color:#fff;text-align:center;font-family:inherit;font-weight:800;transform:translate(-50%,0);animation:mvMesaEnt .35s ease-out}'
      + '#mvMesaAviso .it{font-size:1.02rem;margin-bottom:9px;line-height:1.25}#mvMesaAviso .bt{display:flex;gap:8px;justify-content:center}'
      + '#mvMesaAviso button{border:0;border-radius:999px;padding:9px 16px;font:inherit;font-weight:800;cursor:pointer;color:#fff}'
      + '#mvMesaAviso .si{background:linear-gradient(180deg,#34d399,#059669)}#mvMesaAviso .no{background:rgba(255,255,255,.18)}'
      + '#mvMesaAviso .barra{height:4px;border-radius:4px;background:rgba(255,255,255,.25);margin-top:9px;overflow:hidden}#mvMesaAviso .barra i{display:block;height:100%;background:#fde68a;transition:width 1s linear}'
      + '@keyframes mvMesaEnt{from{transform:translate(-50%,-30px);opacity:0}to{transform:translate(-50%,0);opacity:1}}';
    document.head.appendChild(st);
  }
  function quitarBanner(){ if(banner){ banner.remove(); banner = null; } }
  function pintar(){
    if(!MESAS_AVISOS || silenciado() || ocupado()){ quitarBanner(); return; }
    const d = descartadas();
    const m = vigentes().find(x => !esMia(x) && !d[x.juego + '_' + x.code]);
    if(!m){ quitarBanner(); return; }
    const clave = m.juego + '_' + m.code, J = JUEGOS[m.juego], resta = Math.max(0, Math.round((TTL - (Date.now() - m.ms)) / 1000));
    css();
    if(!banner || banner.dataset.k !== clave){
      quitarBanner(); banner = document.createElement('div'); banner.id = 'mvMesaAviso'; banner.dataset.k = clave; banner.setAttribute('role', 'alert');
      banner.innerHTML = '<div class="it">' + J.icono + ' <b>' + limpio(window.nombreBonito ? window.nombreBonito(m.nombre) : m.nombre) + '</b> busca rival en ' + J.nombre + '</div><div class="bt"><button class="si" type="button">Jugar</button><button class="no" type="button">Ahora no</button></div><div class="barra"><i></i></div>';
      banner.querySelector('.si').onclick = () => { quitarBanner(); window.mvMesas.ir(m.juego, m.code); };
      banner.querySelector('.no').onclick = () => { descartar(clave); quitarBanner(); };
      document.body.appendChild(banner);
    }
    const i = banner.querySelector('.barra i'); if(i) i.style.width = Math.round(resta / (TTL / 1000) * 100) + '%';
  }
  async function empezar(){
    if(un || !MESAS_AVISOS) return;
    try{ await entrar(); }catch(e){ return; }
    un = onSnapshot(query(collection(db, COL), where('ms', '>', Date.now() - TTL), limit(30)),
      snap => { lista = snap.docs.map(d => Object.assign({ id:d.id }, d.data())); avisar(); pintar(); },
      e => console.warn('mesas', e && e.code));
    tiempo = setInterval(() => { avisar(); pintar(); }, 5000);
  }
  window.mvMesas = {
    JUEGOS, activo: MESAS_AVISOS,
    silenciado,
    silenciar(v){ try{ localStorage.setItem('mv_mesas_silencio', v ? '1' : '0'); }catch(e){} pintar(); },
    abiertas: () => vigentes().filter(m => !esMia(m)),
    alCambiar(f){ suscriptores.push(f); try{ f(vigentes().filter(m => !esMia(m))); }catch(e){} },
    /* Anota una mesa abierta para que todos reciban el aviso. */
    async anunciar(juego, code, nombre){
      if(!MESAS_AVISOS || !JUEGOS[juego]) return;
      try{ const u = await entrar(), y = yoSesion();
        await setDoc(doc(db, COL, juego + '_' + code), { juego, code, nombre:String(nombre || '').slice(0, 24), idAlumno:(y && y.id) || '', uid:u, ms:Date.now() });
      }catch(e){ console.warn('anunciar', e); }
    },
    async retirar(juego, code){ try{ await entrar(); await deleteDoc(doc(db, COL, juego + '_' + code)); }catch(e){} },
    /* Lleva al juego, ya con la mesa elegida. */
    ir(juego, code){ const J = JUEGOS[juego]; if(!J) return; location.href = base + J.ruta + '?mesa=' + encodeURIComponent(code); },
    irLinea(juego){ const J = JUEGOS[juego]; if(!J) return; location.href = base + J.ruta + '?crear=1'; }
  };
  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', empezar); else empezar();
}

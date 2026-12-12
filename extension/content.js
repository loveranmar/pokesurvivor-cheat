// PokéSurvivor Cheats — isolated-world bridge.
// Runs in the content-script world (has chrome.storage, can inject the widget
// iframe) and relays messages between:
//   widget iframe (extension page)  <->  this bridge  <->  MAIN-world hooks.

(() => {
  if (window.__psCheatBridge) return;
  window.__psCheatBridge = true;

  const STORE_KEY = 'pscheat.v1';
  const DEFAULTS = {
    enabled: true,
    coinMult: 3,
    tickMult: 3,
    godMode: false,
    oneTap: false,
    speed: 1,
  };

  let S = { ...DEFAULTS };
  let mainReady = false;

  // ── settings persistence ────────────────────────────────────────────────
  chrome.storage.local.get(STORE_KEY, (res) => {
    S = { ...DEFAULTS, ...(res && res[STORE_KEY]) };
    pushApply();
  });

  function persist() { chrome.storage.local.set({ [STORE_KEY]: S }); }

  // Forward current settings (and any extras) to the MAIN world.
  function pushApply(extra) {
    window.postMessage({ __ps: 1, dir: 'bridge', tok: TOK,
      type: 'apply', settings: S,
      ...extra }, '*');
  }

  function isGuest() {
    return !Object.keys(localStorage).some((k) => k.startsWith('ps.cloud.'));
  }

  // ── token handshake with the widget ─────────────────────────────────────
  // The token goes to the widget via its iframe URL and to the MAIN world via
  // sessionStorage (shared between JS worlds). Messages without it are
  // ignored, so page scripts can't drive the cheats.
  const TOK = Math.random().toString(36).slice(2);
  try { sessionStorage.setItem('pscheat.tok', TOK); } catch (e) {}
  const WIDGET_URL = chrome.runtime.getURL('widget.html') + '?tok=' + TOK;

  // ── widget iframe lifecycle ─────────────────────────────────────────────
  let frame = null;
  let mini = null;
  let visible = false;
  let pos = null;   // dragged position {x, y}, persisted
  let dragSaveT = 0;

  chrome.storage.local.get('pscheat.pos', (res) => {
    pos = (res && res['pscheat.pos']) || null;
    if (frame && pos) place();
  });

  function place() {
    frame.style.left = '0px';
    frame.style.top = '0px';
    frame.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
  }

  function show() {
    if (!frame) {
      frame = document.createElement('iframe');
      frame.setAttribute('data-ps-cheat', '1');
      frame.setAttribute('allowtransparency', 'true');
      frame.src = WIDGET_URL;
      frame.style.cssText = [
        'position:fixed', 'top:16px', 'left:16px', 'z-index:2147483646',
        'width:384px', 'height:660px', 'border:0', 'margin:0', 'padding:0',
        'background:transparent', 'color-scheme:light',
      ].join(';');
      if (pos) place();
      (document.body || document.documentElement).appendChild(frame);
    }
    frame.style.display = '';
    if (mini) mini.style.display = 'none';
    visible = true;
  }
  function hide() {
    if (frame) frame.style.display = 'none';
    visible = false;
    // collapsed pill lives in the page so it stays visible while the card hides
    if (mini) mini.style.display = '';
  }

  function toggle() { visible ? hide() : show(); }

  // Mini pill (built here, styled like the widget's collapsed state).
  function buildMini() {
    if (mini) return;
    mini = document.createElement('button');
    mini.setAttribute('data-ps-cheat', '1');
    mini.textContent = '⚡ Cheats';
    mini.style.cssText = [
      'position:fixed', 'top:16px', 'left:16px', 'z-index:2147483646',
      'display:none', 'padding:9px 14px', 'border-radius:999px',
      'border:1.5px solid #e5b416', 'background:linear-gradient(180deg,#ffe783,#ffd84a)',
      'box-shadow:0 4px 0 #e5b416', 'font:900 13px Nunito,system-ui,sans-serif',
      'color:#2a2100', 'cursor:pointer',
    ].join(';');
    mini.addEventListener('click', show);
    (document.body || document.documentElement).appendChild(mini);
  }

  // ── guest-mode local spawn (writes ps.save.<uid>, then reload) ──────────
  function guestSpawn(add) {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('ps.save.')) keys.push(k);
    }
    if (!keys.length) return { ok: false, err: 'no local save found — start the game once first' };
    const now = Date.now();
    for (const k of keys) {
      let sv;
      try { sv = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
      if (!sv || typeof sv !== 'object') continue;
      const u = k.slice('ps.save.'.length);
      sv.coins = Math.max(0, Math.floor(Number(sv.coins) || 0)) + (add.coins || 0);
      if (!sv.tickets || typeof sv.tickets !== 'object') sv.tickets = { t1: 0, t10: 0 };
      sv.tickets.t1 = Math.max(0, Math.floor(Number(sv.tickets.t1) || 0)) + (add.t1 || 0);
      sv.tickets.t10 = Math.max(0, Math.floor(Number(sv.tickets.t10) || 0)) + (add.t10 || 0);
      if (add.mons && add.mons.length) {
        sv.owned = sv.owned || {}; sv.shiny = sv.shiny || {};
        for (const d of add.mons) if (!sv.owned[d]) sv.owned[d] = { at: now, from: 'rescue' };
        for (const d of add.shiny || []) if (!sv.shiny[d]) sv.shiny[d] = { at: now, from: 'wild' };
      }
      localStorage.setItem(k, JSON.stringify(sv));
      // keep the cloud mirror consistent so a login merge doesn't wipe it
      const ck = 'ps.cloud.' + u;
      if (localStorage.getItem(ck)) {
        try {
          const cl = JSON.parse(localStorage.getItem(ck));
          if (cl && typeof cl === 'object') {
            cl.coins = sv.coins;
            if (!cl.tickets || typeof cl.tickets !== 'object') cl.tickets = { t1: 0, t10: 0 };
            cl.tickets.t1 = sv.tickets.t1; cl.tickets.t10 = sv.tickets.t10;
            if (add.mons && add.mons.length) {
              cl.owned = cl.owned || {}; cl.shiny = cl.shiny || {};
              for (const d of add.mons) if (!cl.owned[d]) cl.owned[d] = { at: now, from: 'rescue' };
              for (const d of add.shiny || []) if (!cl.shiny[d]) cl.shiny[d] = { at: now, from: 'wild' };
            }
            localStorage.setItem(ck, JSON.stringify(cl));
          }
        } catch (e) {}
      }
    }
    return { ok: true, keys: keys.length };
  }

  // ── message pump ────────────────────────────────────────────────────────
  window.addEventListener('message', (ev) => {
    const m = ev.data;

    // from the MAIN world hooks
    if (m && m.__ps === 1 && m.dir === 'main' && m.tok === TOK) {
      if (m.type === 'main-ready') {
        if (!mainReady) { mainReady = true; pushApply(); }
        else pushApply();
      } else if (frame) frame.contentWindow.postMessage({ __ps: 1, dir: 'bridge', ...m }, '*');
      return;
    }

    // from the widget iframe
    if (m && m.__psw === 1 && m.tok === TOK) {
      if (m.type === 'get') {
        frame.contentWindow.postMessage({ __ps: 1, dir: 'bridge', tok: TOK, type: 'settings', settings: S }, '*');
      } else if (m.type === 'set') {
        S = { ...S, ...(m.settings || {}) };
        persist();
        pushApply();
      } else if (m.type === 'queue-add') {
        // every account (guest or logged-in) is a server save — MAIN world
        // writes it directly (or queues for run-end as fallback)
        pushApply({ spawnNow: { dex: m.dex, shiny: !!m.shiny } });
      } else if (m.type === 'direct-money') {
        pushApply({ directMoney: m.add || {} });
      } else if (m.type === 'queue-clear') {
        pushApply({ clearQueue: true });
      } else if (m.type === 'guest-spawn') {
        const res = guestSpawn(m.add || {});
        frame.contentWindow.postMessage({ __ps: 1, dir: 'bridge', tok: TOK, type: 'guest-result', ok: res.ok, err: res.err }, '*');
        if (res.ok) setTimeout(() => location.reload(), 700);
      } else if (m.type === 'hide') {
        hide();
      } else if (m.type === 'drag') {
        if (frame) {
          pos = pos || { x: frame.offsetLeft, y: frame.offsetTop };
          pos.x += m.dx; pos.y += m.dy;
          // transform moves it on the compositor — no layout, no stutter
          frame.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
          frame.style.left = '0px';
          frame.style.top = '0px';
          clearTimeout(dragSaveT);
          dragSaveT = setTimeout(() => chrome.storage.local.set({ 'pscheat.pos': pos }), 400);
        }
      } else if (m.type === 'mode') {
        frame.contentWindow.postMessage({ __ps: 1, dir: 'bridge', tok: TOK, type: 'mode', mode: isGuest() ? 'guest' : 'cloud' }, '*');
      }
    }
  });

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg && msg.type === 'ps-cheat:toggle') toggle();
  });

  window.addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && (e.key === 'P' || e.key === 'p')) {
      e.preventDefault();
      toggle();
    }
  });

  // Auto-show the card once the DOM is ready (first visit of a page load).
  const boot = () => { buildMini(); show(); };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot, { once: true });
  } else {
    setTimeout(boot, 50);
  }
})();

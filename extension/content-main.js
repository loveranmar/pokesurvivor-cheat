// PokéSurvivor Cheats — MAIN-world hook script.
// Runs in the page's own JS world ("world": "MAIN") so patches to fetch,
// performance.now and Array prototypes affect the game itself.
//
// Everything here is driven by `S` (settings). The isolated-world bridge
// relays settings from the widget iframe via postMessage (token-checked).
//
// Cheat surfaces (reverse-engineered from app.min.js):
//   POST /v1/d/run/end  claim:{time,kills,bosses,picked,coins,mul,t1,t10,
//                       candy,got:{r:[rescue],w:[wild]}} — server-authoritative
//                       economy, but the claim numbers are client-reported and
//                       accepted. coins = round((time/5 + .25*kills + 80*bosses
//                       + picked) * mul) — we inflate the inputs and recompute.
//   PUT  /v1/d/save     body.save.owned / .shiny — inject spawned Pokémon.
//   module registry     the bundle's Object.create(null) table is captured
//                       via a one-shot proxy; its run module exposes the
//                       game's own debugSpeed()/debugTime() hooks, which we
//                       drive for the speed cheat (no loop rewiring).
//   entity arrays       the game filters/iterates arrays of entity objects
//                       (player: has .revive/.invuln; mobs: hp/maxHp/x/y).
//                       Capturing them lets us pin HP (god mode) and zero mob
//                       HP (one-tap) every frame.

// ── 0) capture the game's module registry (runs first, at document_start) ──
// The bundle builds its module table as `var b = Object.create(null)` and
// assigns every module onto it. One-shot-wrap Object.create so that table
// comes back as a proxy; when the run module ('_32b6513') lands on it we
// keep a window handle — its native debugSpeed()/debugTime() methods are
// the game's own speed/time cheats (same hooks its streamer mode uses).
(() => {
  const oc = Object.create;
  let restored = false;
  Object.create = function (proto, ...rest) {
    if (!restored && proto === null) {
      const p = new Proxy(oc.call(Object, null), {
        set(t, k, v) {
          t[k] = v;
          if (k === '_32b6513' && v && typeof v === 'object') {
            window.__psRun = v;
            if (!restored) { restored = true; Object.create = oc; }
          }
          return true;
        },
      });
      return p;
    }
    return oc.call(Object, proto, ...rest);
  };
})();

(() => {
  if (window.__psCheatMain) return;
  window.__psCheatMain = true;

  const TAG = '[PS-CHEAT]';
  // The isolated-world bridge drops the shared token in sessionStorage (DOM
  // storage is shared across JS worlds) as soon as it runs. Until then our
  // messages carry no token and are ignored — retry until acknowledged.
  const getTok = () => { try { return sessionStorage.getItem('pscheat.tok'); } catch (e) { return null; } };
  let acked = false;

  const DEFAULTS = {
    enabled: true,       // master switch for claim inflation
    coinMult: 3,         // multiplies kills/picked/bosses -> coins recomputed
    tickMult: 3,         // multiplies t1/t10/candy
    godMode: false,      // pin player HP every frame
    oneTap: false,       // zero mob HP every frame
    speed: 1,            // game speed multiplier (runs only)
  };
  let S = { ...DEFAULTS };

  let runActive = false;      // between /run/start and /run/end
  let bearer = null;
  const spawnQueue = { r: [], w: [] };   // dex ids -> next run end claim
  let lastSaveUrl = null;
  const injectOwned = new Set();         // dex ids -> PUT /save owned
  const injectShiny = new Set();         // dex ids -> PUT /save shiny
  let pendingWallet = null;              // {coins,t1,t10} -> next successful PUT /save
  let lastSaveBody = null;               // cached {save, rev, eco, ct} for direct writes
  let saveRetries = 0;
  const logLines = [];
  const netLog = [];
  let saldo = null;

  // ── direct server-save write (no run needed) ───────────────────────────
  // GET /save for the current server save (if we haven't seen one yet),
  // mutate a clone, PUT it back with the captured Bearer token. If the human
  // check (Turnstile) 403s, the mutation stays pending and retries.
  const SAVE_URL = 'https://ice.pokesurvivor.com/v1/d/save';
  async function fetchSaveBody() {
    if (lastSaveBody && lastSaveUrl) return lastSaveBody;
    const r = await origFetch.call(window, SAVE_URL, {
      headers: bearer ? { Authorization: 'Bearer ' + bearer } : {},
    });
    if (!r.ok) throw new Error('GET /save ' + r.status);
    const j = await r.json();
    lastSaveBody = { save: j.save, rev: j.rev, eco: j.eco, ct: j.ct };
    lastSaveUrl = SAVE_URL;
    return lastSaveBody;
  }
  async function directSave(reason) {
    if (!bearer) { log('not signed in yet — open the game first'); return false; }
    try {
      const base = await fetchSaveBody();
      const body = JSON.parse(JSON.stringify(base));
      const sv = body.save || {};
      sv.owned = sv.owned || {}; sv.shiny = sv.shiny || {};
      const now = Date.now();
      let touched = [];
      for (const d of injectOwned) if (!sv.owned[d]) { sv.owned[d] = { at: now, from: 'rescue' }; touched.push(String(d)); }
      for (const d of injectShiny) if (!sv.shiny[d]) { sv.shiny[d] = { at: now, from: 'wild' }; touched.push(d + '★'); }
      if (pendingWallet) {
        sv.coins = Math.max(0, Math.floor(Number(sv.coins) || 0)) + (pendingWallet.coins || 0);
        sv.tickets = sv.tickets || {};
        sv.tickets.t1 = Math.max(0, Math.floor(Number(sv.tickets.t1) || 0)) + (pendingWallet.t1 || 0);
        sv.tickets.t10 = Math.max(0, Math.floor(Number(sv.tickets.t10) || 0)) + (pendingWallet.t10 || 0);
        const parts = [];
        if (pendingWallet.coins) parts.push(`+${pendingWallet.coins} coins`);
        if (pendingWallet.t1) parts.push(`+${pendingWallet.t1} tickets`);
        if (pendingWallet.t10) parts.push(`+${pendingWallet.t10} 10×`);
        touched.push(parts.join(', '));
      }
      if (!touched.length) return true;
      body.save = sv;
      const opts = {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + bearer },
        body: JSON.stringify(body),
      };
      for (let attempt = 0; attempt < 3; attempt++) {
        const r = await origFetch.call(window, lastSaveUrl, opts);
        if (r.ok) {
          log(`✔ spawned (${reason}): ${touched.join(', ')} — reloading…`);
          injectOwned.clear(); injectShiny.clear(); pendingWallet = null; saveRetries = 0;
          setTimeout(() => location.reload(), 900);
          return true;
        }
        const t = await r.text().catch(() => '');
        if (r.status === 403 && t.includes('human')) {
          // The game shows its own "verify you are human" box on its next
          // autosave — the user clicks it once and the session clears. Keep
          // retrying our write until then (the game's own autosave also
          // carries the spawn as a fallback).
          if (!humanHinted) {
            humanHinted = true;
            log("the game will pop its 'verify you are human' box — click it once");
          }
          scheduleSaveRetry(reason);
          return false;
        }
        log(`save ${r.status} (${reason}): ${t.slice(0, 70)} — retrying…`);
        scheduleSaveRetry(reason);
        return false;
      }
      scheduleSaveRetry(reason);
      return false;
    } catch (e) {
      if (String(e.message).includes('404')) {
        // no server save yet (fresh account) — the game's own autosave
        // creates it and our ride-along adds the spawn to that write
        if (!noSaveHinted) {
          noSaveHinted = true;
          log('no save on the server yet — spawn rides your next autosave');
        }
      } else {
        log('direct save failed: ' + e.message);
      }
      scheduleSaveRetry(reason);
      return false;
    }
  }
  function scheduleSaveRetry(reason) {
    if (saveRetries >= 240) return; // ~30 min of 8s retries — survives long human-check stalls
    saveRetries++;
    setTimeout(() => {
      if (injectOwned.size || injectShiny.size || pendingWallet) directSave('retry ' + saveRetries);
    }, 8000);
  }

  // ── the human check ─────────────────────────────────────────────────
  // The server 403s writes with {"error":"human"} until the session passes
  // the game's own Turnstile modal. The game pops that modal itself on its
  // next autosave; the user clicks it once and the session clears — our
  // retry (or the game's own autosave ride-along) then lands the spawn.
  let humanHinted = false;
  let noSaveHinted = false;

  function log(msg) {
    const line = new Date().toTimeString().slice(0, 8) + '  ' + msg;
    logLines.push(line);
    if (logLines.length > 40) logLines.shift();
    console.log('%c' + TAG + ' ' + msg, 'color:#b8860b;font-weight:bold');
    try { send({ type: 'log', lines: logLines.slice(-12) }); } catch (e) {}
  }

  // ── postMessage link to the isolated bridge ────────────────────────────
  function send(msg) {
    const tok = getTok();
    if (!tok) return;
    window.postMessage({ __ps: 1, dir: 'main', tok, ...msg }, '*');
  }
  window.addEventListener('message', (ev) => {
    const m = ev.data;
    const tok = getTok();
    if (!m || m.__ps !== 1 || m.dir !== 'bridge' || !tok || m.tok !== tok) return;
    if (m.type === 'apply') {
      acked = true;
      S = { ...DEFAULTS, ...(m.settings || {}) };
      applySpeed();
      if (m.spawnQueue) {
        for (const d of m.spawnQueue.r || []) if (!spawnQueue.r.includes(d)) spawnQueue.r.push(d);
        for (const d of m.spawnQueue.w || []) if (!spawnQueue.w.includes(d)) spawnQueue.w.push(d);
        send({ type: 'queue', r: spawnQueue.r.length, w: spawnQueue.w.length });
      }
      if (m.spawnNow) {
        const { dex, shiny } = m.spawnNow;
        injectOwned.add(dex);
        if (shiny) injectShiny.add(dex);
        if (!bearer) {
          spawnQueue.w.push(dex);   // fallback: ride the next run-end claim
          log(`spawn queued: dex ${dex}${shiny ? ' (shiny)' : ''} — arrives when your next run ends`);
        } else {
          log(`spawning dex ${dex}${shiny ? ' (shiny)' : ''} — writing save…`);
          directSave('spawn ' + dex);
        }
      }
      if (m.directMoney) {
        const dm = m.directMoney;
        pendingWallet = {
          coins: (pendingWallet?.coins || 0) + (dm.coins || 0),
          t1: (pendingWallet?.t1 || 0) + (dm.t1 || 0),
          t10: (pendingWallet?.t10 || 0) + (dm.t10 || 0),
        };
        if (!bearer) {
          log('money will apply at the end of your next run (not signed in yet)');
        } else {
          const parts = [];
          if (dm.coins) parts.push(`+${dm.coins} coins`);
          if (dm.t1) parts.push(`+${dm.t1} tickets`);
          if (dm.t10) parts.push(`+${dm.t10} 10×`);
          log(`spawning ${parts.join(', ')} — writing save…`);
          directSave('money');
        }
      }
      if (m.clearQueue) { spawnQueue.r.length = 0; spawnQueue.w.length = 0; }
      if (m.hello) {
        send({ type: 'state', runActive, saldo, r: spawnQueue.r.length, w: spawnQueue.w.length, lines: logLines.slice(-12) });
      }
    }
  });

  // ── 1) fetch hook: claim inflation + spawn injection ───────────────────
  const origFetch = window.fetch;
  window.fetch = function (...args) {
    try {
      let req = args[0], opts = args[1];
      let url = typeof req === 'string' ? req : (req && req.url) || '';
      // normalize relative URLs (game uses absolute ice.pokesurvivor.com)
      const isRunEnd = /\/run\/end(\?|$)/.test(url);
      const isRunStart = /\/d\/run\/start(\?|$)/.test(url);
      const isSavePut = /\/d\/save(\?|$)/.test(url) && opts && String(opts.method || (req && req.method) || 'GET').toUpperCase() === 'PUT';

      if (opts && typeof opts.body === 'string' && (isRunEnd || isSavePut)) {
        const body = JSON.parse(opts.body);

        if (isRunEnd && body && body.claim && typeof body.claim.time === 'number') {
          const c = body.claim;
          if (S.enabled && (S.coinMult > 1 || S.tickMult > 1)) {
            const cm = S.coinMult, tm = S.tickMult;
            const kills = Math.round((c.kills || 0) * cm);
            const picked = Math.round((c.picked || 0) * cm);
            const bosses = Math.round((c.bosses || 0) * cm);
            const mul = Number(c.mul) || 1;
            const coins = Math.round((Math.floor(c.time / 5) + 0.25 * kills + 80 * bosses + picked) * mul);
            log(`claim: coins ${c.coins}→${coins} (kills ${c.kills}→${kills}, x${cm}) · tickets x${tm}`);
            c.kills = kills; c.picked = picked; c.bosses = bosses; c.coins = coins;
            if (c.t1 != null) c.t1 = Math.round(c.t1 * tm);
            if (c.t10 != null) c.t10 = Math.round(c.t10 * tm);
            if (c.candy != null) c.candy = Math.round(c.candy * tm);
          }
          // queued spawns ride along with the claim (rescue r / wild w)
          if (spawnQueue.r.length || spawnQueue.w.length) {
            c.got = c.got || {};
            c.got.r = [...(c.got.r || []), ...spawnQueue.r];
            c.got.w = [...(c.got.w || []), ...spawnQueue.w];
            log(`spawns sent with claim: r=[${c.got.r}] w=[${c.got.w}]`);
            spawnQueue.r.length = 0; spawnQueue.w.length = 0;
            send({ type: 'queue', r: 0, w: 0 });
          }
          opts.body = JSON.stringify(body);
        }

        if (isSavePut && body && body.save && typeof body.save === 'object') {
          const sv = body.save;
          // remember the save for direct writes later
          lastSaveBody = body;
          lastSaveUrl = url;
          // ride-along injections on the game's own autosave
          sv.owned = sv.owned || {}; sv.shiny = sv.shiny || {};
          const now = Date.now();
          let touched = [];
          for (const d of injectOwned) if (!sv.owned[d]) { sv.owned[d] = { at: now, from: 'rescue' }; touched.push(d); }
          for (const d of injectShiny) if (!sv.shiny[d]) { sv.shiny[d] = { at: now, from: 'wild' }; touched.push(d + '★'); }
          if (pendingWallet) {
            sv.coins = Math.max(0, Math.floor(Number(sv.coins) || 0)) + (pendingWallet.coins || 0);
            sv.tickets = sv.tickets || {};
            sv.tickets.t1 = Math.max(0, Math.floor(Number(sv.tickets.t1) || 0)) + (pendingWallet.t1 || 0);
            sv.tickets.t10 = Math.max(0, Math.floor(Number(sv.tickets.t10) || 0)) + (pendingWallet.t10 || 0);
            touched.push(`+${pendingWallet.coins}¢`);
          }
          if (touched.length) log(`save: ${touched.join(', ')}`);
          opts.body = JSON.stringify(body);
          // clear pending only once the server accepts it
          const hadPending = touched.length > 0;
          const p2 = origFetch.apply(this, args);
          if (hadPending && p2 && p2.then) {
            p2.then((r) => {
              if (r && r.ok) {
                injectOwned.clear(); injectShiny.clear(); pendingWallet = null; saveRetries = 0;
                log('save accepted — spawns/money landed');
                if (r.clone) r.clone().json().then((j) => {
                  if (j && j.salvo != null) { saldo = j.salvo; send({ type: 'state', saldo }); }
                }).catch(() => {});
              } else if (r && r.status === 403) {
                scheduleSaveRetry('autosave 403');
              }
            }).catch(() => {});
          }
          send({ type: 'busy' });
          return p2;
        }
      }

      // capture auth + run lifecycle for the status pill / speed gating
      try {
        const h = (opts && opts.headers) || (req && req.headers);
        let auth = null;
        if (h) {
          if (typeof h.get === 'function') auth = h.get('Authorization');
          else auth = h.Authorization || h.authorization;
        }
        if (auth && String(auth).startsWith('Bearer ')) bearer = String(auth).slice(7);
        if (/ice\.pokesurvivor\.com|\/v1\//.test(url)) {
          netLog.push(`${opts?.method || req?.method || 'GET'} ${url.replace(/^https?:\/\/[^/]+/, '')} auth=${auth ? 'yes' : 'no'}`);
          if (netLog.length > 30) netLog.shift();
        }
      } catch (e) {}
      if (isRunStart && !runActive) { runActive = true; applySpeed(); send({ type: 'state', runActive }); }
      if (isRunEnd && runActive) { runActive = false; applySpeed(); send({ type: 'state', runActive }); }

      const p = origFetch.apply(this, args);
      if (isRunEnd && p && p.then) {
        p.then((resp) => {
          try {
            if (resp && resp.clone) {
              resp.clone().json().then((j) => {
                if (j && j.salvo != null) { saldo = j.salvo; send({ type: 'state', saldo }); }
                else if (j && j.saldo != null) { saldo = j.saldo; send({ type: 'state', saldo }); }
              }).catch(() => {});
            }
          } catch (e) {}
        }).catch(() => {});
      }
      return p;
    } catch (e) { return origFetch.apply(this, args); }
  };

  // ── 2) game-speed cheat: the game's own multiplier ─────────────────────
  // The run module (captured as window.__psRun via the Object.create proxy)
  // exposes debugSpeed(n) — the same hook its streamer mode uses. It sets the
  // module's internal speed multiplier b7, which scales every sim delta
  // (dt*speed, clamped at 33 ms/frame inside the game). Runs above 1× set the
  // game's own debug flag, which just excludes the run from the leaderboard —
  // exactly the low-profile behavior we want. No rAF rewiring, so the game
  // loop stays 100% stock.
  let lastAppliedSpeed = null;
  function applySpeed() {
    const run = window.__psRun;
    if (!run || typeof run.debugSpeed !== 'function') return false;
    const sp = runActive ? S.speed : 1;
    if (sp === lastAppliedSpeed) return true;
    try { run.debugSpeed(sp); lastAppliedSpeed = sp; return true; } catch (e) { return false; }
  }
  const perfNowOrig = performance.now.bind(performance);

  // ── 3) god mode / one-tap: capture entities from array callbacks ───────
  // The game's own code runs entity arrays through .filter / iteration
  // (e.g. bm()['filter'](bF=>bF!==a4)). We inspect those arrays cheaply.
  let player = null;
  const mobs = new Set();
  let lastSweep = 0;

  function looksLikeEntity(o) {
    return o && typeof o === 'object' &&
      typeof o.hp === 'number' && typeof o.maxHp === 'number' &&
      typeof o.x === 'number' && typeof o.y === 'number';
  }

  function scanArray(arr) {
    if (!runActive || (!S.godMode && !S.oneTap)) return;
    if (!arr || arr.length < 1 || arr.length > 4096) return;
    const first = arr[0];
    if (!looksLikeEntity(first)) return;
    const now = perfNowOrig();
    for (const e of arr) {
      if (!looksLikeEntity(e)) continue;
      if (typeof e.revive === 'function' || 'invuln' in e) {
        player = e;
        if (S.godMode && !e.dead && e.hp < e.maxHp) e.hp = e.maxHp;
      } else {
        mobs.add(e);
        if (S.oneTap && !e.dead && !e.boss && e.hp > 0) {
          if (typeof e.die === 'function') e.die(); else e.hp = 0;
        } else if (S.oneTap && !e.dead && e.boss && e.hp > 0) {
          e.hp = Math.max(1, e.hp - e.maxHp * 0.34); // bosses melt in ~3 taps
        }
      }
    }
    // forget stale mobs periodically
    if (now - lastSweep > 5000) {
      lastSweep = now;
      for (const m of mobs) if (m.dead) mobs.delete(m);
    }
  }

  const filterOrig = Array.prototype.filter;
  Array.prototype.filter = function (...a) { scanArray(this); return filterOrig.apply(this, a); };
  const mapOrig = Array.prototype.map;
  Array.prototype.map = function (...a) { scanArray(this); return mapOrig.apply(this, a); };
  const forEachOrig = Array.prototype.forEach;
  Array.prototype.forEach = function (...a) { scanArray(this); return forEachOrig.apply(this, a); };

  // announce readiness to the bridge once it arrives (retry until acked);
  // also keep the native speed synced in case the run module was captured
  // after settings changed or a run was already live
  const readyTimer = setInterval(() => { if (!acked) send({ type: 'main-ready' }); applySpeed(); }, 250);
  setTimeout(() => send({ type: 'state', runActive, saldo }), 600);
  // debug probe for testing
  window.__psCheatDbg = () => ({
    bearer: !!bearer, saveBody: !!lastSaveBody, saldo,
    pendingOwned: [...injectOwned], pendingShiny: [...injectShiny],
    wallet: pendingWallet, queue: { r: spawnQueue.r.length, w: spawnQueue.w.length },
    log: logLines.slice(-6),
    net: netLog.slice(-20),
    runActive, speed: S.speed, speedApplied: lastAppliedSpeed,
    runModule: !!(window.__psRun && window.__psRun.debugSpeed),
    clock: (() => { try { return window.__psRun && window.__psRun.clock; } catch (e) { return null; } })(),
  });
})();

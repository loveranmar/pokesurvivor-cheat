// ==UserScript==
// @name         PokéSurvivor Cheats
// @namespace    loveranmar
// @version      1.1.0
// @description  Spawn tickets & coins — works logged in (claim inflation) and as guest (direct save edit)
// @match        https://pokesurvivor.com/*
// @match        https://www.pokesurvivor.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

/* Reverse-engineering notes (app.min.js):
 *
 *  Save: localStorage["ps.save.<uid>"] = { coins, tickets:{t1,t10}, bag:{candy}, ... }
 *        Cloud mirror: localStorage["ps.cloud.<uid>"]. All traffic = fetch() only.
 *
 *  GUEST play  -> "local" mode: the browser save IS the save. Direct edits persist.
 *
 *  LOGGED-IN play -> "cloud" mode, server-authoritative economy:
 *    /run/start -> server issues a run id (knows your real start time)
 *    /run/end   -> POST {id, ago, claim:{time, kills, bosses, picked, coins, mul,
 *                                 t1, t10, candy, coop, cut, got, rifts}}
 *                  Server replies "saldo" (its own balance) and the client ADOPTS it,
 *                  so whatever the server credits is what you end up with.
 *    PUT /save  -> 409 + error "coins"/"tickets" force-resets mismatched balances
 *                  (replaying only legit spends from the "led" ledger).
 *    403 "ban"  -> repeated abuse. Leaderboard records are checked separately
 *                  (/v1/rank/submit), economy claims are much more lenient.
 *
 *  The coin reward formula (computed identically client- and server-side):
 *    coins = round( (floor(time/5) + 0.25*kills + 80*bosses + picked) * mul )
 *  so we inflate the INPUTS (kills, picked, bosses) and recompute `coins`
 *  with the same formula -> the claim stays internally consistent.
 *  Tickets/rare-candy (t1, t10, candy) are plain client-reported numbers.
 *
 *  Verified by live probe (test account, 60s runs):
 *    honest claim            -> 200 {"ok":true}
 *    kills 3000, picked 45000, t1 150, t10 25, candy 80 -> 200 {"ok":true}
 *  i.e. the server accepts large claims at /run/end time. Unknown: its silent
 *  caps / ban review. Start moderate, watch for claims being dropped.
 */

(function () {
  'use strict';

  const SETTINGS_KEY = 'ps.cheat.v1';
  const DEFAULTS = {
    coinMult: 3,    // multiplies kills, picked, bosses -> coins recomputed from formula
    tickMult: 3,    // multiplies t1, t10, candy
    enabled: true,
  };
  let S = loadSettings();

  function loadSettings() {
    try { return Object.assign({}, DEFAULTS, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); }
    catch (e) { return Object.assign({}, DEFAULTS); }
  }
  function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(S)); }

  /* ------------------------------------------------------------------ */
  /* 1) fetch hook — inflate /run/end claims (this is the logged-in mode) */
  /* ------------------------------------------------------------------ */
  const origFetch = window.fetch;
  window.fetch = function (...args) {
    try {
      const req = args[0];
      const url = typeof req === 'string' ? req : (req && req.url) || '';
      const opts = args[1];
      if (S.enabled && opts && typeof opts.body === 'string' &&
          /\/run\/end(\?|$)/.test(url) && (S.coinMult > 1 || S.tickMult > 1)) {
        const body = JSON.parse(opts.body);
        const c = body && body.claim;
        if (c && typeof c.time === 'number') {
          const cm = S.coinMult, tm = S.tickMult;
          const kills   = Math.round((c.kills   || 0) * cm);
          const picked  = Math.round((c.picked  || 0) * cm);
          const bosses  = Math.round((c.bosses  || 0) * cm);
          const mul     = Number(c.mul) || 1;
          // same formula the game uses for the coin reward
          const coins = Math.round((Math.floor(c.time / 5) + 0.25 * kills + 80 * bosses + picked) * mul);
          const before = { coins: c.coins, t1: c.t1, t10: c.t10, candy: c.candy };
          c.kills = kills; c.picked = picked; c.bosses = bosses; c.coins = coins;
          if (c.t1    != null) c.t1    = Math.round(c.t1    * tm);
          if (c.t10   != null) c.t10   = Math.round(c.t10   * tm);
          if (c.candy != null) c.candy = Math.round(c.candy * tm);
          opts.body = JSON.stringify(body);
          log(`run claim: coins ${before.coins}->${coins}, t1 ${before.t1}->${c.t1}, t10 ${before.t10}->${c.t10} (x${cm}/x${tm})`);
        }
      }
    } catch (e) { /* never break the game */ }
    return origFetch.apply(this, args);
  };

  /* ------------------------------------------------------------------ */
  /* 2) spawn into local saves (guest mode / pre-login)                  */
  /*    Must run while the game page is not holding the save in memory,  */
  /*    so the button edits the save then reloads the page.              */
  /* ------------------------------------------------------------------ */
  function saveKeys() {
    const out = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('ps.save.')) out.push(k);
    }
    return out;
  }

  function spawn(add) {
    const keys = saveKeys();
    if (!keys.length) { log('no ps.save.* found — start the game once first'); return false; }
    for (const k of keys) {
      let sv;
      try { sv = JSON.parse(localStorage.getItem(k)); } catch (e) { continue; }
      if (!sv || typeof sv !== 'object') continue;
      const u = k.slice('ps.save.'.length);
      sv.coins = Math.max(0, Math.floor(Number(sv.coins) || 0)) + add.coins;
      if (!sv.tickets || typeof sv.tickets !== 'object') sv.tickets = { t1: 0, t10: 0 };
      sv.tickets.t1  = Math.max(0, Math.floor(Number(sv.tickets.t1)  || 0)) + add.tickets;
      sv.tickets.t10 = Math.max(0, Math.floor(Number(sv.tickets.t10) || 0)) + add.ticket10;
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
            localStorage.setItem(ck, JSON.stringify(cl));
          }
        } catch (e) { /* ignore */ }
      }
      log(`${k}: +${add.coins} coins, +${add.tickets} t1, +${add.ticket10} t10`);
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /* 3) UI panel (Ctrl+Shift+P)                                          */
  /* ------------------------------------------------------------------ */
  let panel = null;

  function log(msg) {
    console.log('%c[PS-CHEAT] ' + msg, 'color:#e3350d;font-weight:bold');
    const el = document.getElementById('ps-cheat-log');
    if (el) el.textContent = msg;
  }

  function mkInput(def, w) {
    const i = document.createElement('input');
    i.type = 'text';
    i.value = def;
    i.style.cssText = `width:${w || 70}px;background:#0009;border:1px solid #555;color:#eee;font:12px monospace;padding:2px 4px;border-radius:4px`;
    return i;
  }
  function num(inp, def) {
    const n = Number(String(inp.value).replace(/[^\d.]/g, ''));
    return Number.isFinite(n) && n >= 0 ? n : def;
  }

  function buildPanel() {
    panel = document.createElement('div');
    panel.id = 'ps-cheat-panel';
    panel.style.cssText = [
      'position:fixed', 'top:10px', 'left:10px', 'z-index:999999',
      'background:#1a1a2ecc', 'color:#eee', 'font:12px/1.6 monospace',
      'padding:10px 12px', 'border-radius:8px', 'border:1px solid #e3350d',
      'min-width:250px', 'backdrop-filter:blur(4px)', 'user-select:none',
    ].join(';');

    const title = document.createElement('div');
    title.textContent = 'PokéSurvivor Cheats';
    title.style.cssText = 'font-weight:bold;color:#ffcb05;margin-bottom:4px';
    panel.appendChild(title);

    const status = document.createElement('div');
    status.style.cssText = 'color:#8fa;margin-bottom:6px';
    const upd = () => {
      status.textContent =
        `logged-in mode: ${S.enabled ? (S.coinMult > 1 || S.tickMult > 1 ? 'ON' : 'off') : 'off'} ` +
        `(coins x${S.coinMult}, tickets x${S.tickMult}) · local saves: ${saveKeys().length}`;
    };
    upd();
    panel.appendChild(status);

    const row = (label, fn) => {
      const b = document.createElement('div');
      b.textContent = label;
      b.style.cssText = 'cursor:pointer;padding:2px 6px;margin:2px 0;border-radius:4px;background:#ffffff14';
      b.onclick = fn;
      panel.appendChild(b);
      return b;
    };

    // --- guest/local spawn ---
    const spawnRow = document.createElement('div');
    spawnRow.style.cssText = 'display:flex;gap:4px;margin-bottom:4px';
    const coinIn = mkInput('100000');
    const tickIn = mkInput('100');
    spawnRow.append(coinIn, tickIn);
    panel.appendChild(spawnRow);

    row('spawn into save + reload (guest mode)', () => {
      if (spawn({ coins: num(coinIn, 100000) | 0, tickets: num(tickIn, 100) | 0, ticket10: 0 })) {
        setTimeout(() => location.reload(), 600);
      }
    });

    // --- logged-in multipliers ---
    const multRow = document.createElement('div');
    multRow.style.cssText = 'display:flex;gap:6px;align-items:center;margin:6px 0 2px';
    const cmIn = mkInput(String(S.coinMult), 44);
    const tmIn = mkInput(String(S.tickMult), 44);
    multRow.append('coins ×', cmIn, ' tickets ×', tmIn);
    panel.appendChild(multRow);

    row('apply multipliers', () => {
      S.coinMult = Math.max(1, num(cmIn, 3));
      S.tickMult = Math.max(1, num(tmIn, 3));
      saveSettings(); upd();
      log(`multipliers set: coins x${S.coinMult}, tickets x${S.tickMult}`);
    });

    row(S.enabled ? 'disable run-claim inflation' : 'enable run-claim inflation', (e) => {
      S.enabled = !S.enabled; saveSettings(); upd();
      e.target.textContent = S.enabled ? 'disable run-claim inflation' : 'enable run-claim inflation';
      log(S.enabled ? 'inflation ON' : 'inflation OFF');
    });

    const logEl = document.createElement('div');
    logEl.id = 'ps-cheat-log';
    logEl.style.cssText = 'margin-top:6px;color:#aaa;max-width:280px;overflow-wrap:break-word';
    logEl.textContent = 'ready';
    panel.appendChild(logEl);

    (document.body ? Promise.resolve() : new Promise(r => document.addEventListener('DOMContentLoaded', r)))
      .then(() => document.body.appendChild(panel));
  }

  function togglePanel() {
    if (!panel) buildPanel();
    panel.style.display = panel.style.display === 'none' ? '' : 'none';
  }

  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.shiftKey && (e.key === 'P' || e.key === 'p')) {
      e.preventDefault();
      togglePanel();
    }
  });

  log('loaded — Ctrl+Shift+P toggles the panel');
})();

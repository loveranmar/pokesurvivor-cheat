// PokéSurvivor Cheats widget — runs inside the extension-page iframe.
// Talks to the isolated-world bridge via postMessage (token-checked).

(() => {
  const qs = new URLSearchParams(location.search);
  const TOK = qs.get('tok') || '';

  // ── bridge messaging ───────────────────────────────────────────────
  const send = (msg) => parent.postMessage({ __psw: 1, tok: TOK, ...msg }, '*');
  window.addEventListener('message', (ev) => {
    const m = ev.data;
    if (!m || m.__ps !== 1 || m.tok !== TOK) return;
    if (m.type === 'settings') {
      applySettings(m.settings || {});
    } else if (m.type === 'state') {
      if (m.runActive != null) setRun(m.runActive);
      if (m.saldo != null) setStatus(`IN RUN · ${m.saldo} ¢`);
      if (m.lines) renderLog(m.lines);
    } else if (m.type === 'log') {
      if (m.lines) renderLog(m.lines);
    } else if (m.type === 'guest-result') {
      const txt = m.ok ? 'saved — reloading…' : 'failed — see console';
      mAdd.textContent = txt; tAdd.textContent = txt;
      if (!m.ok) { mAdd.classList.add('warn'); tAdd.classList.add('warn'); }
      setTimeout(() => {
        mAdd.textContent = 'Spawn'; tAdd.textContent = 'Spawn tickets';
        mAdd.classList.remove('warn'); tAdd.classList.remove('warn');
      }, 2500);
    } else if (m.type === 'mode') {
      setMode(m.mode || 'cloud');
    }
  });

  // ── elements ───────────────────────────────────────────────────────
  const $ = (id) => document.getElementById(id);
  const dot = $('dot'), status = $('status');
  const enabled = $('enabled'), coinMult = $('coinMult'), tickMult = $('tickMult');
  const godMode = $('godMode'), oneTap = $('oneTap'), speed = $('speed');
  const coinVal = $('coinVal'), tickVal = $('tickVal'), speedVal = $('speedVal');
  const search = $('search'), sortSel = $('sortSel'), monlist = $('monlist');
  const modeBadge = $('modeBadge'), logbox = $('logbox');
  const mCoins = $('mCoins'), mT1 = $('mT1'), mT10 = $('mT10'), mAdd = $('mAdd'), tAdd = $('tAdd');
  const shinyChip = $('shinyChip');
  const hideBtn = $('hideBtn'), dragbar = $('dragbar');

  let dex = [];
  let filter = 'all';
  let shinyMode = false;
  let mode = 'cloud';

  // ── settings apply ─────────────────────────────────────────────────
  function applySettings(S) {
    enabled.checked = !!S.enabled;
    coinMult.value = S.coinMult ?? 3;
    tickMult.value = S.tickMult ?? 3;
    godMode.checked = !!S.godMode;
    oneTap.checked = !!S.oneTap;
    speed.value = S.speed ?? 1;
    paintSliders();
  }

  function paintSliders() {
    for (const el of [coinMult, tickMult, speed]) {
      const min = +el.min, max = +el.max;
      el.style.setProperty('--pct', (((+el.value - min) / (max - min)) * 100) + '%');
    }
    coinVal.textContent = '×' + (+coinMult.value).toString().replace(/\.0$/, '');
    tickVal.textContent = '×' + (+tickMult.value).toString().replace(/\.0$/, '');
    const sp = +speed.value;
    speedVal.textContent = (sp === 1 ? 'normal' : sp + '×');
    speedVal.style.color = sp > 1 ? 'var(--green)' : sp < 1 ? 'var(--red)' : '';
  }

  function commit() {
    send({ type: 'set', settings: {
      enabled: enabled.checked,
      coinMult: +coinMult.value,
      tickMult: +tickMult.value,
      godMode: godMode.checked,
      oneTap: oneTap.checked,
      speed: +speed.value,
    }});
  }
  for (const el of [enabled, godMode, oneTap]) el.addEventListener('change', commit);
  for (const el of [coinMult, tickMult, speed]) el.addEventListener('input', () => { paintSliders(); commit(); });

  // ── status / log ───────────────────────────────────────────────────
  function setRun(active) {
    const pill = dot.parentElement;
    pill.classList.toggle('run', !!active);
    if (active) status.textContent = 'IN RUN';
    else if (!pill.classList.contains('off')) status.textContent = 'READY';
  }
  function setStatus(text) { status.textContent = text; }

  function renderLog(lines) {
    logbox.innerHTML = '';
    for (const l of lines.slice(-12)) {
      const d = document.createElement('div');
      d.className = 'logline';
      d.textContent = l;
      logbox.appendChild(d);
    }
    logbox.scrollTop = logbox.scrollHeight;
  }

  // ── tabs ───────────────────────────────────────────────────────────
  for (const tab of document.querySelectorAll('.tab')) {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach((t) => t.classList.remove('on'));
      tab.classList.add('on');
      document.querySelectorAll('.pane').forEach((p) => p.classList.add('hidden'));
      $('pane-' + tab.dataset.tab).classList.remove('hidden');
    });
  }

  // ── drag (bridge moves the iframe) ─────────────────────────────────
  // Batch moves to one message per animation frame — per-pixel messages
  // make the iframe stutter.
  let dragAcc = null, dragRaf = 0;
  dragbar.addEventListener('pointerdown', (e) => {
    dragAcc = { x: e.clientX, y: e.clientY };
    dragbar.setPointerCapture(e.pointerId);
  });
  dragbar.addEventListener('pointermove', (e) => {
    if (!dragAcc) return;
    dragAcc.dx = (dragAcc.dx || 0) + (e.clientX - dragAcc.x);
    dragAcc.dy = (dragAcc.dy || 0) + (e.clientY - dragAcc.y);
    dragAcc.x = e.clientX; dragAcc.y = e.clientY;
    if (!dragRaf) {
      dragRaf = requestAnimationFrame(() => {
        dragRaf = 0;
        if (dragAcc && (dragAcc.dx || dragAcc.dy)) {
          send({ type: 'drag', dx: dragAcc.dx, dy: dragAcc.dy });
          dragAcc.dx = 0; dragAcc.dy = 0;
        }
      });
    }
  });
  const dragEnd = () => { dragAcc = null; if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; } };
  dragbar.addEventListener('pointerup', dragEnd);
  dragbar.addEventListener('pointercancel', dragEnd);

  hideBtn.addEventListener('click', () => send({ type: 'hide' }));

  $('resetBtn').addEventListener('click', () => {
    applySettings({ enabled: true, coinMult: 3, tickMult: 3, godMode: false, oneTap: false, speed: 1 });
    commit();
  });

  // ── pokémon browser ────────────────────────────────────────────────
  fetch('dex.json').then((r) => r.json()).then((list) => {
    dex = list;
    renderMons();
  }).catch(() => { monlist.innerHTML = '<div class="more">dex.json failed to load</div>'; });

  search.addEventListener('input', renderMons);
  sortSel.addEventListener('change', renderMons);
  for (const chip of document.querySelectorAll('#filters .chip')) {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#filters .chip').forEach((c) => c.classList.remove('on'));
      chip.classList.add('on');
      filter = chip.dataset.f;
      renderMons();
    });
  }

  function filtered() {
    const q = search.value.trim().toLowerCase();
    let out = dex.filter((m) => {
      if (filter === 'leg' && !m.leg) return false;
      if (filter === 'starter' && !m.starter) return false;
      if (q && !(m.name.toLowerCase().includes(q) || String(m.dex) === q)) return false;
      return true;
    });
    const sort = sortSel.value;
    if (sort === 'bst') out = out.slice().sort((a, b) => (b.bst || 0) - (a.bst || 0));
    else if (sort === 'hp') out = out.slice().sort((a, b) => (b.hp || 0) - (a.hp || 0));
    else if (sort === 'spd') out = out.slice().sort((a, b) => (b.spd || 0) - (a.spd || 0));
    else if (sort === 'name') out = out.slice().sort((a, b) => a.name.localeCompare(b.name));
    return out;
  }

  function renderMons() {
    if (!dex.length) return;
    const out = filtered();
    const cap = 60;
    monlist.innerHTML = out.slice(0, cap).map((m) =>
      `<div class="mon" data-dex="${m.dex}">
        <span class="dex">#${String(m.dex).padStart(4, '0')}</span>
        <span class="nm">${m.leg ? '<span class="star">★</span>' : ''}<span>${shinyMode ? '✨ ' : ''}${m.name}</span>
          ${m.starter ? '<span class="tag st">ST</span>' : ''}</span>
        <span class="bst">${m.bst || ''}</span>
        <span class="spawn">＋</span>
      </div>`).join('')
      + (out.length > cap ? `<div class="more">… ${out.length - cap} more — refine the search</div>` : '');
  }

  monlist.addEventListener('click', (e) => {
    const row = e.target.closest('.mon');
    if (!row) return;
    const dexId = +row.dataset.dex;
    send({ type: 'queue-add', dex: dexId, shiny: shinyMode });
    row.classList.add('sent');
    const mark = row.querySelector('.spawn');
    if (mark) { mark.textContent = '✓'; mark.classList.add('done'); }
    setTimeout(() => { row.classList.remove('sent'); if (mark) { mark.textContent = '＋'; mark.classList.remove('done'); } }, 1200);
  });

  // ── spawn boxes (cloud: direct save · guest: local save) ───────────
  function spawnMoney(add) {
    mAdd.textContent = 'spawning…'; tAdd.textContent = 'spawning…';
    send({ type: 'direct-money', add });
    setTimeout(() => { mAdd.textContent = 'Spawn'; tAdd.textContent = 'Spawn tickets'; }, 2500);
  }
  mAdd.addEventListener('click', () => {
    const coins = Math.floor(+mCoins.value || 0);
    if (coins > 0) spawnMoney({ coins });
  });
  tAdd.addEventListener('click', () => {
    const t1 = Math.floor(+mT1.value || 0);
    const t10 = Math.floor(+mT10.value || 0);
    if (t1 > 0 || t10 > 0) spawnMoney({ t1, t10 });
  });

  // ── shiny mode chip ────────────────────────────────────────────────
  shinyChip.addEventListener('click', () => {
    shinyMode = !shinyMode;
    shinyChip.classList.toggle('on', shinyMode);
  });

  // ── mode badge ─────────────────────────────────────────────────────
  function setMode(m) {
    mode = m;
    modeBadge.textContent = m === 'cloud' ? '☁ account' : '👤 guest';
  }

  // ── boot ───────────────────────────────────────────────────────────
  send({ type: 'get' });
  send({ type: 'mode' });
  paintSliders();
})();

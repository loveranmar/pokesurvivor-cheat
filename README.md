<h1 align="center">PokéSurvivor Cheats</h1>

<p align="center">
  <strong>A cheat menu for pokesurvivor.com — spawn coins, tickets and any Pokémon, and never die.</strong>
</p>

<p align="center">
  <img src="docs/widget.png" alt="The cheat menu over the game hub" width="800" />
</p>

---

## What is this?

A Chrome extension (Manifest V3) that adds a draggable cheat menu to [PokéSurvivor](https://pokesurvivor.com), the Pokémon survivor-like. Type an amount, hit spawn, and it's in your account — no run required. The menu sits in the corner of the game like it belongs there.

## Features

- **Spawn coins** — type any amount, hit spawn. Written straight into your cloud save.
- **Spawn tickets** — separate boxes for single tickets and 10× tickets.
- **Spawn any Pokémon** — searchable dex of all 1025, with filters for legendaries and starters. Click a row and it's yours; toggle shiny mode to get the ✨ version.
- **God mode** — your HP never drops during a run.
- **One-tap** — normal mobs die on contact, bosses melt in about three hits.
- **Game speed** — slider from 0.25× to 5×. Scales the game's own simulation clock while a run is active, so 5× really finishes the run five times faster.
- **Run bonus** (optional) — inflates the coins and tickets a run claims when it ends, using the game's own payout formula so the claim stays internally consistent.

## Install

**From the release (easiest):** grab `pokesurvivor-cheats.crx` from the
[Releases page](../../releases), then drag it onto `chrome://extensions`.
Chrome needs Developer Mode toggled on first (top-right of that page).

**From source:**

```bash
# clone the repo
git clone https://github.com/loveranmar/pokesurvivor-cheat.git
cd pokesurvivor-cheat

# build the .crx (creates keys/key.pem on first run — keep it, it pins your extension ID)
npm install crx
node build-crx.js
```

Then open `chrome://extensions`, enable Developer Mode, and either drag the built
`.crx` in or use **Load unpacked** and pick the `extension/` folder.

## Using it

Open [pokesurvivor.com](https://pokesurvivor.com) — the menu appears in the top-left
(**Alt+Shift+P** shows/hides it). Log into your cloud account first; spawns write to
the account's server save, not local storage.

| Tab | What's in it |
|-----|--------------|
| Economy | Spawn coins · Spawn tickets |
| Pokémon | Searchable dex · legendary / starter filters · shiny mode |
| OP | God mode · One-tap · game speed slider |
| Extras | Run-end bonus multipliers · reset settings |

The first spawn of a session may ask the game's own "verify you are human" check —
click it once and everything after that goes through without asking.

## How it works (short version)

The economy is server-authoritative, so nothing is faked client-side. The extension
captures the game's own auth token, reads the server save, mutates a copy (coins,
tickets, owned Pokémon), and writes it back with the same headers the game uses —
plus a fallback that piggybacks the mutation onto the game's own autosave if a direct
write is blocked. In-run cheats (god mode, one-tap, speed) work on the live game
state instead: the speed hack drives the game's `requestAnimationFrame` clock, the
rest pin entity HP through the game's own array processing.

Settings persist in `chrome.storage.local`. The extension never touches the
leaderboard submission or co-op traffic — those have their own anti-cheat.

## Disclaimer

Use on a throwaway account, or at least don't be surprised. This is a fan-game and
the server drops claims it doesn't like — but repeated obvious abuse can get an
account flagged.

## License

[MIT](LICENSE) — do whatever, just don't sell it as your own cheat menu.

---

<p align="center">
  Built by <a href="https://github.com/loveranmar">@loveranmar</a>
</p>

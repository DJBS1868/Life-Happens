# Turbo Tiles — Arcade Rhythm Racer

Piano tiles meets street racing. Smash the glowing keys the instant they cross the strike line, keep your combo alive and leave Viper and the pack behind on a neon night sprint.

Built with plain HTML, CSS, Canvas and the Web Audio API — no frameworks, no build step, no external runtime dependencies.

## Play

- **Desktop / mobile browser:** open `index.html` directly, or serve this folder with any static server, e.g. `python3 -m http.server 3002`.
- **Platform launcher:** run `./start.sh` (the OMGithub preview serves the folder on `PORT`, default `3002`).

## Controls

| Action | Keyboard | Touch / mouse |
| --- | --- | --- |
| Hit a lane | `D` `F` `J` `K` or `1` `2` `3` `4` | Tap the lane (or the key itself) as it crosses the strike line |
| Start / restart | `Enter` or `Space` | START RACE / RACE AGAIN / TRY AGAIN |
| Pause / resume | `P` or `Esc` | Pause button in the HUD |
| Mute | `M` | Sound button in the top bar or HUD |
| How to play | Open the `?` button in the top bar | Tap the `?` button in the top bar |

## How it works

- **72 keys, 9 phrases, 120 → 152 BPM.** The chart and the synthwave soundtrack are generated procedurally and share one timeline, so every beat you hear lines up with a key.
- **Timing grades:** `PERFECT` (±60 ms), `GREAT` (±110 ms), `GOOD` (±200 ms). Every hit adds score and builds the combo multiplier (+0.5× every 10 hits) and nitro.
- **Three shields.** A missed key or an empty-lane tap during the run costs a shield. Lose all three and the run is over. Countdown taps are free.
- **Beat the pack.** Your progress is measured against Viper (97%), Nyx (90%) and Bolt (85.5%) on the live grid. Finish the sprint and you take 1st place.
- **Rank & records.** Rank is based on weighted accuracy — `S` (90%+, no misses or wrong taps), `A` (80%+), `B` (65%+), `C`. Best score, best combo and race wins are stored in `localStorage`.
- **Fully responsive.** Three-column broadcast layout on desktop, full-screen stage on portrait phones, compact landscape layout, and reduced-motion support.

## Project layout

| File | Purpose |
| --- | --- |
| `index.html` | Landing page, stage, HUD, overlays, help modal |
| `styles.css` | Synthwave design system and responsive layouts |
| `game.js` | Canvas renderer, chart, gameplay, input, HUD and persistence |
| `audio.js` | Procedural Web Audio soundtrack, engine and SFX |
| `assets/fonts/` | Locally bundled Barlow Condensed + Space Grotesk webfonts |
| `screenshots/` | Desktop, mobile and landscape captures from browser QA |

## Rendering & performance notes

- The sky, city, road, grid and lighting are painted once into an offscreen backdrop per resize.
- Scenery (palms, light poles), the player car and all glow sprites are pre-rendered; curbs and lane dashes are batched into a few paths per frame.
- Audio is scheduled ahead of time against `AudioContext.currentTime`, which also drives the game clock so timing stays locked to the music.

## QA

Verified in Chromium (Playwright) across desktop, portrait mobile and landscape mobile:

- Full 72-key perfect runs and 2-miss runs finish with the expected place, rank, score and records.
- Real keyboard events (`D F J K`, `1 2 3 4`), real mouse clicks on every lane and synthesized touch taps all register hits.
- Pause / resume / restart (keyboard and buttons), help modal, mute, reload persistence and the wrecked → retry flow.
- Mid-run viewport resizes, 2× mobile backing store, reduced-motion mode, no console errors.

A debug surface is exposed at `window.__turboTiles` (`game`, `chart`, `startGame`, `tapLane`, `pauseGame`, `resumeGame`, `returnToIdle`) for automated checks.

---

<!-- omgithub:readme:start -->
## 🚀 Build, play, and remix with OMGithub

**Remixed using [OMGithub.com](https://go.ondev.store/).**

[![OMGithub](https://img.shields.io/badge/OMGithub-Open%20project-orange?style=for-the-badge)](https://go.ondev.store/DJBS1868/Life-Happens)
[![GitHub](https://img.shields.io/badge/GitHub-Source-181717?logo=github&style=for-the-badge)](https://github.com/DJBS1868/Life-Happens)

- 🎮 [Open the project](https://go.ondev.store/DJBS1868/Life-Happens).
- ✨ [Remix this project](https://go.ondev.store/DJBS1868/Life-Happens?remix=1).
- 💻 [Explore the source](https://github.com/DJBS1868/Life-Happens).
- 🛠️ [Check build runs](https://github.com/DJBS1868/Life-Happens/actions).
- 🐛 [Report an issue](https://github.com/DJBS1868/Life-Happens/issues).
- 👤 [Explore the creator's projects](https://go.ondev.store/DJBS1868).
- 🌍 [Create with OMGithub](https://go.ondev.store/).
- 🧬 [Explore the remix source](https://github.com/DJBS1868/Life-Happens).
<!-- omgithub:readme:end -->

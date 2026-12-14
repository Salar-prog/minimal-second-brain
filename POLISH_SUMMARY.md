# Polish Summary — Second-Brain App

## Phase: Repo polish (structure cleanup, docs/pitch/slides/video)

### Completed Work
- **App MVP + all post-MVP**: search/today/UI/verify/CLAIM/README, graph, enrich+backfill+links (`17f5e3a`), settings + re-embed queue (`bd5c444`), LLM-weaved quote (`95cd54a`), ollamaState fix (`0723241`). Gate: 29/29 tests, `verify.mjs` ok.
- **Polish milestone 1 committed** `6f9d3f7`: cleanup, package.json metadata, LICENSE, README rewrite (badges, offline-ladder table, API table, dev section, `media/launch.mp4` video placeholder), PITCH.md.
- **Slides deck committed** `8c8622f` (`docs/slides/index.html`, inline JS parsed OK via `node --check` on extracted script).
- **Composition-brief.md written** — creative contract for Hyperframes brag video.
- **4 scene compositions created** in `brag-output-2026-12-14-060625/composition/compositions/`.

### Active Work
- **Brag/Hyperframes video** — `brag-output-2026-12-14-060625/` needs: fix check errors, render to `media/launch.mp4`, copy music/SFX assets, commit video + CI → add to `.gitignore`, push remote, tag `v0.1.0`, release.
- **CI** — `.github/workflows/ci.yml` written (Node 24, no install, `node --test "test/*.test.mjs"` + `node verify.mjs`) but NOT yet committed.
- **Remote polish** — not started.

### Blocked
- None currently; all composition errors are fixable.

---

## Brag / Hyperframes Video — Issues to Fix

### 1. File Placement
- Scene files at `brag-output-2026-12-14-060625/compositions/sceneX.html` must move to `brag-output-2026-12-14-060625/composition/compositions/`
- `index.html` already references `compositions/sceneX.html` relative to the composition root.

### 2. index.html — Add `data-composition-id` on scene hosts
- Root `<div id="root">` has `data-composition-id="main"` ✓
- Each scene host `<div data-composition-src="compositions/scene1.html">` needs `data-composition-id="scene1"` (matching the scene file's inner root id).

### 3. Font: Gelasio
- "Geliaio" is a typo; must spell "Gelasio" correctly OR add a Google Fonts `<link>` in `<head>`.
- The renderer auto-resolves bundled fonts; Gelasio is not in that list, so either:
  - Add `<link href="https://fonts.googleapis.com/css2?family=Gelasio&display=swap" rel="stylesheet">` in index.html `<head>`, OR
  - Drop Ubuntu Mono / use a bundled/system font.

### 4. Scene timelines — use local time (0..duration), not global time
Each sub-composition's GSAP timeline runs from local 0 to `data-duration`. Current scripts use global times (4.0, 9.0, 15.0) which map to wrong absolute positions.

**Fix**: Use local times within each scene:
- Scene 1: `data-start="0" data-duration="4"` → timeline 0..4
- Scene 2: `data-start="4" data-duration="5"` → timeline 0..5
- Scene 3: `data-start="9" data-duration="6"` → timeline 0..6
- Scene 4: `data-start="15" data-duration="5"` → timeline 0..5

### 5. Drop CSS `animation: pulse` — not seek-safe
The `● online::after` pulse animation runs on wall-clock time. In a seek-accurate renderer, it won't sync. Either:
- Drive the dot via GSAP timeline, OR
- Remove the animation and keep a static green dot (simpler, more reliable).

**Ponytail choice**: Remove the CSS `animation`; keep the pill dot as a static colored dot. The online/offline flip is the dramatic moment; no need for looping pulse.

### 6. Replace `tl.call()` DOM mutations with crossfade
Current code mutates `pill.className` and `textContent` via `tl.call()` — not deterministic across seeks. Instead:
- Pre-render both states (online + offline) as overlapping elements
- Animate only opacity with GSAP `fromTo`
- Or: use two `<p>` tags with `position: absolute; inset: 0` and toggle their visibility via CSS class that GSAP toggles via `call` on a **single direction** (forward-only render). Since Hyperframes renders forward-only, a single `call` that sets `pill.className` IS safe — BUT the `textContent` tween is NOT safe because GSAP doesn't tween textContent.

**Fix for the pill flip** (scene 3): 
- Have two `<p id="pill-online" class="pill online">● Ollama online</p>` and `<p id="pill-offline" class="pill offline">○ Ollama offline</p>` both `position: absolute; inset: 0` overlapping.
- Start with online visible, opacity 1; at the flip moment, tween online → opacity 0 and offline → opacity 1 simultaneously.
- No `textContent` tweens needed since both elements have the text statically.

### 7. Remove `data-var-text` attributes
Not a Hyperframes variable mechanism. Variables are declared via `data-composition-variables` on `<html>` or `data-variable-values` on hosts. Since we're not using the variable system, strip these.

### 8. Fix Scene 4 h1 text
Per the brief: h1 should say "the whole brain, one portable file", NOT duplicated "Zero cloud · zero keys · zero build step".

### 9. Fix ink-on-paper styling
- `.page` background is white `#ffffff`; grade buttons have `color:#fff` → invisible on white
- `.grade` buttons need `color:#171717` (ink) on transparent/white background, OR give them a background color
- `.batch h2` on white page needs visible text color
- `.pill` is fine (black background, white text)
- `.streak b {color:#171717}` is correct (ink on paper)

### 10. Add audio clips
Per the audio reference:
- Music: `<audio id="bg-music" data-start="0" data-duration="20" data-track-index="10" data-volume="0.35" src="assets/music/happy-beats-business-moves-vol-10-by-ende-dot-app.mp3"></audio>`
- SFX: two soft ticks — one on the pill flip (~9.3s), one on the outro quiet hit (~18.5s)
- Copy SFX files from skill assets into `composition/assets/sfx/`
- Reference them as `<audio id="sfx-pill-tick" data-start="9.3" data-duration="0.15" data-track-index="11" data-volume="0.65" src="assets/sfx/interface/drop_001.ogg"></audio>` etc.

### 11. Frame 0 thumbnail
Scene 1 currently fades in "Note apps die with the network." from opacity 0. Frame 0 would show blank paper. To have a good poster:
- Make the hook line visible at local t=0 (remove the fade-in-from-0, or start with opacity 1)
- The mono label "second-brain · local-first" at bottom-left also visible from t=0

### 12. Beat-aligned SFX
Per the brief and vol-10 cues (18.01s strong, 18.55s strong):
- SFX on pill flip at ~9.3s — not beat-locked (it's a dramatic moment, held, not beat-snapped per the plan)
- SFX on outro quiet hit near 18.5s — align to the strong cue at 18.55s with `// beat-locked` comment
- Prefer 2-3 subtle SFX total for "polished" tone

---

## Fix Checklist (run `npx hyperframes check .` after each fix)

### index.html fixes
- [ ] Add `data-composition-id="scene1"` etc. on scene host divs
- [ ] Add Google Fonts `<link>` for Gelasio + Ubuntu Mono (or drop Gelasio)
- [ ] Add `<audio>` element for music bed with data attributes
- [ ] Add `<audio>` elements for SFX with data attributes
- [ ] Remove `data-var-text` attributes from all scene files
- [ ] Fix scene timeline animations to use local time (0..duration)
- [ ] Replace CSS `animation: pulse` with static dot or GSAP-driven

### Scene 1 (Hook, 4s) fixes
- [ ] Make hook line visible at t=0 (remove fade-from-0 or start at opacity 1)
- [ ] Make mono label visible at t=0
- [ ] Remove `data-var-text` attributes

### Scene 2 (Today view, 5s) fixes
- [ ] Fix `.grade` button text color (ink #171717 on white/transparent)
- [ ] Fix `.batch h2` text color
- [ ] Remove `data-var-text` attributes
- [ ] Fix timeline to local times
- [ ] Remove `tl.call()` if used for DOM mutation

### Scene 3 (Kill, 6s) fixes
- [ ] Replace pill-flip `tl.call()` with crossfade of two overlapping `<p>` elements
- [ ] Remove `textContent` from GSAP tweens
- [ ] Fix `.grade` button text color
- [ ] Remove `data-var-text` attributes
- [ ] Fix timeline to local times
- [ ] Ensure caption "Kill the model. Keep the memory." fades in seek-safely

### Scene 4 (File + outro, 5s) fixes
- [ ] h1: change to "the whole brain, one portable file"
- [ ] Fix `.grade` / `.batch` styling if any carries over
- [ ] Remove `data-var-text` attributes
- [ ] Fix timeline to local times
- [ ] Ensure outro lines visible at correct times

### Audio fixes
- [ ] Copy music asset to `composition/assets/music/` (already done)
- [ ] Copy 2 SFX files to `composition/assets/sfx/`
- [ ] Add `<audio>` clips in index.html with correct data attributes
- [ ] Set volumes: music ~0.35, SFX ~0.65

### After all fixes
- [ ] Run `npx hyperframes check .` — zero errors (warnings ok if info-only)
- [ ] Run `npx hyperframes render` → output to `media/launch.mp4`
- [ ] Bake frame 0 as good poster (hook line visible)
- [ ] Commit CI + video + `brag-output*/` → add to `.gitignore`
- [ ] Push remote, `gh repo edit --description`, tag `v0.1.0`, release

---

## Risks & Notes
- **Ponytail**: Minimal diffs, one self-check per non-trivial change. Drop anything that doesn't directly fix a check error or enable the render.
- **CSS animations**: The `pulse` keyframe animation is the biggest seek-unsafe element; dropping it is the safest fix.
- **`textContent` tweens**: GSAP does not animate textContent; this will silently fail or produce NaN. Crossfade two static elements instead.
- **Global vs local timeline time**: This is the most common gotcha in Hyperframes sub-compositions. Double-check every `tl.fromTo(..., 4.0)` → should be `tl.fromTo(..., 0)` (local) since the host `data-start` positions it on the main timeline.
- **Audio volume**: Music at 0.35 is "normal"; SFX at 0.65 is per the polished tone guide. Do not exceed 0.5 on music.
- **Frame 0 poster**: Ensure the first frame of the video shows visible text (hook line), not blank paper. This matters for the GitHub README `<video>` embed preview.
# Hyperframes Composition Brief: second-brain

## Objective
Create a short launch-style brag video for second-brain — a local-first second
brain (Node sidecar + SQLite + Ollama, no cloud, no keys, no build step).

## Output
- Composition directory: `brag-output-2026-12-14-060625/composition/`
- Rendered video: `brag-output-2026-12-14-060625/brag.mp4`
- Format: landscape — 1920x1080
- Duration: 20 seconds

## Source Material
- Project root: `/home/a/projects/experiment/second-brain`
- Primary files read: `index.html` (paper/ink UI, :root vars
  `--paper:#ffffff --ink:#171717 --hair:#e4e4e4 --muted:#71717a`),
  `README.md` (feature + offline-ladder copy), `serve.mjs` routes,
  `PITCH.md`, `CLAIM.md`
- Product name: second-brain
- Tagline / strongest claim: "Kill the model. Keep the memory." — with
  Ollama down the app degrades (keyword search, verbatim quote), it doesn't stop
- Key UI or visual moment to recreate: the Today view — weaved quote card with
  mode/source line, due-batch card with grade pills, streak counter, and the
  `● Ollama online / ○ offline` status pill; the kill-Ollama flip is the
  centerpiece
- Copy that must appear verbatim:
  - "Note apps die with the network."
  - "This one doesn't."
  - "weaved · 2 notes: onboarding · billing"
  - "semantic" → "keyword"
  - "weaved" → "verbatim"
  - "● Ollama online" → "○ Ollama offline"
  - "Kill the model. Keep the memory."
  - "the whole brain, one portable file"
  - "zero cloud · zero keys · zero build step"
  - "github.com/Salar-prog/minimal-second-brain"

## Creative Direction
- Tone preset: polished
- Creative direction: quiet premium product film in the app's own
  paper/ink monochrome
- Interpretation: few scenes, longer holds, type-driven; motion is slow
  pushes and clean flips; the kill-Ollama flip is the one fast moment
- Angle: kill the model, keep the memory — the whole pitch lives in one
  claim: cloud note apps die with the network; this one is a file you own
- Hook: two ink-serif lines on paper: "Note apps die with the network."
  beat, "This one doesn't." + tiny mono label "second-brain · local-first"
- Outro / punchline: "zero cloud · zero keys · zero build step" + repo URL
- Avoid:
  - generic SaaS language
  - abstract filler visuals (particles, gradient washes)
  - unrelated visual redesign (this is paper/ink editorial, not SaaS purple)

## Visual Identity
- Background: `#ffffff` (paper); one ink `#171717` scene at the outro
- Text: `#171717` on paper; `#ffffff` on ink
- Accent: `#16A34A` green only on the `● online` status dot; `#71717a`
  muted for labels; `#e4e4e4` hairlines
- Display font: Gelasio (serif, Google Fonts) — matches the shipped slide deck
- Body font: Ubuntu Mono for labels/meta; system sans for the UI recreation
- Visual references from the project: index.html Today view (quote card,
  grade pills Again/Hard/Good/Easy, streak chip, pill buttons), the
  `#171717` black pill with white text

## Storyboard
Use the storyboard in `brag-output-2026-12-14-060625/brag-plan.md` as the
creative contract.

Scene summary:
1. Hook — 4s — "Note apps die with the network." / "This one doesn't." / "second-brain · local-first"
2. The Today view — 5s — recreated quote card (weaved, sources), due-batch card, streak, `● Ollama online`
3. The kill — 6s — status pill flips to `○ Ollama offline`; mode badges flip semantic→keyword, weaved→verbatim; caption "Kill the model. Keep the memory."
4. The file + outro — 5s — `brain.db` file card, "the whole brain, one portable file", "zero cloud · zero keys · zero build step", repo URL

## Audio
- Audio role: sparse professional accents over a quiet warm bed
- Audio arc: music fades in under the hook, steady through the UI scenes,
  one tick on the kill-Ollama flip, quiet final hit under the outro line,
  music resolves and fades out
- Music: `assets/music/happy-beats-business-moves-vol-10-by-ende-dot-app.mp3`
- Music treatment: subdued bed (~25–35% volume), fade in at 0s, hold through
  the kill beat, fade out over the last ~1.5s under the URL hold
- Music cue guidance: bundled preset
  `happy-beats-business-moves-vol-10-by-ende-dot-app.music-cues.json`
  (~110 BPM; strong cues at 18.01s/18.55s). Restraint note: polished/quiet
  film — no beat-snapped text reveals; cues are optional hints, ignore when
  they hurt readability or pacing
- Audio-reactive treatment: none — monochrome paper aesthetic, no reactive
  glow/equalizer elements
- Audio-coupled moments:
  - status-pill flip (online→offline) — the one dramatic tick, loudest SFX in the video
  - quote-card settle — one soft card tick
  - "zero cloud · zero keys · zero build step" — quiet final hit
- SFX selection guidance: soft ticks only; no whooshes, risers, or
  typing-tick spam; SFX land at the same timestamp as the visual motion
- SFX analysis guidance: use the skill's SFX analysis if available; prefer
  low high-frequency-risk files for the polished ticks
- Exact SFX choice: Hyperframes decides filenames, timestamps, density,
  volume based on the implemented animation
- Audio files: music already copied to `composition/assets/music/`

## Hyperframes Instructions
Load the composition-building Hyperframes skills (`hyperframes` — contract +
`data-*` timing + `references/format.md` + `references/motion.md` +
`references/look.md`; `hyperframes-registry`; `media-use`;
`hyperframes-cli`). /brag is its own workflow: skip the hyperframes
storyline step (no `references/types/*`, no `SPEC.md`); the brag plan and
this brief replace it, including the LOOK line. `hyperframes check` is the
single gate before render. Keep creation and rendering local.

Requirements:
- Show the recreated Today view (real UI element from the project).
- Keep all text readable in the final render (hold times per
  brag-plan.md's reading floors).
- Total duration 15–25 seconds (plan: 20s).
- Include the music bed + sparse SFX layer as specified.
- Exact SFX chosen after the visual animation exists.
- Music cue metadata treated as optional timing hints.
- Audio-reactive: skipped intentionally (monochrome editorial look; no
  reactive glow/waveform elements) — documented here per the brief.
- Beat lock: if a sequential card/stat reveal exists, snap small events
  to the vol-10 beat grid (±0.10s) with `// beat-grid` comments; lock at
  most 1–3 major moments to strong cues with `// beat-locked`; choose
  natural timing when readability demands it (the kill-flip sequence is
  held, not beat-snapped, per the plan).
- Run `npx hyperframes check` in the composition directory before render.

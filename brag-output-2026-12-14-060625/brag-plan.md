# Brag Plan: second-brain

## What is this app?
A local-first second brain: one Node 24 sidecar, one portable SQLite file (`brain.db`),
local Ollama for embeddings/chat. Capture notes, semantic search, FSRS spaced
repetition, a note graph, and an LLM-weaved quote of the day — and when Ollama is
down, everything degrades instead of dying.

## The angle
The whole pitch lives in one claim: **kill the model, keep the memory.**
Cloud note apps die with the network; this one is a file you own and a brain that
degrades gracefully. The video shows the app working, kills Ollama mid-demo,
and shows it keep working. That moment — not any feature list — is the centerpiece.

## Hook (first 2–3 seconds)
Paper-white screen, giant ink-serif type slamming in on two lines:
"Note apps die with the network." — beat — "This one doesn't."
Two short reads, each held ~1s+, quiet and confident. No logo, no preamble.

## Key moments (the middle)
- **The Today view, recreated**: the weaved quote of the day with its source line
  ("weaved · 2 notes: …"), the due-batch card below, the streak counter.
- **The kill**: status pill flips `● Ollama online` → `○ offline`; the search mode
  badge flips `semantic` → `keyword`; the quote swaps weaved → verbatim.
  The app never blinks. One caption lands it: "Kill the model. Keep the memory."
- **The file**: `brain.db` shown as the whole brain — notes, cards, lenses,
  links, settings in one portable file.

## Outro / punchline
"Zero cloud. Zero keys. Zero build step." then the repo URL, held for reading.

## User flow worth showing
Capture a thought (Ctrl+K overlay) → search it back in your own words
(semantic hit) → kill Ollama → same app, degraded, still working.
The kill-Ollama beat is the flow's climax and the video's centerpiece.

## Tone
- Preset: polished
- Creative direction: quiet premium product film — the app's own paper/ink
  monochrome aesthetic, held with confidence, no hype
- Interpretation: fewer scenes, longer holds; type-driven; motion is a slow
  push or a clean flip, never a bounce; the kill-Ollama flip is the only
  fast moment in the video.

## Format: landscape — 1920x1080
## Duration: 20s

## Visual identity (from the project)
- Background: `#ffffff` (paper)
- Accent: `#171717` (ink) — monochrome; success green `#16A34A` used only
  on the `● online` dot
- Text: `#171717` on paper, `#ffffff` on ink (inverted scenes only)
- Display font: Gelasio (serif, editorial — matches the shipped slides)
- Body font: Ubuntu Mono (labels/meta), system sans for UI recreation
- Strongest visual element: the app's Today view (quote card + due batch +
  streak) and the status-pill flip; recreate its exact paper/ink, hairline
  `#e4e4e4`, pill-button look (index.html :root vars)

## Share copy (draft)
One file is the whole brain: second-brain is a Node sidecar + SQLite + local
Ollama. Kill the model and it still works. No cloud, no keys, no build step.

## Audio direction
- Role: sparse professional accents over a quiet warm bed — the video is
  mostly type on paper; audio supports, never competes
- Music: `happy-beats-business-moves-vol-10-by-ende-dot-app.mp3` at a
  subdued volume (background bed, ~25–35%), fade in over the hook,
  hold through the kill beat, fade out on the outro
- Music treatment: start at 0s low, swell subtly into the kill-Ollama
  scene; no beat-drops, no hard transitions
- Music cue guidance: preset file read (vol-10, ~110 BPM). Strong cues at
  18.01s / 18.55s — but our outro is ~16–20s; use the beat grid around
  15.3–18s for the outro reveal if it helps, otherwise ignore cues
  (restraint note: this is a polished/quiet film — no beat-snapped
  reveals, cues are optional timing hints only)
- Audio-reactive treatment: none — monochrome paper aesthetic, no reactive glow
- SFX posture: sparse; one soft tick on the status-pill flip
  (online→offline), a soft card tick when the quote card settles
- Audio-coupled moments: the pill flip is THE audio-coupled moment;
  the outro line can land on a quiet final hit
- Restraint rule: no whooshes, no typing-tick spam, no risers; if the
  music fights the type, cut the music louder, not the SFX

## Storyboard

### Scene 1 — Hook — 4s
Paper white. Ink-serif lines slam in and hold: "Note apps die with the
network." (~1.2s settle) then, after a beat, "This one doesn't." (~1.5s hold).
A tiny mono label under the second line: "second-brain · local-first".
Sequential/interaction: none — two sequential text lines, each held to its
read floor.
Audio intent: quiet, curious; music bed fades in underneath.
Audio-coupled idea: none (type holds, no ticks).
Music: subdued bed, fade in.
Transition mood: soft crossfade → Scene 2.

### Scene 2 — The Today view — 5s
Recreate the app's real Today view on paper: the weaved quote card
("…your quote of the day, woven by a local model"), source line
"weaved · 2 notes: onboarding · billing", a due-batch card with 3 grade
pills (Again/Hard/Good/Easy) and the streak counter "streak: 12".
Top-right: the status pill `● Ollama online` (green dot).
Sequential/interaction: yes — quote card settles first (soft card tick),
then the batch card, then the pill fades in. Each holds ~1s+; all stay on
screen until scene exit.
Audio intent: calm, product-show confidence.
Audio-coupled idea: one soft card tick on quote-card settle.
Music: subdued bed, steady.
Transition mood: clean → Scene 3.

### Scene 3 — The kill — 6s
Same Today view. The status pill flips: `● Ollama online` → `○ Ollama offline`
(ink outline, gray dot) with a soft tick. The search mode badge below the
search input area flips `semantic` → `keyword`. The quote's mode word
swaps `weaved` → `verbatim`. Nothing else moves — the batch and streak are
untouched. Big ink-serif line lands underneath: "Kill the model. Keep the
memory." (~1.5s hold — this is the video's punchline beat).
Sequential/interaction: yes — the three flips happen one after another
(~0.8s apart, held, not beat-snapped), then the caption lands.
Audio intent: the one dramatic moment — the tick on the pill flip, then a
quiet landing on the caption.
Audio-coupled idea: soft tick on each flip (pill first — loudest), caption
lands on a quiet hit.
Music: bed continues; optional subtle swell into the caption.
Transition mood: soft crossfade → Scene 4.

### Scene 4 — The file + outro — 5s
Ink background (the video's only dark scene): a `brain.db` file card in
paper colors — name, "4 KB · notes · cards · lenses · links · settings",
label "the whole brain, one portable file". Then the final line, mono:
"zero cloud · zero keys · zero build step" and the repo URL
"github.com/Salar-prog/minimal-second-brain" held ~1.5s for reading.
Sequential/interaction: file card settles, then the two lines below it,
each held to the read floor.
Audio intent: final, confident close; music resolves and fades out on the
URL hold.
Audio-coupled idea: quiet final hit under "zero cloud…".
Music: resolve + fade out.
Transition mood: hold to black (no transition — video ends).

**Music mood for this video:** subdued warm bed, polished-restraint
**Audio summary:** a quiet music bed under type-on-paper, one tick on the
kill-Ollama flip, and a final soft hit under the outro line.

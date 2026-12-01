# Mistake & pacing detection (P2)

Input: the **working transcript** (`transcript.txt` + `transcript.words.json`) that `transcribe-video` made from the de-silenced video (P2 step 1). Output: the flags in time order, in `<work>/flags.json`. Each flag:

```json
{
  "start": 41.2,
  "end": 47.8,
  "kind": "repeated_sentence",
  "excerpt": "so the way this works… so the way this works",
  "suggested_action": "cut",
  "why": "the sentence is restarted; the first attempt is incomplete"
}
```

- `"suggested_action": "cut" | "ramp" | "check"` (see **Three actions** below).
- `start` / `end` are seconds on the de-silenced timeline, from the word times in `transcript.words.json`. `start` is the start of the first flagged word. `end` is the end of the last flagged word.
- A `ramp` flag also has `"factor"`: the speed-up, 1.5 to 2 (1.5 when unsure).

Word times only find the span. They can be 150-500 ms off, so P2 moves each cut edge into measured silence before it cuts (see **Cut edges: snap into silence** below).

## Three actions

| `suggested_action` | When                             | What P2 does                                                                  |
| ------------------ | -------------------------------- | ----------------------------------------------------------------------------- |
| `cut`              | A clear mistake.                 | Cuts it, then shows a red marker at the seam. The user can say `restore N`.   |
| `ramp`             | A slow part. The words are fine. | Shows an amber suggestion. It speeds up only after the user says `apply N`.   |
| `check`            | An unsure spot.                  | Shows a blue suggestion. It becomes a cut only after the user says `apply N`. |

### Mistakes: `cut`

- **Repeated/restated sentence:** the same sentence (or near-duplicate, >~80% token overlap) said twice in a short window. See **Which instance to cut** below. Do NOT default to cutting the later mention.
- **Restarted sentence / false start:** an abandoned clause followed by a fresh start ("so if you... actually let me explain it differently").
- **Cut-off sentence + rephrase (subtle, easy to miss):** a sentence that **trails off incomplete**. It ends on a dangling article/preposition/auxiliary with no object or resolution ("do something with the… and that works now", "if I want to…", "so you can just…"), and it is **immediately followed by another sentence covering the SAME point, rephrased and complete**. There is usually NO explicit restart marker ("let me redo that"), so this hides in plain sight. **Cut the cut-off attempt; keep the complete rephrase.** Detection signal: a clause whose meaning is unfinished (grammatically dangling, or the demonstrated action is never named) sitting right before a fresh attempt at the same idea.
- **Repeated concept:** the same point made twice within a short window with no new information the second time.
- **Filler run:** a dense cluster of "um / uh / like / you know" with no content.
- **Non-speech sounds (cough / sneeze / throat-clear / sniff / loud breath / stray noise):** audible sound with **no clear words**. Always cut. Note: de-silence (P1) does NOT remove these (a cough is loud, so auto-editor keeps it), so they survive into the working copy and must be caught here. Detection signals: (a) the transcriber emits a bracketed/parenthetical non-speech token or `[BLANK_AUDIO]` (`[cough]`, `(sneezes)`, `(clears throat)`), or a garbled non-word; (b) `transcript.words.json` shows a multi-second gap between real words that de-silence did NOT remove, so a loud non-speech event sits in that gap. Before you cut a flagged gap, make sure that it is a sound and not a deliberate pause. If you are not sure, make it a `check`. The cut edges snap into the quiet around the sound (see **Cut edges**), so no speech is clipped.
- **Audible self-correction:** "wait, let me redo that", "scratch that", "ignore that", "let me start over". Cut from the prior sentence boundary to the restart.

### Draggy stretches: `ramp` (pitch kept)

- Long pauses-while-typing, slow step-by-step walk-throughs, repetitive setup, or any low-information span where the words are fine but the pacing drags.
- Ramp factor 1.5-2x (`factor`). Speech speed-ups keep the pitch (auto-editor `--set-speed-for-range`). Prefer a ramp over a cut when the content is wanted but slow.

### Unsure spots: `check`

- A span that can be a mistake or can be wanted content. For example: two takes where neither is clearly better, or a pause that can be on purpose.
- A `cut` with no silence at its edges. P2 turns it into a `check` (see **Cut edges**).
- Say in `why` what the user needs to look at.

## Which instance to cut (direction analysis, REQUIRED for every repeat)

A repeat almost always happens **because the first attempt was flawed**: the speaker fumbled it, said it incompletely, used the wrong word, trailed off, or it just didn't land, so they said it again better. So the redundant copy to remove is usually the **rough take**, which is often the EARLIER one. **Never reflexively cut the later mention.** For each detected repeat:

1. **Compare the takes on delivery quality:** completeness, correct terminology, fluency/confidence, and absence of vague trailing filler ("…you can do so like that", "…or whatever"). The take to KEEP is the clean one; the take to CUT is the flawed one.
2. **Decide the direction explicitly, before or after:**
   - If the first pass is the rough one (incomplete/fumbled) and the restatement is clean → **cut the preceding (earlier) span**, keep the later one.
   - If the first statement was clean and the later one is a throwaway tail restatement that adds nothing → **cut the later span**.
   - State the direction and the reason in the flag's `why`.
3. **Cut whole dependent clauses.** A follow-on that references the removed sentence (for example "and if you need them, you can do so like that" depends on the sentence naming "them") must be cut together with it, or it dangles.
4. **Completeness check on the KEPT take (critical, it catches cut-off + rephrase).** After choosing what to keep, verify the kept sentence is grammatically and semantically **complete**: it names its object and finishes its thought. If the take you were about to keep itself **trails off** ("do something with the… and that works now"), it is NOT the clean version. Extend the cut to remove it too, and keep the next, complete rephrase. When two+ attempts at the same idea appear in a row, keep the FIRST one that is actually complete and cut all the incomplete attempts before it.
5. **Seam check.** After the chosen cut, read the words immediately before and after the cut boundary together. They must flow as one continuous sentence/beat. If they don't, adjust the boundary to a clean sentence edge.

When the repeat is a 3rd+ standalone restatement of an already-well-stated line (pure redundancy, no better/worse take), cut whichever copy least disrupts flow, usually the standalone tail.

## Cut edges: snap into silence

A cut on a word time can clip a syllable or leave half a word. So P2 snaps every cut edge into measured silence with `scripts/snap-cuts.mjs` before it cuts. The script measures the audio level of the de-silenced video (a 10 ms RMS envelope) and moves each edge to the middle of the quietest run near it.

- **Silence** is about -55 dB or lower (`--silence-db -55`). A snapped cut has `silent: true` only when both edges are in silence.
- **Keep part of the pause.** An edge in the middle of a pause keeps about 0.2-0.5 s of that pause at the seam, so the speech rhythm stays natural.
- **Search windows.** The script searches each edge from 0.25 s before it to 0.25 s after it (`--window 0.25`). When you know where the pause around an edge is, give it as `winStart` or `winEnd` (`[from, to]` in seconds).
- **No silence, no cut.** When an edge has no silence near it, widen the window once (`--window 0.5`). If there is still no silence, do not cut. Make the flag a `check`. A stutter with no silence around it is not cut.
- **Short cuts.** In a cut shorter than 2 windows, both edges can snap into the same pause (`snapEnd <= snapStart`). Treat this like no silence: retry once with a smaller window, else make it a `check`.

## Rules

- **Conservative bias.** When unsure, make it a `check`, never a `cut`. Do not cut genuine content.
- **Order flags by start time**, so the markers get their numbers in time order.
- **How P2 bakes them.** Both go into the footage before the P3 final transcription, so the final word times match the edited video:
  - Cuts: `scripts/bake-cuts.mjs` (ffmpeg trim and concat at CRF 12), from the de-silenced copy, every round.
  - Ramps: auto-editor `--set-speed-for-range`, only after the user applies them, in one call after `done`.
- **Never use auto-editor `--cut-out` for cuts.** It reads the last range as an input file and re-encodes at low quality.

The cut review (`scripts/build-cut-review.mjs`) shows a seam as a red `#N CUT` panel with the removed words, a ramp as an amber `#N SPEED UP 1.5x` panel, and a check as a blue `#N CHECK` panel.

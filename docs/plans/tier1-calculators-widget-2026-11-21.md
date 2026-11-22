# Calculator widget redesign (Tier 1: clinical values)

Date: 2026-11-21. Named reviewer: Krishna. Design: board artboard "Wellness tools", section 2,
shown to Krishna on 2026-11-16. He asked for it to be built on 2026-11-21 ("fix it", against the
line "Calculator widget redesign: designed on your board, waiting for your OK").

## What changes

1. **Layout.** A tool list (round colour tile and name per tool), an inputs card, and one coloured
   answer panel. The layout follows the widget's own width: three columns from 980 px, inputs beside
   the answer from 620 px, stacked below that.
2. **Nothing is filled in.** Every field starts empty. Before, the widget opened with sample numbers
   (118/76 blood pressure, 7.2 h sleep, 65 kg, 170 cm, age 20) and showed a result nobody had typed.
   Now the answer panel shows its label and "Enter your details to see the result" until the numbers
   are valid. An error appears only once something has been typed.
3. **Heart-rate zones** are shown only when the person has typed both an age and a resting heart
   rate. The library falls back to age 20 and 72 bpm when they are missing; those stand-in values are
   no longer shown as the person's zones.
4. **Icons** come from the design system (`user`, `moon`, `heart-pulse`, `eye`, `droplet`,
   `alert-triangle`, `check-circle`, `info`) in place of `lucide-react`, so the phone app draws them too.

## What does not change

- The formulas and ranges in `src/core/clinical`.
- The wording of every band, context line, error and the disclaimer (`assist.calc.*`). One line is
  added: `assist.calc.empty` (en, te, hi).
- The very-high blood pressure line still says to get checked at the campus health centre and to
  call 112 with chest pain, a severe headache, or trouble seeing or speaking.
- No result is saved or sent. The calculators still run only on the device.

## Risks and checks

- A result must never appear from numbers the person did not type: covered by tests (empty start on
  all five tools; zones need typed age and heart rate).
- A single blood pressure reading is never called a diagnosis: existing test kept.
- Body and BMI keeps its own card inside the new frame; only its empty start changes.

## Not in this change

Saving a result to the student's record, and reminders. The clinical lead has not reviewed the
wording, which is unchanged from what is live.

# Plan: phone screens are app screens, not website pages

Status: **Direction approved by Krishna in chat, 28 Nov 2026 10:57 IST:** website pages are for the web view only; on a phone the intro, splash and sign-in are app screens (React Native style), designed differently from the web. Code may start. The sign-in part is Tier 1 (identity) and follows the already approved ladder (email, PIN, password).
Request (28 Nov 2026): on a phone, the intro and sign-in must be different from the web; no web-style landing pages in the mobile view; a real native-style view. The health calculators must not show a half-filled tile grid ("four on one side, Hydration alone on the other").

## What a phone shows today (found in the 28 Nov audit, 390 px wide)
- Signed-in students already get the phone frame (header, tab bar). Signed-out visitors and several public pages do not: /calculators, /wellness, /lab-tests, /campuses, /clinicians, /partnerships, /programs, /plans still draw the website's top bar (Discover, Wellness, Training, Lab tests, "Open my app"), wide marketing copy and footers.
- /calculators puts the tool picker in a two-column grid with one orphan tile (Hydration), then the form below it on the same page.
- /landing is blank (a lock loader that never resolves) while signed in.
- Sign-in on a phone still carries the Sign in / Create account tabs and hero slides.

## Proposal
1. **Signed out, phone width: app flow only.** Welcome (intro) -> Sign in or Create account. No website header, no marketing pages. One small link at the bottom of Welcome, "For campuses, clinicians and partners", opens the website pages for people who are not students.
2. **Phone sign-in.** A full-screen app screen: logo, one question (email), one button, small links as in the approved sign-in plan. No tabs, no hero slides, no footer. Same server rules; no API change.
3. **Calculators as app screens.** A single-column list: one row per calculator (icon, name, one line, chevron). Tap a row: a full screen with only that calculator and a back arrow. Same maths, same "saves nothing" rule. No grid, no orphan tile.
4. **Public pages a student uses on a phone (wellness, lab tests, shop, blog, news, support)** open inside the phone frame, as signed-in students already get, instead of the website layout.
5. **Fix /landing** so it never sits on a blank loader.
6. Desktop and tablet widths do not change.

## Needs your decision
a. Which phone-width public pages should stay as website pages (my suggestion: only the institution, clinician and partner pages, reached from the small link)?
b. Should a signed-out phone visitor be able to open the calculators and wellness without an account (they are public today)?
c. Do you want the same intro (Welcome) on the web, or a different one?

## Checks
Phone and web unit tests, the Playwright phone journeys, check-icons for each changed screen, te/hi strings, keyboard and screen reader order. One PR per area: sign-in (Tier 1), calculators, public pages in the phone frame.

Approved by: Krishna, 28 Nov 2026 (in chat). Decision a: marketing/website pages are web-view only. Decisions b and c were not answered separately; until he says otherwise, calculators and wellness open as app screens on a phone (no account needed, as today), and the web intro is left unchanged.

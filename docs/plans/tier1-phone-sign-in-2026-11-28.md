# Plan (Tier 1, identity): phone sign-in as an app screen

Status: **Waiting for Krishna's approval** (named reviewer). No code until he says yes.
Context: plan `tier1-phone-app-screens-2026-11-28.md` (direction approved 28 Nov): on a phone, sign-in is an app screen, different from the web. Ladder (email, then PIN, then password) was approved in `tier1-simple-sign-in-2026-11-28.md` and is not changed here.

## What changes (phone width only, <= 430 px; web is untouched)
Today the phone sign-in (`SignInFrame`, phone branch) shows a navy header with floating orbs and an auto-advancing slide strip, then a sheet with Sign in / Create account tabs, then the form.

Proposed screen, top to bottom:
1. Small bar: back arrow (when there is somewhere to go back to), logo, language switch.
2. One heading ("Sign in" or "Create your account") and one line under it.
3. The form exactly as it is after #433: one email field, one button, small links (use WhatsApp instead, PIN, password) as already approved.
4. At the bottom, one text link instead of tabs: "New here? Create account" on sign in, "Have an account? Sign in" on create.
5. Terms and privacy line.

Removed on phone: hero orbs, the slide strip, the tab row, the navy header block.

## What does not change
Server rules, API calls, error messages, rate limits, the channel and PIN/password logic, consent wording, crisis line, keyboard order, language strings (a few new strings: the two bottom links and the heading lines; en, te, hi).

## Icons
Only names already in the brief and manifest: `arrow-left` for back plus what the form already uses. Nothing new. `check-icons --screen SignIn` must pass; the brief SignIn.md gets a dated note if the count changes (slide strip icons go away).

## States covered
Sign in (email), sending, error (code failed to send), PIN, password, create account, create with consent, language switch, back, offline, small phones (320 px), large text.

## Risks
Create account is reached only through the bottom link now; tests and e2e that click the tabs on a phone will be updated to click that link. Not a safety or consent change: consent text and checkboxes are as they were.

## Checks
Phone and web unit tests, Playwright phone sign-in journeys, check-icons, te/hi review flag, screen reader order (heading first), tap targets >= 44 px.

Approved by: _pending_ (Krishna).

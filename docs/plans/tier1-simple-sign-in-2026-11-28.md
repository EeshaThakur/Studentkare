# Tier 1 plan: one-step-at-a-time student sign-in

Status: **APPROVED by Krishna (named reviewer), 28 Nov 2026 09:07 IST, in chat. Code may start.**
Request (28 Nov 2026): the sign-in page shows too much. Go with email first; if that does not work, PIN; if the PIN does not work, password. Do not show the three options side by side. Keep it simple.

## Today (from the code)
`/login` (and `/auth/login`, an alias) shows a Sign in / Create account tab row, hero slides, an Email / WhatsApp switcher, then code entry; the PIN (passcode) and password screens are separate views reached from other links (`PasscodeSignInView`, `StudentPasswordViews`, `LostPhonePanel`). A student sees several routes to the same goal on one page.

## Proposal
One screen, one question at a time, one big button.

1. **Step 1 - Email.** One field ("Your email") and one button ("Continue"). The Sign in / Create tabs shrink to one quiet link under the button. The hero slides leave the sign-in screen (they stay on Welcome). WhatsApp is offered only as a small link when the account has it, and only after the email code could not be sent.
2. **Step 2 - Code from your email.** Six boxes, "Resend" and one link, "Use my PIN instead". Shown only after step 1 succeeds.
3. **Step 3 - PIN.** Shown when the student taps "Use my PIN instead" or when the email code fails or is not delivered. One PIN field; link "Use my password instead".
4. **Step 4 - Password.** Shown only from step 3's link, or after PIN attempts fail. One field, "Forgot it?" opens the existing recovery.
5. Never more than one method on screen. A student never sees a list of three choices.

## Security rules that do not change
- Same response and timing whether an email has an account or not; no hint of which methods an account has. A student without a PIN gets the next step, not an error that reveals it.
- Existing lockout, rate limits, code expiry, device checks, 2FA and audit events stay as they are. Falling to the next step never resets an attempt counter.
- Staff and team accounts keep their own `/staff-sign-in` (ID + PIN or password; authenticator where required). Not touched.
- Fail closed: if the app cannot reach the server, nothing is shown as "signed in".
- No credentials in logs, URLs or analytics.

## States to cover
Empty, typing, wrong email format, code sent, code wrong/expired, resend cooldown, PIN wrong, locked, password wrong, offline, server error, screen reader order, keyboard only, te/hi, reduced motion.

## Checks before merge
- Existing sign-in e2e journeys pass unchanged; add one per fallback (email code, PIN, password) and one that proves two methods are never on screen together.
- A test that an unknown email and a known email return identical responses on step 1.
- `check-icons` for the sign-in screens; te/hi strings reviewed by a native speaker.

## Decision needed
1. Approve the ladder: email code, then PIN, then password.
2. Should WhatsApp stay as a rescue link, or leave sign-in entirely?
3. Does "if the email is not working" mean (a) the code never arrives, or (b) the student taps "use my PIN" at will? Plan assumes both.

Approved by: Krishna, 28 Nov 2026 (in chat): 1) ladder email code, then PIN, then password: yes. 2) WhatsApp stays as a small rescue link: yes. 3) "Email not working" means both the code never arriving and the student choosing PIN at will: yes.

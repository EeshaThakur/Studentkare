# Tier 1 plan: duplicate privacy, identity and emergency screens

Status: **waiting for approval from Krishna (named reviewer). No code until then.**
Source: the signed-in UI/UX audit of 27 Nov 2026 (phone width, test student, local copy of `main`).

## Why this is Tier 1
These screens carry consent, identity and emergency information. A merge that hides or moves an entry point can make a student lose the way to withdraw consent, delete their account, or edit who is called in an emergency.

## What the audit found

| # | Duplicate | Where it shows up today |
|---|---|---|
| A | Delete account / export data | Account, Privacy & consent, Your data rights, Export (delete link), Vault ("Export all") |
| B | "Who can see my data" | Privacy & consent, Consent, Your data rights, Care circle, Export |
| C | Identity details | Profile, Account, Digital health ID (ABHA), Check-in pass ("Create my Digital ID") |
| D | Emergency contacts | Emergency card, Emergency contacts (`/ice-contacts`), Account row; linked from Care circle and Privacy & consent |

## Proposal

1. **A. One home for data rights: "Your data rights".** Delete and export keep their own screens (the legal flows do not change). Account, Privacy & consent and Export stop offering their own delete button and link here instead. Rule: no student ever loses a way to delete or export; every old entry becomes a link to the single one.
2. **B. Two screens, not five.** "Who can see what" (Consent + Care circle: grants, sharing with a doctor, campus office) and "Your data rights" (copy, correct, erase, withdraw, grievance). Privacy & consent's optional-consent toggles move into "Who can see what". Withdrawing a consent stays one tap from where it is granted.
3. **C. Profile edits details; one "ID and pass" screen** joins Digital health ID and Check-in pass (QR, ABHA link, recent check-ins). Account's contact rows stay on Profile. No change to verification logic or what the campus can see.
4. **D. Emergency card owns the contacts.** `/ice-contacts` and the Account row open the Emergency card's contact section. Offline emergency card behaviour ("Internet needed" badge today) is untouched.

## What does not change
Consent records, audit events, retention, who can see what, ABHA flow, SOS and 112 buttons, and the backend. Old URLs keep working as redirects.

## Checks before merge
- A student can still reach delete, export, withdraw consent and edit emergency contacts in two taps from Profile.
- Existing e2e journeys for consent, data export and account deletion pass unchanged; add one that walks every old entry point to its new home.
- te/hi strings reviewed by a native speaker for any new label.
- Each of A to D is its own ticket and PR.

## Decision needed
Approve, change or reject each of A, B, C, D. Smallest safe start: **A** (links only, no screen removed).

Approved by: ______  Date: ______

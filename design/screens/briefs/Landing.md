# Landing — Landing — Discover (live)

| | |
|---|---|
| Canvas page | 3a · Student web — public site |
| Platform / frame | Web · 1440×6480 |
| Tier | 3 |
| Ticket(s) | SK-017, SK-073 |
| Picture | `design/screens/screenshots/03-student-web-public-site/Landing.jpg` |
| Design source | `design/screens/source/03-student-web-public-site/Landing.html` |

## Icons this screen must show (all of them)

- **Line / solid icons (47):** `activity`, `alert-circle-3`, `arrow-right`, `bottle-2`, `bowl`, `brand-apple`, `brand-google-play`, `brand-instagram`, `brand-linkedin`, `brand-youtube`, `chevron-left`, `chevron-right`, `clock`, `cloud-upload`, `cup`, `doctor-2`, `droplet-2`, `eye-outline`, `file`, `file-2`, `flask`, `flask-2`, `jar`, `leaf-2`, `mail`, `map-pin`, `map-pin-2`, `message-circle-2`, `moon-2`, `pause`, `percent`, `phone-2`, `phone-call`, `pill-2`, `pill-3`, `pin`, `pipette`, `play`, `plus-square`, `search-2`, `shield-2`, `shopping-bag`, `sparkle`, `stethoscope-2`, `user-6`, `wind`, `x-2`
- **3D icon tiles (0):** —
- **Small glyphs (1):** `qr-sample`
- **Brand mark:** `studentkare-logo`
- **Text symbols to replace with icons:** `→` → `arrow-right`, `✓` → `check`

## Pictures and media

- **Illustrations (12):** `illustration-hostel-pin`, `illustration-lock-shield`, `illustration-phones-dashboard`, `illustration-rupee-receipt`, `illustration-test-tubes`, `illustration-verified-badge`, `illustration-vitamin-jar`, `illustration-wellness-hydration`, `illustration-wellness-vision`, `illustration-wellness-body`, `illustration-wellness-vitals`, `illustration-wellness-sleep`
- **Images / videos (3):** `a-friendly-doctor-waving-hello-b859fc.png`, `video-4486f2.mp4`, `video-fabac8.mp4`
- **Data-driven graphics (build as components):** —

## Where it links to

`Cart`, `CrisisSupport`, `HelpCentre`, `LabPackages`, `LandingCampus`, `LandingClinician`, `Main`, `Movement`, `PlanBilling`, `PrescriptionUpload`, `PreventiveCare`, `ProductDetail`, `ProductList`, `ShopHome`, `WebConsult`, `WebHome`, `WebLabTests`, `WebLegal`, `WebPartnerships`, `WebPlans`, `WebProduct`, `WebPrograms`, `WebShop`, `WebSignIn`, `WebVault`, `WebWellness`

## States shown in the design's preview switcher

—

> Icons, glyphs and illustrations live in `design/icons/` and `design/illustrations/` — names match `design/icons/icon-manifest.json`. Verify with `node scripts/icons/check-icons.mjs --screen Landing`.

## Public navbar and banner updates

The public web header uses the medical cart shortcut and text account actions. The prescription shortcut and profile icon were removed, so the original `cloud-upload`, `shopping-bag`, and `user-6` icons are retired from Discover. Removing the web emergency banner retires its `alert-circle-3` and `phone-2` icons. The footer still links to the public crisis support page without requiring an account.

## Feature banners (added 2026-11-16, not on the canvas)

Krishna asked on 2026-11-16 for banners on the home page that show what the app does, each opening its page (or sign-in for a page that needs an account). Six banners sit under the four tiles, in `LandingFeatureBanners.tsx`. Icons used, all in the manifest: `vault-alt`, `stetho-alt`, `flask-2`, `pill-2`, `heart-pulse`, `ayush-spark`, `lock`, `arrow-right`.

## "Check in on yourself" slides (added 2026-11-16, design board artboard "Wellness tools")

Krishna asked on 2026-11-16 for the wellness tools to be shown on the home page as one banner with slides, and approved the artboard the same day. Five slides (hydration, vision and screen, body and BMI, vitals, sleep) sit under the feature banners, in `LandingWellnessSlides.tsx`. Each slide is one link to `/calculators?tool=<name>`, which opens that calculator. The banner moves every 6 seconds; it stops on hover, on keyboard focus, on pause, and never moves when the device asks for reduced motion.

- Icons, all in the manifest: `arrow-right`, `chevron-left`, `chevron-right`, `pause`, `play`.
- Illustrations, new on 2026-11-16 and added to `design/illustrations/`: `illustration-wellness-hydration`, `illustration-wellness-vision`, `illustration-wellness-body`, `illustration-wellness-vitals`, `illustration-wellness-sleep`.
- Phone app (added 2026-11-21): the Expo home screen shows the same five tools as one row to swipe (`LandingWellnessRowNative.tsx`). It does not move by itself. A tap opens the wellness screen with that calculator selected.
- The redesigned calculator widget on the same artboard was built separately (#415).

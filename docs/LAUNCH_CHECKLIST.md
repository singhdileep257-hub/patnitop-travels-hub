# Launch checklist: PR #17 and PR #18

Status date: 12 December 2026 (updated after bot-protection Layer A). **Note:** this file describes PR #17 and PR #18 as they stand, plus the separate branch `claude/bot-protection-layer-a` (not a pull request yet, not merged). Numbers marked *(Layer A branch)* apply only to that branch. Nothing is merged or deployed. Merging into `main` is expected to
publish the site through Netlify, so every step marked **OWNER** needs your approval.

**Status words**
- **PASS**: checked, with the evidence shown.
- **FAIL**: checked and not right (a known defect). A fix may be ready but is not applied.
- **NOT TESTED**: not checked here. The reason is given.

Commands used for the evidence are at the end (section F).

## 1. Build and tests
| Item | Status | Evidence |
|---|---|---|
| `python3 build.py` runs and committed HTML equals its output | PASS | exit 0; `git status` empty afterwards, on both branches |
| `tests/check_site.py` | PASS | 39 pages, 36 sitemap URLs |
| `tests/kashmir_pages.test.py` | PASS | 17 passed, 0 failed |
| `tests/lead_system.test.py` | PASS | 8 new pages, 25 route pages with forms, private dashboard |
| `tests/seo_phone_schema.test.py` | PASS | 36 sitemap pages, 28 TaxiService nodes |
| `tests/agent.test.js` | PASS | 23 passed, 0 failed (PR #17/#18) |
| `tests/lead_forms.test.js` (real Chromium, 360px and others) | PASS | 14 passed, 0 failed (PR #17/#18); **19 passed, 0 failed** *(Layer A branch)* |
| `tests/lead-receiver.test.js` (mock Google Apps Script) | PASS | 24 passed, 0 failed (PR #17/#18); **32 passed, 0 failed** *(Layer A branch)* |
| JavaScript syntax (`node --check`) | PASS | all site scripts and the Apps Script file |
| `tests/check_live_urls.py` | NOT TESTED | needs the live site; no network access from the workspace |

## 2. Content, SEO and structured data
| Item | Status | Evidence |
|---|---|---|
| Phone and WhatsApp numbers are 9103331334 everywhere | PASS | `seo_phone_schema` test; old number appears only in negative tests |
| Internal links and anchors | PASS | `check_site.py`; separate scan: 2,221 references, 0 missing targets |
| Canonical tags, sitemap (36 = 36 indexable pages), `robots.txt` | PASS | `check_site.py` |
| Structured data: valid JSON, plain text, FAQ equals visible FAQ, no rating or review markup, no geo | PASS | local checks over 40 pages (1,371 nodes); regression check added |
| Structured data in Google's Rich Results Test / Schema.org validator | NOT TESTED | no external validator reachable from the workspace; step-by-step instructions for you in `docs/RICH_RESULTS_TEST.md` |
| Eight new SEO pages: unique title, H1, description, forms, no invented prices, ratings or seat counts | PASS | tests plus reading the page source in `build.py` |
| Nathatop and Sanasar: eligible four-tyre vehicles only (pages, forms, FAQ, chat assistant) | PASS | tests (agent 23 incl. 2 new; `lead_system` checks); fails without the fix |
| Ramban and Banihal: one page each (`-service`); #16 duplicates cannot be built or served | PASS | merged-#16 simulation: build stopped, tests failed; Netlify 301s present |
| Privacy page: date 12 December 2026, no invented retention promise, Google Fonts and Maps disclosed | PASS | `privacy.html`; both modes (with and without GA4 and endpoint) built and read |
| Google Reviews button destination | PASS | the short link redirects to the Google Maps listing of Patnitop Travels Hub (not the review form) |
| Google Reviews box styling | PASS (PR #18 branch, commit `1bd738e`) | dashed placeholder box replaced by the normal solid-border card; build output identical to committed `index.html`; all tests pass; GitHub shows exactly `build.py` +6 -3 and `index.html` +6 -3. Not part of PR #17 (on #17 the Reviews section is still the old placeholder, as before). |
| Sitemap address is the Netlify address | FAIL until a custom domain exists | expected today; change procedure tested, see `docs/CUSTOM_DOMAIN.md` |

## 3. Mobile and forms
| Item | Status | Evidence |
|---|---|---|
| No sideways scrolling at 320, 360, 375, 390, 414, 430px | PASS | Chromium emulation, **all 40 pages x 6 widths = 240 checks, 0 problems** (no element past the right edge, header gap at least 10px, phone button at least 44px tall, bottom-bar buttons at least 78px, menu icon on screen) |
| Header logo / name / phone button / menu icon spacing at 390px | PASS (after fix) | was touching (0px gap, header 106-126px tall); now 10px gap, 72px tall, 44px tap height, all six widths |
| Tap targets 44px and sticky bar hides nothing | PASS | `lead_forms.test.js` at 360px |
| Book Now in the mobile bar jumps to the page's own form | PASS | `lead_system.test.py`; measured `#enquiry` |
| Forms never claim "booked" or "submitted" when nothing was saved | PASS | `lead_forms.test.js`; wording checked |
| Chat assistant flow | PASS | `agent.test.js` |
| Every Call, WhatsApp, email and Book Now link | PASS | static audit of all 40 pages: 228 `tel:` links all `+919103331334`; 118 WhatsApp links all `wa.me/919103331334` with a prefilled message; 79 `mailto:` all `patnitoptravelshub@gmail.com`; Book Now: 26 go to the page's own `#enquiry`, 12 go to `contact.html#booking-form`; every anchor exists. Numbers in `js/` and `build.py` are all 9103331334 |
| Tapping the links on a real phone (dialer and WhatsApp open correctly) | NOT TESTED | needs you; steps in `docs/PHONE_PREVIEW_TEST.md` |
| Real phone (Android and iPhone) | NOT TESTED | needs you; steps in `docs/PHONE_PREVIEW_TEST.md` |
| Netlify preview page content opened | NOT TESTED | workspace network policy blocks it; GitHub shows only "success" for PR #17 |
| Screenshots | PASS (local) | taken from a local server copy, not from the Netlify preview |
| Page speed (Lighthouse / PageSpeed) | NOT TESTED | no network; page is about 32 KB with no images or third-party scripts apart from Google Fonts |

## 4. Lead system, analytics and privacy
| Item | Status | Evidence |
|---|---|---|
| GA4 disabled (`ga4_measurement_id` empty); no Google tag in any page | PASS | config and `grep` |
| Apps Script endpoint disabled (`lead_endpoint` empty); forms hand over to call or WhatsApp | PASS | config and tests |
| No fake GA4 ID or Apps Script URL anywhere | PASS | config; test values were used only in scratch builds and reverted |
| Apps Script behaviour (mock): honeypot, repeat guards, caps, size limit, lockout, retention | PASS | `lead-receiver.test.js` 24 tests |
| Apps Script on a real Google Sheet | NOT TESTED | needs your Google account and the `/exec` URL |
| Layer A: max 3 enquiries per mobile number per rolling 24 hours (sheet-counted, number formats normalised, taxi and product sheets separate) | PASS *(Layer A branch only)* | 3 receiver tests: cap, 24-hour roll-off, product sheet |
| Layer A: links refused in typed text; normal text, times and email addresses accepted | PASS *(Layer A branch only)* | 2 receiver tests: 9 spam samples x 4 fields refused, 7 normal samples accepted |
| Layer A: forms sent in under 3 s, with no timing, or with absurd timing are refused | PASS *(Layer A branch only)* | 2 receiver tests (8 bad cases, 3 good cases) plus browser tests that the timing is sent |
| Customers can always use Call and WhatsApp even when the sheet refuses the row | PASS *(Layer A branch only)* | 5 real-browser tests: instant submit with refusing server, unreachable server, link in message, contact-page form, timing sent |
| Layer A on a real Google Sheet | NOT TESTED | needs your Apps Script; behaviour proven against the mock only |
| Layer A does not block genuine customers unnecessarily | PASS *(Layer A branch only)* | false-alarm review found that "Katra.In the morning" style typos were wrongly read as links; fixed and tested (5 new accepted samples); Call and WhatsApp work even when refused. Known trade-offs: 4th enquiry in 24 h from one number, enquiries sent in under 3 s, and typed links get no sheet row (customer is told to call) |
| Real Google reviews on the site | NOT BUILT | plan, permissions, API steps and cost in `docs/GOOGLE_REVIEWS_API_PLAN.md`; PR #18 only shows a link button, no review text or stars |
| Layer A is not in PR #17 or #18 | PASS | untouched; separate branch, no pull request opened |
| Spam protection is strong enough to stop a determined attacker | FAIL (known limit) | no IP visibility in Apps Script; ranked improvements in `docs/SECURITY_REVIEW.md`; step-by-step free plan in `docs/BOT_PROTECTION_PLAN.md` (not built; Turnstile needs your own keys) |
| Documentation review (phone numbers, emails, URLs, claims) | PASS | docs contain only 9103331334, `patnitoptravelshub@gmail.com`, the Netlify address, the planned domain `www.patnitoptravelshub.com` (in `SETUP.md`, marked as not live yet), placeholders for Google links, and no invented prices, ratings, reviews or counts. The retired alternate number appears nowhere in docs |
| Dashboard key exposure | RISK, documented | key is in the query string of a request to Google, not in the site URL; see `docs/SECURITY_REVIEW.md` |
| Customer data exposed publicly | PASS | dashboard reply is counts only: read from `buildStats_` in the Apps Script; not verified on a real sheet |
| Consent banner if GA4 is switched on later | FAIL (not built) | decide before adding the GA4 ID |
| Fixed retention period for enquiry details | NOT DECIDED (OWNER) | none is promised publicly |

## 5. Fixes applied since the first audit
- **Reviews box (PR #18):** applied with your approval (commit `1bd738e`); PR #18 still changes only `build.py` and `index.html`.
- **Header spacing (PR #17):** fixed (commits `82a961e`, `80eb644`).
- **Documentation:** outdated deploy step and the spelling "Kudh" corrected in `docs/SETUP.md`; the enquiry-alert option in `docs/SECURITY_REVIEW.md` now says it already exists (`NOTIFY_EMAIL`).

## 6. Pull requests
| Item | Status | Evidence |
|---|---|---|
| #17 builds, tests pass, preview deploy reported "success" | PASS | GitHub status for `5cfd653`; content of the preview not opened |
| #18 changes exactly two files (`build.py`, `index.html`) | PASS | GitHub files list |
| #18 base unchanged (`claude/lead-system-seo-pages`), still a draft | PASS | GitHub |
| #18 has a Netlify preview | NOT TESTED | none exists until its base is `main` |
| #16 left open | PASS | untouched; recommendation: close after #17 is merged (OWNER) |

## 7. What you need to do (OWNER)
1. Test the #17 preview on your phone with `docs/PHONE_PREVIEW_TEST.md` and send the result. Also run Google's Rich Results Test with `docs/RICH_RESULTS_TEST.md` and send the error and warning counts.
2. (Done) Reviews box fix applied to #18 with your approval.
3. Approve merging #17 ("Create a merge commit"), when you are satisfied. This will probably publish the site.
4. After that, approve retargeting #18 to `main` and merging it.
5. Decide what happens to #16 (recommended: close after #17).
6. When ready: your real GA4 Measurement ID, and the Apps Script `/exec` URL (steps in `docs/SETUP.md`). Never paste passwords or keys in chat.
7. Decide whether you want a fixed retention period for enquiries, and whether I should build the free bot-protection layers in `docs/BOT_PROTECTION_PLAN.md` (Layer A needs nothing from you; Layer B needs your own free Cloudflare Turnstile keys, secret never in chat).
8. When a custom domain is live: follow `docs/CUSTOM_DOMAIN.md`.
9. After launch: submit the sitemap in Search Console and re-test on a phone.

## 8. Known risks after launch
| Risk | Impact | Mitigation |
|---|---|---|
| Merging to `main` publishes immediately | Wrong content goes live | Check the preview on a phone first |
| Enquiry endpoint is public and cannot see visitor IPs | Some spam can get in; hourly cap can be filled | Caps and guards exist; mark spam Cancelled; add a free bot check later |
| Tap counts are not calls or bookings | Over-reading numbers | Treat as interest only; confirm bookings by phone |
| Google Reviews link opens the business page, not the review form | Fewer reviews written | Use the "Ask for reviews" link from your Google Business Profile when you have it (your decision; not touched here) |
| Merging #16 after #17 | Duplicate pages | Build and tests now stop it; Netlify redirects old URLs |
| Sitemap on Netlify address | Wrong address after a domain is added | `docs/CUSTOM_DOMAIN.md` |
| Fonts and Maps are loaded from Google | Visitor IP goes to Google | disclosed on the privacy page |

## 9. Commands used for the evidence
```
python3 build.py && git status --short          # prints nothing
python3 tests/check_site.py
for t in tests/*.test.py; do python3 $t; done
for t in tests/*.test.js; do node $t; done      # needs Playwright and Chromium
```

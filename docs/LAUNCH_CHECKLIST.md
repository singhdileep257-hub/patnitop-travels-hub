# Launch checklist (PR #17 and PR #18)

Status date: 12 December 2026. Nothing here is merged or deployed. Merging into `main` is
expected to publish the site through Netlify, so every step marked **OWNER** needs your approval.

## A. Verified in the repository (commands in section E)
- [x] `python3 build.py` succeeds and leaves no uncommitted changes (committed HTML equals build output).
- [x] `tests/check_site.py` and all `tests/*.test.py` and `tests/*.test.js` pass (counts in section E).
- [x] Every call and WhatsApp link uses 9103331334. The old number appears only in negative tests.
- [x] Canonical URLs, sitemap (36 URLs for 36 indexable pages) and `robots.txt` agree.
- [x] JSON-LD: valid JSON, plain text (no `&amp;`), FAQ text equals the visible FAQ, no rating or review markup, no geo coordinates.
- [x] Nathatop and Sanasar are shown as eligible four-tyre vehicles only: pages, forms, and the chat assistant.
- [x] Retired duplicate URLs `ramban-taxi.html` and `banihal-taxi.html` cannot be built, tested into the sitemap, or served (build stop, test, Netlify 301).
- [x] Google Analytics is off (`ga4_measurement_id` empty) and the lead endpoint is off (`lead_endpoint` empty). Forms hand the visitor to call or WhatsApp and say so; no false "booked" or "submitted" message.
- [x] Privacy page: updated date, no fixed retention period promised, Google Fonts and Maps disclosed.

## B. Not verified (be aware)
- [ ] Netlify preview pages were not opened from this workspace (network policy). Preview "success" only means files were uploaded.
- [ ] No external structured-data validator was run (Google Rich Results Test, Schema.org validator). Only local structural checks.
- [ ] No Lighthouse / PageSpeed run; no real phone test. Mobile checks are Chromium emulation.
- [ ] `tests/check_live_urls.py` needs the live site and was not run.
- [ ] The Apps Script has only been tested against a mock, never against real Google Sheets.
- [ ] The Google Reviews link opens the business page on Google Maps. Not confirmed as the review-writing form, so the button says "View Google Reviews".

## C. OWNER decisions and inputs
1. Order of merges. Merge #17 first (use "Create a merge commit", not squash). Then #18 retargets to `main`; confirm it shows only `build.py` and `index.html`.
2. PR #16: recommendation is to close it after #17 is merged, because #17 has the detailed Ramban and Banihal pages. Optionally port the five route-title edits ("... Service") from #16 as a small separate PR.
3. Real GA4 Measurement ID (`G-...`) when you create one. Until then keep it empty.
4. Apps Script `/exec` URL after you follow `docs/SETUP.md`. Until then keep `lead_endpoint` empty.
5. Privacy wording: if you want a fixed retention period for enquiries (for example "12 months"), tell me the period; none is promised today.
6. Custom domain: `site_url` is the Netlify address. If you attach a domain, change `site_url`, rebuild, and re-submit the sitemap.
7. Confirm the Nathatop/Sanasar wording is how you want it said publicly.

## D. Remaining risks
| Risk | Impact | Mitigation |
|---|---|---|
| Merging to `main` publishes immediately | Wrong content goes live | Merge only after you check the preview on a phone |
| Public Apps Script endpoint cannot see visitor IPs | Some spam can still get in | Hourly caps, repeat guards, honeypot; mark spam Cancelled; review the sheet |
| Dashboard key travels in the URL | Key may leak through browser history | Keep the dashboard link private; regenerate the key if shared |
| GA4 later added without a consent banner | Privacy transparency gap | Privacy text switches automatically after rebuild; decide on a banner before enabling |
| Tap counts are not calls or bookings | Over-reading numbers | Treat as interest signals only; confirm bookings by phone |
| Sitemap uses the Netlify address | Wrong URLs if a domain is added | See C6 |
| Merging #16 after #17 | Duplicate pages | Build and test now stop with a clear message; Netlify redirects the old URLs |
| Google Business Profile unchanged | Reviews and local ranking depend on it | Separate task; not touched |

## E. Commands to reproduce
```
python3 build.py && git status --short      # must print nothing
python3 tests/check_site.py
for t in tests/*.test.py; do python3 $t; done
for t in tests/*.test.js; do node $t; done   # needs Playwright and Chromium
```

## F. After launch (when you approve)
- Open the live site on a phone: homepage, one route page, tap Call and WhatsApp, submit a test enquiry.
- Submit `sitemap.xml` in Google Search Console and request indexing for the new pages.
- Ask real customers for reviews using your Google review link. Never write reviews yourself.

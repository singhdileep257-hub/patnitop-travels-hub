# Pull request review and safe merge sequence

State checked on 19 December 2026 (heads confirmed with GitHub): main 805f4ea,
PR #17 f3d932c, PR #18 92d039d (draft), PR #19 754153d, PR #16 de89a31, PR #13 674fc7b,
Bot Protection branch c460f03, Reviews branch 52b2d44.
Nothing in this document has been merged, rebased, retargeted or closed.

## Recommended order (each step needs the owner's approval)
1. **Phone test PR #17** with `docs/ANDROID_TEST_CHECKLIST.md`. All PASS, then approve.
2. **Merge #17** (use "Create a merge commit"). Netlify publishes the site. Check the live site (checklist section 1 to 2).
3. **PR #18**: retarget to main, mark ready, merge. It changes only the Reviews placeholder (a link card, no Google data).
4. **PR #19**: retarget to main, merge. It adds the "Write a Google Review" button (2 lines). It does not conflict with #17 or #18.
5. **Bot Protection**: open a PR from `claude/bot-protection-layer-a` to main (it is built on #17, so open it after #17 is merged), review, merge. Then paste the updated `lead-receiver.gs` into the owner's Apps Script and redeploy there (a code change on GitHub alone does not change the Apps Script).
6. **SEO / lead pages** (`claude/seo-lead-improvements`, 3 new pages): open as a PR after #17 is merged; it is built on #17.
7. **Reviews integration** (`claude/google-reviews-integration`): rebase onto the new main, resolve the one known conflict with #19 (`build.py` and `index.html`, keep both buttons), open as a PR. It stays OFF (`reviews_endpoint` empty, `reviews_policy_cleared` false), so merging it changes nothing visible.

Steps 5, 6, 7 are independent of each other once #17 is in main.

## PR #17: review
Result by code and tests: safe to merge. Phone, email, canonical, sitemap (36 URLs), robots, JSON-LD, forms and links checked. 17 commits, 67 files. Not yet done: real Android test, Rich Results Test (not a merge condition).
Risks: it is large (8 new pages, new tracking, privacy page). It does not turn on the lead endpoint or GA4 (both empty), so no customer data leaves the browser until the owner adds them.

## PR #18 and #19
- #18 touches `build.py` and `index.html` only (+6 -3). Draft; base is the #17 branch, so GitHub will retarget to main automatically if #17 is merged and the branch is deleted, but we do not delete branches. Retarget by hand.
- #19 adds one button (2 lines). Visual check at 320, 390 and 1280 px done. The link `https://g.page/r/CdPfmXA5e4CUEBE/review` is the owner's own review link; confirm it opens the right listing.
- Neither shows any review text, rating or count. No policy risk.

## PR #16 (Ramban and Banihal pages)
Ramban and Banihal pages already exist in #17 (`ramban-taxi-service`, `banihal-taxi-service`) with form, schema and redirects from the old addresses. Merging #16 would add duplicate pages; `build.py` has a guard that stops the build when a duplicate appears. **Recommendation: close #16 after #17 is merged** (owner decision). Its title tweaks are already covered.

## PR #13 (photographer portfolio)
Unique feature (photos are shown only after permission is recorded per photo; "coming soon" until then). Not in #17. It conflicts with main in `tests/check_site.py` and `tests/package.json`, and with #17 in `css/style.css`. **Recommendation: keep open, do not merge now.** It is not part of the taxi launch. If wanted later, rebase it after #17 (a separate task). Close it only if the photography service is not planned.

## Bot Protection (c460f03)
Layer A (free, in the Apps Script): max 3 enquiries per mobile number per 24 hours, links blocked in text fields, forms sent in under 3 seconds rejected, repeat check includes the product. 32 + 19 + 23 tests pass.
- **Security:** limits are enforced on the server, not only in the browser. No secret in the code.
- **False blocking:** a customer who really needs a fourth enquiry in a day, or who pastes a website address in the message, is rejected by the server. Call and WhatsApp are never blocked and are independent of the server reply. A family sharing one phone number can hit the limit; acceptable for taxi enquiries.
- **Accessibility:** Layer A shows no puzzle and no extra step. Layer B (Cloudflare Turnstile) is not included; check its accessibility when the owner adds it.
- **Compatibility:** only `lead-receiver.gs`, `tracking.js` (adds `elapsed_ms`) and tests change. Based on #17; no conflict with the Reviews branch.
Verdict: ready for its own PR after #17.

## Google Reviews
Needs the owner (see `docs/GOOGLE_REVIEWS_API_PLAN.md`, sections 5c, 6b, 8):
1. Decide whether Google's terms allow showing reviews on the website (open question 5c; ask Google Business Profile API support, in writing).
2. Create a Google Cloud project (no billing), apply for Basic API Access, enable the APIs, set the OAuth consent screen.
3. In a standalone Apps Script project (not the lead sheet): paste the code, link the Cloud project, authorize it **with the owner's own Google account**, run `syncReviews`, add the hourly trigger, deploy as a web app.
4. Send only the `/exec` address. Never send passwords, codes or tokens.
Until then the site keeps the simple link card. We will never enter reviews by hand.

# Real Google reviews on the website: how it works and what the owner must do

Status: **the code is built and tested with a FAKE Google. It is switched OFF** until you finish the owner steps below. Until then the site shows the simple "View Google Reviews" card. No review, star number or rating is ever invented.

## 1. What the visitor sees once it is on

- Real reviewer name, star rating, original review text and review date, newest first (up to 12 with written text).
- Your reply to a review, if you wrote one on Google.
- A line "Google rating X out of 5, from N Google reviews" using the numbers Google itself reports.
- New reviews appear automatically: the script refreshes hourly and the website reads it live (the answer is cached 10 minutes).
- No star is hidden: 1-star reviews are shown like 5-star ones. Reviews with only stars and no text are counted in the average but not shown as empty cards.
- If Google, the script or the visitor's network fails, the old link card stays. The page never breaks.

## 2. How it works (all free, official Google API only)

```
Google Business Profile  --official API, your login-->  Apps Script (apps-script/google-reviews.gs)
        |                                                   writes a "Google Reviews" tab in your Sheet
        |                                                   serves public JSON at its /exec address
        v                                                           |
 website js/reviews.js  <---- fetches that address (GET, no key) ---+
```

- Your Google login is used only inside your own Apps Script. **No password, key or token is in the website, in GitHub or in chat.**
- The /exec address returns only: name as Google shows it, stars, text, date, your reply, average, total. No photos, ids or emails.
- The website inserts text with `textContent` (cannot run HTML or scripts). The Sheet tab is plain text (a review starting with `=` cannot run as a formula).
- No paid widget, no scraping, no Places API, no billing account.

## 3. Google's rules (official pages: Business Profile APIs "Prerequisites", "Basic setup", "Work with review data")

| Item | Fact |
|---|---|
| Who | Only an owner or manager of the Business Profile |
| Profile | Must be verified, active for at least 60 days, and the business must have a website |
| Access | Fill Google's "Application for Basic API Access" form with your Cloud project number. Approval time is not published. In Google Cloud Console: quota 0 per minute = waiting, 300 = approved |
| Reviews call | `GET https://mybusiness.googleapis.com/v4/accounts/{id}/locations/{id}/reviews` (v4.9; Google mentions a newer `v1alpha` successor, so this may need a small update later) |
| Login scope | `https://www.googleapis.com/auth/business.manage`, approved by you once in your browser |
| Cost | Google's setup page does not state a price and refers to a separate Pricing page that I could not open. Third-party guides say the API is free. **Unconfirmed.** Do not add a billing account. If Google asks for billing at any step, stop and tell Claude |

Honest limits: I cannot test against the real Google API from here, so the first real run may need a small fix (field names or API version). Approval may also be refused, for example if the profile is under 60 days old or has no website.

## 4. Owner steps (you do these; Claude cannot and must not)

1. Open your Google Business Profile and confirm: verified, older than 60 days, website field filled (Netlify address or custom domain). The same Google account must be an owner or manager.
2. Go to Google Cloud Console with that account, create a **free project** (no billing), note its **project number**.
3. Submit Google's "Application for Basic API Access" (link on the Prerequisites page) with that project number. Wait for approval (quota shows 300).
4. In that project: enable the Business Profile APIs listed on Google's "Basic setup" page (Account Management, Business Information, and the Google My Business API that appears after approval). Set up the OAuth consent screen (type External, add yourself as test user).
5. Open your lead Google Sheet (or a new one) > Extensions > Apps Script. Paste `apps-script/google-reviews.gs` into a new file. Show `appsscript.json` (Project Settings > "Show appsscript.json manifest file") and paste `apps-script/appsscript.google-reviews.json` into it.
6. Project Settings > Google Cloud Platform project > **Change project** > enter the project number from step 2. (The default hidden project cannot use these APIs.)
7. Run `syncReviews` once. Google asks you to approve access in your browser. If it shows "Google API answered 403/404", copy only that message to Claude.
8. Run `installHourlyTrigger` once.
9. Deploy > New deployment > Web app > Execute as: Me, Who has access: **Anyone**. Copy the web app address ending in `/exec`. It is a public address, safe to share; it is not a secret.
10. Send Claude that `/exec` address. Claude puts it in `site.config.json` as `reviews_endpoint`, rebuilds, tests and opens a PR for you to approve. Nothing goes live without your approval.

Never send Claude passwords, OTPs, recovery codes or tokens.

## 5. What is already done in the code (branch `claude/google-reviews-integration`)

- `apps-script/google-reviews.gs` and `apps-script/appsscript.google-reviews.json`
- `js/reviews.js`, styles in `css/style.css`
- `build.py`: new `reviews_endpoint` setting in `site.config.json` (empty = off; must look like `https://script.google.com/macros/s/.../exec`, anything else stops the build). When set, the home page loads `js/reviews.js` and the privacy page gains a "Google reviews" paragraph.
- `tests/google-reviews.test.js`: 10 tests (fake Google API, fake web address, real browser at 360px and 320px, failure cases, HTML-injection text, no review markup in structured data).

## 6. Rules kept

- No AggregateRating or Review structured data is added (copied third-party reviews do not qualify and the checks forbid it).
- Nothing is edited, translated by us, filtered by rating or shortened (the page shows what Google returns; "Translated by Google" text is replaced by the original wording).
- Reviews are shown with a note that they are copied from the Google Business Profile.

## 7. If approval is refused or Google asks to pay

Stay on the link card, or (owner decision) show a few reviews pasted by hand with each reviewer's permission. Paid widgets and billing are not allowed.

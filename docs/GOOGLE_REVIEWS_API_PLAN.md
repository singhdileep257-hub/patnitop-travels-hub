# Real Google reviews on the website: how it works and what the owner must do

Status: **the code is built and tested with a FAKE Google. It is switched OFF** until you finish the owner steps below. Until then the site shows the simple "View Google Reviews" card. No review, star number or rating is ever invented.

## 1. What the visitor sees once it is on

- Real reviewer name, star rating, the review text exactly as Google sent it (never shortened, translated or cleaned by us; long ones get a display-only "Read more"), and review date, newest first (up to 12 with written text).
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
- `tests/google-reviews.test.js`: 38 tests (fake clock for the 7-day and 25-day boundaries; failure cases: HTTP 401/403/404/429/500/503, network error, garbage reply, stopped trigger, damaged timestamp; exact text, name and reply; Read more at 280/281 characters) (fake Google API, fake web address, real browser at 360px and 320px, failure cases, HTML-injection text, no review markup in structured data).

## 5b. Google's API policy rules and how the code follows them

Source: Business Profile APIs policies page, "Content storage" and related sections. I could not open the separate "Business Profile Additional Terms", which may say more about showing reviews on a website. **Owner: read them before applying and stop if they forbid it.**

| Rule | How it is followed |
|---|---|
| Stored API content: no more than 30 days | The Sheet is rewritten every hour (reviews deleted on Google disappear). If syncing stops, the website gets **no reviews after 7 days** (link card returns; the 10-minute cache cannot keep them longer) and the stored copy is **wiped after 25 days** (on a failed sync, or on the next visit to the web address). A failed sync never restarts the clock. Boundary cases tested: 6d23h59m, exactly 7d, 7d+1s, 24d23h59m, exactly 25d, 25d+1s |
| Do not manipulate or aggregate content | Name, stars, text, date and reply are passed through unchanged. The average and total shown are the numbers Google reports, not ours |
| Keep attribution | Visible note "Reviews from Google ..." plus a link to our Google listing |
| Do not copy Google's look and feel | Our own cards and colours |
| Respond to reviews only with owner authorisation | The code never writes or replies to reviews; it only reads |

## 6. Rules kept

- No AggregateRating or Review structured data is added (copied third-party reviews do not qualify and the checks forbid it).
- Nothing is edited, translated by us, filtered by rating or shortened (the page shows what Google returns; "Translated by Google" text is replaced by the original wording).
- Reviews are shown with a note that they are copied from the Google Business Profile.

## 6b. How to apply for API access (owner)

1. Sign in to the Google account that owns the Business Profile. Open business.google.com and check the profile shows as verified and the website field is filled.
2. Open console.cloud.google.com > project picker > New project (name e.g. "PTH reviews"). Do **not** add billing. Note the **Project number** (Dashboard > Project info).
3. Open Google's Business Profile API prerequisites page and click the "Application for Basic API Access" link. Fill the form: business name Patnitop Travels Hub, website, the project number, the same email, and the use case: "Show our own genuine customer reviews on our own business website, read-only, refreshed hourly".
4. Wait for Google's email. In Cloud Console > APIs & Services > Quotas, a limit of 0 means not yet approved, 300 per minute means approved.
5. After approval follow section 4 above (enable APIs, consent screen, Apps Script).
6. Never share passwords, OTPs or tokens with Claude; tell Claude only "approved" and the /exec address.

## 7. If approval is refused or Google asks to pay

Stay on the link card, or (owner decision) show a few reviews pasted by hand with each reviewer's permission. Paid widgets and billing are not allowed.

## 8. Limits that remain (honest list)

- If the hourly trigger is deleted AND nobody ever opens the web address, nothing runs, so the Sheet copy stays until someone runs a function or opens the address. The website itself still stops showing reviews after 7 days, because the page only shows what the web address returns.
- A Google Sheet cell holds at most 50,000 characters; a Google review is far shorter, so exact storage is not affected in practice.
- All of this is proven with a fake Google and a fake clock, not with the real API.

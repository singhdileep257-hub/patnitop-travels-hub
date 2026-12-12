# Plan: showing real Google reviews on the site (not built, not started)

Status: PLAN ONLY. Nothing here is built or switched on. No Google account, key or secret has been touched.

## 1. What the site does today (PR #18)

The "Reviews" section on the home page is a plain card with a **View Google Reviews** button that opens the Google Maps listing. It shows **no review text, no stars and no rating number**. It is a link, not an integration. Nothing on the site claims any rating or review.

## 2. The official way: Google Business Profile API

Sources: Google for Developers pages "Prerequisites", "Basic setup" and "Work with review data" (Business Profile APIs).

| Item | What Google says |
|---|---|
| Who can use it | Only people who own or manage the Business Profile |
| Profile condition | Verified and active for at least 60 days; the business needs a website |
| Access | Apply with the "Application for Basic API Access" form, giving a Google Cloud project number, using an email that owns or manages the profile |
| Approval | No time is published. In Google Cloud Console, API quota 0 per minute = not approved yet; 300 per minute = approved |
| Reviews call | `GET https://mybusiness.googleapis.com/v4/accounts/{accountId}/locations/{locationId}/reviews` (v4.9; Google lists a newer `v1alpha` Reviews API as successor) |
| Review data | review id, star rating, comment, reviewer, create time, owner reply |
| Login | OAuth 2.0, scope `https://www.googleapis.com/auth/business.manage` (owner approves access once, in their own browser) |
| Cost | Google's setup page does not state a price and links to a separate Pricing page which I could not open. Third-party guides say the API is free. **Not confirmed. Check the Pricing page and the Cloud Console billing screen before enabling anything.** Rule for this project: no billing account, no card, Rs 0. |

## 3. Why it cannot just be added to the static site

1. The API needs the owner's login (OAuth). A static page cannot hold that secret, and it must never be put in the website files or on GitHub.
2. So a small private "bridge" is needed that fetches reviews with the owner's permission and saves them as a plain file the site can show.
3. Reviews are written by other people. Showing them is Google data: follow Google's terms for attribution, keep the reviewer name and rating exactly as Google gives them, never edit, filter out bad ones, or invent any, and keep a visible link to the Google listing.

## 4. Free options, in order of safety

| Option | How it works | Cost | Risk |
|---|---|---|---|
| A. Keep the button (today) | Link to Google Maps listing | Rs 0 | none; no reviews shown on the site |
| B. Owner copies a few reviews by hand with the reviewer's permission | Owner pastes real text + name; site shows it with a link to Google | Rs 0 | must be real and unedited; goes stale; owner decision |
| C. Apps Script bridge using the official API | Owner's own Google Apps Script calls the API on a timer and stores reviews in the owner's Sheet; site fetches a JSON copy | Rs 0 if API is free (unconfirmed) | needs API approval; secret handling; Apps Script is the owner's account |
| D. Paid review widgets / Places API | third party or Google Cloud billing | paid | **not allowed** under the no-cost rule |

Places API (the public one) returns at most 5 reviews and is billed after a free allowance, so it is not recommended.

## 5. Steps for option C (when the owner decides)

Owner actions (Claude must never ask for the login, OTP or keys in chat):
1. Confirm the Business Profile is verified and 60+ days old, and has a website (the Netlify address or the custom domain).
2. Create a free Google Cloud project with the same Google account that owns the profile. Do not add billing.
3. Submit "Application for Basic API Access" with the project number. Wait for approval (quota 300).
4. Enable the Business Profile APIs listed on Google's Basic setup page.
5. Set up the OAuth consent screen and approve the scope `business.manage` yourself.
6. Tell Claude only when it is done. Claude can then write the Apps Script code (no keys inside) and the site code.

Claude's part, after approval:
- Apps Script that fetches reviews, stores reviewer name, stars, text, date; skips nothing and edits nothing.
- A read-only JSON endpoint, the site loads it with a safe fallback to the current button when it is empty or fails.
- Display with Google attribution and a link; no AggregateRating or Review structured data (Google's rules forbid marking up reviews you only copy from another site, and the current tests check that none exists).
- Tests: renders with 0, 1, many reviews; HTML-escapes text; fallback on failure; 360px layout.

## 6. Open questions for the owner

- Is the profile verified, and for how long?
- Which Google account manages it?
- Do you want option B (manual, quick) now and option C later?

## 7. What not to do

- Do not scrape Google Maps.
- Do not use paid widgets or enable billing.
- Do not show any star number or "rated x" claim until it comes from the real API.
- Do not paste reviews you did not receive from Google or a customer who agreed.

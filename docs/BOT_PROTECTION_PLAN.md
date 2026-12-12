# Free bot-protection plan for the taxi enquiry forms

Status: **plan only. Nothing here is switched on and no external service is contacted.**
Needs your approval and your own credentials before any step marked **OWNER**.
Cost target: Rs 0. Date written: 12 December 2026.

## 1. What the forms do today (from the code)
- Forms (contact page, 25 route pages, the chat assistant) call `window.ptvLead.submit(payload)` in `js/tracking.js`.
- That sends one POST to the Google Apps Script address (`lead_endpoint`) using `mode: 'no-cors'`.
  The browser **cannot read the reply**, so the website never knows whether the lead was saved.
- Whatever happens to that POST, the visitor is **always** handed to a phone call or a pre-filled WhatsApp message to 9103331334.
  This is the real booking channel and it is separate from the spreadsheet.
- Today the endpoint is empty, so nothing is posted at all.

**Design consequence:** bot protection can only ever decide whether a row is **stored in the sheet**.
It must never stop a real person from calling or messaging. A wrongly blocked genuine visitor still reaches you by WhatsApp or phone.
That makes strict filtering low-risk for genuine customers.

## 2. Layers, cheapest first

### Layer A: no credentials, small code change (can be built right away on a branch, with tests)
| Check | Where | What it stops | Risk to genuine visitors |
|---|---|---|---|
| At most 3 stored enquiries per mobile number per day | Apps Script | One number flooding the sheet | None for normal use |
| Reject free text containing links (`http`, `www.`) or obvious spam words | Apps Script (and the form message) | Link spam | A customer pasting a Maps link; the WhatsApp handoff still carries it |
| Minimum time on the page before submit (about 3 seconds) | Form script sends `elapsed_ms`; Apps Script drops lower values | Simple bots | None |
| Keep the honeypot, repeat guard, hourly caps (already built) | Apps Script | Already working | None |
| Mark spam as Cancelled daily | You | Keeps counts honest | None |

Tests to add: a mock test for each rule (daily cap, link rejection, fast submit) next to the existing 24 receiver tests, plus a form test that the
WhatsApp and call handoff still happens when the endpoint rejects. Expected effort: about half a day.

### Layer B: free bot check (Cloudflare Turnstile): **OWNER credentials needed**
Recommended over a classic CAPTCHA because visitors usually see no puzzle.

What you do (about 10 minutes, on your phone or computer):
1. Create or open your own Cloudflare account (free plan).
2. Turnstile > Add site > enter the site address (the Netlify address now, the custom domain later; both can be added).
3. Copy the **Site key** (public) and keep the **Secret key** private.
4. Tell me only "the site key is ready" and paste the **site key** in chat if you want (it is public by design).
   **Never paste the secret key in chat.** You will paste it yourself into Apps Script: Project settings > Script properties > add `TURNSTILE_SECRET`.

What I build (on a separate branch and PR; no activation until you add the keys):
1. `site.config.json`: new empty field `turnstile_site_key`. Empty = feature off, exactly like GA4 today.
2. `build.py`: when the field is set, add Cloudflare's script and a hidden widget to the enquiry forms and the chat assistant; send the token in the payload as `bot_token`.
3. `apps-script/lead-receiver.gs`: when `TURNSTILE_SECRET` is set, verify the token with Cloudflare's server-side check (`UrlFetchApp`); store the lead only if it passes. If the secret is not set, behave as today.
4. Privacy page text switches on automatically with the site key: it will say that a Cloudflare bot check runs on the form and that Cloudflare receives the visitor's IP address and browser details.
5. Tests: mock "token valid", "token missing", "token invalid", "Cloudflare unreachable" (decision: store the lead, flagged `unverified`, so an outage never loses a genuine enquiry); the browser test confirms the WhatsApp/call handoff is unchanged.
6. Rollback: empty the site key and rebuild. No data is lost.

Things to verify before enabling (I cannot confirm them from here):
- Cloudflare's current free-plan terms and limits for Turnstile.
- That the Turnstile widget works inside the site's pages on a real phone (the preview test).
- Apps Script's `UrlFetchApp` permission prompt appears once for you to approve.

### Layer C: optional alternatives
- **Google reCAPTCHA:** works with Apps Script too, free tier with limits; shows more puzzles; needs a Google Cloud/reCAPTCHA setup. Turnstile is simpler.
- **IP rate limiting:** only possible by putting the site behind a proxy such as Cloudflare. Consider this only after a custom domain exists and abuse is actually visible.
- **Email alert per new enquiry:** already built (`NOTIFY_EMAIL` in the script). It sends the customer's details by email, so use only a mailbox you control.

## 3. What this will not do
- It will not stop a person typing fake details by hand. Only calling back can tell.
- It will not protect the Call and WhatsApp buttons. Those are plain links; nobody can be blocked from calling, and tap counts can be inflated.
- It will not make a lead "genuine". The dashboard figure stays "Enquiries not cancelled".

## 4. Recommended order
1. Now: owner approves Layer A. I build it on a new branch (not in PR #17 or #18, which stay small), with tests.
2. Before or soon after launch: owner creates the free Turnstile site and secret. I build Layer B.
3. Watch the sheet for two weeks after launch; add rules only for abuse that actually appears.
4. Revisit proxy-level limits only with a custom domain and real evidence.

## 5. Success measures (to read from the sheet, not guessed)
- Share of rows you mark Cancelled as spam, week by week.
- Number of rejected submissions (add a counter in the Events sheet when Layer A/B exist).
- No genuine customer reports that a call or WhatsApp handoff failed.

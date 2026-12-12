# Free bot-protection plan for the taxi enquiry forms

Status (12 December 2026): **Layer A is built and tested on branch `claude/bot-protection-layer-a`, not merged.** Layer B (Cloudflare Turnstile) is still only a plan: it needs your own keys.
No external service is contacted by anything here. Steps marked **OWNER** need your approval and credentials.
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

### Layer A: built (branch `claude/bot-protection-layer-a`)
| Check | How it works | Refusal reply (only the sheet row is refused) |
|---|---|---|
| **At most 3 enquiries per mobile number per day** | The Apps Script counts rows already in the sheet for that number in the last 24 hours (rolling). The same number written with spaces, with +91, or plain is counted as one number. The taxi sheet and the product sheet are counted separately. The free Google cache cannot remember for a full day, so the sheet itself is the memory. | `too many enquiries from this number today, please call instead` |
| **Links are blocked in typed text** | Refused if name, pickup, drop, notes, products, delivery place, service, vehicle or passengers contain `http://`, `https://`, `www.`, `t.me/`, `wa.me/`, `bit.ly/` or a bare domain such as `cheap-loans.xyz` or `shop.com/offer`. Email addresses are ignored, so "my email is asha@gmail.com" is fine. Ordinary text, times ("6.30 am", "5 p.m."), "Mr. Sharma" and "3.5 km" are accepted (tested). Checked for false alarms: a missing space after a full stop ("Katra.In the morning", "Jammu.Me tomorrow", "Please call.Thanks") is accepted; `.in` and `.me` count as links only with a slash after them, and other bare domains only when the ending is typed in small letters. | `links are not allowed in the enquiry text` |
| **Forms sent unrealistically fast are rejected** | `js/tracking.js` measures the time from the visitor's first tap in the form (or the chat assistant), or from page load if there was none, and sends it as `elapsed_ms`. The Apps Script refuses anything under 3,000 ms, a missing value, or an absurd one. The time itself is **not stored** anywhere. | `form sent too quickly` |

Already in place from before: honeypot, repeat guards, hourly caps, size limit, lockout, tap retention.

**Genuine customers are never blocked from reaching you.** The refusal happens inside the spreadsheet script, after the visitor has already been handed to Call and WhatsApp.
The website never waits for the reply (it cannot read it), so the "Call" and "WhatsApp" buttons and the pre-filled message appear in every case.
This is tested in a real browser for the instant-submit case, the unreachable-server case, the typed-link case and the contact-page form.

Honest limits of Layer A:
- A determined attacker can send a made-up `elapsed_ms` such as 8000. This stops simple bots and scripts, not careful ones. Layer B is the next step for those.
- A genuine customer who pastes a link in the message (for example a map pin) will not get a sheet row, but their WhatsApp message carries the link and reaches you. Ask them to share the pin on WhatsApp.
- Someone who really needs more than 3 bookings in a day with one number will still reach you by phone; only the sheet is limited.
- Customers who fill the whole form in under 3 seconds (browser autofill on a very simple form) will not get a sheet row but will still get the call/WhatsApp hand-over.

If you want different numbers, they are the first lines of `apps-script/lead-receiver.gs`: `MAX_ENQUIRIES_PER_MOBILE_PER_DAY`, `MIN_FILL_MS`, `LINK_FIELDS`. If you already pasted an older script into Apps Script, paste the new one over it and deploy a new version.

Tests (all passing): 8 new receiver tests (daily cap including number formats and the 24-hour roll-off and the product sheet, links refused in four fields across nine spam examples, ordinary text accepted across seven examples, fast / missing / invalid timing refused across eight cases, realistic timings accepted, taps unaffected), 5 new browser tests, and one added check in the assistant test.
A bug was found by these tests and fixed: two different product enquiries from the same mobile within 10 minutes were being merged as a "duplicate"; the product name is now part of the duplicate check.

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
1. Done: Layer A built on its own branch (PR #17 and #18 untouched), with tests. Waiting for your approval to open a pull request.
2. Before or soon after launch: owner creates the free Turnstile site and secret. I build Layer B.
3. Watch the sheet for two weeks after launch; add rules only for abuse that actually appears.
4. Revisit proxy-level limits only with a custom domain and real evidence.

## 5. Success measures (to read from the sheet, not guessed)
- Share of rows you mark Cancelled as spam, week by week.
- Number of rejected submissions (add a counter in the Events sheet when Layer A/B exist).
- No genuine customer reports that a call or WhatsApp handoff failed.

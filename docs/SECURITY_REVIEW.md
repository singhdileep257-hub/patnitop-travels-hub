# Security review: dashboard key and enquiry spam (12 December 2026)

Scope: `apps-script/lead-receiver.gs`, `js/dashboard.js`, `dashboard.html`, forms in `js/script.js`
and `js/agent.js`. Status: reviewed by reading the code and running the mock tests
(`tests/lead-receiver.test.js`, 24 passing). Not tested against a real Google Sheet.

## 1. Dashboard key exposure

### How it works today
- The key is a 32-character random value created by `createDashboardKey()` (UUID based) and kept
  in Apps Script properties.
- You type it into `dashboard.html`. The page sends it to your Apps Script address as
  `?action=stats&key=...` over HTTPS and keeps it only in `sessionStorage` (forgotten when the tab closes).
- The key is **not** in the website's own address, so it does not appear in the site's
  browser history, in Netlify logs, or in the `Referer` header sent by the site.
- The reply contains **counts only**: no names, no mobile numbers. After 10 wrong keys in an
  hour the endpoint locks until the hour ends.
- `dashboard.html` is `noindex, nofollow`, not in the sitemap, not linked from any page.

### Remaining weaknesses
| Weakness | Realistic impact |
|---|---|
| Key is in the query string of a request to script.google.com | It can show in browser developer tools, a screen share, a corporate proxy, or Google's request logs. Anyone who sees it can read the counts (not customer data). |
| One key for everything, no expiry | A leaked key works until you replace it. |
| The lockout is global, not per person | Someone guessing wrongly 10 times locks you out for up to an hour (denial of service on the dashboard only). |
| The page lives on a public address | Anyone can open the page, but it shows nothing without the key. |

### Recommendations (best first)
1. **Read the numbers in the Google Sheet itself.** It is protected by your Google login and
   2-step verification, and nothing travels over a URL. Leave `dashboard.html` unused. This
   removes the exposure entirely and costs nothing.
2. **If you keep the dashboard:** never share your screen while it is open, never paste the link
   with the key, and **replace the key** by running `createDashboardKey` again after any
   doubt, after a staff change, and every few months. (Redeploying is not needed for a new key.)
3. **Optional later improvement** (needs a live test, so not done here): send the key in a POST
   body instead of the query string, so it stays out of URLs and logs.
4. Counts are not customer data, but do not treat them as secret-free: they show your business
   volume. Do not publish the dashboard address.

## 2. Spam protection of the enquiry endpoint

### What exists
Honeypot field, bad-key lockout, repeat-tap and repeat-enquiry guards, hourly caps (600 taps,
60 enquiries), 20,000-character limit, generic error replies, spreadsheet formula neutralising,
automatic clean-up of old tap records, mobile-number format check.

### Honest limits
- The endpoint has to be public for the website to call it. Apps Script cannot see a visitor's IP
  address, so it **cannot block one abuser**; the hourly caps are shared by everyone.
- A determined attacker can fill the 60-per-hour enquiry cap, which would make genuine visitors see
  "busy, please call instead". That is a safe failure (they can still call or WhatsApp), but it
  is a nuisance. Nobody can read customer data this way.
- Tap counts can be inflated by a script. Treat them as interest, not proof of calls.

### Practical improvements, ranked by value for effort
| # | Improvement | Needs from you | Effort |
|---|---|---|---|
| 1 | **Free bot check (Cloudflare Turnstile or Google reCAPTCHA)** on the enquiry forms; the Apps Script verifies the token. Blocks most automated spam. | A free Turnstile/reCAPTCHA site key and secret from your own account. Never paste the secret in chat. | Medium |
| 2 | **Alert on each new enquiry.** Already built: set `NOTIFY_EMAIL` at the top of the Apps Script (free allowance is about 100 mails a day). The mail contains the customer's name and details, so use only a mailbox you control. You see spam fast and can reply to real leads quickly. | Your decision and an email address | None (a one-line setting) |
| 3 | **Block links and obvious spam words in free text**; allow at most 3 enquiries per mobile number per day | None | Small |
| 4 | **Minimum fill time** (reject forms submitted in under about 3 seconds). Cheap, catches simple bots only. | None | Small |
| 5 | **Mark spam as Cancelled** in the sheet every day; the "Enquiries not cancelled" figure then stays meaningful | Your routine | None |
| 6 | **IP-level limits** by putting the site behind a free proxy such as Cloudflare. Only worth it once you have a custom domain and see real abuse. | Domain access | Larger |

### Not recommended
- Paid services or paid add-ons (you asked for none).
- Collecting more personal data (such as email or address) just to filter spam.
- Hiding the failure: the site must keep saying "call or WhatsApp" when saving fails.

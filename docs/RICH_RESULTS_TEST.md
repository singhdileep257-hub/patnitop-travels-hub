# Testing the structured data with Google's tools

Free, takes about 10 minutes. Nothing is published or changed; these tools only read a page.
The repository's own checks (valid JSON, FAQ equals the visible FAQ, no rating or review markup, no
unverified location) already pass, but **no Google tool has been run by me**, so this is the real check.

## Tool 1: Google Rich Results Test
Address: https://search.google.com/test/rich-results

1. Open it on a computer (it works on a phone but is cramped).
2. Choose the **URL** tab, paste a page address, press **Test URL**. Wait about a minute.
3. If it says Google cannot fetch the page (a Netlify preview can be blocked), use the **Code** tab instead:
   open the page, choose "View page source" (Ctrl+U), copy everything, paste it into the Code box, press **Test code**.
4. Open each detected item (click it) to see warnings.

Pages to test (use the preview address while PR #17 is open, or the live address after launch):
| # | Page | Why |
|---|---|---|
| 1 | `/index.html` | Homepage: business, website |
| 2 | `/ramban-taxi-service.html` | One of the 8 new pages, with FAQ and form |
| 3 | `/banihal-taxi-service.html` | Same type of page |
| 4 | `/nathatop-sanasar-taxi.html` | Carries the four-tyre vehicle FAQ |
| 5 | `/katra-to-jammu-taxi.html` | New route page |
| 6 | `/contact.html` | Address and phone |

Preview address pattern: `https://deploy-preview-17--patnitoptravelshub.netlify.app/ramban-taxi-service.html`

### What a good result looks like
- **Breadcrumbs: valid** on the inner pages.
- **FAQ: valid.** Note: since 2023 Google shows FAQ rich results in search mainly for well-known government and health sites, so for a taxi business the test can say "valid" while search shows no FAQ dropdown. That is normal and not a fault.
- **0 errors** on every page. **Warnings** about "optional" fields are acceptable; write them down.
- TravelAgency, TaxiService and the business details are usually **not** listed by this tool (they are not rich-result types). Check them in Tool 2.

### What counts as a problem
- Any item marked with a red **Error**, for example "Missing field ...".
- A FAQ answer that shows the text `&amp;` instead of `&` (this was fixed; report it if you still see it).
- An address, phone number other than 9103331334, rating, review count or star value anywhere. There must be none.

## Tool 2: Schema Markup Validator (checks every type, not only rich results)
Address: https://validator.schema.org

1. Choose **Fetch URL** (or **Paste code**), enter the same page, press **Run Test**.
2. Expected types on a service page: `TravelAgency`, `BreadcrumbList`, `FAQPage`, `TaxiService`.
3. Expected: **0 errors**. Warnings are okay; copy them to me.

## What to send me
For each of the 6 pages: the number of **errors** and **warnings**, and a screenshot of any red or yellow item.
I will fix real errors on a branch and re-run all tests.

## Do not
- Do not use "Request indexing" or any Search Console action for a preview address. Previews are private test copies.
- Do not add reviews, ratings or prices to make a warning go away. Warnings about missing optional fields are fine.

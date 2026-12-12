# Testing the Netlify preview on a real phone

Takes about 15 minutes. Use a phone you trust; do not send real enquiries to real customers.
Nothing here publishes anything: a preview is a private test copy.

## Get the link
- **PR #17:** https://deploy-preview-17--patnitoptravelshub.netlify.app (works only while PR #17 is open)
- **PR #18:** has no preview yet, because its base is not `main`. After #17 is merged and #18 is
  retargeted to `main` (your approval), Netlify creates `https://deploy-preview-18--patnitoptravelshub.netlify.app`.
- On GitHub: open the pull request > scroll to the checks box > "Deploy Preview" > "Details".
- Tip: open the link in Chrome (Android) or Safari (iPhone). Test once in each if you can.

## Checks (tick each; note the phone model and browser)
**A. Header and layout (homepage)**
1. Logo, business name, phone button and menu icon do not touch or overlap. No sideways scrolling.
2. Rotate the phone: still fine.
3. Tap the menu icon: the list opens; tap "Taxi Services": it opens.

**B. Call and WhatsApp**
4. Tap the header phone button: the dialer opens with **9103331334**. Cancel the call.
5. Tap "Call" in the bottom bar: same number.
6. Tap "WhatsApp" in the bottom bar: WhatsApp opens with a message ready to **+91 91033 31334**. **Do not send it**; go back.

**C. Book Now and forms**
7. Open "Jammu to Patnitop taxi". Tap "Book Now" in the bottom bar: the page jumps to the form on the same page.
8. Open "Nathatop & Sanasar". In "Vehicle Preference" you should see Dzire, Ertiga, Glanza,
   Innova / Toyota Crysta and "Not sure". **Tempo Traveller and Urbania must not be listed.**
9. Fill the form with test details (name "Test", any made-up 10-digit mobile number, a future date) and submit.
   Expected: a message saying your details are ready and to call or send on WhatsApp, and that
   **this is an enquiry, not a confirmed booking**. It must **not** say "booked" or "submitted successfully".
10. The keyboard should not zoom the page when you tap a field.

**C2. Call and WhatsApp always work (bot protection, only on the branch that has it)**
These checks matter only after `claude/bot-protection-layer-a` is part of the preview you open.
- Fill and submit a form very quickly (under 3 seconds, for example using autofill). You should still see the
  "details are ready" box with **Call** first and **WhatsApp** second. The sheet may refuse the row; you will not notice.
- Put a web link in the message box (for example `https://maps.app.goo.gl/example`) and submit. The WhatsApp message must contain your link.
- Turn on aeroplane mode, submit, and check that Call and WhatsApp still appear.

**D. Chat assistant**
11. Tap the round chat button, choose "Book a Taxi" > "Nathatop & Sanasar Sightseeing" and start an enquiry.
    At the vehicle step Tempo Traveller and Urbania must not appear.

**E. Reviews (only on the #18 preview, after retargeting)**
12. The "Google Reviews" section shows a button "View Google Reviews". Tap it: Google Maps opens the
    Patnitop Travels Hub listing. It is expected to open the business page, not the write-a-review form.

**F. Pages and redirects**
13. Open `/ramban-taxi-service` and `/banihal-taxi-service`: both load with a form.
14. Open `/ramban-taxi.html` and `/banihal-taxi.html`: both must **redirect** to the `-service` pages.
15. Open `/privacy.html`: updated date 12 December 2026 and a "How long we keep it" section.
16. Open `/dashboard.html`: it asks for a key and shows nothing without one. (It must not be linked anywhere.)

**G. Speed feel**
17. On mobile data, the homepage should become usable in a few seconds. Note if anything feels slow.

## Report back
Send me: phone model, browser, which numbers failed, and a screenshot of anything odd.
Reading the page source on a phone is hard; for the canonical address, open the preview on a
computer and use "View page source".

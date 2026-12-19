# Android phone test checklist (Call, WhatsApp, Taxi form, Hotel enquiry)

Use this on a real Android phone (Chrome) before approving the merge of PR #17. It is
the short, focused version. The longer one is `docs/PHONE_PREVIEW_TEST.md`.

Nothing here sends a real booking. **Do not send the WhatsApp message and do not
place the call.** Cancel at the dialer.

Correct business number everywhere: **+91 91033 31334 (9103331334)**.
Any other number, on any page, is a FAIL.

Open the Netlify Deploy Preview of PR #17 (GitHub, PR #17, "Checks", "Deploy Preview", "Details").

## 1. Call button (test on 3 pages: homepage, Jammu Airport taxi, Hotel Booking)
| # | Step | Expected | PASS / FAIL |
|---|------|----------|-------------|
| 1.1 | Tap the phone button in the header | Dialer opens with 9103331334 (+91 91033 31334). Cancel. | |
| 1.2 | Tap "Call" in the bottom bar | Same number | |
| 1.3 | Tap any "Call now" button in the page body | Same number | |
| 1.4 | Long-press a phone link | Link shows `tel:+919103331334` | |

## 2. WhatsApp button (same 3 pages)
| # | Step | Expected | PASS / FAIL |
|---|------|----------|-------------|
| 2.1 | Tap "WhatsApp" in the bottom bar | WhatsApp opens, chat with +91 91033 31334, message ready to send. **Do not send.** | |
| 2.2 | On Jammu Airport taxi, tap the WhatsApp button | Message mentions the airport and has blank lines for pickup, drop, date, people | |
| 2.3 | If WhatsApp is not installed | Browser opens wa.me page; number is still 919103331334 | |

## 3. Taxi booking form (page: Jammu to Patnitop taxi, and Contact page)
| # | Step | Expected | PASS / FAIL |
|---|------|----------|-------------|
| 3.1 | Tap "Book Now" in the bottom bar | Page jumps to the enquiry form on the same page | |
| 3.2 | Tap each field | Keyboard opens, page does not zoom, no sideways scroll | |
| 3.3 | Submit with an empty name | A clear message asks for the missing detail | |
| 3.4 | Fill name "Test", a made-up 10-digit mobile number, a future date, submit | Message says details are ready: call or send on WhatsApp. It says this is an enquiry, **not a confirmed booking**. It must not say "booked" or "submitted successfully". | |
| 3.5 | After 3.4 | Call and WhatsApp buttons in that message still work | |
| 3.6 | Open "Nathatop & Sanasar" and check Vehicle | Dzire, Ertiga, Glanza, Innova / Toyota Crysta, "Not sure". **No Tempo Traveller, no Urbania.** | |

## 4. Hotel enquiry
There is no separate hotel form. A hotel request goes through the same enquiry form
(question "Hotel required") on the Contact page, or through the Hotel Booking page buttons.
| # | Step | Expected | PASS / FAIL |
|---|------|----------|-------------|
| 4.1 | Open Hotel Booking and tap "Book a Taxi" or "Contact page" | Opens the Contact page at the form | |
| 4.2 | Set "Hotel required" to Yes and submit test details | Same enquiry-not-booking message; summary mentions the hotel request | |
| 4.3 | Open "Patnitop Hotel Pickup and Drop Taxi" | Page loads, says Patnitop Travels Hub has **no office at hotels**, form and buttons work | |

## 5. New pages (added after PR #17, on the branch `claude/seo-lead-improvements`)
Open `udhampur-railway-station-taxi`, `ertiga-taxi-booking`, `patnitop-hotel-pickup-taxi`: each loads, has one Call and one WhatsApp button with the right number, and a working form.

## 6. Report back
Phone model, Android version, browser, and the numbers of any FAIL (with a screenshot).
All PASS means you can approve the merge of PR #17.

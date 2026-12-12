# Moving to a custom domain

The site address is set in one place, so the change is small. **Do this on the day the domain is
live, not before**: until then the canonical and sitemap addresses must match the address that
actually works, which today is `https://patnitoptravelshub.netlify.app`.

## Why it matters
`site_url` is used for every canonical tag, the sitemap, `robots.txt`, structured data (JSON-LD)
and Open Graph links. If you add a domain but leave the Netlify address here, Google is told
the Netlify address is the "real" one.

## What was tested (12 December 2026)
A scratch copy was built with a placeholder domain (`https://www.example-final-domain.test`,
not a real site). Result: build succeeded, all 36 sitemap URLs, every canonical, the `robots.txt`
Sitemap line and the structured data switched to the new address, and zero old addresses were
left in site files. `check_site.py`, `seo_phone_schema.test.py`, `lead_system.test.py` and
`kashmir_pages.test.py` passed. (`kashmir_pages.test.py` used to contain the Netlify address
hard-coded; it now reads `site_url`.) The real domain has not been tested because it is not known yet.

## Steps (owner approval needed for each live step)
1. In Netlify: Site configuration > Domain management > add the domain. Follow Netlify's DNS
   instructions with your domain registrar. HTTPS is issued by Netlify for free.
2. Set **one primary domain** (with or without `www`) and let Netlify redirect the other to it.
   Also redirect the old `patnitoptravelshub.netlify.app` address to the primary domain
   (Netlify does this automatically once a custom domain is primary).
3. Edit `site.config.json`: `"site_url": "https://your-domain.example"` (no trailing slash, no path).
4. Run `python3 build.py`, then all tests, then commit the regenerated files in a small PR.
5. After that PR is merged and live: in Google Search Console add the new domain as a property,
   submit `https://your-domain.example/sitemap.xml`, and use "Inspect URL" on the key pages
   (list in `docs/SEARCH_CONSOLE_INDEXING.md`; replace the address there too).
6. Update the website address on your Google Business Profile (a separate task that only you
   approve; it is not touched by this repository).
7. Check on a phone: homepage, one route page, `view-source` shows the new canonical, and
   `http://` and the other `www` variant redirect to the primary domain.

## Do not
- Do not change `site_url` before the domain works. Canonicals would point to a dead address.
- Do not leave two live addresses without a redirect: that creates duplicate content.

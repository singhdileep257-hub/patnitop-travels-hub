// Tests for the Google reviews feed (apps-script/google-reviews.gs) and the page script (js/reviews.js).
// The Google API and the web address are FAKED: no real review, account or key is used.
//   node tests/google-reviews.test.js
const assert = require('assert');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
let chromium;
try { ({ chromium } = require('playwright')); } catch (e) { ({ chromium } = require('/opt/npm-tools/node_modules/playwright')); }
const ROOT = path.resolve(__dirname, '..');
const EP = 'https://script.google.com/macros/s/TESTID/exec';
let passed = 0; const failed = [];
async function test(n, f) { try { await f(); passed++; console.log('  ok   ' + n); } catch (e) { failed.push(n); console.log('  FAIL ' + n + '\n       ' + e.message); } }

// ---------- Apps Script with a fake Google ----------
const DAY = 86400000;
function env(apiPages) {
  const sheets = {}, props = {}, cache = {}, calls = [];
  const clock = { t: Date.parse('2026-12-17T00:00:00Z') };           // fake time, moved by the tests
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  const mkSheet = name => (sheets[name] = sheets[name] || { rows: [], clear() { this.rows = []; }, getLastRow() { return this.rows.length; },
    getRange(r, c, nr, nc) { const s = this; return { setNumberFormat(f) { s.format = f; return this; }, setValues(v) { v.forEach((row, i) => { s.rows[r - 1 + i] = row.slice(); }); return this; }, setFontWeight() { return this; },
      getValues() { return s.rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); } }; }, setFrozenRows() {} });
  const sandbox = {
    console, Date: FakeDate, JSON, String, Number, Math, encodeURIComponent,
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: n => sheets[n] || null, insertSheet: n => mkSheet(n) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = v; }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    ScriptApp: { getOAuthToken: () => 'FAKE-TOKEN', getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyHours: () => ({ create() {} }) }) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    UrlFetchApp: { fetch(url, opts) {
      calls.push({ url, auth: opts.headers.Authorization });
      const hit = apiPages(url);
      return { getResponseCode: () => hit.code || 200, getContentText: () => JSON.stringify(hit.body || {}) };
    } }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script/google-reviews.gs'), 'utf8'), sandbox);
  return { sandbox, sheets, props, calls, clock, advance: ms => { clock.t += ms; }, get: () => JSON.parse(sandbox.doGet().text) };
}
const api = reviews => url => {
  if (url.includes('mybusinessaccountmanagement')) return { body: { accounts: [{ name: 'accounts/1' }] } };
  if (url.includes('mybusinessbusinessinformation')) return { body: { locations: [{ name: 'locations/2' }] } };
  if (url.includes('/reviews')) return { body: { reviews, averageRating: 4.5, totalReviewCount: reviews.length } };
  return { code: 404 };
};
const R = (id, name, star, comment, t) => ({ reviewId: id, reviewer: { displayName: name, profilePhotoUrl: 'https://x/p.jpg' }, starRating: star, comment, createTime: t, updateTime: t });

(async () => {
  await test('sync stores real reviews; web address returns name, stars, text, date, newest first', () => {
    const e = env(api([R('a', 'Asha K', 'FIVE', 'Great trip to Patnitop', '2026-11-02T10:00:00Z'), R('b', 'Ravi S', 'THREE', 'Okay ride', '2026-12-01T10:00:00Z')]));
    e.sandbox.syncReviews();
    const out = e.get();
    assert.strictEqual(out.ok, true);
    assert.deepStrictEqual(out.reviews.map(r => [r.name, r.stars, r.text, r.date]), [['Ravi S', 3, 'Okay ride', '2026-12-01'], ['Asha K', 5, 'Great trip to Patnitop', '2026-11-02']]);
    assert.strictEqual(out.average, 4.5); assert.strictEqual(out.total, 2);
  });
  await test('every review is kept: low stars are NOT hidden; rating-only reviews are not shown as empty cards', () => {
    const e = env(api([R('a', 'A', 'ONE', 'Bad experience', '2026-12-01T00:00:00Z'), R('b', 'B', 'FIVE', '', '2026-12-02T00:00:00Z')]));
    e.sandbox.syncReviews();
    const out = e.get();
    assert.strictEqual(out.reviews.length, 1); assert.strictEqual(out.reviews[0].stars, 1);
    assert.strictEqual(e.sheets['Google Reviews'].rows.length, 3, 'both stored in the sheet');
  });
  await test('uses the owner token only in the Authorization header; finds account and location by itself; no secrets in output', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')]));
    e.sandbox.syncReviews();
    assert(e.calls.every(c => c.auth === 'Bearer FAKE-TOKEN'));
    assert(e.calls.some(c => c.url.includes('v4/accounts/1/locations/2/reviews')));
    const text = e.sandbox.doGet().text;
    assert(!/FAKE-TOKEN|profilePhoto|p\.jpg|reviewId/.test(text), 'no token, photo or id leaks');
  });
  await test('anonymous reviewers keep the name Google shows; text is kept EXACTLY (translation note, spaces, long text); formulas cannot run', () => {
    const tr = '(Translated by Google) Very good\n\n(Original)\nबहुत अच्छा';
    const long = 'Long review. '.repeat(300) + 'END';
    const e = env(api([R('a', '', 'FIVE', tr, '2026-12-01T00:00:00Z'), R('b', 'Z', 'FIVE', '=HYPERLINK("http://x")', '2026-12-02T00:00:00Z'), R('c', 'Long Name '.repeat(12), 'FOUR', long, '2026-12-03T00:00:00Z')]));
    e.sandbox.syncReviews();
    const out = e.get();
    assert.strictEqual(out.reviews.find(r => r.date === '2026-12-01').text, tr);
    assert.strictEqual(out.reviews.find(r => r.date === '2026-12-01').name, 'A Google user');
    assert.strictEqual(out.reviews.find(r => r.date === '2026-12-03').text, long, 'long text not shortened');
    assert.strictEqual(out.reviews.find(r => r.date === '2026-12-03').name, 'Long Name '.repeat(12), 'name not shortened');
    assert.strictEqual(e.sheets['Google Reviews'].format, '@', 'review cells are plain text, so formulas cannot run');
    assert(out.reviews.some(r => r.text === '=HYPERLINK("http://x")'), 'text kept as written');
  });
  await test('a Google API error stops the sync and leaves the old reviews in place', () => {
    const good = env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')]));
    good.sandbox.syncReviews();
    let fail = false; const e2 = good; e2.sandbox.UrlFetchApp.fetch = () => ({ getResponseCode: () => 403, getContentText: () => '{"error":"denied"}' });
    assert.throws(() => e2.sandbox.syncReviews(), /403/);
    assert.strictEqual(e2.get().reviews.length, 1);
  });
  // ===== Rule 1: exact text, name and owner reply (no truncation, no modification) =====
  await test('RULE 1 exact: text, name and owner reply are served AND stored byte-for-byte (spaces, newlines, emoji, RTL, translation note, very long)', () => {
    const odd = '  leading and trailing spaces  \n\nline two\t(tab)  double  spaces \u{1F697}\u{1F3D4}\uFE0F \u05E9\u05DC\u05D5\u05DD (Translated by Google) x (Original) y ';
    const longText = 'L'.repeat(5000), longReply = 'R'.repeat(3000), longName = 'N'.repeat(200);
    const items = [
      Object.assign(R('a', '  Asha  K \u{1F60A} ', 'FIVE', odd, '2026-12-01T10:00:00Z'), { reviewReply: { comment: '  Thank you!\n\nSee you again \u{1F64F}  ' } }),
      Object.assign(R('b', longName, 'FOUR', longText, '2026-12-02T10:00:00Z'), { reviewReply: { comment: longReply } })
    ];
    const e = env(api(items)); e.sandbox.syncReviews();
    const out = e.get();
    const a1 = out.reviews.find(r => r.date === '2026-12-01'), b1 = out.reviews.find(r => r.date === '2026-12-02');
    assert.strictEqual(a1.text, odd); assert.strictEqual(a1.name, '  Asha  K \u{1F60A} '); assert.strictEqual(a1.reply, '  Thank you!\n\nSee you again \u{1F64F}  ');
    assert.strictEqual(b1.text, longText, 'text over 1500 chars not cut'); assert.strictEqual(b1.reply, longReply, 'reply over 800 chars not cut'); assert.strictEqual(b1.name, longName, 'name over 80 chars not cut');
    const rows = e.sheets['Google Reviews'].rows;   // stored copy is also unmodified
    assert(rows.some(r => r[1] === '  Asha  K \u{1F60A} ' && r[3] === odd && r[6] === '  Thank you!\n\nSee you again \u{1F64F}  '));
    assert(rows.some(r => r[3] === longText && r[6] === longReply && r[1] === longName));
  });
  await test('RULE 1 exact: a reply-less review has an empty reply, nothing invented; missing name stays "A Google user"', () => {
    const e = env(api([R('a', undefined, 'TWO', 'Slow pickup', '2026-12-01T00:00:00Z')])); e.sandbox.syncReviews();
    const r = e.get().reviews[0];
    assert.strictEqual(r.reply, ''); assert.strictEqual(r.name, 'A Google user'); assert.strictEqual(r.text, 'Slow pickup'); assert.strictEqual(r.stars, 2);
  });
  await test('RULE 1 failure: a re-sync that changes the wording on Google shows the new exact wording, never an old or edited copy', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'First version', '2026-12-01T00:00:00Z')])); e.sandbox.syncReviews();
    e.sandbox.UrlFetchApp.fetch = url => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(url.includes('/reviews') ? { reviews: [R('a', 'A', 'FOUR', 'Edited by customer  ', '2026-12-01T00:00:00Z')], averageRating: 4, totalReviewCount: 1 } : { accounts: [], locations: [] }) });
    e.sandbox.syncReviews();
    const out = e.get(); assert.strictEqual(out.reviews.length, 1); assert.strictEqual(out.reviews[0].text, 'Edited by customer  '); assert.strictEqual(out.reviews[0].stars, 4);
  });

  // ===== Rule 2: hide after 7 days (feed side) =====
  const fresh = () => env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')]));
  await test('RULE 2 boundary: shown at 6d23h59m and at exactly 7d; hidden from 7d + 1 second; stale flag set, no rating/count, still stored', () => {
    const e = fresh(); e.sandbox.syncReviews();
    e.advance(7 * DAY - 60000); assert.strictEqual(e.get().reviews.length, 1, '6d23h59m');
    e.advance(60000);           assert.strictEqual(e.get().reviews.length, 1, 'exactly 7d');
    e.advance(1000);
    const out = e.get(); assert.deepStrictEqual(out.reviews, []); assert.strictEqual(out.stale, true); assert.strictEqual(out.average, null); assert.strictEqual(out.total, null);
    assert(e.sheets['Google Reviews'].rows.length > 1, 'copy is kept (up to 25 days) so a recovered sync is not needed to explain it');
  });
  await test('RULE 2 failure: a cached copy cannot keep reviews on the site past 7 days (cache filled at 6d23h58m, asked again 3 minutes later)', () => {
    const e = fresh(); e.sandbox.syncReviews();
    e.advance(7 * DAY - 120000); assert.strictEqual(e.get().reviews.length, 1);
    e.advance(180000); assert.deepStrictEqual(e.get().reviews, []);
  });
  await test('RULE 2 failure: a failed sync does NOT restart the 7-day clock', () => {
    const e = fresh(); e.sandbox.syncReviews();
    e.advance(5 * DAY); e.sandbox.UrlFetchApp.fetch = () => ({ getResponseCode: () => 500, getContentText: () => 'oops' });
    assert.throws(() => e.sandbox.syncReviews(), /500/);
    assert.strictEqual(e.get().reviews.length, 1, 'day 5 still shown');
    e.advance(2 * DAY + 1000); assert.deepStrictEqual(e.get().reviews, [], 'day 7+ hidden although a sync was attempted on day 5');
  });
  await test('RULE 2 recovery: after hiding, a successful sync brings reviews back with the new data', () => {
    const e = fresh(); e.sandbox.syncReviews();
    e.advance(9 * DAY); assert.deepStrictEqual(e.get().reviews, []);
    e.sandbox.syncReviews(); const out = e.get(); assert.strictEqual(out.reviews.length, 1); assert.notStrictEqual(out.stale, true);
  });
  await test('RULE 2 failure: no sync has ever run (no timestamp) -> nothing is served, no crash', () => {
    const e = env(api([])); const out = e.get();
    assert.deepStrictEqual(out.reviews, []); assert.strictEqual(out.ok, true);
  });
  await test('RULE 2 failure: damaged timestamp is treated as too old (nothing served)', () => {
    const e = fresh(); e.sandbox.syncReviews(); e.props.SUMMARY = '{not json';
    assert.deepStrictEqual(e.get().reviews, []);
    e.props.SUMMARY = JSON.stringify({ updated: 'garbage' }); e.sandbox.CacheService.getScriptCache().remove('payload');
    assert.deepStrictEqual(e.get().reviews, []);
  });

  // ===== Rule 3: wipe the stored copy after 25 days, even if sync fails =====
  const failWith = (e, how) => { e.sandbox.UrlFetchApp.fetch = how === 'throw' ? () => { throw new Error('network down'); } : how === 'badjson' ? () => ({ getResponseCode: () => 200, getContentText: () => '<html>' }) : () => ({ getResponseCode: () => how, getContentText: () => '{}' }); };
  await test('RULE 3 boundary (failed sync): kept at 24d23h59m and at exactly 25d, wiped from 25d + 1 second; summary deleted too', () => {
    const e = fresh(); e.sandbox.syncReviews(); failWith(e, 403);
    e.advance(25 * DAY - 60000); assert.throws(() => e.sandbox.syncReviews(), /403/); assert(e.sheets['Google Reviews'].rows.length > 1, '24d23h59m kept');
    e.advance(60000);           assert.throws(() => e.sandbox.syncReviews(), /403/); assert(e.sheets['Google Reviews'].rows.length > 1, 'exactly 25d kept');
    e.advance(1000);            assert.throws(() => e.sandbox.syncReviews(), /403/);
    assert.strictEqual(e.sheets['Google Reviews'].rows.length, 0, 'wiped'); assert(!e.props.SUMMARY, 'summary removed');
    assert.deepStrictEqual(e.get().reviews, []);
  });
  for (const how of [401, 403, 404, 429, 500, 503, 'throw', 'badjson']) {
    await test('RULE 3 failure scenario: sync keeps failing (' + (how === 'throw' ? 'network error' : how === 'badjson' ? 'garbage reply' : 'HTTP ' + how) + ') -> copy wiped after 25 days', () => {
      const e = fresh(); e.sandbox.syncReviews(); failWith(e, how);
      e.advance(26 * DAY);
      assert.throws(() => e.sandbox.syncReviews(), how === 'throw' ? /network down/ : how === 'badjson' ? /JSON|Unexpected/i : new RegExp('Google API answered ' + how));
      assert.strictEqual(e.sheets['Google Reviews'].rows.length, 0);
      assert(!e.props.SUMMARY, 'summary removed');
    });
  }
  await test('RULE 3 failure: a failed sync before day 25 never wipes (revoked login at day 10 -> copy kept but hidden)', () => {
    const e = fresh(); e.sandbox.syncReviews(); failWith(e, 401);
    e.advance(10 * DAY); assert.throws(() => e.sandbox.syncReviews(), /401/);
    assert(e.sheets['Google Reviews'].rows.length > 1); assert.deepStrictEqual(e.get().reviews, []);
  });
  await test('RULE 3 failure: sync trigger stopped entirely (nobody calls syncReviews) -> the next visit to the web address wipes at 25d + 1s, not before', () => {
    const e = fresh(); e.sandbox.syncReviews();
    e.advance(25 * DAY); e.get(); assert(e.sheets['Google Reviews'].rows.length > 1, 'exactly 25d kept');
    e.advance(1000); const out = e.get();
    assert.strictEqual(e.sheets['Google Reviews'].rows.length, 0); assert.deepStrictEqual(out.reviews, []);
    assert(!e.props.SUMMARY);
  });
  await test('RULE 3: after a wipe, a later successful sync restores reviews from Google (nothing stale left behind)', () => {
    const e = fresh(); e.sandbox.syncReviews(); e.advance(30 * DAY); e.get();
    e.sandbox.UrlFetchApp.fetch = url => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(url.includes('/reviews') ? { reviews: [R('z', 'Zed', 'FIVE', 'New one', '2027-01-10T00:00:00Z')], averageRating: 5, totalReviewCount: 1 } : { accounts: [{ name: 'accounts/1' }], locations: [{ name: 'locations/2' }] }) });
    e.sandbox.syncReviews(); const out = e.get();
    assert.deepStrictEqual(out.reviews.map(r => r.name), ['Zed']);
  });
  await test('RULE 3: a review deleted on Google disappears from the copy at the next sync (sheet is rewritten, not appended)', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'One', '2026-12-01T00:00:00Z'), R('b', 'B', 'FIVE', 'Two', '2026-12-02T00:00:00Z')])); e.sandbox.syncReviews();
    e.sandbox.UrlFetchApp.fetch = url => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify(url.includes('/reviews') ? { reviews: [R('b', 'B', 'FIVE', 'Two', '2026-12-02T00:00:00Z')], averageRating: 5, totalReviewCount: 1 } : { accounts: [{ name: 'accounts/1' }], locations: [{ name: 'locations/2' }] }) });
    e.sandbox.syncReviews(); assert.deepStrictEqual(e.get().reviews.map(r => r.text), ['Two']);
    assert.strictEqual(e.sheets['Google Reviews'].rows.filter(r => r[3] === 'One').length, 0);
  });
  await test('empty profile returns ok with no reviews (site keeps its fallback)', () => {
    const e = env(api([]));
    e.sandbox.syncReviews();
    assert.deepStrictEqual(e.get().reviews, []);
  });

  // ---------- page script in a real browser ----------
  const server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = path.join(ROOT, p);
    if (f.startsWith(ROOT) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { 'Content-Type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] || 'application/octet-stream' }); return fs.createReadStream(f).pipe(res); }
    res.writeHead(404); res.end();
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch();
  async function show(feed, width = 360) {
    const ctx = await browser.newContext({ viewport: { width, height: 800 } });
    const page = await ctx.newPage(); page.errors = [];
    page.on('pageerror', e => page.errors.push(e.message));
    await page.route('**/*', route => {
      const u = route.request().url();
      if (u.startsWith(EP)) return feed === 'down' ? route.abort() : route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: typeof feed === 'string' ? feed : JSON.stringify(feed) });
      if (u.startsWith(base)) return route.continue();
      return route.fulfill({ status: 200, body: '' });
    });
    await page.goto(base + '/index.html');
    // The deployed page only has the feed address when the owner sets reviews_endpoint; here we switch it on for the test.
    await page.evaluate(ep => { document.getElementById('ptv-reviews').setAttribute('data-endpoint', ep); const s = document.createElement('script'); s.src = 'js/reviews.js'; document.body.appendChild(s); }, EP);
    await page.waitForTimeout(700);
    return { page, ctx };
  }
  const feed = { ok: true, average: 4.7, total: 12, reviews: [{ name: 'Asha K', stars: 5, text: 'Great trip <b>bold</b> & safe', date: '2026-11-02', reply: 'Thank you' }, { name: 'Ravi S', stars: 3, text: 'Okay', date: '2026-12-01', reply: '' }] };

  await test('browser: real names, star ratings, text, dates are shown; fallback card hidden; text is not run as HTML', async () => {
    const { page, ctx } = await show(feed);
    assert.strictEqual(await page.locator('#ptv-reviews .rv-card').count(), 2);
    const t = await page.locator('#ptv-reviews').innerText();
    assert(/Asha K/.test(t) && /Ravi S/.test(t) && /2 November 2026/.test(t) && /1 December 2026/.test(t));
    assert(t.includes('Great trip <b>bold</b> & safe'), 'markup shown as plain text');
    assert.strictEqual(await page.locator('#ptv-reviews b').count(), 0);
    assert.strictEqual(await page.getAttribute('#ptv-reviews .rv-card .rv-stars', 'aria-label'), '5 out of 5 stars');
    assert(/Google rating 4\.7 out of 5, from 12 Google reviews/.test(t));
    assert.strictEqual(await page.locator('#ptv-reviews .rv-fallback').isVisible(), false);
    assert.deepStrictEqual(page.errors, []); await ctx.close();
  });
  await test('browser: long review has Read more / Show less, full original text stays on the page, attribution + Google link shown', async () => {
    const txt = 'Original words. '.repeat(40);
    const { page, ctx } = await show(Object.assign({}, feed, { reviews: [{ name: 'Long R', stars: 5, text: txt, date: '2026-12-01' }, feed.reviews[1]] }));
    assert.strictEqual((await page.locator('#ptv-reviews .rv-text').first().textContent()), txt, 'full text in the page');
    assert.strictEqual(await page.locator('#ptv-reviews .rv-more').count(), 1, 'short review has no button');
    const h0 = await page.locator('#ptv-reviews .rv-text').first().evaluate(e => e.getBoundingClientRect().height);
    await page.click('#ptv-reviews .rv-more');
    const h1 = await page.locator('#ptv-reviews .rv-text').first().evaluate(e => e.getBoundingClientRect().height);
    assert(h1 > h0, 'expands'); assert.strictEqual(await page.textContent('#ptv-reviews .rv-more'), 'Show less');
    assert(await page.locator('#ptv-reviews .rv-note a[href^="https://maps.app.goo.gl"]').isVisible());
    assert(/Reviews from Google/.test(await page.textContent('#ptv-reviews .rv-note')));
    const box = await page.locator('#ptv-reviews .rv-more').boundingBox(); assert(box.height >= 44);
    await ctx.close();
  });
  await test('RULE 2 browser: the 7-day "stale" answer from the feed brings the original review card + Google link back and shows no stars, rating or count', async () => {
    const { page, ctx } = await show({ ok: true, stale: true, updated: '2026-12-01T00:00:00.000Z', average: null, total: null, reviews: [] });
    assert.strictEqual(await page.locator('#ptv-reviews .rv-card').count(), 0);
    assert.strictEqual(await page.locator('#ptv-reviews .rv-summary').count(), 0);
    assert.strictEqual(await page.locator('#ptv-reviews .rv-fallback').isVisible(), true);
    assert(/travellers have written about Patnitop Travels Hub on Google/.test(await page.locator('#ptv-reviews .rv-fallback').innerText()));
    assert(await page.locator('#ptv-reviews .rv-fallback a[href="https://maps.app.goo.gl/1qgTd54KX2YBqnc27"]').isVisible());
    assert.deepStrictEqual(page.errors, []); await ctx.close();
  });
  await test('RULE 2 browser: if fresh reviews arrive but a stale answer follows on the next page load, the page shows the link card again (nothing remembered in the browser)', async () => {
    const a = await show(feed); assert.strictEqual(await a.page.locator('#ptv-reviews .rv-card').count(), 2); await a.ctx.close();
    const b = await show({ ok: true, stale: true, reviews: [] }); assert.strictEqual(await b.page.locator('#ptv-reviews .rv-card').count(), 0); assert.strictEqual(await b.page.locator('#ptv-reviews .rv-fallback').isVisible(), true);
    assert.strictEqual(await b.page.evaluate(() => { let s = ''; try { for (const st of [localStorage, sessionStorage]) for (let i = 0; i < st.length; i++) s += st.key(i) + '=' + st.getItem(st.key(i)) + ';'; } catch (e) {} return /Asha|Ravi|Great trip|review/i.test(s); }), false, 'no review copy kept in browser storage'); await b.ctx.close();
  });
  await test('RULE 4 boundary: 280 characters has NO Read more; 281 characters has it', async () => {
    const mk = n => Object.assign({}, feed, { reviews: [{ name: 'B', stars: 5, text: 'x'.repeat(n), date: '2026-12-01' }] });
    const p280 = await show(mk(280)); assert.strictEqual(await p280.page.locator('#ptv-reviews .rv-more').count(), 0); assert.strictEqual(await p280.page.locator('#ptv-reviews .rv-clamp').count(), 0); await p280.ctx.close();
    const p281 = await show(mk(281)); assert.strictEqual(await p281.page.locator('#ptv-reviews .rv-more').count(), 1); await p281.ctx.close();
  });
  await test('RULE 4: Read more / Show less only change the display - text, name, date, stars and reply are identical after every click (3 toggles)', async () => {
    const txt = 'First line.\n\n  Spaces  kept.  ' + 'Very long original sentence. '.repeat(30) + '\u{1F697} END';
    const reply = 'Reply line 1\n\nReply line 2 ' + 'thanks '.repeat(60);
    const { page, ctx } = await show({ ok: true, average: 4, total: 1, reviews: [{ name: '  Spaced Name ', stars: 4, text: txt, date: '2026-11-05', reply }] });
    const snap = () => page.evaluate(() => { const c = document.querySelector('#ptv-reviews .rv-card'); return { text: c.querySelector('.rv-text').textContent, name: c.querySelector('.rv-name').textContent, date: c.querySelector('.rv-date').textContent, stars: c.querySelector('.rv-stars').getAttribute('aria-label'), reply: c.querySelector('.rv-reply p').textContent }; });
    const before = await snap(); assert.strictEqual(before.text, txt); assert.strictEqual(before.name, '  Spaced Name '); assert.strictEqual(before.reply, reply); assert.strictEqual(before.date, '5 November 2026'); assert.strictEqual(before.stars, '4 out of 5 stars');
    const btn = page.locator('#ptv-reviews .rv-more');
    const states = [];
    for (let i = 0; i < 3; i++) {
      await btn.click(); states.push([await btn.textContent(), await btn.getAttribute('aria-expanded'), await page.locator('#ptv-reviews .rv-clamp').count()]);
      assert.deepStrictEqual(await snap(), before, 'unchanged after click ' + (2 * i + 1));
      await btn.click(); states.push([await btn.textContent(), await btn.getAttribute('aria-expanded'), await page.locator('#ptv-reviews .rv-clamp').count()]);
      assert.deepStrictEqual(await snap(), before, 'unchanged after click ' + (2 * i + 2));
    }
    assert.deepStrictEqual(states[0], ['Show less', 'true', 0]); assert.deepStrictEqual(states[1], ['Read more', 'false', 1]); assert.deepStrictEqual(states[4], ['Show less', 'true', 0]);
    assert.strictEqual(await page.locator('#ptv-reviews .rv-reply .rv-more').count(), 0, 'owner reply is never clamped or given a button');
    assert.deepStrictEqual(page.errors, []); await ctx.close();
  });
  await test('RULE 4: each long review has its own button; opening one leaves the others closed; keyboard (Enter and Space) works; the collapsed text is visually shortened but fully present', async () => {
    const mk = c => ({ name: 'N' + c, stars: 5, text: (c + ' long words ').repeat(60), date: '2026-12-0' + (c === 'a' ? 1 : 2) });
    const { page, ctx } = await show({ ok: true, average: 5, total: 2, reviews: [mk('a'), mk('b')] });
    const btns = page.locator('#ptv-reviews .rv-more'); assert.strictEqual(await btns.count(), 2);
    const full = await page.locator('#ptv-reviews .rv-text').nth(0).evaluate(e => e.scrollHeight), shown = await page.locator('#ptv-reviews .rv-text').nth(0).evaluate(e => e.clientHeight);
    assert(full > shown, 'collapsed view is shorter than the full text, but the text is all in the page');
    await btns.nth(0).focus(); await page.keyboard.press('Enter');
    assert.strictEqual(await btns.nth(0).getAttribute('aria-expanded'), 'true'); assert.strictEqual(await btns.nth(1).getAttribute('aria-expanded'), 'false');
    await page.keyboard.press('Space'); assert.strictEqual(await btns.nth(0).getAttribute('aria-expanded'), 'false');
    await ctx.close();
  });
  await test('browser: no horizontal scroll at 320px with long review text', async () => {
    const long = Object.assign({}, feed, { reviews: [{ name: 'X', stars: 4, text: 'A'.repeat(300) + ' ' + 'verylongwordwithoutspaces'.repeat(8), date: '2026-12-01' }] });
    const { page, ctx } = await show(long, 320);
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'page wider than screen');
    await ctx.close();
  });
  await test('browser: feed down, empty, malformed or wrong-shaped -> link card stays and nothing breaks', async () => {
    for (const f of ['down', { ok: true, reviews: [] }, 'not json', { ok: false }, { ok: true, reviews: [{ name: 'x', stars: 9, text: 'bad stars' }, { stars: 4, text: 'no name' }] }]) {
      const { page, ctx } = await show(f);
      assert.strictEqual(await page.locator('#ptv-reviews .rv-card').count(), 0);
      assert.strictEqual(await page.locator('#ptv-reviews .rv-fallback').isVisible(), true);
      assert(await page.locator('#ptv-reviews .rv-fallback a[href^="https://maps.app.goo.gl"]').isVisible());
      assert.deepStrictEqual(page.errors, []); await ctx.close();
    }
  });
  await test('built page without a feed address stays exactly the link card (no script, no data-endpoint)', () => {
    const h = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    assert(!/reviews\.js|data-endpoint/.test(h)); assert(/View Google Reviews/.test(h));
    assert(!/aggregateRating|"Review"/.test(h), 'no review markup in structured data');
  });
  await browser.close(); server.close();
  console.log('\n' + passed + ' passed, ' + failed.length + ' failed'); process.exit(failed.length ? 1 : 0);
})();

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
function env(apiPages) {
  const sheets = {}, props = {}, cache = {}, calls = [];
  const mkSheet = name => (sheets[name] = sheets[name] || { rows: [], clear() { this.rows = []; }, getLastRow() { return this.rows.length; },
    getRange(r, c, nr, nc) { const s = this; return { setNumberFormat(f) { s.format = f; return this; }, setValues(v) { v.forEach((row, i) => { s.rows[r - 1 + i] = row.slice(); }); return this; }, setFontWeight() { return this; },
      getValues() { return s.rows.slice(r - 1, r - 1 + nr).map(x => x.slice(c - 1, c - 1 + nc)); } }; }, setFrozenRows() {} });
  const sandbox = {
    console, Date, JSON, String, Number, Math, encodeURIComponent,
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
  return { sandbox, sheets, props, calls, get: () => JSON.parse(sandbox.doGet().text) };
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
  await test('old data is hidden after 7 days and wiped after 25 days (Google 30-day rule); fresh data is shown', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')]));
    e.sandbox.syncReviews();
    const setAge = d => { const s = JSON.parse(e.props.SUMMARY); s.updated = new Date(Date.now() - d * 86400000).toISOString(); e.props.SUMMARY = JSON.stringify(s); delete e.sandbox.CacheService.getScriptCache().get; };
    const fresh = () => { e.sandbox.CacheService.getScriptCache().remove('payload'); return e.get(); };
    setAge(6); assert.strictEqual(fresh().reviews.length, 1);
    setAge(8); let out = fresh(); assert.deepStrictEqual(out.reviews, []); assert.strictEqual(out.stale, true); assert.strictEqual(out.average, null);
    assert(e.sheets['Google Reviews'].rows.length > 1, 'still stored at 8 days');
    setAge(26); out = fresh(); assert.deepStrictEqual(out.reviews, []);
    assert.strictEqual(e.sheets['Google Reviews'].rows.length, 0, 'stored copy wiped at 26 days');
    assert(!('SUMMARY' in e.props) || e.props.SUMMARY === undefined || e.props.SUMMARY === null);
  });
  await test('a failed sync after 25+ days wipes the stored copy', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')]));
    e.sandbox.syncReviews();
    const s = JSON.parse(e.props.SUMMARY); s.updated = new Date(Date.now() - 30 * 86400000).toISOString(); e.props.SUMMARY = JSON.stringify(s);
    e.sandbox.UrlFetchApp.fetch = () => ({ getResponseCode: () => 401, getContentText: () => '{}' });
    assert.throws(() => e.sandbox.syncReviews(), /401/);
    assert.strictEqual(e.sheets['Google Reviews'].rows.length, 0);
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

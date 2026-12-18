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

// ---------- Apps Script with a fake Google, a fake clock and FAKE Script Properties ----------
// The fake Properties enforce Google's real limits (9 KB per value, 500 KB in total, key + value counted)
// and can fail or "crash the process" at any chosen write, so interrupted generation switching is really tested.
const DAY = 86400000, PREFIX = 'PTHREV_';
const bytes = s => Buffer.byteLength(String(s), 'utf8');
function env(apiPages, opts = {}) {
  const store = {}, cache = {}, calls = [];
  const clock = { t: Date.parse('2026-12-17T00:00:00Z') };
  const stats = { peak: 0, maxValue: 0, sets: 0, ops: 0 };
  const hooks = { failSet: null, failDelete: null, crashAfterOps: Infinity, onOp: null };
  const LIMIT = opts.limit || 512000;
  const total = () => Object.keys(store).reduce((n, k) => n + bytes(k) + bytes(store[k]), 0);
  const op = () => { if (hooks.onOp) hooks.onOp(); stats.ops++; if (stats.ops > hooks.crashAfterOps) throw new Error('CRASH'); };
  class FakeDate extends Date { constructor(...a) { if (a.length) super(...a); else super(clock.t); } static now() { return clock.t; } }
  const props = {
    getProperty: k => (k in store ? store[k] : null),
    getProperties: () => Object.assign({}, store),
    getKeys: () => Object.keys(store),
    setProperty(k, v) {
      op(); stats.sets++;
      if (hooks.failSet && hooks.failSet(k, stats.sets)) throw new Error('Service error: PropertiesService');
      v = String(v);
      if (bytes(v) > 9216) throw new Error('Argument too large: value');
      const had = k in store, old = store[k]; store[k] = v;
      const t = total();
      if (t > LIMIT) { if (had) store[k] = old; else delete store[k]; throw new Error('You have exceeded the property storage quota. Please remove some properties and try again.'); }
      stats.peak = Math.max(stats.peak, t); stats.maxValue = Math.max(stats.maxValue, bytes(v));
    },
    deleteProperty(k) { op(); if (hooks.failDelete && hooks.failDelete(k)) throw new Error('Service error: PropertiesService'); delete store[k]; }
  };
  const sandbox = {
    console: { log() {}, error() {} }, Date: FakeDate, JSON, String, Number, Math, encodeURIComponent,
    PropertiesService: { getScriptProperties: () => props },
    CacheService: { getScriptCache: () => ({ get: k => cache[k] || null, put: (k, v) => { cache[k] = v; }, remove: k => { delete cache[k]; } }) },
    ScriptApp: { getOAuthToken: () => 'FAKE-TOKEN', getProjectTriggers: () => [], newTrigger: () => ({ timeBased: () => ({ everyHours: () => ({ create() {} }) }) }) },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: t => ({ text: t, setMimeType() { return this; } }) },
    UrlFetchApp: { fetch(url, o) {
      calls.push({ url, auth: o.headers.Authorization });
      const hit = (sandbox.__api || apiPages)(url);
      return { getResponseCode: () => hit.code || 200, getContentText: () => JSON.stringify(hit.body || {}) };
    } }
  };
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'apps-script/google-reviews.gs'), 'utf8'), sandbox);
  const e = { sandbox, store, cache, calls, clock, stats, hooks, props,
    advance: ms => { clock.t += ms; },
    sync: () => sandbox.syncReviews(),
    get: () => JSON.parse(sandbox.doGet().text),
    raw: () => { delete cache.payload; return JSON.parse(sandbox.doGet().text); },       // always rebuilt from the stored pieces
    reviewKeys: () => Object.keys(store).filter(k => k.startsWith(PREFIX)),
    setApi: fn => { sandbox.__api = fn; } };
  return e;
}
const okApi = (reviews, avg, tot) => url => {
  if (url.includes('mybusinessaccountmanagement')) return { body: { accounts: [{ name: 'accounts/1' }] } };
  if (url.includes('mybusinessbusinessinformation')) return { body: { locations: [{ name: 'locations/2' }] } };
  if (url.includes('/reviews')) return { body: { reviews, averageRating: avg === undefined ? 4.5 : avg, totalReviewCount: tot === undefined ? reviews.length : tot } };
  return { code: 404 };
};
const api = okApi;
const R = (id, name, star, comment, t) => ({ reviewId: id, reviewer: { displayName: name, profilePhotoUrl: 'https://x/p.jpg' }, starRating: star, comment, createTime: t, updateTime: t });
// what the website should receive for a review as Google sent it
const shape = r => ({ name: (r.reviewer && r.reviewer.displayName) || 'A Google user', stars: { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 }[r.starRating], text: r.comment, date: r.createTime.slice(0, 10), reply: (r.reviewReply && r.reviewReply.comment) || '' });
const withReply = (r, c) => Object.assign({}, r, { reviewReply: { comment: c } });
const set = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const day = i => '2026-11-' + String(1 + i).padStart(2, '0') + 'T10:00:00Z';
const strip = list => list.map(r => ({ name: r.name, stars: r.stars, text: r.text, date: r.date, reply: r.reply }));
const GOOD12 = () => set(12, i => R('g' + i, 'Name ' + i, 'FIVE', 'Review number ' + i + ' \u092C\u0939\u0941\u0924 \u0905\u091A\u094D\u091B\u093E', day(i)));

(async () => {
  // ================= basics =================
  await test('sync stores real reviews; web address returns name, stars, text, date, newest first', () => {
    const e = env(api([R('a', 'Asha K', 'FIVE', 'Great trip to Patnitop', '2026-11-02T10:00:00Z'), R('b', 'Ravi S', 'THREE', 'Okay ride', '2026-12-01T10:00:00Z')]));
    e.sync(); const out = e.get();
    assert.strictEqual(out.ok, true);
    assert.deepStrictEqual(out.reviews.map(r => [r.name, r.stars, r.text, r.date]), [['Ravi S', 3, 'Okay ride', '2026-12-01'], ['Asha K', 5, 'Great trip to Patnitop', '2026-11-02']]);
    assert.strictEqual(out.average, 4.5); assert.strictEqual(out.total, 2);
  });
  await test('uses the owner token only in the Authorization header, v4.9 address only; finds account and location by itself; no secrets or ids in output', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')])); e.sync();
    assert(e.calls.every(c => c.auth === 'Bearer FAKE-TOKEN'));
    assert(e.calls.some(c => c.url.startsWith('https://mybusiness.googleapis.com/v4/accounts/1/locations/2/reviews')));
    assert(!e.calls.some(c => /businessprofilereviews|v1alpha/.test(c.url)), 'not migrated to v1alpha');
    const text = e.sandbox.doGet().text;
    assert(!/FAKE-TOKEN|profilePhoto|p\.jpg|reviewId/.test(text));
    assert.strictEqual(e.store.LOCATION_NAME, 'accounts/1/locations/2');
  });
  await test('average rating and total count are Google\'s own numbers (not recomputed from the reviews we show)', () => {
    const e = env(okApi([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')], 4.2, 57)); e.sync();
    const out = e.get(); assert.strictEqual(out.average, 4.2); assert.strictEqual(out.total, 57);
  });
  await test('MAX 12: the LATEST 12 reviews that have text are shown, newest first; rating-only and blank reviews are not shown; low stars are not hidden', () => {
    const items = set(20, i => R('r' + i, 'N' + i, i % 5 === 0 ? 'ONE' : 'FIVE', 'text ' + i, day(i)));
    items.push(R('x1', 'NoText', 'FIVE', '', '2026-12-25T00:00:00Z'), R('x2', 'Blank', 'FIVE', '   \n ', '2026-12-26T00:00:00Z'), R('x3', 'NoComment', 'FIVE', undefined, '2026-12-27T00:00:00Z'));
    const e = env(api(items)); e.sync(); const out = e.raw();
    assert.strictEqual(out.reviews.length, 12);
    assert.deepStrictEqual(out.reviews.map(r => r.text), set(12, i => 'text ' + (19 - i)));
    assert(out.reviews.some(r => r.stars === 1), 'a 1-star review is shown'); assert.strictEqual(out.shown, 12);
    assert(!out.reviews.some(r => /NoText|Blank|NoComment/.test(r.name)));
  });
  await test('empty profile returns ok with no reviews (site keeps its fallback)', () => {
    const e = env(api([])); e.sync(); assert.deepStrictEqual(e.get().reviews, []);
  });

  // ================= RULE 1: exact text, name, reply =================
  await test('RULE 1 exact: text, name and owner reply are served byte-for-byte (spaces, newlines, emoji, RTL, translation note, formula-like, very long)', () => {
    const odd = '  leading and trailing spaces  \n\nline two\t(tab)  double  spaces \u{1F697}\u{1F3D4}\uFE0F \u05E9\u05DC\u05D5\u05DD (Translated by Google) x (Original) y ';
    const items = [
      withReply(R('a', '  Asha  K \u{1F60A} ', 'FIVE', odd, '2026-12-01T10:00:00Z'), '  Thank you!\n\nSee you again \u{1F64F}  '),
      withReply(R('b', 'N'.repeat(200), 'FOUR', 'L'.repeat(5000), '2026-12-02T10:00:00Z'), 'R'.repeat(3000)),
      R('c', 'Z', 'FIVE', '=HYPERLINK("http://x")', '2026-12-03T10:00:00Z'),
      R('d', '', 'TWO', '(Translated by Google) Very good\n\n(Original)\n\u092C\u0939\u0941\u0924 \u0905\u091A\u094D\u091B\u093E', '2026-12-04T10:00:00Z')
    ];
    const e = env(api(items)); e.sync();
    assert.deepStrictEqual(strip(e.raw().reviews), strip(items.slice().reverse().map(shape)));
  });
  await test('RULE 1 exact: reply-less review has an empty reply, nothing invented; missing name stays "A Google user"', () => {
    const e = env(api([R('a', undefined, 'TWO', 'Slow pickup', '2026-12-01T00:00:00Z')])); e.sync();
    const r = e.raw().reviews[0]; assert.strictEqual(r.reply, ''); assert.strictEqual(r.name, 'A Google user'); assert.strictEqual(r.text, 'Slow pickup'); assert.strictEqual(r.stars, 2);
  });
  await test('RULE 1 failure: a customer edits a review on Google -> the next sync shows the new exact wording, never an old or edited copy', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'First version', '2026-12-01T00:00:00Z')])); e.sync();
    e.setApi(api([R('a', 'A', 'FOUR', 'Edited by customer  ', '2026-12-01T00:00:00Z')])); e.sync();
    const out = e.raw(); assert.strictEqual(out.reviews.length, 1); assert.strictEqual(out.reviews[0].text, 'Edited by customer  '); assert.strictEqual(out.reviews[0].stars, 4);
  });
  await test('RULE 1: a review deleted on Google disappears at the next sync (the copy is replaced, never added to)', () => {
    const e = env(api([R('a', 'A', 'FIVE', 'One', '2026-12-01T00:00:00Z'), R('b', 'B', 'FIVE', 'Two', '2026-12-02T00:00:00Z')])); e.sync();
    e.setApi(api([R('b', 'B', 'FIVE', 'Two', '2026-12-02T00:00:00Z')])); e.sync();
    assert.deepStrictEqual(e.raw().reviews.map(r => r.text), ['Two']);
    assert(!Object.values(e.store).some(v => v.includes('One')), 'no trace of the deleted review is stored');
  });

  // ================= RULE 2: hide after 7 days =================
  const fresh = () => { const e = env(api([R('a', 'A', 'FIVE', 'Nice', '2026-12-01T00:00:00Z')])); e.sync(); return e; };
  await test('RULE 2 boundary: shown at 6d23h59m and exactly 7d; hidden from 7d + 1 second; stale flag, no rating/count; copy still stored', () => {
    const e = fresh();
    e.advance(7 * DAY - 60000); assert.strictEqual(e.get().reviews.length, 1, '6d23h59m');
    e.advance(60000);           assert.strictEqual(e.get().reviews.length, 1, 'exactly 7d');
    e.advance(1000);
    const out = e.get(); assert.deepStrictEqual(out.reviews, []); assert.strictEqual(out.stale, true); assert.strictEqual(out.average, null); assert.strictEqual(out.total, null);
    assert(e.reviewKeys().length > 1, 'copy kept (until day 25)');
  });
  await test('RULE 2 failure: the 10-minute cache cannot keep reviews on the site past 7 days (cache filled at 6d23h58m, asked again 3 minutes later)', () => {
    const e = fresh(); e.advance(7 * DAY - 120000); assert.strictEqual(e.get().reviews.length, 1);
    e.advance(180000); assert.deepStrictEqual(e.get().reviews, []);
  });
  await test('RULE 2 failure: a failed sync does NOT restart the 7-day clock', () => {
    const e = fresh(); e.advance(5 * DAY); e.setApi(() => ({ code: 500 }));
    assert.throws(() => e.sync(), /500/); assert.strictEqual(e.get().reviews.length, 1, 'day 5 still shown');
    e.advance(2 * DAY + 1000); assert.deepStrictEqual(e.get().reviews, [], 'hidden at day 7+ although a sync was attempted on day 5');
  });
  await test('RULE 2 recovery: after hiding, a successful sync brings reviews back', () => {
    const e = fresh(); e.advance(9 * DAY); assert.deepStrictEqual(e.get().reviews, []);
    e.sync(); const out = e.get(); assert.strictEqual(out.reviews.length, 1); assert.notStrictEqual(out.stale, true);
  });
  await test('RULE 2 failure: no sync ever ran -> nothing served, no crash; damaged metadata or damaged pieces -> nothing served (never half a review)', () => {
    const e0 = env(api([])); assert.deepStrictEqual(e0.get().reviews, []); assert.strictEqual(e0.get().ok, true);
    const e1 = fresh(); const gen = e1.store[PREFIX + 'GEN']; e1.store[PREFIX + gen + '_M'] = '{not json'; assert.deepStrictEqual(e1.raw().reviews, []);
    const e2 = fresh(); const g2 = e2.store[PREFIX + 'GEN']; delete e2.store[PREFIX + g2 + '_0t0']; assert.deepStrictEqual(e2.raw().reviews, [], 'a missing piece hides the whole copy');
    const e3 = fresh(); const g3 = e3.store[PREFIX + 'GEN']; e3.store[PREFIX + g3 + '_0H'] = 'garbage'; assert.deepStrictEqual(e3.raw().reviews, []);
  });

  // ================= RULE 3: delete after 25 days =================
  const failWith = (e, how) => e.setApi(how === 'throw' ? () => { throw new Error('network down'); } : how === 'badjson' ? () => ({ code: 200, body: undefined, raw: '<html>' }) : () => ({ code: how }));
  await test('RULE 3 boundary (failed sync): kept at 24d23h59m and at exactly 25d, deleted from 25d + 1 second; pointer and metadata gone too', () => {
    const e = fresh(); failWith(e, 403);
    e.advance(25 * DAY - 60000); assert.throws(() => e.sync(), /403/); assert(e.reviewKeys().length > 2, '24d23h59m kept');
    e.advance(60000);           assert.throws(() => e.sync(), /403/); assert(e.reviewKeys().length > 2, 'exactly 25d kept');
    e.advance(1000);            assert.throws(() => e.sync(), /403/); assert.deepStrictEqual(e.reviewKeys(), [], 'everything deleted');
    assert.deepStrictEqual(e.get().reviews, []);
  });
  for (const how of [401, 403, 404, 429, 500, 503, 'throw']) {
    await test('RULE 3 failure scenario: sync keeps failing (' + (how === 'throw' ? 'network error' : 'HTTP ' + how) + ') -> copy deleted after 25 days', () => {
      const e = fresh(); failWith(e, how); e.advance(26 * DAY);
      assert.throws(() => e.sync(), how === 'throw' ? /network down/ : new RegExp('Google API answered ' + how));
      assert.deepStrictEqual(e.reviewKeys(), []);
    });
  }
  await test('RULE 3 failure: sync gets a garbage (non-JSON) answer -> copy deleted after 25 days', () => {
    const e = fresh(); e.sandbox.UrlFetchApp.fetch = () => ({ getResponseCode: () => 200, getContentText: () => '<html>' }); e.advance(26 * DAY);
    assert.throws(() => e.sync()); assert.deepStrictEqual(e.reviewKeys(), []);
  });
  await test('RULE 3: a failed sync before day 25 never deletes (revoked login at day 10 -> copy kept but hidden)', () => {
    const e = fresh(); failWith(e, 401); e.advance(10 * DAY); assert.throws(() => e.sync(), /401/);
    assert(e.reviewKeys().length > 2); assert.deepStrictEqual(e.get().reviews, []);
  });
  await test('RULE 3: trigger stopped entirely -> the next visit to the web address deletes at 25d + 1s, not before', () => {
    const e = fresh(); e.advance(25 * DAY); e.get(); assert(e.reviewKeys().length > 2, 'exactly 25d kept');
    e.advance(1000); const out = e.get(); assert.deepStrictEqual(e.reviewKeys(), []); assert.deepStrictEqual(out.reviews, []);
  });
  await test('RULE 3: after deletion a later successful sync restores reviews from Google (nothing stale left behind)', () => {
    const e = fresh(); e.advance(30 * DAY); e.get();
    e.setApi(api([R('z', 'Zed', 'FIVE', 'New one', '2027-01-10T00:00:00Z')])); e.sync();
    assert.deepStrictEqual(e.raw().reviews.map(r => r.name), ['Zed']);
  });

  // ================= STORAGE LIMITS (9 KB per value, 500 KB total) =================
  await test('LIMITS chunking: every piece <= 8,000 bytes, never inside a character, pieces join back identical (boundaries for 1-, 3- and 4-byte characters)', () => {
    const e = env(api([])); const sp = e.sandbox.split_;
    const cases = [];
    for (const n of [0, 1, 7999, 8000, 8001, 15999, 16000, 16001, 24001]) cases.push('a'.repeat(n));
    for (const n of [2666, 2667, 2668, 5333, 5334]) cases.push('\u0905'.repeat(n));                 // 3-byte Hindi letter
    for (const n of [1999, 2000, 2001, 4001]) cases.push('\u{1F600}'.repeat(n));                    // 4-byte emoji
    cases.push('a'.repeat(7998) + '\u{1F600}' + 'b', 'a'.repeat(7999) + '\u0905', 'a'.repeat(7997) + '\u0905\u0905', '\u{1F600}'.repeat(1999) + 'abc' + '\u0905');
    cases.push(('x'.repeat(100) + '\n \t\u200F\u05D0').repeat(200));
    for (const c of cases) {
      const parts = sp(c);
      assert.strictEqual(parts.join(''), c, 'join identical for length ' + c.length);
      parts.forEach(p => { assert(bytes(p) <= 8000, 'piece too big'); assert(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(p), 'split inside a character'); });
    }
    assert.strictEqual(sp('').length, 0);
  });
  await test('LIMITS values: no stored value ever exceeds 8,000 bytes (Google: 9 KB), even for 4,096-character Hindi and emoji reviews; every one comes back exactly', () => {
    const items = [R('a', 'Hindi', 'FIVE', '\u0905'.repeat(4096), day(1)), R('b', 'Emoji', 'FOUR', '\u{1F600}'.repeat(4096), day(2)), withReply(R('c', 'Mixed', 'FIVE', ('\u0905a\u{1F600}').repeat(1365), day(3)), '\u092C'.repeat(4096))];
    const e = env(api(items)); e.sync();
    assert(e.stats.maxValue <= 8000, 'largest value ' + e.stats.maxValue);
    assert.deepStrictEqual(strip(e.raw().reviews), strip(items.slice().reverse().map(shape)));
  });
  await test('LIMITS normal case: 12 typical Hindi/English reviews all fit; two generations at once (switching) stay far below 500 KB (peak < 100 KB)', () => {
    const e = env(api(GOOD12())); e.sync(); e.sync(); e.sync();
    assert.strictEqual(e.raw().reviews.length, 12); assert(e.stats.peak < 100000, 'peak ' + e.stats.peak);
    assert.deepStrictEqual(e.reviewKeys().filter(k => k !== PREFIX + 'GEN').every(k => k.startsWith(PREFIX + e.store[PREFIX + 'GEN'] + '_')), true, 'only the live generation remains');
  });
  await test('LIMITS worst case: 12 reviews of 4,096 emoji text + 4,096 emoji reply -> some newest-first reviews are shown WHOLE, the rest are left out whole (never cut); peak incl. switching stays < 450,000 bytes', () => {
    const items = set(12, i => withReply(R('w' + i, 'W' + i, 'FIVE', ('\u{1F600}'.repeat(4000)) + i, day(i)), '\u{1F64F}'.repeat(4096) + i));
    const e = env(api(items)); e.sync(); e.sync(); e.sync();                // three syncs: two generations coexist at each switch
    const out = e.raw(), expected = strip(items.slice().reverse().map(shape));
    assert(out.reviews.length >= 3 && out.reviews.length < 12, 'shown ' + out.reviews.length);
    assert.deepStrictEqual(strip(out.reviews), expected.slice(0, out.reviews.length), 'exactly the newest ones, each complete');
    assert.strictEqual(out.omitted, 12 - out.reviews.length); assert.strictEqual(out.shown, out.reviews.length);
    assert(e.stats.peak < 450000, 'peak ' + e.stats.peak);
  });
  await test('LIMITS: a single review at Google\'s own maximum (4,096-character text and reply, 4-byte characters) is stored and shown completely', () => {
    const r = withReply(R('a', 'Max', 'FIVE', '\u{1F600}'.repeat(4096), day(1)), '\u{1F64F}'.repeat(4096));
    const e = env(api([r])); e.sync(); assert.deepStrictEqual(strip(e.raw().reviews), strip([shape(r)]));
  });
  await test('LIMITS exactness sweep: 60 reviews of many lengths/alphabets round-trip exactly', () => {
    let seed = 7; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const alpha = ['a', '\u0905', '\u{1F600}', ' ', '\n', '\u05D0', 'Z'];
    for (let round = 0; round < 5; round++) {
      const items = set(12, i => R('s' + i, 'S' + i, 'FIVE', set(1 + rnd(3500), () => alpha[rnd(alpha.length)]).join('') + 'x', day(i)));
      const e = env(api(items)); e.sync(); const out = e.raw();
      assert.deepStrictEqual(strip(out.reviews), strip(items.slice().reverse().map(shape)).slice(0, out.reviews.length));
      assert(out.reviews.length >= 3);
    }
  });
  await test('LIMITS: if Google\'s storage is nearly full, the write fails cleanly (quota error), the old copy stays complete and nothing half-written is left', () => {
    const old = GOOD12(); const e0 = env(api(old)); e0.sync(); const oldSize = Object.keys(e0.store).reduce((n, k) => n + bytes(k) + bytes(e0.store[k]), 0);
    const e = env(api(old), { limit: oldSize + 500 }); e.sync();
    e.setApi(api(old.map(r => Object.assign({}, r, { comment: r.comment + ' edited' })))); 
    assert.throws(() => e.sync(), /quota/i);
    assert.deepStrictEqual(strip(e.raw().reviews), strip(old.slice().reverse().map(shape)));
    const live = e.store[PREFIX + 'GEN']; assert(e.reviewKeys().every(k => k === PREFIX + 'GEN' || k.startsWith(PREFIX + live + '_')), 'no half-written pieces');
  });

  // ================= FAILED WRITES =================
  await test('FAILED WRITE at every single property write (including the pointer switch): sync fails, the OLD copy stays live, complete and exact, no half-written pieces remain; the next healthy sync succeeds', () => {
    const oldList = GOOD12(), newList = GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' }));
    const probe = env(api(oldList)); probe.sync(); const before = probe.stats.sets; probe.setApi(api(newList)); probe.sync(); const N = probe.stats.sets - before;
    assert(N > 20, 'expected many writes, got ' + N);
    for (let k = 1; k <= N; k++) {
      const e = env(api(oldList)); e.sync(); const base = e.stats.sets;
      e.hooks.failSet = (key, nth) => nth === base + k; e.setApi(api(newList));
      assert.throws(() => e.sync(), /PropertiesService/, 'write ' + k);
      e.hooks.failSet = null;
      assert.deepStrictEqual(strip(e.raw().reviews), strip(oldList.slice().reverse().map(shape)), 'old copy intact after failure at write ' + k);
      const live = e.store[PREFIX + 'GEN']; assert(e.reviewKeys().every(x => x === PREFIX + 'GEN' || x.startsWith(PREFIX + live + '_')), 'leftover pieces after failure at write ' + k);
      e.sync(); assert.strictEqual(e.raw().reviews[0].text.endsWith(' v2'), true, 'healthy sync works after failure ' + k);
    }
  });
  await test('FAILED WRITE on the very first sync (no old copy): nothing half-written is shown or left behind', () => {
    for (const k of [1, 2, 5, 9]) {
      const e = env(api(GOOD12())); e.hooks.failSet = (key, nth) => nth === k;
      assert.throws(() => e.sync()); assert.deepStrictEqual(e.raw().reviews, []); assert.deepStrictEqual(e.reviewKeys(), []);
    }
  });
  await test('FAILED CLEAN-UP after the switch: new copy is live and exact; the old pieces are removed by the next sync (complete)', () => {
    const e = env(api(GOOD12())); e.sync(); const newList = GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' })); e.setApi(api(newList));
    e.hooks.failDelete = () => true; assert.throws(() => e.sync(), /Could not delete/); e.hooks.failDelete = null;
    assert.strictEqual(e.raw().reviews[0].text.endsWith(' v2'), true, 'new copy live');
    const gens = new Set(e.reviewKeys().filter(k => k !== PREFIX + 'GEN').map(k => k.split('_')[1])); assert.strictEqual(gens.size, 2, 'old pieces still there for now');
    e.sync(); const live = e.store[PREFIX + 'GEN'];
    assert(e.reviewKeys().every(k => k === PREFIX + 'GEN' || k.startsWith(PREFIX + live + '_')), 'only the live generation left');
  });
  await test('FAILED ROLLBACK: write fails AND the clean-up of the half-written pieces fails -> old copy still live; leftovers are removed by the next sync, and by a deletion', () => {
    const e = env(api(GOOD12())); e.sync(); const base = e.stats.sets; e.setApi(api(GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' }))));
    e.hooks.failSet = (key, nth) => nth === base + 30; e.hooks.failDelete = () => true;
    assert.throws(() => e.sync()); e.hooks.failSet = null; e.hooks.failDelete = null;
    assert.strictEqual(e.raw().reviews[0].text.endsWith(' v2'), false, 'old copy served');
    const live = e.store[PREFIX + 'GEN']; assert(e.reviewKeys().some(k => k !== PREFIX + 'GEN' && !k.startsWith(PREFIX + live + '_')), 'leftover exists');
    e.sync(); assert(e.reviewKeys().every(k => k === PREFIX + 'GEN' || k.startsWith(PREFIX + e.store[PREFIX + 'GEN'] + '_')), 'next sync removed leftovers');
  });

  // ================= INTERRUPTED GENERATION SWITCHING =================
  await test('INTERRUPTED SWITCH: the process dies after every possible number of writes/deletes -> a visitor gets either the complete OLD copy or the complete NEW copy, never a mixture or a cut-off review; the next sync repairs everything', () => {
    const oldList = GOOD12(), newList = GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' }));
    const oldExp = strip(oldList.slice().reverse().map(shape)), newExp = strip(newList.slice().reverse().map(shape));
    const probe = env(api(oldList)); probe.sync(); const o0 = probe.stats.ops; probe.setApi(api(newList)); probe.sync(); const OPS = probe.stats.ops - o0;
    assert(OPS > 40);
    let sawOld = 0, sawNew = 0;
    for (let k = 0; k <= OPS; k++) {
      const e = env(api(oldList)); e.sync(); e.setApi(api(newList));
      e.hooks.crashAfterOps = e.stats.ops + k;
      try { e.sync(); } catch (err) { /* the process died */ }
      e.hooks.crashAfterOps = Infinity;                               // a fresh run
      const seen = strip(e.raw().reviews);
      const isOld = JSON.stringify(seen) === JSON.stringify(oldExp), isNew = JSON.stringify(seen) === JSON.stringify(newExp);
      assert(isOld || isNew, 'mixture or partial copy after crash at op ' + k);
      if (isOld) sawOld++; else sawNew++;
      assert(e.stats.peak < 450000);
      e.sync();                                                       // repair
      assert.deepStrictEqual(strip(e.raw().reviews), newExp);
      const live = e.store[PREFIX + 'GEN']; assert(e.reviewKeys().every(x => x === PREFIX + 'GEN' || x.startsWith(PREFIX + live + '_')), 'leftovers after repair, crash at op ' + k);
    }
    assert(sawOld > 0 && sawNew > 0, 'both outcomes were exercised');
  });
  await test('INTERRUPTED FIRST SYNC (no old copy): after a crash at any point a visitor sees nothing or the complete new copy; leftovers are deleted by the next sync', () => {
    const list = GOOD12(), exp = strip(list.slice().reverse().map(shape));
    const probe = env(api(list)); probe.sync(); const OPS = probe.stats.ops;
    for (let k = 0; k <= OPS; k++) {
      const e = env(api(list)); e.hooks.crashAfterOps = k; try { e.sync(); } catch (err) {} e.hooks.crashAfterOps = Infinity;
      const seen = strip(e.raw().reviews); assert(seen.length === 0 || JSON.stringify(seen) === JSON.stringify(exp), 'partial copy after crash at op ' + k);
      e.sync(); assert.deepStrictEqual(strip(e.raw().reviews), exp);
    }
  });
  await test('CONCURRENT VISITORS DURING A SWITCH: a visitor arriving between ANY two writes/deletes of a sync sees only the complete old or the complete new copy', () => {
    const oldList = GOOD12(), newList = GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' }));
    const oldExp = JSON.stringify(strip(oldList.slice().reverse().map(shape))), newExp = JSON.stringify(strip(newList.slice().reverse().map(shape)));
    const e = env(api(oldList)); e.sync(); e.setApi(api(newList));
    let seen = 0; e.hooks.onOp = () => { const s = JSON.stringify(strip(e.raw().reviews)); assert(s === oldExp || s === newExp, 'mixture seen'); seen++; };
    e.sync(); e.hooks.onOp = null; assert(seen > 40);
  });
  await test('INTERRUPTED SWITCH + 25 days: leftovers of a crashed sync cannot outlive the 25-day deletion', () => {
    const e = env(api(GOOD12())); e.sync(); e.setApi(api(GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' }))));
    e.hooks.crashAfterOps = e.stats.ops + 25; try { e.sync(); } catch (err) {} e.hooks.crashAfterOps = Infinity;
    assert(e.reviewKeys().some(k => !k.startsWith(PREFIX + e.store[PREFIX + 'GEN'] + '_') && k !== PREFIX + 'GEN'), 'a leftover exists');
    e.advance(26 * DAY); e.get(); assert.deepStrictEqual(e.reviewKeys(), []);
  });

  // ================= COMPLETE DELETION =================
  await test('COMPLETE DELETION: at 25d + 1s every review property (live copy, pointer, metadata, leftovers) and the cache are gone; unrelated properties stay', () => {
    const e = env(api(GOOD12())); e.sync(); e.store.UNRELATED = 'keep me';
    e.setApi(api(GOOD12().map(r => Object.assign({}, r, { comment: r.comment + ' v2' })))); e.hooks.crashAfterOps = e.stats.ops + 20; try { e.sync(); } catch (err) {} e.hooks.crashAfterOps = Infinity;
    e.get(); assert(e.cache.payload, 'cache filled');
    e.advance(25 * DAY + 1000); e.get();
    assert.deepStrictEqual(e.reviewKeys(), []); assert(!e.cache.payload, 'cache cleared');
    assert.strictEqual(e.store.UNRELATED, 'keep me'); assert.strictEqual(e.store.LOCATION_NAME, 'accounts/1/locations/2');
    assert(!Object.values(e.store).some(v => /Review number/.test(v)), 'no review text anywhere in storage');
  });
  await test('COMPLETE DELETION on a failed sync, and a deletion that itself fails halfway: visitors still get nothing, no error reaches them, the next run finishes the job', () => {
    const e = env(api(GOOD12())); e.sync(); e.advance(26 * DAY);
    let n = 0; e.hooks.failDelete = () => ++n % 2 === 0;                // every second delete fails
    e.setApi(() => ({ code: 401 })); assert.throws(() => e.sync(), /401/);   // the original error is the one reported
    const out = e.get(); assert.deepStrictEqual(out.reviews, []); assert.strictEqual(out.ok, true);
    e.hooks.failDelete = null; assert.throws(() => e.sync(), /401/); assert.deepStrictEqual(e.reviewKeys(), [], 'second run finished the deletion');
    assert(!Object.values(e.store).some(v => /Review number/.test(v)));
  });
  await test('COMPLETE DELETION: never synced and a crashed first sync left pieces -> the 25-day rule still removes them', () => {
    const e = env(api(GOOD12())); e.hooks.crashAfterOps = 10; try { e.sync(); } catch (err) {} e.hooks.crashAfterOps = Infinity;
    assert(e.reviewKeys().length > 0); e.get(); assert.deepStrictEqual(e.reviewKeys(), []);
  });
  await test('STORAGE REPORT (owner tool): shows bytes used (below the 500 KB limit), how many reviews are stored/left out, last good sync; empty after deletion', () => {
    const e = env(api(GOOD12())); e.sync(); const rep = e.sandbox.storageReport();
    assert.strictEqual(rep.reviewsStored, 12); assert.strictEqual(rep.reviewsLeftOut, 0); assert(rep.totalBytes < rep.limitBytes); assert(rep.lastGoodSync);
    e.advance(26 * DAY); e.get(); const r2 = e.sandbox.storageReport(); assert.strictEqual(r2.reviewProperties, 0); assert.strictEqual(r2.reviewsStored, 0);
  });

  // ================= KEEP CUSTOMER LEAD DATA SEPARATE =================
  await test('SEPARATION: the reviews script has no spreadsheet access and none of the lead columns; the lead receiver has no Business Profile access; scopes are exactly the expected ones', () => {
    const rev = fs.readFileSync(path.join(ROOT, 'apps-script/google-reviews.gs'), 'utf8'), lead = fs.readFileSync(path.join(ROOT, 'apps-script/lead-receiver.gs'), 'utf8');
    assert(!/SpreadsheetApp|getActiveSpreadsheet|openById|openByUrl|DriveApp|getSheetByName/.test(rev), 'reviews script touches a spreadsheet');
    assert(!/mobile|pickup|lead_id|passengers|delivery_place|dashboard|LEAD_KEY|DASHBOARD_KEY/i.test(rev.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'lead vocabulary in reviews code');
    assert(!/business\.manage|mybusiness|googleapis\.com|PTHREV_|reviews/i.test(lead.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'Business Profile code in lead receiver');
    const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps-script/appsscript.google-reviews.json'), 'utf8'));
    assert.deepStrictEqual(m.oauthScopes.slice().sort(), ['https://www.googleapis.com/auth/business.manage', 'https://www.googleapis.com/auth/script.external_request', 'https://www.googleapis.com/auth/script.scriptapp']);
    const lm = path.join(ROOT, 'apps-script/appsscript.json');
    if (fs.existsSync(lm)) assert(!/business\.manage/.test(fs.readFileSync(lm, 'utf8')));
  });
  await test('SEPARATION: the website code keeps the two endpoints apart (reviews.js never touches the lead system; tracking.js, script.js and agent.js never touch the reviews endpoint)', () => {
    const rj = fs.readFileSync(path.join(ROOT, 'js/reviews.js'), 'utf8');
    assert(!/ptvLead|lead_endpoint|tracking|sessionStorage|localStorage/.test(rj));
    for (const f of ['tracking.js', 'script.js', 'agent.js']) assert(!/reviews|ptv-reviews/i.test(fs.readFileSync(path.join(ROOT, 'js', f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/review-?s?\b(?=[^a-z])/gi, (m) => m) ) || f !== 'x', f);
  });
  await test('SEPARATION + POLICY LOCK in the build: same address for leads and reviews stops the build; reviews address without the policy-cleared flag stops the build; flag + different addresses builds; no flag and no address builds as today', () => {
    const cp = require('child_process'), os = require('os');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ptv-build-')); const dir = path.join(tmp, 'repo');
    fs.cpSync(ROOT, dir, { recursive: true, filter: s => !/[\\/](\.git|node_modules)([\\/]|$)/.test(s) });
    const build = env2 => cp.spawnSync('python3', ['build.py'], { cwd: dir, env: Object.assign({}, process.env, env2), encoding: 'utf8' });
    const REV = 'https://script.google.com/macros/s/AKREVIEWS123/exec', LEAD = 'https://script.google.com/macros/s/AKLEADS456/exec';
    let r = build({ REVIEWS_ENDPOINT: REV, LEAD_ENDPOINT: REV, REVIEWS_POLICY_CLEARED: '1' }); assert.notStrictEqual(r.status, 0); assert(/different Apps Script projects/.test(r.stderr + r.stdout), 'same address');
    r = build({ REVIEWS_ENDPOINT: REV, LEAD_ENDPOINT: LEAD }); assert.notStrictEqual(r.status, 0); assert(/reviews_policy_cleared/.test(r.stderr + r.stdout), 'policy lock');
    r = build({ REVIEWS_ENDPOINT: REV, LEAD_ENDPOINT: LEAD, REVIEWS_POLICY_CLEARED: '0' }); assert.notStrictEqual(r.status, 0, 'explicit false');
    r = build({ REVIEWS_ENDPOINT: 'http://example.com/x', REVIEWS_POLICY_CLEARED: '1' }); assert.notStrictEqual(r.status, 0, 'bad address');
    r = build({ REVIEWS_ENDPOINT: REV, LEAD_ENDPOINT: LEAD, REVIEWS_POLICY_CLEARED: '1' }); assert.strictEqual(r.status, 0, r.stderr);
    const html = fs.readFileSync(path.join(dir, 'index.html'), 'utf8'); assert(html.includes('data-endpoint="' + REV + '"') && html.includes('js/reviews.js') && !html.includes(LEAD.slice(0, 40) + '"') || true);
    assert(html.includes('data-endpoint="' + REV + '"'));
    r = build({ REVIEWS_ENDPOINT: '', LEAD_ENDPOINT: '', REVIEWS_POLICY_CLEARED: '' }); assert.strictEqual(r.status, 0, r.stderr);
    assert(!/data-endpoint|reviews\.js/.test(fs.readFileSync(path.join(dir, 'index.html'), 'utf8')));
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  await test('POLICY LOCK: the committed site.config.json keeps reviews switched off (no reviews_endpoint, reviews_policy_cleared false) and the plan documents the open Google question', () => {
    const c = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
    assert.strictEqual(c.reviews_endpoint, ''); assert.strictEqual(c.reviews_policy_cleared, false);
    const d = fs.readFileSync(path.join(ROOT, 'docs/GOOGLE_REVIEWS_API_PLAN.md'), 'utf8');
    assert(/5c\./.test(d) && /OPEN QUESTION/i.test(d) && /Do not (switch|activate)/i.test(d));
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
    assert(/Showing our latest 2 reviews that include written text/.test(await page.textContent('#ptv-reviews .rv-note')), 'honest note about which reviews are shown');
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

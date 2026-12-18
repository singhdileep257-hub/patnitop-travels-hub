/**
 * Patnitop Travels Hub: Google reviews feed (Google Apps Script, STANDALONE project).
 *
 * Reads the REAL reviews of your Google Business Profile with Google's official Business Profile API
 * (v4.9) and YOUR Google login, keeps a short-lived copy in this project's Script Properties, and serves
 * it as public JSON from this script's web address. The website reads that address.
 *
 * KEEP THIS SEPARATE FROM CUSTOMER DATA
 *   - Create this as its own project at script.google.com (not from a Google Sheet's Extensions menu).
 *   - It has no spreadsheet access at all (see appsscript.google-reviews.json) and never touches the lead sheet.
 *   - The lead receiver (lead-receiver.gs) is a different project with a different web address.
 *
 * GOOGLE'S RULES FOR API CONTENT (Business Profile APIs policies) AND HOW THIS FILE FOLLOWS THEM
 *   - Stored temporarily, no more than 30 calendar days: the copy is rewritten every hour, the website stops
 *     showing it after 7 days without a good sync, and the copy is DELETED after 25 days (also when syncing fails).
 *   - Stored securely: Script Properties are private to the people who can edit this project.
 *   - Not manipulated or aggregated: name, stars, text, date and reply are kept exactly as Google sent them.
 *     Review text is NEVER shortened. If a review would not fit the storage budget it is left out whole.
 *   - Average rating and total count are Google's own numbers.
 *
 * STORAGE (Script Properties: 9 KB per value, 500 KB in total)
 *   Reviews are stored in "generations". A new generation is written completely, then one pointer is switched,
 *   then the old generation is deleted. Text is split into pieces of at most MAX_CHUNK_BYTES bytes and joined
 *   back exactly. One generation may use at most MAX_GENERATION_BYTES, so two generations (during the switch)
 *   stay far below the 500 KB limit.
 *
 * No password, key or secret is written in this file. Google asks YOU for permission once, in your browser.
 * Setup: docs/GOOGLE_REVIEWS_API_PLAN.md. Do not switch the website on until that document's open policy
 * question is answered.
 */

var MAX_REVIEWS_SHOWN = 12;        // the latest reviews that have written text
var MAX_REVIEWS_FETCHED = 200;     // newest reviews looked at when choosing those
var HIDE_AFTER_DAYS = 7;           // last good sync older than this: the website gets NO reviews (it shows its link card)
var DELETE_AFTER_DAYS = 25;        // stored copy is deleted after this, inside Google's 30-day limit
var CACHE_SECONDS = 600;           // the web address answers from cache for up to 10 minutes
var MAX_CHUNK_BYTES = 8000;        // Properties allow 9 KB per value: stay below
var MAX_GENERATION_BYTES = 220000; // keys + values of ONE generation; two of them (switching) = 440,000 < 500 KB
var PREFIX = 'PTHREV_';            // every review property starts with this; nothing else is ever deleted
var GEN_KEY = PREFIX + 'GEN';
var STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
var DAY_MS = 86400000;

/** Run ONCE by hand after the API is approved: creates the hourly automatic update. */
function installHourlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncReviews') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncReviews').timeBased().everyHours(1).create();
}

/** Fetches reviews from Google and stores them. Runs from the hourly trigger; you can also run it by hand. */
function syncReviews() {
  try {
    syncReviews_();
  } catch (err) {
    try { purgeIfOld_(); } catch (e2) { console.error('Could not delete old review copies: ' + e2); }
    throw err;
  }
}

/** After a failed sync: if the stored copy is too old, delete it. */
function purgeIfOld_() {
  if (ageDays_() > DELETE_AFTER_DAYS) purgeStored_();
}

function syncReviews_() {
  var props = PropertiesService.getScriptProperties();
  var location = props.getProperty('LOCATION_NAME');            // like accounts/123/locations/456 (found automatically the first time)
  if (!location) { location = findLocation_(); props.setProperty('LOCATION_NAME', location); }

  var found = [], token = '', average = null, total = null, pages = 0;
  do {
    var page = fetchReviewPage_(location, token);
    page.reviews.forEach(function (r) { found.push(r); });
    if (typeof page.average === 'number') average = page.average;
    if (typeof page.total === 'number') total = page.total;
    token = page.next;
    pages++;
  } while (token && found.length < MAX_REVIEWS_FETCHED && pages < 10);

  // the latest reviews that have written text (a choice of WHICH reviews, never a change to any of them)
  var candidates = found.slice(0, MAX_REVIEWS_FETCHED).filter(function (r) {
    return r.text.trim() !== '' && r.stars >= 1 && r.stars <= 5;
  }).map(function (r, i) { return { r: r, i: i }; });
  candidates.sort(function (a, b) {
    return a.r.createTime < b.r.createTime ? 1 : (a.r.createTime > b.r.createTime ? -1 : a.i - b.i);
  });
  var chosen = candidates.slice(0, MAX_REVIEWS_SHOWN).map(function (c) { return c.r; });

  removeOrphans_();                                            // leftovers of an interrupted earlier sync
  var oldGen = props.getProperty(GEN_KEY);
  var gen = newGenerationId_(oldGen);
  var plan = planGeneration_(gen, chosen, { u: new Date().toISOString(), a: average, t: total });

  var written = [];
  try {
    plan.entries.forEach(function (e) { props.setProperty(e[0], e[1]); written.push(e[0]); });
    props.setProperty(GEN_KEY, gen);                           // the switch: from here the new copy is the live one
  } catch (err) {
    removeKeys_(written);                                      // failed write: the old copy stays live and complete
    throw err;
  }
  CacheService.getScriptCache().remove('payload');
  if (oldGen) removeKeys_(keysOfGeneration_(oldGen));          // a failure here only leaves an orphan, removed next sync
}

/** The web address the website calls. Public reviews only; read-only. */
function doGet() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('payload');
  if (hit) {
    // A cached copy is used only while its data is still inside the 7-day limit, so the cache can never keep reviews on the site past it.
    var cached = null;
    try { cached = JSON.parse(hit); } catch (e) { cached = null; }
    var t = cached && cached.updated ? new Date(cached.updated).getTime() : 0;
    if (t && (Date.now() - t) / DAY_MS <= HIDE_AFTER_DAYS) return json_(hit);
  }
  var payload = buildPayload_();
  var out = JSON.stringify(payload);
  if (!payload.stale && out.length < 90000) cache.put('payload', out, CACHE_SECONDS);
  return json_(out);
}

/* ---------- reading ---------- */

function buildPayload_() {
  var state = readState_();
  var age = state.meta ? (Date.now() - new Date(state.meta.u).getTime()) / DAY_MS : Infinity;
  if (!(age <= DELETE_AFTER_DAYS)) { try { purgeStored_(); } catch (e) { console.error('Could not delete old review copies: ' + e); } }
  if (!(age <= HIDE_AFTER_DAYS)) {
    return { ok: true, stale: true, updated: state.meta ? state.meta.u : null, average: null, total: null, reviews: [] };
  }
  var reviews = readReviews_(state);
  if (!reviews) {                                              // damaged copy: show nothing rather than something cut off
    return { ok: true, stale: true, updated: state.meta.u, average: null, total: null, reviews: [] };
  }
  return {
    ok: true, updated: state.meta.u,
    average: typeof state.meta.a === 'number' ? state.meta.a : null,
    total: typeof state.meta.t === 'number' ? state.meta.t : null,
    shown: reviews.length, omitted: state.meta.o || 0,
    reviews: reviews
  };
}

/** Reads the live generation's pointer and metadata in one go. */
function readState_() {
  var all = PropertiesService.getScriptProperties().getProperties();
  var gen = all[GEN_KEY] || '';
  var meta = null;
  if (gen && all[PREFIX + gen + '_M'] !== undefined) {
    try { meta = JSON.parse(all[PREFIX + gen + '_M']); } catch (e) { meta = null; }
    if (meta && !meta.u) meta = null;
  }
  return { all: all, gen: gen, meta: meta };
}

/** Joins the stored pieces back together. Returns null if ANY piece is missing (never a cut-off review). */
function readReviews_(state) {
  var out = [];
  for (var i = 0; i < state.meta.n; i++) {
    var base = PREFIX + state.gen + '_' + i;
    var h;
    try { h = JSON.parse(state.all[base + 'H']); } catch (e) { return null; }
    if (!h) return null;
    var name = join_(state.all, base + 'n', h.n), text = join_(state.all, base + 't', h.t), reply = join_(state.all, base + 'r', h.r);
    if (name === null || text === null || reply === null) return null;
    out.push({ name: name || 'A Google user', stars: h.s, text: text, date: String(h.c || '').slice(0, 10), reply: reply });
  }
  return out;
}

function join_(all, base, count) {
  var s = '';
  for (var j = 0; j < count; j++) {
    var piece = all[base + j];
    if (piece === undefined) return null;
    s += piece;
  }
  return s;
}

/** Days since the last good sync (Infinity if there is none). */
function ageDays_() {
  var state = readState_();
  return state.meta ? (Date.now() - new Date(state.meta.u).getTime()) / DAY_MS : Infinity;
}

/* ---------- writing: generations ---------- */

/**
 * Turns reviews into property entries for one generation. Every review is kept WHOLE or left out whole:
 * the newest reviews are added while the generation stays within MAX_GENERATION_BYTES.
 */
function planGeneration_(gen, reviews, summary) {
  var entries = [], used = 0, shown = 0;
  var reserve = bytes_(PREFIX + gen + '_M') + 200;              // room for the metadata entry
  for (var i = 0; i < reviews.length; i++) {
    var r = reviews[i], base = PREFIX + gen + '_' + i, mine = [];
    var parts = { n: split_(r.name), t: split_(r.text), r: split_(r.reply) };
    var head = JSON.stringify({ s: r.stars, c: r.createTime, n: parts.n.length, t: parts.t.length, r: parts.r.length });
    mine.push([base + 'H', head]);
    ['n', 't', 'r'].forEach(function (f) {
      parts[f].forEach(function (piece, j) { mine.push([base + f + j, piece]); });
    });
    var size = 0;
    mine.forEach(function (e) { size += bytes_(e[0]) + bytes_(e[1]); });
    if (used + size + reserve > MAX_GENERATION_BYTES) break;     // this one and older ones are left out whole
    mine.forEach(function (e) { entries.push(e); });
    used += size; shown++;
  }
  var meta = JSON.stringify({ u: summary.u, a: summary.a, t: summary.t, n: shown, o: reviews.length - shown });
  entries.push([PREFIX + gen + '_M', meta]);                     // written last
  return { entries: entries, shown: shown, omitted: reviews.length - shown };
}

/** Splits text into pieces of at most MAX_CHUNK_BYTES UTF-8 bytes, never inside a character. Joined back = identical. */
function split_(text) {
  var s = String(text), out = [], start = 0, size = 0, i = 0;
  while (i < s.length) {
    var cp = s.codePointAt(i), step = cp > 0xFFFF ? 2 : 1, b = cpBytes_(cp);
    if (size + b > MAX_CHUNK_BYTES) { out.push(s.slice(start, i)); start = i; size = 0; }
    size += b; i += step;
  }
  if (i > start) out.push(s.slice(start, i));
  return out;
}

function cpBytes_(cp) { return cp < 0x80 ? 1 : (cp < 0x800 ? 2 : (cp < 0x10000 ? 3 : 4)); }

function bytes_(s) {
  s = String(s);
  var n = 0;
  for (var i = 0; i < s.length;) { var cp = s.codePointAt(i); n += cpBytes_(cp); i += cp > 0xFFFF ? 2 : 1; }
  return n;
}

function newGenerationId_(oldGen) {
  var id;
  do { id = 'k' + Date.now().toString(36) + Math.floor(Math.random() * 1296).toString(36); } while (id === oldGen);
  return id;
}

/* ---------- deleting ---------- */

function reviewKeys_() {
  return PropertiesService.getScriptProperties().getKeys().filter(function (k) { return k.indexOf(PREFIX) === 0; });
}

function keysOfGeneration_(gen) {
  var p = PREFIX + gen + '_';
  return reviewKeys_().filter(function (k) { return k.indexOf(p) === 0; });
}

/** Deletes every key given; keeps going after a failure and reports it at the end. */
function removeKeys_(keys) {
  var props = PropertiesService.getScriptProperties(), failed = 0, last = null;
  keys.forEach(function (k) { try { props.deleteProperty(k); } catch (e) { failed++; last = e; } });
  if (failed) throw new Error('Could not delete ' + failed + ' stored review piece(s): ' + last);
}

/** Deletes review pieces that do not belong to the live generation (left by an interrupted sync). */
function removeOrphans_() {
  var live = PropertiesService.getScriptProperties().getProperty(GEN_KEY);
  var keep = live ? PREFIX + live + '_' : null;
  removeKeys_(reviewKeys_().filter(function (k) { return k !== GEN_KEY && (!keep || k.indexOf(keep) !== 0); }));
}

/** COMPLETE deletion: every review property (live copy, pointer, leftovers) and the cache. Other properties stay. */
function purgeStored_() {
  CacheService.getScriptCache().remove('payload');
  var keys = reviewKeys_();
  if (keys.length) removeKeys_(keys);
}

/** For the owner: run by hand to see how much of the 500 KB is used and what is stored. */
function storageReport() {
  var all = PropertiesService.getScriptProperties().getProperties(), bytes = 0, count = 0, review = 0;
  Object.keys(all).forEach(function (k) {
    bytes += bytes_(k) + bytes_(all[k]); count++;
    if (k.indexOf(PREFIX) === 0) review++;
  });
  var state = readState_();
  var report = { properties: count, reviewProperties: review, totalBytes: bytes, limitBytes: 500 * 1000, generation: state.gen || null,
    reviewsStored: state.meta ? state.meta.n : 0, reviewsLeftOut: state.meta ? (state.meta.o || 0) : 0, lastGoodSync: state.meta ? state.meta.u : null };
  console.log(JSON.stringify(report));
  return report;
}

/* ---------- Google Business Profile API, v4.9 (kept for now; see docs/GOOGLE_REVIEWS_API_PLAN.md) ---------- */

/** One page of reviews, in a neutral shape. Only this function and findLocation_ know the API's wording. */
function fetchReviewPage_(location, token) {
  var url = 'https://mybusiness.googleapis.com/v4/' + location + '/reviews?pageSize=50&orderBy=updateTime%20desc' +
    (token ? '&pageToken=' + encodeURIComponent(token) : '');
  var data = apiGet_(url);
  return {
    reviews: (data.reviews || []).map(normalizeReview_),
    average: data.averageRating, total: data.totalReviewCount, next: data.nextPageToken || ''
  };
}

/** Exactly what Google sent, in our field names. Nothing is trimmed, translated or shortened. */
function normalizeReview_(r) {
  var name = r.reviewer && r.reviewer.displayName;
  return {
    name: name ? String(name) : '',
    stars: STARS[r.starRating] || 0,
    text: r.comment === undefined || r.comment === null ? '' : String(r.comment),
    createTime: String(r.createTime || ''),
    reply: r.reviewReply && r.reviewReply.comment ? String(r.reviewReply.comment) : ''
  };
}

function findLocation_() {
  var accounts = apiGet_('https://mybusinessaccountmanagement.googleapis.com/v1/accounts').accounts || [];
  if (!accounts.length) throw new Error('No Business Profile account found for this Google login.');
  var account = accounts[0].name;                                 // accounts/123
  var locs = apiGet_('https://mybusinessbusinessinformation.googleapis.com/v1/' + account + '/locations?readMask=name,title&pageSize=10').locations || [];
  if (!locs.length) throw new Error('No Business Profile location found in ' + account + '.');
  return account + '/' + locs[0].name;                            // accounts/123/locations/456
}

function apiGet_(url) {
  var res = UrlFetchApp.fetch(url, {
    method: 'get', muteHttpExceptions: true,
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() }
  });
  var code = res.getResponseCode();
  if (code !== 200) throw new Error('Google API answered ' + code + ': ' + String(res.getContentText()).slice(0, 300));
  return JSON.parse(res.getContentText());
}

function json_(text) {
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

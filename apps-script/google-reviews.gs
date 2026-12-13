/**
 * Patnitop Travels Hub: Google reviews sync (Google Apps Script).
 *
 * Copies the REAL reviews of your Google Business Profile into a Sheet tab, using Google's official
 * Business Profile API with YOUR Google login. The website then reads them from this script's web address.
 * Nothing is invented, edited, filtered by star rating or paid for. Setup: docs/GOOGLE_REVIEWS_API_PLAN.md.
 *
 * No password, key or secret is written in this file. Google asks YOU for permission once, in your browser.
 *
 * What the web address returns: first name or name as Google shows it, star rating, review text, review date,
 * your reply if any, the average rating and total review count Google reports. Nothing else (no photos,
 * no reviewer ids, no emails).
 */

var REVIEWS_SHEET = 'Google Reviews';
var MAX_REVIEWS_STORED = 200;      // newest reviews kept in the sheet
var MAX_REVIEWS_SHOWN = 12;        // newest reviews with text returned to the website
var CACHE_SECONDS = 600;           // web address answers from cache for 10 minutes
var STARS = { ONE: 1, TWO: 2, THREE: 3, FOUR: 4, FIVE: 5 };
var COLUMNS = ['Review ID', 'Reviewer', 'Stars', 'Review text', 'Created', 'Updated', 'Owner reply'];

/** Run ONCE by hand after the API is approved: creates the hourly automatic update. */
function installHourlyTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'syncReviews') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('syncReviews').timeBased().everyHours(1).create();
}

/** Fetches reviews from Google and stores them. Runs from the hourly trigger; you can also run it by hand. */
function syncReviews() {
  var props = PropertiesService.getScriptProperties();
  var location = props.getProperty('LOCATION_NAME');            // like accounts/123/locations/456 (found automatically the first time)
  if (!location) { location = findLocation_(); props.setProperty('LOCATION_NAME', location); }

  var reviews = [], token = '', average = null, total = null, guard = 0;
  do {
    var url = 'https://mybusiness.googleapis.com/v4/' + location + '/reviews?pageSize=50&orderBy=updateTime%20desc' +
      (token ? '&pageToken=' + encodeURIComponent(token) : '');
    var data = apiGet_(url);
    (data.reviews || []).forEach(function (r) { reviews.push(r); });
    if (typeof data.averageRating === 'number') average = data.averageRating;
    if (typeof data.totalReviewCount === 'number') total = data.totalReviewCount;
    token = data.nextPageToken || '';
    guard++;
  } while (token && reviews.length < MAX_REVIEWS_STORED && guard < 10);

  var rows = reviews.slice(0, MAX_REVIEWS_STORED).map(function (r) {
    return [
      String(r.reviewId || ''),
      String((r.reviewer && r.reviewer.displayName) || 'A Google user'),
      STARS[r.starRating] || '',
      cleanText_(r.comment),
      String(r.createTime || ''),
      String(r.updateTime || r.createTime || ''),
      cleanText_(r.reviewReply && r.reviewReply.comment)
    ];
  });
  var sheet = getSheet_();
  sheet.clear();
  sheet.getRange(1, 1, 1, COLUMNS.length).setValues([COLUMNS]).setFontWeight('bold');
  // Plain-text cells, so a review that starts with = + - or @ is shown as text and never runs as a formula.
  if (rows.length) sheet.getRange(2, 1, rows.length, COLUMNS.length).setNumberFormat('@').setValues(rows);
  sheet.setFrozenRows(1);
  props.setProperty('SUMMARY', JSON.stringify({ average: average, total: total, updated: new Date().toISOString() }));
  CacheService.getScriptCache().remove('payload');
}

/** The web address the website calls. Public reviews only; read-only. */
function doGet() {
  var cache = CacheService.getScriptCache();
  var hit = cache.get('payload');
  if (hit) return json_(hit);
  var out = JSON.stringify(buildPayload_());
  if (out.length < 90000) cache.put('payload', out, CACHE_SECONDS);
  return json_(out);
}

function buildPayload_() {
  var summary = {};
  try { summary = JSON.parse(PropertiesService.getScriptProperties().getProperty('SUMMARY') || '{}'); } catch (e) { summary = {}; }
  var sheet = getSheet_();
  var last = sheet.getLastRow();
  var values = last > 1 ? sheet.getRange(2, 1, last - 1, COLUMNS.length).getValues() : [];
  var list = [];
  values.forEach(function (v) {
    var stars = Number(v[2]);
    var text = String(v[3] || '');
    if (!text || !(stars >= 1 && stars <= 5)) return;          // only reviews that have written text
    list.push({
      name: String(v[1] || 'A Google user').slice(0, 80),
      stars: stars,
      text: text.slice(0, 1500),
      date: dateOnly_(v[4]),
      reply: String(v[6] || '').slice(0, 800)
    });
  });
  list.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
  var average = typeof summary.average === 'number' ? summary.average : null;
  var total = typeof summary.total === 'number' ? summary.total : null;
  return { ok: true, updated: summary.updated || null, average: average, total: total, reviews: list.slice(0, MAX_REVIEWS_SHOWN) };
}

/* ---------- helpers ---------- */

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

function getSheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  return ss.getSheetByName(REVIEWS_SHEET) || ss.insertSheet(REVIEWS_SHEET);
}

function cleanText_(v) {
  if (v === undefined || v === null) return '';
  var t = String(v).replace(/\(Translated by Google\)[\s\S]*?\(Original\)/i, '').replace(/\r/g, '').trim();
  // Google sometimes sends "(Translated by Google) ... (Original) ...": keep the original wording.
  var orig = String(v).split(/\(Original\)/i);
  if (/\(Translated by Google\)/i.test(String(v)) && orig.length > 1) t = orig[orig.length - 1].replace(/\r/g, '').trim();
  return t;
}

function dateOnly_(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v || '').slice(0, 10);
}

function json_(text) {
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

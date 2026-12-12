/**
 * Patnitop Travels Hub — lead receiver (Google Apps Script web app).
 *
 * Receives enquiries from the website form and chat assistant and appends them
 * to a private Google Sheet that YOU own. Free: no server, no paid service.
 * Setup steps are in docs/SETUP.md.
 *
 * Two tabs are created automatically:
 *   "Leads"              taxi / hotel / sightseeing / package / vehicle enquiries
 *   "Product Enquiries"  local-product enquiries (kept separate on purpose)
 *
 * The Status column is a dropdown you change by hand as you work a lead:
 *   New -> Quotation Sent -> Follow-up Required -> Confirmed / Cancelled
 * The website can only ever create leads with status "New". It cannot mark
 * anything Confirmed, and it never sends a message to a customer.
 */

var STATUSES = ['New', 'Quotation Sent', 'Follow-up Required', 'Confirmed', 'Cancelled'];

// Optional: set to your email address to get one email per new lead.
// Leave '' for no emails. (Uses your free Apps Script email quota.)
var NOTIFY_EMAIL = '';

var TAXI_SHEET = 'Leads';
var PRODUCT_SHEET = 'Product Enquiries';
var EVENT_SHEET = 'Events';   // Call / WhatsApp / email button taps. No personal data.

// Column header -> key in the JSON the website sends.
var TAXI_COLUMNS = [
  ['Received', '_received'], ['Lead ID', 'lead_id'], ['Status', '_status'], ['Type', 'type'], ['Source', 'source'],
  ['Service', 'service'], ['Name', 'name'], ['Mobile', 'mobile'], ['Pickup', 'pickup'], ['Drop', 'drop'],
  ['Travel date', 'travel_date'], ['Return date', 'return_date'], ['Passengers', 'passengers'], ['Vehicle', 'vehicle'],
  ['Trip type', 'trip_type'], ['Hotel required', 'hotel_required'], ['Sightseeing required', 'sightseeing_required'],
  ['Notes', 'notes'], ['Quote shown', 'quote_shown'], ['Follow-up consent', 'consent_followup'], ['Page', 'page'],
  ['Traffic source', 'traffic_source'], ['Landing page', 'landing_page'], ['Referrer', 'referrer'],
  ['Internal notes', '_blank']
];
var EVENT_COLUMNS = [
  ['Time', '_received'], ['Event', 'event'], ['Page', 'page'], ['Button location', 'link_location'],
  ['Traffic source', 'traffic_source'], ['Landing page', 'landing_page'], ['Referrer', 'referrer']
];
var ALLOWED_EVENTS = ['phone_click', 'whatsapp_click', 'email_click'];
var PRODUCT_COLUMNS = [
  ['Received', '_received'], ['Lead ID', 'lead_id'], ['Status', '_status'], ['Source', 'source'], ['Name', 'name'],
  ['Mobile', 'mobile'], ['Products', 'products'], ['Quantity', 'quantity'], ['Delivery place', 'delivery_place'],
  ['Notes', 'notes'], ['Follow-up consent', 'consent_followup'], ['Page', 'page'], ['Internal notes', '_blank']
];

var ALLOWED_TYPES = ['taxi', 'hotel', 'sightseeing', 'package', 'vehicle', 'other', 'product'];
var MAX_FIELD = 500;

// Abuse limits. The endpoint is public (a website has to be able to call it), so these keep
// spam and fake taps from flooding the sheet. They use Apps Script's free cache and need no setup.
var MAX_BODY_CHARS = 20000;        // larger requests are refused
var MAX_LEADS_PER_HOUR = 60;       // whole-site cap on stored enquiries per hour
var MAX_EVENTS_PER_HOUR = 600;     // whole-site cap on stored button taps per hour
var EVENT_REPEAT_SECONDS = 10;     // the same tap on the same page inside this window counts once
var LEAD_REPEAT_SECONDS = 600;     // the same mobile + date + places inside this window counts once
var MAX_BAD_KEYS_PER_HOUR = 10;    // wrong dashboard keys allowed per hour before it locks
// Bot protection, layer A (see docs/BOT_PROTECTION_PLAN.md). These only decide whether a row is
// STORED in the sheet. The website always hands the visitor to Call / WhatsApp regardless.
var MAX_ENQUIRIES_PER_MOBILE_PER_DAY = 3;  // stored enquiries per mobile number in any rolling 24 hours
var MIN_FILL_MS = 3000;                    // a form sent sooner than this after the visitor started is a bot
var MAX_FILL_MS = 7 * 86400000;            // absurd values are treated as missing
var LINK_FIELDS = ['name', 'pickup', 'drop', 'notes', 'products', 'delivery_place', 'service', 'vehicle', 'passengers'];
// Data retention. Button taps hold no name or number; they are deleted after this many days
// (checked automatically, and once the log passes EVENT_MAX_ROWS the oldest are removed first).
var EVENT_RETENTION_DAYS = 90;
var EVENT_MAX_ROWS = 5000;

/** Run once from the editor (Run > setup) to create the tabs, headers and Status dropdown. */
function setup() {
  getSheet_(TAXI_SHEET, TAXI_COLUMNS);
  getSheet_(PRODUCT_SHEET, PRODUCT_COLUMNS);
  getSheet_(EVENT_SHEET, EVENT_COLUMNS, true);
}

/**
 * Run once (Run > createDashboardKey), then read the key in View > Logs.
 * Type that key into dashboard.html to unlock the numbers. Running it again makes a NEW key
 * and the old one stops working. The key is stored in Script Properties, never in the website.
 */
function createDashboardKey() {
  // Utilities.getUuid() instead of Math.random(), which is not meant for secrets.
  var key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, '').slice(0, 32);
  PropertiesService.getScriptProperties().setProperty('DASHBOARD_KEY', key);
  Logger.log('Dashboard key: ' + key);
  return key;
}

/**
 * Opening the web-app URL in a browser shows the status line, so you can check the deployment is live.
 * ?action=stats&key=... returns COUNTS ONLY (no names, no phone numbers) for dashboard.html.
 */
function doGet(e) {
  var params = (e && e.parameter) || {};
  if (params.action === 'stats') {
    var expected = '';
    try { expected = PropertiesService.getScriptProperties().getProperty('DASHBOARD_KEY') || ''; } catch (err) { expected = ''; }
    if (!expected) return json_({ ok: false, error: 'no dashboard key set (run createDashboardKey)' });
    if (overLimit_('badkey', MAX_BAD_KEYS_PER_HOUR, true)) return json_({ ok: false, error: 'locked for an hour after too many wrong keys' });
    if (String(params.key || '') !== expected) { overLimit_('badkey', MAX_BAD_KEYS_PER_HOUR, false); return json_({ ok: false, error: 'bad key' }); }
    return json_(buildStats_());
  }
  return json_({ ok: true, service: 'Patnitop Travels Hub lead receiver' });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(10000);
    var raw = String(e.postData.contents);
    if (raw.length > MAX_BODY_CHARS) return json_({ ok: false, error: 'too large' });
    var data = JSON.parse(raw);
    return json_(handleLead_(data));
  } catch (err) {
    // Internal details go to the Apps Script log only, not back to the caller.
    try { console.error(String(err && err.message ? err.message : err)); } catch (ignore) {}
    return json_({ ok: false, error: 'could not process the request' });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}

function handleLead_(d) {
  if (d.website) return { ok: true, ignored: 'honeypot' }; // a bot filled the hidden field

  var type = String(d.type || '');
  if (type === 'event') return handleEvent_(d);
  if (ALLOWED_TYPES.indexOf(type) === -1) return { ok: false, error: 'bad type' };
  var mobile = String(d.mobile || '').replace(/[\s\-().]/g, '');
  if (!/^\+?\d{10,15}$/.test(mobile)) return { ok: false, error: 'bad mobile' };
  var name = String(d.name || '').trim().slice(0, MAX_FIELD);
  if (!name) return { ok: false, error: 'name required' };
  var leadId = String(d.lead_id || '').trim();
  if (!/^[A-Z0-9]{6,24}$/.test(leadId)) return { ok: false, error: 'bad lead id' };

  // Layer A, check 1: a real person needs a few seconds to fill a form. The page sends how long
  // the visitor was on the form (elapsed_ms); a missing, tiny or absurd value is treated as a bot.
  var elapsed = Number(d.elapsed_ms);
  if (!isFinite(elapsed) || elapsed < MIN_FILL_MS || elapsed > MAX_FILL_MS) return { ok: false, error: 'form sent too quickly' };

  // Layer A, check 2: no links in the text the customer typed (link spam). The customer's own
  // WhatsApp message is unaffected: only the sheet row is refused.
  for (var i = 0; i < LINK_FIELDS.length; i++) {
    if (containsLink_(d[LINK_FIELDS[i]])) return { ok: false, error: 'links are not allowed in the enquiry text' };
  }

  // Spam guards: the same enquiry re-sent with a new id, and a flood of enquiries.
  var repeatKey = ['lead', mobile, String(d.travel_date || ''), String(d.pickup || '').slice(0, 40), String(d.drop || '').slice(0, 40), String(d.products || '').slice(0, 40)].join('|');
  if (seenRecently_(repeatKey, LEAD_REPEAT_SECONDS)) return { ok: true, duplicate: true };
  if (overLimit_('lead', MAX_LEADS_PER_HOUR, false)) return { ok: false, error: 'busy, please call instead' };

  var isProduct = type === 'product';
  var columns = isProduct ? PRODUCT_COLUMNS : TAXI_COLUMNS;
  var sheet = getSheet_(isProduct ? PRODUCT_SHEET : TAXI_SHEET, columns);

  // Layer A, check 3: at most MAX_ENQUIRIES_PER_MOBILE_PER_DAY stored per mobile number in 24 hours.
  // Counted from the sheet itself, because the free cache cannot remember anything for a full day.
  if (countRecentForMobile_(sheet, columns, mobile) >= MAX_ENQUIRIES_PER_MOBILE_PER_DAY) {
    return { ok: false, error: 'too many enquiries from this number today, please call instead' };
  }

  // The same lead can arrive twice (double tap, retry): store it once.
  var last = sheet.getLastRow();
  if (last > 1) {
    var found = sheet.getRange(2, 2, last - 1, 1).createTextFinder(leadId).matchEntireCell(true).findNext();
    if (found) return { ok: true, duplicate: true };
  }

  d.mobile = mobile;
  d.consent_followup = String(d.consent_followup) === 'Yes' ? 'Yes' : 'No';
  d._received = new Date();
  d._status = 'New';
  var row = columns.map(function (c) {
    var key = c[1];
    if (key === '_blank') return '';
    if (key === '_received') return d._received;
    if (key === '_status') return d._status;
    return safeCell_(d[key], key === 'mobile');
  });
  sheet.appendRow(row);

  if (NOTIFY_EMAIL) {
    try {
      MailApp.sendEmail(NOTIFY_EMAIL, 'New ' + (isProduct ? 'product' : type) + ' enquiry: ' + name,
        'Lead ' + leadId + '\nName: ' + name + '\nMobile: ' + mobile + '\nOpen the sheet to see full details.');
    } catch (mailErr) { /* a failed email must never lose the lead */ }
  }
  return { ok: true, lead_id: leadId };
}

/** True if the text contains a web link: http(s)://, www., or a bare domain such as example.com/xyz. */
function containsLink_(value) {
  if (value === undefined || value === null) return false;
  var raw = String(value).replace(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g, ' '); // ignore email addresses
  var t = raw.toLowerCase();
  if (/(https?:\/\/|www\.|ftp:\/\/|\bt\.me\/|\bwa\.me\/|\bbit\.ly\/)/.test(t)) return true;
  // Short words that are also common endings ("Katra.In the morning", "Jammu.Me") count as a link only with a slash after them.
  if (/\b[a-z0-9][a-z0-9\-]*\.(in|me)\//.test(t)) return true;
  // Other bare domains count only when the ending is typed in small letters ("Hotel.Online" with a capital is a sentence typo, not a link).
  return /\b[A-Za-z0-9][A-Za-z0-9\-]*\.(com|net|org|info|biz|xyz|top|site|online|shop|live|link|click|ru|cn|co|io|ly)(\/|\b)/.test(raw);
}

/** How many rows for this mobile number were stored in the last 24 hours (rolling). */
function countRecentForMobile_(sheet, columns, mobile) {
  var last = sheet.getLastRow();
  if (last <= 1) return 0;
  var timeCol = -1, mobileCol = -1;
  for (var i = 0; i < columns.length; i++) {
    if (columns[i][1] === '_received') timeCol = i + 1;
    if (columns[i][1] === 'mobile') mobileCol = i + 1;
  }
  if (timeCol < 0 || mobileCol < 0) return 0;
  var cutoff = Date.now() - 86400000;
  var times = sheet.getRange(2, timeCol, last - 1, 1).getValues();
  var mobiles = sheet.getRange(2, mobileCol, last - 1, 1).getValues();
  var wanted = mobile.replace(/^\+/, '').slice(-10);
  var n = 0;
  for (var j = 0; j < times.length; j++) {
    var m = String(mobiles[j][0]).replace(/^'/, '').replace(/^\+/, '').slice(-10);
    if (m === wanted && new Date(times[j][0]).getTime() >= cutoff) n++;
  }
  return n;
}

function handleEvent_(d) {
  var ev = String(d.event || '');
  if (ALLOWED_EVENTS.indexOf(ev) === -1) return { ok: false, error: 'bad event' };
  // A double tap, or a script hammering one button, is counted once per window.
  var repeatKey = ['event', ev, String(d.page || '').slice(0, 80), String(d.link_location || '').slice(0, 40)].join('|');
  if (seenRecently_(repeatKey, EVENT_REPEAT_SECONDS)) return { ok: true, ignored: 'repeat' };
  if (overLimit_('event', MAX_EVENTS_PER_HOUR, false)) return { ok: true, ignored: 'rate' };
  var sheet = getSheet_(EVENT_SHEET, EVENT_COLUMNS, true);
  d._received = new Date();
  sheet.appendRow(EVENT_COLUMNS.map(function (c) { return c[1] === '_received' ? d._received : safeCell_(d[c[1]], false); }));
  if (sheet.getLastRow() % 100 === 0) pruneEvents_(sheet);
  return { ok: true };
}

/** Deletes tap records older than EVENT_RETENTION_DAYS, and the oldest ones beyond EVENT_MAX_ROWS. */
function pruneEvents_(sheet) {
  var last = sheet.getLastRow();
  if (last <= 1) return;
  var times = sheet.getRange(2, 1, last - 1, 1).getValues();
  var cutoff = Date.now() - EVENT_RETENTION_DAYS * 86400000;
  var drop = 0;
  while (drop < times.length && new Date(times[drop][0]).getTime() < cutoff) drop++;
  var over = times.length - EVENT_MAX_ROWS;
  if (drop < over) drop = over;
  if (drop > 0) sheet.deleteRows(2, drop);
}

/** You can also run this by hand (Run > pruneOldEvents) or put it on a daily trigger. */
function pruneOldEvents() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(EVENT_SHEET);
  if (sheet) pruneEvents_(sheet);
}

function cache_() { try { return CacheService.getScriptCache(); } catch (err) { return null; } }

/** True if this exact key was already seen inside the window; otherwise remembers it. */
function seenRecently_(key, seconds) {
  var c = cache_(); if (!c) return false;
  var k = key.slice(0, 240);
  if (c.get(k)) return true;
  c.put(k, '1', seconds);
  return false;
}

/** Hourly counter. peekOnly=true only checks; otherwise it counts this call. Returns true when over the limit. */
function overLimit_(name, limit, peekOnly) {
  var c = cache_(); if (!c) return false;
  var k = 'n_' + name + '_' + Math.floor(Date.now() / 3600000);
  var n = Number(c.get(k) || 0);
  if (peekOnly) return n >= limit;
  if (n >= limit) return true;
  c.put(k, String(n + 1), 3700);
  return false;
}

/** Counts only. Never returns names, mobile numbers or message text. */
function buildStats_() {
  var out = {
    ok: true, generated_at: new Date().toISOString(),
    totals: { enquiries: 0, genuine: 0, confirmed: 0, quotation_sent: 0, follow_up: 0, cancelled: 0, call_clicks: 0, whatsapp_clicks: 0, email_clicks: 0, form_submissions: 0, assistant_submissions: 0, product_enquiries: 0 },
    by_source: {}, by_landing_page: {}, by_service: {}, by_day: {}, clicks_by_page: {}, clicks_by_location: {},
    tap_retention_days: EVENT_RETENTION_DAYS
  };
  // Keys come from public input, so never read inherited names such as "constructor".
  function bump(o, k, n) {
    k = k || '(unknown)';
    if (k === '__proto__') k = '(other)';
    o[k] = (Object.prototype.hasOwnProperty.call(o, k) ? o[k] : 0) + (n || 1);
  }
  function dayKey(v) { var dt = v instanceof Date ? v : new Date(v); return isNaN(dt) ? '' : Utilities.formatDate(dt, Session.getScriptTimeZone(), 'yyyy-MM-dd'); }

  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var leads = ss.getSheetByName(TAXI_SHEET);
  if (leads && leads.getLastRow() > 1) {
    var rows = leads.getRange(2, 1, leads.getLastRow() - 1, TAXI_COLUMNS.length).getValues();
    var idx = {}; TAXI_COLUMNS.forEach(function (c, i) { idx[c[1]] = i; });
    rows.forEach(function (r) {
      var status = String(r[idx._status] || 'New');
      var src = String(r[idx.source] || '');
      out.totals.enquiries++;
      if (status === 'Cancelled') out.totals.cancelled++; else out.totals.genuine++;
      if (status === 'Confirmed') out.totals.confirmed++;
      if (status === 'Quotation Sent') out.totals.quotation_sent++;
      if (status === 'Follow-up Required') out.totals.follow_up++;
      if (/form$/.test(src)) out.totals.form_submissions++; else out.totals.assistant_submissions++;
      bump(out.by_source, String(r[idx.traffic_source] || 'unknown'));
      bump(out.by_landing_page, String(r[idx.landing_page] || r[idx.page] || '(unknown)'));
      bump(out.by_service, String(r[idx.service] || '(unknown)'));
      var dk = dayKey(r[idx._received]); if (dk) bump(out.by_day, dk);
    });
  }
  var prod = ss.getSheetByName(PRODUCT_SHEET);
  if (prod && prod.getLastRow() > 1) out.totals.product_enquiries = prod.getLastRow() - 1;

  var ev = ss.getSheetByName(EVENT_SHEET);
  if (ev && ev.getLastRow() > 1) {
    var erows = ev.getRange(2, 1, ev.getLastRow() - 1, EVENT_COLUMNS.length).getValues();
    erows.forEach(function (r) {
      var name = String(r[1]);
      if (name === 'phone_click') out.totals.call_clicks++;
      else if (name === 'whatsapp_click') out.totals.whatsapp_clicks++;
      else if (name === 'email_click') out.totals.email_clicks++;
      else return;
      bump(out.clicks_by_page, String(r[2] || '(unknown)') + ' | ' + name);
      bump(out.clicks_by_location, String(r[3] || 'content') + ' | ' + name);
    });
  }
  return out;
}

/** Plain text only: trims length and stops spreadsheet formulas ("=...", "+...", "@...") from running. */
function safeCell_(value, forceText) {
  if (value === undefined || value === null) return '';
  var s = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, MAX_FIELD);
  if (forceText || /^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function getSheet_(name, columns, noStatus) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    var headers = columns.map(function (c) { return c[0]; });
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
    var statusCol = headers.indexOf('Status') + 1;
    if (noStatus || !statusCol) return sheet;
    var rule = SpreadsheetApp.newDataValidation().requireValueInList(STATUSES, true).setAllowInvalid(false).build();
    sheet.getRange(2, statusCol, sheet.getMaxRows() - 1, 1).setDataValidation(rule);
  }
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

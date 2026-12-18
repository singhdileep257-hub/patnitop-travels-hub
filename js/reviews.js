/* Patnitop Travels Hub: shows real Google reviews copied by apps-script/google-reviews.gs.
   Only runs when the page has <div id="ptv-reviews" data-endpoint="https://...">. If anything fails or there are
   no reviews, the fallback link card that is already on the page stays exactly as it is.
   All review text is inserted with textContent (never as HTML). */
(function () {
  'use strict';
  var box = document.getElementById('ptv-reviews');
  if (!box) return;
  var endpoint = box.getAttribute('data-endpoint') || '';
  if (!/^https:\/\/script\.google\.com\//.test(endpoint) || !window.fetch) return;

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function stars(n) {
    var s = el('span', 'rv-stars');
    s.setAttribute('role', 'img');
    s.setAttribute('aria-label', n + ' out of 5 stars');
    s.textContent = '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n);
    return s;
  }
  function niceDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    if (!m) return '';
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return isNaN(d) ? '' : d.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  }

  fetch(endpoint, { method: 'GET', credentials: 'omit', cache: 'no-store' })
    .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('bad status')); })
    .then(function (data) {
      if (!data || data.ok !== true || !Array.isArray(data.reviews)) return;
      var items = data.reviews.filter(function (r) {
        return r && typeof r.text === 'string' && r.text && typeof r.name === 'string' &&
          typeof r.stars === 'number' && r.stars >= 1 && r.stars <= 5 && r.stars === Math.floor(r.stars);
      });
      if (!items.length) return;
      var list = el('div', 'rv-list');
      items.forEach(function (r) {
        var card = el('article', 'card rv-card');
        var head = el('div', 'rv-head');
        head.appendChild(stars(r.stars));
        var when = niceDate(r.date);
        if (when) head.appendChild(el('span', 'rv-date', when));
        card.appendChild(head);
        var text = el('p', 'rv-text', r.text);
        card.appendChild(text);
        if (r.text.length > 280) {   // display only: the full original text stays on the page
          text.className += ' rv-clamp';
          var more = el('button', 'rv-more', 'Read more');
          more.type = 'button';
          more.setAttribute('aria-expanded', 'false');
          more.addEventListener('click', function () {
            var open = text.className.indexOf('rv-clamp') === -1;
            text.className = open ? 'rv-text rv-clamp' : 'rv-text';
            more.textContent = open ? 'Read more' : 'Show less';
            more.setAttribute('aria-expanded', open ? 'false' : 'true');
          });
          card.appendChild(more);
        }
        card.appendChild(el('p', 'rv-name', r.name));
        if (typeof r.reply === 'string' && r.reply) {
          var reply = el('div', 'rv-reply');
          reply.appendChild(el('strong', '', 'Reply from Patnitop Travels Hub'));
          reply.appendChild(el('p', '', r.reply));
          card.appendChild(reply);
        }
        list.appendChild(card);
      });
      var summary = null;
      if (typeof data.average === 'number' && typeof data.total === 'number' && data.total > 0 && data.average >= 1 && data.average <= 5) {
        summary = el('p', 'rv-summary', 'Google rating ' + data.average.toFixed(1) + ' out of 5, from ' + data.total + ' Google review' + (data.total === 1 ? '' : 's') + '.');
      }
      var fallback = box.querySelector('.rv-fallback');
      if (fallback) fallback.hidden = true;
      if (summary) box.insertBefore(summary, box.firstChild);
      box.insertBefore(list, fallback || null);
      var note = el('p', 'rv-note', 'Reviews from Google, copied automatically from our Google Business Profile with the reviewer name, stars, text and date as Google provides them. Showing our latest ' + items.length + ' review' + (items.length === 1 ? '' : 's') + ' that include written text; the rating and total count above are Google\u2019s and include every review. ');
      var more2 = el('a', '', 'Read all our reviews on Google');
      more2.href = 'https://maps.app.goo.gl/1qgTd54KX2YBqnc27'; more2.target = '_blank'; more2.rel = 'noopener';
      note.appendChild(more2);
      box.appendChild(note);
      box.setAttribute('data-loaded', 'true');
    })
    .catch(function () { /* keep the fallback card */ });
})();

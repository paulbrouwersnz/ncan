/* ===== link-name.js =====
   A readable name for a web address, from the address itself:
     https://athletics.org.nz/colgate-games/  ->  Colgate games (athletics.org.nz)
     https://.../Interclub-Event-Schedule.pdf ->  Interclub Event Schedule (PDF, ...)
   An address with no readable words (a number, a code) is named by its site.
   Words written before it come first: "Entry details: https://..." is a link
   called Entry details.

   For the calendar page (calendar.js). An event's description is plain text, in
   the .ics files too, where the whole address stays so every calendar app can
   open it; only the website shows a name in its place.

   Tests in tests/js/link-name.test.js. */
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) { module.exports = factory(); }
  else { root.NCANLinkName = factory(); }
}(typeof window !== 'undefined' ? window : this, function () {
  'use strict';

  // sites whose addresses are only codes: [host, path, name]
  var KNOWN = [
    [/^docs\.google\.com$/, /^\/forms\//, 'Google form'],
    [/^docs\.google\.com$/, /^\/document\//, 'Google document'],
    [/^docs\.google\.com$/, /^\/spreadsheets\//, 'Google spreadsheet'],
    [/^docs\.google\.com$/, /^\/presentation\//, 'Google slides'],
    [/^drive\.google\.com$/, /^\//, 'Google Drive'],
    [/^maps\.app\.goo\.gl$/, /^\//, 'Google Maps'],
    [/^(www\.)?google\.[a-z.]+$/, /^\/maps/, 'Google Maps'],
    [/^((www|m)\.)?youtube\.com$|^youtu\.be$/, /^\/playlist/, 'YouTube playlist'],
    [/^((www|m)\.)?youtube\.com$/, /^\/(watch|live|shorts)/, 'YouTube video'],
    [/^youtu\.be$/, /^\/./, 'YouTube video']
  ];
  var FILES = { pdf: 'PDF', doc: 'Word', docx: 'Word', xls: 'Excel', xlsx: 'Excel', csv: 'CSV' };
  var IMAGES = /^(png|jpe?g|gif|webp|svg)$/;
  var PLAIN = /^(html?|php|aspx?)$/;                   // a page: not worth saying
  var DULL = /^(home|index|default|edit|view|viewform|wp content)$/i;

  // "AC-2026-2027-Interclub-Schedule" -> "AC 2026-2027 Interclub Schedule"; '' when it isn't words
  function words(part) {
    var text = part.replace(/[-_+\s]+/g, ' ').trim();
    if (!/[a-z]{3}/i.test(text) || DULL.test(text)) { return ''; }
    var readable = text.split(' ').every(function (w) {
      return w.length <= 24 &&
        (/^[^0-9]*$/.test(w) ? !/[a-z][A-Z].*[a-z][A-Z]/.test(w)  // aBcDe: a code
          : /^(\d+|\d+[a-z]{1,4}|[a-z]\d+)$/i.test(w));           // 2027, 100km, v3, U16
    });
    if (!readable) { return ''; }
    text = text.replace(/\b(20\d\d) (20\d\d)\b/, '$1-$2')
      .replace(/\b(pre|post|non) (?=[a-z])/gi, '$1-')
      .replace(/\b(nz|ncan)\b/gi, function (w) { return w.toUpperCase(); });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  function name(address) {
    var url;
    try { url = new URL(address); } catch (e) { return address; }
    var host = url.hostname.replace(/^www\./, '');
    for (var i = 0; i < KNOWN.length; i++) {
      if (KNOWN[i][0].test(url.hostname) && KNOWN[i][1].test(url.pathname)) { return KNOWN[i][2]; }
    }
    var last = url.pathname.split('/').filter(Boolean).pop() || '';
    try { last = decodeURIComponent(last); } catch (e) { /* as it is */ }
    var m = /^(.+)\.([a-z0-9]{2,5})$/i.exec(last);
    var ext = m ? m[2].toLowerCase() : '';
    var kind = FILES[ext] || '';
    var image = IMAGES.test(ext);
    if (m && (kind || image || PLAIN.test(ext))) { last = m[1]; }
    if (/^downloadasset$/i.test(last)) { return 'Download (' + host + ')'; }
    var said = words(last);
    if (said) { return said + ' (' + (kind ? kind + ', ' : '') + host + ')'; }
    return kind || image ? (kind || 'Image') + ' (' + host + ')' : host;
  }

  // The words written for a link, after a line or sentence starts: "Entry details:
  // https://..." or with the address on the next line. {label, start}: the words, and
  // where they start in `before` (the text since the last link, or since the start of
  // the description if `first`); null when there are none. A time (12:30pm) can be in them.
  function own(before, first) {
    var m = /(^|\n|[.!?] )[ \t]*(?:[-*•] +)?([^\s:.!?](?:[^:\n.!?]|\d[:.](?=\d)){1,58}[^\s:.!?]):[ \t]*\n?[ \t]*$/.exec(String(before));
    if (!m || (!m[1] && !first)) { return null; }
    return { label: m[2], start: m[0].indexOf(m[2]) + m.index };
  }

  return { name: name, own: own };
}));

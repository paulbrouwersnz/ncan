// Tests for assets/js/link-name.js: readable names for the web addresses in
// calendar events (on the website only; the .ics files keep the address).
// Run with: node --test "tests/js/*.test.js"
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { name } = require('../../assets/js/link-name.js');

const names = (rows) => rows.forEach(([address, want]) => assert.equal(name(address), want, address));

test('a page or file is named by the words in its address, with its site', () => names([
  ['https://athletics.org.nz/colgate-games/', 'Colgate games (athletics.org.nz)'],
  ['https://athletics.org.nz/event/2027-nz-track-and-field-championships/', '2027 NZ track and field championships (athletics.org.nz)'],
  ['https://athleticscanterbury.org.nz/wp-content/uploads/2026/09/AC-2026-2027-Interclub-Event-Schedule-Pre-Christmas.pdf',
    'AC 2026-2027 Interclub Event Schedule Pre-Christmas (PDF, athleticscanterbury.org.nz)'],
  ['https://nzssaa.org.nz/static/nz-tf-2026/provisional-timetable-v3.pdf', 'Provisional timetable v3 (PDF, nzssaa.org.nz)'],
  ['https://www.athletic.net/TrackAndField/meet/680742/schedule', 'Schedule (athletic.net)'],
  ['https://nz.srichinmoyraces.org/100km-race', '100km race (nz.srichinmoyraces.org)'],
  ['https://example.org/entry%20form.html', 'Entry form (example.org)']
]));

test('an address with no readable words is named by its site', () => names([
  ['https://athleticscanterbury.anet.live/meets/80555', 'athleticscanterbury.anet.live'],
  ['https://nzssaa.org.nz/Information/nzrr2026', 'nzssaa.org.nz'],
  ['https://api.ncan.nz/r/WHqtRqBudaXHQyKd', 'api.ncan.nz'],
  ['https://porrittclassic.co.nz/home', 'porrittclassic.co.nz'],
  ['https://athletics.org.nz', 'athletics.org.nz'],
  ['https://athleticscanterbury.org.nz/wp-content/uploads/2026/09/38-724x1024.png', 'Image (athleticscanterbury.org.nz)'],
  ['https://www.sporty.co.nz/asset/downloadasset?id=859c2376', 'Download (sporty.co.nz)']
]));

test('Google and YouTube addresses say what they open', () => names([
  ['https://docs.google.com/forms/d/e/1FAIpQLSf/viewform', 'Google form'],
  ['https://docs.google.com/document/d/1VMxe4Ol/edit?usp=sharing', 'Google document'],
  ['https://maps.app.goo.gl/hSrSasMD7GFfqEMi9', 'Google Maps'],
  ['https://www.youtube.com/live/nRUOD2BjZFU', 'YouTube video'],
  ['https://youtu.be/playlist?list=PLdfKQa', 'YouTube playlist'],
  ['https://youtube.com.example.org/live/abc-video', 'Abc video (youtube.com.example.org)']   // not YouTube
]));

test('an address that can\'t be read is shown as it is', () => {
  assert.equal(name('https://'), 'https://');
  assert.equal(name('https://example.org/%E0%A4%A'), 'example.org');
});

const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../../assets/js/card-looks.js');

const at = (s) => new Date(s + 'T00:00:00Z');
const theme = (name, first, type) => L.suggestTheme({ name, first, type }).theme;

test('Easter and Show Day fall where they should', () => {
  assert.equal(L.easter(2026).toISOString().slice(0, 10), '2026-04-05');
  assert.equal(L.easter(2027).toISOString().slice(0, 10), '2027-03-28');
  assert.equal(L.showDay(2026).toISOString().slice(0, 10), '2026-11-13');
  assert.equal(L.showDay(2027).toISOString().slice(0, 10), '2027-11-12');
});

test('a date suggests the holiday it falls on', () => {
  assert.equal(L.occasion(at('2027-01-02')), 'new-year');
  assert.equal(L.occasion(at('2027-02-06')), 'waitangi');
  assert.equal(L.occasion(at('2026-04-04')), 'easter');             // Easter Saturday
  assert.equal(L.occasion(at('2026-04-25')), 'anzac');
  assert.equal(L.occasion(at('2026-05-30')), 'kings-birthday');     // the Saturday before the first Monday in June
  assert.equal(L.occasion(at('2026-07-04')), 'matariki');           // within a fortnight of 10 July 2026
  assert.equal(L.occasion(at('2026-08-01')), null);
  assert.equal(L.occasion(at('2026-10-31')), 'halloween');
  assert.equal(L.occasion(at('2026-11-05')), 'guy-fawkes');
  assert.equal(L.occasion(at('2026-11-12')), 'canterbury-anniversary');
  assert.equal(L.occasion(at('2026-11-15')), 'canterbury-anniversary');
  assert.equal(L.occasion(at('2026-11-16')), null);
  assert.equal(L.occasion(at('2026-12-19')), 'christmas');
  assert.equal(L.occasion(at('2026-12-27')), null);
});

test('meetings get the theme that suits them', () => {
  assert.equal(theme('AC Christmas Cracker Meet', '2025-12-29', 'Twilight'), 'christmas');
  assert.equal(theme('South Island Colgate Games', '2027-01-15', 'Colgate Games'), 'colgate');
  assert.equal(theme('AC Senior Interclub, Opening Day', '2026-10-17', 'Interclub'), 'spring');     // no Season opener theme: the season's
  assert.equal(theme('NCAN Club Championships', '2027-03-20', 'Championships'), 'singlet');      // the club's own meeting
  assert.equal(theme('International Track Meet', '2027-02-21', 'Championships'), 'champs');
  assert.equal(theme('NZ Track and Field Championships', '2027-03-11', 'Championships'), 'national');
  assert.equal(theme('South Island Secondary Schools Championships', '2026-03-14', 'School'), 'south-island');
  assert.equal(theme('Canterbury Children\'s Championships', '2027-03-06', 'Championships'), 'childrens');
  assert.equal(theme('AC Senior Championships', '2026-03-07', 'Championships'), 'champs');
  assert.equal(theme('Canterbury Children\'s Quadrathon', '2026-02-20', 'Quadrathon'), 'combined');
  assert.equal(theme('Athletics Otago Interclub & Masters Throws Pentathlon', '2026-03-01', 'Masters'), 'throws');
  assert.equal(theme('Kennett Cup Steeples', '2026-08-15', ''), 'steeplechase');
  assert.equal(theme('Canterbury Children\'s Relays and Steeplechase', '2026-02-27', 'Relays'), 'relays');
  assert.equal(theme('NZ Cross Country Championships', '2026-08-01', 'Cross country'), 'national');
  assert.equal(theme('Bottle Lake Hill Assault', '2026-05-09', 'Cross country'), 'autumn');     // no cross country theme: the season's
  assert.equal(theme('AC Twilight Meet 3', '2026-11-19', 'Twilight'), 'twilight');
  assert.equal(theme('NZ Masters Games, Dunedin 2026', '2026-02-07', 'Masters'), 'waitangi');   // the holiday wins
  assert.equal(theme('NZ Masters Games, Dunedin 2026', '2026-02-12', 'Masters'), 'summer');      // no Masters theme: the season's
  assert.equal(theme('AC Senior Interclub 3', '2026-10-24', 'Interclub'), 'spring');
  assert.equal(theme('Canterbury Children\'s Interclub', '2027-02-20', 'Interclub'), 'childrens');
  assert.equal(theme('Something', null, ''), 'club');
  assert.ok(L.suggestTheme({ name: 'AC Twilight Meet 3', first: '2026-11-19', type: 'Twilight' }).why.includes('Twilight'));
});

test('the suggestion picks a layout, font and count to go with the theme', () => {
  const s = L.suggest({ name: 'AC Twilight Meet 3', first: '2026-11-19', type: 'Twilight' }, { athletes: 9, pbs: 0, medals: 2 });
  assert.equal(s.layout, 'scoreboard');
  assert.equal(s.font, 'dots');
  assert.equal(s.feature, 'podiums');
  assert.equal(L.suggest({}, { athletes: 3 }).feature, 'athletes');
  assert.equal(L.suggest({}, { pbs: 4 }).layout, 'classic');
});

test('a saved look goes over the suggestion; unknown parts are the suggestion', () => {
  const m = { name: 'AC Twilight Meet 3', first: '2026-11-19', type: 'Twilight' };
  const r = L.resolve({ theme: 'anzac', layout: 'nope', accent: '#ABCDEF', headline: 'x'.repeat(40), photo: 'https://example.com/a.jpg' }, m, {});
  assert.equal(r.theme, 'anzac');
  assert.equal(r.layout, 'scoreboard');
  assert.equal(r.accent, '#abcdef');
  assert.equal(r.headline.length, L.HEADLINE_MAX);
  assert.equal(r.photo, '');
  assert.equal(r.suggested.theme, 'twilight');
  // saved: only what differs from the suggestion
  assert.deepEqual(L.toSave(Object.assign({}, r, { headline: '  Big  night ' }), m, {}),
                   { theme: 'anzac', accent: '#abcdef', headline: 'Big night' });
  assert.deepEqual(L.toSave(L.resolve({}, m, {}), m, {}), {});
});

test('accent colours that won\'t read are caught', () => {
  assert.ok(L.accentReads('#FFC629', '#0B3B2E'));
  assert.ok(!L.accentReads('#123F30', '#0B3B2E'));
  assert.equal(L.onColour('#FFD84D'), '#141414');
  assert.equal(L.onColour('#0B3B2E'), '#FFFFFF');
});

test('every theme in every layout keeps the crest, the title and ncan.nz', () => {
  const facts = { title: 'Canterbury Cross Country Championships', line: 'Saturday 4 July 2026 · Halswell Quarry', lane: '#62A84C',
                  course: 'cross-country', counts: [{ n: 24, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  const ids = new Set();
  L.THEMES.forEach((t) => {
    assert.ok(!ids.has(t.id), t.id);
    ids.add(t.id);
    assert.ok(L.GROUPS.includes(t.group), t.id);
    L.LAYOUTS.forEach((ly) => {
      L.STICKERS.slice(0, 3).forEach((st) => {
        const card = L.build(facts, L.resolve({ theme: t.id, layout: ly.id, sticker: st.id, pattern: 'confetti', font: 'condensed' }, {}, {}));
        const words = card.items.filter((i) => i.kind === 'text').map((i) => i.words).join(' | ');
        assert.ok(card.items.some((i) => i.kind === 'logo'), t.id + ' ' + ly.id);
        assert.ok(/ncan\.nz/.test(words), t.id + ' ' + ly.id);
        assert.ok(/Canterbury|CANTERBURY/.test(words), t.id + ' ' + ly.id);
        card.items.filter((i) => i.kind === 'text').forEach((i) => {
          assert.ok(i.colour, t.id + ' ' + ly.id + ' ' + i.words);
          assert.ok(i.x >= 0 && i.x <= 600 && i.y > 0 && i.y <= 315, t.id + ' ' + ly.id + ' ' + i.words + ' at ' + i.x + ',' + i.y);
        });
      });
    });
  });
  assert.ok(L.THEMES.length >= 30);
});

test('a photo goes under the theme\'s colour; the scoreboard has its own background', () => {
  const look = L.resolve({ theme: 'summer', photo: 'https://photos.ncan.nz/gallery/2024/a.jpg', focus: 30 }, {}, {});
  const items = L.build({ title: 'A', counts: [] }, look).items;
  const kinds = items.map((i) => i.kind);
  assert.ok(kinds.indexOf('photo') < kinds.indexOf('shade'));
  assert.deepEqual(items.find((i) => i.kind === 'photo'), { kind: 'photo', url: 'https://photos.ncan.nz/gallery/2024/a.jpg', x: 50, y: 30, zoom: 1 });
  // an uploaded photo, moved and zoomed
  const up = L.build({ title: 'A', counts: [] }, Object.assign(L.resolve({}, {}, {}), { photo: 'blob:x', focusX: 20, focus: 70, zoom: 1.8 }));
  assert.deepEqual(up.items.find((i) => i.kind === 'photo'), { kind: 'photo', url: 'blob:x', x: 20, y: 70, zoom: 1.8 });
  const board = L.build({ title: 'A', counts: [] }, L.resolve({ layout: 'scoreboard', photo: 'https://photos.ncan.nz/a.jpg' }, {}, {}));
  assert.ok(!board.items.some((i) => i.kind === 'photo'));
});

test('sticker names carry their style; the default style is left off', () => {
  assert.deepEqual(L.stickerOf('flame'), { id: 'flame', style: 'gradient' });
  assert.deepEqual(L.stickerOf('trophy-realistic'), { id: 'trophy', style: 'realistic' });
  assert.equal(L.stickerOf('banana'), null);
  assert.equal(L.stickerValue('flame', 'clipart'), 'flame-clipart');
  assert.equal(L.stickerValue('flame', 'gradient'), 'flame');
  assert.equal(L.stickerValue('none', 'clipart'), 'none');
  assert.equal(L.resolve({ sticker: 'star-translucent' }, {}, {}).sticker, 'star-translucent');
  assert.equal(L.resolve({ sticker: 'star-shiny' }, {}, {}).sticker, 'none');
});

test('a sticker never covers the words or the crest, in any layout', () => {
  const long = { title: 'Canterbury Childrens Interclub Programme 2', line: '28 November 2026 · Ngā Puna Wai, Christchurch',
                 lane: '#0072B5', course: 'track', counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  const short = Object.assign({}, long, { title: 'Twilight 2' });
  for (const facts of [long, short]) {
    for (const ly of L.LAYOUTS) {
      for (const st of L.STICKERS.filter((x) => x.id !== 'none')) {
        for (const font of ['bold', 'condensed']) {
          const style = L.STICKER_STYLES[(ly.id.length + st.id.length) % 4].id;
          const card = L.build(facts, L.resolve({ theme: ly.id.length % 2 ? 'colgate' : 'childrens', layout: ly.id, font, sticker: L.stickerValue(st.id, style) }, {}, {}));
          const s = card.sticker;
          assert.ok(s, ly.id + ' ' + st.id);
          assert.ok(card.items.some((i) => i.kind === 'svg' && i.svg.includes('rotate(-12)')), ly.id + ' ' + st.id);
          card.items.filter((i) => (i.kind === 'text' && !i.sticker) || i.kind === 'logo' || i.kind === 'badge').forEach((i) => {
            const b = i.kind === 'text' ? L.textBox(i) : { x: i.x, y: i.y, w: i.w, h: i.h };
            assert.ok(!L.hitsCircle(b, s.x, s.y, s.r), ly.id + ' ' + st.id + ' ' + font + ': covers "' + (i.words || 'the crest') + '"');
          });
        }
      }
    }
  }
});

test('out of the stadium: no PBs; kilometres, race wins and top 10s to feature, and its own stamps', () => {
  assert.deepEqual(L.featuresFor(true).map((f) => f.id), ['athletes', 'podiums', 'km', 'wins', 'top10']);
  assert.deepEqual(L.featuresFor(false).map((f) => f.id), ['pbs', 'athletes', 'podiums']);
  assert.deepEqual(L.featuresFor(false, 4).map((f) => f.id), ['pbs', 'athletes', 'podiums', 'teams']);   // a meeting with relay teams
  assert.ok(!L.stickersFor(true).some((s) => s.id === 'pb'));
  assert.ok(L.stickersFor(true).some((s) => s.id === 'finisher'));
  assert.ok(!L.stickersFor(false).some((s) => s.id === 'top10'));
  assert.equal(L.suggest({ name: 'NZ Cross Country Championships', type: 'Cross country' }, { out: true, km: 118, medals: 5 }).feature, 'km');
  const all = { athletes: { id: 'athletes', n: 24, words: 'Runners' }, km: { id: 'km', n: 118, words: 'Kilometres' },
                podiums: { id: 'podiums', n: 5, words: 'Podiums' }, wins: { id: 'wins', n: 3, words: 'Race wins' },
                top10: { id: 'top10', n: 9, words: 'Top 10s' } };
  const facts = { title: 'XC', counts: [all.athletes, all.km, all.podiums], all };
  const words = (look) => L.build(facts, L.resolve(look, {}, {})).items.filter((i) => i.kind === 'text').map((i) => i.words);
  assert.ok(words({ layout: 'big-number', feature: 'km' }).includes('KILOMETRES'));
  // a count that isn't one of the three takes the last one's place
  const w = words({ layout: 'classic', feature: 'wins' });
  assert.ok(w.includes('Race wins') && !w.includes('Podiums') && w.includes('Kilometres'));
  assert.ok(words({ layout: 'podium', feature: 'top10' }).includes('Top 10s'));
});

test('the Colgate Games theme shows the event logo, clear of the words', () => {
  const facts = { title: 'South Island Colgate Games Day One Results', line: 'Friday 15 January 2027', counts: [] };
  for (const ly of ['classic', 'big-number', 'poster', 'podium']) {
    const card = L.build(facts, L.resolve({ theme: 'colgate', layout: ly }, {}, {}));
    const b = card.items.find((i) => i.kind === 'badge');
    assert.equal(b && b.src, '/assets/img/colgate-games.png', ly);
    card.items.filter((i) => i.kind === 'text').forEach((i) => {
      assert.ok(!L.hitsCircle(L.textBox(i), b.x + b.w / 2, b.y + b.h / 2, b.w / 2), ly + ': covers "' + i.words + '"');
    });
  }
  // not on the layouts without the corner picture
  assert.ok(!L.build(facts, L.resolve({ theme: 'colgate', layout: 'race-bib' }, {}, {})).items.some((i) => i.kind === 'badge'));
});

test('the Children’s theme has no squares in the corner', () => {
  assert.equal(L.theme('childrens').art, '');
});

test('“with the track” falls back to the plain singlet in layouts with no track', () => {
  assert.equal(L.fitTheme({ theme: 'singlet-track', layout: 'poster' }).theme, 'singlet');
  assert.equal(L.fitTheme({ theme: 'singlet-track', layout: 'ticket' }).theme, 'singlet');
  assert.equal(L.fitTheme({ theme: 'singlet-track', layout: 'classic' }).theme, 'singlet-track');
  assert.equal(L.fitTheme({ theme: 'club', layout: 'poster' }).theme, 'club');
  const facts = { title: 'Childrens Interclub Programme 2', line: '28 November 2026 · Ngā Puna Wai, Christchurch',
    counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  const strip = (c) => c.items.some((i) => i.kind === 'strip');
  assert.ok(strip(L.build(facts, { theme: 'singlet-track', layout: 'classic' })));
  assert.ok(!strip(L.build(facts, { theme: 'singlet', layout: 'classic' })));
});

test('on the singlet poster, ncan.nz stays clear of the date and place', () => {
  const facts = { title: 'Childrens Interclub Programme 2', line: '28 November 2026 · Ngā Puna Wai, Christchurch',
    counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  const card = L.build(facts, { theme: 'singlet', layout: 'poster', font: 'condensed' });
  const texts = card.items.filter((i) => i.kind === 'text');
  const site = L.textBox(texts.find((i) => i.words === 'ncan.nz'));
  const line = L.textBox(texts.find((i) => i.words === facts.line));
  assert.ok(site.x >= line.x + line.w || site.y >= line.y + line.h, 'ncan.nz overlaps the line');
});

test('New Year draws its fireworks across the whole card, the same every time, but not over a photo', () => {
  const facts = { title: 'Meeting', counts: [{ n: 1, words: 'Athletes' }, { n: 2, words: 'PBs' }, { n: 3, words: 'Podiums' }] };
  const t = L.theme('new-year');
  assert.equal(t.art, '');
  const scene = t.scene();
  assert.equal(scene, t.scene());
  assert.ok(scene.indexOf('fw-sky') > 0 && scene.indexOf('fw-calm') > 0);
  const svgs = (look) => L.build(facts, look).items.filter((i) => i.kind === 'svg').map((i) => i.svg);
  assert.ok(svgs({ theme: 'new-year', layout: 'poster' }).indexOf(scene) >= 0);
  assert.ok(svgs({ theme: 'new-year', layout: 'ticket' }).indexOf(scene) >= 0);
  assert.equal(svgs({ theme: 'new-year', layout: 'poster', photo: 'https://photos.ncan.nz/x.jpg' }).indexOf(scene), -1);
  assert.equal(svgs({ theme: 'club', layout: 'poster' }).indexOf(scene), -1);
  // dimmed where the words sit over the right of it
  assert.equal(svgs({ theme: 'new-year', layout: 'big-number' }).filter((s) => /^<rect[^>]*opacity="0\.55"/.test(s)).length, 1);
  assert.equal(svgs({ theme: 'new-year', layout: 'classic' }).filter((s) => /^<rect[^>]*opacity="0\.55"/.test(s)).length, 0);
});

test('Guy Fawkes draws its own gold peony scene, not the New Year one', () => {
  const facts = { title: 'Meeting', counts: [{ n: 1, words: 'Athletes' }] };
  const t = L.theme('guy-fawkes');
  assert.equal(t.art, '');
  const scene = t.scene();
  assert.equal(scene, t.scene());
  assert.ok(scene.indexOf('pe-sky') > 0 && scene.indexOf('pe-calm') > 0);
  assert.notEqual(scene, L.theme('new-year').scene());
  const svgs = L.build(facts, { theme: 'guy-fawkes', layout: 'poster' }).items.filter((i) => i.kind === 'svg').map((i) => i.svg);
  assert.ok(svgs.indexOf(scene) >= 0);
});

test('Teddy stands on the sunny scene in Classic, Poster and Podium, with the words ending before him', () => {
  const facts = { title: 'Canterbury Childrens Interclub Programme 2', line: '28 November 2026 · Ngā Puna Wai, Christchurch',
                  counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  const t = L.theme('teddy');
  assert.equal(t.group, 'Special events');
  assert.ok(t.light && t.scene().indexOf('ts-sky') > 0);
  Object.keys(L.TEDDY_AT).forEach((layout) => {
    const card = L.build(facts, { theme: 'teddy', layout, font: 'bold' });
    const bear = card.items.filter((i) => i.block);
    assert.equal(bear.length, 1, layout);
    assert.ok(bear[0].svg.indexOf('NORTH') > 0 && bear[0].svg.indexOf('td-vest') > 0, layout);
    card.items.filter((i) => i.kind === 'text' && (!i.align || i.align === 'left')).forEach((i) => {
      const b = L.textBox(i);
      const overlaps = b.y < bear[0].y + bear[0].h && b.y + b.h > bear[0].y;
      if (overlaps && !i.rotate) { assert.ok(b.x + b.w <= bear[0].x, layout + ': ' + i.words); }
    });
  });
  ['big-number', 'race-bib', 'ticket', 'scoreboard'].forEach((layout) => {
    assert.equal(L.build(facts, { theme: 'teddy', layout }).items.filter((i) => i.block).length, 0, layout);
  });
  // a sticker keeps clear of him
  const card = L.build(facts, { theme: 'teddy', layout: 'classic', sticker: 'pb' });
  const bear = card.items.find((i) => i.block), s = card.sticker;
  assert.ok(!L.hitsCircle({ x: bear.x, y: bear.y, w: bear.w, h: bear.h }, s.x, s.y, s.r));
});

test('the Teddy sticker: drawn in any theme, but not where the full-size Teddy stands', () => {
  const facts = { title: 'Canterbury Childrens Interclub Programme 2', line: '28 November 2026 · Ngā Puna Wai, Christchurch',
                  lane: '#0072B5', course: 'track', counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  assert.ok(L.STICKERS.some((s) => s.id === 'teddy'));
  assert.ok(L.stickersFor(true).some((s) => s.id === 'teddy') && L.stickersFor(false).some((s) => s.id === 'teddy'));
  for (const ly of L.LAYOUTS) {
    for (const theme of ['childrens', 'teddy']) {
      const chosen = L.resolve({ theme, layout: ly.id, sticker: 'teddy' }, {}, {});
      const card = L.build(facts, chosen);
      const shows = theme === 'teddy' && !!L.TEDDY_AT[ly.id];
      assert.equal(L.teddyShows({ theme, layout: ly.id }), shows, ly.id + ' ' + theme);
      assert.equal(!!card.sticker, !shows, ly.id + ' ' + theme);
      assert.equal(card.items.some((i) => i.kind === 'svg' && i.svg.includes('tk-sky')), !shows, ly.id + ' ' + theme);
      const fitted = L.fitTheme(Object.assign({}, chosen));
      assert.equal(fitted.sticker, shows ? 'none' : 'teddy', ly.id + ' ' + theme);
    }
  }
});

test('Spring comes as Daffodils and Blossoms, each its own scene across the card, and spring meetings suggest the daffodils', () => {
  const facts = { title: 'Meeting', counts: [{ n: 1, words: 'Athletes' }] };
  const daff = L.theme('spring'), blos = L.theme('spring-blossom');
  assert.equal(daff.name, 'Spring (Daffodils)');
  assert.equal(blos.name, 'Spring (Blossoms)');
  assert.equal(daff.art, '');
  assert.equal(blos.art, '');
  const d = daff.scene(), b = blos.scene();
  assert.equal(d, daff.scene());
  assert.ok(d.indexOf('sd-ground') > 0 && d.indexOf('sd-calm') > 0 && !/NaN|undefined/.test(d));
  assert.ok(b.indexOf('sk-calm') > 0 && !/NaN|undefined/.test(b));
  assert.notEqual(d, b);
  const svgs = (look) => L.build(facts, look).items.filter((i) => i.kind === 'svg').map((i) => i.svg);
  assert.ok(svgs({ theme: 'spring', layout: 'classic' }).indexOf(d) >= 0);
  assert.ok(svgs({ theme: 'spring-blossom', layout: 'poster' }).indexOf(b) >= 0);
  assert.equal(svgs({ theme: 'spring-blossom', layout: 'poster', photo: 'https://photos.ncan.nz/x.jpg' }).indexOf(b), -1);
});

test('Christmas comes in red and green: the same tree, each on its own sky', () => {
  const red = L.THEMES.find((t) => t.id === 'christmas'), green = L.THEMES.find((t) => t.id === 'christmas-green');
  assert.equal(red.name, 'Christmas (Red)');
  assert.equal(green.name, 'Christmas (Green)');
  assert.equal(green.group, red.group);
  const r = red.scene(), g = green.scene();
  assert.ok(r.includes('#B4231B') && !r.includes('#1E7A3C'));
  assert.ok(g.includes('#1E7A3C') && !g.includes('#B4231B'));
  // their ids differ, so both can sit on one page; the sparks are the same
  assert.ok(r.includes('id="xm-sky"') && g.includes('id="xg-sky"') && !g.includes('xm-'));
  assert.equal(r.replace(/xm-/g, '').replace(/#[0-9A-F]{6}/g, '').length, g.replace(/xg-/g, '').replace(/#[0-9A-F]{6}/g, '').length);
  // a December meeting still suggests the red one
  assert.equal(theme('AC Christmas Cracker Meet', '2025-12-29', 'Twilight'), 'christmas');
});

test('Christmas comes in gold too: a green tree on a gold sky, with dark words', () => {
  const gold = L.THEMES.find((t) => t.id === 'christmas-gold');
  assert.equal(gold.name, 'Christmas (Gold)');
  assert.ok(gold.light);
  const g = gold.scene();
  assert.ok(g.includes('id="xo-sky"') && g.includes('#FBE7A6') && g.includes('#0B4F26'));
  assert.ok(!g.includes('#FFF4D6'));                  // none of the red and green trees' gold light
  assert.ok(L.THEMES.find((t) => t.id === 'christmas').scene().includes('#FFF4D6'));
});

test('Halloween is a haunted castle night across the whole card', () => {
  const h = L.THEMES.find((t) => t.id === 'halloween');
  assert.equal(h.art, '');
  assert.ok(h.scene().includes('id="hw-sky"') && h.scene().includes('id="hw-calm"'));
  assert.equal(h.scene(), h.scene());                 // seeded: the same night every time
});

test('Autumn (Leaves) is a sunlit forest floor across the whole card', () => {
  const a = L.THEMES.find((t) => t.id === 'autumn');
  assert.equal(a.name, 'Autumn (Leaves)');
  assert.equal(a.art, '');
  assert.ok(a.scene().includes('id="au-leaf"') && a.scene().includes('id="au-calm"'));
  assert.equal(a.scene(), a.scene());                 // seeded: the same forest every time
});

test('words never run over a corner picture', () => {
  const facts = { title: 'Canterbury Track & Field Championships', date: '28 November 2026', place: 'Ngā Puna Wai, Christchurch',
    counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] };
  L.THEMES.filter((t) => t.art && t.artBox !== false).forEach((t) => {
    ['classic', 'big-number', 'poster', 'podium'].forEach((layout) => {
      const card = L.build(facts, L.resolve({ theme: t.id, layout }, {}, {}));
      const b = t.artBox || [252, 0, 324, 60], K = 600 / 330, x0 = b[0] * K, y1 = b[3] * K;
      card.items.filter((i) => i.kind === 'text' && !i.onBand && (!i.align || i.align === 'left') && i.x <= x0 - 120).forEach((i) => {
        const box = L.textBox(i);
        if (box.y >= y1 || box.y + box.h <= b[1] * K) { return; }
        assert.ok(box.x + box.w <= x0 - 8 || box.x >= x0, `${t.id} ${layout}: "${i.words}" runs into the picture`);
      });
    });
  });
});

test('Summer is the pohutukawa, with nothing of the tree in the sand', () => {
  const s = L.THEMES.find((t) => t.id === 'summer');
  assert.equal(s.name, 'Summer');
  assert.ok(!L.THEMES.some((t) => t.id === 'summer-beach'));
  assert.ok(s.scene().includes('id="sp-sky"') && !/NaN|undefined/.test(s.scene()));
  assert.equal(L.season(at('2027-01-10')), 'summer');
  // every leaf, flower and branch point of the tree stays above y 470 (the sand starts at 526)
  const scene = s.scene(), tree = scene.slice(scene.indexOf('<g id="sp-tree">'), scene.indexOf('url(#sp-calm)"/></g>'));
  const ys = [...tree.matchAll(/[MLQ ](-?[\d.]+) (-?[\d.]+)/g)].map((m) => +m[2]);
  assert.ok(ys.length > 1000);
  assert.ok(Math.max(...ys) <= 470, 'lowest point ' + Math.max(...ys));
});

test('Matariki and Easter are full-card scenes', () => {
  // Matariki: the sky is the scene, and the nine stars are the corner picture, so words keep clear of them
  const mt = L.THEMES.find((x) => x.id === 'matariki');
  assert.equal((mt.art.match(/url\(#mtc-core\)/g) || []).length, 9);
  assert.ok(mt.scene().includes('id="mt-sky"') && !mt.scene().includes('mt-core'));
  for (const [id, mark] of [['easter', 'ea-clip']]) {
    const t = L.THEMES.find((x) => x.id === id);
    assert.equal(t.art, '', id);
    assert.ok(typeof t.scene() === 'string' && t.scene().includes('id="' + mark + '"'), id);
    assert.equal(t.scene(), t.scene(), id);
  }
  assert.equal(typeof L.MATARIKI, 'object');                // the holiday dates, not the scene
});

test('Easter: the eggs fit each layout and never sit under words', () => {
  const easter = L.THEMES.find((t) => t.id === 'easter');
  // where the eggs are, on the 600 x 315 card: the bottom 35 where the strip would be, or the poster's nest
  const eggs = { classic: [0, 280, 600, 315], 'big-number': [0, 280, 600, 315], podium: [0, 280, 600, 315], poster: [400, 233, 600, 264] };
  assert.ok(easter.scene('ticket').indexOf('ea-clip') > 0 && easter.scene('ticket').indexOf('<g transform="translate') < 0);   // background only
  for (const [layout, A] of Object.entries(eggs)) {
    for (const title of ['AC Twilight', 'Colgate Games South Island Regional Qualifier Meet and Relays Day']) {
      const card = L.build({ title, line: 'Saturday 4 July 2026 · Halswell Quarry Park, Christchurch', course: 'track',
                             counts: [{ n: 19, words: 'Athletes' }, { n: 15, words: 'PBs' }, { n: 11, words: 'Podiums' }] },
                           L.resolve({ theme: 'easter', layout }, {}, {}));
      assert.ok(!card.items.some((i) => i.kind === 'strip'), layout);
      card.items.filter((i) => (i.kind === 'text' && !i.rotate) || i.kind === 'logo' || (i.kind === 'rect' && i.w < 600)).forEach((i) => {
        const b = i.kind === 'text' ? L.textBox(i) : i;
        assert.ok(b.x >= A[2] || b.x + b.w <= A[0] || b.y >= A[3] || b.y + b.h <= A[1], `${layout}: ${i.kind} ${i.words || ''} over the eggs`);
      });
    }
  }
});

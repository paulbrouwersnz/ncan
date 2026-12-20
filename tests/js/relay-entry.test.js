// Tests for "Type in a relay team" on the hand-entered results page (relay-entry.js).
const test = require('node:test');
const assert = require('node:assert');
const R = require('../../assets/js/relay-entry.js');

const trackTeam = { track: true, event: '4x100m Relay', name: 'NCAN A', gender: 'girls', grade: '9',
                    time: '58.20', place: '2', of: '6' };

test('a track team is four rows with the team time as each result', () => {
  const got = R.rowsFor(trackTeam, [{ athlete: 'Amy Lee' }, { athlete: 'Ruby Tait' }, { athlete: '' }, { athlete: 'Zoe Hall' }]);
  assert.deepStrictEqual(got.problems, []);
  assert.deepStrictEqual(got.rows.map(r => [r[0], r[1], r[2], r[7], r[8]]), [
    ['Amy Lee', '4x100m Relay', '58.20', 1, 4],
    ['Ruby Tait', '4x100m Relay', '58.20', 2, 4],
    ['Zoe Hall', '4x100m Relay', '58.20', 4, 4],   // the blank runner is skipped; Zoe keeps leg 4
  ]);
  assert.strictEqual(got.rows[0][10], 'NCAN A');
});

test('off the track each row is the leg distance and the runner split', () => {
  const got = R.rowsFor({ track: false, distance: '2000m', name: 'NCAN B', time: '31:47', place: '3' },
                        [{ athlete: 'Kai Ross', split: '7:42' }, { athlete: 'Liam Parker', split: '8:01' }]);
  assert.deepStrictEqual(got.rows[1].slice(0, 3), ['Liam Parker', '2000m', '8:01']);
  assert.strictEqual(got.rows[1][9], '31:47');
  assert.strictEqual(got.rows[1][8], 2);
});

test('missing details are named and give no rows', () => {
  const got = R.rowsFor({ track: true, event: '4x100m', time: '' }, [{ athlete: '' }]);
  assert.strictEqual(got.rows.length, 0);
  assert.strictEqual(got.problems.length, 3);
  const split = R.rowsFor({ track: false, distance: '2000m', time: '31:47' }, [{ athlete: 'Kai Ross', split: '' }]);
  assert.match(split.problems[0], /Kai Ross/);
});

test('an empty box gets a header first', () => {
  const rows = R.rowsFor(trackTeam, [{ athlete: 'Lee, Amy' }]).rows;
  const out = R.addTo('', rows);
  const lines = out.text.trim().split('\n');
  assert.strictEqual(lines[0], 'athlete,event,result,gender,grade,place,of,leg,legs,team time,team name');
  assert.ok(lines[1].startsWith('"Lee, Amy",4x100m Relay,58.20,girls,9,2,6,1,1,58.20,NCAN A'));
});

test('rows already in the box keep their own columns', () => {
  const rows = R.rowsFor(trackTeam, [{ athlete: 'Amy Lee' }]).rows;
  const head = 'athlete\tresult\tevent\tgender\tgrade\tplace\tof\tleg\tlegs\tteam mark\tteam name\tsource';
  const out = R.addTo(head + '\nTom\t12.1\t100m\tboys\t9\t1\t5\t\t\t\t\thttps://x\n', rows);
  const last = out.text.replace(/\n$/, '').split('\n').pop().split('\t');
  assert.deepStrictEqual(last, ['Amy Lee', '58.20', '4x100m Relay', 'girls', '9', '2', '6', '1', '1', '58.20', 'NCAN A', '']);
  const short = R.addTo('athlete,event,result\nTom,100m,12.1\n', rows);
  assert.match(short.problem, /gender, grade, place, of, leg, legs, team time, team name columns/);
});

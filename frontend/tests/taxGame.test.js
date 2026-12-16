import test from 'node:test';
import assert from 'node:assert/strict';
import { dailyRounds, scoreGuess, scoreForm } from '../src/utils/taxGame.js';
import { estimateJdgMonth } from '../src/utils/jdgEstimate.js';

test('daily rounds are the same for a date and differ between dates', () => {
  assert.deepEqual(dailyRounds('2026-12-16'), dailyRounds('2026-12-16'));
  assert.notDeepEqual(dailyRounds('2026-12-16'), dailyRounds('2026-12-17'));
});

test('every round over a year is well formed and matches the tax engine', () => {
  for (let d = 0; d < 365; d++) {
    const ymd = new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);
    const rounds = dailyRounds(ymd);
    assert.deepEqual(rounds.map((r) => r.type), ['guess', 'form', 'guess', 'form', 'guess']);
    for (const r of rounds) {
      assert.ok(r.revenue >= 6000 && r.revenue <= 40000 && r.costs < r.revenue, ymd);
      if (r.type === 'guess') {
        const e = estimateJdgMonth({ revenue: r.revenue, costs: r.costs, scheme: r.scheme, rate: r.rate, zusMode: r.zusMode });
        assert.equal(r.answer, Math.round(e.net));
        assert.ok(r.answer > 0 && r.answer < r.revenue, ymd);
      } else {
        assert.ok(r.nets[r.order[0]] - r.nets[r.order[1]] >= 150, `${ymd}: near-tie`);
        assert.ok(r.nets[r.order[1]] >= r.nets[r.order[2]]);
        const ry = estimateJdgMonth({ revenue: r.revenue, costs: 0, scheme: 'ryczalt', rate: r.rate, zusMode: 'standard' });
        assert.equal(r.nets.ryczalt, Math.max(0, Math.round(ry.net - r.costs)), `${ymd}: ryczałt must pay its costs`);
      }
    }
  }
});

test('scoring: exact guess 100, 10% of invoice off 50, 20% off 0; best form 100, second 40, worst 0', () => {
  const g = { revenue: 10000, answer: 7000 };
  assert.equal(scoreGuess(g, 7000), 100);
  assert.equal(scoreGuess(g, 8000), 50);
  assert.equal(scoreGuess(g, 5000), 0);
  assert.equal(scoreGuess(g, 0), 0);
  const f = { order: ['scale', 'ryczalt', 'flat'] };
  assert.deepEqual(['scale', 'ryczalt', 'flat', 'x'].map((x) => scoreForm(f, x)), [100, 40, 0, 0]);
});

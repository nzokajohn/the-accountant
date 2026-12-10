import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatChapterTime, findChapterForTab } from '../src/utils/helpVideo.js';

test('chapter time formatting', () => {
  assert.equal(formatChapterTime(0), '0:00');
  assert.equal(formatChapterTime(65.9), '1:05');
  assert.equal(formatChapterTime(301), '5:01');
});

test('chapter lookup by current tab', () => {
  const chapters = [{ start: 0, tabs: ['dashboard'] }, { start: 40, tabs: ['invoice', 'partners'] }];
  assert.equal(findChapterForTab(chapters, 'partners').start, 40);
  assert.equal(findChapterForTab(chapters, 'settings'), null);
  assert.equal(findChapterForTab(undefined, 'x'), null);
});

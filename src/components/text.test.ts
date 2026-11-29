import test from 'node:test';
import assert from 'node:assert/strict';
import { bowlNote, loafText } from './text.ts';

test('loaf counts read as one loaf or several loaves', () => {
  assert.equal(loafText(1), '1 loaf');
  assert.equal(loafText(2), '2 loaves');
  assert.equal(loafText(3), '3 loaves');
});

test('the mix note says how this batch splits into mixes, and that the setting is shared (decision 41)', () => {
  assert.equal(bowlNote(1, 1), 'The loaf in one mix. Applies to every recipe.');
  assert.equal(bowlNote(2, 1), 'Both loaves in one mix. Applies to every recipe.');
  assert.equal(bowlNote(3, 1), 'All 3 loaves in one mix. Applies to every recipe.');
  assert.equal(bowlNote(4, 2), '4 loaves means 2 mixes of 2 loaves each, in separate bowls. Applies to every recipe.');
  assert.equal(bowlNote(3, 3), '3 loaves means 3 mixes of 1 loaf each, in separate bowls. Applies to every recipe.');
  assert.equal(bowlNote(3, 2), '3 loaves means 2 equal mixes, in separate bowls. Applies to every recipe.');
});

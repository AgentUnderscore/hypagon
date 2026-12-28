import test from 'node:test';
import assert from 'node:assert/strict';

import { validateAnswers } from './decision-guard.ts';

const COMPONENTS = [
  { id: 1, actions: ['click'], name: 'Go' },
  {
    id: 3,
    actions: ['type', 'select', 'click'],
    name: 'Cabin',
    options: [
      { index: 1, value: 'eco', label: 'Economy' },
      { index: 2, value: 'biz', label: 'Business' },
      { index: 3, value: 'first', label: 'First', disabled: true },
    ],
  },
];

const check = (answers: Record<string, any>) => validateAnswers(answers, { threshold: 0, components: COMPONENTS });

test('the default guard accepts the newer operations and a valid select option', () => {
  assert.equal(check({ operation: { choice: 'select' }, select_target: { choice: '3:2' } }).ok, true);
  assert.equal(check({ operation: { choice: 'scroll_down' } }).ok, true);
  assert.equal(check({ operation: { choice: 'wait' } }).ok, true);
  assert.equal(check({ operation: { choice: 'click' }, click_target: { choice: '1' } }).ok, true);
});

test('the guard rejects malformed, unknown and disabled select options', () => {
  const malformed = check({ operation: { choice: 'select' }, select_target: { choice: '3' } });
  assert.equal(malformed.ok, false);
  assert.match(malformed.rejections[0]?.reason || '', /must be id:optionIndex/);

  const missing = check({ operation: { choice: 'select' }, select_target: { choice: '3:9' } });
  assert.equal(missing.ok, false);
  assert.match(missing.rejections[0]?.reason || '', /not offered/);

  const disabled = check({ operation: { choice: 'select' }, select_target: { choice: '3:3' } });
  assert.equal(disabled.ok, false);
  assert.match(disabled.rejections[0]?.reason || '', /disabled/);
});

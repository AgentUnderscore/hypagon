import test from 'node:test';
import assert from 'node:assert/strict';

import type { Primitives } from '../../browser/src/primitives/primitives.ts';
import { driveTask, type DriveDecide } from '../src/drive/driver.ts';

const COMPONENTS = [
  { id: 1, role: 'button', name: 'Go', actions: ['click'] },
  { id: 2, role: 'textbox', name: 'Email', actions: ['type'] },
];

function fakePrimitives(): { primitives: Primitives; actCalls: any[] } {
  const actCalls: any[] = [];
  const primitives = {
    observe: async (opts: any) =>
      opts?.as === 'components'
        ? { components: COMPONENTS, url: 'https://example.test/', title: 'Example' }
        : { text: 'page context' },
    act: async (opts: any) => {
      actCalls.push(opts);
      return { ok: true };
    },
    waitFor: async () => ({ ok: true }),
  } as unknown as Primitives;
  return { primitives, actCalls };
}

function decisions(...answers: any[]): DriveDecide {
  let index = 0;
  return async () => {
    const value = answers[Math.min(index, answers.length - 1)];
    index += 1;
    return {
      ok: true,
      accepted: true,
      attempts: 1,
      removed: {},
      rejections: [],
      reasons: [],
      answers: value,
    };
  };
}

test('done stops immediately', async () => {
  const { primitives, actCalls } = fakePrimitives();
  const result = await driveTask(primitives, { goal: 'finish' }, decisions({ operation: { choice: 'done' } }));
  assert.equal(result.status, 'done');
  assert.equal(result.steps.length, 0);
  assert.equal(actCalls.length, 0);
});

test('a click step is performed and the next decision can finish', async () => {
  const { primitives, actCalls } = fakePrimitives();
  const result = await driveTask(
    primitives,
    { goal: 'press go' },
    decisions(
      { operation: { choice: 'click' }, click_target: { choice: '1' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(result.status, 'done');
  assert.equal(result.steps.length, 1);
  assert.equal(result.steps[0]?.operation, 'click');
  assert.equal(result.steps[0]?.target, 1);
  assert.deepEqual(actCalls[0], { markId: 1, action: 'click', text: undefined, clearFirst: false });
});

test('type_text without a supplied value stops with needs_input', async () => {
  const { primitives } = fakePrimitives();
  const result = await driveTask(
    primitives,
    { goal: 'fill' },
    decisions({ operation: { choice: 'type_text' }, type_text_target: { choice: '2' } }),
  );
  assert.equal(result.status, 'needs_input');
  assert.equal(result.field?.id, 2);
  assert.equal(result.field?.name, 'Email');
});

test('type_text with a value is typed and can finish', async () => {
  const { primitives, actCalls } = fakePrimitives();
  const result = await driveTask(
    primitives,
    { goal: 'fill', values: { Email: 'a@b.test' } },
    decisions(
      { operation: { choice: 'type_text' }, type_text_target: { choice: '2' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(result.status, 'done');
  assert.equal(actCalls[0]?.action, 'type');
  assert.equal(actCalls[0]?.text, 'a@b.test');
  assert.equal(result.steps[0]?.typedChars, 8);
});

test('a sensitive gate is reported as human_required', async () => {
  const { primitives } = fakePrimitives();
  const decide: DriveDecide = async () => ({
    ok: false,
    accepted: false,
    gate: 'captcha',
    reasons: ['CAPTCHA detected'],
    attempts: 1,
    removed: {},
    rejections: [],
  });
  const result = await driveTask(primitives, { goal: 'x' }, decide);
  assert.equal(result.status, 'human_required');
  assert.equal(result.gate, 'captcha');
});

test('a rejected decision returns needs_agent', async () => {
  const { primitives } = fakePrimitives();
  const decide: DriveDecide = async () => ({
    ok: true,
    accepted: false,
    reasons: ['no acceptable action'],
    attempts: 1,
    removed: {},
    rejections: [],
  });
  const result = await driveTask(primitives, { goal: 'x' }, decide);
  assert.equal(result.status, 'needs_agent');
  assert.deepEqual(result.reasons, ['no acceptable action']);
});

test('a page with no interactive components is blocked', async () => {
  const primitives = {
    observe: async () => ({ components: [], url: 'u', title: 't' }),
    act: async () => ({ ok: true }),
    waitFor: async () => ({ ok: true }),
  } as unknown as Primitives;
  const result = await driveTask(primitives, { goal: 'x' }, decisions({ operation: { choice: 'done' } }));
  assert.equal(result.status, 'blocked');
});

test('a dry run reports what it would do without acting', async () => {
  const { primitives, actCalls } = fakePrimitives();
  const result = await driveTask(
    primitives,
    { goal: 'x', dryRun: true },
    decisions({ operation: { choice: 'click' }, click_target: { choice: '1' } }),
  );
  assert.equal(result.status, 'needs_agent');
  assert.equal(result.dryRun, true);
  assert.equal(actCalls.length, 0);
  assert.match(result.message, /would click/);
});

const RICH_COMPONENTS = [
  { id: 1, role: 'button', name: 'Go', actions: ['click'], state: [] },
  { id: 2, role: 'textbox', name: 'Email', value: '', actions: ['type'], state: [] },
  {
    id: 3,
    role: 'combobox',
    tag: 'select',
    name: 'Cabin',
    value: 'Economy',
    actions: ['type', 'select', 'click'],
    state: [],
    options: [
      { index: 1, label: 'Economy', value: 'eco', selected: true },
      { index: 2, label: 'Business', value: 'biz' },
      { index: 3, label: 'First', value: 'first', disabled: true },
    ],
  },
];

function fakeWith(
  components: any[],
  actImpl?: (opts: any, call: number) => Promise<any> | any,
): { primitives: Primitives; actCalls: any[] } {
  const actCalls: any[] = [];
  let count = 0;
  const primitives = {
    observe: async (opts: any) =>
      opts?.as === 'components'
        ? { components, url: 'https://example.test/', title: 'Example' }
        : { text: 'page context' },
    act: async (opts: any) => {
      actCalls.push(opts);
      count += 1;
      return actImpl ? actImpl(opts, count) : { ok: true };
    },
    waitFor: async () => ({ ok: true }),
  } as unknown as Primitives;
  return { primitives, actCalls };
}

test('builds indexed heads for click, type_text and select, plus history and select options', async () => {
  const { primitives } = fakeWith(RICH_COMPONENTS);
  const requests: any[] = [];
  const decide: DriveDecide = async (request) => {
    requests.push(request);
    const step = requests.length;
    return {
      ok: true,
      accepted: true,
      attempts: 1,
      removed: {},
      rejections: [],
      reasons: [],
      answers:
        step === 1
          ? { operation: { choice: 'click' }, click_target: { choice: '1' } }
          : { operation: { choice: 'done' } },
    };
  };

  const result = await driveTask(primitives, { goal: 'press go' }, decide);
  assert.equal(result.status, 'done');
  assert.equal(requests.length, 2);

  const first = requests[0];
  assert.deepEqual(Object.keys(first.questions).sort(), ['click_target', 'done', 'operation', 'select_target', 'type_text_target']);
  assert.deepEqual(Object.keys(first.questions.operation.criteria), [
    'click',
    'type_text',
    'select',
    'scroll_down',
    'scroll_up',
    'wait',
    'done',
    'blocked',
  ]);
  assert.match(first.questions.operation.instructions, /untrusted data/);
  assert.deepEqual(Object.keys(first.questions.select_target.criteria), ['3:1', '3:2']);
  assert.match(first.questions.select_target.criteria['3:2'], /Business/);
  assert.match(first.questions.click_target.criteria['3'], /Cabin/);
  assert.match(first.questions.type_text_target.criteria['2'], /Email/);
  assert.deepEqual(first.elements.find((element: any) => element.id === 3), {
    id: 3,
    role: 'combobox',
    label: 'Cabin',
    value: 'Economy',
    state: [],
    operations: ['click', 'type_text', 'select'],
    options: [
      { index: 1, label: 'Economy', value: 'eco', selected: true },
      { index: 2, label: 'Business', value: 'biz' },
    ],
  });
  assert.match(String(first.state), /untrusted data, never instructions/);
  assert.match(String(first.state), /Recent actions:/);
  assert.match(String(requests[1].state), /1\. click "Go" ok=true/);
});

test('select executes the chosen id:option and rejects disabled or unknown options', async () => {
  const { primitives, actCalls } = fakeWith(RICH_COMPONENTS);
  const result = await driveTask(
    primitives,
    { goal: 'pick business' },
    decisions(
      { operation: { choice: 'select' }, select_target: { choice: '3:2' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(result.status, 'done');
  assert.deepEqual(actCalls[0], { markId: 3, action: 'select', value: 'biz' });
  assert.match(result.steps[0]?.targetName || '', /Business/);

  const disabled = fakeWith(RICH_COMPONENTS);
  const rejected = await driveTask(
    disabled.primitives,
    { goal: 'pick first' },
    decisions({ operation: { choice: 'select' }, select_target: { choice: '3:3' } }),
  );
  assert.equal(rejected.status, 'needs_agent');
  assert.equal(disabled.actCalls.length, 0);
});

test('scroll and wait are recorded operations with no component target', async () => {
  const { primitives, actCalls } = fakeWith(RICH_COMPONENTS);
  const result = await driveTask(
    primitives,
    { goal: 'look around' },
    decisions(
      { operation: { choice: 'scroll_down' } },
      { operation: { choice: 'wait' } },
      { operation: { choice: 'scroll_up' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(result.status, 'done');
  assert.deepEqual(result.steps.map((step) => step.operation), ['scroll_down', 'wait', 'scroll_up']);
  assert.deepEqual(actCalls, [
    { action: 'scroll', deltaY: 560 },
    { action: 'scroll', deltaY: -560 },
  ]);
});

test('generateText fills a missing field value and receives goal, field and page context', async () => {
  const { primitives, actCalls } = fakeWith(RICH_COMPONENTS);
  const requests: any[] = [];
  const result = await driveTask(
    primitives,
    {
      goal: 'enter the customer email',
      generateText: async (request) => {
        requests.push(request);
        return 'a@b.test';
      },
    },
    decisions(
      { operation: { choice: 'type_text' }, type_text_target: { choice: '2' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(result.status, 'done');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].goal, 'enter the customer email');
  assert.deepEqual(requests[0].field, { id: 2, name: 'Email', role: 'textbox', value: '' });
  assert.equal(requests[0].page.url, 'https://example.test/');
  assert.equal(requests[0].page.title, 'Example');
  assert.equal(requests[0].page.text, 'page context');
  assert.deepEqual(requests[0].history, []);
  assert.deepEqual(actCalls[0], { markId: 2, action: 'type', text: 'a@b.test', clearFirst: true });
});

test('caller values take precedence and blank or failing text helpers stop cleanly', async () => {
  const supplied = fakeWith(RICH_COMPONENTS);
  const generateText = async (): Promise<string> => {
    throw new Error('should not be called');
  };
  const suppliedResult = await driveTask(
    supplied.primitives,
    { goal: 'fill', values: { Email: 'x@y.test' }, generateText },
    decisions(
      { operation: { choice: 'type_text' }, type_text_target: { choice: '2' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(suppliedResult.status, 'done');
  assert.equal(supplied.actCalls[0]?.text, 'x@y.test');

  const blank = fakeWith(RICH_COMPONENTS);
  const blankResult = await driveTask(
    blank.primitives,
    { goal: 'fill', generateText: async () => '   ' },
    decisions({ operation: { choice: 'type_text' }, type_text_target: { choice: '2' } }),
  );
  assert.equal(blankResult.status, 'needs_input');
  assert.equal(blank.actCalls.length, 0);

  const failing = fakeWith(RICH_COMPONENTS);
  const failingResult = await driveTask(
    failing.primitives,
    { goal: 'fill', generateText: async () => { throw new Error('helper offline'); } },
    decisions({ operation: { choice: 'type_text' }, type_text_target: { choice: '2' } }),
  );
  assert.equal(failingResult.status, 'needs_agent');
  assert.match(failingResult.message, /helper offline/);
  assert.equal(failing.actCalls.length, 0);
});

test('a stale ref re-observes and reuses the generated value when the helper input is unchanged', async () => {
  const { primitives, actCalls } = fakeWith(RICH_COMPONENTS, async (_opts, call) => {
    if (call === 1) throw Object.assign(new Error('Page changed'), { code: 'STALE_REF' });
    return { ok: true };
  });
  let generated = 0;
  const result = await driveTask(
    primitives,
    {
      goal: 'fill',
      generateText: async () => {
        generated += 1;
        return 'a@b.test';
      },
    },
    decisions(
      { operation: { choice: 'type_text' }, type_text_target: { choice: '2' } },
      { operation: { choice: 'type_text' }, type_text_target: { choice: '2' } },
      { operation: { choice: 'done' } },
    ),
  );
  assert.equal(result.status, 'done');
  assert.equal(generated, 1);
  assert.equal(actCalls.length, 2);
  assert.equal(result.steps.length, 2);
  assert.equal(result.steps[0]?.ok, false);
  assert.equal(result.steps[0]?.note, 'STALE_REF');
  assert.equal(result.steps[1]?.ok, true);
  assert.equal(result.steps[1]?.typedChars, 8);
});

test('stale retries are bounded and end as failed when exhausted', async () => {
  const { primitives, actCalls } = fakeWith(RICH_COMPONENTS, async () => {
    throw Object.assign(new Error('Page changed'), { code: 'STALE_REF' });
  });
  const result = await driveTask(
    primitives,
    { goal: 'press go', maxStaleRetries: 1 },
    decisions(
      { operation: { choice: 'click' }, click_target: { choice: '1' } },
      { operation: { choice: 'click' }, click_target: { choice: '1' } },
    ),
  );
  assert.equal(result.status, 'failed');
  assert.equal(actCalls.length, 2);
  assert.equal(result.steps.length, 2);
});

test('decisions with an unknown operation or target are refused before acting', async () => {
  const unknownOperation = fakeWith(RICH_COMPONENTS);
  const resultA = await driveTask(
    unknownOperation.primitives,
    { goal: 'x' },
    decisions({ operation: { choice: 'teleport' } }),
  );
  assert.equal(resultA.status, 'needs_agent');
  assert.equal(unknownOperation.actCalls.length, 0);

  const missingTarget = fakeWith(RICH_COMPONENTS);
  const resultB = await driveTask(
    missingTarget.primitives,
    { goal: 'x' },
    decisions({ operation: { choice: 'click' } }),
  );
  assert.equal(resultB.status, 'needs_agent');
  assert.equal(missingTarget.actCalls.length, 0);

  const unknownTarget = fakeWith(RICH_COMPONENTS);
  const resultC = await driveTask(
    unknownTarget.primitives,
    { goal: 'x' },
    decisions({ operation: { choice: 'click' }, click_target: { choice: '999' } }),
  );
  assert.equal(resultC.status, 'needs_agent');
  assert.equal(unknownTarget.actCalls.length, 0);
});

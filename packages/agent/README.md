# @hyperbolictonic/hypagon-agent

The portable agent layer for the Hypagon browser SDK: the JEV (Just-Enough-View)
read funnel, its depth store, the sensitive-gate policy and the decision
question helpers.

```sh
npm install @hyperbolictonic/hypagon-agent
```

The package is host-agnostic. It imports no Electron and opens no window; the
host supplies page info, harvesting and the model. The page-read types are the
browser package's public contracts.

## JEV

- `JevEngine` folds a page's Markdown into sections, renders a bounded index,
  reads one section and searches the page.
- `decideFunnel` decides whether an unscoped read is allowed, and `FunnelBreaker`
  releases a page refused twice in 60s so an agent cannot dead-loop.
- `JevPolicyGate` is the enforce switch; `JevFunnel` is the precheck + guard;
  `JevDepthStore` is index/read/search over the engine; `JevController` composes
  them and exposes the `guardPageRead` / `precheckPageRead` hooks the browser
  host expects.

## Decide

- `detectSensitiveGate(text, { url })` stops the agent before age/captcha walls.
- `summarizeQuestions` renders a decision request's options for the guard.

## Drive

`driveTask(primitives, options, decide)` runs observe -> decide -> act. The host
supplies the guarded decision call; the loop stops on done, blocked, a gate,
exhausted candidates, a failed action, a missing typed value or the step cap.

- **Action space:** one operation choice (`click`, `type_text`, `select`,
  `scroll_up`, `scroll_down`, `wait`, `done`, `blocked`) plus speculative target
  heads only for the affordances the page offers (`click_target`,
  `type_text_target`, `select_target`). Native `<select>` choices are offered as
  `id:optionIndex`. The request also carries an indexed `elements` list and
  recent `history` for structured deciders.
- **Typed values:** a `type_text` step uses `options.values` first. If no value
  was supplied, the optional `options.generateText` port can fill it from the
  goal, field facts, page text and recent history. Without either, the run stops
  with `needs_input`. A generated value survives a stale-page retry while the
  helper input is unchanged.
- **Stale recovery:** `STALE_REF` and `NO_TARGET` re-observe and re-decide up to
  `options.maxStaleRetries` (default 2) instead of ending the run.
- **Validation and latency:** operation and target answers are checked against
  the offered heads before acting, the state block carries recent actions and
  labels page text as untrusted data, and settling uses short bounded waits
  instead of a fixed long sleep.

## Status

`0.1.0`, published on npm. Extracted from the Hypagon Gateway app. The app keeps its model client and decision
guard, and supplies `decideGuarded` to `driveTask` through a shim; the JEV controller and the drive
loop are portable.

The publishable build is `dist` + `.d.ts`; run `npm run build:sdk` from the repository root when
building from source.

For a complete host guide, including the JEV wiring and the `driveTask` decision port, see
[`docs/SDK.md`](../../docs/SDK.md).

## Scripts

```sh
npm run typecheck:agent
npm run test:sdk
```

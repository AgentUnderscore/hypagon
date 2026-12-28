# Browse extension integration

**Status (2026-12-28):** the client side is ready; the upstream bridge is not. Integration with the
`anomalyco/browse` Chromium extension is waiting on
[`anomalyco/browse#495`](https://github.com/anomalyco/browse/issues/495) (`needs-design`).

This page records what was asked of browse, what exists in this repository, and what is left to
build once browse exposes a guarded CDP bridge.

## Goal

Drive the user's **real browser session** - logins, extensions, cookies - through browse's Chromium
extension and relay, while keeping Hypagon's own page layer on top: budgeted markdown/AX
observation, Set-of-Marks targeting, frame evaluation, network capture, humanised input and the
human-takeover gate.

Calling browse's own tools works, but they are browse-shaped: `snapshot` refs belong to browse, and
there is no way to run Hypagon's page projection or action loop on the tab. The missing piece is a
scoped CDP seam (`Page.createIsolatedWorld`, `Runtime.evaluate`, `Accessibility.getFullAXTree`,
`DOM.*`, `Emulation.*`, `Input.*`, `Network.*` events) that a `BrowserTarget` adapter can sit on.

## Upstream request: anomalyco/browse #495

Issue: <https://github.com/anomalyco/browse/issues/495> - *Expose a guarded CDP bridge (request +
events) for trusted local clients*.

Requested surface:

- an opt-in (`OPENCODE_BROWSER_CDP=1`), loopback-only, relay-token-authenticated bridge for tabs an
  agent opened or the user lent;
- a `cdp` tool `{ tab, method, params, sessionId? }` over browse's existing guarded
  `debugger.sendCommand`;
- an event stream `GET /events?tab=<id>` (SSE) forwarding the tab's `CdpEvent` broadcast;
- tab scope limited to agent-opened or lent tabs - never create a tab or attach to the user's other
  tabs;
- token never in URLs or logs; one redacted audit line per call; detach is not close.

Per-command policy, not just the blocked list plus token:

- the relay token is the transport boundary; the tab's own policy is the authorization boundary;
- `readOnly` refuses input and navigation; reads stay available;
- `allowedOrigins` is checked for navigations and top-level documents;
- the existing blocked-command list stays;
- `Network.*` events reuse the network tool's redaction by default, with a `raw: true` opt-in;
- `Runtime.enable` and `Console.enable` are refused unless explicitly asked; isolated worlds by
  default.

### Where the conversation stands

- **2026-12-04 - maintainer (`opencodejr`):** agreed the plumbing is mostly there and the risky
  commands are already blocked; warned that a raw bridge skips browse's own safety layers (site
  allowlists, read-only tabs, credential redaction, page-quietness), so the relay token would become
  the only boundary. Asked whether raw access should exist at all and whether the per-command policy
  would be enforced.
- **2026-12-04 - us:** confirmed raw access is worth offering as an off-by-default labs bridge;
  accepted the per-command policy model above; offered to test against a real integration and
  provide a conformance harness (not asking to upstream a patch).
- **Since then:** no maintainer reply. The issue carries `needs-design`, has no linked PR, and a
  later comment is unrelated (promotion of another tool, not a reply to the design questions).

## What exists in this repository

The repository is now `AgentUnderscore/hypagon` (the old `hyperbolictonic/hypagon` URLs redirect).
SDK packages are published under the unchanged `@hyperbolictonic` scope.

### `@hyperbolictonic/hypagon-chrome` (published `0.1.0`)

The raw Chrome DevTools Protocol `BrowserTarget` adapter, with no Playwright/Puppeteer dependency:

- `connect`, `CdpConnection`, `createChromeTarget`, `createPageTarget`
- `launchChrome`, `findChrome`, `buildArgs`, `attachToChrome`, `discoverChrome`
- `CdpPolicy` hooks: `applyPolicy`, `governedSend`, `isOriginAllowed`, `redactCdpEvent`

It ships blocked-command defaults, `readOnly`, `allowedOrigins`, `Runtime.enable` gating, network
redaction, audit lines and a real-browser live smoke test (`npm run test:chrome:live`). See
[`packages/chrome/README.md`](../packages/chrome/README.md).

### Chrome primitives engine

`HYPAGON_ENGINE=chrome` switches the agent-facing primitives from the in-app Electron tab to a real
Chrome. Behaviour and the full environment table are in
[`CHROME_ENGINE.md`](./CHROME_ENGINE.md).

- Attaches to a Chrome started with `--remote-debugging-port` (`HYPAGON_CHROME_PORT` plus URL or
  page selection) or launches a dedicated Chrome profile (`HYPAGON_CHROME_START_URL`,
  `HYPAGON_CHROME_HEADLESS`, `HYPAGON_CHROME_PROFILE`).
- Read-only by default: without `HYPAGON_CHROME_ALLOW_INPUT=1` the policy refuses `Input.*` and
  mutating navigation, the host has no input port, and reads still work.
- Engine-aware today: `GET|POST /page-state`, `POST /diff`, `POST /wait-for`, `POST /expect`,
  `POST /find`, `POST /act`.
- Still Electron-only: marks, network, shadow-walk and screenshot routes; read/LLM, research and
  crawl surfaces; raw input and chaos/mouse routes; the HUD, deck, tabs, tray and every Electron IPC
  surface.

### SDK packages on npm (as of 2026-12-28)

| Package | Version |
| --- | --- |
| `@hyperbolictonic/hypagon-browser` | `0.2.0` |
| `@hyperbolictonic/hypagon-agent` | `0.2.0` |
| `@hyperbolictonic/hypagon-electron` | `0.2.0` |
| `@hyperbolictonic/hypagon-stealth` | `0.2.0` |
| `@hyperbolictonic/hypagon-chrome` | `0.1.0` (first publish) |
| `@hyperbolictonic/hypagon-research` | `0.1.0` |
| `@hyperbolictonic/hypagon-memory` | `0.1.0` |

The host guide is [`SDK.md`](./SDK.md).

## What is missing

- **The browse bridge itself.** Until `anomalyco/browse#495` ships, there is no supported way for
  another local client to send CDP commands to, or receive events from, a browse-owned tab.
- **No `BrowseTarget` adapter.** Nothing in this repository connects to browse's relay or extension
  today.
- **No provider switch for the REST `browse` route family.** `CHROME_ENGINE.md` deliberately limits
  the env-selected engine to the primitive verbs; no `BrowseTarget` abstraction exists for those
  routes.
- **No conformance harness against browse.** The hook was offered upstream but can only be built
  once the bridge shape is settled.
- **The Chrome engine is not browse.** It talks directly to a Chrome DevTools port; it does not go
  through browse's extension or borrow a browse-managed session.

## Plan once the bridge lands

1. Implement a `BrowseTarget` that satisfies `BrowserTarget` over the bridge: `sendCommand` maps to
   the `cdp` tool; `onCdpEvent` subscribes to `GET /events?tab=`; `evaluate`, `screenshot`,
   `navigate` and input map onto the corresponding CDP commands with isolated worlds by default.
2. Map Hypagon's policy onto browse's per-command policy: honour `readOnly`, `allowedOrigins`, tab
   scope, blocked commands and event redaction; keep `Runtime.enable` / `Console.enable` gated.
3. Wire it behind an explicit opt-in (for example a new engine/provider value) without changing the
   default Electron host or the existing `HYPAGON_ENGINE=chrome` path.
4. Add conformance and live tests: observe, mark click, frame eval, network event redaction, read-only
   refusal, origin refusal, audit line, detach without close.
5. Feed any gaps back to issue #495 rather than building a parallel bridge here.

## Using the Chrome engine today

```sh
# Launch a dedicated Chrome and run the primitives on it (read-only by default)
set HYPAGON_ENGINE=chrome
set HYPAGON_CHROME_START_URL=https://example.com/

# Or attach to an existing Chrome started with --remote-debugging-port=9222
set HYPAGON_ENGINE=chrome
set HYPAGON_CHROME_PORT=9222
set HYPAGON_CHROME_PAGE_URL=https://example.com/
```

Add `HYPAGON_CHROME_ALLOW_INPUT=1` to enable the humanised input driver. This path uses a direct
CDP connection, not browse's extension.

## For the next agent picking this up

- Start with `anomalyco/browse#495`; do not expect a bridge until maintainers move it past
  `needs-design`.
- The reusable client pieces are `@hyperbolictonic/hypagon-chrome` and the `BrowserTarget` seam in
  `@hyperbolictonic/hypagon-browser`.
- Read [`CHROME_ENGINE.md`](./CHROME_ENGINE.md) before touching engine selection, and
  [`SDK.md`](./SDK.md) before changing the public package surface.
- Nothing is in flight locally for browse integration: there is no open fork, branch or PR against
  `anomalyco/browse`.

# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npm install --legacy-peer-deps   # install (required due to React 18/19 peer conflict)
npm start                        # dev server at https://localhost:5173
npm run build                    # production build → dist/
npm run lint                     # ESLint
```

No test suite is configured.

## Dev setup

The dev server requires a `.env` file:

```
VITE_INFINITY_TARGET=https://your-pexip-infinity-server.com
```

The server opens at `/webapp3/` and proxies `/api` and `/webapp3` paths to `VITE_INFINITY_TARGET`. It uses `mkcert` for self-signed HTTPS (required by the Pexip plugin sandbox).

`public/config.json` configures the plugin at runtime:

```json
{ "plugin_path": "/", "plugin_id": "webapp3-plugin-static-content-sharing" }
```

## Architecture

The plugin has **three separate entry points** compiled independently by Vite (`index.html`, `widget.html`, `popout.html`):

### `src/index.tsx` — Plugin bootstrap
Runs inside the Pexip Web App 3 iframe sandbox. Registers the plugin with `@pexip/plugin-api`, adds a toolbar button, and mounts the side-panel widget (`widget.html`). Also listens for `conferenceStatus` to hide the toolbar button when direct media is active.

### `src/widget/contentSharingWidget..tsx` — Side panel widget
Runs in a sandboxed iframe (`widget.html`). Communicates with the Pexip conference via `registerWidget()` from `@pexip/plugin-api`. Handles PDF upload, popout lifecycle, and presentation sharing.

**Widget → Popout communication** uses `MessageChannel` (postMessage with a transferred `MessagePort`). The widget sends init pings every 200 ms until the popout responds with `popout-ready`, then uses the established port for all subsequent messages. Key messages:
- Widget → Popout: `load-pdf`, `set-page`, `set-scale`, `set-presenting-state`, `set-language`, `widget-closed`
- Popout → Widget: `popout-ready`, `popout-closed`, `page-rendered`, `thumbnail-rendered`, `page-changed`, `scale-changed`, `request-share`, `request-stop`, `set-live-sharing`

PDF sharing to the conference works by: (1) POSTing to `participants/{uuid}/take_floor`, (2) refreshing the token, (3) POSTing a JPEG blob to `/api/client/v2/conferences/{alias}/presentation`.

### `src/popout/PopoutViewer.tsx` — Popout viewer
Renders PDF pages using `react-pdf` / `pdfjs-dist`. On page render, captures the visible viewport as a JPEG via canvas and sends it to the widget for presentation sharing. Implements zoom, pagination, scroll arrows, and an optional area-selection mode. Auto-fit scale is computed once per loaded document based on viewport dimensions.

### `src/utils/i18n.ts`
i18next with `i18next-http-backend` (loads from `locales/{lng}/translation.json`). Language is passed to the popout via URL query param `?lng=` on open, and kept in sync via both `BroadcastChannel` (`pexip-pdf-sharing-language`) and a `set-language` message through the MessageChannel port.

**Disconnect coordination**: `BroadcastChannel("pexip-pdf-sharing-disconnect")` is used from the plugin bootstrap to notify the popout to close on conference disconnect (the popout can't directly observe plugin-level events).

## Key constraints

- `allow-same-origin` is required in the Pexip manifest sandbox for the plugin to function.
- The popout origin must match the widget origin for `postMessage` security checks; `popoutOrigin` is derived from the popout URL before opening.
- `pdfjs-dist` worker must be served as `.js` (not `.mjs`) — Vite config renames `.mjs` assets to avoid MIME type issues.
- Dependencies must be installed with `--legacy-peer-deps` due to `@pexip/components` requiring React 19 while the project targets React 18.

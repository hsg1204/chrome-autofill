# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

- `npm install` — install dependencies.
- `npm run dev` — start the Vite dev server for the extension pages.
- `npm run build` — build the extension into `dist/`.
- Load `dist/` as an unpacked Chrome extension to test the built extension manually.
- There is no dedicated lint script in `package.json`.
- There is no automated test runner configured in `package.json`; validation is currently manual via the popup, options page, and bundled test page.
- `npx tsc --noEmit` — ad hoc type-check command, but it currently fails in the checked-in repo state because Node type definitions are missing for Vite config and there are existing strict TypeScript errors in `src/options/index.ts`.
- There is no single-test command because no automated test framework is configured.

## Architecture

This is a Chrome extension built with Vite + TypeScript and packaged as a Manifest V3 extension.

### Runtime shape

- `public/manifest.json` defines a MV3 extension with:
  - a background service worker at `assets/background.js`
  - a popup UI at `src/popup/index.html`
  - an options page at `src/options/index.html`
- `vite.config.ts` treats the popup, options page, test page, and background worker as separate build entrypoints and emits everything into `dist/`.

### Main responsibilities

- `src/background/index.ts` is the orchestration layer.
  - Handles popup requests for `autofill:run` and `autofill:scan`.
  - Loads profiles/rules from storage.
  - Executes page logic with `chrome.scripting.executeScript(...)` on normal tabs.
  - Special-cases the internal test page by messaging it directly instead of injecting scripts.
  - Persists `pendingScanSession` after a scan so the options page can pre-populate a draft rule.

- `src/content/fill.ts` contains the actual page-analysis and page-filling logic shared by both real tabs and the internal test page.
  - `scanPageForFields(...)` inspects DOM fields, guesses field keys from labels/metadata, derives a draft `SiteRule`, and captures page variant context.
  - `fillPageInTab(...)` applies saved rules first, then falls back to generic alias-based matching.
  - Matching is driven by host/path patterns plus an optional page variant (`query`, `tab`, or `title`) so one site can have multiple rule variants.
  - Filling supports text inputs, textareas, selects, radios, and checkboxes, while explicitly skipping sensitive input types such as password/file/button inputs.

### Data model and persistence

- `src/shared/schema.ts` is the canonical shared contract for the extension.
  - Defines profiles, site rules, field mappings, preferences, scan results, fill results, and the transient `PendingScanSession` used by the scan-to-config flow.
- `src/shared/storage.ts` centralizes persistence.
  - Profiles, site rules, and preferences live in `chrome.storage.sync`.
  - `pendingScanSession` lives in `chrome.storage.local` because it is transient UI workflow state.
  - Includes legacy migration from the old single-key `autofill-data` shape into the newer split storage keys.

### UI structure

- `src/popup/index.ts` is the quick-action UI.
  - Lets the user choose an enabled profile, run autofill on the active tab, scan the page to generate a draft rule, open the options page, or open the bundled test page.
  - Scan results are only previewed briefly here; the main editing flow continues in the options page.

- `src/options/index.ts` is the main configuration surface.
  - Manages profiles, custom fields, site rules, field mappings, preferences, and JSON import/export.
  - Imports `pendingScanSession` into editable state on load, creating or updating a matching rule draft automatically.
  - The “扫描后快速配置” section is tightly coupled to the scan flow: it lets the user fill missing profile values and updates both the selected profile and rule draft before save.

- `src/test-page/index.ts` is an internal sandbox used for manual verification.
  - Hosts a fake form page inside the extension.
  - Reuses the same `fillPageInTab(...)` and `scanPageForFields(...)` functions as production pages, so manual testing exercises the real matching/filling logic.

## Important implementation patterns

- The extension does not use a persistent content script. Instead, the background worker injects the shared fill/scan functions on demand with `chrome.scripting.executeScript(...)`.
- Rule-based filling is higher priority than generic alias matching. If you are changing fill behavior, preserve that precedence unless the task explicitly changes it.
- Scan and fill share substantial DOM heuristics in `src/content/fill.ts`; changes there usually affect both workflows.
- The options page intentionally treats scan results as editable draft state before save. Do not assume a scan immediately creates a durable rule until `saveStoredData(...)` runs.

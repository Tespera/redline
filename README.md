<p align="center">
  <img src="docs/assets/en/banner.png" alt="Redline: click any element on a web page, write a note, and copy an AI-ready feedback sheet with source file:line, component tree, styles and screenshots" width="100%">
</p>

<h1 align="center">Redline</h1>

<p align="center">
  <b>Point-and-click UI feedback for AI coding agents.</b><br>
  Click any element on a web page, write what should change, and copy one feedback sheet that tells Claude Code, Codex or Cursor <i>exactly</i> which line to edit.
</p>

<p align="center">
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/badge/license-MIT-e8402a"></a>
  <img alt="Chrome Manifest V3" src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4?logo=googlechrome&logoColor=white">
  <img alt="Version 0.3.0" src="https://img.shields.io/badge/version-0.3.0-222">
  <img alt="React, Vue, Svelte, HTML" src="https://img.shields.io/badge/works%20with-React%20·%20Vue%20·%20Svelte%20·%20HTML-222">
</p>

<p align="center">
  <b>English</b> · <a href="README.zh-CN.md">简体中文</a>
</p>

---

**Redline is a free, open-source Chrome extension for reviewing web UIs built with AI.** Instead of sending your agent a screenshot and "make the button smaller" and hoping it guesses which button, you hold <kbd>⌥ Option</kbd>, click the element, and type your note. Redline turns every note into a Markdown item carrying the element's **source location (`src/Recipe.jsx:47:42`)**, **component chain**, **current computed styles** and **a cropped screenshot**, then copies the whole round to your clipboard. Paste it into your agent and it edits the right file on the first try.

The name comes from design *redlines*: the marked-up mockups designers hand to engineers.

## Why

AI agents are good at changing code and bad at knowing *where* the thing you are pointing at lives. A screenshot loses the DOM, the component and the file; a description like "the yellow badge on the middle card" costs the agent a search and is often wrong. Redline captures the context once, while you are looking at it, in a format agents read reliably.

## How it works

1. **Pick.** Hold <kbd>⌥</kbd> and move the mouse: the element under the cursor is outlined and labelled with its component, tag and size. <kbd>⌥</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> walks out to the parent card or back in.
2. **Note.** <kbd>⌥</kbd> + click opens a note box. Write the change, press <kbd>Enter</kbd>. A numbered marker stays on the page.
3. **Copy for AI.** Click **Copy for AI**. You get one Markdown feedback sheet for every note in this round, across pages and tabs. Paste it into Claude Code, Codex, Cursor or any chat.

<p align="center">
  <img src="docs/assets/en/annotate.png" alt="Redline in action on a React recipe page: numbered markers, an open note box on the selected button, and the floating panel listing every note with its source file and line" width="100%">
</p>

## What the agent receives

A real sheet generated from the page above (first two notes; time and viewport lines omitted, screenshot paths shortened):

```markdown
# UI feedback (4 notes)

Please make the changes below one by one. Each note comes with where the element lives in the code and a screenshot (the red box marks the selected element). When you are done, tell me which file you changed for each note.

## Page: Lemon ricotta pancakes — Pantry

http://localhost:5173/

### 1. RecipeHeader "Lemon ricotta pancakes"

**Feedback**: Title is too heavy. Drop to 40px so it sits on two lines.

- Source: `src/Recipe.jsx:48:7` (React)
- Components: RecipePage › RecipeHeader
- Element: `div#root > main.recipe > section.body > div.head > h1.headline`
- Size: 372×110 at (672, 152) on the page
- Current styles: font 52px/55.12px 800 · color rgb(29, 27, 24) · margin 14px 0px 12px 0px
- Screenshot: /Users/you/.redline/shots/2026-12-12/163212-mxk5pd38fvtg.webp

### 2. RecipeHeader "Editor's pick"

**Feedback**: Yellow badge clashes with the green button. Use a soft outline badge.

- Source: `src/Recipe.jsx:47:42` (React)
- Components: RecipePage › RecipeHeader
- Element: `main.recipe > section.body > div.head > div.crumb:nth-of-type(1) > span.badge`
- Size: 96×25 at (796, 114) on the page
- Current styles: font 12px/18.6px 700 · color rgb(29, 27, 24) · background rgb(255, 210, 63) · padding 3px 10px 3px 10px · radius 999px
- Screenshot: /Users/you/.redline/shots/2026-12-12/163213-mxk5pddpk9f6.webp
```

The sheet is written in the interface language, English or Simplified Chinese. Your notes can be in any language; agents read the sheet the same way.

## Features

- **Source location, not guesswork.** Resolves the element to `file:line:column` from React dev builds (React 18 `_debugSource`, React 19 via JSX call stacks + source maps), Vue (`__file`), Svelte (`__svelte_meta`), [code-inspector-plugin](https://github.com/zh-lx/code-inspector) style `data-*` attributes, or the static HTML file itself. Elements inside UI libraries in `node_modules` resolve to the line in *your* code that renders them.
- **Screenshots the agent can open.** Each note gets a cropped screenshot (WebP or PNG) saved under `~/.redline/`, with its absolute path in the sheet, so multimodal agents can look at the exact element.
- **One round across pages and tabs.** Annotate the landing page, the dashboard and the modal in different tabs; the sheet groups notes by page and keeps numbering consistent everywhere. Rounds survive reloads and browser restarts.
- **Annotation mode.** Double-tap <kbd>⌥</kbd> to annotate without holding the key: hover highlights, click writes a note, <kbd>Esc</kbd> exits.
- **Side panel.** Thumbnails, jump back to any element (it scrolls and flashes), reorder by drag, edit or delete, preview the sheet before copying, and browse the history of past rounds.
- **Safe on real pages.** <kbd>⌥</kbd> + click is swallowed, so annotating a link or a submit button never navigates, submits or downloads.
- **English and Simplified Chinese.** The interface and the sheet follow your browser's language: Simplified Chinese on Chinese systems, English everywhere else. Pick one explicitly under Settings → Language.
- **Local only.** No account, no server, no analytics. Notes live in the extension's local storage; screenshots and archived rounds are written to `~/.redline/` by a tiny Python helper that uses only the standard library.

<p align="center">
  <img src="docs/assets/en/side-panel.png" alt="Redline side panel: the current round with screenshot thumbnails, source locations, preview, history and Copy for AI" width="300">
</p>

## Install

Redline is not on the Chrome Web Store yet; load it unpacked. Works in Chrome, Edge, Brave, Chromium and ego lite (Chromium 116+).

```bash
git clone https://github.com/Tespera/redline.git
cd redline
./install.sh            # installs the local helper (macOS) and registers it with every Chromium browser it finds
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Click **Load unpacked** and choose the `extension/` folder.
3. To annotate local `file://` HTML mockups, open the extension's details and enable **Allow access to file URLs**.

Redline turns itself on for local pages (`localhost`, `127.0.0.1`, `*.local`, `*.test`, `file://`). On any other site, click the toolbar icon to enable it for that tab.

`./install.sh` is safe to re-run. Do so after upgrading Python, and after upgrading from Redline 0.2 (the settings page reminds you); `./install.sh --uninstall` unregisters the helper and keeps your saved files. Without the helper, Redline still works; the sheet just omits screenshot paths.

## Shortcuts

| Action | What it does |
|---|---|
| Hold <kbd>⌥</kbd> and move | Highlight the element under the cursor (component · tag · size) |
| <kbd>⌥</kbd> + <kbd>↑</kbd> / <kbd>↓</kbd> | Select the parent / go back to the child |
| <kbd>⌥</kbd> + click | Write a note. <kbd>Enter</kbd> saves, <kbd>Shift</kbd>+<kbd>Enter</kbd> new line, <kbd>Esc</kbd> cancels |
| Double-tap <kbd>⌥</kbd> | Enter / leave annotation mode (no key holding needed) |
| Click a numbered marker | Edit or delete that note |

## Optional: add page context

If your app has state the agent should know about (current role, tenant, feature flag), expose it in development builds and it is appended to the sheet:

```js
if (import.meta.env.DEV) {
  window.__REDLINE_CONTEXT__ = () => ({ role: currentRole(), tenant: tenantName() });
}
```

## FAQ

**How do I give precise UI feedback to Claude Code (or Codex, Cursor, Copilot)?**
Run your app locally, annotate the elements with Redline, click Copy for AI and paste the sheet into the agent. Each item already contains the file and line, so the agent edits instead of searching.

**Does it work with any framework?**
Any web page works. Source locations are exact for React, Vue and Svelte development builds (e.g. a Vite dev server) and for static HTML; production builds without source information still get the DOM path, styles and screenshot.

**Does Redline send my code or screenshots anywhere?**
No. Everything stays on your machine. The extension only reads the page you are annotating (and its source maps) and talks to the local helper over Chrome Native Messaging.

**Is the interface available in English?**
Yes. Redline follows your browser's language (which on macOS follows the system by default): Simplified Chinese on Chinese systems, English everywhere else. The copied sheet uses the same language. To override it, open Settings → Language. Notes themselves can be in any language.

**Windows and Linux?**
The extension runs in any Chromium browser. The screenshot helper's installer currently targets macOS only; on other systems Redline works without saved screenshots.

**How is it different from a screenshot markup tool?**
Markup tools produce pixels. Redline produces the element's identity: file, line, component chain and computed styles, plus the pixels. That is what an agent needs to make the change.

## Development

```bash
pnpm install
pnpm fixture:react                                                       # React 19 fixture on :5199
python3 -m http.server 5198 --bind 127.0.0.1 -d tests/fixtures/static    # static fixture on :5198
python3 tests/e2e.py /tmp/redline-e2e                                    # end-to-end run in Chromium via Playwright
```

The end-to-end suite loads the unpacked extension and the helper into a throwaway browser profile and a temporary data directory, and covers source resolution, cross-tab rounds, the side panel, history and retention. Architecture notes, storage layout and settings are documented in the [Chinese README](README.zh-CN.md#结构).

The banner and screenshots in this README are produced by real runs: `python3 design/promo/capture.py && python3 design/promo/render.py`.

## License

[MIT](LICENSE)

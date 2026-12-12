# Redline Privacy Policy

_Last updated: 2026-12-12_

Redline is a Chrome extension for leaving notes on web pages you are building and copying them as a feedback sheet for an AI coding agent. It has no servers, no accounts, no analytics and no ads.

## What Redline reads

When you pick an element, Redline reads things from the page in front of you:

- the element's position, size, text and computed styles;
- its component chain and source location;
- a screenshot of the visible tab, cropped to the element.

To find source locations it may re-read the page's own HTML, scripts and source maps from the same address the page was loaded from.

Redline does this only when you use it. It runs automatically on local development addresses such as `localhost`, `127.0.0.1`, `*.local` and `*.test`. On any other site it runs only after you click the toolbar button.

## Where your data goes

Nowhere outside your computer. Redline sends nothing to its developer or to any third party.

- **Notes, settings and thumbnails** are kept in the browser's local extension storage on your device.
- **Screenshots and saved feedback sheets** are written to `~/.redline/` by the optional local helper (`install.sh`), which runs on your machine and talks only to the extension. You set how long they are kept in Redline's settings and can clear the history from the side panel at any time.
- **The feedback sheet** is copied to your clipboard when you choose to copy it. What you paste it into (for example Claude Code, Codex or Cursor) is up to you and is governed by that tool's own policy.

Redline does not sell, share or transfer user data, and does not use it for any purpose unrelated to annotating pages.

## Permissions

| Permission | Why Redline needs it |
|---|---|
| Access to sites (`<all_urls>`), `scripting`, `activeTab` | To show the picker and read the element you click on the page you are reviewing. Runs on local development addresses automatically and on other sites only when you enable it. |
| `tabs` | To take a screenshot of the visible tab and to know which page a note belongs to. |
| `storage` | To keep your notes and settings on your device. |
| `sidePanel` | To show your notes in Chrome's side panel. |
| `nativeMessaging` | To talk to the optional local helper that saves screenshots and history to `~/.redline/`. |

## Contact

Questions or concerns: open an issue at https://github.com/Tespera/redline/issues.

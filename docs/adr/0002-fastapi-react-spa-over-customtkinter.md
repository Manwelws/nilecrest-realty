---
status: accepted
---

# Serve a Pre-Built React/Vite/Tailwind SPA from FastAPI Instead of CustomTkinter

We chose a Python FastAPI backend exposing a REST API and serving a pre-built React, Vite, and Tailwind CSS single-page application (`dist/`), rather than building a desktop GUI with CustomTkinter. Because `DATABASE_SPEC.md` Section 5 defines backend behavior around HTTP status code mapping (`409`, `400`, `422`), an HTTP/REST API matches the specification directly while avoiding OS-specific `tkinter`, DPI scaling, and display-server differences across Windows and Linux.

## Considered Options

- **FastAPI + pre-built React/Vite/Tailwind SPA:** Directly implements Section 5 HTTP error mapping (`1062` → `409`, `1451`/`1452` → `400`/`409`, `3819`/`1644` → `422`), supports responsive tables, modals, and live commission previews in any modern browser, and runs from a single FastAPI process once `dist/` is built.
- **CustomTkinter desktop GUI:** Rejected because `tkinter` styling, font metrics, and windowing vary across Windows and Linux (including Wayland and headless environments), data-dense brokerage views are harder to polish, and a direct-to-DB desktop client bypasses the HTTP boundary assumed by Section 5.

## Consequences

- Demo and runtime execution require only one Python process serving both `/api/*` routes and the static `dist/` bundle, with no Node.js server needed at runtime.
- Updating the frontend requires rebuilding `dist/` with Vite before packaging or running the single-command demo server.

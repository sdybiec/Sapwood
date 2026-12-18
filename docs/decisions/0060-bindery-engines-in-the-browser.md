# 0060. Bindery's engines in the browser

Status: accepted (December 2026).

## Context

The specification proposed how Bindery's desktop engines map to the browser, "to confirm against the Bindery specification": Filesystem XMI to local files, Vellum to Sapwood's IndexedDB cache and pending queue, and EMFStore and CDO to server-side engines behind a bridge. Bindery has since written its browser specification (`docs/spec/05-browser.md` in Bindery, WEB-01 to WEB-07). It has two engines: an XMI engine, `XmiDocumentEngine`, storing documents in the browser's private file system (`opfs:`), in files the user picks (`picked:`), in memory (`mem:`) and over http(s); and a Vellum engine, `VellumDocumentEngine`, which keeps documents in a Vellum workspace through Vellum's own Sapwood binding, `@vellum/sapwood`. It has no EMFStore or CDO engine in the browser.

ADR 0034 already placed the Bindery interface in Bindery, on top of `@emf-sapwood/core`, and ADR 0049 has Vellum sync through Vellum, not through Sapwood's sync add-on.

## Decision

- **Sapwood follows Bindery's split.** The XMI engine runs on Sapwood's core, `@emf-sapwood/xmi` and the storage handlers; the Vellum engine runs on the core through `@vellum/sapwood`; EMFStore and CDO have no browser engine in 1.0.
- **Bindery's document model stays in Bindery** (ADR 0034). The storage add-on ships handlers Bindery's engines can use; it does not carry New, Open, Save, Save As and Close itself.
- **Picked files**: Bindery serves them with its own `picked:` handler. Sapwood's `LocalFileHandler` (ADR 0057) can serve them as `local:` URIs, with File System Access and an upload and download fallback; whether to move to it is Bindery's decision.

## Consequences

- The specification's engine table and its storage add-on description now describe what Bindery does, and the open decision is closed.
- Sapwood takes on no EMFStore or CDO bridge for 1.0. If one is wanted later, it would be a server-side engine reached through the Sapwood Protocol, with a specification line first.

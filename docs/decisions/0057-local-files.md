# 0057. Local files with File System Access

Status: accepted (December 2026).

## Context

The specification's Local persistence section says files the user opens or saves on their own computer use the File System Access API where the browser has it, and download and upload elsewhere. Chromium-based browsers have the API (`showOpenFilePicker`, `showSaveFilePicker` and `FileSystemFileHandle`); Firefox and Safari have neither picker. Resources load and save through a resource set's `URIHandler`s (ADRs 0007 and 0050), and a format is found by the content type a handler reports or by the URI's file extension.

Java EMF has no counterpart: its input and output are synchronous and local files are plain paths, so there is nothing for the conformance suite to record.

## Decision

- **One handler, `LocalFileHandler`, in `@emf-sapwood/storage`**, serving the scheme `local`. A file the user picks gets a URI `local:/<n>/<name>`, ending in the file's own name, so the format is found by its extension as for any other file. The number keeps two files of one name apart.
- **`open()` and `saveAs()` ask the user**: the open and save pickers where the browser has them, and elsewhere a file input for opening and, for saving, a download under the suggested name when the resource is saved. Both return null when the user cancels, and must be called from a user gesture.
- **A file from a picker is written back in place**; the handler asks for permission when the browser has not yet given it and rejects when the user refuses. An uploaded file cannot be written back, so saving it downloads it under its own name.
- **`add(handleOrFile)`** gives a URI for a handle or file the app has from elsewhere: drag and drop, a launch queue, or a handle the app kept in IndexedDB to reopen a file on a later visit (`handle(uri)` returns it). The handler keeps no handles across visits itself.
- **`delete` forgets a file and never removes it from the user's disk.**
- The browser's parts (pickers, upload and download) can be replaced, for tests and for an app with its own file dialogs.

## Consequences

- An app opens a file with `resourceSet.createResource(await files.open({ types }))` and saves it with `resource.save()`; nothing else in Sapwood changes.
- Where saving falls back to download, every save downloads a new copy, as browsers without the API allow nothing else.
- The unit tests stand in for the browser. A run in headless Chromium 158 wrote and read a real `FileSystemFileHandle` through a resource set, opened an uploaded file through a file input whose `accept` attribute came from the types, and saved by download both an uploaded file and a new file under its suggested name. That run is not in CI.

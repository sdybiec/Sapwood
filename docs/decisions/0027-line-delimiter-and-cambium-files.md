# 0027 · The line delimiter, and files from Cambium

Date: 2026-12-13 · Status: accepted

## Context

The phase 2 gate asks for a byte-for-byte XMI round trip of files Java EMF wrote, and the roadmap asked for files from real projects. Cambium, the model evolution project, has many: versions of its Library and Person metamodels, its own `emodel.ecore`, and Project Gutenberg's catalog as Library models of about 4 MB each.

Most of them were written by Java EMF on Windows, so their lines end in CRLF. Java EMF reproduces them only when saved with its `LINE_DELIMITER` option set to `\r\n`; without it, the line endings are the only difference.

## Decision

- **A `lineDelimiter` save option.** `saveXmi` and `createXmiFormat` take Java EMF's `LINE_DELIMITER` as `lineDelimiter`. As recorded (`xmi/save-line-delimiter`, `xmi/save-line-delimiter-mixed`), the delimiter ends every line, the XML declaration's and the last one included, also when the document is not formatted. It is the break a line width makes, and every line break inside text, comments and CDATA sections, in mixed content and in extensions alike, is written as it. A line break inside an attribute value stays `&#xA;`. The default is `\n`: Java EMF's default is the platform's line separator, which a library running in a browser does not have. An empty delimiter is refused.
- **Cambium's files join the suite.** `conformance/fixtures/xmi/cambium/` holds them as they are in Cambium, never regenerated. Fourteen metamodels come back byte for byte in one scenario (`xmi/round-trip-cambium-metamodels`), and the Gutenberg catalog as Library 0.5.0 (ASCII) and 2.1.5 (UTF-8, with a nested Person package and a group feature map of about 20,000 entries) in `xmi/round-trip-gutenberg-0.5.0` and `-2.1.5`. Their metamodels are in `conformance/metamodels/cambium-library-*.ecore`; 2.4.0's is below.
- **Left out.** Cambium's ExtLibrary metamodels were not written by Java EMF: they are hand-formatted, with comments, so Java EMF itself does not reproduce them, and they say they derive from EMF's extended library example. Of the Gutenberg documents for Library 2.2.0 and later, only 2.4.0's is in the suite, to keep its size down. Cambium's `.genmodel` files are instances of the GenModel metamodel, which Sapwood does not have; reading them waits on the evolution manifest (`docs/roadmap/phase-2.md`).
- **Metamodels that refer to other files.** Library 2.2.0 and later refer to Cambium's Person metamodel in another file (`../../Person/1.1.0/person.ecore`). Such metamodels sit in `conformance/metamodels/cambium/`, laid out as in Cambium so the reference holds. The recorder loads the files a metamodel refers to and registers each like a metamodel of its own; the TypeScript harness loads a metamodel's dump after those of the namespaces it refers to. `xmi/round-trip-gutenberg-2.4.0` (ASCII, LF line endings) comes back byte for byte on this.
- **A file save takes options.** The harness's `saveXmi` step with `file` now passes `options` on to the writer; it ignored them before.

## Consequences

- **A feature map keeps each member's values.** The 2.1.5 document took 16 seconds: every read of a member's list, each fragment like `//@returnedBooks.15116` and each uniqueness check scanned the whole map. A map now keeps each member's values, where they stand in the map and, for a reference, the position of each value. It is built when first asked for, extended when entries are only appended, as while a document is read, and dropped on any other change. The document now takes under a second. A unit test changes a map in every way and checks the member lists after each change.
- Large documents are now part of the suite, which also checks the reader and writer for time: 8 MB of fixtures, a few seconds of test time.
- Phase 2's round trip covers files from a real project, with the line delimiter as the only option needed.

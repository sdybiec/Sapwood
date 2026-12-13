# 0026 · `xmi:Extension` in XMI documents

Date: 2026-12-13 · Status: accepted

## Context

XMI lets a tool put data of its own in a document inside `xmi:Extension` elements, which other tools are meant to keep. The phase 2 gate asks for a byte-for-byte round trip of files Java EMF wrote, so an extension in such a file has to come back as Java EMF writes it. Probes on Java EMF showed what it keeps of an extension and how it writes it again. The two scenarios `xmi/load-extensions` and `xmi/extensions-follow-objects` record that.

## Decision

- **Where they are kept.** An `xmi:Extension` element inside an object's element belongs to that object. `xmiExtensions(resource)` is a live map from object to its extensions, in the order they were read. Each load starts the map afresh.
- **What is kept.** A small tree: elements with their namespace URI, local name and attributes, character data, and processing instructions. Comments are dropped. CDATA sections become text, and text next to each other is one text. Namespace declarations are not kept, and neither are the prefixes the document used. `xmi:id` moves before the other attributes; the others keep their order.
- **How they are written.** After the object's features, each on one line where an element would start. The content is written as it was read, white space included, with Java EMF's escaping: `&`, `<` and `"` in text and attributes, line ends and tabs in attributes, carriage returns everywhere.
- **Following the object.** An object that moves to another resource keeps its entry in the first resource's map. The other resource does not write it. The first one still writes it, inside the `href` element that refers to the object from the containment.
- **Namespaces.** Declarations move to the document element. XMI's namespace is `xmi`, and an attribute in the schema instance namespace is `xsi`. A namespace that the objects' packages already declare uses their prefix. Every other one gets a prefix in the order the namespaces are first used, and joins the other declarations in the order of the prefixes:
  - A registered package's namespace starts from the package's prefix. Others start from a prefix made from the URI (below).
  - A prefix that is already declared gets `_1`, `_2` and so on, until it is not. `xmi`, `xsi` when it is declared, and the objects' package prefixes count as declared.
  - An element in the schema instance namespace is not `xsi`: its prefix is made from the URI, `XMLSchema-instance`.
- **A prefix made from a URI**, fitted to 27 recorded namespaces and matching all of them. Split the URI at `/`, `:`, `#`, `?` and `=`, and take the last non-empty part. If it has characters other than letters, digits, `.`, `-` and `_`, keep what follows the last of them. Otherwise, while it starts with a digit, put the part before it in front, joined by `_`. If it still does not start with a letter or `_`, put `_` in front. So `urn:x/3` is `x_3`, `urn:1/2` is `urn_1_2`, `123` is `_123` and `http://ex.org/a%20b` is `_20b`.
- **Elsewhere.** An `xmi:Extension` directly under `xmi:XMI` is read as an object of a class that is not found, as in Java EMF. Other XMI elements inside an object, such as `xmi:Documentation`, are features that are not found.
- **The XML parser** now reports processing instructions inside the document element. Outside extensions, they are skipped as before.

## Consequences

- A Java-written file whose extensions use namespaces Java EMF itself declared comes back byte for byte, as long as the prefix rule matches the ones Java EMF made. The rule is fitted, so a URI unlike the recorded ones may get another prefix than Java EMF gives it.
- Java EMF forgets a resource's extensions when the resource is unloaded. Sapwood forgets them at the next load. The difference shows only if objects are added to an unloaded resource and it is saved without a load.
- Not recorded:
  - an extension on an object written as an `href` for a cross-reference rather than a containment;
  - a processing instruction without data;
  - an `xmi:id` inside an extension, which Java EMF may count as one of the resource's IDs (Sapwood does not);
  - line width and unformatted saves with extensions;
  - extensions in XMI 2.1 documents;
  - a package first used by an extension and then by an object.

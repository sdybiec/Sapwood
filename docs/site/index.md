---
layout: home

hero:
  name: Sapwood
  text: One model. Every platform.
  tagline: EMF models in browsers, Node.js and mobile apps, with Java EMF's semantics and in step with Java EMF servers.
  image:
    light: /sapwood-mark.svg
    dark: /sapwood-mark-dark.svg
    alt: The Sapwood mark
  actions:
    - theme: brand
      text: Get started
      link: /guide/getting-started
    - theme: alt
      text: Packages
      link: /packages/
    - theme: alt
      text: The Sapwood Protocol
      link: /reference/protocol

features:
  - title: Ecore, unchanged
    details: Load .ecore metamodels at runtime or generate typed classes. Containment, opposites, lists, notifications and feature maps behave as Java EMF's do.
    link: /guide/concepts
  - title: Interchange without loss
    details: XMI and emfjson that Java EMF reads and writes byte for byte, checked against traces recorded on Java EMF.
    link: /packages/xmi
  - title: Changes travel both ways
    details: Record, undo and send changes in the Sapwood Protocol; sync with a server, work offline and replay on reconnect.
    link: /reference/protocol
  - title: Versions, handled
    details: Detect a document's metamodel version before reading it, and upgrade older ones on the server through Cambium.
    link: /guide/versions
  - title: A small core
    details: "@emf-sapwood/core has no runtime dependencies. Storage, editing, validation, sync and UI bindings are add-ons."
    link: /packages/
  - title: Compatibility is tested, not claimed
    details: Every behavior has a conformance scenario recorded on Java EMF, run on both Java and TypeScript.
    link: /maintain/conformance
---

# 0063. Direct loading of emfjson

Status: accepted (December 2026).

## Context

ADR 0062 measured emfjson loading at 3.6 to 4.4 times its budget's baseline (`JSON.parse` plus creating one plain object per JSON object), against a budget of 2×. Profiling showed where the rest went: every value went through `eSet` or a list's `add`, each with its checks, set-state bookkeeping and a notification call; every property went through `Object.entries`, a feature lookup by name and the general value decoder, which allocates per value; and the scan that decides whether `JSON.parse` reads every number exactly turned each number into text to compare it.

A load creates its objects. Until the resource's contents are filled at the end, nothing can observe them: they have no adapters, no container outside the document, and no resource.

## Decision

- **Plans per class.** The loader keeps, for each class, a map from property name to a step: the feature, its ID, whether it is an attribute, a containment or another reference, and how a plain JSON value of its type is read (as it stands for strings and other types, a number for integers and doubles, a boolean). A class with a feature map has no plan, since its members live in the map.
- **Direct fill.** A new object of a dynamic class (one `create` makes as a plain `BasicEObject`, not a generated class or an Ecore metaobject) is filled through its plan: single values go straight into its slot, list values into the new list through an internal `internalFill`, and contained objects get their container set directly. Nothing is notified, since nothing observes the object yet.
  - What `eSet` and `add` would have done is kept: a unique list keeps the first of equal values; a contained object must be of the reference's type (`WrongType` otherwise); single-precision values are rounded; anything but a plain value goes through the general decoder and is refused as before.
  - Features without a step take the old path: those not held in documents, not changeable, maps (`EAnnotation.details`-style), and any key that is not a feature's name, so unknown features are reported as before. Non-containment references are still resolved after the whole document is read.
  - The resource's contents are filled last, as before, so observers of the resource see the same notifications.
- **A cheaper number scan.** The scan skips strings whole and accepts a number without converting it when it has at most 15 significant digits, no exponent, no zero after a point at its end, and is not below 1e-6; such a number always reads back as written. Others are converted and compared as before. A fuzz test of 200,000 numbers agrees with the old rule.
- **Checked by difference.** A test loads every emfjson document the conformance scenarios load, plus documents with every kind of value and every refusal, both directly and with direct loading switched off (an internal switch), and requires the same objects, values, set states, containers, errors and saved text.

## Measured

On the benchmark of ADR 0062: 1.3 to 2.1 times the baseline, from 3.6 to 4.4. Most runs are under 2×; the 15,001-object document sometimes lands just over. Parsing is now about twice `JSON.parse`; building the objects is the rest. The core grows from 35.3 KB to 36.1 KB gzipped.

## Consequences

- The emfjson budget is met in most runs, with little margin. Generated classes, Ecore metaobjects and classes with feature maps still load through `eSet` and `add`, at the old speed; a plan for generated classes would need to know which of their features they compute.
- There are now two ways objects get their loaded values. The difference test is what keeps them the same; a change to `eSet`'s or a list's behavior must keep it passing.
- XMI loading is unchanged.

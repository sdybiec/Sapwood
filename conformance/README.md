# Conformance suite

Java EMF is the oracle. Each scenario is written once in a neutral JSON format, run on Java EMF to record the expected trace, then run on each Sapwood implementation and compared. An implementation is Sapwood-compatible at a level when every in-scope scenario for that level passes.

## Layout

```
scenarios/<family>/<name>.json   scenario scripts
traces/<family>/<name>.json      traces recorded on Java EMF (committed, so CI needs no JVM)
metamodels/                      .ecore files the scenarios use
deviations.md                    accepted differences, each with its reason
```

## Levels

| Level | Covers |
| --- | --- |
| 1 · Model | Bootstrap, containment, opposites, lists, unsettable and defaults, notifications, data types, emfjson and XMI, proxies |
| 2 · Changes | Recording, applying and reversing changes in the Sapwood Protocol format |
| 3 · Sync | Protocol sessions: open, change, rebase, offline replay, metamodel handshake |

## Scenario format (draft)

```json
{
  "id": "containment/move-between-containers",
  "level": 1,
  "metamodel": "metamodels/library.ecore",
  "start": "fixtures/library-two-shelves.json",
  "steps": [
    { "op": "add", "target": "//@shelves.1", "feature": "books", "value": "//@shelves.0/@books.0" }
  ],
  "record": ["model", "notifications", "errors"]
}
```

A trace holds the final model as emfjson, the full notification sequence and any errors. The format is settled in phase 0; this sketch is a starting point.

## Scenario families

Bootstrap, Containment, Opposites, Lists, Unsettable and defaults, Notifications, Data types, XMI and emfjson, Proxies, Change model, Versions and migration, Sync. See the specification's Conformance testing section for examples in each.

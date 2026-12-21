# Introduction

Sapwood makes EMF a cross-platform modeling architecture. Three layers are each defined once:

| Layer | Defined by | What it is |
| --- | --- | --- |
| Model | Ecore metamodels | What the data is, unchanged from EMF. Versions are managed by Cambium, so older models upgrade to the current metamodel. |
| Changes | [The Sapwood Protocol](/reference/protocol) | A language-neutral JSON format for changes, sync sessions and metamodel versions. |
| Semantics | Java and TypeScript | Sapwood for Java wraps Java EMF itself; Sapwood for TypeScript is a clean-room Ecore runtime. |

**Sapwood for TypeScript** is the runtime this guide is about: twelve npm packages under `@emf-sapwood`, for browsers, Node.js, web workers and JavaScript mobile shells. **Sapwood for Java** ([reference](/reference/java)) is the protocol adapter over Java EMF and the reference server that the TypeScript runtime is tested against.

## Who this guide is for

- **Application developers** building on models in TypeScript: start with [Getting started](./getting-started), then [Concepts](./concepts) and the [packages](/packages/) you need.
- **Model publishers, server operators and Sapwood's maintainers** have their own sections: [Operate](/operate/) and [Maintain](/maintain/).

## Status

Sapwood for TypeScript is at 0.5, published on npm; Sapwood for Java 0.1.0 is on Maven Central. Before 1.0 a minor release may change the API; the [changelog](/reference/changelog) says what changed and what code needs to. Version 1.0 follows once Bindery, the first project to adopt Sapwood, runs on it in real use.

## How behavior is defined

Java EMF is the reference. Every behavior has a conformance scenario, recorded on Java EMF and replayed on Sapwood for TypeScript; where the two differ on purpose, the difference is a recorded deviation. When this site and the [specification](/reference/specification) disagree, the specification wins.

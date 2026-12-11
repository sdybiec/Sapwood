# 0020 · Loading documents on demand

Date: 2026-12-11 · Status: accepted

## Context

Resolving a proxy can need a document the resource set has not loaded. ADR 0004 made resolution asynchronous and ADR 0007 gave resources `load()` through URI handlers, but neither was checked against Java EMF: the suite had no way to store a document, so every scenario resolved among resources that were already loaded. Two things were Sapwood's own guesses: a resource whose load failed stayed unloaded, and the holder's resource recorded each reference that could not be resolved.

## Decision

The harnesses gain a `store` step, which puts a document where the resource set reads from, and a `loadStored` step. `xmi/demand-load` and `xmi/load-stored` record what Java EMF does, and Sapwood follows it:

- **A stored document**: the resource is created in the set, loaded with the usual notifications, and the proxy is then replaced. Proxies inside the loaded document stay until they are asked for; `resolveAll` on the set goes on into documents it loads.
- **A failed load leaves a loaded resource.** Nothing stored, an empty or malformed document, or an unknown package: the resource counts as loaded, holds what was read before the problem, and is not read again until it is unloaded. Storing the document later changes nothing until then.
- **Who reports the failure.** In resolution, a document that could not be read at all adds one error of kind `IO` to its resource, after the loaded notification; a reader's own errors are not repeated. `Resource.load()` rejects in both cases, and for a missing document adds no error: the rejection is the report.
- **The holder reports nothing.** A reference that cannot be resolved keeps its proxy, whether its document is missing or has no object at the fragment, and no resource gains an error for it. The proxy is written back as it was read.
- **A malformed document still resolves** to what was read before the error, as on Java EMF.

## Where Sapwood differs from Java EMF

- **Order within one step.** Java EMF loads each document at the moment it meets the proxy. Sapwood loads everything a call needs first and then replaces the proxies in one synchronous pass (ADR 0004). When one call both loads a document and resolves a proxy that needed none, the notifications are the same but their order differs; the scenario marks that step `unordered`.
- **No handler for the URI.** Java EMF's default handler tries the URI as a URL. Sapwood has no default handler: `load()` rejects with `Unsupported` and the resource stays unloaded; resolution leaves the proxy and creates no resource. Not in the suite.

## Not done

- Saving through storage (`Resource.save()`) has no scenario; only unit tests cover it.
- A custom `ResourceSet.loader` that fails is treated like a failed read, without the `IO` kind; Java EMF has no counterpart.

## Consequences

- Code that looked in the holder's `errors` for unresolved references finds nothing there now; a proxy that is still a proxy after resolution is the sign, and the target resource's `errors` say why when its load failed. The specification's rule on unresolved references was reworded to say this (December 2026).
- A failed load is sticky. To try again, unload the resource first.

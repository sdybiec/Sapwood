import type { Resource } from "@emf-sapwood/core";

export const XMI_NS_URI = "http://www.omg.org/XMI";
export const XMI_2_1_NS_URI = "http://schema.omg.org/spec/XMI/2.1";
export const XSI_NS_URI = "http://www.w3.org/2001/XMLSchema-instance";

/**
 * What a resource keeps of the document it was read from, as Java EMF's XMI resource does: a save
 * without options writes the same encoding, XML version and XMI version again.
 */
export interface DocumentState {
  /** The encoding the document declared, in upper case; `UTF-8` when it declared none. */
  readonly encoding: string;
  readonly xmlVersion: "1.0" | "1.1";
  readonly xmiVersion: "2.0" | "2.1";
}

const states = new WeakMap<Resource, DocumentState>();

export function documentStateOf(resource: Resource): DocumentState | null {
  return states.get(resource) ?? null;
}

export function keepDocumentState(resource: Resource, state: DocumentState): void {
  states.set(resource, state);
}

/**
 * @sapwood/xmi — XMI for Sapwood for TypeScript, interchangeable with Java EMF.
 *
 * Phase 2 of the roadmap: the writer is here; the reader follows. What Java EMF writes is recorded
 * in the conformance suite's `xmi` scenarios, and this package is implemented to those recordings.
 */
export { loadXmi, rootNsURI } from "./reader.js";
export { XmlError } from "./xml.js";
export { createXmiFormat, ecoreFormat, saveXmi, xmiFormat, XMI_NS_URI, XSI_NS_URI, type XmiSaveOptions } from "./writer.js";

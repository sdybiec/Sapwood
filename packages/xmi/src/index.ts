/**
 * @emf-sapwood/xmi — XMI for Sapwood for TypeScript, interchangeable with Java EMF.
 *
 * Phase 2 of the roadmap: the writer and the reader. What Java EMF reads and writes is recorded
 * in the conformance suite's `xmi` scenarios, and this package is implemented to those recordings.
 */
export {
  type ExtensionAttribute,
  type ExtensionElement,
  type ExtensionInstruction,
  type ExtensionNode,
  type ExtensionText,
  xmiExtensions,
} from "./extensions.js";
export { loadXmi, rootNsURI, type XmiLoadOptions } from "./reader.js";
export { XmlError } from "./xml.js";
export { createXmiFormat, ecoreFormat, saveXmi, xmiFormat, XMI_NS_URI, XSI_NS_URI, type XmiSaveOptions } from "./writer.js";

/**
 * Sapwood for TypeScript: storage for resources. Handlers for `http(s)`, the browser's Origin
 * Private File System and IndexedDB, and the user's own files, added to a resource set's `URIConverter`. The in-memory
 * handler and the `URIHandler` interface are in `@emf-sapwood/core`. See docs/decisions/0050.
 */
export { HttpURIHandler, type HttpURIHandlerOptions } from "./http.js";
export {
  acceptAttribute,
  LocalFileHandler,
  type LocalFileHandle,
  type LocalFileHandlerOptions,
  type LocalFileOpenOptions,
  type LocalFilePlatform,
  type LocalFileSaveOptions,
  type LocalFileType,
} from "./local-files.js";
export { IndexedDBURIHandler, type IndexedDBURIHandlerOptions } from "./indexeddb.js";
export { OPFSURIHandler, type OPFSURIHandlerOptions } from "./opfs.js";
export { partitionFileName, partitionURI, TesseraStore, type TesseraStoreOptions } from "./tessera.js";

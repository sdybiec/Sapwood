/**
 * Sapwood for TypeScript: the sync client. It keeps resources in step with a server that speaks
 * the Sapwood Protocol, such as the Java reference server: local commands apply at once and wait
 * in a pending queue; changes from other clients arrive as change descriptions, and the pending
 * commands are re-executed on top of them.
 */
export {
  changeURI,
  SyncClient,
  SyncedResource,
  UpgradeRequired,
  type DropReason,
  type DroppedCommand,
  type OpenOptions,
  type SyncClientOptions,
  type UpgradedDocument,
  type UpgradeOptions,
} from "./client.js";
export {
  IndexedDBSyncCache,
  MemorySyncCache,
  type CachedCommand,
  type CachedResource,
  type IndexedDBSyncCacheOptions,
  type SyncCache,
} from "./cache.js";
export {
  PROTOCOL_VERSION,
  webSocketTransport,
  type ClientMessage,
  type RejectReason,
  type ServerMessage,
  type Transport,
  type UpgradeReport,
  type WebSocketLike,
} from "./protocol.js";

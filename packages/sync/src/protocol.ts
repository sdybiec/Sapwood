import type { JsonValue } from "@emf-sapwood/core";

/**
 * The version of the Sapwood Protocol this client speaks, sent in every `open` (the protocol
 * specification, ADR 0067). A server answers a version it does not speak with an `error`.
 */
export const PROTOCOL_VERSION = "0.1.0";

/**
 * The Sapwood Protocol's messages, as the reference server sends and reads them (ADR 0030;
 * docs/spec/sapwood-protocol.md). Each is one JSON object per WebSocket frame, with a `type`;
 * every message about a resource carries its `uri`.
 */
export type ClientMessage =
  | { type: "open"; uri: string; protocol: string; version?: number; nsURI?: string; hash?: string }
  | { type: "change"; uri: string; transaction: string; base: number; change: JsonValue }
  | { type: "close"; uri: string }
  | { type: "upgrade"; uri: string; target?: string; document?: JsonValue };

export type ServerMessage =
  | { type: "snapshot"; uri: string; version: number; document: JsonValue }
  | { type: "delta"; uri: string; version: number; changes: { version: number; change: JsonValue; transaction?: string }[] }
  | { type: "ack"; uri: string; transaction: string; version: number }
  | { type: "reject"; uri: string; transaction: string; reason: RejectReason; diagnostics: string[] }
  | { type: "remote"; uri: string; version: number; change: JsonValue; author: string }
  | { type: "upgrade-required"; uri: string; nsURI: string }
  | { type: "upgraded"; uri: string; nsURI: string; version?: number; document: JsonValue; report: UpgradeReport }
  | { type: "error"; message: string; uri?: string };

export type RejectReason = "conflict" | "validation" | "permission";

/** What Cambium did in an upgrade (ADR 0036): the steps it ran, and the problems its migrators recorded. */
export interface UpgradeReport {
  readonly steps: readonly { readonly from: string; readonly to: string }[];
  readonly problems: readonly { readonly severity: "error" | "warning"; readonly message: string }[];
}

/**
 * What the sync client needs of a connection: sending text and hearing text, and, where the
 * connection can tell, hearing that it closed. A standard `WebSocket` fits through
 * {@link webSocketTransport}; tests can script one by hand.
 */
export interface Transport {
  send(text: string): void;
  onMessage(listener: (text: string) => void): void;
  /** Hears that the connection closed or was lost; the client then works offline (ADR 0045). */
  onClose?(listener: () => void): void;
  close(): void;
}

/** The smallest part of a standard `WebSocket` that {@link webSocketTransport} uses. */
export interface WebSocketLike {
  send(text: string): void;
  close(): void;
  addEventListener(type: "message", listener: (event: { data: unknown }) => void): void;
}

/** A transport over an open WebSocket, such as the one built into browsers and Node.js 22. */
export function webSocketTransport(socket: WebSocketLike): Transport {
  return {
    send: (text) => socket.send(text),
    onMessage: (listener) => socket.addEventListener("message", (event) => listener(String(event.data))),
    onClose: (listener) => (socket as unknown as { addEventListener(type: "close", listener: () => void): void }).addEventListener("close", listener),
    close: () => socket.close(),
  };
}

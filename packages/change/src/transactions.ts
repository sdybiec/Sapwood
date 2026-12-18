import { SapwoodError, type EObject, type Resource, type ResourceSet } from "@emf-sapwood/core";
import type { ChangeDescription } from "./model.js";
import { ChangeRecorder } from "./recorder.js";

/** Hears each transaction start and end, as UI bindings do to deliver its changes once (ADR 0053). */
export interface TransactionListener {
  /** A transaction has started. */
  begin?(): void;
  /** The transaction has ended: committed, or rolled back and its changes taken back. */
  end?(committed: boolean): void;
}

/**
 * Batches changes into transactions: everything between `beginTransaction()` and `commit()`
 * becomes one `ChangeDescription`, which is one undo step and one message to send.
 *
 * Transactions do not nest and are Sapwood's own design; Java EMF's change model has no
 * counterpart. What a transaction records is what a `ChangeRecorder` records.
 */
export class Transactions {
  readonly #roots: readonly (ResourceSet | Resource | EObject)[];
  readonly #recorder = new ChangeRecorder();
  readonly #listeners: TransactionListener[] = [];

  /** Transactions over the given objects, resources and resource sets, and all they contain. */
  constructor(roots: Iterable<ResourceSet | Resource | EObject>) {
    this.#roots = [...roots];
  }

  get inTransaction(): boolean {
    return this.#recorder.isRecording;
  }

  /** Starts a transaction. A resource set's resources are taken as they are now. */
  beginTransaction(): void {
    if (this.inTransaction) {
      throw new SapwoodError("IllegalState", "a transaction is already open");
    }
    this.#recorder.beginRecording(this.#roots);
    for (const listener of [...this.#listeners]) {
      listener.begin?.();
    }
  }

  /** Hears every transaction's start and end from now on. Returns a function that stops it. */
  observe(listener: TransactionListener): () => void {
    this.#listeners.push(listener);
    return () => {
      const index = this.#listeners.indexOf(listener);
      if (index >= 0) {
        this.#listeners.splice(index, 1);
      }
    };
  }

  /** Ends the transaction and returns the description that takes its changes back. */
  commit(): ChangeDescription {
    const description = this.#end("commit");
    this.#ended(true);
    return description;
  }

  /** Ends the transaction and takes its changes back. */
  rollback(): void {
    const description = this.#end("roll back");
    try {
      description.apply();
    } finally {
      this.#ended(false);
    }
  }

  #ended(committed: boolean): void {
    for (const listener of [...this.#listeners]) {
      listener.end?.(committed);
    }
  }

  /**
   * Runs `body` as one transaction and returns its description. If `body` throws, the
   * changes it made are taken back and the error is thrown on.
   */
  run(body: () => void): ChangeDescription {
    this.beginTransaction();
    try {
      body();
    } catch (error) {
      this.rollback();
      throw error;
    }
    return this.commit();
  }

  #end(what: string): ChangeDescription {
    const description = this.#recorder.endRecording();
    if (description === null) {
      throw new SapwoodError("IllegalState", `no transaction is open to ${what}`);
    }
    return description;
  }
}

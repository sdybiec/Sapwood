import { SapwoodError, type EObject, type Resource, type ResourceSet } from "@emf-sapwood/core";
import type { ChangeDescription } from "./model.js";
import { ChangeRecorder } from "./recorder.js";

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
  }

  /** Ends the transaction and returns the description that takes its changes back. */
  commit(): ChangeDescription {
    return this.#end("commit");
  }

  /** Ends the transaction and takes its changes back. */
  rollback(): void {
    this.#end("roll back").apply();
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

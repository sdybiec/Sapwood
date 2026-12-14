import type { Command } from "./command.js";

/** Told when a command stack changes: a command is executed, undone or redone, or the stack is flushed. */
export type CommandStackListener = (stack: CommandStack) => void;

/**
 * Linear undo and redo, as Java EMF's `BasicCommandStack`. Executing a command drops what could be
 * redone. A save point tells whether the model has changed since it was last saved.
 */
export class CommandStack {
  readonly #done: Command[] = [];
  readonly #undone: Command[] = [];
  readonly #listeners: CommandStackListener[] = [];
  #mostRecent: Command | null = null;
  // The command on top of the undo stack when the model was saved; undefined for "never saved".
  #savePoint: Command | null | undefined = null;

  /**
   * Executes a command and makes it the one to undo. A command that cannot execute is disposed
   * and the stack is left as it is.
   */
  execute(command: Command): void {
    if (!command.canExecute()) {
      command.dispose();
      return;
    }
    command.execute();
    for (const dropped of this.#undone.splice(0)) {
      if (dropped === this.#savePoint) {
        this.#savePoint = undefined;
      }
      dropped.dispose();
    }
    this.#done.push(command);
    this.#mostRecent = command;
    this.#changed();
  }

  canUndo(): boolean {
    const top = this.undoCommand;
    return top !== null && top.canUndo();
  }

  undo(): void {
    if (!this.canUndo()) {
      return;
    }
    const command = this.#done.pop() as Command;
    command.undo();
    this.#undone.push(command);
    this.#mostRecent = command;
    this.#changed();
  }

  canRedo(): boolean {
    return this.#undone.length > 0;
  }

  redo(): void {
    if (!this.canRedo()) {
      return;
    }
    const command = this.#undone.pop() as Command;
    command.redo();
    this.#done.push(command);
    this.#mostRecent = command;
    this.#changed();
  }

  /** The command `undo` would take back, or null. */
  get undoCommand(): Command | null {
    return this.#done.at(-1) ?? null;
  }

  /** The command `redo` would do again, or null. */
  get redoCommand(): Command | null {
    return this.#undone.at(-1) ?? null;
  }

  /** The command last executed, undone or redone, or null. */
  get mostRecentCommand(): Command | null {
    return this.#mostRecent;
  }

  /** Forgets every command, disposing them, and takes the model as saved. */
  flush(): void {
    for (const command of [...this.#done, ...this.#undone]) {
      command.dispose();
    }
    this.#done.length = 0;
    this.#undone.length = 0;
    this.#mostRecent = null;
    this.#savePoint = null;
    this.#changed();
  }

  /** Marks the model as saved as it is now. */
  saveIsDone(): void {
    this.#savePoint = this.undoCommand;
  }

  /** Whether the model has changed since it was last saved, by the commands on this stack. */
  get isSaveNeeded(): boolean {
    return this.undoCommand !== this.#savePoint;
  }

  addCommandStackListener(listener: CommandStackListener): void {
    this.#listeners.push(listener);
  }

  removeCommandStackListener(listener: CommandStackListener): void {
    const index = this.#listeners.indexOf(listener);
    if (index >= 0) {
      this.#listeners.splice(index, 1);
    }
  }

  #changed(): void {
    for (const listener of [...this.#listeners]) {
      listener(this);
    }
  }
}

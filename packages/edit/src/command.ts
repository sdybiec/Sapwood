import { ChangeRecorder, type ChangeDescription } from "@emf-sapwood/change";
import { SapwoodError, type EObject, type Resource, type ResourceSet } from "@emf-sapwood/core";

/**
 * A change to a model that can be checked, done, undone and redone, as Java EMF's `Command`.
 * Commands are what an editing domain runs: each one is one undo step.
 */
export interface Command {
  /** Whether the command can be executed now. */
  canExecute(): boolean;
  /** Does the command. Call it only once, and only when `canExecute()` is true. */
  execute(): void;
  /** Whether the command can be undone once it has been executed. */
  canUndo(): boolean;
  /** Takes back what `execute` or `redo` did. */
  undo(): void;
  /** Does again what `undo` took back. */
  redo(): void;
  /** What the command made or acted on, for a caller to use next. */
  readonly result: readonly unknown[];
  /** What a user interface should select or show after the command. */
  readonly affectedObjects: readonly unknown[];
  readonly label: string;
  readonly description: string;
  /** Lets go of what the command holds; it is not used again. */
  dispose(): void;
  /** A compound of this command followed by `command`. */
  chain(command: Command): Command;
}

/**
 * The resources and objects a command's changes are recorded on: the domain's resource set, and
 * any object it changes that is in no resource.
 */
export interface RecordingScope {
  readonly resourceSet: ResourceSet;
}

/**
 * A command whose undo is recorded, not written: `doExecute` changes the model while a
 * `ChangeRecorder` watches, and undo and redo apply the recorded description. A command only
 * says what it does; taking it back comes for free.
 */
export abstract class RecordingCommand implements Command {
  readonly label: string;
  readonly description: string;
  readonly #scope: RecordingScope | null;
  #prepared: boolean | undefined;
  #change: ChangeDescription | null = null;
  #executed = false;

  constructor(scope: RecordingScope | null, label = "", description = "") {
    this.#scope = scope;
    this.label = label;
    this.description = description;
  }

  /** Whether the command can run, worked out once, the first time it is asked. */
  protected abstract prepare(): boolean;

  /** Changes the model. Called once, while the changes are recorded. */
  protected abstract doExecute(): void;

  /** The objects to record on besides the resource set: those the command changes or moves. */
  protected objectsToRecord(): Iterable<EObject> {
    return [];
  }

  canExecute(): boolean {
    if (this.#prepared === undefined) {
      this.#prepared = this.prepare();
    }
    return this.#prepared;
  }

  canUndo(): boolean {
    return true;
  }

  execute(): void {
    if (this.#executed) {
      throw new SapwoodError("IllegalState", "the command has already been executed");
    }
    const recorder = new ChangeRecorder();
    recorder.beginRecording(this.#roots());
    try {
      this.doExecute();
    } finally {
      this.#change = recorder.endRecording();
      this.#executed = true;
    }
  }

  undo(): void {
    this.#recorded("undo").applyAndReverse();
  }

  redo(): void {
    this.#recorded("redo").applyAndReverse();
  }

  get result(): readonly unknown[] {
    return [];
  }

  get affectedObjects(): readonly unknown[] {
    return this.result;
  }

  dispose(): void {
    this.#change = null;
  }

  chain(command: Command): Command {
    return new CompoundCommand([this, command], this.label, this.description);
  }

  #recorded(what: string): ChangeDescription {
    if (this.#change === null) {
      throw new SapwoodError("IllegalState", `the command has nothing to ${what}`);
    }
    return this.#change;
  }

  #roots(): (ResourceSet | Resource | EObject)[] {
    const roots: (ResourceSet | Resource | EObject)[] = [];
    if (this.#scope !== null) {
      roots.push(this.#scope.resourceSet);
    }
    const seen = new Set<EObject>();
    for (const object of this.objectsToRecord()) {
      let root = object;
      while (root.eContainer() !== null) {
        root = root.eContainer() as EObject;
      }
      const resource = root.eResource();
      if (resource !== null && this.#scope !== null && resource.resourceSet === this.#scope.resourceSet) {
        continue;
      }
      if (!seen.has(root)) {
        seen.add(root);
        roots.push(resource ?? root);
      }
    }
    return roots;
  }
}

/**
 * Commands run one after another as one, as Java EMF's `CompoundCommand`. It can execute when
 * every command in it can; undo takes them back in reverse order.
 */
export class CompoundCommand implements Command {
  readonly label: string;
  readonly description: string;
  readonly #commands: Command[];

  constructor(commands: Iterable<Command> = [], label = "", description = "") {
    this.#commands = [...commands];
    this.label = label;
    this.description = description;
  }

  /** The commands, in the order they run. */
  get commands(): readonly Command[] {
    return this.#commands;
  }

  get isEmpty(): boolean {
    return this.#commands.length === 0;
  }

  /** Adds a command to run after the others. */
  append(command: Command): void {
    this.#commands.push(command);
  }

  canExecute(): boolean {
    return this.#commands.length > 0 && this.#commands.every((command) => command.canExecute());
  }

  canUndo(): boolean {
    return this.#commands.every((command) => command.canUndo());
  }

  execute(): void {
    for (const command of this.#commands) {
      command.execute();
    }
  }

  undo(): void {
    for (const command of [...this.#commands].reverse()) {
      command.undo();
    }
  }

  redo(): void {
    for (const command of this.#commands) {
      command.redo();
    }
  }

  get result(): readonly unknown[] {
    return this.#commands.flatMap((command) => command.result);
  }

  get affectedObjects(): readonly unknown[] {
    return this.#commands.flatMap((command) => command.affectedObjects);
  }

  dispose(): void {
    for (const command of this.#commands) {
      command.dispose();
    }
  }

  chain(command: Command): Command {
    this.append(command);
    return this;
  }
}

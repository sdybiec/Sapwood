import type { EObject, Resource, ResourceSet } from "@emf-sapwood/core";
import type { Command } from "./command.js";
import { CommandStack } from "./command-stack.js";

/**
 * Where a model is edited, as Java EMF's `EditingDomain`: a resource set, the command stack that
 * every edit goes through, and the resources that must not be changed.
 */
export class EditingDomain {
  readonly resourceSet: ResourceSet;
  readonly commandStack: CommandStack;
  readonly #readOnly = new Map<Resource, boolean>();

  constructor(resourceSet: ResourceSet, commandStack: CommandStack = new CommandStack()) {
    this.resourceSet = resourceSet;
    this.commandStack = commandStack;
  }

  /**
   * Whether a resource must not be changed: as marked with `setReadOnly`, or else whether it was
   * loaded read-only, as an older version is.
   */
  isReadOnly(resource: Resource | null): boolean {
    if (resource === null) {
      return false;
    }
    return this.#readOnly.get(resource) ?? resource.isReadOnly;
  }

  /** Marks a resource as read-only, or not, for the commands of this domain. */
  setReadOnly(resource: Resource, readOnly: boolean): void {
    this.#readOnly.set(resource, readOnly);
  }

  /** Whether an object is in a read-only resource. */
  isReadOnlyObject(object: EObject): boolean {
    return this.isReadOnly(object.eResource());
  }

  /** Runs a command on the command stack, if it can execute. */
  execute(command: Command): void {
    this.commandStack.execute(command);
  }
}

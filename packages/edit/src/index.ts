/**
 * Sapwood for TypeScript: the editing domain. Commands change a model, a command stack undoes
 * and redoes them, and an editing domain ties them to a resource set. Undo is recorded, not
 * written: each command runs inside a change recorder, so any command, custom ones included,
 * can be taken back. Validation checks a model with Java EMF's built-in checks and constraints
 * written in TypeScript. Shaped like Java EMF.Edit and checked against traces recorded on it.
 */
export { CompoundCommand, RecordingCommand, type Command, type RecordingScope } from "./command.js";
export { CommandStack, type CommandStackListener } from "./command-stack.js";
export {
  AddCommand,
  DeleteCommand,
  MoveCommand,
  NO_INDEX,
  RemoveCommand,
  ReplaceCommand,
  SetCommand,
  UNSET_VALUE,
} from "./commands.js";
export { EditingDomain } from "./domain.js";
export {
  Diagnostician,
  ECORE_DIAGNOSTIC_SOURCE,
  EObjectDiagnosticCode,
  globalValidators,
  validate,
  ValidatorRegistry,
  type Constraint,
  type ConstraintContext,
  type ConstraintOptions,
  type Diagnostic,
  type Severity,
} from "./validation.js";

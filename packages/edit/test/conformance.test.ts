import { xmiSteps } from "../../xmi/test/xmi-steps.js";
import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import type { Step, StepContext } from "../../core/test/conformance/runner.js";
import type { EObject, EStructuralFeature } from "@sapwood/core";
import {
  AddCommand,
  CompoundCommand,
  DeleteCommand,
  EditingDomain,
  MoveCommand,
  NO_INDEX,
  RemoveCommand,
  ReplaceCommand,
  SetCommand,
  UNSET_VALUE,
  validate,
  type Command,
  type Diagnostic,
} from "../src/index.js";

// The scenarios marked `"requires": "edit"` run here, on the core's conformance runner, with the
// steps this package brings. As on the Java side, a scenario has one editing domain, made on
// first use, and commands are kept by the names the scenario gives them.
interface EditState {
  domain: EditingDomain;
  commands: Map<string, Command>;
  names: Map<Command, string>;
  changes: number;
}

function state(context: StepContext): EditState {
  let found = context.state.get("edit") as EditState | undefined;
  if (found === undefined) {
    const domain = new EditingDomain(context.resourceSet);
    const created: EditState = { domain, commands: new Map(), names: new Map(), changes: 0 };
    domain.commandStack.addCommandStackListener(() => {
      created.changes++;
    });
    context.state.set("edit", created);
    found = created;
  }
  return found;
}

function named(context: StepContext, name: unknown): Command {
  const command = state(context).commands.get(name as string);
  if (command === undefined) {
    throw new Error(`unknown command ${String(name)}`);
  }
  return command;
}

function nameOf(context: StepContext, command: Command | null): string | null {
  return command === null ? null : (state(context).names.get(command) ?? null);
}

function feature(owner: EObject, step: Step): EStructuralFeature {
  const found = owner.eClass().getEStructuralFeature(step["feature"] as string);
  if (found === null) {
    throw new Error(`unknown feature ${String(step["feature"])}`);
  }
  return found;
}

function command(step: Step, context: StepContext): Command {
  const { domain } = state(context);
  const kind = step["kind"] as string;
  if (kind === "compound") {
    return new CompoundCommand((step["commands"] as string[]).map((name) => named(context, name)));
  }
  if (kind === "delete") {
    return new DeleteCommand(domain, context.decode(step["values"]) as EObject[]);
  }
  const owner = context.object(step["target"] as string);
  const changed = feature(owner, step);
  const index = (step["index"] as number | undefined) ?? NO_INDEX;
  const all = (): unknown[] => context.decode(step["values"], changed) as unknown[];
  switch (kind) {
    case "set": {
      let value: unknown;
      if (step["unset"] === true) {
        value = UNSET_VALUE;
      } else if (changed.many && step["index"] === undefined) {
        value = all();
      } else {
        value = context.decode(step["value"], changed);
      }
      return new SetCommand(domain, owner, changed, value, index);
    }
    case "add":
      return new AddCommand(domain, owner, changed, all(), index);
    case "remove":
      return new RemoveCommand(domain, owner, changed, all());
    case "move":
      return new MoveCommand(domain, owner, changed, context.decode(step["value"], changed), index);
    case "replace":
      return new ReplaceCommand(domain, owner, changed, context.decode(step["value"], changed), all());
    default:
      throw new Error(`unknown command kind ${kind}`);
  }
}

defineConformanceTests("edit", {
  // Scenarios that build their models from XMI documents, such as two that refer to each other.
  ...xmiSteps,
  command: (step, context) => {
    const made = command(step, context);
    const name = step["as"] as string;
    state(context).commands.set(name, made);
    state(context).names.set(made, name);
    return { canExecute: made.canExecute() };
  },
  commandState: (step, context) => {
    const found = named(context, step["command"]);
    return {
      canExecute: found.canExecute(),
      canUndo: found.canUndo(),
      result: context.encode([...found.result]),
      affectedObjects: context.encode([...found.affectedObjects]),
    };
  },
  stackExecute: (step, context) => {
    state(context).domain.commandStack.execute(named(context, step["command"]));
    return undefined;
  },
  stackUndo: (_step, context) => {
    state(context).domain.commandStack.undo();
    return undefined;
  },
  stackRedo: (_step, context) => {
    state(context).domain.commandStack.redo();
    return undefined;
  },
  saveIsDone: (_step, context) => {
    state(context).domain.commandStack.saveIsDone();
    return undefined;
  },
  flush: (_step, context) => {
    state(context).domain.commandStack.flush();
    return undefined;
  },
  stackState: (_step, context) => {
    const edit = state(context);
    const stack = edit.domain.commandStack;
    const result = {
      canUndo: stack.canUndo(),
      canRedo: stack.canRedo(),
      isSaveNeeded: stack.isSaveNeeded,
      undoCommand: nameOf(context, stack.undoCommand),
      redoCommand: nameOf(context, stack.redoCommand),
      mostRecentCommand: nameOf(context, stack.mostRecentCommand),
      changes: edit.changes,
    };
    edit.changes = 0;
    return result;
  },
  validate: async (step, context) => encodeDiagnostic(await validate(context.object(step["target"] as string)), context),
  setReadOnly: (step, context) => {
    state(context).domain.setReadOnly(context.resource(step["resource"] as string), step["readOnly"] as boolean);
    return undefined;
  },
});


/** A diagnosis as traces hold it: without its message, which names objects differently in Java EMF. */
function encodeDiagnostic(diagnostic: Diagnostic, context: StepContext): unknown {
  return {
    severity: diagnostic.severity,
    source: diagnostic.source,
    code: diagnostic.code,
    data: diagnostic.data.map((datum) => context.encode(datum)),
    children: diagnostic.children.map((child) => encodeDiagnostic(child, context)),
  };
}

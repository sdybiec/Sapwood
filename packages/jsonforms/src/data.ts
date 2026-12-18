import {
  create,
  type EAttribute,
  type EEnum,
  SapwoodError,
  type EClass,
  type EDataType,
  type EFactory,
  type EList,
  type EObject,
  type EReference,
  type EStructuralFeature,
} from "@emf-sapwood/core";
import { CompoundCommand, SetCommand, UNSET_VALUE, type Command, type EditingDomain } from "@emf-sapwood/edit";
import { formFeatures, formKind } from "./schema.js";

/** Form data: the JSON object JSON Forms edits, shaped as `jsonSchema` describes it. */
export type FormData = { [property: string]: FormValue };
export type FormValue = string | number | boolean | null | FormData | FormValue[];

/**
 * The form data of `object`: one property per feature the form shows, for the features that are
 * set (lists always). Values are written as `jsonSchema` says; a value of a data type with no
 * conversion is left out.
 */
export function formData(object: EObject): FormData {
  const data: FormData = {};
  for (const feature of formFeatures(object.eClass())) {
    const name = feature.name ?? "";
    if (feature.many) {
      data[name] = (object.eGet(feature) as EList<unknown>)
        .toArray()
        .map((value) => encode(feature, value))
        .filter((value): value is FormValue => value !== undefined);
    } else if (object.eIsSet(feature)) {
      const value = encode(feature, object.eGet(feature));
      if (value !== undefined && value !== null) {
        data[name] = value;
      }
    }
  }
  return data;
}

function encode(feature: EStructuralFeature, value: unknown): FormValue | undefined {
  if (value === null || value === undefined) {
    return null;
  }
  switch (formKind(feature)) {
    case "object":
      return formData(value as EObject);
    case "enum":
      return (value as { literal: string }).literal;
    case "literal": {
      try {
        return factoryOf(feature).convertToString(dataTypeOf(feature), value);
      } catch {
        return undefined;
      }
    }
    default:
      return value as FormValue;
  }
}

export interface ApplyFormDataOptions {
  /** The command's label on the command stack; default "Edit". */
  readonly label?: string;
}

/**
 * Makes `object` match `data`, as JSON Forms gives it in its change events (ADR 0061). Only the
 * features whose value differs change; a property left out of `data` unsets its feature. A
 * contained object is updated in place, and list elements are matched by position: extra ones are
 * created, missing ones removed. Read-only features are never changed.
 *
 * With an editing domain the changes run as one command on its command stack, so one Undo takes
 * back the whole edit; without one they are made directly. Apply only data JSON Forms reports no
 * errors for: a value the model cannot hold throws `IllegalArgument` before anything changes.
 * Answers whether anything changed.
 */
export function applyFormData(
  object: EObject,
  data: FormData,
  domain: EditingDomain | null = null,
  options: ApplyFormDataOptions = {},
): boolean {
  const commands: Command[] = [];
  collect(object, data, domain, commands);
  if (commands.length === 0) {
    return false;
  }
  const command = new CompoundCommand(commands, options.label ?? "Edit");
  if (domain !== null) {
    domain.execute(command);
  } else if (command.canExecute()) {
    command.execute();
  } else {
    throw new SapwoodError("IllegalState", "the form's changes cannot be made");
  }
  return true;
}

function collect(object: EObject, data: FormData, domain: EditingDomain | null, commands: Command[]): void {
  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    throw new SapwoodError("IllegalArgument", `form data for '${object.eClass().name}' is not an object`);
  }
  for (const feature of formFeatures(object.eClass())) {
    if (!feature.changeable) {
      continue;
    }
    const name = feature.name ?? "";
    const value = Object.hasOwn(data, name) ? data[name] : undefined;
    if (value === undefined || (value === null && !feature.many)) {
      if (object.eIsSet(feature)) {
        commands.push(new SetCommand(domain, object, feature, UNSET_VALUE));
      }
    } else if (formKind(feature) === "object") {
      collectContained(object, feature as EReference, value, domain, commands);
    } else if (feature.many) {
      const values = list(feature, value).map((entry) => decode(feature, entry));
      const current = (object.eGet(feature) as EList<unknown>).toArray();
      if (values.length !== current.length || values.some((entry, i) => !same(entry, current[i]))) {
        commands.push(new SetCommand(domain, object, feature, values));
      }
    } else {
      const decoded = decode(feature, value);
      if (!object.eIsSet(feature) || !same(decoded, object.eGet(feature))) {
        commands.push(new SetCommand(domain, object, feature, decoded));
      }
    }
  }
}

function collectContained(
  object: EObject,
  reference: EReference,
  value: FormValue,
  domain: EditingDomain | null,
  commands: Command[],
): void {
  const type = reference.eReferenceType as EClass;
  if (!reference.many) {
    const current = object.eGet(reference) as EObject | null;
    if (current !== null) {
      collect(current, value as FormData, domain, commands);
    } else {
      commands.push(new SetCommand(domain, object, reference, fresh(type, value as FormData)));
    }
    return;
  }
  const entries = list(reference, value);
  const current = (object.eGet(reference) as EList<EObject>).toArray();
  const kept = current.slice(0, entries.length);
  kept.forEach((child, i) => collect(child, entries[i] as FormData, domain, commands));
  if (entries.length !== current.length) {
    const added = entries.slice(current.length).map((entry) => fresh(type, entry as FormData));
    commands.push(new SetCommand(domain, object, reference, [...kept, ...added]));
  }
}

/** A new object filled from form data; it is not yet in the model, so it is filled directly. */
function fresh(type: EClass, data: FormData): EObject {
  const object = create(type);
  const commands: Command[] = [];
  collect(object, data, null, commands);
  for (const command of commands) {
    command.execute();
  }
  return object;
}

function list(feature: EStructuralFeature, value: FormValue): FormValue[] {
  if (!Array.isArray(value)) {
    throw new SapwoodError("IllegalArgument", `'${feature.name}' takes a list`);
  }
  return value;
}

function decode(feature: EStructuralFeature, value: FormValue): unknown {
  const wrong = (): SapwoodError =>
    new SapwoodError("IllegalArgument", `'${JSON.stringify(value)}' is not a value of '${feature.name}'`);
  switch (formKind(feature)) {
    case "string":
      if (typeof value !== "string") throw wrong();
      return value;
    case "boolean":
      if (typeof value !== "boolean") throw wrong();
      return value;
    case "integer":
      if (typeof value !== "number" || !Number.isInteger(value)) throw wrong();
      return value;
    case "number":
      if (typeof value !== "number") throw wrong();
      return value;
    case "enum": {
      const literal = typeof value === "string" ? (dataTypeOf(feature) as EEnum).getEEnumLiteralByLiteral(value) : null;
      if (literal === null) throw wrong();
      return literal;
    }
    default: {
      if (typeof value !== "string") throw wrong();
      try {
        return factoryOf(feature).createFromString(dataTypeOf(feature), value);
      } catch {
        throw wrong();
      }
    }
  }
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) {
    return true;
  }
  if (typeof a === "number" && typeof b === "number") {
    return Number.isNaN(a) && Number.isNaN(b);
  }
  if (a instanceof Date && b instanceof Date) {
    return a.getTime() === b.getTime();
  }
  if (a !== null && b !== null && typeof a === "object" && typeof b === "object" && "equals" in a) {
    return (a as { equals(other: unknown): boolean }).equals(b);
  }
  return false;
}

function dataTypeOf(feature: EStructuralFeature): EDataType {
  return (feature as EAttribute).eAttributeType as EDataType;
}

function factoryOf(feature: EStructuralFeature): EFactory {
  return dataTypeOf(feature).ePackage?.eGet("eFactoryInstance") as EFactory;
}

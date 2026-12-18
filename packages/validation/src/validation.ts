import {
  EAttribute,
  EClass,
  EDataType,
  EFactory,
  EReference,
  SapwoodError,
  type EList,
  type EObject,
  type EStructuralFeature,
} from "@emf-sapwood/core";

/** How serious a diagnostic is, from least to most. */
export type Severity = "ok" | "info" | "warning" | "error" | "cancel";

const RANK: Record<Severity, number> = { ok: 0, info: 1, warning: 2, error: 3, cancel: 4 };

/**
 * A validation result: a tree whose root is the diagnosis of the object validated and whose
 * children are the problems found. `data` holds what a problem is about: the object first, then
 * the feature, values and objects concerned. The root's severity is the most serious of its
 * children's.
 */
export interface Diagnostic {
  readonly severity: Severity;
  /** Who reported it: {@link ECORE_DIAGNOSTIC_SOURCE} for the built-in checks. */
  readonly source: string;
  /** What kind of problem it is, within its source; see {@link EObjectDiagnosticCode}. */
  readonly code: number;
  readonly message: string;
  readonly data: readonly unknown[];
  readonly children: readonly Diagnostic[];
}

/**
 * The source of the built-in checks' diagnostics. It is the one Java EMF gives them, so that a
 * diagnostic from the reference server and one made here read the same.
 */
export const ECORE_DIAGNOSTIC_SOURCE = "org.eclipse.emf.ecore";

/** The codes of the built-in checks, as Java EMF numbers them (recorded, `validation/*`). */
export const EObjectDiagnosticCode = {
  /** A required feature is not set, or a many-valued one holds too few or too many values. */
  MULTIPLICITY: 1,
  /** An object in a resource refers to an object that is in no resource. */
  REFERENCE_NOT_CONTAINED: 3,
  /** A proxy that cannot be resolved. */
  PROXY_UNRESOLVED: 4,
  /** A reference with an opposite holds an object whose opposite does not point back. */
  OPPOSITE_NOT_PAIRED: 16,
  /** Checking the object failed, such as a proxy that resolves to an object of the wrong type. */
  EXCEPTION: -1,
  /** Another object of the same resource, earlier in it, has the same ID. */
  ID_NOT_UNIQUE: 12,
  /** An earlier value of a reference with keys has the same key. */
  KEY_NOT_UNIQUE: 13,
} as const;

/** What a constraint uses to report problems with the object it checks. */
export interface ConstraintContext {
  error(message: string, ...data: unknown[]): void;
  warning(message: string, ...data: unknown[]): void;
  info(message: string, ...data: unknown[]): void;
}

/** A check that the instances of a class, and of its subclasses, must pass. */
export type Constraint = (object: EObject, context: ConstraintContext) => void;

export interface ConstraintOptions {
  /** The source of the constraint's diagnostics; "sapwood" when absent. */
  readonly source?: string;
  /** The code of the constraint's diagnostics; 0 when absent. */
  readonly code?: number;
}

interface Registered {
  readonly constraint: Constraint;
  readonly source: string;
  readonly code: number;
}

/**
 * Constraints written in TypeScript, by class. A constraint added for a class also applies to its
 * subclasses. Validation runs the built-in checks first, then an object's constraints: those of
 * its supertypes before those of its own class, each class's in the order they were added.
 */
export class ValidatorRegistry {
  readonly #constraints = new Map<EClass, Registered[]>();

  addConstraint(eClass: EClass, constraint: Constraint, options: ConstraintOptions = {}): void {
    const list = this.#constraints.get(eClass) ?? [];
    list.push({ constraint, source: options.source ?? "sapwood", code: options.code ?? 0 });
    this.#constraints.set(eClass, list);
  }

  removeConstraint(eClass: EClass, constraint: Constraint): boolean {
    const list = this.#constraints.get(eClass);
    const index = list?.findIndex((r) => r.constraint === constraint) ?? -1;
    if (list === undefined || index < 0) {
      return false;
    }
    list.splice(index, 1);
    return true;
  }

  /** @internal The constraints that apply to instances of a class. */
  constraintsFor(eClass: EClass): readonly Registered[] {
    const found: Registered[] = [];
    for (const type of [...eClass.eAllSuperTypes, eClass]) {
      found.push(...(this.#constraints.get(type) ?? []));
    }
    return found;
  }
}

/** The registry {@link Diagnostician}s use when given none. */
export const globalValidators = new ValidatorRegistry();

/**
 * Validates an object and everything it contains, as Java EMF's `Diagnostician` does: objects in
 * content order, and for each one the multiplicity, proxy, reference, ID and key checks, in that
 * order, then its constraints. It resolves the proxies the objects hold first, through their
 * resource set, so it is asynchronous; a proxy that cannot be resolved is reported.
 */
export class Diagnostician {
  readonly #registry: ValidatorRegistry;

  constructor(registry: ValidatorRegistry = globalValidators) {
    this.#registry = registry;
  }

  async validate(object: EObject): Promise<Diagnostic> {
    const children: Diagnostic[] = [];
    for (const each of [object, ...object.eAllContents()]) {
      try {
        await this.#resolve(each);
      } catch (e) {
        // As recorded (`validation/wrong-type`), a failure while checking an object, such as a
        // proxy that resolves to an object of the wrong type, is reported as an error that
        // carries it, and the object's other checks are not made.
        if (!(e instanceof SapwoodError)) {
          throw e;
        }
        children.push({
          severity: "error",
          source: ECORE_DIAGNOSTIC_SOURCE,
          code: EObjectDiagnosticCode.EXCEPTION,
          message: `Checking ${label(each)} failed: ${e.message}`,
          data: [each, e],
          children: [],
        });
        continue;
      }
      children.push(...this.#check(each));
    }
    const severity = children.reduce<Severity>((most, c) => (RANK[c.severity] > RANK[most] ? c.severity : most), "ok");
    return {
      severity,
      source: ECORE_DIAGNOSTIC_SOURCE,
      code: 0,
      message: `Diagnosis of ${label(object)}`,
      data: [object],
      children,
    };
  }

  /** Resolves, in place, the proxies the object's cross references hold. */
  async #resolve(object: EObject): Promise<void> {
    const resourceSet = object.eResource()?.resourceSet ?? null;
    if (resourceSet === null) {
      return;
    }
    for (const reference of crossReferences(object)) {
      if (reference.resolveProxies && values(object, reference).some((v) => v.eIsProxy())) {
        await resourceSet.resolveFeature(object, reference);
      }
    }
  }

  #check(object: EObject): Diagnostic[] {
    const found: Diagnostic[] = [];
    const error = (code: number, message: string, data: unknown[]): void => {
      found.push({ severity: "error", source: ECORE_DIAGNOSTIC_SOURCE, code, message, data, children: [] });
    };
    const eClass = object.eClass();

    for (const feature of eClass.eAllStructuralFeatures) {
      const problem = multiplicity(object, feature);
      if (problem !== null) {
        error(EObjectDiagnosticCode.MULTIPLICITY, problem, [object, feature]);
      }
    }

    const references = crossReferences(object);
    for (const reference of references) {
      for (const value of values(object, reference)) {
        if (value.eIsProxy()) {
          error(
            EObjectDiagnosticCode.PROXY_UNRESOLVED,
            `The feature '${reference.name}' of ${label(object)} holds a proxy that cannot be resolved: ${String(value.eProxyURI())}`,
            [object, reference, value],
          );
        }
      }
    }
    for (const reference of references) {
      const opposite = reference.eOpposite;
      if (opposite === null) {
        continue;
      }
      for (const value of values(object, reference)) {
        if (value.eIsProxy()) {
          continue;
        }
        const back = value.eGet(opposite);
        const paired = opposite.many ? (back as EList<EObject>).toArray().includes(object) : back === object;
        if (!paired) {
          error(
            EObjectDiagnosticCode.OPPOSITE_NOT_PAIRED,
            `The feature '${reference.name}' of ${label(object)} refers to ${label(value)}, whose '${opposite.name}' does not refer back`,
            [object, reference, value, opposite],
          );
        }
      }
    }
    if (object.eResource() !== null) {
      for (const reference of references) {
        for (const value of values(object, reference)) {
          if (!value.eIsProxy() && value.eResource() === null) {
            error(
              EObjectDiagnosticCode.REFERENCE_NOT_CONTAINED,
              `The feature '${reference.name}' of ${label(object)} refers to ${label(value)}, which is in no resource`,
              [object, reference, value],
            );
          }
        }
      }
    }

    const id = idOf(object);
    const resource = object.eResource();
    if (id !== null && resource !== null) {
      const other = resource.getEObject(id);
      if (other !== null && other !== object) {
        error(EObjectDiagnosticCode.ID_NOT_UNIQUE, `The ID '${id}' of ${label(object)} is also the ID of ${label(other)}`, [object, other, id]);
      }
    }

    for (const feature of eClass.eAllStructuralFeatures) {
      if (!(feature instanceof EReference) || !feature.many || !object.eIsSet(feature)) {
        continue;
      }
      const keys = (feature.eGet("eKeys") as EList<EAttribute>).toArray();
      if (keys.length === 0) {
        continue;
      }
      const seen = new Map<string, EObject>();
      for (const value of values(object, feature)) {
        const key = JSON.stringify(keys.map((attribute) => literal(value, attribute)));
        const earlier = seen.get(key);
        if (earlier !== undefined) {
          error(
            EObjectDiagnosticCode.KEY_NOT_UNIQUE,
            `The feature '${feature.name}' of ${label(object)} holds ${label(value)} with the same key as ${label(earlier)}`,
            [object, feature, value, earlier],
          );
        }
        seen.set(key, value);
      }
    }

    for (const { constraint, source, code } of this.#registry.constraintsFor(eClass)) {
      const report = (severity: Severity) => (message: string, ...data: unknown[]) => {
        found.push({ severity, source, code, message, data: [object, ...data], children: [] });
      };
      constraint(object, { error: report("error"), warning: report("warning"), info: report("info") });
    }
    return found;
  }
}

/** Validates with the {@link globalValidators}. */
export function validate(object: EObject): Promise<Diagnostic> {
  return new Diagnostician().validate(object);
}

function multiplicity(object: EObject, feature: EStructuralFeature): string | null {
  const name = `The feature '${feature.name}' of ${label(object)}`;
  if (feature.many) {
    const size = object.eIsSet(feature) ? (object.eGet(feature) as EList<unknown>).size : 0;
    if (size < feature.lowerBound) {
      return `${name} has ${size} values and must have at least ${feature.lowerBound}`;
    }
    if (feature.upperBound >= 0 && size > feature.upperBound) {
      return `${name} has ${size} values and may have at most ${feature.upperBound}`;
    }
    return null;
  }
  return feature.lowerBound >= 1 && !object.eIsSet(feature) ? `${name} is required and not set` : null;
}

/** The references an object refers to other objects through, without containing them. */
function crossReferences(object: EObject): EReference[] {
  return object
    .eClass()
    .eAllStructuralFeatures.filter(
      (f): f is EReference => f instanceof EReference && !f.containment && !f.container && !f.derived && object.eIsSet(f),
    );
}

function values(object: EObject, reference: EReference): EObject[] {
  const value = object.eGet(reference);
  if (reference.many) {
    return (value as EList<EObject>).toArray();
  }
  return value === null || value === undefined ? [] : [value as EObject];
}

function literal(object: EObject, attribute: EAttribute): string | null {
  const value = object.eGet(attribute);
  if (value === null || value === undefined) {
    return null;
  }
  const type = attribute.eAttributeType;
  const factory = type instanceof EDataType ? (type.ePackage?.eGet("eFactoryInstance") as EFactory | null) : null;
  return factory === null || factory === undefined ? String(value) : factory.convertToString(type as EDataType, value);
}

function idOf(object: EObject): string | null {
  const attribute = object.eClass().eIDAttribute;
  return attribute === null || !object.eIsSet(attribute) ? null : literal(object, attribute);
}

function label(object: EObject): string {
  const resource = object.eResource();
  const where = resource === null ? "" : `${resource.uri.toString()}#${resource.getURIFragment(object)}`;
  return `'${object.eClass().name}${where === "" ? "" : ` ${where}`}'`;
}

import {
  EAttribute,
  EClass,
  EDataType,
  EEnum,
  EReference,
  type EList,
  type EObject,
  type EStructuralFeature,
} from "@emf-sapwood/core";

/** A JSON Schema (draft 7) as JSON Forms reads it; only the keywords this package writes. */
export interface JsonSchema {
  type?: "object" | "array" | "string" | "integer" | "number" | "boolean";
  title?: string;
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  minItems?: number;
  maxItems?: number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  readOnly?: boolean;
  additionalProperties?: boolean;
  $ref?: string;
  definitions?: Record<string, JsonSchema>;
}

/** A JSON Forms UI schema element: a layout of controls, one per form property. */
export interface UISchemaElement {
  type: string;
  scope?: string;
  label?: string;
  elements?: UISchemaElement[];
}

/** How a feature's values appear in form data. */
export type FormKind = "string" | "integer" | "number" | "boolean" | "enum" | "literal" | "object";

const GENMODEL = "http://www.eclipse.org/emf/2002/GenModel";
const FEATURE_MAP_ENTRY = "org.eclipse.emf.ecore.util.FeatureMap$Entry";

const RANGES = new Map<string, readonly [number, number]>([
  ["int", [-(2 ** 31), 2 ** 31 - 1]],
  ["java.lang.Integer", [-(2 ** 31), 2 ** 31 - 1]],
  ["short", [-(2 ** 15), 2 ** 15 - 1]],
  ["java.lang.Short", [-(2 ** 15), 2 ** 15 - 1]],
  ["byte", [-(2 ** 7), 2 ** 7 - 1]],
  ["java.lang.Byte", [-(2 ** 7), 2 ** 7 - 1]],
]);
const NUMBERS = new Set(["float", "double", "java.lang.Float", "java.lang.Double"]);
const BOOLEANS = new Set(["boolean", "java.lang.Boolean"]);
const WHOLE = new Set(["long", "java.lang.Long", "java.math.BigInteger"]);

/**
 * The kind of a feature in a form, or null for one a form leaves out: derived and volatile
 * features, non-containment references, containment of an abstract class, and feature maps.
 */
export function formKind(feature: EStructuralFeature): FormKind | null {
  if (feature.derived || feature.volatile) {
    return null;
  }
  if (feature instanceof EReference) {
    const type = feature.eReferenceType;
    return feature.containment && type !== null && !type.abstract && !type.interface ? "object" : null;
  }
  if (!(feature instanceof EAttribute)) {
    return null;
  }
  const type = feature.eAttributeType;
  if (type === null) {
    return null;
  }
  if (type instanceof EEnum) {
    return "enum";
  }
  const name = type.instanceClassName;
  if (name === null || name === FEATURE_MAP_ENTRY) {
    return null;
  }
  if (name === "java.lang.String") {
    return "string";
  }
  if (RANGES.has(name)) {
    return "integer";
  }
  if (NUMBERS.has(name)) {
    return "number";
  }
  return BOOLEANS.has(name) ? "boolean" : "literal";
}

/** The features of a class a form shows, in the class's order. */
export function formFeatures(eClass: EClass): EStructuralFeature[] {
  return eClass.eAllStructuralFeatures.filter((feature) => formKind(feature) !== null);
}

export interface JsonSchemaOptions {
  /** How deep contained objects are described inline before a `$ref` stands for them; default 8. */
  readonly depth?: number;
}

/**
 * A JSON Schema for the form data of an instance of `eClass` (ADR 0061): one property per
 * attribute and containment reference the form shows, named as the feature. Strings, `int`-sized
 * integers, floating-point numbers and booleans are JSON values; an enum is the string of one of its
 * literals; any other data type, `long` and `BigDecimal` among them, is its literal as the type's
 * factory writes it, so values round-trip exactly. A contained object is a nested object, and a
 * class that contains itself is described once under `definitions`.
 */
export function jsonSchema(eClass: EClass, options: JsonSchemaOptions = {}): JsonSchema {
  const definitions: Record<string, JsonSchema> = {};
  const root = new SchemaWriter(definitions, options.depth ?? 8).object(eClass, []);
  return Object.keys(definitions).length > 0 ? { ...root, definitions } : root;
}

class SchemaWriter {
  readonly #definitions: Record<string, JsonSchema>;
  readonly #depth: number;

  constructor(definitions: Record<string, JsonSchema>, depth: number) {
    this.#definitions = definitions;
    this.#depth = depth;
  }

  object(eClass: EClass, path: readonly EClass[]): JsonSchema {
    if (path.includes(eClass) || path.length >= this.#depth) {
      const key = definitionKey(eClass);
      if (!(key in this.#definitions)) {
        this.#definitions[key] = {};
        this.#definitions[key] = this.object(eClass, []);
      }
      return { $ref: `#/definitions/${key}` };
    }
    const properties: Record<string, JsonSchema> = {};
    const required: string[] = [];
    for (const feature of formFeatures(eClass)) {
      properties[feature.name ?? ""] = this.feature(feature, [...path, eClass]);
      if (!feature.many && feature.lowerBound > 0 && formKind(feature) !== "boolean") {
        required.push(feature.name ?? "");
      }
    }
    const schema: JsonSchema = { type: "object", properties };
    const title = eClass.name;
    if (title !== null) {
      schema.title = title;
    }
    const description = documentation(eClass);
    if (description !== null) {
      schema.description = description;
    }
    if (required.length > 0) {
      schema.required = required;
    }
    return schema;
  }

  feature(feature: EStructuralFeature, path: readonly EClass[]): JsonSchema {
    const value =
      formKind(feature) === "object"
        ? this.object((feature as EReference).eReferenceType as EClass, path)
        : valueSchema(feature as EAttribute);
    let schema: JsonSchema = value;
    if (feature.many) {
      schema = { type: "array", items: value };
      if (feature.lowerBound > 0) {
        schema.minItems = feature.lowerBound;
      }
      if (feature.upperBound > 0) {
        schema.maxItems = feature.upperBound;
      }
    } else if (value.$ref !== undefined) {
      schema = { ...value };
    }
    const description = documentation(feature);
    if (description !== null) {
      schema.description = description;
    }
    if (!feature.changeable) {
      schema.readOnly = true;
    }
    return schema;
  }
}

function valueSchema(attribute: EAttribute): JsonSchema {
  const type = attribute.eAttributeType as EDataType;
  switch (formKind(attribute)) {
    case "string":
      return { type: "string" };
    case "boolean":
      return { type: "boolean" };
    case "number":
      return { type: "number" };
    case "integer": {
      const [minimum, maximum] = RANGES.get(type.instanceClassName ?? "") as readonly [number, number];
      return { type: "integer", minimum, maximum };
    }
    case "enum":
      return { type: "string", enum: (type as EEnum).eLiterals.toArray().map((l) => l.literal ?? "") };
    default: {
      const name = type.instanceClassName ?? "";
      if (WHOLE.has(name)) {
        return { type: "string", pattern: "^[+-]?[0-9]+$" };
      }
      if (name === "char" || name === "java.lang.Character") {
        return { type: "string", minLength: 1, maxLength: 1 };
      }
      return { type: "string" };
    }
  }
}

function definitionKey(eClass: EClass): string {
  const pkg = eClass.ePackage;
  return pkg?.name ? `${pkg.name}.${eClass.name ?? ""}` : (eClass.name ?? "");
}

/** The element's GenModel documentation, which Java EMF's generator also uses for Javadoc. */
function documentation(element: EClass | EStructuralFeature): string | null {
  const annotation = element.getEAnnotation(GENMODEL);
  if (annotation === null) {
    return null;
  }
  for (const entry of annotation.eGet("details") as EList<EObject>) {
    if (entry.eGet("key") === "documentation") {
      return entry.eGet("value") as string | null;
    }
  }
  return null;
}

/**
 * A UI schema for the same form: a vertical layout of one control per property, in the class's
 * feature order. Contained objects get JSON Forms' own nested layouts.
 */
export function uiSchema(eClass: EClass): UISchemaElement {
  return {
    type: "VerticalLayout",
    elements: formFeatures(eClass).map((feature) => ({
      type: "Control",
      scope: `#/properties/${feature.name ?? ""}`,
    })),
  };
}

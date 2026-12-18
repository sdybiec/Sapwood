import { posix } from "node:path";
import {
  BasicEObject,
  globalRegistry,
  saveEmfJson,
  URI,
  type EClass,
  type EClassifier,
  type EDataType,
  type EEnum,
  type EObject,
  type EOperation,
  type EPackage,
  type EParameter,
  type EStructuralFeature,
} from "@emf-sapwood/core";

/** A file the generator writes, with its path relative to the output folder. */
export interface GeneratedFile {
  readonly path: string;
  readonly contents: string;
  /**
   * A file of hand-written bodies: written once, when it does not exist yet, and never
   * overwritten, so that the bodies written into it survive the next generation.
   */
  readonly keep?: boolean;
}

/** How a feature's accessor is generated (a genmodel's `GenPropertyKind`). */
export type FeatureProperty = "Editable" | "Readonly" | "None";

export interface GenerateOptions {
  /** The module the generated code imports the runtime from; `@emf-sapwood/core` unless given. */
  readonly coreModule?: string;
  /** A notice put at the top of every generated file, such as a genmodel's `copyrightText`. */
  readonly copyright?: string;
  /**
   * The prefix of a package's constants objects and factory (`<Prefix>Package`, `<Prefix>Features`,
   * `<Prefix>Factory`), such as a genmodel package's `prefix`. The package's name, capitalized, unless given.
   */
  readonly prefixes?: ReadonlyMap<EPackage, string>;
  /**
   * How a feature's accessor is generated, as a genmodel feature's `property`: `Editable` (the
   * default) as usual, `Readonly` with a getter only, `None` with no accessor (eGet and eSet still work).
   */
  readonly featureProperties?: ReadonlyMap<EStructuralFeature, FeatureProperty>;
}

/** TypeScript types for data types, by instance class name; `null` marks a type whose values can be null. */
const VALUE_TYPES: Readonly<Record<string, readonly [string, boolean]>> = {
  int: ["number", false],
  short: ["number", false],
  byte: ["number", false],
  float: ["number", false],
  double: ["number", false],
  long: ["bigint", false],
  boolean: ["boolean", false],
  char: ["string", false],
  "java.lang.Integer": ["number", true],
  "java.lang.Short": ["number", true],
  "java.lang.Byte": ["number", true],
  "java.lang.Float": ["number", true],
  "java.lang.Double": ["number", true],
  "java.lang.Long": ["bigint", true],
  "java.math.BigInteger": ["bigint", true],
  "java.math.BigDecimal": ["Decimal", true],
  "java.lang.Boolean": ["boolean", true],
  "java.lang.Character": ["string", true],
  "java.lang.String": ["string", true],
  "java.util.Date": ["Date", true],
  "byte[]": ["Uint8Array", true],
};

/** Names a generated class cannot use for an accessor: what every model object already has. */
function reservedNames(): Set<string> {
  const names = new Set<string>(["constructor"]);
  for (let proto: object | null = BasicEObject.prototype; proto !== null && proto !== Object.prototype; proto = Object.getPrototypeOf(proto) as object | null) {
    for (const name of Object.getOwnPropertyNames(proto)) {
      names.add(name);
    }
  }
  return names;
}

/** `subShelves` → `SUB_SHELVES`, as Java EMF names its constants. */
export function constantName(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1_$2")
    .toUpperCase();
}

/** The prefix of a package's constants objects and factory. */
function prefixOf(p: EPackage, options: GenerateOptions): string {
  return options.prefixes?.get(p) ?? capitalized(identifier(p.name, "package name"));
}

function capitalized(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function identifier(name: string | null, what: string): string {
  if (name === null || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
    throw new Error(`${what} '${name ?? ""}' is not a TypeScript identifier`);
  }
  return name;
}

/** A package and all the packages nested in it, depth first. */
function packageTree(pkg: EPackage): EPackage[] {
  return [pkg, ...[...pkg.eSubpackages].flatMap(packageTree)];
}

/**
 * The classes one file names, each under an identifier unique in the file: a class's own name,
 * or, when another class of that name is already named there, its package's name and its own,
 * such as `SideBase`.
 */
class ClassNames {
  readonly #ids = new Map<EClass, string>();
  readonly #taken = new Set<string>();
  readonly #own: EClass;

  constructor(own: EClass) {
    this.#own = own;
    this.name(own);
  }

  name(c: EClass): string {
    let id = this.#ids.get(c);
    if (id === undefined) {
      const plain = c.name as string;
      const qualified = `${capitalized(c.ePackage?.name ?? "")}${plain}`;
      id = this.#taken.has(plain) ? qualified : plain;
      for (let n = 2; this.#taken.has(id); n++) {
        id = `${qualified}${n}`;
      }
      this.#taken.add(id);
      this.#ids.set(c, id);
    }
    return id;
  }

  /** The classes named here other than the file's own, with their identifiers, sorted by identifier. */
  others(): [EClass, string][] {
    return [...this.#ids].filter(([c]) => c !== this.#own).sort((a, b) => a[1].localeCompare(b[1]));
  }
}

/** `{ Base }`, or `{ Base as SideBase }` when the identifier differs from the name. */
function named(name: string, id: string): string {
  return name === id ? name : `${name} as ${id}`;
}

/**
 * Generates TypeScript for a package and the packages nested in it: per package a package module
 * (the root one builds the whole metamodel from embedded emfjson and registers every package),
 * one interface and class per class, one module per enum, a factory that makes `create` build the
 * generated classes, and an index. A nested package's files go in a folder of its name, under its
 * parent's. The package must be the one root of a resource, and its classes may refer only to
 * the packages in it and to Ecore.
 */
export function generate(pkg: EPackage, options: GenerateOptions = {}): GeneratedFile[] {
  return generateModel([pkg], options);
}

/** The package an object is in, or is. */
function packageOf(object: EObject): EPackage | null {
  for (let at: EObject | null = object; at !== null; at = at.eContainer()) {
    if (at.eClass().name === "EPackage" && at.eClass().ePackage?.nsURI === "http://www.eclipse.org/emf/2002/Ecore") {
      return at as EPackage;
    }
  }
  return null;
}

/** The package at the top of the tree `p` is in. */
function topOf(p: EPackage): EPackage {
  let top = p;
  for (let at = p.eContainer() as EPackage | null; at !== null; at = at.eContainer() as EPackage | null) {
    top = at;
  }
  return top;
}

/**
 * Generates the packages of one model version, as Cambium's model holds them (ADR 0042): its root
 * package, whose files go at the top, and the dependent packages it refers to, each in a folder
 * named after it. A class of one package may have features typed by another's classes, which it
 * imports; the root package's module imports the modules of the packages its metamodel refers to,
 * so that they are registered first. Each package must be the one root of its own resource.
 */
export function generateModel(roots: readonly EPackage[], options: GenerateOptions = {}): GeneratedFile[] {
  if (roots.length === 0) {
    throw new Error("a model needs a root package");
  }
  const core = options.coreModule ?? "@emf-sapwood/core";
  const folders = new Map<EPackage, string>();
  roots.forEach((root, index) => {
    if (root.eContainer() !== null) {
      throw new Error(`package '${root.name as string}' is nested in another, so it cannot be a model's package`);
    }
    folders.set(root, index === 0 ? "" : identifier(root.name, "package name"));
  });
  const packages = roots.flatMap(packageTree);
  const dirs = new Set<string>();
  for (const p of packages) {
    let dir = folders.get(topOf(p)) as string;
    for (let at: EPackage | null = p; at !== null && at !== topOf(p); at = at.eContainer() as EPackage | null) {
      dir = posix.join(dir, at.name as string);
    }
    if (dirs.has(dir)) {
      throw new Error(`two packages would be generated in the folder '${dir || "."}'`);
    }
    dirs.add(dir);
  }
  const prefixes = new Set<string>();
  for (const p of packages) {
    const prefix = prefixOf(p, options);
    if (!/^[A-Za-z_$][\w$]*$/.test(prefix)) {
      throw new Error(`the prefix '${prefix}' of package '${p.name as string}' is not an identifier`);
    }
    if (prefixes.has(prefix)) {
      throw new Error(`two packages have the prefix '${prefix}', which the generator does not handle`);
    }
    prefixes.add(prefix);
  }
  // Each metamodel is embedded as if its resource were at its namespace URI, so that references
  // between the model's packages name namespace URIs, not paths of the machine generating them.
  const resources = roots.map((root) => root.eResource());
  const uris = resources.map((resource) => resource?.uri ?? null);
  roots.forEach((root, i) => {
    const resource = resources[i];
    if (resource != null) {
      resource.uri = URI.createURI(root.nsURI as string);
    }
  });
  // A class mixed in through a supertype other than the first can number its features
  // differently from a class of the model that extends it, so the feature IDs of its package's
  // constants would name other features there. Such a class gets no overloads typed by feature
  // ID: they would type another feature's value in that subclass.
  const mixins = new Set<EClass>();
  for (const p of packages) {
    for (const c of p.eClassifiers) {
      if (c.eClass().name !== "EClass") {
        continue;
      }
      const sub = c as EClass;
      for (const s of sub.eAllSuperTypes) {
        if (s.eAllStructuralFeatures.some((f, id) => sub.getFeatureID(f) !== id)) {
          mixins.add(s);
        }
      }
    }
  }
  try {
    return packages.flatMap((p) => new Generator(folders, mixins, p, core, options).files());
  } finally {
    resources.forEach((resource, i) => {
      if (resource != null) {
        resource.uri = uris[i] as URI;
      }
    });
  }
}

class Generator {
  /** The top package of this package's tree. */
  readonly #root: EPackage;
  /** The model's packages, each with the folder its tree is generated in. */
  readonly #folders: ReadonlyMap<EPackage, string>;
  /** The classes whose feature IDs differ in a subclass of the model, which mixes them in. */
  readonly #mixins: ReadonlySet<EClass>;
  readonly #pkg: EPackage;
  readonly #core: string;
  readonly #name: string;
  readonly #prefix: string;
  readonly #options: GenerateOptions;
  readonly #reserved = reservedNames();
  /** For the file being written: the constants it uses from other packages' modules. */
  #imported = new Map<EPackage, Set<string>>();

  constructor(folders: ReadonlyMap<EPackage, string>, mixins: ReadonlySet<EClass>, pkg: EPackage, core: string, options: GenerateOptions) {
    this.#folders = folders;
    this.#mixins = mixins;
    this.#root = topOf(pkg);
    this.#pkg = pkg;
    this.#core = core;
    this.#options = options;
    this.#name = identifier(pkg.name, "package name");
    this.#prefix = prefixOf(pkg, options);
    if (pkg.nsURI === null) {
      throw new Error(`package '${this.#name}' has no nsURI`);
    }
  }

  get #packageModule(): string {
    return this.#packageModuleOf(this.#pkg);
  }

  #packageModuleOf(p: EPackage): string {
    return `${p.name as string}-package`;
  }

  /**
   * A package's folder in the generated output: `""` for the model's root package, `inner/deep`
   * for one nested in it, and the folder of a dependent package's tree before the same.
   */
  #dirOf(p: EPackage): string {
    const top = topOf(p);
    const names: string[] = [];
    for (let at: EPackage | null = p; at !== null && at !== top; at = at.eContainer() as EPackage | null) {
      names.unshift(at.name as string);
    }
    const base = this.#folders.get(top) ?? "";
    return posix.join(base, ...names).replace(/^\.$/, "");
  }

  /** The import path, from this package's folder, of a module in another package's folder. */
  #path(target: EPackage, module: string): string {
    const relative = posix.relative(this.#dirOf(this.#pkg) || ".", posix.join(this.#dirOf(target) || ".", module));
    return `${relative.startsWith(".") ? relative : `./${relative}`}.js`;
  }

  /** A constants object of a package (`Features`, `Operations`, `Package`), imported if it is another's. */
  #constants(p: EPackage, kind: string): string {
    const name = `${prefixOf(p, this.#options)}${kind}`;
    if (p !== this.#pkg) {
      const names = this.#imported.get(p) ?? new Set<string>();
      names.add(name);
      this.#imported.set(p, names);
    }
    return name;
  }

  get #factoryModule(): string {
    return `${this.#name}-factory`;
  }

  files(): GeneratedFile[] {
    const dir = this.#dirOf(this.#pkg);
    return this.#files().map((f) => (dir === "" ? f : { ...f, path: `${dir}/${f.path}` }));
  }

  #files(): GeneratedFile[] {
    const classes = this.#classes();
    const enums = [...this.#pkg.eClassifiers].filter((c): c is EEnum => c.eClass().name === "EEnum");
    return [
      { path: `${this.#packageModule}.ts`, contents: this.#packageFile(classes, enums) },
      ...classes.map((c) => ({ path: `${c.name as string}.ts`, contents: this.#classFile(c) })),
      ...classes
        .filter((c) => this.#hasBehavior(c))
        .map((c) => ({ path: `${this.#bodyModule(c)}.ts`, contents: this.#bodyFile(c), keep: true })),
      ...enums.map((e) => ({ path: `${e.name as string}.ts`, contents: this.#enumFile(e) })),
      { path: `${this.#factoryModule}.ts`, contents: this.#factoryFile(classes) },
      { path: "index.ts", contents: this.#indexFile(classes, enums) },
    ];
  }

  #classes(): EClass[] {
    const classes = [...this.#pkg.eClassifiers].filter((c): c is EClass => c.eClass().name === "EClass");
    for (const c of classes) {
      identifier(c.name, "class name");
    }
    return classes;
  }

  #header(): string {
    const notice = this.#options.copyright === undefined ? "" : this.#options.copyright.split(/\r?\n/).map((line) => `// ${line}`.trimEnd() + "\n").join("") + "\n";
    return `${notice}// Generated by @emf-sapwood/codegen from the package '${this.#name}' (${this.#pkg.nsURI as string}). Do not edit.\n`;
  }

  // -- The package module -------------------------------------------------------------------

  #metamodel(): string {
    const resource = this.#pkg.eResource();
    if (resource === null || resource.contents.size !== 1 || resource.contents.get(0) !== this.#pkg) {
      throw new Error(`package '${this.#name}' must be the one root of a resource`);
    }
    // Saved as if the resource were at the namespace URI, where the generated module reads it,
    // so that the embedded document names no path of the machine it was generated on.
    const uri = resource.uri;
    resource.uri = URI.createURI(this.#pkg.nsURI as string);
    try {
      return JSON.stringify(saveEmfJson(resource), null, 2);
    } finally {
      resource.uri = uri;
    }
  }

  /** A nested package's module: its package is found in the root package, which its module loads. */
  #nestedPackageStart(lines: string[]): void {
    lines.push(`import type { EClass, EEnum, EOperation, EPackage, EStructuralFeature } from "${this.#core}";`);
    lines.push(`import { ${this.#root.name as string}Package } from "${this.#path(this.#root, this.#packageModuleOf(this.#root))}";`);
    lines.push("");
    lines.push(`const NS_URI = ${JSON.stringify(this.#pkg.nsURI)};`);
    lines.push("const sub = (parent: EPackage, name: string) => [...parent.eSubpackages].find((p) => p.name === name) as EPackage;");
    lines.push("");
    let path = `${this.#root.name as string}Package`;
    for (const name of this.#dirOf(this.#pkg).split("/")) {
      path = `sub(${path}, ${JSON.stringify(name)})`;
    }
    lines.push(`/** The '${this.#name}' package, in the '${this.#root.name as string}' package, which registers it. */`);
    lines.push(`export const ${this.#name}Package: EPackage = ${path};`);
  }

  /** The model's other top packages that this package's tree refers to, in the model's order. */
  #referencedPackages(): EPackage[] {
    const found = new Set<EPackage>();
    for (const object of [this.#pkg, ...this.#pkg.eAllContents()]) {
      for (const target of object.eCrossReferences()) {
        const owner = packageOf(target);
        const top = owner === null ? null : topOf(owner);
        if (top !== null && top !== this.#root && this.#folders.has(top)) {
          found.add(top);
        }
      }
    }
    return [...this.#folders.keys()].filter((p) => found.has(p));
  }

  #packageFile(classes: readonly EClass[], enums: readonly EEnum[]): string {
    const lines: string[] = [this.#header()];
    if (this.#pkg !== this.#root) {
      this.#nestedPackageStart(lines);
      return this.#packageConstants(lines, classes, enums);
    }
    // Supertypes in another of the model's packages are read as proxies too, and resolved alike.
    const foreignSupertypes = [this.#pkg, ...this.#pkg.eAllContents()].some(
      (object) => object.eClass().name === "EClass" && [...(object as EClass).eSuperTypes].some((s) => s.ePackage === null || topOf(s.ePackage) !== this.#root),
    );
    lines.push(`import { ${foreignSupertypes ? "EClass, " : ""}ETypedElement, globalRegistry, loadEmfJson, Resource, ${foreignSupertypes ? "" : "type EClass, "}type EClassifier, type EEnum, type EOperation, type EPackage, type EStructuralFeature } from "${this.#core}";`);
    for (const other of this.#referencedPackages()) {
      lines.push(`// Registers the '${other.name as string}' package, whose types this one's metamodel refers to.`);
      lines.push(`import "${this.#path(other, this.#packageModuleOf(other))}";`);
    }
    lines.push("");
    lines.push(`const NS_URI = ${JSON.stringify(this.#pkg.nsURI)};`);
    lines.push("");
    lines.push("/** The metamodel as emfjson, read once when this module is imported. */");
    lines.push(`const METAMODEL = ${this.#metamodel()};`);
    lines.push("");
    lines.push("function load(): EPackage {");
    lines.push("  const resource = new Resource(NS_URI);");
    lines.push("  loadEmfJson(resource, METAMODEL);");
    lines.push("  const pkg = resource.contents.get(0) as EPackage;");
    lines.push("  // Types in other packages, such as Ecore's data types, are read as proxies: they are looked");
    lines.push("  // up in the registry before the package is registered and frozen.");
    lines.push("  for (const object of pkg.eAllContents()) {");
    lines.push("    const uri = object instanceof ETypedElement ? (object.eType?.eProxyURI() ?? null) : null;");
    lines.push("    const type = uri === null ? null : (globalRegistry.getEObject(uri.toString()) as EClassifier | null);");
    lines.push("    if (type !== null) {");
    lines.push('      object.eSet("eType", type);');
    lines.push("    }");
    if (foreignSupertypes) {
      lines.push("    if (object instanceof EClass) {");
      lines.push("      for (let i = 0; i < object.eSuperTypes.size; i++) {");
      lines.push("        const uri = (object.eSuperTypes.get(i) as EClass).eProxyURI();");
      lines.push("        const resolved = uri === null ? null : (globalRegistry.getEObject(uri.toString()) as EClass | null);");
      lines.push("        if (resolved !== null) {");
      lines.push("          object.eSuperTypes.set(i, resolved);");
      lines.push("        }");
      lines.push("      }");
      lines.push("    }");
    }
    lines.push("  }");
    lines.push("  // The package and every package nested in it are registered under their namespace URIs.");
    lines.push("  const all = (p: EPackage): EPackage[] => [p, ...[...p.eSubpackages].flatMap(all)];");
    lines.push("  for (const p of all(pkg)) {");
    lines.push("    globalRegistry.register(p);");
    lines.push("  }");
    lines.push("  return pkg;");
    lines.push("}");
    lines.push("");
    lines.push(`/** The '${this.#name}' package, registered in the global registry under its namespace URI. */`);
    lines.push(`export const ${this.#name}Package: EPackage = load();`);
    return this.#packageConstants(lines, classes, enums);
  }

  #packageConstants(lines: string[], classes: readonly EClass[], enums: readonly EEnum[]): string {
    lines.push("");
    lines.push(`const classifier = (name: string) => ${this.#name}Package.getEClassifier(name);`);
    lines.push(`const feature = (owner: string, name: string) => (classifier(owner) as EClass).getEStructuralFeature(name) as EStructuralFeature;`);
    lines.push(`const operation = (owner: string, index: number) => (classifier(owner) as EClass).eOperations.get(index) as EOperation;`);
    lines.push("");
    lines.push("/**");
    lines.push(" * The package's classifiers, and for every class the ID of each of its features, in");
    lines.push(" * `eAllStructuralFeatures` order, as Java EMF numbers them.");
    lines.push(" */");
    lines.push(`export const ${this.#prefix}Package = {`);
    lines.push("  eNS_URI: NS_URI,");
    lines.push(`  ePackage: ${this.#name}Package,`);
    for (const c of classes) {
      lines.push(`  ${constantName(c.name as string)}: classifier(${JSON.stringify(c.name)}) as EClass,`);
    }
    for (const e of enums) {
      lines.push(`  ${constantName(e.name as string)}: classifier(${JSON.stringify(e.name)}) as EEnum,`);
    }
    for (const c of classes) {
      c.eAllStructuralFeatures.forEach((f, id) => {
        lines.push(`  ${constantName(c.name as string)}__${constantName(f.name as string)}: ${id},`);
      });
    }
    lines.push("} as const;");
    lines.push("");
    lines.push("/** Every feature the package's classes declare, by `CLASS__FEATURE` of the class that declares it. */");
    lines.push(`export const ${this.#prefix}Features = {`);
    for (const c of classes) {
      for (const f of c.eStructuralFeatures) {
        lines.push(`  ${constantName(c.name as string)}__${constantName(f.name as string)}: feature(${JSON.stringify(c.name)}, ${JSON.stringify(f.name)}),`);
      }
    }
    lines.push("} as const;");
    lines.push("");
    lines.push("/** Every operation the package's classes declare, by `CLASS__METHOD` of the class that declares it. */");
    lines.push(`export const ${this.#prefix}Operations = {`);
    for (const c of classes) {
      const names = this.#methodNames(c);
      [...c.eOperations].forEach((op, index) => {
        lines.push(`  ${this.#operationKey(c, names.get(op) as string)}: operation(${JSON.stringify(c.name)}, ${index}),`);
      });
    }
    lines.push("} as const;");
    lines.push("");
    return lines.join("\n");
  }

  // -- Operations and derived features -------------------------------------------------------

  /** Whether a class declares operations or derived features, whose bodies are hand-written. */
  #hasBehavior(c: EClass): boolean {
    return c.eOperations.size > 0 || [...c.eStructuralFeatures].some((f) => f.derived);
  }

  #bodyModule(c: EClass): string {
    return `${c.name as string}.body`;
  }

  #bodyNamespace(c: EClass, classes: ClassNames): string {
    return `${classes.name(c)}Body`;
  }

  #operationKey(c: EClass, method: string): string {
    return `${constantName(c.name as string)}__${constantName(method)}`;
  }

  /** A classifier, with a proxy looked up in the registry of the resource set, else the global one. */
  #resolved(type: EClassifier | null): EClassifier | null {
    const uri = type?.eProxyURI() ?? null;
    if (type === null || uri === null) {
      return type;
    }
    const registry = this.#pkg.eResource()?.resourceSet?.packageRegistry ?? globalRegistry;
    return (registry.getEObject(uri.toString()) as EClassifier | null) ?? type;
  }

  /** Whether `op` overrides `other`: the same name and parameter types, in a subclass. */
  #overrides(op: EOperation, other: EOperation): boolean {
    const mine = op.eContainingClass;
    const theirs = other.eContainingClass;
    if (op === other || mine === null || theirs === null || op.name !== other.name || !theirs.isSuperTypeOf(mine)) {
      return false;
    }
    const a = [...op.eParameters];
    const b = [...other.eParameters];
    return a.length === b.length && a.every((p, i) => this.#resolved(p.eType) === this.#resolved((b[i] as EParameter).eType));
  }

  /**
   * The method name of each operation of a class. An operation that overrides an earlier one
   * shares its method; another operation of a name already taken (an overload, or a name every
   * model object or a feature of the class has) gets a numbered name, such as `grow_2`.
   */
  #methodNames(c: EClass): Map<EOperation, string> {
    const names = new Map<EOperation, string>();
    const taken = new Set<string>([...this.#reserved, ...c.eAllStructuralFeatures.map((f) => f.name as string)]);
    const all = c.eAllOperations;
    all.forEach((op, index) => {
      const overridden = all.slice(0, index).find((earlier) => this.#overrides(op, earlier));
      if (overridden !== undefined) {
        names.set(op, names.get(overridden) as string);
        return;
      }
      const base = identifier(op.name, "operation name");
      let name = base;
      for (let n = 2; taken.has(name); n++) {
        name = `${base}_${n}`;
      }
      taken.add(name);
      names.set(op, name);
    });
    return names;
  }

  /** The method name of an operation in a class, which must be the one its own class gives it. */
  #methodName(c: EClass, op: EOperation): string {
    const name = this.#methodNames(c).get(op) as string;
    const owner = op.eContainingClass as EClass;
    const own = this.#methodNames(owner).get(op) as string;
    if (name !== own) {
      throw new Error(
        `operation '${owner.name as string}.${op.name as string}' would be '${own}' in its class and '${name}' in '${c.name as string}', which the generator does not handle yet`,
      );
    }
    return name;
  }

  /** `(by: number)`, with the names the types need. */
  #parameters(op: EOperation, core: Set<string>, classes: ClassNames): string {
    return [...op.eParameters]
      .map((p) => `${identifier(p.name, "parameter name")}: ${this.#elementType(p.eType, p.many, false, core, classes)}`)
      .join(", ");
  }

  #returnType(op: EOperation, core: Set<string>, classes: ClassNames): string {
    return op.eType === null ? "void" : this.#elementType(op.eType, op.many, true, core, classes);
  }

  // -- Classes --------------------------------------------------------------------------------

  /** The class's generated base: its first supertype, when that is in this package. */
  #base(c: EClass): EClass | null {
    const first = c.eSuperTypes.size > 0 ? c.eSuperTypes.get(0) : null;
    return first !== null && this.#local(first) ? first : null;
  }

  /** Whether a classifier is generated here: in one of the model's packages or a package nested in one. */
  #local(classifier: EClassifier | null): boolean {
    const p = classifier?.ePackage ?? null;
    return p !== null && this.#folders.has(topOf(p));
  }

  /** The TypeScript type of a feature's value, with the names it needs from the core and from other classes. */
  #type(f: EStructuralFeature, core: Set<string>, classes: ClassNames): string {
    return this.#elementType(f.eType, f.many, true, core, classes);
  }

  /**
   * The TypeScript type of a typed element's value: a feature's, a parameter's or an operation's
   * result. Many values are an `EList`, or for a parameter any iterable.
   */
  #elementType(eType: EClassifier | null, many: boolean, list: boolean, core: Set<string>, classes: ClassNames): string {
    let type: string;
    let nullable = true;
    const resolved = this.#resolved(eType);
    if (resolved !== null && resolved.eClass().name === "EClass") {
      const target = resolved as EClass;
      if (this.#local(target)) {
        type = classes.name(target);
      } else {
        type = "EObject";
        core.add("EObject");
      }
    } else {
      const dataType = resolved as EDataType | null;
      if (dataType !== null && dataType.eClass().name === "EEnum") {
        type = "EEnumLiteral";
        core.add("EEnumLiteral");
        nullable = (dataType as EEnum).eLiterals.size === 0;
      } else {
        const known = VALUE_TYPES[dataType?.instanceClassName ?? ""];
        type = known?.[0] ?? "unknown";
        nullable = known?.[1] ?? false;
        if (type === "Decimal") {
          core.add("Decimal");
        }
      }
    }
    if (many && list) {
      core.add("EList");
      return `EList<${type}>`;
    }
    if (many) {
      return `Iterable<${type}>`;
    }
    return nullable ? `${type} | null` : type;
  }

  /** The features a class adds to its generated base, which need their own accessors. */
  #ownFeatures(c: EClass): EStructuralFeature[] {
    const base = this.#base(c);
    const inherited = new Set(base?.eAllStructuralFeatures ?? []);
    return c.eAllStructuralFeatures.filter((f) => !inherited.has(f));
  }

  #featureConstant(f: EStructuralFeature): string {
    const owner = f.eContainingClass as EClass;
    return `${this.#constants(owner.ePackage as EPackage, "Features")}.${constantName(owner.name as string)}__${constantName(f.name as string)}`;
  }

  #classFile(c: EClass): string {
    const name = c.name as string;
    const base = this.#base(c);
    this.#imported = new Map();
    const core = new Set<string>();
    const classes = new ClassNames(c);
    const members: string[] = [];
    const accessors: string[] = [];
    for (const f of this.#ownFeatures(c)) {
      const fname = f.name as string;
      const type = this.#type(f, core, classes);
      if (this.#reserved.has(fname)) {
        members.push(`  // '${fname}' has no accessor: the name is taken by every model object. Use eGet and eSet.`);
        accessors.push(`  // '${fname}': see eGet and eSet.`);
        continue;
      }
      const property = this.#options.featureProperties?.get(f) ?? "Editable";
      if (property === "None") {
        members.push(`  // '${fname}' has no accessor: its genmodel property is None. Use eGet and eSet.`);
        accessors.push(`  // '${fname}': see eGet and eSet.`);
        continue;
      }
      // A derived feature is computed by its hand-written body, so it is read-only, as computed
      // features are in the core. A Readonly feature gets a getter only.
      const writable = !f.many && f.changeable && !f.derived && property !== "Readonly";
      members.push(`  ${writable ? "" : "readonly "}${fname}: ${type};`);
      accessors.push(`  get ${fname}(): ${type} {`, `    return this.eGet(${this.#featureConstant(f)}) as ${type};`, "  }");
      if (writable) {
        accessors.push(`  set ${fname}(value: ${type}) {`, `    this.eSet(${this.#featureConstant(f)}, value);`, "  }");
      }
      accessors.push("");
    }
    // Typed overloads by feature ID, for every feature of the class, inherited ones included, so
    // they stay compatible with those of the supertypes. Other references fall to the last
    // overload. A class the model mixes in gets none (see generateModel).
    const typed: string[] = [];
    const setters: string[] = [];
    (this.#mixins.has(c) ? [] : c.eAllStructuralFeatures).forEach((f) => {
      const type = this.#type(f, core, classes);
      const key = `typeof ${this.#prefix}Package.${constantName(name)}__${constantName(f.name as string)}`;
      typed.push(`eGet(feature: ${key}): ${type};`);
      if (!f.many && f.changeable && !f.derived) {
        setters.push(`eSet(feature: ${key}, value: ${type}): void;`);
      }
    });
    core.add("FeatureRef");
    const overloads = [
      ...typed,
      "eGet(feature: FeatureRef): unknown;",
      ...setters,
      "eSet(feature: FeatureRef, value: unknown): void;",
    ];
    members.push(...overloads.map((o) => `  ${o}`));
    accessors.push(...[...typed, "eGet(feature: FeatureRef): unknown;"].map((o) => `  override ${o}`));
    accessors.push("  override eGet(feature: FeatureRef): unknown {", "    return super.eGet(feature);", "  }", "");
    accessors.push(...[...setters, "eSet(feature: FeatureRef, value: unknown): void;"].map((o) => `  override ${o}`));
    accessors.push("  override eSet(feature: FeatureRef, value: unknown): void {", "    super.eSet(feature, value);", "  }");
    const bodies = new Set<EClass>();
    this.#behavior(c, base, core, classes, members, accessors, bodies);
    const supers = [...c.eSuperTypes].filter((s) => this.#local(s)).map((s) => classes.name(s));
    const baseId = base === null ? null : classes.name(base);
    const lines: string[] = [this.#header()];
    core.add("EClass");
    if (supers.length === 0) {
      core.add("EObject");
    }
    const coreNames = [...(base === null ? ["BasicEObject"] : []), ...[...core].sort().map((n) => `type ${n}`)];
    lines.push(`import { ${coreNames.join(", ")} } from "${this.#core}";`);
    const fromPackage = [`${this.#prefix}Features`, ...(accessors.some((a) => a.includes(`${this.#prefix}Operations.`)) ? [`${this.#prefix}Operations`] : []), `${this.#prefix}Package`];
    lines.push(`import { ${fromPackage.join(", ")} } from "./${this.#packageModule}.js";`);
    for (const [p, names] of this.#imported) {
      lines.push(`import { ${[...names].sort().join(", ")} } from "${this.#path(p, this.#packageModuleOf(p))}";`);
    }
    for (const [other, id] of classes.others()) {
      const from = this.#path(other.ePackage as EPackage, other.name as string);
      if (other === base) {
        lines.push(`import { ${named(`${other.name as string}Impl`, `${id}Impl`)}, type ${named(other.name as string, id)} } from "${from}";`);
      } else {
        lines.push(`import type { ${named(other.name as string, id)} } from "${from}";`);
      }
    }
    for (const owner of [...bodies].sort((a, b) => this.#bodyNamespace(a, classes).localeCompare(this.#bodyNamespace(b, classes)))) {
      lines.push(`import * as ${this.#bodyNamespace(owner, classes)} from "${this.#path(owner.ePackage as EPackage, this.#bodyModule(owner))}";`);
    }
    lines.push("");
    const extendsList = supers.length > 0 ? supers.join(", ") : "EObject";
    lines.push(`/** The '${name}' class of the '${this.#name}' package. */`);
    lines.push(`export interface ${name} extends ${extendsList} {`);
    lines.push(...members);
    lines.push("}");
    lines.push("");
    const abstract = c.abstract || c.interface;
    lines.push(`/** The generated implementation of '${name}'.${abstract ? " Abstract in the model: `create` refuses it." : ""} */`);
    lines.push(`export class ${name}Impl extends ${baseId === null ? "BasicEObject" : `${baseId}Impl`} implements ${name} {`);
    lines.push(`  constructor(eClass: EClass${abstract ? "" : ` = ${this.#prefix}Package.${constantName(name)}`}) {`);
    lines.push("    super(eClass);");
    lines.push("  }");
    if (accessors.length > 0) {
      lines.push("");
      while (accessors[accessors.length - 1] === "") {
        accessors.pop();
      }
      lines.push(...accessors);
    }
    lines.push("}");
    lines.push("");
    return lines.join("\n");
  }

  /**
   * Methods for the operations, and computing for the derived features, that the class adds to
   * its generated base. Each calls the hand-written body of the class that declares it, or of
   * the most specific operation that overrides it.
   */
  #behavior(
    c: EClass,
    base: EClass | null,
    core: Set<string>,
    classes: ClassNames,
    members: string[],
    accessors: string[],
    bodies: Set<EClass>,
  ): void {
    const derived = this.#ownFeatures(c).filter((f) => f.derived);
    if (derived.length > 0) {
      core.add("EStructuralFeature");
      accessors.push("", "  protected override eDerivedGet(id: number, feature: EStructuralFeature): unknown {", "    switch (feature) {");
      for (const f of derived) {
        const owner = f.eContainingClass as EClass;
        bodies.add(owner);
        accessors.push(`      case ${this.#featureConstant(f)}:`, `        return ${this.#bodyNamespace(owner, classes)}.get${capitalized(f.name as string)}(this);`);
      }
      accessors.push("      default:", "        return super.eDerivedGet(id, feature);", "    }", "  }");
    }
    const inherited = new Set(base?.eAllOperations ?? []);
    const own = c.eAllOperations.filter((op) => !inherited.has(op));
    if (own.length === 0) {
      return;
    }
    const baseMethods = new Set(base === null ? [] : this.#methodNames(base).values());
    const methods = new Map<string, EOperation>();
    for (const op of c.eAllOperations) {
      const method = this.#methodName(c, op);
      if (own.some((o) => this.#methodName(c, o) === method)) {
        methods.set(method, op); // the last one, in eAllOperations order, is the most specific
      }
    }
    for (const op of c.eOperations) {
      members.push(`  ${this.#methodName(c, op)}(${this.#parameters(op, core, classes)}): ${this.#returnType(op, core, classes)};`);
    }
    for (const [method, op] of methods) {
      const owner = op.eContainingClass as EClass;
      bodies.add(owner);
      const params = [...op.eParameters].map((p) => p.name as string);
      const result = this.#returnType(op, core, classes);
      accessors.push("", `  ${baseMethods.has(method) ? "override " : ""}${method}(${this.#parameters(op, core, classes)}): ${result} {`);
      accessors.push(`    ${result === "void" ? "" : "return "}${this.#bodyNamespace(owner, classes)}.${this.#methodName(owner, op)}(${["this", ...params].join(", ")});`, "  }");
    }
    core.add("EOperation");
    accessors.push("", "  protected override eDerivedInvoke(id: number, operation: EOperation, args: readonly unknown[]): unknown {", "    switch (operation) {");
    for (const op of own) {
      const owner = op.eContainingClass as EClass;
      const args = [...op.eParameters].map((p, i) => `args[${i}] as ${this.#elementType(p.eType, p.many, false, core, classes)}`);
      const call = `this.${this.#methodName(c, op)}(${args.join(", ")})`;
      accessors.push(`      case ${this.#constants(owner.ePackage as EPackage, "Operations")}.${this.#operationKey(owner, this.#methodName(owner, op))}:`);
      if (op.eType === null) {
        accessors.push(`        ${call};`, "        return null;");
      } else {
        accessors.push(`        return ${call};`);
      }
    }
    accessors.push("      default:", "        return super.eDerivedInvoke(id, operation, args);", "    }", "  }");
  }

  /** The hand-written bodies of a class's operations and derived features, as first generated: stubs. */
  #bodyFile(c: EClass): string {
    const name = c.name as string;
    const core = new Set<string>();
    const classes = new ClassNames(c);
    const functions: string[] = [];
    const names = this.#methodNames(c);
    for (const f of c.eStructuralFeatures) {
      if (f.derived) {
        functions.push(
          "",
          `/** Computes '${f.name as string}'. */`,
          `export function get${capitalized(f.name as string)}(self: ${name}): ${this.#type(f, core, classes)} {`,
          `  throw new SapwoodError("Unsupported", "'${name}.${f.name as string}' has no body yet");`,
          "}",
        );
      }
    }
    for (const op of c.eOperations) {
      const method = names.get(op) as string;
      const params = this.#parameters(op, core, classes);
      functions.push(
        "",
        `/** The body of '${op.name as string}'. */`,
        `export function ${method}(${[`self: ${name}`, ...(params === "" ? [] : [params])].join(", ")}): ${this.#returnType(op, core, classes)} {`,
        `  throw new SapwoodError("Unsupported", "'${name}.${op.name as string}' has no body yet");`,
        "}",
      );
    }
    const lines: string[] = [
      `// The behavior of the class '${name}' of the package '${this.#name}' (${this.#pkg.nsURI as string}).`,
      "// Written once by @emf-sapwood/codegen and never overwritten: replace the stubs with the bodies.",
      "",
      `import { SapwoodError${[...core].sort().map((n) => `, type ${n}`).join("")} } from "${this.#core}";`,
    ];
    lines.push(`import type { ${name} } from "./${name}.js";`);
    for (const [other, id] of classes.others()) {
      lines.push(`import type { ${named(other.name as string, id)} } from "${this.#path(other.ePackage as EPackage, other.name as string)}";`);
    }
    lines.push(...functions, "");
    return lines.join("\n");
  }

  // -- Enums and the factory ------------------------------------------------------------------

  #enumFile(e: EEnum): string {
    const name = e.name as string;
    const lines: string[] = [this.#header()];
    lines.push(`import type { EEnumLiteral } from "${this.#core}";`);
    lines.push(`import { ${this.#prefix}Package } from "./${this.#packageModule}.js";`);
    lines.push("");
    lines.push(`/** The literals of the '${name}' enum, which are the values of attributes of this type. */`);
    lines.push(`export const ${name} = Object.freeze({`);
    // Literals whose names differ only in case, such as `MID` and `Mid`, would share a constant:
    // a later one gets a numbered constant, such as `MID_2`.
    const taken = new Set<string>();
    for (const literal of e.eLiterals) {
      const base = constantName(identifier(literal.name, "enum literal name"));
      let key = base;
      for (let n = 2; taken.has(key); n++) {
        key = `${base}_${n}`;
      }
      taken.add(key);
      lines.push(`  ${key}: ${this.#prefix}Package.${constantName(name)}.getEEnumLiteral(${JSON.stringify(literal.name)}) as EEnumLiteral,`);
    }
    lines.push("});");
    lines.push("");
    return lines.join("\n");
  }

  #factoryFile(classes: readonly EClass[]): string {
    const concrete = classes.filter((c) => !c.abstract && !c.interface);
    const lines: string[] = [this.#header()];
    lines.push(`import { create, setInstanceConstructor } from "${this.#core}";`);
    lines.push(`import { ${this.#prefix}Package } from "./${this.#packageModule}.js";`);
    for (const c of concrete) {
      lines.push(`import { ${c.name as string}Impl, type ${c.name as string} } from "./${c.name as string}.js";`);
    }
    lines.push("");
    lines.push("// From here on, `create`, and every reader, builds these classes for the package's classes.");
    for (const c of concrete) {
      lines.push(`setInstanceConstructor(${this.#prefix}Package.${constantName(c.name as string)}, ${c.name as string}Impl);`);
    }
    lines.push("");
    lines.push(`/** Creates instances of the '${this.#name}' package's classes. */`);
    lines.push(`export const ${this.#prefix}Factory = {`);
    for (const c of concrete) {
      lines.push(`  create${c.name as string}: (): ${c.name as string} => create(${this.#prefix}Package.${constantName(c.name as string)}) as ${c.name as string},`);
    }
    lines.push("} as const;");
    lines.push("");
    return lines.join("\n");
  }

  #indexFile(classes: readonly EClass[], enums: readonly EEnum[]): string {
    const lines: string[] = [this.#header()];
    lines.push(`export { ${this.#name}Package, ${this.#prefix}Features, ${this.#prefix}Operations, ${this.#prefix}Package } from "./${this.#packageModule}.js";`);
    lines.push(`export { ${this.#prefix}Factory } from "./${this.#factoryModule}.js";`);
    for (const c of classes) {
      lines.push(`export { ${c.name as string}Impl, type ${c.name as string} } from "./${c.name as string}.js";`);
    }
    for (const e of enums) {
      lines.push(`export { ${e.name as string} } from "./${e.name as string}.js";`);
    }
    for (const sub of this.#pkg.eSubpackages) {
      lines.push(`export * as ${sub.name as string} from "./${sub.name as string}/index.js";`);
    }
    // The model's root package's index also exports its dependent packages, each as a namespace.
    for (const [other, folder] of this.#dirOf(this.#pkg) === "" ? this.#folders : []) {
      if (folder !== "") {
        lines.push(`export * as ${other.name as string} from "./${folder}/index.js";`);
      }
    }
    lines.push("");
    return lines.join("\n");
  }
}

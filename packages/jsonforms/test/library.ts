import { create, EcorePackage, type EClass, type EList, type EObject, type EPackage } from "@emf-sapwood/core";

const ecore = EcorePackage;
const make = (name: string): EObject => create(ecore.getEClassifier(name) as EClass);
const type = (name: string): EObject => ecore.getEClassifier(name) as EObject;
const add = (owner: EObject, feature: string, value: EObject): void => {
  (owner.eGet(feature) as EList<EObject>).add(value);
};

function documented(element: EObject, text: string): void {
  const annotation = make("EAnnotation");
  annotation.eSet("source", "http://www.eclipse.org/emf/2002/GenModel");
  const entry = make("EStringToStringMapEntry");
  entry.eSet("key", "documentation");
  entry.eSet("value", text);
  add(annotation, "details", entry);
  add(element, "eAnnotations", annotation);
}

export interface Library {
  readonly pkg: EPackage;
  readonly library: EClass;
  readonly book: EClass;
  readonly address: EClass;
}

/** A library with books, which contain books, an address, and attributes of most kinds. */
export function libraryPackage(): Library {
  const pkg = make("EPackage") as EPackage;
  pkg.eSet("name", "lib");
  pkg.eSet("nsURI", "http://sapwood.example/jsonforms-test");
  pkg.eSet("nsPrefix", "lib");
  const kind = make("EEnum");
  kind.eSet("name", "Kind");
  for (const [i, name] of ["PUBLIC", "PRIVATE"].entries()) {
    const literal = make("EEnumLiteral");
    literal.eSet("name", name);
    literal.eSet("literal", name.toLowerCase());
    literal.eSet("value", i);
    add(kind, "eLiterals", literal);
  }
  const eClass = (name: string): EClass => {
    const c = make("EClass") as EClass;
    c.eSet("name", name);
    add(pkg, "eClassifiers", c);
    return c;
  };
  const library = eClass("Library");
  const book = eClass("Book");
  const address = eClass("Address");
  const abstractClass = eClass("Thing");
  abstractClass.eSet("abstract", true);
  add(pkg, "eClassifiers", kind);
  const feature = (owner: EClass, kindName: string, name: string, t: EObject, more: Record<string, unknown> = {}): EObject => {
    const f = make(kindName);
    f.eSet("name", name);
    f.eSet("eType", t);
    Object.entries(more).forEach(([key, value]) => f.eSet(key, value));
    add(owner, "eStructuralFeatures", f);
    return f;
  };
  documented(library, "A collection of books.");
  documented(feature(library, "EAttribute", "name", type("EString"), { lowerBound: 1 }), "What the library is called.");
  feature(library, "EAttribute", "kind", kind);
  feature(library, "EAttribute", "open", type("EBoolean"));
  feature(library, "EAttribute", "floors", type("EInt"));
  feature(library, "EAttribute", "rating", type("EDouble"));
  feature(library, "EAttribute", "visitors", type("ELong"));
  feature(library, "EAttribute", "budget", type("EBigDecimal"));
  feature(library, "EAttribute", "code", type("EString"), { changeable: false });
  feature(library, "EAttribute", "summary", type("EString"), { derived: true, volatile: true, transient: true });
  feature(library, "EReference", "address", address, { containment: true });
  feature(library, "EReference", "books", book, { containment: true, upperBound: -1 });
  feature(library, "EReference", "things", abstractClass, { containment: true, upperBound: -1 });
  feature(library, "EReference", "favorite", book);
  feature(book, "EAttribute", "title", type("EString"));
  feature(book, "EAttribute", "pages", type("EInt"));
  feature(book, "EAttribute", "tags", type("EString"), { upperBound: -1, unique: false });
  feature(book, "EReference", "parts", book, { containment: true, upperBound: -1 });
  feature(address, "EAttribute", "city", type("EString"));
  return { pkg, library, book, address };
}

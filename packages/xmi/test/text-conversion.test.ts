import { describe, expect, it } from "vitest";
import {
  create,
  EcorePackage,
  keepUnknownDataTypesAsText,
  ResourceSet,
  textConversion,
  type EClass,
  type EList,
  type EObject,
  type EPackage,
  type Resource,
} from "@emf-sapwood/core";
import { loadXmi, saveXmi } from "../src/index.js";

// A data type the runtime has no conversion for is refused in XMI (deviation D7) unless the app opts
// in to keeping its values as text (ADR 0059), as Bindery's Attachment type needs.

const named = (className: string, name: string): EObject => {
  const object = create(EcorePackage.getEClassifier(className) as EClass);
  object.eSet("name", name);
  return object;
};

function documentPackage(): { pkg: EPackage; attachment: EObject } {
  const pkg = named("EPackage", "doc");
  pkg.eSet("nsURI", "http://example.com/doc");
  pkg.eSet("nsPrefix", "doc");
  const sub = named("EPackage", "parts");
  sub.eSet("nsURI", "http://example.com/doc/parts");
  sub.eSet("nsPrefix", "parts");
  (pkg.eGet("eSubpackages") as EList<EObject>).add(sub);
  const attachment = named("EDataType", "Attachment");
  attachment.eSet("instanceClassName", "com.example.Attachment");
  (sub.eGet("eClassifiers") as EList<EObject>).add(attachment);
  const document = named("EClass", "Document");
  const cover = named("EAttribute", "cover");
  cover.eSet("eType", attachment);
  (document.eGet("eStructuralFeatures") as EList<EObject>).add(cover);
  (pkg.eGet("eClassifiers") as EList<EObject>).add(document);
  return { pkg: pkg as EPackage, attachment };
}

const XMI =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<doc:Document xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" xmlns:doc="http://example.com/doc" cover="attachments/cover.png"/>\n';

function load(pkg: EPackage): Resource {
  const set = new ResourceSet();
  set.packageRegistry.register(pkg);
  const resource = set.createResource("mem:/a.xmi");
  try {
    loadXmi(resource, XMI);
  } catch {
    // The errors are on the resource.
  }
  return resource;
}

describe("keeping unknown data types as text", () => {
  it("refuses an unknown type's value by default", () => {
    const { pkg } = documentPackage();
    expect(load(pkg).errors.map((e) => e.message).join()).toMatch(/no conversion from a literal/);
  });

  it("loads and saves the value as its text once the package opts in, in a subpackage too", () => {
    const { pkg, attachment } = documentPackage();
    expect(keepUnknownDataTypesAsText(pkg)).toEqual([attachment]);
    const resource = load(pkg);
    expect(resource.errors).toEqual([]);
    expect(resource.contents.get(0).eGet("cover")).toBe("attachments/cover.png");
    expect(saveXmi(resource)).toBe(XMI);
    expect(Object.isFrozen(textConversion)).toBe(true);
  });
});

import type { EAttribute, EClass, EStructuralFeature } from "./ecore/metaobjects.js";
import { internalSetFrozen, type BasicEObject } from "./eobject.js";
import { create } from "./factory.js";
import { createFeatureMapEntry, internalMarkTextFeature, type FeatureMapEntry } from "./feature-map.js";
import { EcorePackage } from "./registry.js";

/**
 * A feature for one kind of character content between the elements of mixed content. Java EMF
 * takes these from its XML type package (`text`, `comment` and `cDATA` of the document root);
 * here they stand alone, with the properties recorded there (`featuremaps/mixed-content`): string
 * values, upper bound -2, derived, transient and volatile. They belong to no class, so a
 * notification about one has feature ID -1.
 */
function textFeature(name: string): EAttribute {
  const eClass = EcorePackage.getEClassifier("EAttribute") as EClass;
  const attribute = create(eClass) as EAttribute;
  const set = (feature: string, value: unknown): void => {
    attribute.eSet(eClass.getEStructuralFeature(feature) as EStructuralFeature, value);
  };
  set("name", name);
  set("eType", EcorePackage.getEClassifier("EString"));
  set("upperBound", -2);
  set("unique", false);
  set("derived", true);
  set("transient", true);
  set("volatile", true);
  internalSetFrozen(attribute as unknown as BasicEObject);
  internalMarkTextFeature(attribute);
  return attribute;
}

/**
 * The features of the entries a mixed feature map holds for text, comments and CDATA sections.
 * A map takes any number of entries of each, in any position.
 */
export const MixedContent: {
  readonly text: EAttribute;
  readonly comment: EAttribute;
  readonly cDATA: EAttribute;
} = Object.freeze({
  text: textFeature("text"),
  comment: textFeature("comment"),
  cDATA: textFeature("cDATA"),
});

/** An entry for text between the elements of mixed content. */
export function createTextEntry(text: string): FeatureMapEntry {
  return createFeatureMapEntry(MixedContent.text, text);
}

/** An entry for an XML comment in mixed content. */
export function createCommentEntry(comment: string): FeatureMapEntry {
  return createFeatureMapEntry(MixedContent.comment, comment);
}

/** An entry for a CDATA section in mixed content. */
export function createCDATAEntry(text: string): FeatureMapEntry {
  return createFeatureMapEntry(MixedContent.cDATA, text);
}

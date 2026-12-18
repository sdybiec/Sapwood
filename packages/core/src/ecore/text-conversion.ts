import { EDataType, type EPackage } from "./metaobjects.js";
import { lacksConversion, setConversion, textConversion } from "./data-types.js";

/**
 * Gives every data type of `ePackage` and its subpackages that the runtime has no conversion for the
 * ready-made `textConversion`, so its values load and save as their literal text instead of being
 * refused (ADR 0059). Enums, Ecore's own types, the types the runtime knows and types that already
 * have a conversion are left as they are. Returns the data types it changed.
 */
export function keepUnknownDataTypesAsText(ePackage: EPackage): EDataType[] {
  const changed: EDataType[] = [];
  const visit = (pkg: EPackage): void => {
    for (const classifier of pkg.eClassifiers) {
      if (classifier instanceof EDataType && lacksConversion(classifier)) {
        setConversion(classifier, textConversion);
        changed.push(classifier);
      }
    }
    for (const sub of pkg.eSubpackages) {
      visit(sub);
    }
  };
  visit(ePackage);
  return changed;
}

/**
 * Sapwood for TypeScript: the code generator. Turns an Ecore package into typed TypeScript
 * classes that subclass the reflective core, so generated and dynamic objects share resources
 * and the change stream. Run it with `generate`, from the command line as `sapwood-codegen`, or
 * in a Vite or Rollup build with `sapwoodCodegen`.
 */
export { constantName, generate, type FeatureProperty, type GeneratedFile, type GenerateOptions } from "./generator.js";
export { generateFromGenModel, GENMODEL_NS_URI, readGenModel, type GenModelInput } from "./genmodel.js";
export { generateFromEcore, readEcoreFile, writeGenerated } from "./ecore-file.js";
export {
  generateFamily,
  MANIFEST_FORMAT,
  readFamily,
  type EvolutionManifest,
  type FamilyVersion,
  type ManifestVersion,
} from "./family.js";
export { sapwoodCodegen, type CodegenModel, type CodegenPlugin, type CodegenPluginOptions } from "./plugin.js";

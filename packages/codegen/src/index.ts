/**
 * Sapwood for TypeScript: the code generator. Turns an Ecore package into typed TypeScript
 * classes that subclass the reflective core, so generated and dynamic objects share resources
 * and the change stream. Run it with `generate`, from the command line as `sapwood-codegen`, or
 * in a Vite or Rollup build with `sapwoodCodegen`.
 */
export { constantName, generate, generateModel, type FeatureProperty, type GeneratedFile, type GenerateOptions } from "./generator.js";
export { generateFromGenModel, GENMODEL_NS_URI, readGenModel, type GenModelInput } from "./genmodel.js";
export { generateFromEcore, generateFromEcoreFiles, readEcoreFile, readEcoreFiles, writeGenerated } from "./ecore-file.js";
export {
  generateEvolution,
  MANIFEST_FORMAT,
  readEvolution,
  type EvolutionManifest,
  type EvolutionModel,
  type EvolutionPackage,
  type ManifestModel,
  type ManifestPackage,
  type ManifestResource,
} from "./evolution.js";
export {
  sapwoodCodegen,
  type CodegenDevServer,
  type CodegenModel,
  type CodegenPlugin,
  type CodegenPluginContext,
  type CodegenPluginOptions,
} from "./plugin.js";

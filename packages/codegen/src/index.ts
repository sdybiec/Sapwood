/**
 * Sapwood for TypeScript: the code generator. Turns an Ecore package into typed TypeScript
 * classes that subclass the reflective core, so generated and dynamic objects share resources
 * and the change stream. Run it with `generate`, or from the command line as `sapwood-codegen`.
 */
export { constantName, generate, type GeneratedFile, type GenerateOptions } from "./generator.js";
export { generateFromEcore, readEcoreFile } from "./ecore-file.js";

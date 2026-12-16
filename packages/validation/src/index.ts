/**
 * Validation for Sapwood for TypeScript: Java EMF's built-in checks, with its diagnostic codes,
 * and constraints written in TypeScript. It needs only the core.
 */
export {
  Diagnostician,
  ECORE_DIAGNOSTIC_SOURCE,
  EObjectDiagnosticCode,
  globalValidators,
  validate,
  ValidatorRegistry,
  type Constraint,
  type ConstraintContext,
  type ConstraintOptions,
  type Diagnostic,
  type Severity,
} from "./validation.js";

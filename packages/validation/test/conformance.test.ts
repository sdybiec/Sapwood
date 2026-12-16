import { xmiSteps } from "../../xmi/test/xmi-steps.js";
import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import type { StepContext } from "../../core/test/conformance/runner.js";
import { validate, type Diagnostic } from "../src/index.js";

// The scenarios marked `"requires": "validation"` run here, on the core's conformance runner,
// with the validate step and, for models built from XMI documents, the XMI steps.
defineConformanceTests("validation", {
  ...xmiSteps,
  validate: async (step, context) => encodeDiagnostic(await validate(context.object(step["target"] as string)), context),
});

/** A diagnosis as traces hold it: without its message, which names objects differently in Java EMF. */
function encodeDiagnostic(diagnostic: Diagnostic, context: StepContext): unknown {
  return {
    severity: diagnostic.severity,
    source: diagnostic.source,
    code: diagnostic.code,
    data: diagnostic.data.map((datum) => context.encode(datum)),
    children: diagnostic.children.map((child) => encodeDiagnostic(child, context)),
  };
}

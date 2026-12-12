import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import { xmiSteps } from "./xmi-steps.js";

// The scenarios marked `"requires": "xmi"` run here, on the core's conformance runner, with the
// steps this package brings.
defineConformanceTests("xmi", xmiSteps);

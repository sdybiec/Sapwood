import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import { saveXmi } from "../src/index.js";

// The scenarios marked `"requires": "xmi"` run here, on the core's conformance runner, with the
// steps this package brings.
defineConformanceTests("xmi", {
  saveXmi: (step, context) => ({
    xml: context.standInAll(saveXmi(context.resource(step["resource"] as string))).split("\n"),
  }),
});

import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import { saveXmi, type XmiSaveOptions } from "../src/index.js";

// Java EMF's option names, as scenarios give them, and Sapwood's.
const OPTIONS: Readonly<Record<string, keyof XmiSaveOptions>> = {
  ENCODING: "encoding",
  DECLARE_XML: "declareXml",
  XML_VERSION: "xmlVersion",
  FORMATTED: "formatted",
  LINE_WIDTH: "lineWidth",
  KEEP_DEFAULT_CONTENT: "keepDefaultContent",
  SAVE_TYPE_INFORMATION: "saveTypeInformation",
  USE_ENCODED_ATTRIBUTE_STYLE: "useEncodedAttributeStyle",
  PROCESS_DANGLING_HREF: "processDanglingHref",
  SCHEMA_LOCATION: "schemaLocation",
};

function options(given: Record<string, unknown> | undefined): XmiSaveOptions {
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(given ?? {})) {
    const key = OPTIONS[name];
    if (key === undefined) {
      throw new Error(`no XMI save option '${name}'`);
    }
    out[key] = key === "processDanglingHref" ? (value as string).toLowerCase() : value;
  }
  return out as XmiSaveOptions;
}

// The scenarios marked `"requires": "xmi"` run here, on the core's conformance runner, with the
// steps this package brings.
defineConformanceTests("xmi", {
  saveXmi: (step, context) => {
    const text = saveXmi(context.resource(step["resource"] as string), options(step["options"] as Record<string, unknown> | undefined));
    return { xml: context.standInAll(text).split("\n") };
  },
});

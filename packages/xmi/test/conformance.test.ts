import { defineConformanceTests } from "../../core/test/conformance/harness.js";
import { loadXmi, saveXmi, type XmiSaveOptions } from "../src/index.js";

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

/** The bytes Java gives a text in an encoding, which is how the recorder hands a document over. */
function encode(text: string, encoding: string): Uint8Array {
  if (encoding === "UTF-8") {
    return new TextEncoder().encode(text);
  }
  const units = [...text].flatMap((c) => c.split("").map((unit) => unit.charCodeAt(0)));
  if (encoding === "UTF-16") {
    return Uint8Array.from([0xfe, 0xff, ...units.flatMap((unit) => [unit >> 8, unit & 0xff])]);
  }
  if (encoding === "ISO-8859-1") {
    return Uint8Array.from(units);
  }
  throw new Error(`no encoding '${encoding}' in this test`);
}

// The scenarios marked `"requires": "xmi"` run here, on the core's conformance runner, with the
// steps this package brings.
defineConformanceTests("xmi", {
  loadXmi: (step, context) => {
    const resource = context.resource(step["resource"] as string);
    try {
      loadXmi(resource, encode((step["xml"] as string[]).join("\n"), (step["encoding"] as string | undefined) ?? "UTF-8"));
    } finally {
      context.bind(resource, step["names"] as Record<string, string> | undefined);
    }
    return undefined;
  },
  saveXmi: (step, context) => {
    const text = saveXmi(context.resource(step["resource"] as string), options(step["options"] as Record<string, unknown> | undefined));
    return { xml: context.standInAll(text).split("\n") };
  },
});

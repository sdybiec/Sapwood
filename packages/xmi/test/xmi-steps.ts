import type { StepExtensions } from "../../core/test/conformance/runner.js";
import { readFileSync } from "node:fs";
import { defaultResourceFormats } from "@emf-sapwood/core";
import { fileURLToPath } from "node:url";
import { createXmiFormat, ecoreFormat, loadXmi, saveXmi, xmiFormat, type XmiSaveOptions } from "../src/index.js";

// The steps the scenarios marked `"requires": "xmi"` use. The XMI package runs those scenarios
// on dynamic objects, and the code generator on generated classes.

// Documents a scenario stores are read as XMI when a resource is loaded from them, as on the Java
// harness, where every resource but a `.json` one is an XMI resource.
defaultResourceFormats.register("xmi", xmiFormat);

/** The bytes of a fixture file, by its path in the conformance directory. */
function fixture(path: string): Uint8Array {
  return readFileSync(fileURLToPath(new URL(`../../../conformance/${path}`, import.meta.url)));
}

/** Where the first difference between two documents is, for a failing round trip. */
let firstDifference = "";

// Java EMF's option names, as scenarios give them, and Sapwood's.
const OPTIONS: Readonly<Record<string, keyof XmiSaveOptions>> = {
  ENCODING: "encoding",
  DECLARE_XML: "declareXml",
  XML_VERSION: "xmlVersion",
  FORMATTED: "formatted",
  LINE_DELIMITER: "lineDelimiter",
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

export const xmiSteps: StepExtensions = {
  loadXmi: (step, context) => {
    const resource = context.resource(step["resource"] as string);
    try {
      loadXmi(
        resource,
        step["file"] !== undefined
          ? fixture(step["file"] as string)
          : encode((step["xml"] as string[]).join("\n"), (step["encoding"] as string | undefined) ?? "UTF-8"),
        context.timeZone,
      );
    } finally {
      context.bind(resource, step["names"] as Record<string, string> | undefined);
    }
    return undefined;
  },
  saveXmi: (step, context) => {
    if (step["file"] !== undefined) {
      // A whole file is compared byte for byte; `.ecore` resources save as Java EMF's do.
      const resource = context.resource(step["resource"] as string);
      const given = step["options"] as Record<string, unknown> | undefined;
      const format = resource.uri.fileExtension === "ecore" ? ecoreFormat : xmiFormat;
      const saved =
        given === undefined && context.timeZone.timeZone === undefined
          ? format.write(resource)
          : createXmiFormat({
              ...(resource.uri.fileExtension === "ecore"
                ? { encoding: "UTF-8", lineWidth: 80, useEncodedAttributeStyle: true }
                : {}),
              ...options(given),
              ...context.timeZone,
            }).write(resource);
      const wanted = fixture(step["file"] as string);
      const same = saved.length === wanted.length && saved.every((byte, i) => byte === wanted[i]);
      if (!same) {
        const got = new TextDecoder().decode(saved).split("\n");
        const want = new TextDecoder().decode(wanted).split("\n");
        const at = want.findIndex((line, i) => line !== got[i]);
        firstDifference = `line ${at + 1}:\n  file : ${want[at]}\n  saved: ${got[at]}`;
        console.log(`${step["file"] as string} ${firstDifference}`);
      }
      return { sameAsFile: same };
    }
    // `.ecore` resources save with Java EMF's Ecore defaults, as Java EMF picks them by extension.
    const resource = context.resource(step["resource"] as string);
    const given = { ...options(step["options"] as Record<string, unknown> | undefined), ...context.timeZone };
    const text = saveXmi(
      resource,
      resource.uri.fileExtension === "ecore" ? { encoding: "UTF-8", lineWidth: 80, useEncodedAttributeStyle: true, ...given } : given,
    );
    return { xml: context.standInAll(text).split("\n") };
  },
};

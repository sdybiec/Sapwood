#!/usr/bin/env node
import { generateFromEcore } from "./ecore-file.js";

const usage = "usage: sapwood-codegen <model.ecore> <output folder> [--core <module>]";

async function main(args: readonly string[]): Promise<number> {
  const positional: string[] = [];
  let coreModule: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string;
    if (arg === "--core") {
      coreModule = args[++i];
      if (coreModule === undefined) {
        console.error(usage);
        return 2;
      }
    } else if (arg === "--help" || arg === "-h") {
      console.log(usage);
      return 0;
    } else {
      positional.push(arg);
    }
  }
  if (positional.length !== 2) {
    console.error(usage);
    return 2;
  }
  const [ecore, out] = positional as [string, string];
  const files = await generateFromEcore(ecore, out, coreModule === undefined ? {} : { coreModule });
  console.log(`wrote ${files.length} files to ${out}`);
  return 0;
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  },
);

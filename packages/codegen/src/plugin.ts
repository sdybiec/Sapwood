import { resolve } from "node:path";
import { generateFromEcore } from "./ecore-file.js";
import type { GenerateOptions } from "./generator.js";

/** A model the plugin generates: an `.ecore` file and the folder its code goes in. */
export interface CodegenModel {
  readonly ecore: string;
  readonly out: string;
}

export interface CodegenPluginOptions extends GenerateOptions {
  readonly models: readonly CodegenModel[];
}

/** What the plugin uses of a build's plugin context: Rollup's and Vite's both have it. */
export interface CodegenPluginContext {
  addWatchFile?(id: string): void;
}

/** What the plugin uses of Vite's dev server. */
export interface CodegenDevServer {
  readonly watcher: {
    add(paths: string | readonly string[]): unknown;
    on(event: "change", listener: (path: string) => void): unknown;
  };
}

/** A build plugin for Vite and Rollup, which share this shape. */
export interface CodegenPlugin {
  readonly name: string;
  buildStart(this: CodegenPluginContext): Promise<void>;
  configureServer(server: CodegenDevServer): void;
}

/**
 * A plugin for Vite and Rollup that generates the code of each model when a build starts, and
 * again when its `.ecore` file changes in watch mode or under Vite's dev server. A file whose
 * contents are unchanged is not written again, so a rebuild does not touch the generated code.
 *
 * ```ts
 * // vite.config.ts
 * import { sapwoodCodegen } from "@emf-sapwood/codegen";
 * export default { plugins: [sapwoodCodegen({ models: [{ ecore: "model/library.ecore", out: "src/generated" }] })] };
 * ```
 */
export function sapwoodCodegen(options: CodegenPluginOptions): CodegenPlugin {
  const { models, ...generateOptions } = options;
  const run = async (model: CodegenModel): Promise<void> => {
    await generateFromEcore(model.ecore, model.out, generateOptions);
  };
  return {
    name: "sapwood-codegen",
    async buildStart() {
      for (const model of models) {
        this.addWatchFile?.(resolve(model.ecore));
        await run(model);
      }
    },
    configureServer(server) {
      const byPath = new Map(models.map((model) => [resolve(model.ecore), model]));
      server.watcher.add([...byPath.keys()]);
      server.watcher.on("change", (path) => {
        const model = byPath.get(resolve(path));
        if (model !== undefined) {
          run(model).catch((error: unknown) => {
            console.error(`sapwood-codegen: ${model.ecore}: ${error instanceof Error ? error.message : String(error)}`);
          });
        }
      });
    },
  };
}

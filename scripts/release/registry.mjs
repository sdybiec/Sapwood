// Asks the npm registry about the packages.
import { scope } from "./packages.mjs";

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Whether a package, or one version of it, is on npm. Failing to find out is an error, not a "no". */
export async function onNpm(folder, version) {
  const url = `https://registry.npmjs.org/${scope}%2F${folder}${version === undefined ? "" : `/${version}`}`;
  let answer;
  for (let attempt = 0; attempt < 6; attempt++) {
    if (attempt > 0) await sleep(2 ** attempt * 1000);
    try {
      const { status } = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (status === 200) return true;
      if (status === 404) return false;
      answer = `HTTP ${status}`;
    } catch (error) {
      answer = String(error);
    }
  }
  throw new Error(`could not tell whether ${scope}/${folder} ${version ?? ""} is on npm: ${answer}`);
}

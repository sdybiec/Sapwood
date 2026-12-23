// Prints a version's release notes, its section of the changelog.
// node scripts/release/notes.mjs typescript|java X.Y.Z
import { productNamed, releaseNotes } from "./release.mjs";

console.log(releaseNotes(productNamed(process.argv[2]), process.argv[3]));

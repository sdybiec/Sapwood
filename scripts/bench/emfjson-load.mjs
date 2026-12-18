// Measures the specification's emfjson budget (ADR 0062): loading a document within 2x the time of
// JSON.parse plus creating plain objects for it. Prints the median of nine runs as JSON; timings vary
// by machine, so CI does not gate on it. Run `npm run build` first; the argument is the number of
// top-level objects (default 20000), each with two contained ones.
import { create, EcorePackage, ResourceSet, parseEmfJson, loadEmfJson } from "../../packages/core/dist/index.js";
const ecore = EcorePackage;
const make = (n) => create(ecore.getEClassifier(n));
const pkg = make("EPackage"); pkg.eSet("name", "b"); pkg.eSet("nsURI", "http://bench/1"); pkg.eSet("nsPrefix", "b");
const cls = (n) => { const c = make("EClass"); c.eSet("name", n); pkg.eGet("eClassifiers").add(c); return c; };
const Lib = cls("Library"), Book = cls("Book");
const feat = (o, k, n, t, more = {}) => { const f = make(k); f.eSet("name", n); f.eSet("eType", t); for (const [a, v] of Object.entries(more)) f.eSet(a, v); o.eGet("eStructuralFeatures").add(f); };
feat(Lib, "EAttribute", "name", ecore.getEClassifier("EString"));
feat(Lib, "EReference", "books", Book, { containment: true, upperBound: -1 });
feat(Book, "EAttribute", "title", ecore.getEClassifier("EString"));
feat(Book, "EAttribute", "pages", ecore.getEClassifier("EInt"));
feat(Book, "EAttribute", "price", ecore.getEClassifier("EDouble"));
feat(Book, "EAttribute", "tags", ecore.getEClassifier("EString"), { upperBound: -1, unique: false });
feat(Book, "EReference", "parts", Book, { containment: true, upperBound: -1 });
const N = Number(process.argv[2] ?? 20000);
const book = (i, depth) => ({ title: `Book ${i}`, pages: i % 900, price: i / 7, tags: ["a", "b"], ...(depth > 0 ? { parts: [book(i * 10 + 1, depth - 1), book(i * 10 + 2, depth - 1)] } : {}) });
const doc = { eClass: "http://bench/1#//Library", name: "L", books: Array.from({ length: N }, (_, i) => book(i, 1)) };
const text = JSON.stringify(doc);
const objects = 1 + N * 3;
const plain = (v) => Array.isArray(v) ? v.map(plain) : (v !== null && typeof v === "object") ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)])) : v;
function base() { const t = performance.now(); plain(JSON.parse(text)); return performance.now() - t; }
function sapwood() { const set = new ResourceSet(); set.packageRegistry.register(pkg); const r = set.createResource("mem:/b.json"); const t = performance.now(); loadEmfJson(r, parseEmfJson(text)); const d = performance.now() - t; if (r.errors.length) throw new Error(r.errors[0].message); return d; }
const median = (f) => { for (let i = 0; i < 3; i++) f(); const xs = Array.from({ length: 9 }, f).sort((a, b) => a - b); return xs[4]; };
const b = median(base), s = median(sapwood);
const parseOnly = median(() => { const t = performance.now(); parseEmfJson(text); return performance.now() - t; });
const jsonOnly = median(() => { const t = performance.now(); JSON.parse(text); return performance.now() - t; });
console.log(JSON.stringify({ parseOnly: +parseOnly.toFixed(1), jsonOnly: +jsonOnly.toFixed(1), objects, kb: Math.round(text.length / 1024), baseMs: +b.toFixed(1), sapwoodMs: +s.toFixed(1), ratio: +(s / b).toFixed(2) }));

# Files from Cambium

These files come from Cambium, the model evolution project (github.com/sdybiec/EMF-Model-Evolution, commit 78aeefd), and are kept exactly as they are there. The recorder does not regenerate them.

| Here | In Cambium |
| --- | --- |
| `Library/<version>/library.ecore`, `Person/<version>/person.ecore` | `examples/library-dynamic-example/src/main/resources/model/www.humanfactor.com/` |
| `Library/0.5.0/gutenberg.library`, `Library/2.1.5/gutenberg.library`, `Library/2.4.0/gutenberg.library` | `test.model/src/main/resources/model/www.humanfactor.com/Library/<version>/` |
| `emodel/emodel.ecore` | `emodel/model/emodel.ecore` |
| `emf-p2-mirror/library.ecore` | `emf-p2-mirror/library.ecore` |

The Gutenberg documents hold catalog data from Project Gutenberg as Library models. Most files were written by Java EMF on Windows, with CRLF line endings; the scenarios save them with the `LINE_DELIMITER` option (docs/decisions/0027).

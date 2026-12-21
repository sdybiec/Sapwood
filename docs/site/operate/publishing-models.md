# Publishing models

A model owned by one team and used by applications on several platforms is published once, from its Cambium project, and generated for each platform from what was published. Cambium's evolution (`.evolution`) is the one source of truth for the model's versions; everything below is derived from it on every build.

## 1. Write the evolution manifest

Cambium's Maven plugin has a `write-manifest` goal that writes the evolution manifest on every build of a model project. Add it to the project's `pom.xml`:

```xml
<plugin>
  <groupId>com.humanfactor.emf</groupId>
  <artifactId>emodel-maven-plugin</artifactId>
  <executions>
    <execution>
      <goals><goal>write-manifest</goal></goals>
      <configuration>
        <modelName>Library</modelName>
        <basePackage>com.acme.model</basePackage>
      </configuration>
    </execution>
  </executions>
</plugin>
```

and depend on Sapwood for Java, which the goal uses to write the manifest and compute each package's hash:

```xml
<dependency>
  <groupId>com.humanfactor.sapwood</groupId>
  <artifactId>sapwood-java</artifactId>
  <version>0.1.0</version>
</dependency>
```

- The goal runs in the `process-classes` phase. In place of `modelName` and `basePackage`, `facade` names the model's `<Model>Upgrade` class directly.
- It writes `<modelname>.evolution.json` to the build output, so the manifest goes into the model's published artifact beside the files it names. Set `output` (or `-Demf.manifest=…`) to write it elsewhere, and `-Demf.manifest.skip` to skip it.
- Package files that Cambium reads from other jars or bundles are copied in under the manifest's folder, keeping Cambium's `model/<host>/<Model>/<version>/` layout, so the manifest's folder is self-contained.

## 2. What the manifest says

```json
{
  "format": "cambium-evolution-manifest/1",
  "name": "Library",
  "models": [
    {
      "version": "2.4.0",
      "resource": { "extension": "xmi", "contentType": "http://www.humanfactor.com/Library/2.4.0" },
      "packages": [
        { "packageId": "Library", "version": "2.4.0", "nsURI": "http://www.humanfactor.com/Library/2.4.0",
          "ecore": "Library/2.4.0/library.ecore", "hash": "sha256:9a422d4e…" },
        { "packageId": "Person", "version": "1.1.0", "nsURI": "http://www.humanfactor.com/Person/1.1.0",
          "ecore": "Person/1.1.0/person.ecore", "hash": "sha256:10915811…" }
      ]
    }
  ]
}
```

- `models` lists every version of the model, oldest first, in one straight line.
- Each package has its Cambium ID, its own version, its namespace URI, its `.ecore` file (or `genmodel` for a generated package) relative to the manifest, and its metamodel hash, the same hash a client sends when it opens a document over the Sapwood Protocol.
- `resource` gives the model version's file extension and content type.

The full format is in ADR 0042 (`docs/decisions/0042-evolution-manifest.md` in the repository).

## 3. Generate the npm package

Each model evolution becomes one npm package. In the TypeScript project that publishes it, generate from the manifest:

```bash
npx sapwood-codegen library.evolution.json src/generated
```

or call `generateEvolution(manifest, outDir)` from `@emf-sapwood/codegen`.

- The generator reads every package, checks each namespace URI and hash against the manifest, and refuses a mismatch.
- The output is the newest model version's typed classes, with each dependent package in a folder of its name.
- `versions.ts` lists every version and holds the helpers applications use to detect and refuse other versions; see [Metamodel versions](/guide/versions).
- The consuming project names the npm package; the manifest doesn't.

## Publishing a new version

1. Add the version to the model's Cambium evolution, with its migrator.
2. Build and publish the model project: the manifest is rewritten from the evolution.
3. Generate and publish a new version of the npm package.
4. Deploy the evolution on the server, so it can upgrade older documents ([Running a server](./running-a-server)).

A published model version never changes: change the model by adding a version.

package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.humanfactor.emf.emodel.EModel;
import com.humanfactor.emf.emodel.EModelEvolution;
import com.humanfactor.emf.emodel.EModelFactory;
import com.humanfactor.emf.emodel.EPackageEvolution;
import com.humanfactor.emf.emodel.GeneratedEPackageDescriptor;
import com.humanfactor.emf.upgrade.VersionIdentifier;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.eclipse.emf.common.util.URI;
import org.junit.jupiter.api.Test;

/** The evolution manifest is Cambium's evolution written out (ADR 0042). */
class EvolutionManifestTest {
  private static final Path CAMBIUM = Path.of("../../conformance/metamodels/cambium").toAbsolutePath().normalize();
  private static final Path SHELF = Path.of("../../conformance/metamodels/evolution").toAbsolutePath().normalize();
  private static final Map<String, String> FILES = Map.of("Library", "library.ecore", "Person", "person.ecore");

  /** Library 2.4.0 with Person 1.1.0 declared as its dependent package, as Cambium declares it. */
  static Evolution library() {
    return Evolution.fromModelDirectory(CAMBIUM, FILES, "Library", List.of(),
        Map.of("2.4.0", List.of(new Evolution.Dependency("Person", "1.1.0"))));
  }

  /**
   * Library 2.4.0 as Cambium itself declares it: a generated package with Person 1.1.0, also
   * generated, as its dependent package, each known by its {@code .genmodel}.
   */
  static EModelEvolution generatedLibrary() throws Exception {
    EModelFactory factory = EModelFactory.eINSTANCE;
    EModelEvolution evolution = factory.createEModelEvolution();
    EModel model = factory.createEModel();
    model.setVersionId(new VersionIdentifier("2.4.0"));
    for (String[] each : new String[][] {
        {"Library", "2.4.0", "http://www.humanfactor.com/Library/2.4.0", "Library/2.4.0/library.genmodel"},
        {"Person", "1.1.0", "http://www.humanfactor.com/Person/1.1.0", "Person/1.1.0/person.genmodel"}}) {
      EPackageEvolution lineage = factory.createEPackageEvolution();
      lineage.setPackageId(each[0]);
      GeneratedEPackageDescriptor descriptor = factory.createGeneratedEPackageDescriptor();
      descriptor.setVersionId(new VersionIdentifier(each[1]));
      descriptor.setNsURI(each[2]);
      descriptor.setGenModelURI(URI.createFileURI(CAMBIUM.resolve(each[3]).toString()));
      lineage.getGeneratedEPackageDescriptors().add(descriptor);
      evolution.getPackageEvolutions().add(lineage);
      model.getDependentEPackages().add(descriptor);
    }
    evolution.getModels().add(model);
    return evolution;
  }

  @Test
  void writesTheCommittedGeneratedLibraryManifest() throws Exception {
    JsonNode committed = new ObjectMapper().readTree(CAMBIUM.resolve("library-generated.evolution.json").toFile());
    assertEquals(committed, EvolutionManifest.of(generatedLibrary(), CAMBIUM));
  }

  @Test
  void namesAGeneratedPackagesGenModelWithTheHashOfItsEcore() throws Exception {
    JsonNode generated = EvolutionManifest.of(generatedLibrary(), CAMBIUM).get("models").get(0).get("packages");
    JsonNode dynamic = EvolutionManifest.of(library().model(), CAMBIUM).get("models").get(0).get("packages");
    assertEquals("Library/2.4.0/library.genmodel", generated.get(0).get("genmodel").asText());
    assertEquals("Person/1.1.0/person.genmodel", generated.get(1).get("genmodel").asText());
    for (int i = 0; i < 2; i++) {
      assertEquals(dynamic.get(i).get("hash"), generated.get(i).get("hash"));
    }
  }

  @Test
  void refusesAVersionThatDoesNotMigrateToTheNext() {
    Evolution partial = Evolution.fromDirectory(SHELF, "shelf.ecore", "Shelf", List.of(new EvolutionTest.Step1()));
    IllegalArgumentException e =
        assertThrows(IllegalArgumentException.class, () -> EvolutionManifest.of(partial.model(), SHELF));
    assertTrue(e.getMessage().contains("1.1.0 must migrate to 2.0.0"), e.getMessage());
  }

  @Test
  void carriesEachVersionsFileExtensionAndContentType() {
    Evolution shelf = Evolution.fromDirectory(SHELF, "shelf.ecore", "Shelf", List.of(new EvolutionTest.Step1(), new EvolutionTest.Step2()));
    JsonNode resource = EvolutionManifest.of(shelf.model(), SHELF).get("models").get(1).get("resource");
    assertEquals("xmi", resource.get("extension").asText());
    assertEquals("http://sapwood.dev/Shelf/1.1.0", resource.get("contentType").asText());
  }

  @Test
  void writesTheCommittedLibraryManifest() throws Exception {
    JsonNode committed = new ObjectMapper().readTree(CAMBIUM.resolve("library.evolution.json").toFile());
    assertEquals(committed, EvolutionManifest.of(library().model(), CAMBIUM));
  }

  @Test
  void listsTheRootPackageFirstThenItsDependents() {
    JsonNode manifest = EvolutionManifest.of(library().model(), CAMBIUM);
    assertEquals("Library", manifest.get("name").asText());
    JsonNode packages = manifest.get("models").get(0).get("packages");
    assertEquals(2, packages.size());
    assertEquals("http://www.humanfactor.com/Library/2.4.0", packages.get(0).get("nsURI").asText());
    assertEquals("Library/2.4.0/library.ecore", packages.get(0).get("ecore").asText());
    assertEquals("Person", packages.get(1).get("packageId").asText());
    assertEquals("1.1.0", packages.get(1).get("version").asText());
    assertEquals("Person/1.1.0/person.ecore", packages.get(1).get("ecore").asText());
    assertTrue(packages.get(1).get("hash").asText().startsWith("sha256:"));
  }

  @Test
  void refusesAReferenceToAnUndeclaredPackage() {
    Evolution undeclared = Evolution.fromModelDirectory(CAMBIUM, FILES, "Library", List.of(), Map.of());
    IllegalArgumentException e =
        assertThrows(IllegalArgumentException.class, () -> EvolutionManifest.of(undeclared.model(), CAMBIUM));
    assertTrue(e.getMessage().contains("http://www.humanfactor.com/Person/1.1.0"), e.getMessage());
  }

  @Test
  void refusesADependencyOnAMissingVersion() {
    assertThrows(IllegalStateException.class, () -> Evolution.fromModelDirectory(CAMBIUM, FILES, "Library", List.of(),
        Map.of("2.4.0", List.of(new Evolution.Dependency("Person", "9.9.9")))));
  }
}

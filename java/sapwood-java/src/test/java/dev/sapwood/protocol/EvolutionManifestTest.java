package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The evolution manifest is Cambium's evolution written out (ADR 0042). */
class EvolutionManifestTest {
  private static final Path CAMBIUM = Path.of("../../conformance/metamodels/cambium").toAbsolutePath().normalize();
  private static final Map<String, String> FILES = Map.of("Library", "library.ecore", "Person", "person.ecore");

  /** Library 2.4.0 with Person 1.1.0 declared as its dependent package, as Cambium declares it. */
  static Evolution library() {
    return Evolution.fromModelDirectory(CAMBIUM, FILES, "Library", List.of(),
        Map.of("2.4.0", List.of(new Evolution.Dependency("Person", "1.1.0"))));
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

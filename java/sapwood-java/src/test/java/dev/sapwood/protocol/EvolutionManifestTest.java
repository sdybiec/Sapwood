package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class EvolutionManifestTest {
  private static final Path METAMODELS = Path.of("../../conformance/metamodels");

  @Test
  void theCommittedShelfManifestIsWhatJavaWrites() throws Exception {
    Path dir = METAMODELS.resolve("evolution");
    JsonNode committed = new ObjectMapper().readTree(Files.readString(dir.resolve("shelf.evolution.json")));
    assertEquals(committed, EvolutionManifest.of(dir.resolve("model"), "shelf.ecore", "Shelf", dir));
  }

  @Test
  void listsVersionsOldestFirstWithTheirHashes() {
    Path dir = METAMODELS.resolve("evolution");
    JsonNode manifest = EvolutionManifest.of(dir.resolve("model"), "shelf.ecore", "Shelf", dir);
    assertEquals("cambium-evolution-manifest/1", manifest.get("format").asText());
    assertEquals(3, manifest.get("versions").size());
    assertEquals("1.0.0", manifest.get("versions").get(0).get("version").asText());
    assertEquals("2.0.0", manifest.get("versions").get(2).get("version").asText());
    assertEquals("model/sapwood.dev/Shelf/1.1.0/shelf.ecore", manifest.get("versions").get(1).get("ecore").asText());
    assertEquals("http://sapwood.dev/Shelf/2.0.0", manifest.get("versions").get(2).get("nsURI").asText());
    assertEquals(0, manifest.get("versions").get(0).get("requires").size());
  }

  @Test
  void namesThePackagesOfOtherFamiliesAVersionRefersTo() throws Exception {
    Path dir = METAMODELS.resolve("cambium");
    JsonNode manifest = EvolutionManifest.of(dir, "library.ecore", "Library", dir);
    JsonNode version = manifest.get("versions").get(0);
    assertEquals("Library/2.4.0/library.ecore", version.get("ecore").asText());
    assertEquals(1, version.get("requires").size());
    assertEquals("http://www.humanfactor.com/Person/1.1.0", version.get("requires").get(0).asText());
  }

  @Test
  void refusesAFamilyWithNoVersions() {
    assertThrows(IllegalArgumentException.class, () -> EvolutionManifest.of(METAMODELS.resolve("evolution/model"), "shelf.ecore", "Nothing", METAMODELS));
  }
}

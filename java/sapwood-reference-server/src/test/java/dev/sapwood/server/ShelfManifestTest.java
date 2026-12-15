package dev.sapwood.server;

import static org.junit.jupiter.api.Assertions.assertEquals;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import dev.sapwood.protocol.EvolutionManifest;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

/** The committed Shelf manifest is the evolution the server runs, written out (ADR 0042). */
class ShelfManifestTest {
  private static final Path DIR = Path.of("../../conformance/metamodels/evolution").toAbsolutePath().normalize();

  @Test
  void writesTheCommittedShelfManifest() throws Exception {
    JsonNode committed = new ObjectMapper().readTree(DIR.resolve("shelf.evolution.json").toFile());
    assertEquals(committed, EvolutionManifest.of(new ShelfEvolution().apply(DIR).model(), DIR));
  }
}

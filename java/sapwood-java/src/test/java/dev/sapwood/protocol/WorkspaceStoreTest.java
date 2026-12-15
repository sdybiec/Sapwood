package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

/** A workspace with a store keeps its documents as XMI files, and a new one reads them back. */
class WorkspaceStoreTest {
  private static final String DOC = "shop/items.json";

  @TempDir Path dir;

  private EPackage pkg;
  private Workspace workspace;
  private Items.Client client;

  @BeforeEach
  void start() throws IOException {
    pkg = Items.metamodel();
    workspace = new Workspace(List.of(pkg));
    workspace.setStore(dir);
    client = new Items.Client(workspace, DOC, pkg);
  }

  /** A workspace started afresh on the same directory, as after a restart. */
  private Workspace restarted() throws IOException {
    Workspace again = new Workspace(List.of(Items.metamodel()));
    again.setStore(dir);
    return again;
  }

  private Path file() {
    return dir.resolve("shop%2Fitems.json.xmi");
  }

  @Test
  void documentsSurviveARestartWithTheirIdsAndVersions() throws IOException {
    assertInstanceOf(Workspace.Applied.class, client.change(roots -> roots.add(client.item("a", "Apple"))));
    assertInstanceOf(Workspace.Applied.class, client.change(roots -> roots.add(client.item("b", "Banana"))));
    JsonNode before = workspace.snapshot(DOC);

    Workspace again = restarted();
    assertEquals(2, again.version(DOC));
    // The same objects, with the same IDs, so a client's references still find them.
    assertEquals(before, again.snapshot(DOC));
  }

  @Test
  void theFileIsPlainXmiWithTheObjectsIds() throws IOException {
    client.change(roots -> roots.add(client.item("a", "Apple")));
    String id = client.resource.getID(client.resource.getContents().get(0));
    String xmi = Files.readString(file(), StandardCharsets.UTF_8);
    assertTrue(xmi.startsWith("<?xml version=\"1.0\" encoding=\"UTF-8\"?>"), xmi);
    assertTrue(xmi.contains("xmi:id=\"" + id + "\""), xmi);
    assertTrue(xmi.contains("name=\"Apple\""), xmi);
    JsonNode index = Items.MAPPER.readTree(dir.resolve("index.json").toFile());
    assertEquals(DOC, index.get("documents").get(0).get("uri").asText());
    assertEquals("shop%2Fitems.json.xmi", index.get("documents").get(0).get("file").asText());
    assertEquals(1, index.get("documents").get(0).get("version").asInt());
  }

  @Test
  void afterARestartAClientWithAnOlderVersionGetsASnapshotAndTheCurrentOneGoesOn() throws IOException {
    client.change(roots -> roots.add(client.item("a", "Apple")));
    client.change(roots -> roots.add(client.item("b", "Banana")));
    Workspace again = restarted();
    // The changes that led to version 2 are not kept: an open from version 1 gets a snapshot.
    assertTrue(again.changesSince(DOC, 1).isEmpty());
    assertEquals(List.of(), again.changesSince(DOC, 2).orElseThrow());

    Items.Client later = new Items.Client(again, DOC, pkg);
    later.version = 2;
    // The client knows the document at version 2: its objects, with their IDs.
    try (var in = new java.io.ByteArrayInputStream(Items.MAPPER.writeValueAsBytes(again.snapshot(DOC)))) {
      later.resource.load(in, null);
    }
    EObject b = later.resource.getContents().get(1);
    assertInstanceOf(Workspace.Applied.class, later.change(roots -> b.eSet(later.item.getEStructuralFeature("name"), "Blueberry")));
    assertEquals(3, restarted().version(DOC));
    assertTrue(Files.readString(file()).contains("Blueberry"));
  }

  @Test
  void aChangeThatCannotBeStoredIsNotApplied() throws IOException {
    client.change(roots -> roots.add(client.item("a", "Apple")));
    JsonNode before = workspace.snapshot(DOC);
    // A non-empty directory where the file goes: the store cannot replace it.
    Files.delete(file());
    Files.createDirectories(file().resolve("in-the-way"));

    UncheckedIOException failure =
        assertThrows(UncheckedIOException.class, () -> client.change(roots -> roots.add(client.item("b", "Banana"))));
    assertTrue(failure.getMessage().startsWith("could not store " + DOC), failure.getMessage());
    assertEquals(1, workspace.version(DOC));
    assertEquals(before, workspace.snapshot(DOC));
  }

  @Test
  void loadingADocumentStoresIt() throws IOException {
    client.change(roots -> roots.add(client.item("a", "Apple")));
    byte[] document = Items.MAPPER.writeValueAsBytes(workspace.snapshot(DOC));
    Workspace other = new Workspace(List.of(Items.metamodel()));
    Path elsewhere = dir.resolve("elsewhere");
    other.setStore(elsewhere);
    other.load("copy.json", document);
    assertTrue(Files.exists(elsewhere.resolve("copy.json.xmi")));
    Workspace again = new Workspace(List.of(Items.metamodel()));
    again.setStore(elsewhere);
    assertEquals(0, again.version("copy.json"));
    assertEquals(other.snapshot("copy.json"), again.snapshot("copy.json"));
  }

  @Test
  void withoutAStoreNothingIsWritten() throws IOException {
    Workspace memory = new Workspace(List.of(Items.metamodel()));
    Items.Client inMemory = new Items.Client(memory, DOC, pkg);
    inMemory.change(roots -> roots.add(inMemory.item("a", "Apple")));
    assertFalse(Files.exists(file()));
  }
}

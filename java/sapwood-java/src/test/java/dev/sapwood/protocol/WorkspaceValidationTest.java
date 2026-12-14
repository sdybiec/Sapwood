package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.io.IOException;
import java.util.List;
import java.util.function.Consumer;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emfcloud.jackson.resource.JsonUuidResource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A validating workspace rejects a change that adds a validation error, and only such a change. */
class WorkspaceValidationTest {
  private static final String DOC = "items.json";

  private Workspace workspace;
  private Items.Client client;
  private EClass item;

  @BeforeEach
  void start() {
    EPackage pkg = Items.metamodel();
    workspace = new Workspace(List.of(pkg));
    workspace.setValidating(true);
    client = new Items.Client(workspace, DOC, pkg);
    item = client.item;
  }

  private EObject item(String id, String name) {
    return client.item(id, name);
  }

  private JsonNode edit(Consumer<EList<EObject>> body) throws IOException {
    return client.edit(body);
  }

  private Workspace.Outcome send(JsonNode change) {
    return client.send(change);
  }

  private JsonUuidResource resource() {
    return client.resource;
  }

  @Test
  void aChangeThatAddsAnErrorIsRejectedAndUndone() throws IOException {
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", "Apple")))));
    JsonNode before = workspace.snapshot(DOC);

    // A second item with the same ID is an error the document did not have.
    Workspace.Rejected rejected = assertInstanceOf(Workspace.Rejected.class, send(edit(roots -> roots.add(item("a", "Avocado")))));
    assertEquals("validation", rejected.reason());
    assertEquals(1, rejected.diagnostics().size(), rejected.diagnostics().toString());
    assertTrue(rejected.diagnostics().get(0).contains("Item "), rejected.diagnostics().toString());
    // Nothing of it is left on the server.
    assertEquals(before, workspace.snapshot(DOC));
    assertEquals(1, workspace.version(DOC));
  }

  @Test
  void anErrorTheDocumentAlreadyHadDoesNotStopOtherChanges() throws IOException {
    // Validation is off for the first change, so the document starts with an item missing its name.
    workspace.setValidating(false);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", null)))));
    workspace.setValidating(true);

    // Adding a valid item leaves that error as it was.
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("b", "Banana")))));
    // Renaming the valid item keeps it valid; the old error is still there and does not count.
    EObject b = resource().getContents().get(1);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> b.eSet(item.getEStructuralFeature("name"), "Blueberry"))));
    // Unsetting the name adds a second missing-name error, on another object.
    Workspace.Rejected rejected =
        assertInstanceOf(Workspace.Rejected.class, send(edit(roots -> b.eUnset(item.getEStructuralFeature("name")))));
    assertEquals("validation", rejected.reason());
    assertEquals(1, rejected.diagnostics().size(), rejected.diagnostics().toString());
    assertTrue(rejected.diagnostics().get(0).contains("'name'"), rejected.diagnostics().toString());
    assertEquals(3, workspace.version(DOC));
  }

  @Test
  void fixingAnErrorIsAccepted() throws IOException {
    workspace.setValidating(false);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", null)))));
    workspace.setValidating(true);
    EObject a = resource().getContents().get(0);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> a.eSet(item.getEStructuralFeature("name"), "Apple"))));
  }

  @Test
  void withoutValidationEveryReadableChangeIsApplied() throws IOException {
    workspace.setValidating(false);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", "Apple")))));
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", "Avocado")))));
  }
}

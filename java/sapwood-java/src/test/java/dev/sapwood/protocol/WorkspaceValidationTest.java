package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcoreFactory;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.change.ChangeDescription;
import org.eclipse.emf.ecore.change.util.ChangeRecorder;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceImpl;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emfcloud.jackson.resource.JsonUuidResource;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** A validating workspace rejects a change that adds a validation error, and only such a change. */
class WorkspaceValidationTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final String DOC = "items.json";

  private Workspace workspace;
  private ResourceSet client;
  private EClass item;
  private JsonUuidResource resource;
  private int version;

  /** Items have a unique {@code id} and a required {@code name}. */
  private static EPackage items() {
    EPackage pkg = EcoreFactory.eINSTANCE.createEPackage();
    pkg.setName("items");
    pkg.setNsPrefix("items");
    pkg.setNsURI("http://sapwood.example/java-validation");
    EClass item = EcoreFactory.eINSTANCE.createEClass();
    item.setName("Item");
    EAttribute id = EcoreFactory.eINSTANCE.createEAttribute();
    id.setName("id");
    id.setEType(EcorePackage.Literals.ESTRING);
    id.setID(true);
    EAttribute name = EcoreFactory.eINSTANCE.createEAttribute();
    name.setName("name");
    name.setEType(EcorePackage.Literals.ESTRING);
    name.setLowerBound(1);
    item.getEStructuralFeatures().addAll(List.of(id, name));
    pkg.getEClassifiers().add(item);
    return pkg;
  }

  @BeforeEach
  void start() throws IOException {
    EPackage pkg = items();
    workspace = new Workspace(List.of(pkg));
    workspace.setValidating(true);
    // The client has a copy of the metamodel, in a resource at its namespace URI, as emfjson needs.
    client = new ResourceSetImpl();
    EPackage copy = EcoreUtil.copy(pkg);
    Resource metamodel = new ResourceImpl(URI.createURI(copy.getNsURI()));
    metamodel.getContents().add(copy);
    client.getResources().add(metamodel);
    client.getPackageRegistry().put(copy.getNsURI(), copy);
    item = (EClass) copy.getEClassifier("Item");
    resource = new JsonUuidResource(URI.createURI(DOC), ChangeFormat.idMapper());
    client.getResources().add(resource);
  }

  private EObject item(String id, String name) {
    EObject object = EcoreUtil.create(item);
    object.eSet(item.getEStructuralFeature("id"), id);
    if (name != null) {
      object.eSet(item.getEStructuralFeature("name"), name);
    }
    return object;
  }

  /** Makes a change on the client and returns it in the change format. */
  private JsonNode edit(Consumer<EList<EObject>> body) throws IOException {
    ChangeRecorder recorder = new ChangeRecorder(resource);
    body.accept(resource.getContents());
    ChangeDescription description = recorder.endRecording();
    recorder.dispose();
    Map<EObject, String> ids = new IdentityHashMap<>();
    for (Iterator<EObject> all = resource.getAllContents(); all.hasNext(); ) {
      EObject object = all.next();
      ids.put(object, resource.getID(object));
    }
    description.applyAndReverse();
    byte[] document = ChangeFormat.write(description, Workspace.changeURI(DOC), client, ids::get);
    description.applyAndReverse();
    ids.forEach((object, id) -> resource.setID(object, id));
    return MAPPER.readTree(document);
  }

  /** Sends a change from the client's version; an applied one moves the client on. */
  private Workspace.Outcome send(JsonNode change) {
    Workspace.Outcome outcome = workspace.change(DOC, version, change);
    if (outcome instanceof Workspace.Applied applied) {
      version = applied.version();
    }
    return outcome;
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
    EObject b = resource.getContents().get(1);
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
    EObject a = resource.getContents().get(0);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> a.eSet(item.getEStructuralFeature("name"), "Apple"))));
  }

  @Test
  void withoutValidationEveryReadableChangeIsApplied() throws IOException {
    workspace.setValidating(false);
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", "Apple")))));
    assertInstanceOf(Workspace.Applied.class, send(edit(roots -> roots.add(item("a", "Avocado")))));
  }
}

package dev.sapwood.protocol;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.nio.charset.StandardCharsets;
import java.util.List;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EReference;
import org.eclipse.emf.ecore.EcoreFactory;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.change.ChangeDescription;
import org.eclipse.emf.ecore.change.util.ChangeRecorder;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceImpl;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

class ChangeFormatTest {
  private static final URI CHANGE = URI.createURI("mem:/models/change.json");

  private ResourceSet resourceSet;
  private EClass node;
  private EAttribute name;
  private EReference children;
  private EReference friend;
  private EObject root;
  private EObject first;

  @BeforeEach
  void model() {
    EPackage pkg = EcoreFactory.eINSTANCE.createEPackage();
    pkg.setName("t");
    pkg.setNsPrefix("t");
    pkg.setNsURI("http://sapwood.example/java-test");
    node = EcoreFactory.eINSTANCE.createEClass();
    node.setName("Node");
    name = EcoreFactory.eINSTANCE.createEAttribute();
    name.setName("name");
    name.setEType(EcorePackage.Literals.ESTRING);
    children = EcoreFactory.eINSTANCE.createEReference();
    children.setName("children");
    children.setEType(node);
    children.setUpperBound(-1);
    children.setContainment(true);
    friend = EcoreFactory.eINSTANCE.createEReference();
    friend.setName("friend");
    friend.setEType(node);
    node.getEStructuralFeatures().addAll(List.of(name, children, friend));
    pkg.getEClassifiers().add(node);

    resourceSet = new ResourceSetImpl();
    resourceSet.getPackageRegistry().put(pkg.getNsURI(), pkg);
    // emfjson names classes by URI, so the package is in a resource at its namespace URI.
    Resource metamodel = new ResourceImpl(URI.createURI(pkg.getNsURI()));
    metamodel.getContents().add(pkg);
    resourceSet.getResources().add(metamodel);
    Resource resource = new ResourceImpl(URI.createURI("mem:/models/model.xmi"));
    resourceSet.getResources().add(resource);
    root = EcoreUtil.create(node);
    first = EcoreUtil.create(node);
    resource.getContents().add(root);
    list(root).add(first);
    first.eSet(name, "first");
  }

  @SuppressWarnings("unchecked")
  private EList<EObject> list(EObject object) {
    return (EList<EObject>) object.eGet(children);
  }

  private ChangeDescription record(Runnable edits) {
    ChangeRecorder recorder = new ChangeRecorder(resourceSet);
    edits.run();
    return recorder.endRecording();
  }

  @Test
  void aDescriptionReadBackUndoesAndRedoes() {
    EObject second = EcoreUtil.create(node);
    ChangeDescription recorded =
        record(
            () -> {
              first.eSet(name, "renamed");
              root.eSet(friend, first);
              list(root).add(second);
            });
    byte[] document = ChangeFormat.write(recorded, CHANGE, resourceSet);
    String text = new String(document, StandardCharsets.UTF_8);
    assertTrue(text.contains("model.xmi#//@children.0"), text);
    assertEquals(2, resourceSet.getResources().size());

    ChangeDescription read = ChangeFormat.read(document, CHANGE, resourceSet);
    assertEquals(2, resourceSet.getResources().size());
    read.applyAndReverse();
    assertEquals("first", first.eGet(name));
    assertFalse(root.eIsSet(friend));
    assertEquals(List.of(first), list(root));

    read.applyAndReverse();
    assertEquals("renamed", first.eGet(name));
    assertSame(first, root.eGet(friend));
    assertEquals(List.of(first, second), list(root));
  }

  @Test
  void referencesAreTheModelsOwnObjectsNotProxies() {
    root.eSet(friend, first);
    ChangeDescription recorded = record(() -> root.eUnset(friend));
    ChangeDescription read = ChangeFormat.read(ChangeFormat.write(recorded, CHANGE, resourceSet), CHANGE, resourceSet);
    read.apply();
    assertSame(first, root.eGet(friend, false));
  }

  @Test
  void aDocumentThatIsNotAChangeDescriptionIsRefused() {
    byte[] document =
        "{\"eClass\":\"http://sapwood.example/java-test#//Node\"}".getBytes(StandardCharsets.UTF_8);
    assertThrows(IllegalArgumentException.class, () -> ChangeFormat.read(document, CHANGE, resourceSet));
    assertEquals(2, resourceSet.getResources().size());
  }
}

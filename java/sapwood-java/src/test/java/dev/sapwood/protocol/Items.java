package dev.sapwood.protocol;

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

/**
 * A small metamodel for workspace tests, items with a unique {@code id} and a required {@code
 * name}, and a client that edits one document of them and sends its changes to a workspace.
 */
final class Items {
  static final ObjectMapper MAPPER = new ObjectMapper();

  private Items() {}

  static EPackage metamodel() {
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

  /** A client with its own copy of the metamodel and of one document. */
  static final class Client {
    final Workspace workspace;
    final String uri;
    final EClass item;
    final JsonUuidResource resource;
    final ResourceSet resourceSet = new ResourceSetImpl();
    int version;

    Client(Workspace workspace, String uri, EPackage pkg) {
      this.workspace = workspace;
      this.uri = uri;
      // A copy of the metamodel, in a resource at its namespace URI, as emfjson needs.
      EPackage copy = EcoreUtil.copy(pkg);
      Resource metamodel = new ResourceImpl(URI.createURI(copy.getNsURI()));
      metamodel.getContents().add(copy);
      resourceSet.getResources().add(metamodel);
      resourceSet.getPackageRegistry().put(copy.getNsURI(), copy);
      item = (EClass) copy.getEClassifier("Item");
      resource = new JsonUuidResource(URI.createURI(uri), ChangeFormat.idMapper());
      resourceSet.getResources().add(resource);
    }

    EObject item(String id, String name) {
      EObject object = EcoreUtil.create(item);
      object.eSet(item.getEStructuralFeature("id"), id);
      if (name != null) {
        object.eSet(item.getEStructuralFeature("name"), name);
      }
      return object;
    }

    /** Makes a change locally and returns it in the change format. */
    JsonNode edit(Consumer<EList<EObject>> body) throws IOException {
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
      byte[] document = ChangeFormat.write(description, Workspace.changeURI(uri), resourceSet, ids::get);
      description.applyAndReverse();
      ids.forEach((object, id) -> resource.setID(object, id));
      return MAPPER.readTree(document);
    }

    /** Sends a change from the client's version; an applied one moves the client on. */
    Workspace.Outcome send(JsonNode change) {
      Workspace.Outcome outcome = workspace.change(uri, version, change);
      if (outcome instanceof Workspace.Applied applied) {
        version = applied.version();
      }
      return outcome;
    }

    /** Edits and sends. */
    Workspace.Outcome change(Consumer<EList<EObject>> body) throws IOException {
      return send(edit(body));
    }
  }
}

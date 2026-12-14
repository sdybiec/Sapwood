package dev.sapwood.protocol;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EStructuralFeature;
import org.eclipse.emf.ecore.change.ChangeDescription;
import org.eclipse.emf.ecore.change.ChangePackage;
import org.eclipse.emf.ecore.change.FeatureChange;
import org.eclipse.emf.ecore.change.ResourceChange;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceImpl;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emfcloud.jackson.resource.JsonUuidResource;

/**
 * The resources of one workspace of the reference server, on Java EMF: each one an emfjson
 * resource whose objects have UUIDs, with a version that every applied change increments.
 *
 * <p>Changes come in the Sapwood Protocol's change format, as forward descriptions: applying one
 * with {@link ChangeDescription#apply()} brings the resource from the version the client started
 * from to the client's state. A change made against an older version is still applied when it
 * touches no object and feature changed since; otherwise it is rejected as a conflict.
 */
public final class Workspace {
  /** What happened to a change. */
  public sealed interface Outcome permits Applied, Rejected {}

  /** The change is applied and the resource is at {@code version}; {@code change} goes to the other clients. */
  public record Applied(int version, JsonNode change) implements Outcome {}

  /** The change is not applied. {@code reason} is {@code conflict} or {@code validation}. */
  public record Rejected(String reason, List<String> diagnostics) implements Outcome {}

  /** An applied change, by the version it made. */
  public record Entry(int version, JsonNode change) {}

  private static final class Document {
    final JsonUuidResource resource;
    int version;
    final List<Entry> history = new ArrayList<>();
    final List<Set<String>> touched = new ArrayList<>();

    Document(JsonUuidResource resource) {
      this.resource = resource;
    }
  }

  private final ObjectMapper mapper = new ObjectMapper();
  private final ResourceSet resourceSet = new ResourceSetImpl();
  private final Map<String, Document> documents = new HashMap<>();

  /**
   * A workspace that knows the given metamodels. emfjson names classes by URI, so a package that
   * is in a resource must be in one named by the namespace URI of its root package; one that is
   * in none is put in such a resource.
   */
  public Workspace(Collection<EPackage> packages) {
    // Change documents name the change metamodel's classes; a server process may not have touched it yet.
    resourceSet.getPackageRegistry().put(ChangePackage.eNS_URI, ChangePackage.eINSTANCE);
    for (EPackage pkg : packages) {
      resourceSet.getPackageRegistry().put(pkg.getNsURI(), pkg);
      if (pkg.eResource() == null) {
        Resource metamodel = new ResourceImpl(URI.createURI(pkg.getNsURI()));
        metamodel.getContents().add(pkg);
        resourceSet.getResources().add(metamodel);
      } else {
        EPackage root = pkg;
        while (root.getESuperPackage() != null) {
          root = root.getESuperPackage();
        }
        if (!pkg.eResource().getURI().toString().equals(root.getNsURI())) {
          throw new IllegalArgumentException(
              "package " + pkg.getNsURI() + " is in a resource at " + pkg.eResource().getURI() + ", not at " + root.getNsURI());
        }
      }
    }
  }

  /** The resource set the workspace's resources are in. */
  public ResourceSet resourceSet() {
    return resourceSet;
  }

  /** The URI a change document about the resource at {@code uri} is read and written at. */
  public static URI changeURI(String uri) {
    return URI.createURI(uri + ".change");
  }

  /** Puts a document in the workspace as the resource at {@code uri}, at version 0. */
  public synchronized void load(String uri, byte[] document) {
    Document loaded = document(uri);
    try {
      loaded.resource.unload();
      loaded.resource.load(new ByteArrayInputStream(document), null);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
    loaded.version = 0;
    loaded.history.clear();
    loaded.touched.clear();
  }

  /** The resource at {@code uri}, empty at version 0 if the workspace did not have it. */
  public synchronized Resource resource(String uri) {
    return document(uri).resource;
  }

  public synchronized int version(String uri) {
    return document(uri).version;
  }

  /** The resource at {@code uri} as emfjson, with the ID of each object. */
  public synchronized JsonNode snapshot(String uri) {
    try {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      document(uri).resource.save(out, null);
      return mapper.readTree(out.toByteArray());
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** The changes made after {@code version}, oldest first, or empty if the workspace no longer has them all. */
  public synchronized Optional<List<Entry>> changesSince(String uri, int version) {
    Document document = document(uri);
    if (version < 0 || version > document.version) {
      return Optional.empty();
    }
    int first = document.version - document.history.size();
    if (version < first) {
      return Optional.empty();
    }
    return Optional.of(List.copyOf(document.history.subList(version - first, document.history.size())));
  }

  /**
   * Applies a change made by a client against version {@code base} of the resource at {@code uri}.
   *
   * @param change the change description, in the Sapwood Protocol's change format
   */
  public synchronized Outcome change(String uri, int base, JsonNode change) {
    Document document = document(uri);
    if (base < 0 || base > document.version) {
      return new Rejected("conflict", List.of("version " + base + " is not a version of " + uri));
    }
    ChangeFormat.Read read;
    byte[] bytes;
    try {
      bytes = mapper.writeValueAsBytes(change);
      read = ChangeFormat.readWithIds(bytes, changeURI(uri), resourceSet);
    } catch (IOException | RuntimeException e) {
      return new Rejected("validation", List.of("the change cannot be read: " + e.getMessage()));
    }
    ChangeDescription description = read.change();
    List<String> problems = new ArrayList<>();
    Set<String> touched = touched(description, document.resource, problems);
    if (!problems.isEmpty()) {
      return new Rejected("validation", problems);
    }
    if (base < document.version) {
      int first = document.version - document.history.size();
      if (base < first) {
        return new Rejected("conflict", List.of("the changes since version " + base + " are no longer kept"));
      }
      Set<String> since = new LinkedHashSet<>();
      document.touched.subList(base - first, document.touched.size()).forEach(since::addAll);
      List<String> overlaps = touched.stream().filter(since::contains).sorted().toList();
      if (!overlaps.isEmpty()) {
        return new Rejected("conflict", overlaps.stream().map(each -> "changed since version " + base + ": " + each).toList());
      }
    }
    description.apply();
    // Objects the change brought in keep the IDs the client gave them.
    read.ids().forEach(
        (object, id) -> {
          if (object.eResource() == document.resource) {
            document.resource.setID(object, id);
          }
        });
    document.version++;
    document.history.add(new Entry(document.version, change));
    document.touched.add(touched);
    return new Applied(document.version, change);
  }

  /**
   * What a change touches, as {@code id/feature} for each feature of a model object it changes
   * and {@code /contents} for the resource's roots. An object that is not in the resource is a
   * problem: the change was made against another model.
   */
  private static Set<String> touched(ChangeDescription description, JsonUuidResource resource, List<String> problems) {
    Set<String> touched = new LinkedHashSet<>();
    for (Map.Entry<EObject, org.eclipse.emf.common.util.EList<FeatureChange>> entry : description.getObjectChanges()) {
      EObject object = entry.getKey();
      String id = object.eIsProxy() ? null : resource.getID(object);
      if (id == null || object.eResource() != resource) {
        problems.add("not an object of " + resource.getURI() + ": " + (object.eIsProxy() ? ((org.eclipse.emf.ecore.InternalEObject) object).eProxyURI() : object.eClass().getName()));
        continue;
      }
      for (FeatureChange change : entry.getValue()) {
        EStructuralFeature feature = change.getFeature();
        touched.add(id + "/" + (feature == null ? change.getFeatureName() : feature.getName()));
      }
    }
    for (ResourceChange change : description.getResourceChanges()) {
      if (change.getResource() != resource) {
        problems.add("not the resource " + resource.getURI() + ": " + change.getResourceURI());
      } else {
        touched.add("/contents");
      }
    }
    return touched;
  }

  private Document document(String uri) {
    return documents.computeIfAbsent(
        uri,
        key -> {
          JsonUuidResource resource = new JsonUuidResource(URI.createURI(key), ChangeFormat.idMapper());
          resourceSet.getResources().add(resource);
          return new Document(resource);
        });
  }

  /** Every object of the resource at {@code uri}, for tests and diagnostics. */
  public synchronized List<EObject> allObjects(String uri) {
    List<EObject> all = new ArrayList<>();
    for (Iterator<EObject> it = document(uri).resource.getAllContents(); it.hasNext(); ) {
      all.add(it.next());
    }
    return all;
  }
}

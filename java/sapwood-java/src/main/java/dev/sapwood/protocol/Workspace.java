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

  private boolean validating;

  /** What happened to a change. */
  public sealed interface Outcome permits Applied, Rejected {}

  /** The change is applied and the resource is at {@code version}; {@code change} goes to the other clients. */
  public record Applied(int version, JsonNode change) implements Outcome {}

  /** The change is not applied. {@code reason} is {@code conflict} or {@code validation}. */
  public record Rejected(String reason, List<String> diagnostics) implements Outcome {}

  /**
   * An applied change, by the version it made, with the transaction ID the client gave it, or
   * null. A client that lost its connection finds its own change by that ID (ADR 0045).
   */
  public record Entry(int version, JsonNode change, String transaction) {
    public Entry(int version, JsonNode change) {
      this(version, change, null);
    }
  }

  private static final class Document {
    final JsonUuidResource resource;
    int version;
    /** The file the store keeps the document in, and the version it holds, or null before it is stored. */
    String storedFile;
    int storedVersion;
    final List<Entry> history = new ArrayList<>();
    final List<Set<String>> touched = new ArrayList<>();

    Document(JsonUuidResource resource) {
      this.resource = resource;
    }
  }

  private final ObjectMapper mapper = new ObjectMapper();
  private final ResourceSet resourceSet = new ResourceSetImpl();
  private final Map<String, String> hashes = new HashMap<>();
  private final Map<String, Document> documents = new HashMap<>();
  /** Where documents are kept as XMI files, or null to keep them in memory only. */
  private java.nio.file.Path store;
  private final List<Evolution> evolutions = new ArrayList<>();
  private int upgrades;

  /** What an upgrade gave: the document at {@code nsURI}, its version if the workspace holds it (else -1), and Cambium's report. */
  public record Upgrade(String nsURI, int version, JsonNode document, Evolution.Report report) {}

  /**
   * A workspace that knows the given metamodels. emfjson names classes by URI, so a package that
   * is in a resource must be in one named by the namespace URI of its root package; one that is
   * in none is put in such a resource.
   */
  public Workspace(Collection<EPackage> packages) {
    this(packages, List.of());
  }

  /**
   * A workspace that knows the given metamodels and every version of the given lineages, and
   * upgrades documents along those lineages with Cambium.
   */
  public Workspace(Collection<EPackage> packages, Collection<Evolution> evolutions) {
    this.evolutions.addAll(evolutions);
    List<EPackage> all = new ArrayList<>(packages);
    for (Evolution evolution : evolutions) {
      for (EPackage pkg : evolution.packages()) {
        // Cambium loaded each version from its file; emfjson names classes by the resource's URI.
        if (pkg.eResource() != null && !pkg.eResource().getURI().toString().equals(pkg.getNsURI())) {
          pkg.eResource().getContents().remove(pkg);
        }
        all.add(pkg);
      }
    }
    packages = all;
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
    persist(uri, loaded, loaded.version);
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
    return change(uri, base, change, null);
  }

  /**
   * Applies a change as {@link #change(String, int, JsonNode)} does, and records the transaction
   * ID the client gave it in the history.
   */
  public synchronized Outcome change(String uri, int base, JsonNode change, String transaction) {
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
    Map<String, Integer> errorsBefore = validating ? errors(document.resource).counts() : null;
    // Applied and turned into its own reverse, so a change that fails validation can be undone.
    description.applyAndReverse();
    // Objects the change brought in keep the IDs the client gave them.
    read.ids().forEach(
        (object, id) -> {
          if (object.eResource() == document.resource) {
            document.resource.setID(object, id);
          }
        });
    if (validating) {
      List<String> introduced = errors(document.resource).introducedSince(errorsBefore);
      if (!introduced.isEmpty()) {
        description.apply();
        return new Rejected("validation", introduced);
      }
    }
    try {
      persist(uri, document, document.version + 1);
    } catch (UncheckedIOException e) {
      // Not stored, so not applied: the document stays as the file has it.
      description.apply();
      throw e;
    }
    document.version++;
    document.history.add(new Entry(document.version, change, transaction));
    document.touched.add(touched);
    return new Applied(document.version, change);
  }

  /**
   * Keeps every document as a plain XMI file in {@code dir}, with the objects' IDs as their {@code
   * xmi:id}s, and {@code index.json} naming each document's URI, file and version. Documents already
   * stored there are loaded now, at their versions; the changes that led to them are not kept, so
   * a client that knows an older version gets a snapshot. Each file is written to a temporary file
   * and moved into place, after every change, load and upgrade; a change that cannot be stored is
   * not applied.
   */
  public synchronized void setStore(java.nio.file.Path dir) throws IOException {
    java.nio.file.Files.createDirectories(dir);
    store = dir;
    java.nio.file.Path index = dir.resolve("index.json");
    if (!java.nio.file.Files.exists(index)) {
      return;
    }
    for (JsonNode entry : mapper.readTree(index.toFile()).path("documents")) {
      Document document = document(entry.get("uri").asText());
      readXmi(dir.resolve(entry.get("file").asText()), document.resource);
      document.version = entry.get("version").asInt();
      document.history.clear();
      document.touched.clear();
      document.storedVersion = document.version;
      document.storedFile = entry.get("file").asText();
    }
  }

  /** A resource set for XMI files, which finds the workspace's metamodels but holds none of its documents. */
  private ResourceSet xmiResourceSet() {
    ResourceSet xmiSet = new ResourceSetImpl();
    xmiSet.setPackageRegistry(resourceSet.getPackageRegistry());
    return xmiSet;
  }

  private void readXmi(java.nio.file.Path file, JsonUuidResource target) throws IOException {
    org.eclipse.emf.ecore.xmi.impl.XMIResourceImpl xmi =
        new org.eclipse.emf.ecore.xmi.impl.XMIResourceImpl(URI.createFileURI(file.toAbsolutePath().toString()));
    xmiResourceSet().getResources().add(xmi);
    xmi.load(null);
    org.eclipse.emf.ecore.util.EcoreUtil.Copier copier = new org.eclipse.emf.ecore.util.EcoreUtil.Copier();
    Collection<EObject> roots = copier.copyAll(xmi.getContents());
    copier.copyReferences();
    target.getContents().clear();
    target.getContents().addAll(roots);
    copier.forEach(
        (original, copy) -> {
          String id = xmi.getID(original);
          if (id != null) {
            target.setID(copy, id);
          }
        });
  }

  /** Writes a document to the store, if there is one, as being at {@code version}. */
  private void persist(String uri, Document document, int version) {
    if (store == null) {
      return;
    }
    try {
      String file = java.net.URLEncoder.encode(uri, java.nio.charset.StandardCharsets.UTF_8) + ".xmi";
      java.nio.file.Path path = store.resolve(file);
      org.eclipse.emf.ecore.xmi.impl.XMIResourceImpl xmi =
          new org.eclipse.emf.ecore.xmi.impl.XMIResourceImpl(URI.createFileURI(path.toAbsolutePath().toString()));
      xmiResourceSet().getResources().add(xmi);
      org.eclipse.emf.ecore.util.EcoreUtil.Copier copier = new org.eclipse.emf.ecore.util.EcoreUtil.Copier();
      Collection<EObject> roots = copier.copyAll(document.resource.getContents());
      copier.copyReferences();
      xmi.getContents().addAll(roots);
      copier.forEach(
          (original, copy) -> {
            String id = document.resource.getID(original);
            if (id != null) {
              xmi.setID(copy, id);
            }
          });
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      xmi.save(out, Map.of(org.eclipse.emf.ecore.xmi.XMLResource.OPTION_ENCODING, "UTF-8"));
      replace(path, out.toByteArray());
      int previousVersion = document.storedVersion;
      String previousFile = document.storedFile;
      document.storedVersion = version;
      document.storedFile = file;
      try {
        writeIndex();
      } catch (IOException e) {
        document.storedVersion = previousVersion;
        document.storedFile = previousFile;
        throw e;
      }
    } catch (IOException e) {
      throw new UncheckedIOException("could not store " + uri + ": " + e.getMessage(), e);
    }
  }

  private void writeIndex() throws IOException {
    com.fasterxml.jackson.databind.node.ObjectNode index = mapper.createObjectNode();
    com.fasterxml.jackson.databind.node.ArrayNode entries = index.putArray("documents");
    new java.util.TreeMap<>(documents).forEach(
        (uri, document) -> {
          if (document.storedFile != null) {
            entries.addObject().put("uri", uri).put("file", document.storedFile).put("version", document.storedVersion);
          }
        });
    replace(store.resolve("index.json"), mapper.writerWithDefaultPrettyPrinter().writeValueAsBytes(index));
  }

  /** Writes a file whole: to a temporary file beside it, then moved over it. */
  private static void replace(java.nio.file.Path path, byte[] content) throws IOException {
    java.nio.file.Path temporary = path.resolveSibling("." + path.getFileName() + ".tmp");
    java.nio.file.Files.write(temporary, content);
    java.nio.file.Files.move(
        temporary, path, java.nio.file.StandardCopyOption.REPLACE_EXISTING, java.nio.file.StandardCopyOption.ATOMIC_MOVE);
  }

  /**
   * Whether changes are validated: a change is then rejected, with reason {@code validation}, when
   * the document has an error after it that it did not have before. Errors are Java EMF's {@link
   * org.eclipse.emf.ecore.util.Diagnostician}'s, with severity {@code ERROR}; an error is the same
   * one before and after when it has the same source, code and objects. Off by default.
   */
  public synchronized void setValidating(boolean validating) {
    this.validating = validating;
  }

  /** The errors Java EMF's validation finds in a resource, counted by what identifies each. */
  private record Errors(Map<String, Integer> counts, Map<String, String> messages) {
    /** The messages of the errors that are new since {@code before}, once for each new one. */
    List<String> introducedSince(Map<String, Integer> before) {
      List<String> introduced = new ArrayList<>();
      counts.forEach(
          (key, count) -> {
            for (int i = before.getOrDefault(key, 0); i < count; i++) {
              introduced.add(messages.get(key));
            }
          });
      return introduced;
    }
  }

  private Errors errors(JsonUuidResource resource) {
    // Objects are named in messages by their class and ID, not by Java's object identity.
    org.eclipse.emf.ecore.util.Diagnostician diagnostician =
        new org.eclipse.emf.ecore.util.Diagnostician() {
          @Override
          public String getObjectLabel(EObject object) {
            return label(resource, object);
          }
        };
    Map<String, Integer> counts = new java.util.TreeMap<>();
    Map<String, String> messages = new HashMap<>();
    for (EObject root : resource.getContents()) {
      collectErrors(diagnostician.validate(root), resource, counts, messages);
    }
    return new Errors(counts, messages);
  }

  private static void collectErrors(
      org.eclipse.emf.common.util.Diagnostic diagnostic, JsonUuidResource resource, Map<String, Integer> counts, Map<String, String> messages) {
    if (diagnostic.getChildren().isEmpty()) {
      if (diagnostic.getSeverity() >= org.eclipse.emf.common.util.Diagnostic.ERROR) {
        StringBuilder key = new StringBuilder(diagnostic.getSource()).append('#').append(diagnostic.getCode());
        for (Object datum : diagnostic.getData()) {
          key.append('|').append(
              datum instanceof EStructuralFeature feature ? feature.getName()
                  : datum instanceof EObject object ? label(resource, object)
                  : String.valueOf(datum));
        }
        counts.merge(key.toString(), 1, Integer::sum);
        messages.putIfAbsent(key.toString(), diagnostic.getMessage());
      }
      return;
    }
    for (org.eclipse.emf.common.util.Diagnostic child : diagnostic.getChildren()) {
      collectErrors(child, resource, counts, messages);
    }
  }

  private static String label(JsonUuidResource resource, EObject object) {
    String id = object.eResource() == resource ? resource.getID(object) : null;
    return object.eClass().getName() + " " + (id == null ? "(not in the document)" : id);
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

  /** The lineage that {@code nsURI} is a version of, if the workspace has one. */
  /**
   * The content hash of the registered package with namespace URI {@code nsURI} ({@link
   * MetamodelHash}), if there is one. Packages don't change once registered, so each is hashed once.
   */
  public synchronized Optional<String> hash(String nsURI) {
    EPackage pkg = resourceSet.getPackageRegistry().getEPackage(nsURI);
    return pkg == null ? Optional.empty() : Optional.of(hashes.computeIfAbsent(nsURI, key -> MetamodelHash.of(pkg)));
  }

  public Optional<Evolution> evolution(String nsURI) {
    return evolutions.stream().filter(evolution -> evolution.contains(nsURI)).findFirst();
  }

  /** The nsURI of the package of the first root of the resource at {@code uri}, if it has a root. */
  public synchronized Optional<String> nsURI(String uri) {
    List<EObject> roots = document(uri).resource.getContents();
    return roots.isEmpty() ? Optional.empty() : Optional.of(roots.get(0).eClass().getEPackage().getNsURI());
  }

  /**
   * Upgrades the resource at {@code uri} to the version {@code targetNsURI} of its lineage, or the
   * newest if it is null. Objects keep their IDs. The resource gets a new version, and the changes
   * made before it are no longer kept: a client at an older version gets a snapshot.
   */
  public synchronized Upgrade upgrade(String uri, String targetNsURI) throws com.humanfactor.emf.upgrade.ModelEvolutionException {
    Document document = document(uri);
    List<EObject> upgraded = new ArrayList<>();
    Map<EObject, String> ids = new HashMap<>();
    UpgradeOf result = upgrade(document.resource, targetNsURI, upgraded, ids);
    document.resource.getContents().clear();
    document.resource.getContents().addAll(upgraded);
    ids.forEach(document.resource::setID);
    document.version++;
    document.history.clear();
    document.touched.clear();
    persist(uri, document, document.version);
    return new Upgrade(result.target, document.version, snapshot(uri), result.report);
  }

  /** Upgrades an emfjson document with IDs, as {@link #upgrade(String, String)} does, without keeping it. */
  public synchronized Upgrade upgrade(JsonNode json, String targetNsURI) throws IOException, com.humanfactor.emf.upgrade.ModelEvolutionException {
    JsonUuidResource resource = new JsonUuidResource(URI.createURI("upgrade:/" + ++upgrades + ".json"), ChangeFormat.idMapper());
    resourceSet.getResources().add(resource);
    try {
      resource.load(new ByteArrayInputStream(mapper.writeValueAsBytes(json)), null);
      List<EObject> upgraded = new ArrayList<>();
      Map<EObject, String> ids = new HashMap<>();
      UpgradeOf result = upgrade(resource, targetNsURI, upgraded, ids);
      resource.getContents().clear();
      resource.getContents().addAll(upgraded);
      ids.forEach(resource::setID);
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      resource.save(out, null);
      return new Upgrade(result.target, -1, mapper.readTree(out.toByteArray()), result.report);
    } finally {
      resource.unload();
      resourceSet.getResources().remove(resource);
    }
  }

  private record UpgradeOf(String target, Evolution.Report report) {}

  private UpgradeOf upgrade(JsonUuidResource resource, String targetNsURI, List<EObject> upgraded, Map<EObject, String> ids)
      throws com.humanfactor.emf.upgrade.ModelEvolutionException {
    if (resource.getContents().isEmpty()) {
      throw new IllegalArgumentException("the document is empty");
    }
    String source = resource.getContents().get(0).eClass().getEPackage().getNsURI();
    Evolution evolution = evolution(source).orElseThrow(() -> new IllegalArgumentException("no lineage has the version " + source));
    String target = targetNsURI == null ? evolution.latest() : targetNsURI;
    if (!evolution.contains(target)) {
      throw new IllegalArgumentException("not a version of the lineage of " + source + ": " + target);
    }
    if (evolution.compare(source, target) >= 0) {
      throw new IllegalArgumentException("the document is at " + source + ", not older than " + target);
    }
    Map<EObject, String> sourceIds = new HashMap<>();
    for (Iterator<EObject> it = resource.getAllContents(); it.hasNext(); ) {
      EObject object = it.next();
      String id = resource.getID(object);
      if (id != null) {
        sourceIds.put(object, id);
      }
    }
    List<Evolution.Step> steps = new ArrayList<>();
    List<Evolution.Problem> problems = new ArrayList<>();
    for (EObject root : resource.getContents()) {
      if (!source.equals(root.eClass().getEPackage().getNsURI())) {
        throw new IllegalArgumentException("the document's roots use different versions");
      }
      Evolution.Upgraded result = evolution.upgrade(root, sourceIds, target);
      upgraded.add(result.root());
      ids.putAll(result.ids());
      if (steps.isEmpty()) {
        steps.addAll(result.report().steps());
      }
      problems.addAll(result.report().problems());
    }
    return new UpgradeOf(target, new Evolution.Report(steps, problems));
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

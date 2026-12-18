package dev.sapwood.conformance;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.humanfactor.emf.partitioning.core.DefaultPartitionManager;
import com.humanfactor.emf.partitioning.core.Partition;
import com.humanfactor.emf.partitioning.store.LocalFileSystemStore;
import com.humanfactor.emf.partitioning.store.PartitionStore;
import com.humanfactor.emf.partitioning.strategy.PartitioningStrategy;
import java.io.FilterOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.stream.Stream;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EReference;
import org.eclipse.emf.ecore.EStructuralFeature;
import org.eclipse.emf.ecore.InternalEObject;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.xmi.XMLResource;
import org.eclipse.emf.ecore.xmi.impl.XMIResourceFactoryImpl;

/**
 * Writes partitioned stores with Tessera, the store format Sapwood for TypeScript reads (ADR 0056),
 * and records what is read from each: by Tessera itself, which finishes a committed journal and
 * finds a moved object through its location index, and by plain Java EMF, which reads the files as
 * they are. Each store is a folder under {@code fixtures/tessera}; next to it, a JSON file names its
 * root partition and holds both readings.
 */
final class TesseraFixtures {

  private final Metamodels metamodels;
  private final EPackage pkg;
  private final Path dir;
  private final ObjectMapper mapper = new ObjectMapper();

  private TesseraFixtures(Metamodels metamodels) {
    this.metamodels = metamodels;
    this.pkg = metamodels.load("metamodels/tessera.ecore");
    this.dir = metamodels.root().resolve("fixtures").resolve("tessera");
  }

  /** Writes only the Tessera stores: {@code TesseraFixtures <conformance-dir>}. */
  public static void main(String[] args) throws Exception {
    for (String name : write(new Metamodels(Path.of(args[0]).toAbsolutePath().normalize()))) {
      System.out.println("fixture fixtures/tessera/" + name);
    }
  }

  /** Writes the stores and answers their names. */
  static List<String> write(Metamodels metamodels) throws Exception {
    TesseraFixtures fixtures = new TesseraFixtures(metamodels);
    deleteTree(fixtures.dir);
    Files.createDirectories(fixtures.dir);
    List<String> names = new ArrayList<>();
    names.add(fixtures.basic());
    names.add(fixtures.moved());
    names.add(fixtures.journal());
    return names;
  }

  // ---- the stores ----------------------------------------------------------------------------

  /** Three branches, each its own partition, with two shelves each partitioned in turn. */
  private String basic() throws Exception {
    Path store = dir.resolve("basic");
    partitioned(store, "basic");
    record("basic", store);
    return "basic";
  }

  /** The basic store, after a writer moved to another branch's partition and the model was saved. */
  private String moved() throws Exception {
    Path store = dir.resolve("moved");
    Partition root = partitioned(store, "moved");
    DefaultPartitionManager manager = manager(store, "moved");
    EObject region = manager.attachModel(root.id()).root();
    try (var operation = manager.operation()) {
      EObject from = branch(region, 0);
      EObject to = branch(region, 2);
      EObject writer = list(from, "writers").get(0);
      list(to, "writers").add(writer);
    }
    manager.save();
    record("moved", store);
    return "moved";
  }

  /**
   * The basic store with a save that stopped after its journal was committed and before any of it
   * was applied: the partition files still hold the old model, and the journal the new one.
   */
  private String journal() throws Exception {
    Path working = Files.createTempDirectory("tessera-journal");
    Path store = dir.resolve("journal");
    Partition root = partitioned(working, "journal");
    DefaultPartitionManager manager = manager(working, "journal");
    SnapshotAtCommit stopping = new SnapshotAtCommit("journal", working, store);
    manager.installStore(stopping);
    EObject region = manager.attachModel(root.id()).root();
    try (var operation = manager.operation()) {
      EObject shelf = list(branch(region, 0), "shelves").get(0);
      list(shelf, "books").get(0).eSet(feature(shelf, "name"), "Renamed");
      EObject other = list(branch(region, 1), "shelves").get(1);
      EObject added = object("Book", "k-1-1-new", "Added");
      list(other, "books").add(added);
      ((XMLResource) added.eResource()).setID(added, "k-1-1-new");
    }
    manager.save();
    deleteTree(working);
    if (!Files.isDirectory(store)) {
      throw new IllegalStateException("the save committed no journal");
    }
    stableJournalNames(store.resolve("journal"));
    record("journal", store);
    return "journal";
  }

  // ---- building ------------------------------------------------------------------------------

  private Partition partitioned(Path store, String name) throws IOException {
    Files.createDirectories(store);
    DefaultPartitionManager manager = manager(store, name);
    EObject region = object("Region", "r", "Region");
    for (int b = 0; b < 3; b++) {
      EObject branch = object("Branch", "b-" + b, "Branch " + b);
      list(region, "branches").add(branch);
      for (int w = 0; w < 2; w++) {
        list(branch, "writers").add(object("Writer", "w-" + b + "-" + w, "Writer " + b + "." + w));
      }
    }
    for (int b = 0; b < 3; b++) {
      EObject branch = branch(region, b);
      for (int s = 0; s < 2; s++) {
        EObject shelf = object("Shelf", "s-" + b + "-" + s, "Shelf " + b + "." + s);
        list(branch, "shelves").add(shelf);
        for (int k = 0; k < 2; k++) {
          EObject book = object("Book", "k-" + b + "-" + s + "-" + k, "Book " + b + "." + s + "." + k);
          // The first book on a shelf is by a writer of the next branch: a reference across partitions.
          EObject writers = branch(region, k == 0 ? (b + 1) % 3 : b);
          book.eSet(feature(book, "author"), list(writers, "writers").get(s));
          list(shelf, "books").add(book);
        }
      }
    }
    Resource monolith = manager.resourceSet().createResource(base(name).appendSegment("monolith.xmi"));
    monolith.getContents().add(region);
    // Tessera names partitions after the XMI IDs of their roots: give every object its own ID as its
    // XMI ID, so the stores come out the same each time they are recorded.
    for (EObject each : (Iterable<EObject>) () -> EcoreUtil.getAllContents(monolith, false)) {
      ((XMLResource) monolith).setID(each, (String) each.eGet(feature(each, "id")));
    }
    Partition root = manager.partition(monolith);
    Files.deleteIfExists(store.resolve("monolith.xmi"));
    return root;
  }

  private DefaultPartitionManager manager(Path store, String name) {
    DefaultPartitionManager manager = new DefaultPartitionManager(base(name));
    map(manager.resourceSet(), name, store);
    manager.resourceSet().getPackageRegistry().put(pkg.getNsURI(), pkg);
    manager.resourceSet().getResourceFactoryRegistry().getExtensionToFactoryMap().put("*", new XMIResourceFactoryImpl());
    manager.setStrategy(PartitioningStrategy.newBuilder()
        .fragmentOn(reference("Region", "branches"))
        .fragmentOn(reference("Branch", "shelves"))
        .build());
    return manager;
  }

  /**
   * A store's base URI. Tessera writes absolute references, so a store written under a folder of
   * this machine would name it in every file: each store is written under a fixed URI instead,
   * which the resource set maps to its folder.
   */
  static URI base(String name) {
    return URI.createURI("http://sapwood.example/tessera/" + name);
  }

  private static void map(ResourceSet set, String name, Path store) {
    URI logical = URI.createURI(base(name) + "/");
    URI local = URI.createFileURI(store.toAbsolutePath() + "/");
    // A handler, not the URI map: Tessera's journal records the URIs it is given, and the map would
    // give it this machine's folders.
    set.getURIConverter().getURIHandlers().add(0, new MappedHandler(logical.toString(), local.toString()));
  }

  /** Serves the URIs under a logical base from the folder they are mapped to. */
  private static final class MappedHandler extends org.eclipse.emf.ecore.resource.impl.URIHandlerImpl {

    private final String logical;
    private final String local;
    private final org.eclipse.emf.ecore.resource.URIHandler files =
        new org.eclipse.emf.ecore.resource.impl.FileURIHandlerImpl();

    MappedHandler(String logical, String local) {
      this.logical = logical;
      this.local = local;
    }

    private URI file(URI uri) {
      return URI.createURI(local + uri.toString().substring(logical.length()));
    }

    @Override
    public boolean canHandle(URI uri) {
      return uri.toString().startsWith(logical);
    }

    @Override
    public InputStream createInputStream(URI uri, java.util.Map<?, ?> options) throws IOException {
      return files.createInputStream(file(uri), options);
    }

    @Override
    public OutputStream createOutputStream(URI uri, java.util.Map<?, ?> options) throws IOException {
      return files.createOutputStream(file(uri), options);
    }

    @Override
    public void delete(URI uri, java.util.Map<?, ?> options) throws IOException {
      files.delete(file(uri), options);
    }

    @Override
    public boolean exists(URI uri, java.util.Map<?, ?> options) {
      return files.exists(file(uri), options);
    }

    @Override
    public java.util.Map<String, ?> getAttributes(URI uri, java.util.Map<?, ?> options) {
      return files.getAttributes(file(uri), options);
    }
  }

  private EObject object(String eClass, String id, String name) {
    EObject object = EcoreUtil.create((EClass) pkg.getEClassifier(eClass));
    object.eSet(feature(object, "id"), id);
    object.eSet(feature(object, "name"), name);
    return object;
  }

  private EReference reference(String eClass, String name) {
    return (EReference) ((EClass) pkg.getEClassifier(eClass)).getEStructuralFeature(name);
  }

  private static EStructuralFeature feature(EObject object, String name) {
    return object.eClass().getEStructuralFeature(name);
  }

  @SuppressWarnings("unchecked")
  private static EList<EObject> list(EObject object, String name) {
    return (EList<EObject>) object.eGet(feature(object, name));
  }

  private static EObject branch(EObject region, int index) {
    return list(region, "branches").get(index);
  }

  // ---- recording -----------------------------------------------------------------------------

  /** Records the store's root partition and what Tessera and plain Java EMF read from a copy of it. */
  private void record(String name, Path store) throws Exception {
    undated(store.resolve("sidecar-format.properties"));
    List<String> files = files(store);
    String rootFile = rootPartition(store);
    ObjectNode out = mapper.createObjectNode();
    out.put("store", "fixtures/tessera/" + name);
    out.put("root", rootFile);
    ArrayNode listed = out.putArray("files");
    files.forEach(listed::add);
    out.set("tessera", tesseraReading(store, rootFile));
    out.set("plain", plainReading(store, rootFile));
    Files.writeString(dir.resolve(name + ".json"), mapper.writerWithDefaultPrettyPrinter().writeValueAsString(out) + "\n");
  }

  /** The root partition: the one no other partition holds by containment. */
  private String rootPartition(Path store) throws IOException {
    for (String file : files(store)) {
      if (file.startsWith("partitions/") && Files.readString(store.resolve(file)).contains("tessera:Region")) {
        return file;
      }
    }
    throw new IllegalStateException("no root partition in " + store);
  }

  /** Tessera's reading, on a copy, since opening finishes a committed journal in place. */
  private ObjectNode tesseraReading(Path store, String rootFile) throws Exception {
    Path copy = Files.createTempDirectory("tessera-read");
    try {
      copyTree(store, copy);
      DefaultPartitionManager manager = manager(copy, store.getFileName().toString());
      // Through a store, so that recovery can list the journal folder.
      manager.installStore(new SnapshotAtCommit(store.getFileName().toString(), copy, null));
      String rootId = rootFile.substring("partitions/".length(), rootFile.length() - ".xmi".length());
      EObject root = manager.attachModel(rootId).root();
      return dump(root);
    } finally {
      deleteTree(copy);
    }
  }

  /** What plain Java EMF reads: the root partition's file and the partitions it reaches by href. */
  private ObjectNode plainReading(Path store, String rootFile) {
    ResourceSet set = new ResourceSetImpl();
    set.getPackageRegistry().put(pkg.getNsURI(), pkg);
    set.getResourceFactoryRegistry().getExtensionToFactoryMap().put("*", new XMIResourceFactoryImpl());
    map(set, store.getFileName().toString(), store);
    Resource root = set.getResource(base(store.getFileName().toString()).appendSegments(rootFile.split("/")), true);
    return dump(root.getContents().get(0));
  }

  /** The object, its attributes, its contained objects, and the IDs its other references name. */
  private ObjectNode dump(EObject object) {
    ObjectNode node = mapper.createObjectNode();
    node.put("eClass", object.eClass().getName());
    for (EAttribute attribute : object.eClass().getEAllAttributes()) {
      if (object.eIsSet(attribute)) {
        node.put(attribute.getName(), String.valueOf(object.eGet(attribute)));
      }
    }
    for (EReference reference : object.eClass().getEAllReferences()) {
      if (!object.eIsSet(reference)) {
        continue;
      }
      if (reference.isContainment()) {
        ArrayNode children = node.putArray(reference.getName());
        for (EObject child : list(object, reference.getName())) {
          children.add(dump(child));
        }
      } else {
        EObject target = (EObject) object.eGet(reference, true);
        if (target.eIsProxy()) {
          node.putObject(reference.getName()).put("proxy", ((InternalEObject) target).eProxyURI().fragment());
        } else {
          node.put(reference.getName(), (String) target.eGet(feature(target, "id")));
        }
      }
    }
    return node;
  }

  // ---- files ---------------------------------------------------------------------------------

  /** Tessera names a save's journal and staged files after a random ID: give them a fixed one. */
  private static void stableJournalNames(Path journal) throws IOException {
    List<Path> entries;
    try (Stream<Path> listed = Files.list(journal)) {
      entries = listed.toList();
    }
    for (Path entry : entries) {
      String name = entry.getFileName().toString();
      int dot = name.indexOf('.');
      Files.move(entry, journal.resolve("save" + name.substring(dot)));
    }
  }

  /** Java writes the time into a properties file's header: leave it out, so a store is the same each time. */
  private static void undated(Path properties) throws IOException {
    if (Files.exists(properties)) {
      List<String> lines = Files.readAllLines(properties).stream()
          .filter(line -> !line.matches("#\\w{3} \\w{3} .*\\d{4}"))
          .toList();
      Files.write(properties, lines);
    }
  }

  private static List<String> files(Path store) throws IOException {
    try (Stream<Path> walk = Files.walk(store)) {
      return walk.filter(Files::isRegularFile)
          .map(p -> store.relativize(p).toString().replace('\\', '/'))
          .sorted()
          .toList();
    }
  }

  private static void copyTree(Path from, Path to) throws IOException {
    try (Stream<Path> walk = Files.walk(from)) {
      for (Path source : (Iterable<Path>) walk::iterator) {
        Path target = to.resolve(from.relativize(source).toString());
        if (Files.isDirectory(source)) {
          Files.createDirectories(target);
        } else {
          Files.copy(source, target);
        }
      }
    }
  }

  private static void deleteTree(Path root) throws IOException {
    if (!Files.exists(root)) {
      return;
    }
    try (Stream<Path> walk = Files.walk(root)) {
      for (Path each : walk.sorted(Comparator.reverseOrder()).toList()) {
        Files.delete(each);
      }
    }
  }

  /**
   * The local store, through the resource set's URI map, that copies the whole store to {@code
   * snapshot} as soon as a save's journal is committed: the snapshot is the store as a save that
   * stopped right after its commit leaves it.
   */
  private static final class SnapshotAtCommit implements PartitionStore {

    private final PartitionStore delegate = new LocalFileSystemStore();
    private final String logical;
    private final String local;
    private final Path working;
    private final Path snapshot;

    SnapshotAtCommit(String name, Path working, Path snapshot) {
      this.logical = base(name) + "/";
      this.local = URI.createFileURI(working.toAbsolutePath() + "/").toString();
      this.working = working;
      this.snapshot = snapshot;
    }

    private URI local(URI uri) {
      String text = uri.toString();
      return text.startsWith(logical) ? URI.createURI(local + text.substring(logical.length())) : uri;
    }

    @Override
    public boolean exists(URI resource) {
      return delegate.exists(local(resource));
    }

    @Override
    public InputStream openInput(URI resource) {
      return delegate.openInput(local(resource));
    }

    @Override
    public OutputStream openOutput(URI resource) {
      return watched(resource, delegate.openOutput(local(resource)));
    }

    @Override
    public OutputStream openConditionalOutput(URI resource, String expectedToken) {
      return watched(resource, delegate.openConditionalOutput(local(resource), expectedToken));
    }

    private OutputStream watched(URI resource, OutputStream out) {
      return new FilterOutputStream(out) {
        @Override
        public void write(byte[] b, int off, int len) throws IOException {
          out.write(b, off, len);
        }

        @Override
        public void close() throws IOException {
          super.close();
          if (snapshot != null && resource.lastSegment().endsWith(".journal") && !Files.exists(snapshot)) {
            copyTree(working, snapshot);
          }
        }
      };
    }

    @Override
    public void delete(URI resource) {
      delegate.delete(local(resource));
    }

    @Override
    public String versionToken(URI resource) {
      return delegate.versionToken(local(resource));
    }

    @Override
    public List<URI> list(URI directory) {
      URI mapped = local(directory);
      String prefix = mapped.toString();
      String named = directory.toString();
      return delegate.list(mapped).stream()
          .map(each -> URI.createURI(named + each.toString().substring(prefix.length())))
          .toList();
    }
  }
}

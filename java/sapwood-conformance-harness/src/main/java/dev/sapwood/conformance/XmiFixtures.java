package dev.sapwood.conformance;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EStructuralFeature;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.xmi.XMLResource;
import org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl;
import org.eclipse.emf.ecore.xmi.impl.XMIResourceFactoryImpl;

/**
 * Writes XMI files with Java EMF for the round-trip scenarios: {@code Ecore.ecore} from the EMF
 * jar, the suite's own metamodels, and instance documents built here. Every file is Java EMF's
 * own output, so a runtime that loads one and saves it must give the same bytes back.
 */
final class XmiFixtures {

  private final Metamodels metamodels;
  private final Map<String, byte[]> files = new LinkedHashMap<>();

  private XmiFixtures(Metamodels metamodels) {
    this.metamodels = metamodels;
  }

  /** Writes the fixtures under {@code fixtures/xmi} and answers their names. */
  static List<String> write(Metamodels metamodels, List<Path> ecoreFiles) throws IOException {
    XmiFixtures fixtures = new XmiFixtures(metamodels);
    fixtures.ecore();
    for (Path ecore : ecoreFiles) {
      // Fixtures are named after the file; metamodels in folders, such as Cambium's, are kept
      // as they are in fixtures/xmi/cambium instead.
      if (ecore.getParent().equals(metamodels.root().resolve("metamodels"))) {
        fixtures.metamodel(ecore);
      }
    }
    fixtures.catalog();
    fixtures.samples();
    fixtures.library();
    fixtures.nested();
    fixtures.groups();
    Path dir = metamodels.root().resolve("fixtures").resolve("xmi");
    Files.createDirectories(dir);
    for (Map.Entry<String, byte[]> file : fixtures.files.entrySet()) {
      Files.write(dir.resolve(file.getKey()), file.getValue());
    }
    return List.copyOf(fixtures.files.keySet());
  }

  private static ResourceSet resourceSet() {
    ResourceSet set = new ResourceSetImpl();
    set.getResourceFactoryRegistry().getExtensionToFactoryMap().put("ecore", new EcoreResourceFactoryImpl());
    set.getResourceFactoryRegistry().getExtensionToFactoryMap().put("xmi", new XMIResourceFactoryImpl());
    return set;
  }

  private static URI uri(String name) {
    return URI.createURI("mem:/fixtures/xmi/" + name);
  }

  private void save(Resource resource, Map<String, Object> options) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    resource.save(out, options);
    files.put(resource.getURI().lastSegment(), out.toByteArray());
  }

  /** {@code Ecore.ecore} as it is in the EMF jar, read and written again by Java EMF. */
  private void ecore() throws IOException {
    Resource resource = resourceSet().createResource(uri("Ecore.ecore"));
    try (InputStream in = EcorePackage.class.getResourceAsStream("/model/Ecore.ecore")) {
      if (in == null) {
        throw new IOException("model/Ecore.ecore is not on the classpath");
      }
      resource.load(in, null);
    }
    save(resource, null);
  }

  /** One of the suite's metamodels, read and written again by Java EMF. */
  private void metamodel(Path file) throws IOException {
    Resource resource = resourceSet().createResource(uri(file.getFileName().toString()));
    try (InputStream in = Files.newInputStream(file)) {
      resource.load(in, null);
    }
    save(resource, null);
  }

  private EObject make(EPackage pkg, String className, Object... featuresAndValues) {
    EClass eClass = (EClass) pkg.getEClassifier(className);
    EObject object = EcoreUtil.create(eClass);
    for (int i = 0; i < featuresAndValues.length; i += 2) {
      EStructuralFeature feature = eClass.getEStructuralFeature((String) featuresAndValues[i]);
      Object value = featuresAndValues[i + 1];
      if (feature instanceof EAttribute attribute && value instanceof String literal) {
        value = EcoreUtil.createFromString(attribute.getEAttributeType(), literal);
      }
      set(object, feature, value);
    }
    return object;
  }

  @SuppressWarnings("unchecked")
  private static void set(EObject object, EStructuralFeature feature, Object value) {
    if (feature.isMany()) {
      ((List<Object>) object.eGet(feature)).add(value);
    } else {
      object.eSet(feature, value);
    }
  }

  private static void add(EObject object, String feature, Object value) {
    set(object, object.eClass().getEStructuralFeature(feature), value);
  }

  /** Two documents that refer to each other, with subclasses, IDs and text that needs escaping. */
  private void catalog() throws IOException {
    EPackage pkg = metamodels.load("metamodels/catalog.ecore");
    ResourceSet set = resourceSet();
    XMLResource a = (XMLResource) set.createResource(uri("catalog-a.xmi"));
    XMLResource b = (XMLResource) set.createResource(uri("catalog-b.xmi"));

    EObject box = make(pkg, "Box", "size", "3");
    EObject main = make(pkg, "Task", "name", "plan <the> \"week\" & more", "done", "true");
    EObject step1 = make(pkg, "Note", "name", "first", "text", "line one\nline two\ttabbed");
    EObject step2 = make(pkg, "Task", "name", "nested");
    add(main, "steps", step1);
    add(main, "steps", step2);
    add(step2, "steps", make(pkg, "Note", "name", "deep", "text", " padded "));
    add(box, "main", main);
    EObject note = make(pkg, "Note", "name", "café 中文 😀", "text", "");
    add(box, "items", note);
    add(box, "items", make(pkg, "Task", "name", "todo"));
    add(box, "first", make(pkg, "Note", "name", "the first"));
    add(box, "pick", step1);
    add(box, "notes", note);
    add(box, "notes", step1);

    EObject tags = make(pkg, "Tag", "key", "root", "label", "all tags");
    EObject one = make(pkg, "Tag", "key", "one");
    EObject two = make(pkg, "Tag", "key", "two words", "label", "second");
    add(tags, "parts", one);
    add(tags, "parts", two);
    add(two, "see", one);
    add(two, "see", tags);
    EObject tagged = make(pkg, "Note", "name", "tagged");
    add(tags, "notes", tagged);
    add(tags, "best", tagged);

    EObject counter = make(pkg, "Counter", "number", "1");
    EObject inner = make(pkg, "Counter", "number", "2");
    add(counter, "inner", inner);
    add(inner, "next", counter);

    a.getContents().add(box);
    a.getContents().add(tags);
    a.getContents().add(counter);
    a.setID(note, "_note");
    a.setID(step2, "_nested");

    EObject other = make(pkg, "Box");
    EObject far = make(pkg, "Note", "name", "far away");
    add(other, "items", far);
    add(other, "pick", note);
    add(other, "notes", step1);
    add(other, "notes", tagged);
    b.getContents().add(other);
    add(box, "notes", far);
    add(counter, "next", make(pkg, "Counter", "number", "9"));
    b.getContents().add(counter.eGet(counter.eClass().getEStructuralFeature("next")) instanceof EObject next ? next : other);
    EObject bTag = make(pkg, "Tag", "key", "elsewhere");
    b.getContents().add(bTag);
    add(one, "see", bTag);
    add(bTag, "see", two);

    save(a, null);
    save(b, null);
  }

  /** Every built-in data type, in a UTF-8 document with one root. */
  private void samples() throws IOException {
    EPackage pkg = metamodels.load("metamodels/catalog.ecore");
    Resource resource = resourceSet().createResource(uri("samples.xmi"));
    EObject sample =
        make(
            pkg, "Sample",
            "flag", "true", "count", "-42", "small", "300", "tiny", "-7", "big", "9007199254740993",
            "ratio", "1.0E10", "part", "1.1", "letter", "é", "when", "2020-09-13T12:26:40.123+0000",
            "data", "00FF10", "huge", "123456789012345678901234567890", "boxedInt", "0", "boxedFlag", "false",
            "boxedBig", "-1", "boxedRatio", "NaN", "level", "high!", "start", "LOW", "limit", "8");
    for (String count : List.of("3", "1", "2")) {
      add(sample, "counts", EcoreUtil.createFromString(EcorePackage.Literals.EINT, count));
    }
    for (String ratio : List.of("0.5", "0.5", "-Infinity")) {
      add(sample, "ratios", EcoreUtil.createFromString(EcorePackage.Literals.EDOUBLE, ratio));
    }
    add(sample, "bigs", EcoreUtil.createFromString(EcorePackage.Literals.ELONG, "-9223372036854775808"));
    add(sample, "whens", EcoreUtil.createFromString(EcorePackage.Literals.EDATE, "1999-12-31T23:59:59.000+0000"));
    EClass eClass = sample.eClass();
    add(sample, "levels", EcoreUtil.createFromString(((EAttribute) eClass.getEStructuralFeature("levels")).getEAttributeType(), "MID"));
    add(sample, "levels", EcoreUtil.createFromString(((EAttribute) eClass.getEStructuralFeature("levels")).getEAttributeType(), "high!"));
    resource.getContents().add(sample);
    resource.getContents().add(make(pkg, "Sample"));
    save(resource, Map.of(XMLResource.OPTION_ENCODING, "UTF-8"));
  }

  /** Objects of a package and of the packages nested in it. */
  private void nested() throws IOException {
    EPackage outer = metamodels.load("metamodels/nested.ecore");
    EPackage inner = outer.getESubpackages().get(0);
    EPackage deep = inner.getESubpackages().get(0);
    EPackage side = outer.getESubpackages().get(1);
    Resource resource = resourceSet().createResource(uri("nested.xmi"));
    EObject holder = make(outer, "Holder", "mode", "OFF");
    EObject plain = make(outer, "Base", "name", "plain");
    EObject leaf = make(inner, "Leaf", "name", "leaf", "size", "2", "mode", "OFF");
    EObject deepest = make(deep, "Deep", "name", "deep");
    add(holder, "items", plain);
    add(holder, "items", leaf);
    add(holder, "items", deepest);
    add(holder, "leaf", make(inner, "Leaf"));
    add(holder, "link", deepest);
    EObject twin = make(deep, "Deep");
    add(deepest, "peer", plain);
    add(deepest, "twin", twin);
    EObject sideBase = make(side, "Base");
    add(sideBase, "other", leaf);
    resource.getContents().add(holder);
    resource.getContents().add(sideBase);
    resource.getContents().add(twin);
    save(resource, null);
  }

  /** A group feature map: its entries are written in the order they were added. */
  private void groups() throws IOException {
    EPackage pkg = metamodels.load("metamodels/groups.ecore");
    Resource resource = resourceSet().createResource(uri("groups.xmi"));
    EObject kit = make(pkg, "Kit", "title", "Tool kit");
    EObject one = make(pkg, "Part", "name", "one");
    EObject bolt = make(pkg, "Bolt", "name", "M4 <coarse>", "size", "4");
    add(kit, "labels", "first");
    add(kit, "parts", one);
    add(kit, "labels", "a < b & c");
    add(kit, "parts", bolt);
    kit.eSet(kit.eClass().getEStructuralFeature("spare"), make(pkg, "Part"));
    add(kit, "uses", bolt);
    add(kit, "labels", "");
    kit.eSet(kit.eClass().getEStructuralFeature("note"), "see the manual");
    add(kit, "extra", make(pkg, "Part", "name", "extra"));
    add(kit, "parts", make(pkg, "Part", "name", "last"));
    EObject empty = make(pkg, "Kit");
    resource.getContents().add(kit);
    resource.getContents().add(empty);
    save(resource, null);
  }

  /** References with opposites, unsettable features and many-valued attributes. */
  private void library() throws IOException {
    EPackage pkg = metamodels.load("metamodels/library.ecore");
    Resource resource = resourceSet().createResource(uri("library.xmi"));
    EObject library = make(pkg, "Library", "name", "City Library");
    EObject shelf = make(pkg, "Shelf", "label", "A");
    EObject sub = make(pkg, "Shelf", "label", "A.1");
    add(shelf, "subShelves", sub);
    add(library, "shelves", shelf);
    EObject ada = make(pkg, "Writer", "label", "Ada");
    EObject bob = make(pkg, "Writer", "label", "Bob");
    add(library, "writers", ada);
    add(library, "writers", bob);
    EObject first = make(pkg, "Book", "title", "First", "pages", "100", "isbn", "", "rating", "0");
    EObject second = make(pkg, "Book", "title", "Second", "label", "2nd");
    EObject third = make(pkg, "Book", "title", "Third");
    add(first, "tags", "one");
    add(first, "tags", "two words");
    add(first, "tags", "");
    add(shelf, "books", first);
    add(shelf, "books", second);
    add(sub, "books", third);
    add(first, "author", ada);
    add(second, "author", bob);
    add(third, "author", ada);
    add(second, "coauthors", ada);
    add(third, "coauthors", bob);
    add(third, "coauthors", ada);
    add(second, "translationOf", first);
    add(first, "cover", make(pkg, "Cover", "color", "red"));
    add(first, "related", third);
    add(first, "related", second);
    add(library, "featured", third);
    add(library, "pinned", first);
    first.eSet(first.eClass().getEStructuralFeature("isbn"), null);
    resource.getContents().add(library);
    save(resource, null);
  }
}

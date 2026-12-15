package dev.sapwood.protocol;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.stream.Stream;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl;

/**
 * The evolution manifest of a metamodel family (ADR 0042, proposed): its versions in order, each
 * with its nsURI, its {@code .ecore} file and its content hash (ADR 0038), and the nsURIs of the
 * packages of other families it refers to. Cambium is to export it; Sapwood's code generator reads
 * it to build the family's npm package.
 *
 * <p>The versions are the files called {@code ecoreFileName} at {@code <…>/<family>/<version>/} under
 * the model directory, ordered by their numeric version. Paths in the manifest are relative to the
 * folder the manifest is written in.
 */
public final class EvolutionManifest {
  /** The format this writer produces. */
  public static final String FORMAT = "cambium-evolution-manifest/1";

  private EvolutionManifest() {}

  /** The manifest of {@code family} in the model directory {@code modelDir}, with paths relative to {@code manifestDir}. */
  public static ObjectNode of(Path modelDir, String ecoreFileName, String family, Path manifestDir) {
    List<Path> files = versionFiles(modelDir, ecoreFileName, family);
    if (files.isEmpty()) {
      throw new IllegalArgumentException("no version of " + family + " under " + modelDir);
    }
    ResourceSet resourceSet = new ResourceSetImpl();
    resourceSet.getResourceFactoryRegistry().getExtensionToFactoryMap().put("ecore", new EcoreResourceFactoryImpl());
    List<EPackage> packages = new ArrayList<>();
    for (Path file : files) {
      Resource resource = resourceSet.getResource(URI.createFileURI(file.toAbsolutePath().toString()), true);
      packages.add((EPackage) resource.getContents().get(0));
    }
    EcoreUtil.resolveAll(resourceSet);

    ObjectMapper mapper = new ObjectMapper();
    ObjectNode manifest = mapper.createObjectNode();
    manifest.put("format", FORMAT);
    manifest.put("family", family);
    ArrayNode versions = manifest.putArray("versions");
    for (int i = 0; i < files.size(); i++) {
      Path file = files.get(i);
      EPackage pkg = packages.get(i);
      ObjectNode version = versions.addObject();
      version.put("version", file.getParent().getFileName().toString());
      version.put("nsURI", pkg.getNsURI());
      version.put("ecore", manifestDir.toAbsolutePath().normalize().relativize(file.toAbsolutePath().normalize()).toString().replace('\\', '/'));
      version.put("hash", MetamodelHash.of(pkg));
      ArrayNode requires = version.putArray("requires");
      requires(pkg).forEach(requires::add);
    }
    return manifest;
  }

  /** Writes the manifest of {@code family} to {@code out}, with paths relative to its folder. */
  public static void write(Path modelDir, String ecoreFileName, String family, Path out) {
    ObjectNode manifest = of(modelDir, ecoreFileName, family, out.toAbsolutePath().getParent());
    try {
      Files.writeString(out, new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT).writeValueAsString(manifest) + "\n");
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /** {@code <model directory> <ecore file name> <family> <manifest file>}: writes a family's manifest. */
  public static void main(String[] args) {
    if (args.length != 4) {
      System.err.println("usage: EvolutionManifest <model directory> <ecore file name> <family> <manifest file>");
      System.exit(2);
    }
    write(Path.of(args[0]), args[1], args[2], Path.of(args[3]));
  }

  private static List<Path> versionFiles(Path modelDir, String ecoreFileName, String family) {
    try (Stream<Path> paths = Files.walk(modelDir)) {
      return paths
          .filter(path -> path.getFileName().toString().equals(ecoreFileName))
          .filter(path -> path.getParent() != null && path.getParent().getParent() != null)
          .filter(path -> path.getParent().getParent().getFileName().toString().equals(family))
          .filter(path -> path.getParent().getFileName().toString().matches("\\d+(\\.\\d+)*"))
          .sorted(Comparator.comparing(path -> path.getParent().getFileName().toString(), EvolutionManifest::compareVersions))
          .toList();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private static int compareVersions(String a, String b) {
    String[] x = a.split("\\.");
    String[] y = b.split("\\.");
    for (int i = 0; i < Math.max(x.length, y.length); i++) {
      int left = i < x.length ? Integer.parseInt(x[i]) : 0;
      int right = i < y.length ? Integer.parseInt(y[i]) : 0;
      if (left != right) {
        return Integer.compare(left, right);
      }
    }
    return 0;
  }

  /** The nsURIs of the packages, other than Ecore and this one's own, that {@code pkg} refers to. */
  private static Set<String> requires(EPackage pkg) {
    Set<String> nsURIs = new TreeSet<>();
    for (EObject object : (Iterable<EObject>) () -> pkg.eAllContents()) {
      for (EObject target : object.eCrossReferences()) {
        EPackage owner = packageOf(target);
        if (owner != null && owner != EcorePackage.eINSTANCE && EcoreUtil.getRootContainer(owner) != pkg) {
          nsURIs.add(((EPackage) EcoreUtil.getRootContainer(owner)).getNsURI());
        }
      }
    }
    return nsURIs;
  }

  private static EPackage packageOf(EObject object) {
    for (EObject current = object; current != null; current = current.eContainer()) {
      if (current instanceof EPackage pkg) {
        return pkg;
      }
    }
    return null;
  }
}

package dev.sapwood.protocol;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.humanfactor.emf.emodel.DynamicEPackageDescriptor;
import com.humanfactor.emf.emodel.EModel;
import com.humanfactor.emf.emodel.EModelEvolution;
import com.humanfactor.emf.emodel.EPackageEvolution;
import com.humanfactor.emf.emodel.VersionedEPackageDescriptor;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Function;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.util.EcoreUtil;

/**
 * The evolution manifest of a model evolution (ADR 0042, proposed): Cambium's
 * {@link EModelEvolution} written out for Sapwood's code generator, which builds one npm package
 * from it. Nothing in it is worked out anew: it lists the evolution's model versions in order, and
 * for each the packages Cambium's {@code EModel} holds, its root package first and then the
 * dependent packages declared for it, each with its nsURI, its {@code .ecore} file and its content
 * hash (ADR 0038).
 *
 * <p>The writer checks the declaration against the files: a package that refers to a package the
 * model version does not hold, other than Ecore, is refused. Paths are relative to the folder the
 * manifest is written in.
 */
public final class EvolutionManifest {
  /** The format this writer produces. */
  public static final String FORMAT = "cambium-evolution-manifest/1";

  private EvolutionManifest() {}

  /** The manifest of {@code evolution}, with paths relative to {@code manifestDir}. */
  public static ObjectNode of(EModelEvolution evolution, Path manifestDir) {
    List<EModel> models = new ArrayList<>(evolution.getModels());
    if (models.isEmpty()) {
      throw new IllegalArgumentException("the evolution has no model versions");
    }
    models.sort((a, b) -> a.getVersionId().compareTo(b.getVersionId()));
    Path base = manifestDir.toAbsolutePath().normalize();

    ObjectMapper mapper = new ObjectMapper();
    ObjectNode manifest = mapper.createObjectNode();
    manifest.put("format", FORMAT);
    String name = evolution.getName();
    manifest.put("name", name != null && !name.isEmpty() ? name : packageId(models.get(models.size() - 1).getRootEPackage()));
    ArrayNode versions = manifest.putArray("models");
    for (EModel model : models) {
      ObjectNode version = versions.addObject();
      version.put("version", model.getVersionId().toString());
      ArrayNode packages = version.putArray("packages");
      Set<String> held = new HashSet<>();
      List<EPackage> loaded = new ArrayList<>();
      for (VersionedEPackageDescriptor descriptor : model.getDependentEPackages()) {
        if (!(descriptor instanceof DynamicEPackageDescriptor dynamic)) {
          throw new IllegalArgumentException("version " + model.getVersionId() + " of " + packageId(descriptor)
              + " is a generated package; the manifest needs its .ecore file");
        }
        EPackage pkg = descriptor.getEPackage();
        Resource resource = pkg.eResource();
        if (resource != null && resource.getResourceSet() != null) {
          EcoreUtil.resolveAll(resource.getResourceSet());
        }
        held.add(pkg.getNsURI());
        loaded.add(pkg);
        ObjectNode entry = packages.addObject();
        entry.put("packageId", packageId(descriptor));
        entry.put("version", descriptor.getVersionId().toString());
        entry.put("nsURI", pkg.getNsURI());
        Path file = Path.of(dynamic.getEcoreFileURI().toFileString()).toAbsolutePath().normalize();
        entry.put("ecore", base.relativize(file).toString().replace('\\', '/'));
        entry.put("hash", MetamodelHash.of(pkg));
      }
      for (EPackage pkg : loaded) {
        for (String nsURI : references(pkg)) {
          if (!held.contains(nsURI)) {
            throw new IllegalArgumentException(pkg.getNsURI() + " refers to " + nsURI
                + ", which is not declared as a dependent package of version " + model.getVersionId());
          }
        }
      }
    }
    return manifest;
  }

  /** Writes the manifest of {@code evolution} to {@code out}, with paths relative to its folder. */
  public static void write(EModelEvolution evolution, Path out) {
    ObjectNode manifest = of(evolution, out.toAbsolutePath().getParent());
    try {
      Files.writeString(out, new ObjectMapper().enable(SerializationFeature.INDENT_OUTPUT).writeValueAsString(manifest) + "\n");
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  /**
   * {@code <evolution class> <directory> <manifest file>}: writes the manifest of the evolution that
   * {@code <evolution class>}, a {@code Function<Path, Evolution>} as the reference server's
   * {@code --evolution} takes, builds from {@code <directory>}.
   */
  @SuppressWarnings("unchecked")
  public static void main(String[] args) throws ReflectiveOperationException {
    if (args.length != 3) {
      System.err.println("usage: EvolutionManifest <evolution class> <directory> <manifest file>");
      System.exit(2);
    }
    Function<Path, Evolution> lineage = (Function<Path, Evolution>) Class.forName(args[0]).getConstructor().newInstance();
    write(lineage.apply(Path.of(args[1])).model(), Path.of(args[2]));
  }

  private static String packageId(VersionedEPackageDescriptor descriptor) {
    return descriptor.eContainer() instanceof EPackageEvolution evolution ? evolution.getPackageId() : descriptor.getNsURI();
  }

  /** The nsURIs of the packages, other than Ecore and this one's own, that {@code pkg} refers to. */
  private static Set<String> references(EPackage pkg) {
    Set<String> nsURIs = new TreeSet<>();
    for (EObject object : (Iterable<EObject>) () -> pkg.eAllContents()) {
      for (EObject target : object.eCrossReferences()) {
        if (target.eIsProxy()) {
          throw new IllegalArgumentException(pkg.getNsURI() + " refers to " + EcoreUtil.getURI(target) + ", which cannot be resolved");
        }
        EObject root = EcoreUtil.getRootContainer(target);
        if (root instanceof EPackage owner && owner != EcorePackage.eINSTANCE && root != pkg) {
          nsURIs.add(owner.getNsURI());
        }
      }
    }
    return nsURIs;
  }
}

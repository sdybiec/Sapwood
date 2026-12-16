package dev.sapwood.protocol;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.humanfactor.emf.emodel.DynamicEPackageDescriptor;
import com.humanfactor.emf.emodel.EModel;
import com.humanfactor.emf.emodel.EModelEvolution;
import com.humanfactor.emf.emodel.EPackageEvolution;
import com.humanfactor.emf.emodel.GeneratedEPackageDescriptor;
import com.humanfactor.emf.emodel.Migrator;
import com.humanfactor.emf.emodel.ResourceDescriptor;
import com.humanfactor.emf.emodel.VersionedEPackageDescriptor;
import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Function;
import org.eclipse.emf.codegen.ecore.genmodel.GenModel;
import org.eclipse.emf.codegen.ecore.genmodel.GenModelPackage;
import org.eclipse.emf.codegen.ecore.genmodel.GenPackage;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.URIConverter;
import org.eclipse.emf.ecore.resource.impl.ExtensibleURIConverterImpl;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;

/**
 * The evolution manifest of a model evolution (ADR 0042, proposed): Cambium's
 * {@link EModelEvolution} written out for Sapwood's code generator, which builds one npm package
 * from it. Nothing in it is worked out anew: it lists the evolution's model versions in order, and
 * for each the packages Cambium's {@code EModel} holds, its root package first and then the
 * dependent packages declared for it, each with its nsURI, its {@code .ecore} file (or, for a
 * generated package, its {@code .genmodel}) and its content hash (ADR 0038), and the model
 * version's file extension and content type.
 *
 * <p>The writer checks the declaration against the files: a package that refers to a package the
 * model version does not hold, other than Ecore, is refused, as is an evolution whose migrators do
 * not link its versions, oldest to newest, in version order. Paths are relative to the folder the
 * manifest is written in.
 */
public final class EvolutionManifest {
  /** The format this writer produces. */
  public static final String FORMAT = "cambium-evolution-manifest/1";

  private EvolutionManifest() {}

  /** The manifest of {@code evolution}, with paths relative to {@code manifestDir}. */
  public static ObjectNode of(EModelEvolution evolution, Path manifestDir) {
    return build(evolution, manifestDir, new TreeMap<>());
  }

  /**
   * Builds the manifest and gathers, in {@code copies}, the files it names that are not on disk:
   * a package Cambium reads from a jar or a {@code platform:/plugin} bundle is named by its path
   * inside that container, under {@code manifestDir}, and {@link #write} copies it there, so the
   * manifest's folder holds every file it names and their relative references keep working.
   */
  private static ObjectNode build(EModelEvolution evolution, Path manifestDir, Map<String, URI> copies) {
    return build(evolution, manifestDir, copies, converter(evolution));
  }

  private static ObjectNode build(EModelEvolution evolution, Path manifestDir, Map<String, URI> copies, URIConverter converter) {
    List<EModel> models = new ArrayList<>(evolution.getModels());
    if (models.isEmpty()) {
      throw new IllegalArgumentException("the evolution has no model versions");
    }
    models.sort((a, b) -> a.getVersionId().compareTo(b.getVersionId()));
    checkOrder(models);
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
      ResourceDescriptor documents = model.getResourceDescriptor();
      if (documents != null && (documents.getExtension() != null || documents.getContentType() != null)) {
        ObjectNode entry = version.putObject("resource");
        if (documents.getExtension() != null) {
          entry.put("extension", documents.getExtension());
        }
        if (documents.getContentType() != null) {
          entry.put("contentType", documents.getContentType());
        }
      }
      ArrayNode packages = version.putArray("packages");
      Set<String> held = new HashSet<>();
      ResourceSet resourceSet = genModelResourceSet();
      resourceSet.setURIConverter(converter);
      List<EPackage> loaded = new ArrayList<>();
      for (VersionedEPackageDescriptor descriptor : model.getDependentEPackages()) {
        String kind;
        Path file;
        EPackage pkg;
        if (descriptor instanceof DynamicEPackageDescriptor dynamic) {
          kind = "ecore";
          pkg = descriptor.getEPackage();
          file = located(dynamic.getEcoreFileURI(), base, copies, converter);
        } else if (descriptor instanceof GeneratedEPackageDescriptor generated && generated.getGenModelURI() != null) {
          // A generated package is described by its .genmodel; its metamodel is the .ecore the
          // .genmodel names, read in one resource set with the model version's other files.
          kind = "genmodel";
          mapBundle(generated, converter);
          pkg = genModelPackage(generated, resourceSet);
          file = located(generated.getGenModelURI(), base, copies, converter);
          // The .ecore files the .genmodel names travel with it.
          for (Resource ecore : genModelEcores(generated, resourceSet)) {
            located(ecore.getURI(), base, copies, converter);
          }
        } else {
          throw new IllegalArgumentException("version " + model.getVersionId() + " of " + packageId(descriptor)
              + " has neither an .ecore file nor a .genmodel");
        }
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
        entry.put(kind, base.relativize(file.toAbsolutePath().normalize()).toString().replace('\\', '/'));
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
    Path dir = out.toAbsolutePath().getParent();
    Map<String, URI> copies = new TreeMap<>();
    URIConverter converter = converter(evolution);
    ObjectNode manifest = build(evolution, dir, copies, converter);
    try {
      for (Map.Entry<String, URI> copy : copies.entrySet()) {
        Path target = dir.resolve(copy.getKey());
        Files.createDirectories(target.getParent());
        try (InputStream in = converter.createInputStream(copy.getValue())) {
          Files.copy(in, target, StandardCopyOption.REPLACE_EXISTING);
        }
      }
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

  /** Refuses an evolution whose migrators do not link each version to the next by version number. */
  private static void checkOrder(List<EModel> models) {
    for (int i = 0; i < models.size(); i++) {
      EModel model = models.get(i);
      EModel next = i + 1 < models.size() ? models.get(i + 1) : null;
      Migrator migrator = model.getMigrator();
      EModel target = migrator == null ? null : migrator.getNextEModel();
      if (next == null && target != null) {
        throw new IllegalArgumentException("the newest version, " + model.getVersionId() + ", has a migrator to " + target.getVersionId());
      }
      if (next != null && target != next) {
        throw new IllegalArgumentException("version " + model.getVersionId() + " must migrate to " + next.getVersionId()
            + ", the next by version, not " + (target == null ? "nothing" : target.getVersionId()));
      }
    }
  }

  private static ResourceSet genModelResourceSet() {
    ResourceSet resourceSet = new ResourceSetImpl();
    resourceSet.getPackageRegistry().put(GenModelPackage.eNS_URI, GenModelPackage.eINSTANCE);
    resourceSet.getResourceFactoryRegistry().getExtensionToFactoryMap().put("*", new EcoreResourceFactoryImpl());
    return resourceSet;
  }

  /** The package of a generated descriptor: the one its {@code .genmodel} names with the descriptor's nsURI. */
  private static EPackage genModelPackage(GeneratedEPackageDescriptor descriptor, ResourceSet resourceSet) {
    Resource resource = resourceSet.getResource(descriptor.getGenModelURI(), true);
    for (EObject object : resource.getContents()) {
      if (object instanceof GenModel genModel) {
        for (GenPackage genPackage : genModel.getAllGenPackagesWithClassifiers()) {
          EPackage pkg = genPackage.getEcorePackage();
          if (pkg != null && descriptor.getNsURI().equals(pkg.getNsURI())) {
            return pkg;
          }
        }
      }
    }
    throw new IllegalArgumentException(descriptor.getGenModelURI() + " has no package " + descriptor.getNsURI());
  }

  /**
   * Where the manifest finds the file at {@code uri}: a file on disk where it is, and a file in a
   * jar ({@code archive:} or {@code jar:}) or a bundle ({@code platform:/plugin} or
   * {@code platform:/resource}) at its path inside that container, under {@code base}, recorded in
   * {@code copies}. Two different files at the same path are refused.
   */
  private static Path located(URI uri, Path base, Map<String, URI> copies, URIConverter converter) {
    URI normalized = converter.normalize(uri);
    if (normalized.isFile()) {
      return Path.of(normalized.toFileString());
    }
    String inside = insideContainer(normalized);
    if (inside == null) {
      throw new IllegalArgumentException("cannot place " + uri + " beside the manifest: it is neither a file, nor in a jar or a bundle");
    }
    URI earlier = copies.putIfAbsent(inside, normalized);
    if (earlier != null && !earlier.equals(normalized)) {
      throw new IllegalArgumentException(uri + " and " + earlier + " would both be copied to " + inside);
    }
    return base.resolve(inside);
  }

  /**
   * A converter that reads what Cambium reads: standalone, Cambium makes {@code platform:/plugin}
   * URIs resolvable through the URI map of the resource set it loads packages into, so that map is
   * taken over, with the global one, from the resource sets the evolution's packages are in.
   */
  private static URIConverter converter(EModelEvolution evolution) {
    URIConverter converter = new ExtensibleURIConverterImpl();
    converter.getURIMap().putAll(URIConverter.URI_MAP);
    List<ResourceSet> sources = new ArrayList<>();
    if (evolution.eResource() != null && evolution.eResource().getResourceSet() != null) {
      sources.add(evolution.eResource().getResourceSet());
    }
    for (EModel model : evolution.getModels()) {
      for (VersionedEPackageDescriptor descriptor : model.getDependentEPackages()) {
        if (descriptor instanceof DynamicEPackageDescriptor) {
          EPackage pkg = descriptor.getEPackage();
          if (pkg != null && pkg.eResource() != null && pkg.eResource().getResourceSet() != null) {
            sources.add(pkg.eResource().getResourceSet());
          }
        }
      }
    }
    for (ResourceSet source : sources) {
      converter.getURIMap().putAll(source.getURIConverter().getURIMap());
    }
    return converter;
  }

  /**
   * Makes the {@code platform:/plugin/<bundle>/} of a generated package's {@code .genmodel}
   * readable when nothing maps it yet: the bundle is the jar or folder the package's generated
   * class was loaded from.
   */
  private static void mapBundle(GeneratedEPackageDescriptor descriptor, URIConverter converter) {
    URI genModel = descriptor.getGenModelURI();
    if (!genModel.isPlatformPlugin() || genModel.segmentCount() < 2) {
      return;
    }
    URI bundle = URI.createPlatformPluginURI(genModel.segment(1) + "/", false);
    if (!converter.normalize(bundle).equals(bundle)) {
      return;
    }
    EPackage pkg = descriptor.getEPackage();
    java.security.CodeSource source = pkg == null ? null : pkg.getClass().getProtectionDomain().getCodeSource();
    if (source == null || source.getLocation() == null) {
      return;
    }
    URI location = URI.createURI(source.getLocation().toString());
    URI root = location.isFile() && location.toFileString().endsWith(".jar")
        ? URI.createURI("archive:" + location + "!/")
        : (location.hasTrailingPathSeparator() ? location : location.appendSegment(""));
    converter.getURIMap().put(bundle, root);
  }

  /** The path of a jar's or a bundle's file inside its container, or null for any other URI. */
  private static String insideContainer(URI uri) {
    String text = uri.toString();
    int bang = text.lastIndexOf("!/");
    if ((uri.isArchive() || "jar".equals(uri.scheme())) && bang >= 0) {
      return text.substring(bang + 2);
    }
    if (uri.isPlatformPlugin() || uri.isPlatformResource()) {
      // platform:/plugin/<bundle>/<path>: the segments after the bundle's name.
      List<String> segments = uri.segmentsList();
      return segments.size() > 2 ? String.join("/", segments.subList(2, segments.size())) : null;
    }
    return null;
  }

  /** The resources of the {@code .ecore} files that a generated descriptor's {@code .genmodel} names. */
  private static Set<Resource> genModelEcores(GeneratedEPackageDescriptor descriptor, ResourceSet resourceSet) {
    Set<Resource> ecores = new LinkedHashSet<>();
    Resource resource = resourceSet.getResource(descriptor.getGenModelURI(), true);
    for (EObject object : resource.getContents()) {
      if (object instanceof GenModel genModel) {
        for (GenPackage genPackage : genModel.getAllGenPackagesWithClassifiers()) {
          EPackage pkg = genPackage.getEcorePackage();
          if (pkg != null && pkg.eResource() != null && pkg.eResource() != resource) {
            ecores.add(pkg.eResource());
          }
        }
      }
    }
    return ecores;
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

package dev.sapwood.conformance;

import java.nio.file.Path;
import java.util.HashMap;
import java.util.Map;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl;

/** Loads the conformance suite's {@code .ecore} files and resolves packages by nsURI. */
final class Metamodels {

  private final Path root;
  private final ResourceSet resourceSet = new ResourceSetImpl();
  private final Map<String, EPackage> byPath = new HashMap<>();

  Metamodels(Path root) {
    this.root = root;
    resourceSet
        .getResourceFactoryRegistry()
        .getExtensionToFactoryMap()
        .put("ecore", new EcoreResourceFactoryImpl());
    resourceSet.getPackageRegistry().put(EcorePackage.eNS_URI, EcorePackage.eINSTANCE);
  }

  /** Loads a metamodel by its path relative to the conformance directory. */
  EPackage load(String relativePath) {
    return byPath.computeIfAbsent(
        relativePath,
        p -> {
          URI uri = URI.createFileURI(root.resolve(p).toString());
          Resource resource = resourceSet.getResource(uri, true);
          EPackage pkg = (EPackage) resource.getContents().get(0);
          // A registered package is addressed by its namespace URI, not by where its file is.
          resource.setURI(URI.createURI(pkg.getNsURI()));
          resourceSet.getPackageRegistry().put(pkg.getNsURI(), pkg);
          return pkg;
        });
  }

  /** The conformance directory, which fixture paths in scenarios are relative to. */
  Path root() {
    return root;
  }

  EPackage byNsURI(String nsURI) {
    EPackage pkg = resourceSet.getPackageRegistry().getEPackage(nsURI);
    if (pkg == null) {
      throw new IllegalArgumentException("unknown package " + nsURI);
    }
    return pkg;
  }
}

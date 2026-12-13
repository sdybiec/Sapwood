package dev.sapwood.conformance;

import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EcorePackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl;

/** Loads the conformance suite's {@code .ecore} files and resolves packages by nsURI. */
final class Metamodels {

  private final Path root;
  private final ResourceSet resourceSet = new ResourceSetImpl();
  private final Map<String, EPackage> byPath = new HashMap<>();
  private final Map<URI, EPackage> byFile = new HashMap<>();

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
          EPackage known = byFile.get(uri);
          if (known != null) {
            return known;
          }
          Resource resource = resourceSet.getResource(uri, true);
          // A metamodel that refers to another file, as Cambium's Library refers to its Person,
          // loads that file too; each is then registered like a metamodel of its own.
          EcoreUtil.resolveAll(resource);
          for (Resource each : List.copyOf(resourceSet.getResources())) {
            if (each.getURI().isFile() && !each.getContents().isEmpty() && each.getContents().get(0) instanceof EPackage loaded) {
              byFile.put(each.getURI(), loaded);
              register(each, loaded);
            }
          }
          return (EPackage) resource.getContents().get(0);
        });
  }

  private void register(Resource resource, EPackage pkg) {
    // A registered package is addressed by its namespace URI, not by where its file is.
    resource.setURI(URI.createURI(pkg.getNsURI()));
    resourceSet.getPackageRegistry().put(pkg.getNsURI(), pkg);
    // Java EMF registers one package at a time; an application registers nested ones too.
    for (java.util.Iterator<org.eclipse.emf.ecore.EObject> all = pkg.eAllContents(); all.hasNext(); ) {
      if (all.next() instanceof EPackage nested && nested.getNsURI() != null) {
        resourceSet.getPackageRegistry().put(nested.getNsURI(), nested);
      }
    }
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

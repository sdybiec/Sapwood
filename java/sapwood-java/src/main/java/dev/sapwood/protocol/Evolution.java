package dev.sapwood.protocol;

import com.humanfactor.emf.emodel.EModel;
import com.humanfactor.emf.emodel.EModelEvolution;
import com.humanfactor.emf.emodel.VersionedEPackageDescriptor;
import com.humanfactor.emf.emodel.epackage.util.VersionedEPackageException;
import com.humanfactor.emf.emodel.evolutionbuilder.BaseEvolutionBuilder;
import com.humanfactor.emf.emodel.evolutionbuilder.EModelEvolutionBuilderFactory;
import com.humanfactor.emf.emodel.evolutionbuilder.ModelDirectoryEPackageEvolutionBuilderFactory;
import com.humanfactor.emf.emodel.packageevolution.factory.EPackageEvolutionFactoryException;
import com.humanfactor.emf.emodel.packageevolution.factory.directory.EPackageEvolutionBuilderFactory;
import com.humanfactor.emf.emodel.packageevolution.factory.metadataextractor.BaseMetadataExtractor;
import com.humanfactor.emf.emodel.packageevolution.factory.metadataextractor.MetadataExtractor;
import com.humanfactor.emf.emodel.packageevolution.factory.metadataextractor.URISegmentMetadataExtractor;
import com.humanfactor.emf.emodel.registry.IMigrator;
import com.humanfactor.emf.emodel.upgrade.EModelEvolutionModelUpgrader;
import com.humanfactor.emf.emodel.upgrade.copier.CopierMigrator;
import com.humanfactor.emf.emodel.upgrade.copier.NameMatchingVersionCopier;
import com.humanfactor.emf.emodel.upgrade.copier.VersionCopier;
import com.humanfactor.emf.upgrade.MigrationMetrics;
import com.humanfactor.emf.upgrade.ModelEvolutionException;
import com.humanfactor.emf.upgrade.ValidationPolicy;
import com.humanfactor.emf.upgrade.VersionException;
import com.humanfactor.emf.upgrade.VersionIdentifier;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.eclipse.emf.common.util.BasicMonitor;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.xmi.XMLResource;
import org.eclipse.emf.ecore.xmi.impl.XMIResourceImpl;

/**
 * A metamodel lineage and its migrators, run by Cambium. The server uses it to upgrade documents
 * that use an older version of a metamodel to a newer one (ADR 0036).
 *
 * <p>The versions are {@code .ecore} files in a model directory laid out as Cambium expects,
 * {@code <base>/model/<host>/<packageId>/<version>/<file>.ecore}, each with an nsURI of the form
 * {@code http://<host>/<packageId>/<version>}. The migrators are Cambium {@link CopierMigrator}s,
 * one per step.
 */
public final class Evolution {

  /** One migration step, by the nsURIs of its source and target versions. */
  public record Step(String from, String to) {}

  /** A problem a migrator recorded: {@code severity} is {@code error} or {@code warning}. */
  public record Problem(String severity, String message) {}

  /** What an upgrade did. */
  public record Report(List<Step> steps, List<Problem> problems) {}

  /** The upgraded root, the ID of each object that kept one, and the report. */
  public record Upgraded(EObject root, Map<EObject, String> ids, Report report) {}

  /** A migrator that copies by name, recording the problems its copier meets for the report. */
  public abstract static class Migrator extends CopierMigrator {
    private static final ThreadLocal<List<VersionCopier>> COPIERS = new ThreadLocal<>();

    protected Migrator(String sourceNsURI, String targetNsURI) {
      super(sourceNsURI, targetNsURI);
    }

    /** Declares this step's renames on the copier. Most steps need none. */
    protected void declare(Copier copier) {}

    /** Each step's result goes in an XMI resource, which carries the IDs, without a factory registered for the version. */
    @Override
    protected org.eclipse.emf.ecore.xmi.XMLResource createMigratedResource(EObject migrated) {
      return new XMIResourceImpl(getMigratedResourceURI());
    }

    @Override
    public final VersionCopier createCopier(EModel targetEModel) {
      Copier copier = new Copier(targetEModel);
      declare(copier);
      List<VersionCopier> copiers = COPIERS.get();
      if (copiers != null) {
        copiers.add(copier);
      }
      return copier;
    }
  }

  /** The name-matching copier a {@link Migrator} uses. */
  public static final class Copier extends NameMatchingVersionCopier {
    private static final long serialVersionUID = 1L;
    private transient MetadataExtractor extractor;

    Copier(EModel targetEModel) {
      super(targetEModel);
    }

    /** The feature {@code oldName} of the class {@code className} is called {@code newName} in the target version. */
    public void renameFeature(String className, String oldName, String newName) {
      declareFeatureRename(className, oldName, newName);
    }

    /** The class {@code oldName} is called {@code newName} in the target version. */
    public void renameClass(String oldName, String newName) {
      declareClassRename(oldName, newName);
    }

    @Override
    protected MetadataExtractor getMetadataExtractor() {
      if (extractor == null) {
        extractor = new URISegmentMetadataExtractor(0, 0, 1, "http");
      }
      return extractor;
    }

    @Override
    public void finalize(EObject source, EObject copy) {}
  }

  private final EModelEvolution evolution;
  private final EModelEvolutionModelUpgrader upgrader;
  private final List<EPackage> packages = new ArrayList<>();
  private final Map<String, VersionIdentifier> versions = new LinkedHashMap<>();

  private Evolution(EModelEvolution evolution) {
    this.evolution = evolution;
    this.upgrader = new EModelEvolutionModelUpgrader(evolution);
    upgrader.setValidationPolicy(ValidationPolicy.WARN);
    upgrader.setUnresolvedReferences(EModelEvolutionModelUpgrader.UnresolvedReferences.KEEP);
    List<EModel> models = new ArrayList<>(evolution.getModels());
    models.sort((a, b) -> a.getVersionId().compareTo(b.getVersionId()));
    for (EModel model : models) {
      VersionedEPackageDescriptor root = model.getRootEPackage();
      EPackage pkg = root.getEPackage();
      packages.add(pkg);
      versions.put(pkg.getNsURI(), model.getVersionId());
    }
  }

  /**
   * The lineage of the package {@code packageId} in the model directory under {@code base}, whose
   * versions are {@code .ecore} files called {@code ecoreFileName}, linked by {@code migrators}.
   */
  public static Evolution fromDirectory(Path base, String ecoreFileName, String packageId, List<? extends Migrator> migrators) {
    String url = base.toUri().toString();
    String baseUrl = url.endsWith("/") ? url : url + "/";
    try {
      return new Evolution(new EModelEvolutionBuilderFactory(new Builder(baseUrl, ecoreFileName, packageId, migrators)).createEModelEvolution());
    } catch (Exception e) {
      throw new IllegalStateException("cannot build the evolution of " + packageId + " from " + base + ": " + e.getMessage(), e);
    }
  }

  /** Every version's root package, oldest first. */
  public List<EPackage> packages() {
    return List.copyOf(packages);
  }

  /** Whether {@code nsURI} names a version of this lineage. */
  public boolean contains(String nsURI) {
    return versions.containsKey(nsURI);
  }

  /** The nsURI of the newest version. */
  public String latest() {
    return packages.get(packages.size() - 1).getNsURI();
  }

  /** Compares two versions of this lineage, by their nsURIs, as Cambium's version identifiers do. */
  public int compare(String nsURI, String otherNsURI) {
    return version(nsURI).compareTo(version(otherNsURI));
  }

  private VersionIdentifier version(String nsURI) {
    VersionIdentifier version = versions.get(nsURI);
    if (version == null) {
      throw new IllegalArgumentException("not a version of this lineage: " + nsURI);
    }
    return version;
  }

  /**
   * Upgrades the model under {@code root}, made with an older version, to the version
   * {@code targetNsURI}. {@code ids} are the IDs of the objects under {@code root}; the upgraded
   * objects keep them. {@code root} is left as it was.
   */
  public synchronized Upgraded upgrade(EObject root, Map<EObject, String> ids, String targetNsURI) throws ModelEvolutionException {
    String sourceNsURI = root.eClass().getEPackage().getNsURI();
    if (compare(sourceNsURI, targetNsURI) >= 0) {
      throw new IllegalArgumentException(sourceNsURI + " is not older than " + targetNsURI);
    }
    // Cambium carries XMI IDs across each step, so the input goes in an XMI resource with the IDs.
    EObject input = EcoreUtil.copy(root);
    XMIResourceImpl holder = new XMIResourceImpl(URI.createURI("upgrade-input.xmi"));
    holder.getContents().add(input);
    Iterator<EObject> original = EcoreUtil.getAllContents(java.util.Collections.singleton(root), false);
    Iterator<EObject> copied = EcoreUtil.getAllContents(java.util.Collections.singleton(input), false);
    while (original.hasNext() && copied.hasNext()) {
      String id = ids.get(original.next());
      EObject copy = copied.next();
      if (id != null) {
        holder.setID(copy, id);
      }
    }
    List<VersionCopier> copiers = new ArrayList<>();
    Migrator.COPIERS.set(copiers);
    EObject upgraded;
    try {
      upgraded = upgrader.upgrade(input, sourceNsURI, targetNsURI, new BasicMonitor());
    } finally {
      Migrator.COPIERS.remove();
    }
    Map<EObject, String> upgradedIds = new LinkedHashMap<>();
    Resource resource = upgraded.eResource();
    if (resource instanceof XMLResource xml) {
      for (Iterator<EObject> it = EcoreUtil.getAllContents(java.util.Collections.singleton(upgraded), false); it.hasNext(); ) {
        EObject object = it.next();
        String id = xml.getID(object);
        if (id != null) {
          upgradedIds.put(object, id);
        }
      }
    }
    List<Step> steps = new ArrayList<>();
    MigrationMetrics metrics = upgrader.getLastRunMetrics();
    String from = sourceNsURI;
    for (EPackage pkg : packages) {
      if (compare(pkg.getNsURI(), sourceNsURI) > 0 && compare(pkg.getNsURI(), targetNsURI) <= 0) {
        steps.add(new Step(from, pkg.getNsURI()));
        from = pkg.getNsURI();
      }
    }
    if (metrics != null && metrics.getSteps().size() != steps.size()) {
      throw new IllegalStateException("Cambium ran " + metrics.getSteps().size() + " steps, not " + steps.size());
    }
    List<Problem> problems = new ArrayList<>();
    for (VersionCopier copier : copiers) {
      copier.getErrors().forEach(problem -> problems.add(new Problem("error", problem.getMessage())));
      copier.getWarnings().forEach(problem -> problems.add(new Problem("warning", problem.getMessage())));
    }
    return new Upgraded(upgraded, upgradedIds, new Report(steps, problems));
  }

  private static final class Builder extends BaseEvolutionBuilder {
    private final EPackageEvolutionBuilderFactory factory;
    private final String packageId;
    private final List<? extends Migrator> migrators;

    Builder(String baseUrl, String ecoreFileName, String packageId, List<? extends Migrator> migrators) {
      this.packageId = packageId;
      this.migrators = migrators;
      this.factory =
          new ModelDirectoryEPackageEvolutionBuilderFactory() {
            @Override
            protected String[] getEcoreFileNames(String id) {
              return new String[] {ecoreFileName};
            }

            @Override
            protected String[] getGenModelFileNames(String id) {
              return new String[0];
            }

            @Override
            protected MetadataExtractor getMetadataExtractor() {
              return new NsURIExtractor();
            }

            @Override
            protected String getModelPluginSymbolicName() {
              return "dev.sapwood.evolution";
            }

            @Override
            protected String getPluginBaseURL() {
              return baseUrl;
            }
          };
    }

    @Override
    public EPackageEvolutionBuilderFactory getPackageEvolutionBuilderFactory() {
      return factory;
    }

    @Override
    protected String[] getPackageIds() {
      return new String[] {packageId};
    }

    @Override
    public String getNSURIRegExPattern() {
      return ".*/" + java.util.regex.Pattern.quote(packageId) + "/\\d+\\.\\d+\\.\\d+$";
    }

    @Override
    public void buildEModels() throws VersionedEPackageException {
      buildEModelsFromScan(packageId, new ArrayList<IMigrator>(migrators));
    }

    @Override
    protected String getFileExtension(VersionedEPackageDescriptor descriptor) {
      return "xmi";
    }
  }

  /** Reads a version's identity from its nsURI, {@code http://<host>/<packageId>/<version>}. */
  private static final class NsURIExtractor extends BaseMetadataExtractor {
    @Override
    public VersionIdentifier extractVersion(URI ecoreFileURI) throws EPackageEvolutionFactoryException {
      URI ns = URI.createURI(getNsURI(ecoreFileURI));
      try {
        return new VersionIdentifier(ns.segment(ns.segmentCount() - 1));
      } catch (VersionException e) {
        throw new EPackageEvolutionFactoryException(e);
      }
    }

    @Override
    public String extractPackageId(URI ecoreFileURI) throws EPackageEvolutionFactoryException {
      URI ns = URI.createURI(getNsURI(ecoreFileURI));
      return ns.segment(ns.segmentCount() - 2);
    }

    @Override
    public String extractNsURISchemeAndHostName(URI ecoreFileURI) throws EPackageEvolutionFactoryException {
      URI ns = URI.createURI(getNsURI(ecoreFileURI));
      return ns.scheme() + "://" + ns.host();
    }
  }
}

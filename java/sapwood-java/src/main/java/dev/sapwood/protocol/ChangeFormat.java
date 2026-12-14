package dev.sapwood.protocol;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.function.Function;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.change.ChangeDescription;
import org.eclipse.emf.ecore.change.FeatureChange;
import org.eclipse.emf.ecore.change.ListChange;
import org.eclipse.emf.ecore.change.ResourceChange;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emfcloud.jackson.module.EMFModule;
import org.eclipse.emfcloud.jackson.resource.JsonResource;
import org.eclipse.emfcloud.jackson.resource.JsonResourceFactory;

/**
 * The Sapwood Protocol's change format on Java EMF: a {@link ChangeDescription} as the emfjson
 * document emfjson-jackson writes for it. Sapwood for TypeScript writes and reads the same
 * document ({@code conformance/scenarios/change/emfjson*}).
 */
public final class ChangeFormat {
  private ChangeFormat() {}

  /**
   * Writes a change description as emfjson.
   *
   * @param change the description; it is in no resource afterwards
   * @param uri where the document is, which references to model objects are made relative to
   * @param resourceSet the resource set of the model the description is about
   */
  public static byte[] write(ChangeDescription change, URI uri, ResourceSet resourceSet) {
    return write(change, uri, resourceSet, null);
  }

  /**
   * Writes a change description as emfjson, with an {@code _id} on each object it brings into
   * the model, so that the object keeps its identity on the other side.
   *
   * @param ids the ID of each object the description holds, or null for none; it is asked for the
   *     objects to attach and everything they contain
   */
  public static byte[] write(
      ChangeDescription change, URI uri, ResourceSet resourceSet, Function<EObject, String> ids) {
    JsonResource resource =
        ids == null
            ? (JsonResource) new JsonResourceFactory().createResource(uri)
            : new JsonResource(uri, idMapper());
    // In the resource set only for the save, so that it never shows up as a model resource.
    resourceSet.getResources().add(resource);
    resource.getContents().add(change);
    if (ids != null) {
      for (Iterator<EObject> all = change.eAllContents(); all.hasNext(); ) {
        EObject object = all.next();
        String id = ids.apply(object);
        if (id != null) {
          resource.setID(object, id);
        }
      }
    }
    try {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      resource.save(out, null);
      return out.toByteArray();
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    } finally {
      resource.getContents().clear();
      resourceSet.getResources().remove(resource);
    }
  }

  /**
   * Reads a change description from emfjson, ready to apply to the model in the resource set.
   *
   * <p>Java EMF alone would leave the references of a loaded description as proxies and set
   * those into the model when it is applied. Here they are resolved against the resource set
   * first, so that applying puts the model's own objects in place.
   *
   * @param document the emfjson document
   * @param uri where the document is, which its references are relative to
   * @param resourceSet the resource set of the model the description is about
   */
  public static ChangeDescription read(byte[] document, URI uri, ResourceSet resourceSet) {
    return readWithIds(document, uri, resourceSet).change();
  }

  /** A change description read back, and the IDs its document gave the objects it holds. */
  /**
   * The emfjson mapper for documents whose objects carry their ID as {@code "@id"}: the
   * Sapwood Protocol's resources and change descriptions.
   */
  public static ObjectMapper idMapper() {
    EMFModule module = new EMFModule();
    module.configure(EMFModule.Feature.OPTION_USE_ID, true);
    // As emfjson-jackson's default mapper writes dates, but always in UTC (ADR 0034): a date is
    // a point in time, and the Sapwood Protocol writes it the same whatever zone the JVM runs in.
    ObjectMapper defaults = EMFModule.setupDefaultMapper();
    ObjectMapper mapper = new ObjectMapper();
    mapper.configure(com.fasterxml.jackson.databind.SerializationFeature.WRITE_DATES_AS_TIMESTAMPS, false);
    mapper.setDateFormat(defaults.getDateFormat());
    mapper.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
    mapper.registerModule(module);
    return mapper;
  }

  public record Read(ChangeDescription change, Map<EObject, String> ids) {}

  /**
   * Reads a change description from emfjson as {@link #read} does, and the {@code _id} of each
   * object it holds, for the resource those objects join to take over.
   */
  public static Read readWithIds(byte[] document, URI uri, ResourceSet resourceSet) {
    JsonResource resource = new JsonResource(uri, idMapper());
    resourceSet.getResources().add(resource);
    try {
      resource.load(new ByteArrayInputStream(document), null);
      if (resource.getContents().size() != 1 || !(resource.getContents().get(0) instanceof ChangeDescription)) {
        throw new IllegalArgumentException("the document does not hold one change description");
      }
      ChangeDescription change = (ChangeDescription) resource.getContents().get(0);
      EcoreUtil.resolveAll(resource);
      change
          .getObjectChanges()
          .forEach(
              entry -> {
                for (FeatureChange featureChange : entry.getValue()) {
                  EObject value = featureChange.getReferenceValue();
                  if (value != null) {
                    featureChange.setReferenceValue(EcoreUtil.resolve(value, resourceSet));
                  }
                  for (ListChange listChange : featureChange.getListChanges()) {
                    listChange.getReferenceValues().size();
                  }
                }
              });
      // A change to a resource's contents names the resource by URI: find it in the resource set.
      for (ResourceChange resourceChange : change.getResourceChanges()) {
        if (resourceChange.getResource() == null && resourceChange.getResourceURI() != null) {
          resourceChange.setResource(resourceSet.getResource(URI.createURI(resourceChange.getResourceURI()), false));
        }
      }
      Map<EObject, String> ids = new IdentityHashMap<>();
      for (Iterator<EObject> all = change.eAllContents(); all.hasNext(); ) {
        EObject object = all.next();
        String id = resource.getEObjectToIDMap().get(object);
        if (id != null) {
          ids.put(object, id);
        }
      }
      resource.getContents().clear();
      return new Read(change, ids);
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    } finally {
      resourceSet.getResources().remove(resource);
    }
  }
}

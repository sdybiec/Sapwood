package dev.sapwood.protocol;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.change.ChangeDescription;
import org.eclipse.emf.ecore.change.FeatureChange;
import org.eclipse.emf.ecore.change.ListChange;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.util.EcoreUtil;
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
    JsonResource resource = (JsonResource) new JsonResourceFactory().createResource(uri);
    // In the resource set only for the save, so that it never shows up as a model resource.
    resourceSet.getResources().add(resource);
    resource.getContents().add(change);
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
    JsonResource resource = (JsonResource) new JsonResourceFactory().createResource(uri);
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
      resource.getContents().clear();
      return change;
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    } finally {
      resourceSet.getResources().remove(resource);
    }
  }
}

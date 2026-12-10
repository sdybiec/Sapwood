package dev.sapwood.conformance;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.util.Collection;
import java.util.List;
import org.eclipse.emf.common.util.Enumerator;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EDataType;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EReference;
import org.eclipse.emf.ecore.EStructuralFeature;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.util.EcoreUtil;

/**
 * Writes a containment tree (typically an {@code EPackage}) in the conformance suite's canonical tree
 * format, described in {@code conformance/README.md}.
 *
 * <p>Each object becomes {@code {"$id": fragment, "eClass": classURI, feature: value, ...}} with the
 * features that are neither derived nor transient and are set, in feature ID order.
 */
final class PackageDumper {

  private final ObjectMapper mapper;

  PackageDumper(ObjectMapper mapper) {
    this.mapper = mapper;
  }

  /** Dumps the tree rooted at {@code root}, leaving out features whose names are in {@code exclude}. */
  ObjectNode dump(EObject root, List<String> exclude) {
    return object(root, root.eResource(), exclude);
  }

  private ObjectNode object(EObject object, Resource resource, List<String> exclude) {
    ObjectNode node = mapper.createObjectNode();
    node.put("$id", resource.getURIFragment(object));
    node.put("eClass", EcoreUtil.getURI(object.eClass()).toString());
    for (EStructuralFeature feature : object.eClass().getEAllStructuralFeatures()) {
      if (feature.isDerived()
          || feature.isTransient()
          || exclude.contains(feature.getName())
          || !object.eIsSet(feature)) {
        continue;
      }
      node.set(feature.getName(), value(object, feature, resource, exclude));
    }
    return node;
  }

  private JsonNode value(
      EObject object, EStructuralFeature feature, Resource resource, List<String> exclude) {
    Object value = object.eGet(feature, false);
    if (feature.isMany()) {
      ArrayNode array = mapper.createArrayNode();
      for (Object element : (Collection<?>) value) {
        array.add(single(element, feature, resource, exclude));
      }
      return array;
    }
    return single(value, feature, resource, exclude);
  }

  private JsonNode single(
      Object value, EStructuralFeature feature, Resource resource, List<String> exclude) {
    if (value == null) {
      return mapper.nullNode();
    }
    if (feature instanceof EReference reference) {
      EObject target = (EObject) value;
      if (reference.isContainment()) {
        return object(target, resource, exclude);
      }
      ObjectNode ref = mapper.createObjectNode();
      ref.put(
          "$ref",
          target.eResource() == resource
              ? resource.getURIFragment(target)
              : EcoreUtil.getURI(target).toString());
      return ref;
    }
    return Values.attribute(mapper, ((EAttribute) feature).getEAttributeType(), value);
  }

  /** Attribute value encoding shared with the scenario runner. */
  static final class Values {
    private Values() {}

    static JsonNode attribute(ObjectMapper mapper, EDataType type, Object value) {
      if (value == null) {
        return mapper.nullNode();
      }
      if (value instanceof String s) {
        return mapper.getNodeFactory().textNode(s);
      }
      if (value instanceof Boolean b) {
        return mapper.getNodeFactory().booleanNode(b);
      }
      if (value instanceof Integer || value instanceof Short || value instanceof Byte) {
        return mapper.getNodeFactory().numberNode(((Number) value).intValue());
      }
      if (value instanceof Enumerator e) {
        return mapper.getNodeFactory().textNode(e.getLiteral());
      }
      // Longs, floating point and everything else travel as EMF literals.
      return mapper.getNodeFactory().textNode(EcoreUtil.convertToString(type, value));
    }
  }
}

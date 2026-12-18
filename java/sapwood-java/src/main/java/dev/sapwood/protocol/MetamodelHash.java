package dev.sapwood.protocol;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HexFormat;
import java.util.List;
import org.eclipse.emf.common.util.Enumerator;
import org.eclipse.emf.ecore.EAttribute;
import org.eclipse.emf.ecore.EDataType;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.EReference;
import org.eclipse.emf.ecore.EStructuralFeature;
import org.eclipse.emf.ecore.InternalEObject;
import org.eclipse.emf.ecore.util.EcoreUtil;

/**
 * A metamodel's content hash, as the Sapwood Protocol's {@code open} carries it (ADR 0038). Sapwood for
 * TypeScript computes the same hash from the same package ({@code metamodelHash} in {@code
 * @emf-sapwood/core}), and the conformance suite checks that both agree ({@code protocol/metamodel-hash}).
 *
 * <p>The hash is {@code sha256:} and the hex SHA-256 of the package's canonical form in UTF-8: the
 * conformance suite's canonical tree, written as compact JSON.
 *
 * <ul>
 *   <li>Each object is {@code {"$id":fragment,"eClass":classURI,feature:value,…}}, with the features
 *       that are neither derived nor transient and are set, in the order its class lists them.
 *   <li>Contained objects nest. A reference to an object in the same package is {@code
 *       {"$ref":fragment}}; one to an object in another package is {@code {"$ref":"nsURI#fragment"}},
 *       with that package's namespace URI, wherever its file is. A proxy is {@code {"$ref":proxyURI}}.
 *   <li>Fragments are name-based, as EMF writes them for Ecore objects.
 *   <li>Strings, booleans and {@code int}, {@code short} and {@code byte} values are JSON values; any
 *       other value is its data type's literal.
 *   <li>Strings escape only {@code "}, {@code \} and control characters (as a backslash, u and four lowercase hex digits);
 *       there is no whitespace.
 * </ul>
 */
public final class MetamodelHash {
  private MetamodelHash() {}

  /** The package's content hash. */
  public static String of(EPackage pkg) {
    try {
      byte[] digest =
          MessageDigest.getInstance("SHA-256").digest(canonical(pkg).getBytes(StandardCharsets.UTF_8));
      return "sha256:" + HexFormat.of().formatHex(digest);
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** The package's canonical form. */
  public static String canonical(EPackage pkg) {
    StringBuilder out = new StringBuilder();
    tree(pkg, pkg, out);
    return out.toString();
  }

  private static void tree(EObject object, EObject root, StringBuilder out) {
    out.append("{");
    key("$id", out);
    string(fragment(object), out);
    out.append(",");
    key("eClass", out);
    string(uri(object.eClass()), out);
    for (EStructuralFeature feature : object.eClass().getEAllStructuralFeatures()) {
      if (feature.isDerived() || feature.isTransient() || !object.eIsSet(feature)) {
        continue;
      }
      out.append(",");
      key(feature.getName(), out);
      Object value = object.eGet(feature, false);
      if (feature.isMany()) {
        out.append("[");
        boolean first = true;
        for (Object element : (Collection<?>) value) {
          if (!first) {
            out.append(",");
          }
          first = false;
          single(element, feature, root, out);
        }
        out.append("]");
      } else {
        single(value, feature, root, out);
      }
    }
    out.append("}");
  }

  private static void single(Object value, EStructuralFeature feature, EObject root, StringBuilder out) {
    if (value == null) {
      out.append("null");
      return;
    }
    if (feature instanceof EReference reference) {
      EObject target = (EObject) value;
      if (reference.isContainment()) {
        tree(target, root, out);
        return;
      }
      out.append("{");
      key("$ref", out);
      if (target.eIsProxy()) {
        string(((InternalEObject) target).eProxyURI().toString(), out);
      } else {
        string(EcoreUtil.getRootContainer(target) == root ? fragment(target) : uri(target), out);
      }
      out.append("}");
      return;
    }
    if (value instanceof String s) {
      string(s, out);
    } else if (value instanceof Boolean || value instanceof Integer || value instanceof Short || value instanceof Byte) {
      out.append(value);
    } else if (value instanceof Enumerator e) {
      string(e.getLiteral(), out);
    } else {
      EDataType type = ((EAttribute) feature).getEAttributeType();
      string(EcoreUtil.convertToString(type, value), out);
    }
  }

  /** An object's URI by its package: {@code nsURI#fragment}. */
  private static String uri(EObject object) {
    EObject root = EcoreUtil.getRootContainer(object);
    String nsURI = root instanceof EPackage pkg && pkg.getNsURI() != null ? pkg.getNsURI() : "";
    return nsURI + "#" + fragment(object);
  }

  /** EMF's fragment of an object within its root: name-based segments for Ecore objects. */
  private static String fragment(EObject object) {
    List<String> segments = new ArrayList<>();
    for (EObject current = object; current.eContainer() != null; current = current.eContainer()) {
      InternalEObject container = (InternalEObject) current.eContainer();
      segments.add(0, container.eURIFragmentSegment(current.eContainingFeature(), current));
    }
    return segments.isEmpty() ? "/" : "//" + String.join("/", segments);
  }

  private static void key(String name, StringBuilder out) {
    string(name, out);
    out.append(":");
  }

  private static void string(String text, StringBuilder out) {
    out.append('"');
    text.codePoints()
        .forEach(
            code -> {
              if (code == '"' || code == '\\') {
                out.append('\\').appendCodePoint(code);
              } else if (code < 0x20) {
                out.append(String.format("\\u%04x", code));
              } else {
                out.appendCodePoint(code);
              }
            });
    out.append('"');
  }
}

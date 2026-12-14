package dev.sapwood.conformance;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.util.Properties;

/** The versions of Java EMF and emfjson-jackson that record traces, as Maven wrote them at build time. */
final class Versions {

  private static final Properties VERSIONS = new Properties();

  static {
    try (InputStream in = Versions.class.getResourceAsStream("versions.properties")) {
      if (in != null) {
        VERSIONS.load(in);
      }
    } catch (IOException e) {
      throw new UncheckedIOException(e);
    }
  }

  private Versions() {}

  /** Java EMF's version, such as {@code ecore 2.44.0, xmi 2.41.0}. */
  static String emf() {
    return VERSIONS.getProperty("emf", "unknown");
  }

  /** emfjson-jackson's version. */
  static String emfjson() {
    return VERSIONS.getProperty("emfjson", "unknown");
  }
}

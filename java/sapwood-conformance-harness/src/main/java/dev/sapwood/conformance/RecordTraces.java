package dev.sapwood.conformance;

import com.fasterxml.jackson.core.util.DefaultIndenter;
import com.fasterxml.jackson.core.util.DefaultPrettyPrinter;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectWriter;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.stream.Stream;
import org.eclipse.emf.ecore.EPackage;

/**
 * Records conformance traces on Java EMF.
 *
 * <p>Usage: {@code RecordTraces <conformance-dir>}. For every {@code metamodels/*.ecore} it writes the
 * metamodel's canonical dump to {@code metamodels/*.json}; for every {@code scenarios/**.json} it runs the
 * scenario and writes {@code traces/**.json}.
 *
 * <p>A scenario that names a {@code timeZone} is recorded in a JVM of its own started in that zone,
 * since Java EMF and emfjson-jackson use the JVM's default zone for dates. {@code RecordTraces
 * <conformance-dir> --zone=<zone>} records only the scenarios of that zone, which is how the
 * recorder runs itself for them.
 */
public final class RecordTraces {

  private RecordTraces() {}

  public static void main(String[] args) throws IOException {
    if (args.length != 1 && !(args.length == 2 && args[1].startsWith("--zone="))) {
      System.err.println("usage: RecordTraces <conformance-dir> [--zone=<zone>]");
      System.exit(2);
    }
    String onlyZone = args.length == 2 ? args[1].substring("--zone=".length()) : null;
    if (onlyZone != null) {
      System.setProperty("sapwood.timeZone", onlyZone);
    }
    // emfjson-jackson writes and reads dates in the JVM's time zone; pin it so traces do not
    // depend on the machine that records them.
    java.util.TimeZone.setDefault(java.util.TimeZone.getTimeZone(System.getProperty("sapwood.timeZone", "UTC")));
    Path root = Path.of(args[0]).toAbsolutePath().normalize();
    ObjectMapper mapper = new ObjectMapper();
    DefaultPrettyPrinter printer = new DefaultPrettyPrinter();
    printer.indentArraysWith(DefaultIndenter.SYSTEM_LINEFEED_INSTANCE);
    ObjectWriter writer = mapper.writer(printer);
    Metamodels metamodels = new Metamodels(root);
    Path scenarios = root.resolve("scenarios");
    if (onlyZone != null) {
      recordScenarios(root, scenarios, mapper, writer, metamodels, onlyZone);
      return;
    }

    for (Path ecore : list(root.resolve("metamodels"), ".ecore")) {
      EPackage pkg = metamodels.load(root.relativize(ecore).toString());
      ObjectNode dump = new PackageDumper(mapper).dump(pkg, List.of());
      write(writer, Path.of(ecore.toString().replaceFirst("\\.ecore$", ".json")), dump);
      System.out.println("metamodel " + root.relativize(ecore));
    }

    write(writer, root.resolve("fixtures").resolve("Ecore.json"), EcoreFixture.asEmfJson(mapper));
    System.out.println("fixture fixtures/Ecore.json");
    for (String name : XmiFixtures.write(metamodels, list(root.resolve("metamodels"), ".ecore"))) {
      System.out.println("fixture fixtures/xmi/" + name);
    }
    try {
      for (String name : TesseraFixtures.write(metamodels)) {
        System.out.println("fixture fixtures/tessera/" + name);
      }
    } catch (IOException e) {
      throw e;
    } catch (Exception e) {
      throw new IllegalStateException("writing the Tessera stores failed", e);
    }

    java.util.Set<String> zones = recordScenarios(root, scenarios, mapper, writer, metamodels, null);
    for (String zone : zones) {
      recordInOwnJvm(root, zone);
    }
  }

  /**
   * Records the scenarios of one zone, or with {@code zone} null those that name none. Returns the
   * zones of the scenarios it left out.
   */
  private static java.util.Set<String> recordScenarios(
      Path root, Path scenarios, ObjectMapper mapper, ObjectWriter writer, Metamodels metamodels, String zone)
      throws IOException {
    java.util.Set<String> others = new java.util.TreeSet<>();
    for (Path scenarioFile : list(scenarios, ".json")) {
      JsonNode scenario = mapper.readTree(scenarioFile.toFile());
      String scenarioZone = scenario.hasNonNull("timeZone") ? scenario.get("timeZone").asText() : null;
      if (!java.util.Objects.equals(scenarioZone, zone)) {
        if (scenarioZone != null) {
          others.add(scenarioZone);
        }
        continue;
      }
      ObjectNode trace = new ScenarioRunner(mapper, metamodels).run(scenario);
      Path out = root.resolve("traces").resolve(scenarios.relativize(scenarioFile));
      write(writer, out, trace);
      System.out.println("trace " + root.relativize(out) + (zone == null ? "" : " (" + zone + ")"));
    }
    return others;
  }

  /** Runs this recorder in a new JVM, with this one's class path, for the scenarios of a zone. */
  private static void recordInOwnJvm(Path root, String zone) throws IOException {
    String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
    ProcessBuilder builder =
        new ProcessBuilder(java, "-cp", classPath(), RecordTraces.class.getName(), root.toString(), "--zone=" + zone)
            .inheritIO();
    try {
      int exit = builder.start().waitFor();
      if (exit != 0) {
        throw new IOException("recording the scenarios of " + zone + " failed with exit code " + exit);
      }
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new IOException("interrupted while recording the scenarios of " + zone, e);
    }
  }

  /** The class path this recorder runs on, from its class loader when Maven runs it in its own JVM. */
  static String classPath() {
    java.util.List<String> entries = new java.util.ArrayList<>();
    for (ClassLoader loader = RecordTraces.class.getClassLoader(); loader != null; loader = loader.getParent()) {
      if (loader instanceof java.net.URLClassLoader urls) {
        for (java.net.URL url : urls.getURLs()) {
          try {
            entries.add(Path.of(url.toURI()).toString());
          } catch (java.net.URISyntaxException e) {
            throw new IllegalStateException(e);
          }
        }
      }
    }
    String own = System.getProperty("java.class.path", "");
    if (!own.isEmpty()) {
      entries.add(own);
    }
    return String.join(java.io.File.pathSeparator, entries);
  }

  private static List<Path> list(Path dir, String suffix) throws IOException {
    if (!Files.isDirectory(dir)) {
      return List.of();
    }
    try (Stream<Path> files = Files.walk(dir)) {
      return files.filter(p -> p.toString().endsWith(suffix)).sorted().toList();
    }
  }

  private static void write(ObjectWriter writer, Path out, JsonNode node) throws IOException {
    Files.createDirectories(out.getParent());
    Files.writeString(out, writer.writeValueAsString(node) + "\n");
  }
}

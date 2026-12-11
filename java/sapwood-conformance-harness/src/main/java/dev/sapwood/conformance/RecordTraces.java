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
 */
public final class RecordTraces {

  private RecordTraces() {}

  public static void main(String[] args) throws IOException {
    if (args.length != 1) {
      System.err.println("usage: RecordTraces <conformance-dir>");
      System.exit(2);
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

    Path scenarios = root.resolve("scenarios");
    for (Path scenarioFile : list(scenarios, ".json")) {
      JsonNode scenario = mapper.readTree(scenarioFile.toFile());
      ObjectNode trace = new ScenarioRunner(mapper, metamodels).run(scenario);
      Path out = root.resolve("traces").resolve(scenarios.relativize(scenarioFile));
      write(writer, out, trace);
      System.out.println("trace " + root.relativize(out));
    }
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

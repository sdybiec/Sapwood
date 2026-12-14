package dev.sapwood.conformance;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.TimeZone;

/**
 * The live oracle: runs one scenario on Java EMF and returns its trace, the same trace {@link
 * RecordTraces} would record for it, so a new scenario gets its expected result without a
 * recording step.
 *
 * <p>Each run loads its metamodels afresh from the conformance directory, so a metamodel or
 * fixture changed since the last run is read as it is now. A scenario runs in this JVM when the
 * JVM's default time zone is the scenario's ({@code timeZone}, or UTC when it names none), and
 * otherwise in a JVM of its own started in that zone, as the recorder does, since Java EMF and
 * emfjson-jackson use the default zone for dates. It also runs in a JVM of its own when this one
 * has assertions on for Java EMF, which the recorder's does not. Runs are one at a time.
 */
public final class Oracle {

  /** A scenario the oracle cannot run: not a scenario, or one that fails on Java EMF. */
  public static final class Failure extends Exception {
    private static final long serialVersionUID = 1L;

    Failure(String message) {
      super(message);
    }
  }

  private static final boolean EMF_ASSERTS = org.eclipse.emf.ecore.impl.EObjectImpl.class.desiredAssertionStatus();

  private final Path root;
  private final ObjectMapper mapper = new ObjectMapper();

  /** An oracle for the scenarios of a conformance directory, which holds their metamodels and fixtures. */
  public Oracle(Path root) {
    this.root = root.toAbsolutePath().normalize();
  }

  /** Runs a scenario on Java EMF and returns its trace. */
  public synchronized ObjectNode run(JsonNode scenario) throws Failure {
    check(scenario);
    String zone = scenario.hasNonNull("timeZone") ? scenario.get("timeZone").asText() : null;
    TimeZone wanted = TimeZone.getTimeZone(zone == null ? "UTC" : zone);
    if (zone != null && !wanted.getID().equals(zone)) {
      throw new Failure("unknown time zone: " + zone);
    }
    TimeZone current = TimeZone.getDefault();
    boolean sameZone = zone == null ? current.hasSameRules(wanted) : current.getID().equals(zone);
    // With assertions on, Java EMF's own asserts reject what the recorder, run without them, records.
    boolean here = sameZone && !EMF_ASSERTS;
    return here ? runHere(scenario) : runInOwnJvm(scenario, wanted.getID());
  }

  private void check(JsonNode scenario) throws Failure {
    if (scenario == null || !scenario.isObject()) {
      throw new Failure("a scenario is a JSON object");
    }
    if (!scenario.path("id").isTextual() || !scenario.path("steps").isArray()) {
      throw new Failure("a scenario needs an id and steps");
    }
    JsonNode metamodel = scenario.get("metamodel");
    if (metamodel != null && !metamodel.isNull()) {
      if (!metamodel.isTextual() || !root.resolve(metamodel.asText()).normalize().startsWith(root)) {
        throw new Failure("a scenario's metamodel is a path inside the conformance directory");
      }
    }
  }

  private ObjectNode runHere(JsonNode scenario) throws Failure {
    try {
      return new ScenarioRunner(mapper, new Metamodels(root)).run(scenario);
    } catch (RuntimeException | Error e) {
      String message = e.getMessage();
      throw new Failure("the scenario failed on Java EMF: " + e.getClass().getSimpleName() + (message == null ? "" : ": " + message));
    }
  }

  private ObjectNode runInOwnJvm(JsonNode scenario, String zone) throws Failure {
    String java = Path.of(System.getProperty("java.home"), "bin", "java").toString();
    ProcessBuilder builder = new ProcessBuilder(java, "-cp", RecordTraces.classPath(), Oracle.class.getName(), root.toString(), zone);
    try {
      Process process = builder.start();
      try (var in = process.getOutputStream()) {
        mapper.writeValue(in, scenario);
      }
      // Read standard error alongside standard output, so neither pipe fills and stops the child.
      ByteArrayOutputStream errors = new ByteArrayOutputStream();
      Thread drain = new Thread(() -> copy(process.getErrorStream(), errors));
      drain.start();
      byte[] out = process.getInputStream().readAllBytes();
      int exit = process.waitFor();
      drain.join();
      if (exit != 0) {
        throw new Failure(errors.toString(StandardCharsets.UTF_8).trim());
      }
      return (ObjectNode) mapper.readTree(out);
    } catch (IOException e) {
      throw new Failure("could not run the scenario in a JVM of its own: " + e.getMessage());
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw new Failure("interrupted while running the scenario");
    }
  }

  private static void copy(InputStream from, ByteArrayOutputStream to) {
    try {
      from.transferTo(to);
    } catch (IOException e) {
      // The exit code reports the failure; the message is only lost.
    }
  }

  /**
   * Runs the scenario on standard input in the given zone and writes its trace to standard output:
   * {@code Oracle <conformance-dir> <zone>}. A failure is written to standard error, with exit code 1.
   */
  public static void main(String[] args) throws IOException {
    TimeZone.setDefault(TimeZone.getTimeZone(args[1]));
    Oracle oracle = new Oracle(Path.of(args[0]));
    try {
      ObjectNode trace = oracle.run(oracle.mapper.readTree(System.in));
      oracle.mapper.writeValue(System.out, trace);
    } catch (Failure e) {
      System.err.println(e.getMessage());
      System.exit(1);
    }
  }
}

package dev.sapwood.server;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.sapwood.conformance.Oracle;
import dev.sapwood.protocol.Workspace;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

/** The live oracle over HTTP: {@code POST /oracle} runs a scenario on Java EMF and answers with its trace. */
class OracleTest {
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final Path CONFORMANCE = Path.of("../../conformance").toAbsolutePath().normalize();
  /** The Java release the recorded traces come from. */
  private static final int RECORDED_ON = 21;
  /**
   * Scenarios whose traces depend on the Java release, besides those in named time zones, whose
   * dates depend on its zone data: Java 19 changed how {@code Double.toString} and {@code
   * Float.toString} pick digits (JDK-4511638), so {@code 8.41E21} was {@code 8.409999999999999E21}.
   */
  private static final java.util.Set<String> RELEASE_DEPENDENT = java.util.Set.of("datatypes/floats");

  private static ReferenceServer server;
  private static int httpPort;

  @BeforeAll
  static void start() throws Exception {
    server = new ReferenceServer(new InetSocketAddress("localhost", 0), new Workspace(List.of()));
    server.startAndWait();
    server.enableOracle(new Oracle(CONFORMANCE));
    httpPort = server.startHttp(new InetSocketAddress("localhost", 0));
  }

  @AfterAll
  static void stop() throws Exception {
    server.stop(1000);
  }

  private static HttpResponse<String> post(String body) throws Exception {
    HttpRequest request = HttpRequest.newBuilder(java.net.URI.create("http://localhost:" + httpPort + "/oracle"))
        .POST(HttpRequest.BodyPublishers.ofString(body))
        .build();
    return HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
  }

  private static JsonNode oracle(JsonNode scenario, int status) throws Exception {
    HttpResponse<String> response = post(MAPPER.writeValueAsString(scenario));
    assertEquals(status, response.statusCode(), response.body());
    return MAPPER.readTree(response.body());
  }

  @Test
  void everyScenarioGetsTheTraceTheRecorderWrote() throws Exception {
    List<Path> scenarios;
    try (Stream<Path> files = Files.walk(CONFORMANCE.resolve("scenarios"))) {
      scenarios = files.filter(p -> p.toString().endsWith(".json")).sorted().toList();
    }
    assertTrue(scenarios.size() > 200, "found only " + scenarios.size() + " scenarios");
    List<String> different = new ArrayList<>();
    for (Path file : scenarios) {
      JsonNode scenario = MAPPER.readTree(file.toFile());
      JsonNode reply = oracle(scenario, 200);
      assertEquals("trace", reply.path("type").asText());
      JsonNode trace = reply.get("trace");
      Path recorded = CONFORMANCE.resolve("traces").resolve(CONFORMANCE.resolve("scenarios").relativize(file));
      JsonNode want = MAPPER.readTree(recorded.toFile());
      boolean dependsOnRelease = scenario.hasNonNull("timeZone") || RELEASE_DEPENDENT.contains(scenario.get("id").asText());
      if (dependsOnRelease && Runtime.version().feature() != RECORDED_ON) {
        // Another release gives other zone offsets or digits; CI's traces job checks these on Java 21.
        assertEquals(want.get("steps").size(), trace.get("steps").size(), file.toString());
        continue;
      }
      if (!want.equals(trace)) {
        different.add(CONFORMANCE.relativize(file).toString());
      }
    }
    assertEquals(List.of(), different);
  }

  @Test
  void aScenarioNobodyRecordedGetsItsTrace() throws Exception {
    ObjectNode scenario = (ObjectNode) MAPPER.readTree("""
        {"id": "scratch/new", "metamodel": "metamodels/library.ecore", "steps": [
          {"op": "create", "class": "Writer", "as": "w"},
          {"op": "create", "class": "Book", "as": "b"},
          {"op": "set", "target": "b", "feature": "author", "value": {"ref": "w"}}
        ]}""");
    JsonNode trace = oracle(scenario, 200).get("trace");
    assertEquals("scratch/new", trace.get("scenario").asText());
    assertTrue(trace.get("oracle").asText().startsWith("Java EMF ecore "), trace.get("oracle").asText());
    JsonNode set = trace.get("steps").get(2).get("notifications");
    // Setting a book's author also adds the book to the writer's books: one ADD and one SET.
    assertEquals(2, set.size(), set.toString());
    List<String> kinds = new ArrayList<>();
    set.forEach(each -> kinds.add(each.get("eventType").asText()));
    assertEquals(List.of("ADD", "SET"), kinds.stream().sorted().toList());
  }

  @Test
  void aScenarioInAnotherZoneRunsInAJvmOfItsOwn() throws Exception {
    JsonNode scenario = MAPPER.readTree(CONFORMANCE.resolve("scenarios/datatypes/dates-pacific-apia.json").toFile());
    JsonNode trace = oracle(scenario, 200).get("trace");
    assertTrue(trace.get("oracle").asText().startsWith("Java EMF ecore "), trace.get("oracle").asText());
    assertEquals(scenario.get("steps").size(), trace.get("steps").size());
  }

  @Test
  void whatTheOracleCannotRunIsAnError() throws Exception {
    assertEquals("a scenario is a JSON object", MAPPER.readTree(post("not json").body()).get("message").asText());
    assertEquals(400, post("[]").statusCode());
    assertEquals("a scenario needs an id and steps", oracle(MAPPER.readTree("{\"id\": \"x\"}"), 400).get("message").asText());
    assertEquals("a scenario's metamodel is a path inside the conformance directory",
        oracle(MAPPER.readTree("{\"id\": \"x\", \"metamodel\": \"../../etc/x.ecore\", \"steps\": []}"), 400).get("message").asText());
    assertEquals("unknown time zone: Mars/Olympus",
        oracle(MAPPER.readTree("{\"id\": \"x\", \"timeZone\": \"Mars/Olympus\", \"steps\": []}"), 400).get("message").asText());
    String failed = oracle(MAPPER.readTree(
        "{\"id\": \"x\", \"metamodel\": \"metamodels/library.ecore\", \"steps\": [{\"op\": \"create\", \"class\": \"Nothing\", \"as\": \"n\"}]}"),
        400).get("message").asText();
    assertTrue(failed.startsWith("the scenario failed on Java EMF: "), failed);
  }

  @Test
  void theOracleIsOffUnlessTheServerIsGivenTheSuite() throws Exception {
    ReferenceServer plain = new ReferenceServer(new InetSocketAddress("localhost", 0), new Workspace(List.of()));
    plain.startAndWait();
    try {
      int port = plain.startHttp(new InetSocketAddress("localhost", 0));
      HttpRequest request = HttpRequest.newBuilder(java.net.URI.create("http://localhost:" + port + "/oracle"))
          .POST(HttpRequest.BodyPublishers.ofString("{}"))
          .build();
      HttpResponse<String> response = HttpClient.newHttpClient().send(request, HttpResponse.BodyHandlers.ofString());
      assertEquals(404, response.statusCode());
      assertTrue(response.body().contains("--conformance"), response.body());
    } finally {
      plain.stop(1000);
    }
  }
}

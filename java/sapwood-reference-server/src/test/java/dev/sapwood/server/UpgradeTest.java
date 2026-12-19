package dev.sapwood.server;

import static dev.sapwood.server.ShelfEvolution.V1;
import static dev.sapwood.server.ShelfEvolution.V1_1;
import static dev.sapwood.server.ShelfEvolution.V2;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.fail;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.sapwood.protocol.Workspace;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.util.List;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** Upgrades through Cambium: the version handshake on open, and the upgrade message. */
class UpgradeTest {
  static final ObjectMapper MAPPER = new ObjectMapper();
  static final Path MODELS = Path.of("../../conformance/metamodels/evolution");
  static final String URI_ = "shelf.json";
  static final String OLD_DOCUMENT =
      "{\"eClass\":\"" + V1 + "#//Shelf\",\"@id\":\"s1\",\"name\":\"Fiction\","
          + "\"items\":[{\"@id\":\"i1\",\"title\":\"Emma\"},{\"@id\":\"i2\",\"title\":\"Persuasion\"}]}";

  ReferenceServer server;
  Workspace workspace;
  int port;

  @BeforeEach
  void start() throws Exception {
    workspace = new Workspace(List.of(), List.of(new ShelfEvolution().apply(MODELS)));
    workspace.load(URI_, OLD_DOCUMENT.getBytes(StandardCharsets.UTF_8));
    server = new ReferenceServer(new InetSocketAddress("localhost", 0), workspace);
    port = server.startAndWait();
  }

  @AfterEach
  void stop() throws Exception {
    server.stop(1000);
  }

  final class Client implements WebSocket.Listener {
    final BlockingQueue<JsonNode> received = new LinkedBlockingQueue<>();
    final StringBuilder partial = new StringBuilder();
    volatile String closed;

    @Override
    public java.util.concurrent.CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
      closed = "closed with " + statusCode + " " + reason;
      return null;
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
      closed = "failed: " + error;
    }
    final WebSocket socket =
        HttpClient.newHttpClient().newWebSocketBuilder().buildAsync(java.net.URI.create("ws://localhost:" + port + "/"), this).join();

    @Override
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
      partial.append(data);
      if (last) {
        try {
          received.add(MAPPER.readTree(partial.toString()));
        } catch (IOException e) {
          throw new IllegalStateException(e);
        }
        partial.setLength(0);
      }
      webSocket.request(1);
      return null;
    }

    JsonNode ask(ObjectNode message) throws Exception {
      socket.sendText(MAPPER.writeValueAsString(message), true).join();
      return next();
    }

    JsonNode next() throws InterruptedException {
      JsonNode message = received.poll(10, TimeUnit.SECONDS);
      if (message == null) {
        fail("no message from the server on port " + port + " (hex " + Integer.toHexString(port).toUpperCase() + ")" + (closed == null ? "" : " (the socket " + closed + ")") + "\n" + Diagnostics.connections(server) + Diagnostics.threadDump());
      }
      return message;
    }

    void assertNothingMore() throws InterruptedException {
      assertNull(received.poll(300, TimeUnit.MILLISECONDS));
    }
  }

  static ObjectNode open(String nsURI) {
    return MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("protocol", ReferenceServer.PROTOCOL_VERSION).put("nsURI", nsURI);
  }

  static ObjectNode upgrade() {
    return MAPPER.createObjectNode().put("type", "upgrade").put("uri", URI_);
  }

  /** The first item of an upgraded Shelf document. */
  static JsonNode firstItem(JsonNode document) {
    return document.get("items").get(0);
  }

  @Test
  void openWithTheDocumentsVersionGivesASnapshot() throws Exception {
    JsonNode reply = new Client().ask(open(V1));
    assertEquals("snapshot", reply.get("type").asText(), reply.toString());
  }

  @Test
  void openChecksTheMetamodelHash() throws Exception {
    String hash = dev.sapwood.protocol.MetamodelHash.of(workspace.resourceSet().getPackageRegistry().getEPackage(V1));
    assertEquals(hash, workspace.hash(V1).orElseThrow());
    Client client = new Client();
    JsonNode right = client.ask(open(V1).put("hash", hash));
    assertEquals("snapshot", right.get("type").asText(), right.toString());

    Client other = new Client();
    JsonNode wrong = other.ask(open(V1).put("hash", "sha256:00"));
    assertEquals("error", wrong.get("type").asText(), wrong.toString());
    assertTrue(wrong.get("message").asText().contains("metamodel hash mismatch"), wrong.toString());
    assertEquals(URI_, wrong.get("uri").asText());

    JsonNode bare = other.ask(MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("protocol", ReferenceServer.PROTOCOL_VERSION).put("hash", hash));
    assertTrue(bare.get("message").asText().contains("needs its nsURI"), bare.toString());
  }

  @Test
  void anUpgradedDocumentIsStoredAtItsNewVersion(@org.junit.jupiter.api.io.TempDir Path dir) throws Exception {
    Workspace stored = new Workspace(List.of(), List.of(new ShelfEvolution().apply(MODELS)));
    stored.setStore(dir);
    stored.load(URI_, OLD_DOCUMENT.getBytes(StandardCharsets.UTF_8));
    stored.upgrade(URI_, V2);

    // A workspace started afresh on the same store has the upgraded document, IDs and all.
    Workspace again = new Workspace(List.of(), List.of(new ShelfEvolution().apply(MODELS)));
    again.setStore(dir);
    assertEquals(1, again.version(URI_));
    assertEquals(V2, again.nsURI(URI_).orElseThrow());
    assertEquals(stored.snapshot(URI_), again.snapshot(URI_));
  }

  @Test
  void openWithANewerVersionAsksForAnUpgradeThenTheUpgradeKeepsIds() throws Exception {
    Client client = new Client();
    JsonNode required = client.ask(open(V2));
    assertEquals("error", required.get("type").asText(), required.toString());
    assertTrue(required.get("message").asText().contains("send upgrade"), required.toString());

    JsonNode upgraded = client.ask(upgrade());
    assertEquals("upgraded", upgraded.get("type").asText(), upgraded.toString());
    assertEquals(V2, upgraded.get("nsURI").asText());
    assertEquals(1, upgraded.get("version").asInt());
    JsonNode document = upgraded.get("document");
    assertEquals(V2 + "#//Shelf", document.get("eClass").asText());
    assertEquals("s1", document.get("@id").asText());
    assertEquals("Fiction", document.get("name").asText());
    assertEquals("i1", firstItem(document).get("@id").asText());
    assertEquals("Emma", firstItem(document).get("label").asText());
    assertNull(firstItem(document).get("title"));
    JsonNode steps = upgraded.get("report").get("steps");
    assertEquals(2, steps.size());
    assertEquals(V1, steps.get(0).get("from").asText());
    assertEquals(V1_1, steps.get(0).get("to").asText());
    assertEquals(V2, steps.get(1).get("to").asText());
    assertEquals(0, upgraded.get("report").get("problems").size());

    // Now the client is subscribed at the new version, and the server keeps the upgraded document.
    assertEquals(upgraded.get("document"), server.workspace().snapshot(URI_));
    JsonNode snapshot = new Client().ask(open(V2));
    assertEquals("snapshot", snapshot.get("type").asText());
    assertEquals(1, snapshot.get("version").asInt());
  }

  @Test
  void anOlderClientIsToldToUpgradeAndOpenClientsHearOfAnUpgrade() throws Exception {
    Client old = new Client();
    assertEquals("snapshot", old.ask(open(V1)).get("type").asText());
    Client upgrader = new Client();
    assertEquals("upgraded", upgrader.ask(upgrade()).get("type").asText());

    JsonNode required = old.next();
    assertEquals("upgrade-required", required.get("type").asText(), required.toString());
    assertEquals(V2, required.get("nsURI").asText());
    assertEquals(URI_, required.get("uri").asText());

    // A client still at 1.0.0 that opens now is told the document's newer version.
    JsonNode again = new Client().ask(open(V1));
    assertEquals("upgrade-required", again.get("type").asText());
    assertEquals(V2, again.get("nsURI").asText());

    // The old client is no longer subscribed, so a change it sends is refused.
    ObjectNode change = MAPPER.createObjectNode().put("type", "change").put("uri", URI_).put("transaction", "t1").put("base", 0);
    change.putObject("change");
    JsonNode reject = old.ask(change);
    assertEquals("reject", reject.get("type").asText(), reject.toString());
    assertEquals("permission", reject.get("reason").asText());
  }

  @Test
  void upgradesADocumentTheClientSendsWithoutKeepingIt() throws Exception {
    ObjectNode message = upgrade().put("target", V1_1);
    message.set("document", MAPPER.readTree(OLD_DOCUMENT.replace("Emma", "Sense")));
    JsonNode upgraded = new Client().ask(message);
    assertEquals("upgraded", upgraded.get("type").asText(), upgraded.toString());
    assertEquals(V1_1, upgraded.get("nsURI").asText());
    assertNull(upgraded.get("version"));
    assertEquals("Sense", firstItem(upgraded.get("document")).get("title").asText());
    assertEquals("i1", firstItem(upgraded.get("document")).get("@id").asText());
    assertEquals(1, upgraded.get("report").get("steps").size());
    // The held document is untouched.
    assertEquals(0, server.workspace().version(URI_));
    assertEquals(V1 + "#//Shelf", server.workspace().snapshot(URI_).get("eClass").asText());
  }

  @Test
  void upgradeErrors() throws Exception {
    Client client = new Client();
    assertEquals("error", client.ask(upgrade().put("target", "http://sapwood.dev/Shelf/9.0.0")).get("type").asText());
    assertEquals("error", client.ask(upgrade().put("target", V1)).get("type").asText());
    assertEquals("upgraded", client.ask(upgrade()).get("type").asText());
    JsonNode again = client.ask(upgrade());
    assertEquals("error", again.get("type").asText());
    assertTrue(again.get("message").asText().contains("not older"), again.toString());
    client.assertNothingMore();
  }
}

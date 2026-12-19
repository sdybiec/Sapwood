package dev.sapwood.server;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.fail;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.sapwood.protocol.ChangeFormat;
import dev.sapwood.protocol.Workspace;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.file.Path;
import java.util.IdentityHashMap;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.eclipse.emf.common.util.EList;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EClass;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.change.ChangeDescription;
import org.eclipse.emf.ecore.change.util.ChangeRecorder;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceImpl;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emfcloud.jackson.resource.JsonUuidResource;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** End-to-end runs of the reference server with Java EMF clients over a real WebSocket. */
class ReferenceServerTest {
  private static final String URI_ = "lib.json";
  private static final ObjectMapper MAPPER = new ObjectMapper();
  private static final List<EPackage> PACKAGES =
      ReferenceServer.metamodels(List.of(Path.of("../../conformance/metamodels/library.ecore")));
  private static final EPackage LIBRARY = PACKAGES.get(0);

  private ReferenceServer server;
  private int port;

  @BeforeEach
  void start() throws Exception {
    server = new ReferenceServer(new InetSocketAddress("localhost", 0), new Workspace(PACKAGES));
    port = server.startAndWait();
  }

  @AfterEach
  void stop() throws Exception {
    server.stop(1000);
  }

  /** A client that keeps its own copy of the resource, made with Java EMF. */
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
    final WebSocket socket;
    final ResourceSet resourceSet = new ResourceSetImpl();
    JsonUuidResource resource;
    int version;

    Client() {
      for (EPackage pkg : PACKAGES) {
        resourceSet.getPackageRegistry().put(pkg.getNsURI(), pkg);
      }
      Resource metamodel = new ResourceImpl(URI.createURI(LIBRARY.getNsURI()));
      resourceSet.getResources().add(metamodel);
      // The packages stay in the server's resource set; a copy is enough for emfjson to name classes.
      metamodel.getContents().add(EcoreUtil.copy(LIBRARY));
      resourceSet.getPackageRegistry().put(LIBRARY.getNsURI(), metamodel.getContents().get(0));
      socket = HttpClient.newHttpClient().newWebSocketBuilder()
          .buildAsync(java.net.URI.create("ws://localhost:" + port + "/"), this).join();
    }

    EPackage library() {
      return (EPackage) resourceSet.getPackageRegistry().getEPackage(LIBRARY.getNsURI());
    }

    EObject create(String className) {
      EClass eClass = (EClass) library().getEClassifier(className);
      return EcoreUtil.create(eClass);
    }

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

    void send(ObjectNode message) throws IOException {
      socket.sendText(MAPPER.writeValueAsString(message), true).join();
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

    JsonNode open(Integer known) throws Exception {
      ObjectNode open = MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("protocol", ReferenceServer.PROTOCOL_VERSION).put("nsURI", LIBRARY.getNsURI());
      if (known != null) {
        open.put("version", known);
      }
      send(open);
      JsonNode reply = next();
      if (reply.path("type").asText().equals("snapshot")) {
        if (resource != null) {
          resourceSet.getResources().remove(resource);
        }
        resource = new JsonUuidResource(URI.createURI(URI_), ChangeFormat.idMapper());
        resourceSet.getResources().add(resource);
        resource.load(new ByteArrayInputStream(MAPPER.writeValueAsBytes(reply.get("document"))), null);
        version = reply.get("version").asInt();
      }
      return reply;
    }

    /** Makes a change locally and returns it in the change format, as a change from the current version. */
    JsonNode edit(Consumer<EList<EObject>> body) {
      ChangeRecorder recorder = new ChangeRecorder(resource);
      body.accept(resource.getContents());
      ChangeDescription description = recorder.endRecording();
      recorder.dispose();
      Map<EObject, String> ids = ids();
      description.applyAndReverse();
      byte[] document = ChangeFormat.write(description, Workspace.changeURI(URI_), resourceSet, ids::get);
      description.applyAndReverse();
      ids.forEach((object, id) -> {
        if (object.eResource() == resource) {
          resource.setID(object, id);
        }
      });
      try {
        return MAPPER.readTree(document);
      } catch (IOException e) {
        throw new IllegalStateException(e);
      }
    }

    JsonNode change(String transaction, int base, JsonNode change) throws Exception {
      send(MAPPER.createObjectNode().put("type", "change").put("uri", URI_).put("transaction", transaction)
          .put("base", base).set("change", change));
      return next();
    }

    /** Applies a change from the server to the local copy. */
    void apply(JsonNode change) throws Exception {
      ChangeFormat.Read read = ChangeFormat.readWithIds(MAPPER.writeValueAsBytes(change), Workspace.changeURI(URI_), resourceSet);
      read.change().apply();
      read.ids().forEach((object, id) -> {
        if (object.eResource() == resource) {
          resource.setID(object, id);
        }
      });
    }

    JsonNode document() throws IOException {
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      resource.save(out, null);
      return MAPPER.readTree(out.toByteArray());
    }

    Map<EObject, String> ids() {
      Map<EObject, String> ids = new IdentityHashMap<>();
      for (Iterator<EObject> all = resource.getAllContents(); all.hasNext(); ) {
        EObject object = all.next();
        ids.put(object, resource.getID(object));
      }
      return ids;
    }

    EObject library0() {
      return resource.getContents().get(0);
    }

    Object get(EObject object, String feature) {
      return object.eGet(object.eClass().getEStructuralFeature(feature));
    }

    void set(EObject object, String feature, Object value) {
      object.eSet(object.eClass().getEStructuralFeature(feature), value);
    }

    @SuppressWarnings("unchecked")
    EList<EObject> list(EObject object, String feature) {
      return (EList<EObject>) get(object, feature);
    }
  }

  /** Creates a library with one shelf through client {@code a}, which is at version 1 afterwards. */
  private void createLibrary(Client a) throws Exception {
    JsonNode change = a.edit(contents -> {
      EObject library = a.create("Library");
      a.set(library, "name", "City");
      EObject shelf = a.create("Shelf");
      a.set(shelf, "label", "Fiction");
      a.list(library, "shelves").add(shelf);
      contents.add(library);
    });
    JsonNode ack = a.change("t1", 0, change);
    assertEquals("ack", ack.get("type").asText(), ack.toString());
    assertEquals(1, ack.get("version").asInt());
    a.version = 1;
  }

  @Test
  void sendsAFrameWhoseRequestToWriteWasLost() throws Exception {
    // The state Java-WebSocket 1.6.0's race leaves (ADR 0065): a frame waits in a connection's
    // outgoing queue while its selection key waits only to read. The server's watchdog sends it.
    Client a = new Client();
    a.open(null);
    org.java_websocket.WebSocketImpl connection = (org.java_websocket.WebSocketImpl) server.getConnections().iterator().next();
    java.nio.ByteBuffer frame = connection.getDraft().createBinaryFrame(
        connection.getDraft().createFrames("{\"type\":\"lost\"}", false).get(0));
    connection.getSelectionKey().interestOps(java.nio.channels.SelectionKey.OP_READ);
    connection.outQueue.add(frame);
    assertEquals("lost", a.next().get("type").asText());
  }

  @Test
  void openSendsASnapshot() throws Exception {
    Client a = new Client();
    JsonNode snapshot = a.open(null);
    assertEquals("snapshot", snapshot.get("type").asText());
    assertEquals(0, snapshot.get("version").asInt());
    assertEquals(URI_, snapshot.get("uri").asText());
  }

  @Test
  void changeIsAcknowledgedAndSentToOtherSubscribers() throws Exception {
    Client a = new Client();
    Client b = new Client();
    a.open(null);
    b.open(null);
    createLibrary(a);

    JsonNode remote = b.next();
    assertEquals("remote", remote.get("type").asText());
    assertEquals(1, remote.get("version").asInt());
    assertEquals("client-1", remote.get("author").asText());
    a.assertNothingMore();

    // The server and both clients hold the same model, with the same IDs.
    b.apply(remote.get("change"));
    JsonNode expected = server.workspace().snapshot(URI_);
    assertEquals(expected, a.document());
    assertEquals(expected, b.document());
    assertEquals("City", b.get(b.library0(), "name"));
    assertEquals(1, b.list(b.library0(), "shelves").size());
  }

  @Test
  void staleChangeToOtherFeaturesIsApplied() throws Exception {
    Client a = new Client();
    Client b = new Client();
    a.open(null);
    b.open(null);
    createLibrary(a);
    b.apply(b.next().get("change"));

    JsonNode rename = a.edit(contents -> a.set(a.library0(), "name", "Town"));
    assertEquals("ack", a.change("t2", 1, rename).get("type").asText());
    b.next(); // remote, not applied: b's next change is made against version 1

    EObject shelf = b.list(b.library0(), "shelves").get(0);
    JsonNode relabel = b.edit(contents -> b.set(shelf, "label", "Novels"));
    JsonNode ack = b.change("t3", 1, relabel);
    assertEquals("ack", ack.get("type").asText(), ack.toString());
    assertEquals(3, ack.get("version").asInt());

    EObject library = server.workspace().resource(URI_).getContents().get(0);
    assertEquals("Town", library.eGet(library.eClass().getEStructuralFeature("name")));
    EObject serverShelf = (EObject) ((EList<?>) library.eGet(library.eClass().getEStructuralFeature("shelves"))).get(0);
    assertEquals("Novels", serverShelf.eGet(serverShelf.eClass().getEStructuralFeature("label")));
  }

  @Test
  void staleChangeToAChangedFeatureIsRejected() throws Exception {
    Client a = new Client();
    Client b = new Client();
    a.open(null);
    b.open(null);
    createLibrary(a);
    b.apply(b.next().get("change"));
    String libraryId = b.resource.getID(b.library0());

    assertEquals("ack", a.change("t2", 1, a.edit(contents -> a.set(a.library0(), "name", "Town"))).get("type").asText());
    b.next();

    JsonNode reject = b.change("t3", 1, b.edit(contents -> b.set(b.library0(), "name", "Village")));
    assertEquals("reject", reject.get("type").asText());
    assertEquals("t3", reject.get("transaction").asText());
    assertEquals("conflict", reject.get("reason").asText());
    assertTrue(reject.get("diagnostics").get(0).asText().endsWith(libraryId + "/name"), reject.toString());
    assertEquals(2, server.workspace().version(URI_));
    a.assertNothingMore();
  }

  @Test
  void reopenSendsTheChangesSinceTheKnownVersion() throws Exception {
    Client a = new Client();
    a.open(null);
    createLibrary(a);
    assertEquals("ack", a.change("t2", 1, a.edit(contents -> a.set(a.library0(), "name", "Town"))).get("type").asText());

    Client b = new Client();
    JsonNode delta = b.open(1);
    assertEquals("delta", delta.get("type").asText());
    assertEquals(2, delta.get("version").asInt());
    assertEquals(1, delta.get("changes").size());
    assertEquals(2, delta.get("changes").get(0).get("version").asInt());
    // Each change carries the transaction ID its client gave it, so a client that lost its
    // connection finds its own (ADR 0045).
    assertEquals("t2", delta.get("changes").get(0).get("transaction").asText());

    assertEquals("snapshot", b.open(7).get("type").asText());
  }

  @Test
  void closedResourceGetsNoMoreChanges() throws Exception {
    Client a = new Client();
    Client b = new Client();
    a.open(null);
    b.open(null);
    a.send(MAPPER.createObjectNode().put("type", "close").put("uri", URI_));
    // close has no answer; a's own rejected change, on the same connection, shows the server has
    // processed it before b changes (messages from different clients are not ordered).
    JsonNode reply = a.change("t2", 0, MAPPER.createObjectNode());
    assertEquals("reject", reply.get("type").asText());
    assertEquals("permission", reply.get("reason").asText());

    reply = b.change("t1", 0, b.edit(contents -> contents.add(b.create("Library"))));
    assertEquals("ack", reply.get("type").asText());
    a.assertNothingMore();
  }

  @Test
  void unreadableChangeIsRejected() throws Exception {
    Client a = new Client();
    a.open(null);
    ObjectNode notAChange = MAPPER.createObjectNode().put("eClass", LIBRARY.getNsURI() + "#//Library");
    JsonNode reply = a.change("t1", 0, notAChange);
    assertEquals("reject", reply.get("type").asText());
    assertEquals("validation", reply.get("reason").asText());
    assertEquals(0, server.workspace().version(URI_));
  }

  @Test
  void openNeedsAProtocolVersionTheServerSpeaks() throws Exception {
    Client a = new Client();
    a.send(MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("nsURI", LIBRARY.getNsURI()));
    JsonNode missing = a.next();
    assertEquals("error", missing.get("type").asText());
    assertEquals(URI_, missing.get("uri").asText());
    assertTrue(missing.get("message").asText().contains("needs its protocol version"), missing.toString());
    for (String unsupported : new String[] {"0.2.0", "1.0.0", "0.1", "x"}) {
      a.send(MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("protocol", unsupported).put("nsURI", LIBRARY.getNsURI()));
      JsonNode reply = a.next();
      assertEquals("error", reply.get("type").asText(), unsupported);
      assertTrue(reply.get("message").asText().contains("unsupported protocol version " + unsupported), reply.toString());
    }
    // A later patch of the same 0.x minor is served.
    a.send(MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("protocol", "0.1.7").put("nsURI", LIBRARY.getNsURI()));
    assertEquals("snapshot", a.next().get("type").asText());
  }

  @Test
  void unknownMessageIsAnError() throws Exception {
    Client a = new Client();
    a.send(MAPPER.createObjectNode().put("type", "subscribe").put("uri", URI_));
    JsonNode reply = a.next();
    assertEquals("error", reply.get("type").asText());

    a.send(MAPPER.createObjectNode().put("type", "open").put("uri", URI_).put("protocol", ReferenceServer.PROTOCOL_VERSION).put("nsURI", "urn:unknown"));
    assertEquals("error", a.next().get("type").asText());
  }

  // The HTTP fallback.

  private JsonNode http(String method, String path, JsonNode body, int status) throws Exception {
    int httpPort = httpPort();
    java.net.http.HttpRequest.Builder request =
        java.net.http.HttpRequest.newBuilder(java.net.URI.create("http://localhost:" + httpPort + path));
    request = body == null
        ? request.method(method, java.net.http.HttpRequest.BodyPublishers.noBody())
        : request.method(method, java.net.http.HttpRequest.BodyPublishers.ofString(MAPPER.writeValueAsString(body)));
    java.net.http.HttpResponse<String> response =
        HttpClient.newHttpClient().send(request.build(), java.net.http.HttpResponse.BodyHandlers.ofString());
    assertEquals(status, response.statusCode(), response.body());
    assertEquals("application/json", response.headers().firstValue("Content-Type").orElse(null));
    return MAPPER.readTree(response.body());
  }

  private Integer httpPort;

  private int httpPort() throws Exception {
    if (httpPort == null) {
      httpPort = server.startHttp(new InetSocketAddress("localhost", 0));
    }
    return httpPort;
  }

  @Test
  void httpLoadsAndSavesAndWebSocketClientsHearOfIt() throws Exception {
    Client a = new Client();
    a.open(null);
    createLibrary(a);

    JsonNode snapshot = http("GET", "/resource?uri=" + URI_, null, 200);
    assertEquals("snapshot", snapshot.get("type").asText());
    assertEquals(1, snapshot.get("version").asInt());
    assertEquals(server.workspace().snapshot(URI_), snapshot.get("document"));

    // A change saved over HTTP: made by a second Java EMF client that loaded the snapshot.
    Client b = new Client();
    b.open(null);
    JsonNode rename = b.edit(contents -> b.set(b.library0(), "name", "Town"));
    ObjectNode change = MAPPER.createObjectNode().put("type", "change").put("uri", URI_)
        .put("transaction", "h1").put("base", 1);
    change.set("change", rename);
    JsonNode ack = http("POST", "/change", change, 200);
    assertEquals("ack", ack.get("type").asText(), ack.toString());
    assertEquals("h1", ack.get("transaction").asText());
    assertEquals(2, ack.get("version").asInt());

    for (Client client : List.of(a, b)) {
      JsonNode remote = client.next();
      assertEquals("remote", remote.get("type").asText());
      assertEquals("http", remote.get("author").asText());
      client.apply(remote.get("change"));
      assertEquals(server.workspace().snapshot(URI_), client.document());
    }

    JsonNode delta = http("GET", "/resource?uri=" + URI_ + "&version=1", null, 200);
    assertEquals("delta", delta.get("type").asText());
    assertEquals(1, delta.get("changes").size());
    assertEquals(2, delta.get("changes").get(0).get("version").asInt());
  }

  @Test
  void httpStaleChangeIsRejected() throws Exception {
    Client a = new Client();
    a.open(null);
    createLibrary(a);
    String id = a.resource.getID(a.library0());
    JsonNode first = a.edit(contents -> a.set(a.library0(), "name", "Town"));
    assertEquals("ack", a.change("t2", 1, first).get("type").asText());

    Client c = new Client();
    c.open(null);
    // c is at version 2; a change made against version 1 to the same feature conflicts.
    JsonNode second = c.edit(contents -> c.set(c.resource.getEObject(id), "name", "Village"));
    ObjectNode change = MAPPER.createObjectNode().put("type", "change").put("uri", URI_)
        .put("transaction", "h2").put("base", 1);
    change.set("change", second);
    JsonNode reject = http("POST", "/change", change, 200);
    assertEquals("reject", reject.get("type").asText(), reject.toString());
    assertEquals("conflict", reject.get("reason").asText());
    assertEquals("h2", reject.get("transaction").asText());
  }

  @Test
  void httpErrors() throws Exception {
    assertEquals("error", http("GET", "/resource", null, 400).get("type").asText());
    assertEquals("error", http("GET", "/resource?uri=x&nsURI=http://nowhere", null, 400).get("type").asText());
    assertEquals("error", http("POST", "/change", MAPPER.createObjectNode().put("uri", URI_), 400).get("type").asText());
    assertEquals("error", http("DELETE", "/resource?uri=x", null, 404).get("type").asText());
    assertEquals("error", http("GET", "/elsewhere", null, 404).get("type").asText());
  }
}

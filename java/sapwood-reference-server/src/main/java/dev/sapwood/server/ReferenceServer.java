package dev.sapwood.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.sapwood.protocol.Workspace;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import org.eclipse.emf.common.util.URI;
import org.eclipse.emf.ecore.EObject;
import org.eclipse.emf.ecore.EPackage;
import org.eclipse.emf.ecore.resource.Resource;
import org.eclipse.emf.ecore.resource.ResourceSet;
import org.eclipse.emf.ecore.resource.impl.ResourceSetImpl;
import org.eclipse.emf.ecore.util.EcoreUtil;
import org.eclipse.emf.ecore.xmi.impl.EcoreResourceFactoryImpl;
import org.java_websocket.WebSocket;
import org.java_websocket.handshake.ClientHandshake;
import org.java_websocket.server.WebSocketServer;

/**
 * The Sapwood Protocol's reference server: one {@link Workspace} on Java EMF, served over a
 * WebSocket that carries one JSON message per frame. It is test infrastructure, started by test
 * runners, kept small and not hardened.
 *
 * <p>Messages handled: {@code open}, {@code change} and {@code close}. Messages sent: {@code
 * snapshot}, {@code delta}, {@code ack}, {@code reject}, {@code remote}, and {@code error} for a
 * message the server cannot handle.
 */
public final class ReferenceServer extends WebSocketServer {
  private final ObjectMapper mapper = new ObjectMapper();
  private final Workspace workspace;
  private final Map<WebSocket, Set<String>> subscriptions = new HashMap<>();
  private final Map<WebSocket, String> clients = new HashMap<>();
  private final AtomicInteger nextClient = new AtomicInteger(1);
  private final CountDownLatch started = new CountDownLatch(1);
  private volatile Exception failure;

  public ReferenceServer(InetSocketAddress address, Workspace workspace) {
    super(address);
    this.workspace = workspace;
    setReuseAddr(true);
  }

  public Workspace workspace() {
    return workspace;
  }

  /** Starts the server and waits until it listens; returns the port it listens on. */
  public int startAndWait() throws InterruptedException {
    start();
    if (!started.await(10, TimeUnit.SECONDS)) {
      throw new IllegalStateException("the server did not start");
    }
    if (failure != null) {
      throw new IllegalStateException("the server did not start", failure);
    }
    return getPort();
  }

  @Override
  public void onStart() {
    started.countDown();
  }

  @Override
  public synchronized void onOpen(WebSocket connection, ClientHandshake handshake) {
    subscriptions.put(connection, new LinkedHashSet<>());
    clients.put(connection, "client-" + nextClient.getAndIncrement());
  }

  @Override
  public synchronized void onClose(WebSocket connection, int code, String reason, boolean remote) {
    subscriptions.remove(connection);
    clients.remove(connection);
  }

  @Override
  public void onError(WebSocket connection, Exception error) {
    if (connection == null) {
      failure = error;
      started.countDown();
    }
  }

  @Override
  public synchronized void onMessage(WebSocket connection, String text) {
    JsonNode message;
    try {
      message = mapper.readTree(text);
    } catch (IOException e) {
      send(connection, error("not a JSON message: " + e.getMessage()));
      return;
    }
    String type = message.path("type").asText("");
    String uri = message.path("uri").asText(null);
    if (!type.isEmpty() && uri == null) {
      send(connection, error("a " + type + " message needs a uri"));
      return;
    }
    switch (type) {
      case "open" -> open(connection, uri, message);
      case "change" -> change(connection, uri, message);
      case "close" -> subscriptions.getOrDefault(connection, Set.of()).remove(uri);
      default -> send(connection, error("unknown message type: " + (type.isEmpty() ? "none" : type)));
    }
  }

  private void open(WebSocket connection, String uri, JsonNode message) {
    String nsURI = message.path("nsURI").asText(null);
    if (nsURI != null && workspace.resourceSet().getPackageRegistry().getEPackage(nsURI) == null) {
      send(connection, error("unknown metamodel: " + nsURI));
      return;
    }
    subscriptions.get(connection).add(uri);
    JsonNode known = message.get("version");
    Optional<List<Workspace.Entry>> changes =
        known != null && known.canConvertToInt() ? workspace.changesSince(uri, known.asInt()) : Optional.empty();
    ObjectNode reply = mapper.createObjectNode();
    if (changes.isPresent()) {
      reply.put("type", "delta").put("uri", uri).put("version", workspace.version(uri));
      ArrayNode list = reply.putArray("changes");
      for (Workspace.Entry entry : changes.get()) {
        list.addObject().put("version", entry.version()).set("change", entry.change());
      }
    } else {
      reply.put("type", "snapshot").put("uri", uri).put("version", workspace.version(uri));
      reply.set("document", workspace.snapshot(uri));
    }
    send(connection, reply);
  }

  private void change(WebSocket connection, String uri, JsonNode message) {
    String transaction = message.path("transaction").asText(null);
    JsonNode base = message.get("base");
    JsonNode change = message.get("change");
    if (transaction == null || base == null || !base.canConvertToInt() || change == null || !change.isObject()) {
      send(connection, error("a change message needs a transaction, a base version and a change"));
      return;
    }
    if (!subscriptions.get(connection).contains(uri)) {
      send(connection, reject(uri, transaction, "permission", List.of("the resource is not open: " + uri)));
      return;
    }
    Workspace.Outcome outcome = workspace.change(uri, base.asInt(), change);
    if (outcome instanceof Workspace.Rejected rejected) {
      send(connection, reject(uri, transaction, rejected.reason(), rejected.diagnostics()));
      return;
    }
    Workspace.Applied applied = (Workspace.Applied) outcome;
    ObjectNode ack = mapper.createObjectNode();
    ack.put("type", "ack").put("uri", uri).put("transaction", transaction).put("version", applied.version());
    send(connection, ack);
    ObjectNode remote = mapper.createObjectNode();
    remote.put("type", "remote").put("uri", uri).put("version", applied.version());
    remote.set("change", applied.change());
    remote.put("author", clients.get(connection));
    subscriptions.forEach(
        (other, uris) -> {
          if (other != connection && uris.contains(uri)) {
            send(other, remote);
          }
        });
  }

  private ObjectNode reject(String uri, String transaction, String reason, List<String> diagnostics) {
    ObjectNode reject = mapper.createObjectNode();
    reject.put("type", "reject").put("uri", uri).put("transaction", transaction).put("reason", reason);
    ArrayNode list = reject.putArray("diagnostics");
    diagnostics.forEach(list::add);
    return reject;
  }

  private ObjectNode error(String text) {
    ObjectNode error = mapper.createObjectNode();
    error.put("type", "error").put("message", text);
    return error;
  }

  private void send(WebSocket connection, JsonNode message) {
    if (connection.isOpen()) {
      try {
        connection.send(mapper.writeValueAsString(message));
      } catch (IOException e) {
        throw new UncheckedIOException(e);
      }
    }
  }

  /**
   * Reads the packages of the given {@code .ecore} files, with the files they refer to. Each file's
   * resource is then named by its package's namespace URI, as {@link Workspace} needs.
   */
  public static List<EPackage> metamodels(Collection<Path> files) {
    ResourceSet resourceSet = new ResourceSetImpl();
    resourceSet.getResourceFactoryRegistry().getExtensionToFactoryMap().put("ecore", new EcoreResourceFactoryImpl());
    List<EPackage> packages = new ArrayList<>();
    for (Path file : files) {
      Resource resource = resourceSet.getResource(URI.createFileURI(file.toAbsolutePath().toString()), true);
      for (EObject root : resource.getContents()) {
        if (root instanceof EPackage pkg) {
          collect(pkg, packages);
        }
      }
    }
    EcoreUtil.resolveAll(resourceSet);
    for (Resource resource : resourceSet.getResources()) {
      if (!resource.getContents().isEmpty() && resource.getContents().get(0) instanceof EPackage pkg) {
        resource.setURI(URI.createURI(pkg.getNsURI()));
      }
    }
    return packages;
  }

  private static void collect(EPackage pkg, List<EPackage> packages) {
    packages.add(pkg);
    pkg.getESubpackages().forEach(sub -> collect(sub, packages));
  }

  /**
   * Runs a server: {@code [--port n] [--document uri file.json] metamodel.ecore...}. The default
   * port is 8080; port 0 picks a free one, which is printed.
   */
  public static void main(String[] args) throws Exception {
    int port = 8080;
    List<Path> metamodels = new ArrayList<>();
    Map<String, Path> documents = new HashMap<>();
    for (int i = 0; i < args.length; i++) {
      switch (args[i]) {
        case "--port" -> port = Integer.parseInt(args[++i]);
        case "--document" -> {
          String uri = args[++i];
          documents.put(uri, Path.of(args[++i]));
        }
        default -> metamodels.add(Path.of(args[i]));
      }
    }
    Workspace workspace = new Workspace(metamodels(metamodels));
    for (Map.Entry<String, Path> document : documents.entrySet()) {
      workspace.load(document.getKey(), Files.readAllBytes(document.getValue()));
    }
    ReferenceServer server = new ReferenceServer(new InetSocketAddress("localhost", port), workspace);
    System.out.println("Sapwood reference server listening on port " + server.startAndWait());
  }
}

package dev.sapwood.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.sapwood.protocol.Evolution;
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
 *
 * <p>The HTTP fallback, for load and save where a WebSocket cannot be used, serves the same
 * messages on its own port ({@link #startHttp}): {@code GET /resource?uri=…[&version=n][&nsURI=…][&protocol=…]}
 * answers as {@code open} does, without subscribing, checking the protocol version only when it is given, and {@code POST /change} takes a {@code change}
 * message and answers with its {@code ack} or {@code reject}. A change made over HTTP is sent to
 * the WebSocket clients that have the resource open, as a {@code remote} by {@code http}.
 */
public final class ReferenceServer extends WebSocketServer {
  private final ObjectMapper mapper = new ObjectMapper();
  private final Workspace workspace;
  /** With {@code -Dsapwood.trace=true}, the server prints every connection and message to stderr. */
  private static final boolean TRACE = Boolean.getBoolean("sapwood.trace");

  private final Map<WebSocket, Set<String>> subscriptions = new HashMap<>();
  private final Map<WebSocket, String> clients = new HashMap<>();
  private final AtomicInteger nextClient = new AtomicInteger(1);
  private final CountDownLatch started = new CountDownLatch(1);
  private volatile Exception failure;
  private com.sun.net.httpserver.HttpServer http;
  private volatile dev.sapwood.conformance.Oracle oracle;
  private final java.util.concurrent.ScheduledExecutorService writeWatchdog =
      java.util.concurrent.Executors.newSingleThreadScheduledExecutor(task -> {
        Thread thread = new Thread(task, "sapwood-write-watchdog");
        thread.setDaemon(true);
        return thread;
      });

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
    writeWatchdog.scheduleWithFixedDelay(this::resumeStalledWrites, 20, 20, TimeUnit.MILLISECONDS);
    started.countDown();
  }

  /**
   * Asks again to write the frames of any connection whose selection key no longer waits to write
   * them. Java-WebSocket 1.6.0 can lose that request: its selector thread, having written what was
   * queued, sets the key back to waiting only to read, and a frame a worker queued in between, with
   * its own request to write, is then never sent (ADR 0065). This sends it at most 20 ms late.
   */
  private void resumeStalledWrites() {
    try {
      for (WebSocket each : getConnections()) {
        org.java_websocket.WebSocketImpl connection = (org.java_websocket.WebSocketImpl) each;
        java.nio.channels.SelectionKey key = connection.getSelectionKey();
        if (key != null && key.isValid() && !connection.outQueue.isEmpty()
            && (key.interestOps() & java.nio.channels.SelectionKey.OP_WRITE) == 0) {
          key.interestOps(java.nio.channels.SelectionKey.OP_READ | java.nio.channels.SelectionKey.OP_WRITE);
          key.selector().wakeup();
        }
      }
    } catch (java.nio.channels.CancelledKeyException e) {
      // The connection closed meanwhile; the next round looks again.
    }
  }

  @Override
  public synchronized void onOpen(WebSocket connection, ClientHandshake handshake) {
    if (TRACE) {
      System.err.println("trace: connected client-" + nextClient.get());
    }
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
    } else {
      // An exception in a handler leaves the client without an answer: say so where it can be seen.
      System.err.println("error on " + clients.get(connection) + ": " + error);
      error.printStackTrace(System.err);
    }
  }

  @Override
  public synchronized void onMessage(WebSocket connection, String text) {
    if (TRACE) {
      System.err.println("trace: <- " + clients.get(connection) + " " + text.substring(0, Math.min(80, text.length())));
    }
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
      case "upgrade" -> upgrade(connection, uri, message);
      case "close" -> subscriptions.getOrDefault(connection, Set.of()).remove(uri);
      default -> send(connection, error("unknown message type: " + (type.isEmpty() ? "none" : type)));
    }
  }

  /** The version of the Sapwood Protocol this server speaks (the protocol specification, ADR 0067). */
  public static final String PROTOCOL_VERSION = "0.1.0";

  /**
   * Why a client's protocol version cannot be served, or null when it can: the same major version,
   * and while that is 0, the same minor version, as semantic versioning makes 0.x minors breaking.
   */
  static String protocolMismatch(String version) {
    if (version == null) {
      return "an open message needs its protocol version; this server speaks " + PROTOCOL_VERSION;
    }
    String[] theirs = version.split("\\.");
    String[] ours = PROTOCOL_VERSION.split("\\.");
    boolean valid = version.matches("(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)");
    if (!valid || !theirs[0].equals(ours[0]) || (ours[0].equals("0") && !theirs[1].equals(ours[1]))) {
      return "unsupported protocol version " + version + "; this server speaks " + PROTOCOL_VERSION;
    }
    return null;
  }

  private void open(WebSocket connection, String uri, JsonNode message) {
    String mismatch = protocolMismatch(message.path("protocol").asText(null));
    if (mismatch != null) {
      send(connection, error(mismatch).put("uri", uri));
      return;
    }
    ObjectNode reply = load(uri, message);
    if (reply.path("type").asText().equals("snapshot") || reply.path("type").asText().equals("delta")) {
      subscriptions.get(connection).add(uri);
    }
    send(connection, reply);
  }

  /** The answer to an {@code open}: a snapshot, the changes since the known version, or an error. */
  private ObjectNode load(String uri, JsonNode message) {
    ObjectNode reply = loadReply(uri, message);
    if (reply.path("type").asText().equals("error")) {
      // The client can tell which open the error answers.
      reply.put("uri", uri);
    }
    return reply;
  }

  private ObjectNode loadReply(String uri, JsonNode message) {
    String nsURI = message.path("nsURI").asText(null);
    if (nsURI != null && workspace.resourceSet().getPackageRegistry().getEPackage(nsURI) == null) {
      return error("unknown metamodel: " + nsURI);
    }
    // A different hash for the same nsURI: one side holds an unpublished or altered metamodel (ADR 0038).
    String hash = message.path("hash").asText(null);
    if (hash != null) {
      if (nsURI == null) {
        return error("a metamodel hash needs its nsURI");
      }
      String ours = workspace.hash(nsURI).orElseThrow();
      if (!ours.equals(hash)) {
        return error("metamodel hash mismatch for " + nsURI + ": the server has " + ours);
      }
    }
    // The version handshake: a client with an older version of the document's metamodel is told to upgrade.
    Optional<String> held = workspace.nsURI(uri);
    if (nsURI != null && held.isPresent() && !held.get().equals(nsURI)) {
      Optional<Evolution> evolution = workspace.evolution(nsURI);
      if (evolution.isPresent() && evolution.get().contains(held.get())) {
        if (evolution.get().compare(nsURI, held.get()) < 0) {
          ObjectNode required = mapper.createObjectNode();
          required.put("type", "upgrade-required").put("uri", uri).put("nsURI", held.get());
          return required;
        }
        return error("the document at " + uri + " uses " + held.get() + ", older than " + nsURI + ": send upgrade first");
      }
    }
    JsonNode known = message.get("version");
    Optional<List<Workspace.Entry>> changes =
        known != null && known.canConvertToInt() ? workspace.changesSince(uri, known.asInt()) : Optional.empty();
    ObjectNode reply = mapper.createObjectNode();
    if (changes.isPresent()) {
      reply.put("type", "delta").put("uri", uri).put("version", workspace.version(uri));
      ArrayNode list = reply.putArray("changes");
      for (Workspace.Entry entry : changes.get()) {
        ObjectNode each = list.addObject().put("version", entry.version());
        each.set("change", entry.change());
        if (entry.transaction() != null) {
          each.put("transaction", entry.transaction());
        }
      }
    } else {
      reply.put("type", "snapshot").put("uri", uri).put("version", workspace.version(uri));
      reply.set("document", workspace.snapshot(uri));
    }
    return reply;
  }

  private void change(WebSocket connection, String uri, JsonNode message) {
    String transaction = message.path("transaction").asText(null);
    if (!malformed(message) && !subscriptions.get(connection).contains(uri)) {
      send(connection, reject(uri, transaction, "permission", List.of("the resource is not open: " + uri)));
      return;
    }
    send(connection, submit(connection, clients.get(connection), uri, message));
  }

  /**
   * Answers an {@code upgrade} message with {@code upgraded} or {@code error}. With a
   * {@code document}, the server upgrades that and keeps nothing. Without, it upgrades the resource
   * it holds at {@code uri}: every other client with it open is sent {@code upgrade-required} and has
   * to open it again.
   */
  private void upgrade(WebSocket connection, String uri, JsonNode message) {
    ObjectNode reply = upgrade(uri, message);
    if (reply.path("type").asText().equals("upgraded") && !message.has("document")) {
      ObjectNode required = mapper.createObjectNode();
      required.put("type", "upgrade-required").put("uri", uri).put("nsURI", reply.get("nsURI").asText());
      for (Map.Entry<WebSocket, Set<String>> subscription : subscriptions.entrySet()) {
        if (subscription.getKey() != connection && subscription.getValue().remove(uri)) {
          send(subscription.getKey(), required);
        }
      }
      if (connection != null) {
        subscriptions.get(connection).add(uri);
      }
    }
    if (connection != null) {
      send(connection, reply);
    }
  }

  private ObjectNode upgrade(String uri, JsonNode message) {
    ObjectNode reply = upgradeReply(uri, message);
    if (reply.path("type").asText().equals("error")) {
      reply.put("uri", uri);
    }
    return reply;
  }

  private ObjectNode upgradeReply(String uri, JsonNode message) {
    String target = message.path("target").asText(null);
    JsonNode document = message.get("document");
    if (document != null && !document.isObject() && !document.isArray()) {
      return error("an upgrade's document is emfjson");
    }
    Workspace.Upgrade upgrade;
    try {
      upgrade = document == null ? workspace.upgrade(uri, target) : workspace.upgrade(document, target);
    } catch (IllegalArgumentException e) {
      return error(e.getMessage());
    } catch (Exception e) {
      return error("the upgrade failed: " + e.getMessage());
    }
    ObjectNode reply = mapper.createObjectNode();
    reply.put("type", "upgraded").put("uri", uri).put("nsURI", upgrade.nsURI());
    if (upgrade.version() >= 0) {
      reply.put("version", upgrade.version());
    }
    reply.set("document", upgrade.document());
    ObjectNode report = reply.putObject("report");
    ArrayNode steps = report.putArray("steps");
    upgrade.report().steps().forEach(step -> steps.addObject().put("from", step.from()).put("to", step.to()));
    ArrayNode problems = report.putArray("problems");
    upgrade.report().problems().forEach(problem -> problems.addObject().put("severity", problem.severity()).put("message", problem.message()));
    return reply;
  }

  private static boolean malformed(JsonNode change) {
    JsonNode base = change.get("base");
    return change.path("transaction").asText(null) == null || base == null || !base.canConvertToInt()
        || change.get("change") == null || !change.get("change").isObject();
  }

  /**
   * Applies a {@code change} message and answers it: {@code ack}, {@code reject} or {@code error}.
   * An applied change goes to every other WebSocket client that has the resource open.
   */
  private ObjectNode submit(WebSocket origin, String author, String uri, JsonNode message) {
    if (malformed(message)) {
      return error("a change message needs a transaction, a base version and a change");
    }
    String transaction = message.get("transaction").asText();
    Workspace.Outcome outcome;
    try {
      outcome = workspace.change(uri, message.get("base").asInt(), message.get("change"), transaction);
    } catch (java.io.UncheckedIOException e) {
      // The store could not write it, so the workspace did not apply it.
      return error(e.getMessage());
    }
    if (outcome instanceof Workspace.Rejected rejected) {
      return reject(uri, transaction, rejected.reason(), rejected.diagnostics());
    }
    Workspace.Applied applied = (Workspace.Applied) outcome;
    ObjectNode ack = mapper.createObjectNode();
    ack.put("type", "ack").put("uri", uri).put("transaction", transaction).put("version", applied.version());
    ObjectNode remote = mapper.createObjectNode();
    remote.put("type", "remote").put("uri", uri).put("version", applied.version());
    remote.set("change", applied.change());
    remote.put("author", author);
    subscriptions.forEach(
        (other, uris) -> {
          if (other != origin && uris.contains(uri)) {
            send(other, remote);
          }
        });
    return ack;
  }

  /** Starts the HTTP fallback and returns the port it listens on; port 0 picks a free one. */
  public synchronized int startHttp(InetSocketAddress address) throws IOException {
    http = com.sun.net.httpserver.HttpServer.create(address, 0);
    http.createContext("/", this::handleHttp);
    http.start();
    return http.getAddress().getPort();
  }

  @Override
  public void stop(int timeout) throws InterruptedException {
    writeWatchdog.shutdownNow();
    synchronized (this) {
      if (http != null) {
        http.stop(0);
        http = null;
      }
    }
    super.stop(timeout);
  }

  private void handleHttp(com.sun.net.httpserver.HttpExchange exchange) throws IOException {
    ObjectNode reply;
    int status = 200;
    try (exchange) {
      String path = exchange.getRequestURI().getPath();
      String method = exchange.getRequestMethod();
      if (path.equals("/resource") && method.equals("GET")) {
        Map<String, String> query = query(exchange.getRequestURI().getRawQuery());
        String uri = query.get("uri");
        ObjectNode message = mapper.createObjectNode();
        if (query.containsKey("nsURI")) {
          message.put("nsURI", query.get("nsURI"));
        }
        if (query.containsKey("hash")) {
          message.put("hash", query.get("hash"));
        }
        if (query.containsKey("version")) {
          try {
            message.put("version", Integer.parseInt(query.get("version")));
          } catch (NumberFormatException e) {
            message.put("version", -1);
          }
        }
        // The HTTP fallback names its protocol version when it chooses to; one it names is checked.
        String mismatch = query.containsKey("protocol") ? protocolMismatch(query.get("protocol")) : null;
        synchronized (this) {
          reply = uri == null ? error("a resource request needs a uri")
              : mismatch != null ? error(mismatch).put("uri", uri) : load(uri, message);
        }
      } else if (path.equals("/change") && method.equals("POST")) {
        JsonNode message;
        try {
          message = mapper.readTree(exchange.getRequestBody());
        } catch (IOException e) {
          message = null;
        }
        String uri = message == null ? null : message.path("uri").asText(null);
        synchronized (this) {
          reply = message == null || !message.isObject()
              ? error("not a JSON message")
              : uri == null ? error("a change message needs a uri") : submit(null, "http", uri, message);
        }
      } else if (path.equals("/upgrade") && method.equals("POST")) {
        JsonNode message;
        try {
          message = mapper.readTree(exchange.getRequestBody());
        } catch (IOException e) {
          message = null;
        }
        String uri = message == null ? null : message.path("uri").asText(null);
        if (message == null || !message.isObject()) {
          reply = error("not a JSON message");
        } else if (uri == null) {
          reply = error("an upgrade message needs a uri");
        } else {
          synchronized (this) {
            reply = upgrade(uri, message);
            if (reply.path("type").asText().equals("upgraded") && !message.has("document")) {
              ObjectNode required = mapper.createObjectNode();
              required.put("type", "upgrade-required").put("uri", uri).put("nsURI", reply.get("nsURI").asText());
              for (Map.Entry<WebSocket, Set<String>> subscription : subscriptions.entrySet()) {
                if (subscription.getValue().remove(uri)) {
                  send(subscription.getKey(), required);
                }
              }
            }
          }
        }
      } else if (path.equals("/oracle") && method.equals("POST")) {
        dev.sapwood.conformance.Oracle live = oracle;
        if (live == null) {
          reply = error("the live oracle is off: start the server with --conformance <dir>");
          status = 404;
        } else {
          JsonNode scenario;
          try {
            scenario = mapper.readTree(exchange.getRequestBody());
          } catch (IOException e) {
            scenario = null;
          }
          // The oracle runs one scenario at a time, under its own lock, apart from the workspace.
          try {
            reply = mapper.createObjectNode().put("type", "trace").set("trace", live.run(scenario));
          } catch (dev.sapwood.conformance.Oracle.Failure e) {
            reply = error(e.getMessage());
          }
        }
      } else {
        reply = error("no such resource: " + method + " " + path);
        status = 404;
      }
      if (status == 200 && reply.path("type").asText().equals("error")) {
        status = 400;
      }
      byte[] body = mapper.writeValueAsBytes(reply);
      exchange.getResponseHeaders().set("Content-Type", "application/json");
      exchange.sendResponseHeaders(status, body.length);
      exchange.getResponseBody().write(body);
    }
  }

  /**
   * Turns on the live oracle over HTTP: {@code POST /oracle} with a scenario runs it on Java EMF
   * and answers with its trace. The oracle reads metamodels and fixtures from the conformance
   * directory it was made for.
   */
  public void enableOracle(dev.sapwood.conformance.Oracle oracle) {
    this.oracle = oracle;
  }

  private static Map<String, String> query(String raw) {
    Map<String, String> query = new HashMap<>();
    if (raw != null) {
      for (String pair : raw.split("&")) {
        int equals = pair.indexOf('=');
        String key = equals < 0 ? pair : pair.substring(0, equals);
        String value = equals < 0 ? "" : pair.substring(equals + 1);
        query.put(java.net.URLDecoder.decode(key, java.nio.charset.StandardCharsets.UTF_8),
            java.net.URLDecoder.decode(value, java.nio.charset.StandardCharsets.UTF_8));
      }
    }
    return query;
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
    if (TRACE) {
      System.err.println("trace: -> " + clients.get(connection) + " " + message.path("type").asText());
    }
    if (connection.isOpen()) {
      try {
        connection.send(mapper.writeValueAsString(message));
      } catch (IOException e) {
        throw new UncheckedIOException(e);
      }
    } else {
      // A dropped answer leaves the client waiting: say so where it can be seen.
      System.err.println("dropped a " + message.path("type").asText() + " message to " + clients.get(connection)
          + ": the connection is " + connection.getReadyState());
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
   * Runs a server: {@code [--port n] [--http-port n] [--document uri file.json] [--evolution class
   * dir] [--conformance dir] [--validate] [--store dir] metamodel.ecore...}. The default port is 8080; port 0 picks a free one,
   * which is printed. The HTTP fallback runs only with {@code --http-port}, and the live oracle only
   * with it and {@code --conformance}. {@code --validate} rejects changes that add validation errors, and {@code --store} keeps documents as
   * XMI files in a directory, loading those already there.
   */
  public static void main(String[] args) throws Exception {
    int port = 8080;
    Integer httpPort = null;
    List<Path> metamodels = new ArrayList<>();
    List<Evolution> evolutions = new ArrayList<>();
    Map<String, Path> documents = new HashMap<>();
    Path conformance = null;
    boolean validate = false;
    Path store = null;
    for (int i = 0; i < args.length; i++) {
      switch (args[i]) {
        case "--port" -> port = Integer.parseInt(args[++i]);
        case "--http-port" -> httpPort = Integer.parseInt(args[++i]);
        case "--conformance" -> conformance = Path.of(args[++i]);
        case "--validate" -> validate = true;
        case "--store" -> store = Path.of(args[++i]);
        case "--document" -> {
          String uri = args[++i];
          documents.put(uri, Path.of(args[++i]));
        }
        case "--evolution" -> {
          // A class with a public no-argument constructor that builds a lineage from a model directory.
          @SuppressWarnings("unchecked")
          java.util.function.Function<Path, Evolution> lineage =
              (java.util.function.Function<Path, Evolution>) Class.forName(args[++i]).getConstructor().newInstance();
          evolutions.add(lineage.apply(Path.of(args[++i])));
        }
        default -> metamodels.add(Path.of(args[i]));
      }
    }
    Workspace workspace = new Workspace(metamodels(metamodels), evolutions);
    workspace.setValidating(validate);
    if (store != null) {
      workspace.setStore(store);
    }
    for (Map.Entry<String, Path> document : documents.entrySet()) {
      workspace.load(document.getKey(), Files.readAllBytes(document.getValue()));
    }
    ReferenceServer server = new ReferenceServer(new InetSocketAddress("localhost", port), workspace);
    if (conformance != null) {
      server.enableOracle(new dev.sapwood.conformance.Oracle(conformance));
    }
    System.out.println("Sapwood reference server listening on port " + server.startAndWait());
    if (httpPort != null) {
      System.out.println("HTTP fallback listening on port " + server.startHttp(new InetSocketAddress("localhost", httpPort)));
    }
  }
}

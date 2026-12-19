package dev.sapwood.server;

import java.lang.management.ManagementFactory;
import java.lang.management.ThreadInfo;

/**
 * What a test reports when the server does not answer in time: every thread's stack, so an
 * intermittent stall shows where the server or the client was waiting, and, where {@code ss} is
 * available, the local TCP sockets with their queues, so it shows which side holds unread bytes.
 */
final class Diagnostics {
  private Diagnostics() {}

  /**
   * Each of the server's connections: whether it is open, the frames waiting in its outgoing
   * queue, and the operations its selection key waits for. An answer waiting while the key waits
   * only to read is one the server will never send.
   */
  static String connections(org.java_websocket.server.WebSocketServer server) {
    StringBuilder out = new StringBuilder("server connections:\n");
    for (org.java_websocket.WebSocket each : server.getConnections()) {
      org.java_websocket.WebSocketImpl connection = (org.java_websocket.WebSocketImpl) each;
      java.nio.channels.SelectionKey key = connection.getSelectionKey();
      String interest;
      try {
        interest = key == null ? "none" : (key.interestOps() & java.nio.channels.SelectionKey.OP_WRITE) != 0 ? "read and write" : "read";
      } catch (java.nio.channels.CancelledKeyException e) {
        interest = "cancelled";
      }
      out.append("  ").append(connection.getRemoteSocketAddress()).append(' ').append(connection.getReadyState())
          .append(", outgoing frames waiting: ").append(connection.outQueue.size())
          .append(", incoming buffers waiting: ").append(connection.inQueue.size())
          .append(", key waits to ").append(interest).append('\n');
    }
    return out.toString();
  }

  static String threadDump() {
    StringBuilder dump = new StringBuilder("thread dump:\n");
    for (ThreadInfo thread : ManagementFactory.getThreadMXBean().dumpAllThreads(true, true)) {
      dump.append('"').append(thread.getThreadName()).append("\" ").append(thread.getThreadState());
      if (thread.getLockName() != null) {
        dump.append(" on ").append(thread.getLockName());
      }
      if (thread.getLockOwnerName() != null) {
        dump.append(" held by \"").append(thread.getLockOwnerName()).append('"');
      }
      dump.append('\n');
      for (StackTraceElement frame : thread.getStackTrace()) {
        dump.append("    at ").append(frame).append('\n');
      }
    }
    dump.append(sockets());
    return dump.toString();
  }

  /**
   * The loopback TCP sockets from {@code /proc/net/tcp} and {@code tcp6} (Linux): each line gives
   * the local and remote address and port in hex, the state ({@code 01} is established), and
   * {@code tx_queue:rx_queue}, the bytes waiting to be sent and to be read. Empty elsewhere.
   */
  private static String sockets() {
    StringBuilder out = new StringBuilder();
    for (String table : new String[] { "/proc/net/tcp", "/proc/net/tcp6" }) {
      try {
        java.util.List<String> lines = java.nio.file.Files.readAllLines(java.nio.file.Path.of(table));
        out.append(table).append(":\n").append(lines.get(0)).append('\n');
        for (String line : lines.subList(1, lines.size())) {
          if (line.contains("0100007F:") || line.contains("00000000000000000000000001000000:")) {
            out.append(line).append('\n');
          }
        }
      } catch (java.io.IOException | RuntimeException e) {
        // Not Linux, or not readable: no socket table.
      }
    }
    return out.length() == 0 ? "" : "loopback sockets:\n" + out;
  }
}

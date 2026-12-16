package dev.sapwood.server;

import java.lang.management.ManagementFactory;
import java.lang.management.ThreadInfo;

/**
 * What a test reports when the server does not answer in time: every thread's stack, so an
 * intermittent stall shows where the server or the client was waiting.
 */
final class Diagnostics {
  private Diagnostics() {}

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
    return dump.toString();
  }
}

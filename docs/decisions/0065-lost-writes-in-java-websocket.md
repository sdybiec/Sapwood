# 0065. Lost writes in Java-WebSocket

Status: accepted (December 2026).

## Context

Now and then a reference server test got no answer to its first message and timed out after 10 seconds (`UpgradeTest.openChecksTheMetamodelHash` most often). The diagnostics added in Sapwood PRs 71 and 73 were not enough to explain it. A stress run reproduced it locally, about once in 25 runs of the server's test suite. Tracing the server (`-Dsapwood.trace=true`) hid it, in 47 runs of the suite and 120 of `UpgradeTest` alone, which pointed to a timing race.

What a stall left behind:

- The server's threads were idle, and no handler error or dropped answer was reported.
- The TCP connection was open, with no bytes waiting to be sent or read on either side.
- A new diagnostic listed each server connection. The answer was waiting in the connection's outgoing queue, while the connection's selection key waited only to read.

Java-WebSocket 1.6.0, the newest release, writes through its selector thread. A worker thread that queues a frame sets the connection's key to wait to read and write, and wakes the selector. The selector, after writing everything queued, sets the key back to waiting only to read. A frame queued between those two steps of the selector has its request to write overwritten, and is never sent. The race is in the library's private selector code, so the server cannot prevent it.

## Decision

- The reference server runs a watchdog every 20 ms while it runs. For each connection that has frames waiting while its key waits only to read, it sets the key to wait to read and write again and wakes the selector. A frame caught by the race goes out at most about 20 ms late.
- A test (`ReferenceServerTest.sendsAFrameWhoseRequestToWriteWasLost`) puts a connection in the state the race leaves, a frame queued with the key waiting only to read, and requires that the client receives the frame. Without the watchdog it fails with the stall's signature; with it, it passes.
- On a stall, the test clients now also report each server connection's waiting frames and what its key waits for.

## Consequences

- The intermittent stall is fixed in the reference server. Measured: before, 2 stalls in 29 runs of the suite (1 in 25, then 1 in 4); after, none in 39 complete runs.
- The watchdog works around a library bug; it can go if Java-WebSocket fixes the race. Reporting it upstream is the maintainers' call.
- Every running server has one more daemon thread, idle unless it finds a stuck frame.

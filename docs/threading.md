# Threading

**Every call is synchronous and runs on the thread that makes it.** In an app that is the JS thread: JS waits until the Blood
operation returns. The bridge starts no threads, has no queue and takes no locks.

So a slow operation blocks JS, and with it everything in the app that waits for JS. As a measure, hashing 1 MiB took about 1 ms on
the iOS Simulator ([bench/RESULTS.md](../bench/RESULTS.md)). Split long work into several calls.

## Not yet

- **No async.** There are no promises: `async` in the interface JSON is always `false`, and the generator refuses anything else.
- **No callbacks or events.** Blood cannot call JS.
- **No background work.** Nothing in the bridge moves a call to another thread.
- **No cancellation or timeout.** A call ends when the operation returns, fails or traps.
- **Other JS runtimes, such as worklets, are not tested.**

Async is planned as milestone M4 and does not exist. Nothing on this page promises how it will work.

## Blood and foreign threads

The JS thread is a foreign thread for Blood: Blood has not created it. The runtime handles this without help:

- A thread registers itself with its first call that allocates. The runtime then keeps an arena for it, until the thread exits. This is
  described in Blood's source, [cdylib_embed.blood](https://github.com/anomalyco/blood/blob/v0.0.22/compiler/llvm/ffi/cdylib_embed.blood).
- `blood_thread_enter` and `blood_thread_leave` ([Blood's FFI guide](https://github.com/anomalyco/blood/blob/v0.0.22/docs/guide/ffi.md)) make
  this explicit. `enter` registers the exit hook at once, and `leave` gives the arena back before the thread exits.

The generated C++ calls neither: the exit hook covers the JS thread. C or C++ code of your own that calls the exports from other threads can
call `leave` to give the arena back early.

With `--rt-prefix`, which `blood-rn` always sets, these functions have other names. For the prefix `bhello` they are
`bhello_rt_thread_enter`, `bhello_rt_thread_leave` and `bhello_rt_last_trap_code`. Each Blood library in an app has its own runtime, so a thread
registers with each one separately.

## State per thread

Two things belong to the thread that made the call, separately for each library:

| | Valid until |
|---|---|
| the trap record: `<rtPrefix>_last_trap_code()` and `_last_trap_msg()` | the next call into the library |
| the stash: one result and one error message | the next buffered call, or the exit of the thread |

**Read them on the calling thread, right after the call.** On another thread they are empty, or belong to another call. The generated C++ does
this inside each method, so it only matters if you call the C exports yourself. The rules are in
[interface-schema.md](interface-schema.md#reading-results-and-messages).

## Calls from several threads

The C exports and the generated C++ can be called from any thread, and from several at once, because the bridge shares nothing between
threads. The layer is provided again for each call, so its state is not shared either. If your Blood code shares something, it has to do
the locking, and a trap that happens under a lock poisons the lock for good ([errors.md](errors.md#what-a-trap-leaves-behind)).

What the tests cover, all on a computer and not in an app:

| Test | Shows |
|---|---|
| [examples/hello-module/tests/bridge_test.cpp](../examples/hello-module/tests/bridge_test.cpp) | the generated C++ on the main thread and then on a second one, without `enter` and `leave` |
| [examples/hello-module/blood/ctest/hello_test.c](../examples/hello-module/blood/ctest/hello_test.c) | two threads, each with stored results of its own |
| [tests/two-libs](../tests/two-libs) | a thread that uses two Blood libraries, each with its own traps and stash |
| [bench/traps/traps.c](../bench/traps/traps.c) | eight threads that trap at the same time, and correct results afterwards |

In an app, the generated TypeScript only calls from the JS thread.

## Do not unload the library

Never call `dlclose` on a Blood library: it crashes ([#2472](https://github.com/anomalyco/blood/issues/2472)). The bridge never does. On Android the
library stays loaded until the process ends, on iOS it is linked statically.

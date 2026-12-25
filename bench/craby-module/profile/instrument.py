"""Adds timers to the generated fnv1a path in a COPY of craby-hello. Usage: instrument.py <copy of craby-hello>

Every PROF_CALLS calls the module prints the median of each step in ms to stderr. Env var CRABY_PROF_BULK=1
replaces both per-byte copies: one memcpy into the rust::Vec, then a move. Nothing else changes.
"""
import pathlib
import sys

root = pathlib.Path(sys.argv[1])


def patch(path, old, new):
    p = root / path
    s = p.read_text()
    assert s.count(old) == 1, (path, s.count(old))
    p.write_text(s.replace(old, new))


CPP = "cpp/CxxCrabyHelloModule.cpp"
patch(
    CPP,
    """    auto arg0 = react::bridging::fromJs<rust::Vec<uint8_t>>(rt, args[0], callInvoker);
    auto ret = craby::crabyhello::bridging::fnv1A(*it_, arg0);

    return react::bridging::toJs(rt, ret);
""",
    """    return prof::fnv1A(rt, *it_, args[0]);
""",
)
s = (root / CPP).read_text()
i = s.index("namespace craby {")
PROF = r"""
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <iterator>
#include <vector>
extern "C" void craby_prof_set_len(rust::Vec<uint8_t> *v, std::size_t len) noexcept __asm("_cxxbridge1$rust_vec$u8$set_len");
extern "C" uint64_t craby_prof_hash_ns();
namespace prof {
using Clock = std::chrono::steady_clock;
constexpr int kSteps = 8;
constexpr size_t PROF_CALLS = 100;
static const char *kNames[kSteps] = {"JSI: find the ArrayBuffer", "reserve", "copy 1 (fromJs)", "copy 2 (rust::Vec by value)",
    "cxx call into Rust, all", "  of which the hash", "result to JS", "free copy 1"};
static std::vector<double> t[kSteps + 1];

static jsi::Value fnv1A(jsi::Runtime &rt, craby::crabyhello::bridging::CrabyHello &it, const jsi::Value &value) {
  static const bool bulk = std::getenv("CRABY_PROF_BULK") != nullptr;
  auto ms = [](Clock::time_point a, Clock::time_point b) { return std::chrono::duration<double, std::milli>(b - a).count(); };
  jsi::Value out;
  Clock::time_point p[8];
  p[0] = Clock::now();
  {
    auto arrayBuffer = value.asObject(rt).getArrayBuffer(rt);
    uint8_t *data = arrayBuffer.data(rt);
    size_t size = arrayBuffer.size(rt);
    p[1] = Clock::now();
    rust::Vec<uint8_t> vec;
    vec.reserve(size);
    p[2] = Clock::now();
    if (bulk) {
      std::memcpy(vec.data(), data, size);
      craby_prof_set_len(&vec, size);
    } else {
      std::copy(data, data + size, std::back_inserter(vec)); // as in bridging-generated.hpp
    }
    p[3] = Clock::now();
    rust::Vec<uint8_t> arg = bulk ? std::move(vec) : rust::Vec<uint8_t>(vec); // the generated call copies here
    p[4] = Clock::now();
    double ret = craby::crabyhello::bridging::fnv1A(it, std::move(arg));
    p[5] = Clock::now();
    out = react::bridging::toJs(rt, ret);
    p[6] = Clock::now();
  }
  p[7] = Clock::now();
  const double step[kSteps] = {ms(p[0], p[1]), ms(p[1], p[2]), ms(p[2], p[3]), ms(p[3], p[4]), ms(p[4], p[5]),
      craby_prof_hash_ns() / 1e6, ms(p[5], p[6]), ms(p[6], p[7])};
  for (int i = 0; i < kSteps; i++) t[i].push_back(step[i]);
  t[kSteps].push_back(ms(p[0], p[7]));
  if (t[0].size() == PROF_CALLS) {
    auto line = [](const char *name, std::vector<double> &x) {
      std::sort(x.begin(), x.end());
      std::fprintf(stderr, "PROF %-30s %8.4f ms [%.4f..%.4f]\n", name, x[x.size() / 2], x.front(), x.back());
      x.clear();
    };
    std::fprintf(stderr, "PROF %s, median of %zu calls\n", bulk ? "BULK COPY + MOVE" : "AS GENERATED", PROF_CALLS);
    for (int i = 0; i < kSteps; i++) line(kNames[i], t[i]);
    line("total", t[kSteps]);
  }
  return out;
}
} // namespace prof

"""
(root / CPP).write_text(s[:i] + PROF.lstrip("\n") + s[i:])

RS = "crates/lib/src/craby_hello_impl.rs"
patch(
    RS,
    "        let hash = data.iter()",
    "        let start = std::time::Instant::now();\n        let hash = data.iter()",
)
patch(
    RS,
    "        hash.into()\n",
    "        let hash = std::hint::black_box(hash);\n"
    "        HASH_NS.store(start.elapsed().as_nanos() as u64, std::sync::atomic::Ordering::Relaxed);\n"
    "        hash.into()\n",
)
patch(
    RS,
    "#[craby_module]\n",
    "static HASH_NS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);\n\n"
    "#[no_mangle]\npub extern \"C\" fn craby_prof_hash_ns() -> u64 {\n"
    "    HASH_NS.load(std::sync::atomic::Ordering::Relaxed)\n}\n\n#[craby_module]\n",
)

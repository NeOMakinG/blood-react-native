// Control for state.c: the same failure in Rust, caught with catch_unwind as craby does.
use std::hint::black_box;
use std::panic::{catch_unwind, set_hook, AssertUnwindSafe};
use std::sync::Mutex;

fn rss_kib() -> i64 {
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    let line = status.lines().find(|l| l.starts_with("VmRSS:")).unwrap();
    line.split_whitespace().nth(1).unwrap().parse().unwrap()
}

fn live_vec(size: usize) -> usize {
    let v: Vec<u8> = black_box((0..size).map(|i| i as u8).collect());
    let one = [0u8; 1];
    v.len() + one[black_box(1)] as usize
}

fn main() {
    set_hook(Box::new(|_| {})); // no message on stderr for each panic
    assert!(catch_unwind(|| live_vec(1024)).is_err());
    let before = rss_kib();
    for _ in 0..100_000 {
        assert!(catch_unwind(|| live_vec(1024)).is_err());
    }
    println!("100000 panics with a live 1024 B Vec: {:+} KiB", rss_kib() - before);

    let pair = Mutex::new((0i64, 0i64));
    let bump = |crash: bool| {
        catch_unwind(AssertUnwindSafe(|| {
            let mut p = pair.lock().unwrap();
            p.0 += 1;
            if crash {
                panic!("halfway")
            }
            p.1 += 1;
        }))
        .is_ok()
    };
    println!("mutex: bump {}, bump that panics {}, next bump {}", bump(false), bump(true), bump(false));
    let left = pair.lock().unwrap_or_else(|e| e.into_inner());
    println!("mutex: the value can still be taken out: a = {}, b = {}", left.0, left.1);
}

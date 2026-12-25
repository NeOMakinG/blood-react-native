// Two bugs, written the way an author writes them by accident: nothing checks the index or the sum.
#![crate_type = "staticlib"]

fn byte_at(data: &[u8], i: u32) -> u8 {
    data[i as usize]
}

fn add(a: i32, b: i32) -> i32 {
    a + b
}

/// `--cfg guarded` catches the panic at the boundary, as craby's generated ffi.rs does.
/// Without it, a panic reaches `extern "C"`.
#[cfg(guarded)]
fn boundary<T: Default>(f: impl FnOnce() -> T) -> T {
    std::panic::catch_unwind(std::panic::AssertUnwindSafe(f)).unwrap_or_default()
}
#[cfg(not(guarded))]
fn boundary<T>(f: impl FnOnce() -> T) -> T {
    f()
}

/// # Safety
/// `data` must point to `len` readable bytes.
#[no_mangle]
pub unsafe extern "C" fn bug_byte_at(data: *const u8, len: usize, i: u32) -> u8 {
    let data = std::slice::from_raw_parts(data, len);
    boundary(|| byte_at(data, i))
}

#[no_mangle]
pub extern "C" fn bug_add(a: i32, b: i32) -> i32 {
    boundary(|| add(a, b))
}

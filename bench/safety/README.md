# Safety demo

`run.sh` builds the same two bugs (an out-of-bounds read and an `i32` overflow) in Blood, C++ and Rust and runs each in its own
process; `OUTPUT.md` has the recorded output. It needs `blood`, `gcc` and `g++`. The Rust part is skipped when there is no `rustc` on
`PATH`: install a toolchain (`curl https://sh.rustup.rs -sSf | sh`, minimal profile) or set `RUSTC`, to reproduce the Rust rows.

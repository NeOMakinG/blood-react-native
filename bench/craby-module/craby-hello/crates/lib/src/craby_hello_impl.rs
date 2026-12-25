use craby::{prelude::*, throw};

use crate::generated::*;

pub struct CrabyHello {
    ctx: Context,
}

/// craby has no integer type. Numbers arrive as f64, so check the i32 range here.
fn int(x: Number) -> i32 {
    let n = x as i32;
    if Number::from(n) != x {
        throw!("{x} is not an i32");
    }
    n
}

#[craby_module]
impl CrabyHelloSpec for CrabyHello {
    fn add(&mut self, a: Number, b: Number) -> Number {
        // A plain `+` wraps silently in the release profile.
        match int(a).checked_add(int(b)) {
            Some(sum) => sum.into(),
            None => throw!("integer overflow"),
        }
    }

    fn checked_div(&mut self, a: Number, b: Number) -> Number {
        let (a, b) = (int(a), int(b));
        if b == 0 {
            // craby errors only have a message, so the message is the error type.
            throw!("DivByZero");
        }
        (a / b).into()
    }

    fn fnv_1_a(&mut self, data: ArrayBuffer) -> Number {
        let hash = data.iter().fold(2166136261u32, |h, b| {
            (h ^ u32::from(*b)).wrapping_mul(16777619)
        });
        hash.into()
    }

    fn greet(&mut self, name: &str) -> String {
        format!("Hello, {name}!")
    }

    fn is_even(&mut self, n: Number) -> Boolean {
        int(n) % 2 == 0
    }

    fn noop(&mut self) -> Number {
        0.0
    }

    fn reverse(&mut self, mut data: ArrayBuffer) -> ArrayBuffer {
        data.reverse();
        data
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn module() -> CrabyHello {
        CrabyHello::new(Context::new(0, ""))
    }

    /// The message that JS gets when `f` throws.
    fn error<T>(f: impl FnOnce(&mut CrabyHello) -> T) -> String {
        match craby::catch_panic!(f(&mut module())) {
            Ok(_) => panic!("expected an error"),
            Err(e) => e.to_string(),
        }
    }

    #[test]
    fn add() {
        assert_eq!(module().add(40.0, 2.0), 42.0);
        assert_eq!(module().add(-5.0, 2.0), -3.0);
        assert_eq!(error(|m| m.add(2147483647.0, 1.0)), "integer overflow");
        assert_eq!(error(|m| m.add(1.5, 1.0)), "1.5 is not an i32");
        assert_eq!(error(|m| m.add(Number::NAN, 1.0)), "NaN is not an i32");
    }

    #[test]
    fn checked_div() {
        assert_eq!(module().checked_div(7.0, 2.0), 3.0);
        assert_eq!(module().checked_div(-7.0, 2.0), -3.0);
        assert_eq!(error(|m| m.checked_div(1.0, 0.0)), "DivByZero");
        assert_eq!(
            error(|m| m.checked_div(-2147483648.0, -1.0)),
            "attempt to divide with overflow"
        );
    }

    #[test]
    fn fnv1a() {
        assert_eq!(module().fnv_1_a(vec![97]), 3826002220.0);
        assert_eq!(module().fnv_1_a(vec![]), 2166136261.0);
    }

    #[test]
    fn others() {
        assert_eq!(module().noop(), 0.0);
        assert!(module().is_even(-4.0) && !module().is_even(7.0));
        assert_eq!(module().greet("Neo"), "Hello, Neo!");
        assert_eq!(module().reverse(vec![1, 2, 3]), [3, 2, 1]);
    }
}

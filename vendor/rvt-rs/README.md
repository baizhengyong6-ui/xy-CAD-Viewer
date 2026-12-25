# rvt-rs WebAssembly (vendored)

Source: https://github.com/DrunkOnJava/rvt-rs
Version: 0.31.0
License: Apache-2.0
Copyright: 2026 Griffin Long

`pkg/` is the `rvt-wasm` crate built with:

```bash
wasm-pack build rvt-wasm --target web --out-dir pkg --out-name rvt --release
```

The viewer loads `pkg/rvt.js` and `pkg/rvt_bg.wasm` and parses Revit files
locally. No file is uploaded.

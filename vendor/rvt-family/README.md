# rvt-family

Rebuilds a display mesh from a standalone Revit family (`.rfa`) when the
project reader finds no saved triangle mesh.

The reader is [rvt-rs](https://github.com/DrunkOnJava/rvt-rs) at commit
`1778255`, Apache-2.0. This crate tessellates:

- `ExtrusionElem` sketches that rvt-rs rebuilds into solids
- a conceptual `FormElem` whose control points describe two matching end
  profiles, as in `bricks.rfa`

Revit 2013 families, including `empty.rfa`, are outside the family record
reader and stay on the embedded preview.

Rebuild the browser package with Rust 1.89, the `wasm32-unknown-unknown`
target, and `wasm-bindgen` 0.2.118:

```bash
cargo build --release --target wasm32-unknown-unknown
wasm-bindgen --target web --out-dir pkg --out-name rvt_family \
  target/wasm32-unknown-unknown/release/rvt_family.wasm
```

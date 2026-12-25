# solidworks-converters (vendored display-mesh reader)

Source: https://github.com/blussyya/solidworks-converters
License: Apache-2.0
Copyright: 2026 blussyya

This directory keeps the isomorphic DisplayLists reader used to open
SolidWorks parts and assemblies in the browser:

- `src/display.js`
- `src/inflate.js`
- `src/container/modern.js`
- `src/container/ole.js`
- `src/container/blast.js`

The reader files are copied from upstream and rewired from UMD/CommonJS to
ES modules so Vite can bundle them. The parser logic is otherwise unchanged.
STEP / STL export, the Node CLI, and the inspector pages are not included.

# Licence texts the repository holds no other copy of

The About dialog shows every shipped component's full licence text (M10-09), collected by
`scripts/licence-texts.ts` (`pnpm licences:build`) into `apps/web/src/third-party-licences.json`.
Most texts come from the vendored source or the installed npm package; these three components
ship without one in the repository, so their texts are kept here, unchanged:

| File | Component | Fetched from | SHA-256 |
|---|---|---|---|
| `MPL-2.0.txt` | Eigen 3.4.0 (inside the PlaneGCS module, DEC-080) | https://www.mozilla.org/media/MPL/2.0/index.txt | `3f3d9e0024b1921b067d6f7f88deb4a60cbe7a78e76c64e3f1d7fc3b779b9d04` |
| `emscripten-3.1.74-LICENSE.txt` | Emscripten 3.1.74 (the PlaneGCS module's runtime glue) | https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.74/LICENSE | `620a78084fc7ca97c0b5dea9abf891f3ffcadfdbf305276f099c9c4e12fc1d86` |
| `fluentui-system-icons-1.1.346-LICENSE.txt` | Microsoft Fluent UI System Icons 1.1.346 (the ribbon's icon paths) | https://raw.githubusercontent.com/microsoft/fluentui-system-icons/1.1.346/LICENSE | `69bc45dc42b9acb96a69823adbc6ae538374e3c0bde169b855b32c48eaaef52f` |

When one of these components moves to another version, fetch its licence at that version, rename
the file, update `scripts/licence-texts.ts` and run `pnpm licences:build`.

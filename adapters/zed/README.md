# Oak Assistant for Zed

## XML grammar

WXML and AXML reuse the XML grammar from `tree-sitter-grammars/tree-sitter-xml`, pinned at commit `5000ae8f22d11fbe93939b05c1e37cf21117162d`. The XML grammar is in the repository's `xml/` subdirectory, so `extension.toml` sets `path = "xml"`.

Zed compiles extension grammars with the WASI SDK. Set `WASI_SDK_PATH` to the SDK root if needed. To inspect the pinned grammar source:

```sh
git clone https://github.com/tree-sitter-grammars/tree-sitter-xml.git
cd tree-sitter-xml
git checkout 5000ae8f22d11fbe93939b05c1e37cf21117162d
cd xml
```

During Zed dev-extension build, the extension host checks out that exact grammar revision and compiles its checked-in `xml/src/parser.c` and `xml/src/scanner.c` with the WASI clang from `WASI_SDK_PATH`. The generated parser is installed as `grammars/xml.wasm` and kept outside version control.

The language `highlights.scm` queries provide base XML syntax coloring. Oak LSP semantic tokens add complete tag and attribute coloring, class value underlines, and JavaScript lexical coloring within template expressions. Expression coloring uses the bundled TS7 scanner locally and does not wait for a TypeScript project to load. Plain XML text retains the editor foreground color. Per-language `semantic_token_rules.json` maps the Oak token types to the active theme. Use `semantic_tokens: "combined"` to combine these with Tree-sitter highlights. Full mode also receives complete template lexical tokens. Exact colors follow the user's Zed theme.

## Windows Host test

Build the extension with `cargo +stable build --locked --manifest-path adapters/zed/Cargo.toml --target wasm32-wasip2 --release` and create the runtime archive with `npm run package:zed`. Set `OAK_ZED_EXECUTABLE` to the installed Zed application and `OAK_ZED_XML_WASM` to the compiled grammar. Run `npm run test:zed:host`. The test loads the WASM and archive in a temporary profile and checks real Render/LESS and WXML diagnostics in Zed's LSP trace.

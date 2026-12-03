/**
 * Guards the upstream ZeroDB vector endpoints this worker proxies to.
 *
 * Both proxied paths 404'd, so the worker returned an error for every search
 * and every upsert — i.e. the entire worker was non-functional.
 *
 * Verified against https://api.ainative.studio/openapi.json (authoritative,
 * 3262 paths) and by unauthenticated probe. Status codes on this API are
 * namespace-dependent, so controls establish what a 404 actually means:
 *
 *   CONTROLS
 *     POST /api/v1/public/vectors/zzz-nope-xyz      -> 404
 *     POST /api/v1/public/v1/zzz-nope-xyz/search    -> 404
 *
 *   DEAD                                     ->  LIVE
 *     /api/v1/public/vectors/search    404   ->  /api/v1/public/v1/vectors/search   401
 *     /api/v1/public/vectors/upsert    404   ->  /api/v1/public/v1/vectors/upsert   422
 *
 * Note the doubled `v1`: the live routes really are /api/v1/public/v1/vectors/*.
 * It looks like a typo and is the obvious thing for someone to "tidy up", so
 * there is an explicit assertion against collapsing it below.
 *
 * One caveat on probing this namespace: a nonsense path directly under
 * /api/v1/public/v1/vectors/ returns 405, not 404, because the
 * /{vector_id} wildcard catches it and serves GET only. That is why the
 * control above uses a nonsense path one segment higher, where 404 is clean.
 *
 * Text search: VectorSearchRequest requires `vector` and declares NO text
 * field, so the `query` parameter the worker accepted could never have worked
 * upstream. The worker now rejects it with a clear 400 instead of forwarding
 * it and surfacing a confusing upstream error.
 *
 * These tests assert against the SOURCE rather than a mocked fetch: a mock
 * resolves whatever URL it is handed, which is exactly how these shipped
 * broken.
 *
 * Run: node --test tests/
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** Source with comments stripped, so this file's own narrative is not matched. */
function code(relPath) {
  return readFileSync(join(root, relPath), "utf8")
    .split("\n")
    .filter((l) => {
      const t = l.trimStart();
      return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
    })
    .join("\n");
}

const src = () => code("src/index.ts");

describe("upstream vector endpoint paths", () => {
  for (const op of ["search", "upsert"]) {
    it(`${op} targets /api/v1/public/v1/vectors/${op}`, () => {
      assert.ok(
        src().includes(`/api/v1/public/v1/vectors/${op}`),
        `worker does not proxy to the live ${op} route`,
      );
    });

    it(`${op} does not target the 404 path /api/v1/public/vectors/${op}`, () => {
      // Anchored on the quote+brace that precede the path in the template
      // literal, so the live `/public/v1/vectors/...` does not match.
      assert.doesNotMatch(
        src(),
        new RegExp(`\\}/api/v1/public/vectors/${op}`),
        `worker still proxies to /api/v1/public/vectors/${op}, which 404s`,
      );
    });
  }

  it("keeps the doubled v1 in the upstream path", () => {
    // /api/v1/public/v1/vectors/* is genuinely correct. Collapsing the
    // duplicate to /api/v1/public/vectors/* is what was broken.
    const matches = src().match(/\/api\/v1\/public\/v1\/vectors\//g) ?? [];
    assert.equal(
      matches.length,
      2,
      `expected both call sites to use the doubled-v1 path, found ${matches.length}`,
    );
  });
});

describe("unsupported text query", () => {
  it("is rejected locally rather than forwarded", () => {
    const s = src();
    assert.ok(
      s.includes("text_query_unsupported"),
      "a text-only search is not rejected with an explanatory error",
    );
  });

  it("does not forward `query` upstream", () => {
    // VectorSearchRequest has no text field, so forwarding `query` only
    // produced a misleading upstream error.
    assert.doesNotMatch(
      src(),
      /query:\s*body\.query/,
      "worker still forwards `query`, which the upstream schema does not accept",
    );
  });

  it("still forwards the fields the upstream schema does define", () => {
    // required: ['vector']; optional: top_k, namespace, filter,
    // include_metadata, include_vectors. Guards against the fix above having
    // simply deleted the request body.
    const s = src();
    for (const field of ["vector:", "top_k:", "namespace:"]) {
      assert.ok(s.includes(field), `search no longer forwards ${field}`);
    }
  });
});

describe("README documents the real contract", () => {
  it("does not advertise a `query` field for /search", () => {
    const readme = readFileSync(join(root, "README.md"), "utf8");
    const searchBlock = readme.slice(
      readme.indexOf("### `POST /search`"),
      readme.indexOf("### `POST /upsert`"),
    );
    assert.ok(searchBlock.length > 0, "could not locate the /search section");
    assert.doesNotMatch(
      searchBlock,
      /"query":/,
      "README still shows a `query` field, which cannot work upstream",
    );
    assert.match(
      searchBlock,
      /"vector":/,
      "README does not document the required `vector` field",
    );
  });
});

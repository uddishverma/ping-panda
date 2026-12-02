import { test } from "node:test";
import assert from "node:assert/strict";
import { passwordHash, passwordMatches, sameOrigin } from "../src/lib/auth";
test("password hashing uses unique salts and rejects wrong password", () => {
  const a = passwordHash("long safe password");
  assert.notEqual(a, passwordHash("long safe password"));
  assert.ok(passwordMatches("long safe password", a));
  assert.equal(passwordMatches("wrong password", a), false);
});
test("rejects cross-site mutations", () => {
  assert.equal(
    sameOrigin(
      new Request("https://app.example/api", {
        headers: { origin: "https://evil.example" },
      }),
    ),
    false,
  );
  assert.equal(
    sameOrigin(
      new Request("https://app.example/api", {
        headers: { origin: "https://app.example" },
      }),
    ),
    true,
  );
});

test('accepts browser origin matching actual Host when Next rewrites URL',()=>{assert.ok(sameOrigin(new Request('http://localhost:3003/api',{headers:{host:'127.0.0.1:3003',origin:'http://127.0.0.1:3003'}})));});

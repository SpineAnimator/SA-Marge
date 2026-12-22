import test from "node:test";
import assert from "node:assert/strict";
import {createPairingGuard} from "../src/pairing.js";

test("accepts the correct six-digit code once and rejects a second pairing", () => {
  const guard = createPairingGuard("123456");

  assert.equal(guard.paired, false);
  assert.deepEqual(guard.verify("123456"), {status:"paired"});
  assert.equal(guard.paired, true);
  assert.deepEqual(guard.verify("123456"), {status:"already-paired"});
});

test("allows a correct code after fewer than five failed attempts", () => {
  const guard = createPairingGuard("654321");

  assert.deepEqual(guard.verify("000000"), {status:"invalid"});
  assert.deepEqual(guard.verify("111111"), {status:"invalid"});
  assert.deepEqual(guard.verify("222222"), {status:"invalid"});
  assert.deepEqual(guard.verify("333333"), {status:"invalid"});
  assert.deepEqual(guard.verify("654321"), {status:"paired"});
});

test("locks pairing on the fifth incorrect attempt and blocks the real code afterward", () => {
  const guard = createPairingGuard("987654");

  for (let attempt = 0; attempt < 4; attempt++) {
    assert.deepEqual(guard.verify("000000"), {status:"invalid"});
  }
  assert.deepEqual(guard.verify("000000"), {status:"locked"});
  assert.equal(guard.locked, true);
  assert.deepEqual(guard.verify("987654"), {status:"locked"});
  assert.equal(guard.paired, false);
});

test("does not increment failed attempts or expose the code after lockout", () => {
  const guard = createPairingGuard("123123");

  for (let attempt = 0; attempt < 5; attempt++) guard.verify("bad-code");
  const stateBefore = guard.failedAttempts;
  assert.deepEqual(guard.verify("still-wrong"), {status:"locked"});
  assert.deepEqual(guard.verify("123123"), {status:"locked"});
  assert.equal(guard.failedAttempts, stateBefore);
  assert.equal(JSON.stringify(guard), "{}");
});

test("validates the expected code and attempt limit configuration", () => {
  assert.throws(() => createPairingGuard("12345"), /six digits/i);
  assert.throws(() => createPairingGuard("123456", {maxAttempts:0}), /maxAttempts/i);
  assert.throws(() => createPairingGuard("123456", {maxAttempts:100}), /maxAttempts/i);
});

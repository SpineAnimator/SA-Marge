import test from "node:test";
import assert from "node:assert/strict";
import {assertRemoteViewReady} from "../src/remote-view-gate.js";

test("rejects pairing while the required RemoteView connector is disconnected", () => {
  assert.throws(
    () => assertRemoteViewReady({required:true,connected:false,verified:false}),
    error => error.code === "REMOTEVIEW_REQUIRED" && error.status === 503
  );
});

test("rejects a connected but unverified RemoteView session", () => {
  assert.throws(
    () => assertRemoteViewReady({required:true,connected:true,verified:false}),
    error => error.code === "REMOTEVIEW_REQUIRED" && error.status === 503
  );
});

test("rejects missing RemoteView status instead of assuming readiness", () => {
  assert.throws(
    () => assertRemoteViewReady(null),
    error => error.code === "REMOTEVIEW_REQUIRED" && error.status === 503
  );
});

test("accepts only a verified connector identity proof", () => {
  assert.equal(
    assertRemoteViewReady({required:true,connected:true,verified:true,identityProof:"ed25519:verified"}),
    true
  );
});

import {timingSafeEqual} from "node:crypto";

const DEFAULT_MAX_ATTEMPTS = 5;
const MAX_ALLOWED_ATTEMPTS = 10;

export function createPairingGuard(expectedCode, {maxAttempts = DEFAULT_MAX_ATTEMPTS} = {}) {
  if (typeof expectedCode !== "string" || !/^[0-9]{6}$/.test(expectedCode)) {
    throw new TypeError("Expected pairing code must contain exactly six digits");
  }
  if (!Number.isSafeInteger(maxAttempts) || maxAttempts < 1 || maxAttempts > MAX_ALLOWED_ATTEMPTS) {
    throw new RangeError("maxAttempts must be an integer between 1 and 10");
  }

  const expected = Buffer.from(expectedCode, "utf8");
  let failedAttempts = 0;
  let paired = false;
  let locked = false;

  function verify(suppliedCode) {
    if (paired) return {status: "already-paired"};
    if (locked) return {status: "locked"};

    const supplied = Buffer.from(typeof suppliedCode === "string" ? suppliedCode : "", "utf8");
    const matches = supplied.length === expected.length && timingSafeEqual(supplied, expected);

    if (matches) {
      paired = true;
      return {status: "paired"};
    }

    failedAttempts += 1;
    if (failedAttempts >= maxAttempts) {
      locked = true;
      return {status: "locked"};
    }
    return {status: "invalid"};
  }

  const guard = {};
  Object.defineProperties(guard, {
    paired: {get: () => paired},
    locked: {get: () => locked},
    failedAttempts: {get: () => failedAttempts},
    verify: {value: verify}
  });
  return Object.freeze(guard);
}

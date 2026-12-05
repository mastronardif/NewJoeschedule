import assert from "node:assert/strict";
import { test } from "node:test";
import { checkPassword, hashPassword, initials, loginLimiter, readCookie } from "../src/auth.ts";

test("passwords are kept as salted hashes and checked against them", async () => {
  const hash = await hashPassword("correct horse");
  assert.match(hash, /^scrypt\$[\w+/=]+\$[\w+/=]+$/);
  assert.notEqual(hash, await hashPassword("correct horse"));
  assert.equal(await checkPassword("correct horse", hash), true);
  assert.equal(await checkPassword("Correct horse", hash), false);
  assert.equal(await checkPassword("correct horse", null), false);
  assert.equal(await checkPassword("correct horse", "plain text"), false);
});

test("initials come from the first and last names", () => {
  assert.equal(initials("Frank M"), "FM");
  assert.equal(initials("  pat  van der smith "), "PS");
  assert.equal(initials("Cher"), "CH");
  assert.equal(initials(""), "?");
});

test("a cookie is read by name", () => {
  assert.equal(readCookie("a=1; joeschedule_session=abc-123; b=2", "joeschedule_session"), "abc-123");
  assert.equal(readCookie("joeschedule_session_x=1", "joeschedule_session"), null);
  assert.equal(readCookie(undefined, "joeschedule_session"), null);
});

test("the sign-in limit counts wrong passwords per email and clears on success", () => {
  const limiter = loginLimiter(2, 15);
  limiter.failed("a");
  assert.equal(limiter.blocked("a"), false);
  limiter.failed("a");
  assert.equal(limiter.blocked("a"), true);
  assert.equal(limiter.blocked("b"), false);
  limiter.succeeded("a");
  assert.equal(limiter.blocked("a"), false);
});

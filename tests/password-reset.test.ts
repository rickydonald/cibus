import assert from "node:assert/strict";
import test from "node:test";
import {
  isGuestUserId,
  isGeneralUserId,
  isStudentUserId,
  normalizePasswordResetOtp,
  normalizePasswordResetUserId,
  validateResetPassword,
} from "../src/lib/password-reset.ts";

test("normalizes and validates password-reset user IDs", () => {
  assert.equal(normalizePasswordResetUserId(" 23-ucs-001 "), "23-UCS-001");
  assert.equal(normalizePasswordResetUserId("invalid user"), null);
  assert.equal(normalizePasswordResetUserId("x"), null);
});

test("identifies guest accounts that cannot reset passwords", () => {
  assert.equal(isGuestUserId(" guest12 "), true);
  assert.equal(isGuestUserId("23-ucs-001"), false);
  assert.equal(isGuestUserId("staff001"), false);
});

test("tells student IDs from staff, guest and general IDs", () => {
  for (const id of ["21-DCH-008", "25-BBA-FR-003", "24-BBA-FR011", "25-DFM-06", "25-DLVC-08", "25-PGDHRM-17", "24DZO003", " 21-dch-008 "]) {
    assert.equal(isStudentUserId(id), true, id);
  }
  for (const id of ["ENG012", "N21ADM001M", "OFFICIAL02", "COUNTER1", "GUEST101", "9000000000", "1001", ""]) {
    assert.equal(isStudentUserId(id), false, id);
  }
});

test("treats 10-digit mobile-number IDs as general accounts", () => {
  assert.equal(isGeneralUserId("9000000000"), true);
  assert.equal(isGeneralUserId(" 9000000000 "), true);
  for (const id of ["21-DCH-008", "ENG012", "GUEST101", "900000000", "90000000001", "1001", ""]) {
    assert.equal(isGeneralUserId(id), false, id);
  }
});

test("keeps only the first six OTP digits", () => {
  assert.equal(normalizePasswordResetOtp("12a 34-567"), "123456");
});

test("validates reset password length and confirmation", () => {
  assert.match(validateResetPassword("short", "short") ?? "", /between 6 and 128/);
  assert.match(validateResetPassword("new-password", "different") ?? "", /do not match/);
  assert.equal(validateResetPassword("new-password", "new-password"), null);
});

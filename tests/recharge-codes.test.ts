import assert from "node:assert/strict";
import test from "node:test";
import { reservedRechargeCode } from "../src/lib/server/recharge-codes.ts";

test("a reserved amount returns its code", () => {
    assert.equal(reservedRechargeCode(14511), "VNAIRV14511");
});

test("ordinary top-up amounts are not reserved", () => {
    for (const amount of [1, 50, 100, 500, 1000, 14510, 14512]) {
        assert.equal(reservedRechargeCode(amount), null);
    }
});

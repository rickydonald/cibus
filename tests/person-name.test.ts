import assert from "node:assert/strict";
import test from "node:test";
import {
    avatarUrl,
    greetingName,
    normalizePersonName,
    personInitials,
} from "../src/lib/utils/person-name.ts";

test("avatar initials use the first two words of the full name", () => {
    assert.equal(personInitials("RICKY DONALD"), "RD");
    assert.equal(personInitials(null), "");
});

const examples = [
    ["RICKYDONALD", "Rickydonald"],
    ["Dr. S. Martin", "Martin"],
    ["Rev. Fr. Ricky", "Ricky"],
    ["Dr.Judith Vijaya J", "Judith"],
    ["Vijaya Lakshmi", "Vijaya"],
    ["SNEHA S", "Sneha"],
] as const;

for (const [input, expected] of examples) {
    test(`normalizes ${input} for the homepage greeting`, () => {
        assert.equal(greetingName(input), expected);
    });
}

test("handles stacked titles, spacing, and punctuation", () => {
    assert.equal(greetingName("  REV.   DR.   A.  MARIA  "), "Maria");
    assert.equal(greetingName("Ms, Anu"), "Anu");
});

test("preserves readable compound-name punctuation", () => {
    assert.equal(greetingName("ANNE-MARIE JOSE"), "Anne-Marie");
    assert.equal(greetingName("O'NEIL"), "O'Neil");
});

test("formats the complete parsed name using the requested casing", () => {
    const name = "Dr.JUDITH VIJAYA J";

    assert.equal(
        normalizePersonName(name, { casing: "uppercase" }),
        "JUDITH VIJAYA J",
    );
    assert.equal(
        normalizePersonName(name, { casing: "lowercase" }),
        "judith vijaya j",
    );
    assert.equal(
        normalizePersonName(name, { casing: "sentence" }),
        "Judith vijaya j",
    );
    assert.equal(
        normalizePersonName(name, { casing: "title" }),
        "Judith Vijaya J",
    );
});

test("can apply every casing mode to only the parsed given name", () => {
    const name = "Rev. Fr. John Doe";

    assert.equal(
        normalizePersonName(name, { casing: "uppercase", part: "given" }),
        "JOHN",
    );
    assert.equal(
        normalizePersonName(name, { casing: "lowercase", part: "given" }),
        "john",
    );
    assert.equal(
        normalizePersonName(name, { casing: "sentence", part: "given" }),
        "John",
    );
    assert.equal(
        normalizePersonName(name, { casing: "title", part: "given" }),
        "John",
    );
});

test("returns an empty greeting name when no usable name exists", () => {
    assert.equal(greetingName(undefined), "");
    assert.equal(greetingName("  "), "");
    assert.equal(greetingName("Dr."), "");
});

test("avatar URL is stable per user and never contains the raw user ID", () => {
    const url = avatarUrl("23-BCA-123");
    assert.ok(url?.startsWith("https://api.dicebear.com/11.x/notionists-neutral/svg?seed="));
    assert.equal(url, avatarUrl("23-BCA-123"));
    assert.notEqual(url, avatarUrl("23-BCA-124"));
    assert.ok(!url?.includes("23-BCA-123"));
    assert.equal(avatarUrl(null), null);
});

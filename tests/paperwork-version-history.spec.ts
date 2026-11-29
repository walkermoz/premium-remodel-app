import { expect, test } from "@playwright/test";
import { groupPaperworkVersions } from "../lib/paperwork-version-history";

function doc(
  id: string,
  kind = "premium_msa",
  status = "sent",
  supersedesId?: string,
) {
  return { id, status, supersedesId, configuration: { documentKind: kind } };
}
test("only the newest MSA and quote acceptance appear as current", () => {
  const documents = [
    doc("new-msa"),
    doc("new-quote", "current_quote"),
    doc("old-msa", "premium_msa", "completed"),
    doc("old-quote", "current_quote", "completed"),
  ];
  const result = groupPaperworkVersions(documents);
  expect(result.current.map((d) => d.id)).toEqual(["new-msa", "new-quote"]);
  expect(result.history.map((d) => d.id)).toEqual(["old-msa", "old-quote"]);
  expect(documents[2].status).toBe("completed");
});
test("independent custom forms remain current while revisions move into history", () => {
  const result = groupPaperworkVersions([
    doc("revision", "custom", "draft", "original"),
    doc("separate", "custom"),
    doc("original", "custom"),
  ]);
  expect(result.current.map((d) => d.id)).toEqual(["revision", "separate"]);
  expect(result.history.map((d) => d.id)).toEqual(["original"]);
});
test("voiding a replacement reveals the previous live version", () => {
  const result = groupPaperworkVersions([
    doc("canceled", "premium_msa", "void", "original"),
    doc("original"),
  ]);
  expect(result.current.map((d) => d.id)).toEqual(["original"]);
  expect(result.history.map((d) => d.id)).toEqual(["canceled"]);
});
test("revision chains include older ancestors and tolerate malformed cycles", () => {
  const result = groupPaperworkVersions([
    doc("latest", "custom", "sent", "middle"),
    doc("middle", "custom", "void", "old"),
    doc("old", "custom"),
  ]);
  expect(result.current.map((d) => d.id)).toEqual(["latest"]);
  expect(result.history.map((d) => d.id)).toEqual(["middle", "old"]);
  expect(() =>
    groupPaperworkVersions([doc("loop", "custom", "sent", "loop")]),
  ).not.toThrow();
});

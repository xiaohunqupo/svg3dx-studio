import { describe, it } from "vitest";

describe("document query script", () => {
  it("passes scripts/check-document-query.ts", async () => {
    await import("../scripts/check-document-query.ts");
  });
});

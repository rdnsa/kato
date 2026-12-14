import { describe, expect, it } from "vitest";
import { tokenFromScan } from "./qr";

describe("tokenFromScan", () => {
  it("reads the token from a printed report URL", () => {
    expect(tokenFromScan("https://kato.example.id/r/AbC123_-xyz")).toBe("AbC123_-xyz");
    expect(tokenFromScan(" /r/AbC123_-xyz/ ")).toBe("AbC123_-xyz");
  });

  it("rejects anything that is not a report link", () => {
    expect(tokenFromScan("https://evil.example/login")).toBeNull();
    expect(tokenFromScan("https://kato.example.id/r/short")).toBeNull();
    expect(tokenFromScan("https://kato.example.id/r/AbC123_-xyz/extra")).toBeNull();
    expect(tokenFromScan("WIFI:S:campus;;")).toBeNull();
  });
});

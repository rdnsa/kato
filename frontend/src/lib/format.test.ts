import { expect, test } from "vitest";
import { formatPhone } from "./format";

test("formatPhone groups Indonesian numbers and leaves others alone", () => {
  expect(formatPhone("6281333344444")).toBe("+62 813-3334-4444");
  expect(formatPhone("628123456789")).toBe("+62 812-3456-789");
  expect(formatPhone("12345")).toBe("12345");
});

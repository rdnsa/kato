import { describe, expect, it } from "vitest";
import { render, staffOption } from "./application/dispatch";
import { periodRange } from "./application/recap";
import { parseDate } from "./application/time";
import { parsePhone } from "./domain/people";
import { tickets } from "./domain/ticket";
import { DUMMY_PASSWORD_HASH, fromBase64url, hashPassword, signTaskLink, verifyPassword, verifyTaskLink } from "./infrastructure/crypto";
import { checkJpeg } from "./infrastructure/jpeg";
import { parseTelegramUpdate, telegramHtml } from "./infrastructure/telegram";
import { crc32 } from "./infrastructure/xlsx";

describe("crypto", () => {
  it("round-trips passwords and keeps the dummy hash well-formed", async () => {
    const hash = await hashPassword("kata-sandi-panjang");
    expect(await verifyPassword("kata-sandi-panjang", hash)).toBe(true);
    expect(await verifyPassword("salah", hash)).toBe(false);
    expect(fromBase64url(DUMMY_PASSWORD_HASH.split("$")[3]!)?.length).toBe(32);
    expect(await verifyPassword("apa saja", DUMMY_PASSWORD_HASH)).toBe(false);
  });

  it("rejects tampered task links", async () => {
    const id = crypto.randomUUID();
    const token = await signTaskLink("s".repeat(32), id);
    expect(await verifyTaskLink("s".repeat(32), token)).toBe(id);
    expect(await verifyTaskLink("t".repeat(32), token)).toBeNull();
    expect(await verifyTaskLink("s".repeat(32), `${token}x`)).toBeNull();
  });
});

describe("recap periods (WIB)", () => {
  it("uses WIB midnight, Monday weeks and rolls December into January", () => {
    expect(periodRange("day", "2026-12-09")).toEqual(["2026-12-08T17:00:00.000Z", "2026-12-09T17:00:00.000Z"]);
    expect(periodRange("week", "2026-12-09")).toEqual(["2026-12-06T17:00:00.000Z", "2026-12-13T17:00:00.000Z"]);
    expect(periodRange("month", "2026-12-20")).toEqual(["2026-11-30T17:00:00.000Z", "2026-12-31T17:00:00.000Z"]);
    expect(() => parseDate("date", "2026-02-30")).toThrow();
  });
});

describe("messages and fields", () => {
  it("renders known placeholders only and disambiguates repeated names", () => {
    expect(render("Tiket {ticket} di {location} {unknown}", { ticket: "KTO-1", location: "Lt 2" })).toBe("Tiket KTO-1 di Lt 2 {unknown}");
    expect(staffOption("Sri", "6281234567890", false)).toBe("Sri (…7890)");
    expect(parsePhone("0812-3456-7890")).toBe("6281234567890");
  });

  it("escapes Telegram messages, keeps bold and ignores group chats", () => {
    expect(telegramHtml("*Tugas* <b>x</b> & https://k.id/t/a_b_c")).toBe("<b>Tugas</b> &lt;b&gt;x&lt;/b&gt; &amp; https://k.id/t/a_b_c");
    expect(parseTelegramUpdate(JSON.stringify({ message: { text: "/start abc", chat: { id: -5, type: "group" } } }))).toBeNull();
    expect(parseTelegramUpdate("null")).toBeNull();
  });

  it("refuses to accept after the deadline", () => {
    const now = "2026-12-09T03:00:00.000Z";
    const [t] = tickets.submit({ number: "KTO-1", toilet_id: "t", description: "d", report_photo_id: "p", device_hash: "h", client_request_id: "c" }, now);
    tickets.recordValidation(t, ["odor"], "Bersihkan.", now);
    const [a] = tickets.assign(t, "staff", null, null, now);
    tickets.recordNotified(t, a, now, 10);
    expect(() => tickets.accept(t, a, "2026-12-09T03:10:01.000Z")).toThrow("deadline_passed");
  });
});

describe("binary formats", () => {
  it("rejects non-JPEG and tiny photos", () => {
    expect(() => checkJpeg(new Uint8Array([0x89, 0x50, 0x4e, 0x47]))).toThrow();
    const tiny = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 0, 10, 0, 10, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda, 0, 2, 0xff, 0xd9]);
    expect(() => checkJpeg(tiny)).toThrow(expect.objectContaining({ failure: expect.objectContaining({ message: expect.stringContaining("terlalu kecil") }) }));
  });

  it("computes the zip CRC-32", () => {
    expect(crc32(new TextEncoder().encode("123456789")).toString(16)).toBe("cbf43926");
  });
});

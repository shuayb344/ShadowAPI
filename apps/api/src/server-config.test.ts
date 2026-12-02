import { describe, expect, it } from "vitest";

import { getPort } from "./server-config.js";

describe("getPort", () => {
  it("returns 3001 when PORT is undefined", () => {
    expect(getPort({})).toBe(3001);
  });

  it.each([
    ["1", 1],
    ["3001", 3001],
    ["65535", 65535],
    [" 8080 ", 8080],
  ])("parses valid PORT %j as %d", (rawPort, expected) => {
    expect(getPort({ PORT: rawPort })).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "abc",
    "3001px",
    "0",
    "-1",
    "3001.5",
    "65536",
    "999999",
    "0x100",
    "1e3",
  ])("rejects invalid PORT %j", (rawPort) => {
    expect(() => getPort({ PORT: rawPort })).toThrow(
      "PORT must be an integer between 1 and 65535",
    );
  });
});

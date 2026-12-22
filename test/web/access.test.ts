import { describe, expect, it } from "vitest";
import { accessFor, attachment, canSee } from "../../web/lib/access.ts";

const SETTING = "owner@example.com=*, Tim@Example.com=saturday-wash,tim@example.com=other-shop";

describe("access", () => {
  it("gives each person their clients, whatever the case of the address", () => {
    expect(accessFor(SETTING, ["TIM@example.com"])).toEqual(["saturday-wash", "other-shop"]);
    expect(accessFor(SETTING, ["owner@example.com"])).toBe("*");
  });
  it("gives nothing to a stranger, or when the setting is missing or malformed", () => {
    expect(accessFor(SETTING, ["stranger@example.com"])).toEqual([]);
    expect(accessFor(SETTING, [])).toEqual([]);
    expect(accessFor(undefined, ["tim@example.com"])).toEqual([]);
    expect(accessFor("tim@example.com,tim@example.com=,=x,tim@example.com=a=b", ["tim@example.com"])).toEqual([]);
  });
  it("keeps one client out of another's folder", () => {
    expect(canSee(["saturday-wash"], "saturday-wash/One Dollar.mp4")).toBe(true);
    for (const key of ["other/a.mp4", "saturday-wash-2/a.mp4", "saturday-wash/../other/a.mp4", "saturday-wash/", "a.mp4", ""]) {
      expect(canSee(["saturday-wash"], key), key).toBe(false);
    }
    expect(canSee([], "saturday-wash/a.mp4")).toBe(false);
    expect(canSee("*", "other/a.mp4")).toBe(true);
  });
  it("names the download safely", () => {
    expect(attachment(`Tim's "best" é.mp4`)).toBe(
      `attachment; filename="Tim's _best_ _.mp4"; filename*=UTF-8''Tim%27s%20%22best%22%20%C3%A9.mp4`,
    );
  });
});

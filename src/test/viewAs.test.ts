import { describe, it, expect } from "vitest";
import {
  DEMO_MEMBERS,
  DEMO_STATS,
  guestAiReply,
  viewModeAllowsWrite,
} from "@/lib/viewAs";

describe("view-as guest mode guards", () => {
  it("never allows writes", () => {
    expect(viewModeAllowsWrite()).toBe(false);
  });

  it("demo data contains no real-looking personal identifiers", () => {
    for (const m of DEMO_MEMBERS) {
      expect(m.name).toContain("ডেমো");
    }
    expect(DEMO_STATS.members).toBe(DEMO_MEMBERS.length);
  });

  it("blocks meal commands in guest AI with login prompt", () => {
    const r = guestAiReply("কালকে extra lunch চালু করে দাও");
    expect(r.blocked).toBe(true);
    expect(r.reply).toContain("login");
    expect(guestAiReply("আমার lunch off করো").blocked).toBe(true);
  });

  it("answers general questions locally in demo", () => {
    const routine = guestAiReply("আমার পড়ার রুটিন বানাও");
    expect(routine.blocked).toBe(false);
    expect(routine.reply).toContain("রুটিন");
    expect(guestAiReply("hello").blocked).toBe(false);
  });
});

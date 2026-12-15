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

import { sanitizeViewPayload, isViewPayload } from "@/lib/viewAs";

describe("view-as live payload sanitization", () => {
  it("strips phone/telegram/email/auth ids at any depth", () => {
    const dirty = {
      live: true, date: "2026-12-15",
      stats: { lunchOn: 1, dinnerOn: 1, members: 1, notUpdated: 0, monthMeals: 10 },
      extraCounts: [{ label: "গরু", count: 1 }],
      members: [{
        name: "A", roll: "1", lunch: true, dinner: true, updated: true,
        extra: "গরু", extraItems: ["গরু"], monthMeals: 10, due: 100,
        phone: "01xxx", telegram_chat_id: "123", email: "a@b.c",
        user_id: "uuid", id: "uuid2", password: "x", token: "y",
      }],
    };
    const clean = sanitizeViewPayload(dirty) as any;
    const text = JSON.stringify(clean);
    for (const bad of ["phone", "telegram", "email", "user_id", "password", "token", "01xxx", "a@b.c"]) {
      expect(text).not.toContain(bad);
    }
    expect(clean.members[0].name).toBe("A");
    expect(clean.members[0].due).toBe(100);
    expect(isViewPayload(clean)).toBe(true);
    expect(isViewPayload({ live: false })).toBe(false);
    expect(isViewPayload(null)).toBe(false);
  });
});

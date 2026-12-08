import { describe, expect, it } from "vitest";
import {
  NAV_SECTIONS,
  canSeeNavItem,
  isLinkActive,
  visibleNavSections,
  type NavItem,
} from "@/lib/navigation";
import { ENTITY_IDS, type User } from "@/lib/types";
import { adminUser, makeUser, permission, usersReader } from "@/test/users";

function itemById(id: string): NavItem {
  const item = NAV_SECTIONS.flatMap((section) => section.items).find((entry) => entry.id === id);
  if (!item) throw new Error(`missing nav item ${id}`);
  return item;
}

describe("visibleNavSections", () => {
  it("hides empty administrative sections for a user without modules", () => {
    const sections = visibleNavSections(makeUser());
    expect(sections.map((section) => section.id)).toEqual(["home", "intelligence"]);
    expect(sections.find((section) => section.id === "admin")).toBeUndefined();
  });

  it("shows only the granted administrative links", () => {
    const admin = visibleNavSections(usersReader()).find((section) => section.id === "admin");
    expect(admin?.items.map((item) => item.id)).toEqual(["users"]);
  });

  it("shows every administrative link to an admin", () => {
    const admin = visibleNavSections(adminUser()).find((section) => section.id === "admin");
    expect(admin?.items.map((item) => item.id)).toEqual(["users", "roles", "audit", "tags", "settings-general", "settings-integrations"]);
  });
});

describe("canSeeNavItem", () => {
  it("keeps the dashboard visible without an administrative permission", () => {
    expect(canSeeNavItem(makeUser(), itemById("dashboard"))).toBe(true);
  });

  it("shows the pets section to every signed-in user", () => {
    expect(canSeeNavItem(makeUser(), itemById("pets"))).toBe(true);
    expect(isLinkActive("/dashboard/pets/123/edit", "/dashboard/pets")).toBe(true);
  });

  it("hides roles without ROLES.read", () => {
    expect(canSeeNavItem(usersReader(), itemById("roles"))).toBe(false);
    expect(canSeeNavItem(
      makeUser({ permissions: [permission(ENTITY_IDS.ROLES, { read: true })] }),
      itemById("roles"),
    )).toBe(true);
  });

  it("hides audit without AUDIT_EVENTS.read", () => {
    expect(canSeeNavItem(usersReader(), itemById("audit"))).toBe(false);
    expect(canSeeNavItem(
      makeUser({ permissions: [permission(ENTITY_IDS.AUDIT_EVENTS, { read: true })] }),
      itemById("audit"),
    )).toBe(true);
  });

  it("hides settings without SETTINGS.read", () => {
    expect(canSeeNavItem(usersReader(), itemById("settings-general"))).toBe(false);
    expect(canSeeNavItem(
      makeUser({ permissions: [permission(ENTITY_IDS.SETTINGS, { read: true })] }),
      itemById("settings-general"),
    )).toBe(true);
  });
});

describe("isLinkActive", () => {
  it("treats the dashboard as an exact match", () => {
    expect(isLinkActive("/dashboard", "/dashboard")).toBe(true);
    expect(isLinkActive("/dashboard/users", "/dashboard")).toBe(false);
  });

  it("marks nested administrative routes as active", () => {
    expect(isLinkActive("/dashboard/users", "/dashboard/users")).toBe(true);
  });
});

describe("tags navigation", () => {
  it("shows Placas only with TAGS read", () => {
    const item = itemById("tags");
    expect(item).toMatchObject({ kind: "link", href: "/dashboard/tags", label: "Placas" });
    expect(canSeeNavItem(makeUser(), item)).toBe(false);
    expect(canSeeNavItem(makeUser({ permissions: [permission(ENTITY_IDS.TAGS, { create: true })] }), item)).toBe(false);
    expect(canSeeNavItem(makeUser({ permissions: [permission(ENTITY_IDS.TAGS, { read: true })] }), item)).toBe(true);
  });
});

describe("avisos entry", () => {
  it("is visible to any user without a permission", () => {
    const home = visibleNavSections(makeUser()).find((section) => section.id === "home");
    expect(home?.items.map((item) => item.id)).toContain("notifications");
    const item = itemById("notifications");
    expect(item.kind === "link" && item.href).toBe("/dashboard/avisos");
    expect(canSeeNavItem(makeUser(), item)).toBe(true);
  });
});

describe("account type navigation", () => {
  const homeIds = (user: User) =>
    visibleNavSections(user).find((section) => section.id === "home")?.items.map((item) => item.id);

  it("keeps the owner navigation unchanged, with or without accountType", () => {
    const expected = ["dashboard", "pets", "notifications"];
    expect(homeIds(makeUser())).toEqual(expected);
    expect(homeIds(makeUser({ accountType: "owner" }))).toEqual(expected);
  });

  it("gives a vet Mis pacientes and not the owner's pets", () => {
    const vet = makeUser({ accountType: "vet", verified: true });
    expect(homeIds(vet)).toEqual(["dashboard", "patients", "notifications"]);
    const patients = itemById("patients");
    expect(patients).toMatchObject({ kind: "link", href: "/dashboard/pacientes", label: "Mis pacientes" });
    expect(canSeeNavItem(vet, itemById("pets"))).toBe(false);
    expect(canSeeNavItem(makeUser(), patients)).toBe(false);
  });

  it("gives a walker Mis paseos and not the owner's pets", () => {
    const walker = makeUser({ accountType: "walker" });
    expect(homeIds(walker)).toEqual(["dashboard", "walks", "notifications"]);
    expect(itemById("walks")).toMatchObject({ kind: "link", href: "/dashboard/paseos", label: "Mis paseos" });
    expect(canSeeNavItem(walker, itemById("pets"))).toBe(false);
    expect(canSeeNavItem(walker, itemById("patients"))).toBe(false);
  });

  it("still applies permission items to an admin owner", () => {
    const admin = adminUser({ accountType: "owner" });
    expect(canSeeNavItem(admin, itemById("users"))).toBe(true);
  });
});

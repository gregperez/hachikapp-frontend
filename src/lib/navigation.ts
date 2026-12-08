import { canAccess, isFeatureEnabled } from "@/lib/permissions";
import { ENTITY_IDS, type AccountType, type PermissionRequirement, type User } from "@/lib/types";
import {
  Bell,
  Bot,
  ClipboardList,
  LayoutDashboard,
  PawPrint,
  Footprints,
  Stethoscope,
  Plug,
  Settings2,
  Tag,
  ShieldCheck,
  Users,
  type LucideIcon,
} from "lucide-react";

export type NavActionId = "open-ai-chat";

type NavItemBase = {
  id: string;
  label: string;
  icon: LucideIcon;
  requiredPermission?: PermissionRequirement;
  adminOnly?: boolean;
  /** Account types that see the item; omitted means every type. A user without accountType is an owner. */
  accountTypes?: AccountType[];
  featureFlag?: string;
  badge?: string;
};

export type NavLinkItem = NavItemBase & {
  kind: "link";
  href: string;
};

export type NavActionItem = NavItemBase & {
  kind: "action";
  action: NavActionId;
};

export type NavItem = NavLinkItem | NavActionItem;

export type NavSection = {
  id: string;
  label: string;
  items: NavItem[];
};

export const NAV_SECTIONS: NavSection[] = [
  {
    id: "home",
    label: "Inicio",
    items: [
      {
        id: "dashboard",
        kind: "link",
        href: "/dashboard",
        label: "Resumen",
        icon: LayoutDashboard,
      },
      {
        id: "pets",
        kind: "link",
        href: "/dashboard/pets",
        label: "Mis mascotas",
        icon: PawPrint,
        accountTypes: ["owner"],
      },
      {
        id: "patients",
        kind: "link",
        href: "/dashboard/pacientes",
        label: "Mis pacientes",
        icon: Stethoscope,
        accountTypes: ["vet"],
      },
      {
        id: "walks",
        kind: "link",
        href: "/dashboard/paseos",
        label: "Mis paseos",
        icon: Footprints,
        accountTypes: ["walker"],
      },
      {
        id: "notifications",
        kind: "link",
        href: "/dashboard/avisos",
        label: "Avisos",
        icon: Bell,
      },
    ],
  },
  {
    id: "admin",
    label: "Administración",
    items: [
      {
        id: "users",
        kind: "link",
        href: "/dashboard/users",
        label: "Usuarios",
        icon: Users,
        requiredPermission: { entity: ENTITY_IDS.USERS, action: "read" },
      },
      {
        id: "roles",
        kind: "link",
        href: "/dashboard/roles",
        label: "Roles y permisos",
        icon: ShieldCheck,
        requiredPermission: { entity: ENTITY_IDS.ROLES, action: "read" },
      },
      {
        id: "audit",
        kind: "link",
        href: "/dashboard/audit",
        label: "Auditoría",
        icon: ClipboardList,
        requiredPermission: { entity: ENTITY_IDS.AUDIT_EVENTS, action: "read" },
      },
      {
        id: "tags",
        kind: "link",
        href: "/dashboard/tags",
        label: "Placas",
        icon: Tag,
        requiredPermission: { entity: ENTITY_IDS.TAGS, action: "read" },
      },
      {
        id: "settings-general",
        kind: "link",
        href: "/dashboard/settings/general",
        label: "Configuración",
        icon: Settings2,
        requiredPermission: { entity: ENTITY_IDS.SETTINGS, action: "read" },
      },
      {
        id: "settings-integrations",
        kind: "link",
        href: "/dashboard/settings/integrations",
        label: "Integraciones",
        icon: Plug,
        requiredPermission: { entity: ENTITY_IDS.SETTINGS, action: "read" },
      },
    ],
  },
  {
    id: "intelligence",
    label: "Inteligencia",
    items: [
      {
        id: "ai-assistant",
        kind: "action",
        action: "open-ai-chat",
        label: "Asistente IA",
        icon: Bot,
        badge: "Beta",
      },
    ],
  },
];

export function canSeeNavItem(user: User | null | undefined, item: NavItem): boolean {
  if (!isFeatureEnabled(item.featureFlag)) return false;
  if (item.accountTypes && !item.accountTypes.includes(user?.accountType ?? "owner")) return false;
  if (item.adminOnly && !user?.isAdmin) return false;
  return canAccess(user, item.requiredPermission);
}

export function visibleNavSections(user: User | null | undefined): NavSection[] {
  return NAV_SECTIONS
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => canSeeNavItem(user, item)),
    }))
    .filter((section) => section.items.length > 0);
}

export function isLinkActive(pathname: string, href: string): boolean {
  return href === "/dashboard" ? pathname === href : pathname.startsWith(href);
}

export function activeNavLabel(pathname: string, sections: NavSection[]): string | undefined {
  for (const section of sections) {
    for (const item of section.items) {
      if (item.kind === "link" && isLinkActive(pathname, item.href)) return item.label;
    }
  }
  return undefined;
}

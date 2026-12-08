"use client";

import { LoadingState } from "@/components/ui";
import { useOwnerOnly } from "@/lib/access";

/** Every /dashboard/pets page (list, new, detail, edit) is for owners only. */
export default function PetsLayout({ children }: { children: React.ReactNode }) {
  return useOwnerOnly() ? <>{children}</> : <LoadingState />;
}

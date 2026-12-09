"use client";

import { getPublicConfig } from "@/lib/account";
import { DEFAULT_PASSWORD_MIN_LENGTH } from "@/lib/settings";
import { useEffect, useState } from "react";

/**
 * The minimum password length in force, read once from the public config on mount.
 * It is 8 until the answer arrives or when it cannot be read; the server checks it again either way.
 */
export function usePasswordMinLength(): number {
  const [minLength, setMinLength] = useState(DEFAULT_PASSWORD_MIN_LENGTH);

  useEffect(() => {
    let active = true;
    void getPublicConfig().then((config) => {
      if (active) setMinLength(config.passwordMinLength);
    });
    return () => {
      active = false;
    };
  }, []);

  return minLength;
}

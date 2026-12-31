"use client";

import { createAuthClient } from "@neon/auth/next";
import { useEffect } from "react";

export const authClient = createAuthClient();

const identityKey = "pte-core.session-change";

export function notifyAccountChange() {
  try {
    localStorage.setItem(identityKey, String(Date.now()));
  } catch {
    // Storage can be disabled. This tab still needs the new server session.
  }
  location.reload();
}

export function useAccountSync() {
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === identityKey) location.reload();
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) location.reload();
    };
    window.addEventListener("storage", changed);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("storage", changed);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
}

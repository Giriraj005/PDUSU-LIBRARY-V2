"use client";

import { useEffect } from "react";

export default function FirebaseActionRedirect() {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "verifyEmail" && params.get("oobCode")) {
      window.location.replace("/auth/action" + window.location.search);
    }
  }, []);

  return null;
}

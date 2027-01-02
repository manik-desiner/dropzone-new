"use client";
import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Login from "./login";
import { useHub } from "./hub";
import { safeNext } from "@/lib/routes";

// /login and /signup: the same form as the login dialog, on its own page.
// After a successful login the player goes to ?next= (only same-site paths)
// or back to the home page.
export default function AuthPage({ mode }: { mode: "login" | "signup" }) {
  return (
    <Suspense fallback={null}>
      <AuthInner mode={mode} />
    </Suspense>
  );
}

function AuthInner({ mode }: { mode: "login" | "signup" }) {
  const hub = useHub();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get("next"));
  const q = next === "/" ? "" : `?next=${encodeURIComponent(next)}`;

  return (
    <section className="panel authPanel">
      <Login
        initialJoin={mode === "signup"}
        onMode={(join) => {
          // Keep the URL in step with the visible tab: /login <-> /signup.
          router.replace(`${join ? "/signup" : "/login"}${q}`, {
            scroll: false,
          });
        }}
        close={async (ok) => {
          if (!ok) return;
          try {
            await hub.refetch();
          } catch {
            /* the session cookie is already set; navigation still works */
          }
          router.replace(next);
          router.refresh();
        }}
      />
    </section>
  );
}

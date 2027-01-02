"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { history } from "@/app/actions";
import { Entry } from "@/lib/work";
import Profile from "./profile";
import { useHub } from "./hub";

// /profile: account details and the saved-item counts (protected: the server
// page redirects guests to /login?next=/profile).
export default function ProfilePage() {
  const hub = useHub();
  const [rows, store] = useState<Entry[]>([]);

  useEffect(() => {
    if (!hub.user) return;
    let alive = true;
    history()
      .then((list) => {
        if (alive) store(list);
      })
      .catch(() => {
        /* counts stay at the last known values */
      });
    return () => {
      alive = false;
    };
  }, [hub.user]);

  if (!hub.user) {
    return (
      <section>
        <h2>
          <i />
          Profile
        </h2>
        <p className="planNote">
          {hub.loading
            ? "Loading your profile…"
            : "Log in to see and edit your profile."}
        </p>
        {!hub.loading && (
          <Link className="primary mt-5" href="/login?next=%2Fprofile">
            Log in
          </Link>
        )}
      </section>
    );
  }

  return (
    <Profile
      user={{
        name: hub.user.name,
        email: hub.user.email,
        image: hub.user.image,
        createdAt: hub.user.createdAt,
      }}
      rows={rows}
      refetch={hub.refetch}
    />
  );
}

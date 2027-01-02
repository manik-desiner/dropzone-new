"use client";
import { useRouter } from "next/navigation";
import { About, Terms, Privacy } from "./info";

// /about, /terms and /privacy route wrappers around the existing info pages.
export function AboutPage() {
  const router = useRouter();
  return (
    <About
      start={() => router.push("/planner")}
      tools={() => router.push("/#tools")}
    />
  );
}

export function TermsPage() {
  return <Terms />;
}

export function PrivacyPage() {
  return <Privacy />;
}

"use client";

import { ArrowUpRight, Gamepad2, LayoutGrid, UserRound } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import DashboardReadyWardrobe from "@/components/dashboard/DashboardReadyWardrobe";
import styles from "./Dashboard.module.css";

type Section = "overview" | "wardrobe" | "hub";

const sectionLinks = [
  { id: "overview", icon: LayoutGrid, href: "/dashboard" },
  { id: "wardrobe", icon: Gamepad2, href: "/dashboard?wardrobe=open#ready-wardrobe" },
  { id: "hub", icon: UserRound, href: "/dashboard?section=player-hub" },
] as const;

const hubAnchors = new Set([
  "#dashboard-statistics",
  "#dashboard-history",
  "#dashboard-badges",
  "#community-polls",
  "#dashboard-visibility",
]);

function sectionFor(params: URLSearchParams | null, hash: string, wardrobeEnabled: boolean): Section {
  if (wardrobeEnabled && (params?.get("wardrobe") === "open" || hash === "#ready-wardrobe")) return "wardrobe";
  if (hubAnchors.has(hash) || (params?.get("section") === "player-hub" && !hash)) return "hub";
  return "overview";
}

function revealTarget(hash: string) {
  let target: HTMLElement | null;
  try {
    target = document.getElementById(decodeURIComponent(hash.slice(1)));
  } catch {
    return;
  }
  if (!target || !target.closest("[data-dashboard-command-centre]")) return;
  for (let parent: HTMLElement | null = target; parent; parent = parent.parentElement) {
    if (parent instanceof HTMLDetailsElement) parent.open = true;
  }
  target.scrollIntoView?.({ block: "start" });
}

export default function DashboardSections({
  introduction,
  overview,
  hub,
  profileHref,
  wardrobeEnabled,
  copy,
}: {
  introduction: ReactNode;
  overview: ReactNode;
  hub: ReactNode;
  profileHref: string | null;
  wardrobeEnabled: boolean;
  copy: Record<Section, string> & {
    navigation: string;
    dashboard: string;
    publicProfile: string;
    closeWardrobe: string;
    fullWardrobe: string;
  };
}) {
  const params = useSearchParams();
  const [hash, setHash] = useState("");
  const overviewLink = useRef<HTMLAnchorElement>(null);
  const section = sectionFor(params, hash, wardrobeEnabled);

  function selectSection(next: Section, behavior: "push" | "replace" = "push") {
    const url = new URL(window.location.href);
    url.searchParams.delete("section");
    url.searchParams.delete("wardrobe");
    url.hash = "";
    if (next === "hub") url.searchParams.set("section", "player-hub");
    if (next === "wardrobe") {
      url.searchParams.set("wardrobe", "open");
      url.hash = "ready-wardrobe";
    }
    if (url.href !== window.location.href) {
      if (behavior === "replace") window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    }
    setHash(url.hash);
    if (next !== section) window.scrollTo({ top: 0, behavior: "instant" });
  }

  useEffect(() => {
    const syncHash = () => setHash(window.location.hash);
    syncHash();
    window.addEventListener("hashchange", syncHash);
    window.addEventListener("popstate", syncHash);
    return () => {
      window.removeEventListener("hashchange", syncHash);
      window.removeEventListener("popstate", syncHash);
    };
  }, [params]);

  useEffect(() => {
    if (!hash || hash === "#ready-wardrobe") return;
    const frame = window.requestAnimationFrame(() => revealTarget(hash));
    return () => window.cancelAnimationFrame(frame);
  }, [section, hash]);

  return (
    <div className={styles.shell}>
      <nav aria-label={copy.navigation} className={styles.rail}>
        <p className={styles.railLabel}>{copy.dashboard}</p>
        <div className={styles.navigation}>
          {sectionLinks.filter(({ id }) => wardrobeEnabled || id !== "wardrobe").map(({ id, icon: Icon, href }) => (
            <Link
              key={id}
              ref={id === "overview" ? overviewLink : undefined}
              href={href}
              prefetch={false}
              aria-current={section === id ? "page" : undefined}
              onNavigate={(event) => {
                event.preventDefault();
                selectSection(id);
              }}
            >
              <Icon aria-hidden size={16} />
              <span>{copy[id]}</span>
            </Link>
          ))}
        </div>
        {profileHref && (
          <Link href={profileHref} prefetch={false} className={styles.publicProfile}>
            {copy.publicProfile} <ArrowUpRight aria-hidden size={15} />
          </Link>
        )}
      </nav>
      <div className={styles.content} data-dashboard-view={section}>
        <div hidden={section !== "overview"} className={styles.introduction}>
          {introduction}
        </div>
        {wardrobeEnabled && (
          <div hidden={section === "hub"}>
            <DashboardReadyWardrobe
              mode={section === "wardrobe" ? "wardrobe" : "overview"}
              labels={{ title: copy.wardrobe, close: copy.closeWardrobe, full: copy.fullWardrobe }}
              active={section !== "hub"}
              onOpen={() => selectSection("wardrobe")}
              onClose={() => {
                selectSection("overview", "replace");
                window.requestAnimationFrame(() => overviewLink.current?.focus({ preventScroll: true }));
              }}
            />
          </div>
        )}
        <div hidden={section !== "overview"}>{overview}</div>
        <div hidden={section !== "hub"}>{hub}</div>
      </div>
    </div>
  );
}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/600.css";
import "@fontsource/rozha-one/400.css";
import "./index.css";
import type { Me } from "@shared/api";
import { clearCache, preload, useApi, usePath } from "@/lib/client";
import { Cover, Link, LoadState, Page } from "@/components/common";
import { Group } from "@/components/Group";
import { Home } from "@/components/Home";
import { Landing } from "@/components/Landing";
import { People } from "@/components/People";
import { SpendingPage } from "@/components/SpendingPage";
import { Join, Setup } from "@/components/SignIn";

const GROUP_PATH = /^\/g\/([\w-]+)$/;

function App() {
  const path = usePath();
  const { data: me, error, reload } = useApi<Me>("/me");
  const signedOut = error?.status === 401;
  async function userChanged(): Promise<void> {
    clearCache();
    await reload();
  }

  if (path === "/join") return <Join onSignedIn={userChanged} />;
  if (path === "/setup") return <Setup onSignedIn={userChanged} />;
  if (signedOut) return <Landing />;
  if (!me) return <><Cover title="Hisaab" /><Page><LoadState error={error} retry={reload} /></Page></>;
  if (path === "/") return <Home me={me} />;
  if (path === "/people") return <People me={me} onRenamed={reload} onSignedOut={userChanged} />;
  if (path === "/spending") return <SpendingPage me={me} />;
  const group = GROUP_PATH.exec(path);
  if (group) return <Group key={group[1]} id={group[1]!} me={me} />;
  return <><Cover title="Page not found" /><Page><Link href="/" className="underline">Back to your groups</Link></Page></>;
}

// Static pages are served over http too, so move to https before anything is sent.
if (import.meta.env.PROD && location.protocol === "http:" && location.hostname !== "localhost")
  location.protocol = "https:";
else {
  // Ask for the page's data together with /me instead of after it.
  const group = GROUP_PATH.exec(location.pathname);
  if (location.pathname === "/") preload("/home");
  else if (group) preload(`/groups/${group[1]}`);
  createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
}

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/mukta/400.css";
import "@fontsource/mukta/600.css";
import "@fontsource/rozha-one/400.css";
import "./index.css";
import type { Me } from "@shared/api";
import { useApi, usePath } from "@/lib/client";
import { Cover, Link, LoadState, Page } from "@/components/common";
import { Group } from "@/components/Group";
import { Home } from "@/components/Home";
import { Landing } from "@/components/Landing";
import { People } from "@/components/People";
import { SpendingPage } from "@/components/SpendingPage";
import { Join, Setup } from "@/components/SignIn";

function App() {
  const path = usePath();
  const { data: me, error, reload } = useApi<Me>("/me");
  const signedOut = error?.status === 401;

  if (path === "/join") return <Join onSignedIn={reload} />;
  if (path === "/setup") return <Setup onSignedIn={reload} />;
  if (signedOut) return <Landing />;
  if (!me) return <><Cover title="Hisaab" /><Page><LoadState error={error} retry={reload} /></Page></>;
  if (path === "/") return <Home me={me} />;
  if (path === "/people") return <People me={me} onSignedOut={reload} />;
  if (path === "/spending") return <SpendingPage me={me} />;
  const group = /^\/g\/([\w-]+)$/.exec(path);
  if (group) return <Group key={group[1]} id={group[1]!} me={me} />;
  return <><Cover title="Page not found" /><Page><Link href="/" className="underline">Back to your groups</Link></Page></>;
}

// Static pages are served over http too, so move to https before anything is sent.
if (import.meta.env.PROD && location.protocol === "http:" && location.hostname !== "localhost")
  location.protocol = "https:";
else createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);

import { useState } from "react";
import {
  LayoutDashboardIcon,
  MessagesSquareIcon,
  SlidersHorizontalIcon,
  ScaleIcon,
  ShieldCheckIcon,
} from "lucide-react";
import type { Id } from "../convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Toaster } from "@/components/ui/sonner";
import { OverviewView } from "./views/Overview";
import { TranscriptsView } from "./views/Transcripts";
import { EvaluationView } from "./views/Evaluation";
import { CriteriaView } from "./views/Criteria";
import { ValidationView } from "./views/Validation";

export type View =
  | { name: "overview" }
  | { name: "transcripts" }
  | { name: "evaluation"; evaluationId: Id<"evaluations"> }
  | { name: "criteria" }
  | { name: "validation" };

const JUDGE_MODEL = import.meta.env.VITE_JUDGE_MODEL ?? "claude-sonnet-4-5";

const NAV: { key: View["name"]; label: string; icon: typeof ScaleIcon }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboardIcon },
  { key: "transcripts", label: "Transcripts", icon: MessagesSquareIcon },
  { key: "criteria", label: "Criteria", icon: SlidersHorizontalIcon },
  { key: "validation", label: "Judge validation", icon: ScaleIcon },
];

export default function App() {
  const [view, setView] = useState<View>({ name: "overview" });
  const topLevel = view.name === "evaluation" ? "transcripts" : view.name;

  return (
    <TooltipProvider delay={250}>
      <div className="flex h-screen overflow-hidden bg-background">
        <aside className="flex w-60 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
          <div className="flex items-center gap-2.5 px-4 py-4">
            <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <ShieldCheckIcon className="size-4.5" />
            </div>
            <div className="leading-tight">
              <div className="font-heading text-sm font-semibold text-foreground">
                Domu Eval Studio
              </div>
              <div className="text-xs text-muted-foreground">
                Voice-agent quality &amp; evals
              </div>
            </div>
          </div>

          <nav className="flex flex-col gap-0.5 px-2 py-2">
            {NAV.map((item) => {
              const active = topLevel === item.key;
              const Icon = item.icon;
              return (
                <button
                  key={item.key}
                  onClick={() => setView({ name: item.key } as View)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors",
                    active
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
                  )}
                >
                  <Icon className="size-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="mt-auto border-t px-4 py-3">
            <div className="text-xs text-muted-foreground">Judge model</div>
            <div className="font-mono text-xs text-foreground">{JUDGE_MODEL}</div>
            <div className="text-xs text-muted-foreground">temperature 0</div>
          </div>
        </aside>

        <main className="flex-1 overflow-y-auto">
          {view.name === "overview" && <OverviewView navigate={setView} />}
          {view.name === "transcripts" && <TranscriptsView navigate={setView} />}
          {view.name === "evaluation" && (
            <EvaluationView evaluationId={view.evaluationId} navigate={setView} />
          )}
          {view.name === "criteria" && <CriteriaView />}
          {view.name === "validation" && <ValidationView navigate={setView} />}
        </main>
      </div>
      <Toaster position="bottom-right" />
    </TooltipProvider>
  );
}

import { ChevronDown } from "lucide-react";
import { useState } from "react";

import { REFLECTION_PILL_LABEL, reflectionSteps } from "@/lib/pi/mind";
import type { PiUIMessage } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

/**
 * The collapsed, optional reflection left behind Pi's reply. Tapping it softly unfolds
 * the steps Pi took while thinking (and the research sources when Pi searched live).
 */
export function PiReflectionPill({ message }: { message: PiUIMessage }) {
  const [open, setOpen] = useState(false);
  const research = message.parts.find((part) => part.type === "data-sources");
  const query = research && research.type === "data-sources" ? research.data.query : "";
  const sourceCount = research && research.type === "data-sources" ? research.data.results.length : 0;
  const steps = reflectionSteps(Boolean(research));

  return (
    <div className="pi-reflection animate-rise">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="pi-reflection-pill"
      >
        <span aria-hidden="true">🪷</span>
        <span>{REFLECTION_PILL_LABEL}</span>
        <ChevronDown
          className={cn("size-3.5 transition-transform duration-300", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      <div className="pi-reflection-panel" data-open={open}>
        <div>
          <div className="pi-reflection-body">
            <ul className="flex flex-col gap-1.5">
              {steps.map((step) => (
                <li
                  key={step}
                  className="flex items-start gap-2 text-xs leading-relaxed text-[#f5ead2]/80"
                >
                  <span
                    className="mt-[0.42rem] size-1.5 shrink-0 rounded-full bg-sanctuary-gold/70"
                    aria-hidden="true"
                  />
                  <span>{step}</span>
                </li>
              ))}
            </ul>
            {query && (
              <p className="mt-2 text-[0.7rem] italic text-[#f5ead2]/55">
                Researched “{query}” across {sourceCount} real {sourceCount === 1 ? "source" : "sources"}.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

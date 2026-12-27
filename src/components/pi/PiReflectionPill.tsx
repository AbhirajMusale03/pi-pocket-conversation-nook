import { ChevronDown, ExternalLink, Globe } from "lucide-react";
import { useState } from "react";

import { REFLECTION_PILL_LABEL, reflectionSteps } from "@/lib/pi/mind";
import { googleSearchUrl } from "@/lib/pi/search";
import type { PiUIMessage } from "@/lib/pi/types";
import { cn } from "@/lib/utils";

function cleanTitle(title: string, fallback: string) {
  const clean = title.replace(/\s+/g, " ").trim();
  return clean || fallback;
}

function hostOf(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/**
 * The collapsed, optional reflection left behind Pi's reply. Tapping it softly unfolds
 * the steps Pi took while thinking, or only the clean Google Search activity and
 * retrieved Google links when Pi searched live.
 */
export function PiReflectionPill({ message }: { message: PiUIMessage }) {
  const [open, setOpen] = useState(false);
  const research = message.parts.find((part) => part.type === "data-sources");
  const query = research && research.type === "data-sources" ? research.data.query : "";
  const results =
    research && research.type === "data-sources"
      ? research.data.results.filter((r) => /^https?:\/\//i.test(r.url))
      : [];
  const sourceCount = results.length;
  const steps = reflectionSteps(Boolean(research));
  const hasLinks = sourceCount > 0;
  const providerStatus = message.parts.find((part) => part.type === "data-providerStatus");
  const skipped =
    providerStatus && providerStatus.type === "data-providerStatus" ? providerStatus.data.skipped : [];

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
            {research ? (
              <div className="flex flex-col gap-2">
                <p className="flex items-center gap-1.5 font-serif text-[0.68rem] uppercase tracking-[0.16em] text-sanctuary-gold/85">
                  <Globe className="size-3" aria-hidden="true" />
                  Google Search
                </p>
                {query && (
                  <p className="flex items-start gap-2 text-xs leading-relaxed text-[#fdf4dd]/90">
                    <span className="mt-px shrink-0 text-sanctuary-gold/70" aria-hidden="true">
                      🔍
                    </span>
                    <span className="min-w-0 break-words">{query}</span>
                  </p>
                )}
              </div>
            ) : (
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
            )}
            {hasLinks && (
              <div className="mt-3 border-t border-sanctuary-gold/20 pt-2.5">
                <p className="flex items-center gap-1.5 font-serif text-[0.68rem] uppercase tracking-[0.16em] text-sanctuary-gold/85">
                  <Globe className="size-3" aria-hidden="true" />
                  From the web
                </p>
                <ol className="mt-2 flex flex-col gap-1.5">
                  {results.map((result, index) => {
                    const host = hostOf(result.url);
                    return (
                      <li key={`${result.url}-${index}`} className="min-w-0">
                        <a
                          href={result.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="pi-source-link group flex items-start gap-2 rounded-lg px-2 py-1.5 text-xs leading-snug text-[#fdf4dd]/90 transition-colors hover:bg-sanctuary-gold/10 hover:text-[#fff8e7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sanctuary-gold/60"
                        >
                          <span className="mt-px w-4 shrink-0 text-[0.65rem] text-sanctuary-gold/70">
                            {index + 1}.
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-medium underline decoration-sanctuary-gold/35 underline-offset-2 group-hover:decoration-sanctuary-gold/80">
                              {cleanTitle(result.title, result.source || host)}
                            </span>
                            <span className="mt-0.5 block truncate text-[0.65rem] italic text-[#f5ead2]/50">
                              {result.source || host}
                            </span>
                          </span>
                          <ExternalLink
                            className="mt-0.5 size-3 shrink-0 text-sanctuary-gold/55 transition-colors group-hover:text-sanctuary-gold"
                            aria-hidden="true"
                          />
                        </a>
                      </li>
                    );
                  })}
                </ol>
                {query && (
                  <a
                    href={googleSearchUrl(query)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-sanctuary-gold/25 px-2.5 py-1 text-[0.68rem] italic text-[#f5ead2]/75 transition-colors hover:border-sanctuary-gold/50 hover:text-[#fdf4dd] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sanctuary-gold/60"
                  >
                    <Globe className="size-3" aria-hidden="true" />
                    See more on Google
                  </a>
                )}
              </div>
            )}
            {skipped.length > 0 && (
              <div className="mt-3 border-t border-sanctuary-gold/20 pt-2.5">
                <p className="flex items-center gap-1.5 font-serif text-[0.68rem] uppercase tracking-[0.16em] text-sanctuary-gold/85">
                  <Globe className="size-3" aria-hidden="true" />
                  Provider fallback
                </p>
                <ul className="mt-2 flex flex-col gap-1.5">
                  {skipped.map((skip, index) => (
                    <li
                      key={`${skip.provider}-${skip.model}-${index}`}
                      className="flex items-start gap-2 text-xs leading-relaxed text-[#f5ead2]/80"
                    >
                      <span className="mt-px shrink-0" aria-hidden="true">
                        ⚠️
                      </span>
                      <span className="min-w-0 break-words">
                        {skip.provider} · {skip.model} skipped —{" "}
                        {skip.status > 0 ? `HTTP ${skip.status}` : "no HTTP response (network)"}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

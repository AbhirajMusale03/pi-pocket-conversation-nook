"use client";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { UIMessage } from "ai";
import { ArrowDownIcon, DownloadIcon } from "lucide-react";
import type { ComponentProps } from "react";
import { useCallback, useEffect, useRef } from "react";
import { StickToBottom, useStickToBottomContext } from "use-stick-to-bottom";

export type ConversationProps = ComponentProps<typeof StickToBottom>;

export const Conversation = ({ className, ...props }: ConversationProps) => (
  <StickToBottom
    className={cn("relative flex-1 overflow-y-hidden", className)}
    initial="smooth"
    resize="smooth"
    role="log"
    {...props}
  />
);

export type ConversationContentProps = ComponentProps<
  typeof StickToBottom.Content
>;

export const ConversationContent = ({
  className,
  ...props
}: ConversationContentProps) => (
  <StickToBottom.Content
    className={cn("flex flex-col gap-8 p-4", className)}
    {...props}
  />
);

export type ConversationEmptyStateProps = ComponentProps<"div"> & {
  title?: string;
  description?: string;
  icon?: React.ReactNode;
};

export const ConversationEmptyState = ({
  className,
  title = "No messages yet",
  description = "Start a conversation to see messages here",
  icon,
  children,
  ...props
}: ConversationEmptyStateProps) => (
  <div
    className={cn(
      "flex size-full flex-col items-center justify-center gap-3 p-8 text-center",
      className
    )}
    {...props}
  >
    {children ?? (
      <>
        {icon && <div className="text-muted-foreground">{icon}</div>}
        <div className="space-y-1">
          <h3 className="font-medium text-sm">{title}</h3>
          {description && (
            <p className="text-muted-foreground text-sm">{description}</p>
          )}
        </div>
      </>
    )}
  </div>
);

const PI_SCROLL_REQUEST_EVENT = "pi:scroll-to-bottom-request";
export type PiScrollBehavior = "instant" | "smooth";

/** Asks the conversation to reach the bottom (instant jump on open, smooth glide on new words). */
export const requestPiScrollToBottom = (behavior: PiScrollBehavior = "smooth") => {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<PiScrollBehavior>(PI_SCROLL_REQUEST_EVENT, { detail: behavior }));
};

/** Smoothly scrolls the chat to the very bottom when `signal` changes or a direct scroll request arrives. */
export const ScrollToBottomOnSignal = ({ signal = 0 }: { signal?: number }) => {
  const { scrollToBottom, scrollRef } = useStickToBottomContext();
  const scrollToBottomRef = useRef(scrollToBottom);
  const requestFrame = useRef(0);
  scrollToBottomRef.current = scrollToBottom;

  // An empty chat shows the welcome screen, which can be taller than the phone.
  // Keep its top in view instead of scrolling the heading up under the header.
  const scrollToLatest = useCallback((behavior: PiScrollBehavior = "smooth") => {
    const element = scrollRef.current;
    if (element?.querySelector(".pi-welcome")) {
      element.scrollTo({ top: 0, behavior });
      return;
    }
    if (behavior === "instant" && element) {
      element.scrollTop = element.scrollHeight;
    }
    void scrollToBottomRef.current({ animation: behavior });
  }, [scrollRef]);

  useEffect(() => {
    if (signal === 0) return;
    let inner = 0;
    const outer = window.requestAnimationFrame(() => {
      inner = window.requestAnimationFrame(() => {
        scrollToLatest();
      });
    });
    return () => {
      window.cancelAnimationFrame(outer);
      window.cancelAnimationFrame(inner);
    };
  }, [signal, scrollToLatest]);

  // Coalesce direct requests (for example typing in the isolated composer) into one frame.
  useEffect(() => {
    const onRequest = (event: Event) => {
      if (requestFrame.current) return;
      const behavior = (event as CustomEvent<PiScrollBehavior>).detail ?? "smooth";
      requestFrame.current = window.requestAnimationFrame(() => {
        requestFrame.current = 0;
        scrollToLatest(behavior);
      });
    };

    window.addEventListener(PI_SCROLL_REQUEST_EVENT, onRequest);
    return () => {
      window.removeEventListener(PI_SCROLL_REQUEST_EVENT, onRequest);
      window.cancelAnimationFrame(requestFrame.current);
    };
  }, [scrollToLatest]);

  return null;
};

export type ConversationScrollButtonProps = ComponentProps<typeof Button>;

export const ConversationScrollButton = ({
  className,
  ...props
}: ConversationScrollButtonProps) => {
  const { isAtBottom, scrollToBottom } = useStickToBottomContext();

  const handleScrollToBottom = useCallback(() => {
    scrollToBottom();
  }, [scrollToBottom]);

  return (
    !isAtBottom && (
      <Button
        className={cn(
          "absolute bottom-4 left-[50%] translate-x-[-50%] rounded-full dark:bg-background dark:hover:bg-muted",
          className
        )}
        onClick={handleScrollToBottom}
        size="icon"
        type="button"
        variant="outline"
        {...props}
      >
        <ArrowDownIcon className="size-4" />
      </Button>
    )
  );
};

const getMessageText = (message: UIMessage): string =>
  message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("");

export type ConversationDownloadProps = Omit<
  ComponentProps<typeof Button>,
  "onClick"
> & {
  messages: UIMessage[];
  filename?: string;
  formatMessage?: (message: UIMessage, index: number) => string;
};

const defaultFormatMessage = (message: UIMessage): string => {
  const roleLabel =
    message.role.charAt(0).toUpperCase() + message.role.slice(1);
  return `**${roleLabel}:** ${getMessageText(message)}`;
};

export const messagesToMarkdown = (
  messages: UIMessage[],
  formatMessage: (
    message: UIMessage,
    index: number
  ) => string = defaultFormatMessage
): string => messages.map((msg, i) => formatMessage(msg, i)).join("\n\n");

export const ConversationDownload = ({
  messages,
  filename = "conversation.md",
  formatMessage = defaultFormatMessage,
  className,
  children,
  ...props
}: ConversationDownloadProps) => {
  const handleDownload = useCallback(() => {
    const markdown = messagesToMarkdown(messages, formatMessage);
    const blob = new Blob([markdown], { type: "text/markdown" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  }, [messages, filename, formatMessage]);

  return (
    <Button
      className={cn(
        "absolute top-4 right-4 rounded-full dark:bg-background dark:hover:bg-muted",
        className
      )}
      onClick={handleDownload}
      size="icon"
      type="button"
      variant="outline"
      {...props}
    >
      {children ?? <DownloadIcon className="size-4" />}
    </Button>
  );
};

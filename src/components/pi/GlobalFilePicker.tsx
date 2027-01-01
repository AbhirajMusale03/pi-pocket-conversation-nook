import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  type ChangeEvent,
  type PropsWithChildren,
} from "react";

export type GlobalFilePickOptions = {
  /** Same format as an HTML file input `accept` attribute. */
  accept?: string;
  multiple?: boolean;
  /** The tapped element. The input is placed over it so WebView hit-testing hits a real input. */
  trigger?: HTMLElement | null;
};

type GlobalFilePickerValue = {
  pickFiles: (options?: GlobalFilePickOptions) => Promise<File[]>;
  /** Opens the picker from a touch event; the later synthetic click is ignored. */
  pickFilesFromTouch: (trigger: HTMLElement | null, options?: GlobalFilePickOptions) => Promise<File[]>;
};

const GlobalFilePickerContext = createContext<GlobalFilePickerValue | null>(null);

/** Window in which a touch open absorbs the synthetic click that mobile browsers fire after it. */
export const TOUCH_CLICK_DEDUPE_MS = 450;

/** Moves the mounted input over the tapped element so the touch lands on a real file input. */
function alignInputToTrigger(input: HTMLInputElement, trigger: HTMLElement | null): void {
  if (!trigger || typeof trigger.getBoundingClientRect !== "function") return;
  const rect = trigger.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;
  input.style.left = `${Math.round(rect.left)}px`;
  input.style.top = `${Math.round(rect.top)}px`;
  input.style.width = `${Math.round(rect.width)}px`;
  input.style.height = `${Math.round(rect.height)}px`;
}

/**
 * One app-wide file picker for every screen (chat, settings, profile…).
 * It keeps a real mounted file input outside `display: none`, so Android WebView
 * hands the tap to the native `onShowFileChooser` bridge and the system photo/document
 * picker opens from anywhere in the app.
 */
export function GlobalFilePickerProvider({ children }: PropsWithChildren) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resolverRef = useRef<((files: File[]) => void) | null>(null);
  const lastTouchOpenRef = useRef(0);

  const openInput = useCallback(
    (options: GlobalFilePickOptions, fromTouch: boolean): Promise<File[]> => {
      const input = inputRef.current;
      // A new pick cancels any older pending one cleanly.
      resolverRef.current?.([]);
      resolverRef.current = null;
      if (!input) return Promise.resolve<File[]>([]);

      input.accept = options.accept ?? "";
      input.multiple = options.multiple ?? false;
      // Place the input inside the tap zone so WebView lets a direct tap through,
      // and clear any previous pick so choosing the same file again still fires change.
      alignInputToTrigger(input, options.trigger ?? null);
      try {
        input.value = "";
      } catch {
        // Some WebViews lock the value setter; clicking still opens the picker.
      }
      if (fromTouch) lastTouchOpenRef.current = Date.now();

      return new Promise<File[]>((resolve) => {
        resolverRef.current = resolve;
        try {
          // Called synchronously inside the tap gesture so Android opens the picker at once.
          input.click();
        } catch {
          resolverRef.current = null;
          resolve([]);
        }
        // If the WebView swallowed the programmatic click, tapping the aligned input
        // still opens the native chooser through the change/cancel handlers below.
      });
    },
    [],
  );

  const pickFiles = useCallback(
    (options: GlobalFilePickOptions = {}) => {
      // A click right after a touch open is the same gesture, not a second request.
      if (Date.now() - lastTouchOpenRef.current < TOUCH_CLICK_DEDUPE_MS && resolverRef.current) {
        return Promise.resolve<File[]>([]);
      }
      return openInput(options, false);
    },
    [openInput],
  );

  const pickFilesFromTouch = useCallback(
    (trigger: HTMLElement | null, options: GlobalFilePickOptions = {}) =>
      openInput({ ...options, trigger }, true),
    [openInput],
  );

  const handleChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    try {
      event.currentTarget.value = "";
    } catch {
      // Ignore locked value setters.
    }
    try {
      event.currentTarget.style.left = "0px";
      event.currentTarget.style.top = "0px";
      event.currentTarget.style.width = "";
      event.currentTarget.style.height = "";
    } catch {
      // Ignore style locks.
    }
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(picked);
  }, []);

  // Modern WebViews fire `cancel` when the user closes the native picker.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const handleCancel = () => {
      const resolve = resolverRef.current;
      resolverRef.current = null;
      resolve?.([]);
    };
    input.addEventListener("cancel", handleCancel);
    return () => input.removeEventListener("cancel", handleCancel);
  }, []);

  const value = useMemo(() => ({ pickFiles, pickFilesFromTouch }), [pickFiles, pickFilesFromTouch]);

  return (
    <GlobalFilePickerContext.Provider value={value}>
      {children}
      {/* Mounted and invisible (not display:none) so Android WebView accepts the picker. */}
      <input
        ref={inputRef}
        type="file"
        data-pi-global-file-input=""
        aria-hidden="true"
        tabIndex={-1}
        onChange={handleChange}
        className="pointer-events-none fixed left-0 top-0 size-px opacity-0"
      />
    </GlobalFilePickerContext.Provider>
  );
}

export function useGlobalFilePicker(): GlobalFilePickerValue {
  const context = useContext(GlobalFilePickerContext);
  if (!context) {
    throw new Error("useGlobalFilePicker must be used within GlobalFilePickerProvider");
  }
  return context;
}

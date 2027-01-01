import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  type ChangeEvent,
  type PropsWithChildren,
} from "react";

export type GlobalFilePickOptions = {
  /** Same format as an HTML file input `accept` attribute. */
  accept?: string;
  multiple?: boolean;
};

type GlobalFilePickerValue = {
  pickFiles: (options?: GlobalFilePickOptions) => Promise<File[]>;
};

const GlobalFilePickerContext = createContext<GlobalFilePickerValue | null>(null);

/**
 * One app-wide file picker for every screen (chat, settings, profile…).
 * It keeps a real mounted file input outside `display: none`, so Android WebView
 * hands the tap to the native `onShowFileChooser` bridge and the system photo/document
 * picker opens from anywhere in the app.
 */
export function GlobalFilePickerProvider({ children }: PropsWithChildren) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const resolverRef = useRef<((files: File[]) => void) | null>(null);

  const pickFiles = useCallback((options: GlobalFilePickOptions = {}) => {
    const input = inputRef.current;
    // A new pick cancels any older pending one cleanly.
    resolverRef.current?.([]);
    resolverRef.current = null;
    if (!input) return Promise.resolve<File[]>([]);

    input.accept = options.accept ?? "";
    input.multiple = options.multiple ?? false;
    // Clear any previous pick so choosing the same file again still fires change.
    try {
      input.value = "";
    } catch {
      // Some WebViews lock the value setter; clicking still opens the picker.
    }

    return new Promise<File[]>((resolve) => {
      resolverRef.current = resolve;
      try {
        // Called synchronously inside the tap gesture so Android opens the picker at once.
        input.click();
      } catch {
        resolverRef.current = null;
        resolve([]);
      }
    });
  }, []);

  const handleChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const picked = event.currentTarget.files ? Array.from(event.currentTarget.files) : [];
    try {
      event.currentTarget.value = "";
    } catch {
      // Ignore locked value setters.
    }
    const resolve = resolverRef.current;
    resolverRef.current = null;
    resolve?.(picked);
  }, []);

  const value = useMemo(() => ({ pickFiles }), [pickFiles]);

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

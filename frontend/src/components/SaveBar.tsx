import { Save, Undo2 } from "lucide-react";
import { useEffect } from "react";
import { Alert, Button } from "./ui";

/** Show save progress and warn before leaving an unfinished edit. */
export function SaveBar({
  dirty,
  saving,
  saved,
  invalid,
  error,
  undo,
  save,
  id,
}: {
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  invalid: boolean;
  error?: string;
  undo: () => void;
  save?: () => void;
  id: "plan" | "savings";
}) {
  useEffect(() => {
    if (!dirty && !invalid) {
      return;
    }
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, invalid]);
  let status = saved ? "Saved on PC" : "";
  if (saving) {
    status = "Saving…";
  } else if (invalid) {
    status = "Check entries";
  } else if (dirty) {
    status = "Unsaved edits";
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span id={`${id}-status`} role="status" className="text-sm text-muted">
        {status}
      </span>
      <Button
        id={id === "plan" ? "undo-plan" : "savings-undo"}
        disabled={saving || (!dirty && !invalid)}
        onClick={undo}
      >
        <Undo2 size={15} aria-hidden />
        Undo edits
      </Button>
      <Button
        id={id === "plan" ? "save-plan" : "savings-save"}
        primary
        type={save ? "button" : "submit"}
        disabled={saving || invalid || !dirty}
        onClick={save}
      >
        <Save size={15} aria-hidden />
        Save on PC
      </Button>
      {error && <Alert>{error}</Alert>}
    </div>
  );
}

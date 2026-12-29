import type { ReactNode, RefObject } from "react";
import { Button } from "../components/ui";

/** Share keyboard submission and navigation across input pages. */
export function Section({
  children,
  section,
  submit,
  back,
  pending,
}: {
  children: ReactNode;
  section: RefObject<HTMLFormElement | null>;
  submit: () => Promise<void>;
  back: () => void;
  pending: boolean;
}) {
  return (
    <form
      ref={section}
      onSubmit={(event) => {
        event.preventDefault();
        if (!pending) {
          void submit();
        }
      }}
    >
      {children}
      <div className="mt-5 flex justify-between gap-2 border-t border-line pt-4">
        <Button disabled={pending} onClick={back}>
          Back
        </Button>
        <Button primary type="submit" disabled={pending}>
          Continue
        </Button>
      </div>
    </form>
  );
}

/** Announce errors that involve multiple fields or rows. */
export function SectionError({ errors }: { errors: unknown[] }) {
  return (
    errors.length > 0 && (
      <p role="alert" data-section-error tabIndex={-1} className="mt-3 text-sm text-red-700">
        {errors.join(" ")}
      </p>
    )
  );
}

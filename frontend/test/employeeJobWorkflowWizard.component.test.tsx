import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  EmployeeLanguageContext,
  translate,
  type EmployeeLanguage,
} from "../src/features/employee-portal/i18n";
import EmployeeJobWorkflowWizard, {
  type EmployeeWorkflowWizardStep,
} from "../src/features/jobs/components/EmployeeJobWorkflowWizard";

afterEach(cleanup);

const steps: EmployeeWorkflowWizardStep[] = [
  { id: "gps", label: "GPS Verification", status: "not-started" },
  { id: "before", label: "Before Maintenance Photos", status: "not-started" },
  { id: "work", label: "Maintenance Work", status: "not-started" },
  { id: "after", label: "After Maintenance Photos", status: "not-started" },
  { id: "review", label: "Review & Complete", status: "needs-attention" },
];

function renderWizard({
  jobId = "job-1",
  language = "en",
  beforeSaved = false,
  gpsVerified = true,
  navigationLocked = false,
}: {
  jobId?: string;
  language?: EmployeeLanguage;
  beforeSaved?: boolean;
  gpsVerified?: boolean;
  navigationLocked?: boolean;
} = {}) {
  const onHold = vi.fn();
  const onComplete = vi.fn();
  const view = render(
    <EmployeeLanguageContext.Provider
      value={{
        language,
        setLanguage: vi.fn(),
        t: (key, values) => translate(language, key, values),
      }}
    >
      <EmployeeJobWorkflowWizard
        enabled
        jobId={jobId}
        steps={steps}
        canContinue={(stepId) =>
          (stepId !== "gps" || gpsVerified) &&
          (stepId !== "before" || beforeSaved)
        }
        continueBlockedMessages={{
          gps: "Verify your location before proceeding.",
          before: "Save all three Before photos to continue to Perform Work.",
        }}
        continueBlockedMessage="Save all three Before photos to continue to Perform Work."
        navigationLocked={navigationLocked}
        navigationLockedMessage="Wait for the photo upload to finish before changing steps or putting the job on hold."
        onHold={onHold}
        holdDisabled={false}
        holdPending={false}
        onComplete={onComplete}
        completeDisabled={false}
      >
        <div>
          <label htmlFor="gps-note">GPS evidence</label>
          <input id="gps-note" defaultValue="captured" />
        </div>
        <p>Persisted Before photo slots</p>
        <div>
          <p>Existing work details</p>
          <label htmlFor="materials-draft">Material draft</label>
          <input id="materials-draft" defaultValue="" />
          <label htmlFor="workers-draft">Additional worker draft</label>
          <input id="workers-draft" defaultValue="" />
        </div>
        <p>Persisted After photo slots</p>
        <p>Completion review</p>
      </EmployeeJobWorkflowWizard>
    </EmployeeLanguageContext.Provider>,
  );
  return { ...view, onHold, onComplete };
}

describe("EmployeeJobWorkflowWizard", () => {
  it("blocks Step 1 continuation until GPS verification succeeds", () => {
    renderWizard({ gpsVerified: false });

    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen.getByText("Verify your location before proceeding."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Before Maintenance Photos: Not started",
      }).hasAttribute("disabled"),
    ).toBe(true);
  });

  it("shows only the active step, the step count, and position-based progress", () => {
    const { container } = renderWizard();

    expect(
      screen.getByRole("heading", { name: "GPS Verification" }),
    ).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe(
      "1",
    );
    expect(screen.getByRole("progressbar").getAttribute("aria-valuemax")).toBe(
      "5",
    );
    expect(
      within(screen.getByRole("list", { name: "Workflow steps" }))
        .getAllByRole("button")
        .map((button) => button.getAttribute("aria-label")?.split(":")[0]),
    ).toEqual([
      "GPS Verification",
      "Before Maintenance Photos",
      "Maintenance Work",
      "After Maintenance Photos",
      "Review & Complete",
    ]);
    expect(screen.getByText("GPS evidence")).toBeTruthy();
    expect(
      screen.getByText("Persisted Before photo slots").closest("[hidden]"),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    const actionButtons = screen.getByRole("button", { name: "Pause" })
      .parentElement;
    expect(
      Array.from(actionButtons?.querySelectorAll("button") ?? []).map((button) =>
        button.textContent?.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["Previous", "Pause", "Next"]);
    expect(actionButtons?.className).toContain(
      "grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]",
    );
    expect(
      (screen.getByRole("button", { name: "Previous" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(container.querySelector(".fixed.inset-x-0.bottom-0")).toBeTruthy();
  });

  it("blocks continuation until the existing Before-photo persistence gate is met", async () => {
    const user = userEvent.setup();
    const { rerender } = renderWizard();
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(
      screen.getByRole("heading", { name: "Before Maintenance Photos" }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", {
        name: "Continue Work",
      }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      screen.getByText(
        "Save all three Before photos to continue to Perform Work.",
      ),
    ).toBeTruthy();
    expect(
      screen.getByText("Existing work details").closest("[hidden]"),
    ).toBeTruthy();

    rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeJobWorkflowWizard
          enabled
          jobId="job-1"
          steps={steps}
          canContinue={() => true}
          continueBlockedMessage="Save all three Before photos to continue to Perform Work."
          navigationLocked={false}
          navigationLockedMessage="Wait for the photo upload to finish before changing steps or putting the job on hold."
          holdDisabled={false}
          holdPending={false}
        >
          <div>
            <label htmlFor="gps-note">GPS evidence</label>
            <input id="gps-note" defaultValue="captured" />
          </div>
          <p>Persisted Before photo slots</p>
          <div>
            <p>Existing work details</p>
            <label htmlFor="materials-draft">Material draft</label>
            <input id="materials-draft" defaultValue="" />
            <label htmlFor="workers-draft">Additional worker draft</label>
            <input id="workers-draft" defaultValue="" />
          </div>
          <p>Persisted After photo slots</p>
          <p>Completion review</p>
        </EmployeeJobWorkflowWizard>
      </EmployeeLanguageContext.Provider>,
    );
    await user.click(screen.getByRole("button", { name: "Continue Work" }));
    expect(
      screen.getByRole("heading", { name: "Maintenance Work" }),
    ).toBeTruthy();
  });

  it("keeps step content mounted and returns focus to the new heading", async () => {
    const user = userEvent.setup();
    renderWizard({ beforeSaved: true });

    const note = screen.getByRole("textbox", { name: "GPS evidence" });
    await user.clear(note);
    await user.type(note, "GPS confirmed");
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("heading", { name: "Before Maintenance Photos" }),
    ).toBe(document.activeElement);

    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(
      (screen.getByRole("textbox", {
        name: "GPS evidence",
      }) as HTMLInputElement).value,
    ).toBe("GPS confirmed");
  });

  it("preserves material and worker drafts and allows Review with incomplete After photos", async () => {
    const user = userEvent.setup();
    renderWizard({ beforeSaved: true });

    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Continue Work" }));
    expect(
      screen.getByRole("heading", {
        name: "Maintenance Work",
      }),
    ).toBeTruthy();
    await user.type(screen.getByRole("textbox", { name: "Material draft" }), "Filter");
    await user.type(screen.getByRole("textbox", { name: "Additional worker draft" }), "Helper");
    await user.click(screen.getByRole("button", { name: "Take After Photos" }));
    expect(
      screen.getByRole("heading", { name: "After Maintenance Photos" }),
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Review & Complete" }));
    expect(
      screen.getByRole("heading", { name: "Review & Complete" }),
    ).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(
      screen.getByRole("heading", {
        name: "Maintenance Work",
      }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("textbox", {
        name: "Material draft",
      }) as HTMLInputElement).value,
    ).toBe("Filter");
    expect(
      (screen.getByRole("textbox", {
        name: "Additional worker draft",
      }) as HTMLInputElement).value,
    ).toBe("Helper");
  });

  it("does not allow direct navigation beyond visited steps", async () => {
    const user = userEvent.setup();
    renderWizard({ beforeSaved: true });

    const futureStep = screen.getAllByRole("button", {
      name: "Review & Complete: Needs attention",
    });
    expect(futureStep.every((button) => (button as HTMLButtonElement).disabled))
      .toBe(true);

    await user.click(screen.getByRole("button", { name: "Next" }));
    const beforeStep = screen.getAllByRole("button", {
      name: "Before Maintenance Photos: In progress",
    });
    await user.click(beforeStep[0]);
    expect(
      screen.getByRole("heading", { name: "Before Maintenance Photos" }),
    ).toBeTruthy();
  });

  it("locks navigation during photo finalization and restarts at GPS for another job", async () => {
    const user = userEvent.setup();
    const view = renderWizard({ beforeSaved: true, navigationLocked: true });

    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (screen.getByRole("button", {
        name: "Previous",
      }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      screen.getByText(
        "Wait for the photo upload to finish before changing steps or putting the job on hold.",
      ),
    ).toBeTruthy();

    view.rerender(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeJobWorkflowWizard
          enabled
          jobId="job-2"
          steps={steps}
          canContinue={() => true}
          navigationLocked={false}
          navigationLockedMessage="Wait for the photo upload to finish before changing steps or putting the job on hold."
          onHold={view.onHold}
          holdDisabled={false}
          holdPending={false}
        >
          <div>
            <label htmlFor="gps-note">GPS evidence</label>
            <input id="gps-note" defaultValue="captured" />
          </div>
          <p>Persisted Before photo slots</p>
          <div>
            <p>Existing work details</p>
            <label htmlFor="materials-draft">Material draft</label>
            <input id="materials-draft" defaultValue="" />
            <label htmlFor="workers-draft">Additional worker draft</label>
            <input id="workers-draft" defaultValue="" />
          </div>
          <p>Persisted After photo slots</p>
          <p>Completion review</p>
        </EmployeeJobWorkflowWizard>
      </EmployeeLanguageContext.Provider>,
    );
    expect(
      screen.getByRole("heading", { name: "GPS Verification" }),
    ).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: "Next" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(
      screen.getByRole("heading", { name: "Before Maintenance Photos" }),
    ).toBeTruthy();
  });

  it("renders translated step guidance in Tamil", () => {
    renderWizard({ language: "ta" });

    expect(screen.getByText("மொத்தம் 5 படிகளில் 1-ஆம் படி")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "அடுத்தது" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("progressbar").getAttribute("aria-valuetext"),
    ).toBe("மொத்தம் 5 படிகளில் 1-ஆம் படி");
  });

  it("keeps aligned secondary Pause and primary completion actions on Review", async () => {
    const user = userEvent.setup();
    const { onComplete } = renderWizard({ beforeSaved: true });

    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(screen.getByRole("button", { name: "Continue Work" }));
    await user.click(screen.getByRole("button", { name: "Take After Photos" }));
    await user.click(screen.getByRole("button", { name: "Review & Complete" }));

    const actionButtons = screen.getByRole("button", { name: "Pause" })
      .parentElement;
    expect(
      Array.from(actionButtons?.querySelectorAll("button") ?? []).map((button) =>
        button.textContent?.replace(/\s+/g, " ").trim(),
      ),
    ).toEqual(["Previous", "Pause", "Complete Job"]);
    await user.click(screen.getByRole("button", { name: "Complete Job" }));
    expect(onComplete).toHaveBeenCalledTimes(1);
  });

  it("renders all content without wizard controls when used outside the employee wizard", () => {
    render(
      <EmployeeLanguageContext.Provider
        value={{
          language: "en",
          setLanguage: vi.fn(),
          t: (key, values) => translate("en", key, values),
        }}
      >
        <EmployeeJobWorkflowWizard
          jobId="admin-job"
          steps={steps}
          canContinue={() => true}
          navigationLocked={false}
          navigationLockedMessage="Wait for the photo upload to finish before changing steps or putting the job on hold."
        >
          <p>GPS panel</p>
          <p>Before panel</p>
          <div>
            <p>Work panel</p>
            <p>Materials panel</p>
          </div>
          <p>After panel</p>
          <p>Review panel</p>
        </EmployeeJobWorkflowWizard>
      </EmployeeLanguageContext.Provider>,
    );

    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(screen.queryByRole("button", { name: "Next" })).toBeNull();
    expect(screen.getByText("GPS panel")).toBeTruthy();
    expect(screen.getByText("Review panel")).toBeTruthy();
  });
});

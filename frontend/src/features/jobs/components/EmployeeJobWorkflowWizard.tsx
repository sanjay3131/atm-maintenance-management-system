import {
  Children,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CircleAlert,
  CircleCheck,
  LoaderCircle,
  Pause,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  employeeLanguageClasses,
  useEmployeeLanguage,
  type EmployeeTranslationKey,
} from "@/features/employee-portal/i18n";

export type EmployeeWorkflowStepId =
  | "gps"
  | "before"
  | "work"
  | "materials-workers"
  | "after"
  | "review";

export type EmployeeWorkflowStepStatus =
  | "not-started"
  | "in-progress"
  | "completed"
  | "needs-attention";

export interface EmployeeWorkflowWizardStep {
  id: EmployeeWorkflowStepId;
  label: EmployeeTranslationKey;
  status: EmployeeWorkflowStepStatus;
}

interface EmployeeJobWorkflowWizardProps {
  enabled?: boolean;
  jobId: string;
  steps: EmployeeWorkflowWizardStep[];
  children: ReactNode;
  canContinue: (stepId: EmployeeWorkflowStepId) => boolean;
  continueBlockedMessage?: EmployeeTranslationKey;
  navigationLocked: boolean;
  navigationLockedMessage: EmployeeTranslationKey;
  onHold?: () => void;
  holdDisabled?: boolean;
  holdDisabledMessage?: EmployeeTranslationKey;
  holdPending?: boolean;
}

function getStatusLabel(
  status: EmployeeWorkflowStepStatus,
): EmployeeTranslationKey {
  switch (status) {
    case "completed":
      return "Completed";
    case "in-progress":
      return "In progress";
    case "needs-attention":
      return "Needs attention";
    default:
      return "Not started";
  }
}

export default function EmployeeJobWorkflowWizard({
  enabled = false,
  jobId,
  steps,
  children,
  canContinue,
  continueBlockedMessage,
  navigationLocked,
  navigationLockedMessage,
  onHold,
  holdDisabled,
  holdDisabledMessage,
  holdPending,
}: EmployeeJobWorkflowWizardProps) {
  const { t, language } = useEmployeeLanguage();
  const [navigation, setNavigation] = useState({
    jobId,
    activeIndex: 0,
    visitedThrough: 0,
  });
  const headingRef = useRef<HTMLHeadingElement>(null);
  const previousNavigationRef = useRef({ jobId, activeIndex: 0 });
  const activeIndex = navigation.jobId === jobId ? navigation.activeIndex : 0;
  const visitedThrough =
    navigation.jobId === jobId ? navigation.visitedThrough : 0;
  const activeStep = steps[activeIndex];
  const stepCount = steps.length;
  const stepContents = Children.toArray(children);
  const isHoldDisabled = holdDisabled ?? true;
  const isHoldPending = holdPending ?? false;
  const stepCounter = t("Step {current} of {total}", {
    current: activeIndex + 1,
    total: stepCount,
  });
  const canAdvance = canContinue(activeStep.id);
  const navigationMessage = navigationLocked
    ? navigationLockedMessage
    : !canAdvance
      ? continueBlockedMessage
      : undefined;
  const footerMessage = navigationMessage ?? holdDisabledMessage;

  useEffect(() => {
    const previous = previousNavigationRef.current;
    if (previous.jobId === jobId && previous.activeIndex !== activeIndex) {
      headingRef.current?.focus();
    }
    previousNavigationRef.current = { jobId, activeIndex };
  }, [activeIndex, jobId]);

  if (!enabled) {
    return <>{stepContents}</>;
  }

  const selectStep = (index: number) => {
    if (
      navigationLocked ||
      index > visitedThrough ||
      index === activeIndex ||
      !steps.slice(0, index).every((step) => canContinue(step.id))
    ) {
      return;
    }
    setNavigation((current) => ({
      jobId,
      activeIndex: current.jobId === jobId ? index : 0,
      visitedThrough: current.jobId === jobId ? current.visitedThrough : 0,
    }));
  };

  const goPrevious = () => {
    if (navigationLocked || activeIndex === 0) return;
    setNavigation((current) => ({
      jobId,
      activeIndex: current.jobId === jobId ? current.activeIndex - 1 : 0,
      visitedThrough: current.jobId === jobId ? current.visitedThrough : 0,
    }));
  };

  const goNext = () => {
    if (navigationLocked || !canAdvance || activeIndex >= stepCount - 1) {
      return;
    }
    setNavigation((current) => {
      const currentIndex = current.jobId === jobId ? current.activeIndex : 0;
      const nextIndex = currentIndex + 1;
      return {
        jobId,
        activeIndex: nextIndex,
        visitedThrough: Math.max(
          current.jobId === jobId ? current.visitedThrough : 0,
          nextIndex,
        ),
      };
    });
  };

  return (
    <div className="min-w-0">
      <header className="space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-primary sm:hidden">
              {stepCounter}
            </p>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="mt-1 break-words text-xl font-semibold tracking-tight focus-visible:outline-none sm:mt-0 sm:text-2xl [overflow-wrap:anywhere]"
            >
              {t(activeStep.label)}
            </h2>
          </div>
          <p className="hidden shrink-0 text-sm font-medium text-muted-foreground sm:block">
            {stepCounter}
          </p>
        </div>

        <div
          role="progressbar"
          aria-label={t("Workflow progress")}
          aria-valuemin={1}
          aria-valuemax={stepCount}
          aria-valuenow={activeIndex + 1}
          aria-valuetext={stepCounter}
          className="h-2 overflow-hidden rounded-full bg-muted"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
            style={{ width: `${((activeIndex + 1) / stepCount) * 100}%` }}
          />
        </div>

        <ol className="hidden grid-cols-3 gap-2 sm:grid lg:grid-cols-6">
          {steps.map((step, index) => {
            const isCurrent = index === activeIndex;
            const isAvailable = index <= visitedThrough;
            const prerequisitesMet = steps
              .slice(0, index)
              .every((previousStep) => canContinue(previousStep.id));
            const status =
              isCurrent && step.status === "not-started"
                ? "in-progress"
                : step.status;
            return (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  aria-label={`${t(step.label)}: ${t(getStatusLabel(status))}`}
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={!isAvailable || !prerequisitesMet || navigationLocked}
                  onClick={() => selectStep(index)}
                  className={`flex min-h-14 w-full min-w-0 items-start gap-2 rounded-md p-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed ${
                    isCurrent
                      ? "bg-primary/10 text-primary"
                      : isAvailable
                        ? "bg-muted/50 hover:bg-muted"
                        : "bg-muted/30 text-muted-foreground"
                  }`}
                >
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-background text-xs font-semibold">
                    {status === "completed" ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block break-words font-medium leading-5 [overflow-wrap:anywhere]">
                      {t(step.label)}
                    </span>
                    <span className="mt-0.5 block text-xs leading-4 text-muted-foreground">
                      {t(getStatusLabel(status))}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>

        <ol
          className="grid grid-cols-6 gap-1 sm:hidden"
          aria-label={t("Workflow steps")}
        >
          {steps.map((step, index) => {
            const isCurrent = index === activeIndex;
            const isAvailable = index <= visitedThrough;
            const prerequisitesMet = steps
              .slice(0, index)
              .every((previousStep) => canContinue(previousStep.id));
            const status =
              isCurrent && step.status === "not-started"
                ? "in-progress"
                : step.status;
            return (
              <li key={step.id} className="min-w-0">
                <button
                  type="button"
                  aria-label={`${t(step.label)}: ${t(getStatusLabel(status))}`}
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={!isAvailable || !prerequisitesMet || navigationLocked}
                  onClick={() => selectStep(index)}
                  className={`grid min-h-11 w-full place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed ${
                    isCurrent ? "bg-primary text-primary-foreground" : "bg-muted"
                  }`}
                >
                  {status === "completed" ? (
                    <CircleCheck className="size-4" aria-hidden="true" />
                  ) : status === "needs-attention" ? (
                    <CircleAlert className="size-4" aria-hidden="true" />
                  ) : (
                    <span className="text-xs font-semibold">{index + 1}</span>
                  )}
                  <span className="sr-only">{t(step.label)}</span>
                </button>
              </li>
            );
          })}
        </ol>
      </header>

      <div className="mt-5 min-w-0">
        {steps.map((step, index) => (
          <div key={step.id} hidden={index !== activeIndex}>
            {stepContents[index]}
          </div>
        ))}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/90 bg-white/95 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-[0_-8px_24px_rgba(15,23,42,0.08)] backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95">
        <div className="mx-auto w-full max-w-3xl space-y-2">
          {footerMessage && (
            <p
              id="employee-wizard-navigation-guidance"
              role="status"
              className="break-words text-center text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]"
            >
              {t(footerMessage)}
            </p>
          )}
          <div className="grid min-w-0 grid-cols-2 gap-2 sm:flex sm:items-center">
            <Button
              type="button"
              variant="outline"
              className={`min-h-12 min-w-0 whitespace-normal ${
                activeIndex === 0 || activeIndex === stepCount - 1
                  ? "col-span-2 sm:col-span-1"
                  : ""
              }`}
              disabled={activeIndex === 0 || navigationLocked}
              onClick={goPrevious}
            >
              <ArrowLeft aria-hidden="true" />
              {t("Previous")}
            </Button>
            {activeIndex < stepCount - 1 && (
              <Button
                type="button"
                className="min-h-12 min-w-0 whitespace-normal"
                disabled={!canAdvance || navigationLocked}
                aria-describedby={
                  navigationMessage
                    ? "employee-wizard-navigation-guidance"
                    : undefined
                }
                onClick={goNext}
              >
                {t("Next")}
                <ArrowRight aria-hidden="true" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className={employeeLanguageClasses(
                language,
                "col-span-2 min-h-11 w-full sm:col-span-1 sm:ml-auto sm:w-auto",
                "col-span-2 min-h-11 h-auto w-full whitespace-normal py-2 leading-5 sm:col-span-1 sm:ml-auto sm:w-auto",
              )}
              disabled={isHoldDisabled || isHoldPending || !onHold}
              aria-busy={isHoldPending}
              onClick={onHold}
            >
              {isHoldPending ? (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              ) : (
                <Pause aria-hidden="true" />
              )}
              {t(isHoldPending ? "Putting job on hold..." : "Put Job On Hold")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

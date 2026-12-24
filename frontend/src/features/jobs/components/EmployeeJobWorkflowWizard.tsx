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
  LoaderCircle,
  Pause,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  useEmployeeLanguage,
  type EmployeeTranslationKey,
} from "@/features/employee-portal/i18n";

export type EmployeeWorkflowStepId =
  | "gps"
  | "before"
  | "work"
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
  jobTitle?: string;
  jobSubtitle?: string;
  steps: EmployeeWorkflowWizardStep[];
  children: ReactNode;
  canContinue: (stepId: EmployeeWorkflowStepId) => boolean;
  continueBlockedMessage?: EmployeeTranslationKey;
  continueBlockedMessages?: Partial<
    Record<EmployeeWorkflowStepId, EmployeeTranslationKey>
  >;
  navigationLocked: boolean;
  navigationLockedMessage: EmployeeTranslationKey;
  onHold?: () => void;
  holdDisabled?: boolean;
  holdDisabledMessage?: EmployeeTranslationKey;
  holdPending?: boolean;
  onComplete?: () => void;
  completeDisabled?: boolean;
  completePending?: boolean;
  completeDisabledMessage?: EmployeeTranslationKey;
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

function getShortStepLabel(
  stepId: EmployeeWorkflowStepId,
): EmployeeTranslationKey {
  switch (stepId) {
    case "gps":
      return "GPS";
    case "before":
      return "Before";
    case "work":
      return "Maintenance";
    case "after":
      return "After";
    case "review":
      return "Complete";
  }
}

function getContinueLabel(
  stepId: EmployeeWorkflowStepId,
): EmployeeTranslationKey {
  switch (stepId) {
    case "before":
      return "Continue Work";
    case "work":
      return "Take After Photos";
    case "after":
      return "Review & Complete";
    default:
      return "Next";
  }
}

export default function EmployeeJobWorkflowWizard({
  enabled = false,
  jobId,
  jobTitle,
  jobSubtitle,
  steps,
  children,
  canContinue,
  continueBlockedMessage,
  continueBlockedMessages,
  navigationLocked,
  navigationLockedMessage,
  onHold,
  holdDisabled,
  holdDisabledMessage,
  holdPending,
  onComplete,
  completeDisabled = true,
  completePending = false,
  completeDisabledMessage,
}: EmployeeJobWorkflowWizardProps) {
  const { t } = useEmployeeLanguage();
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
  const continueLabel = getContinueLabel(activeStep.id);
  const canAdvance = canContinue(activeStep.id);
  const activeContinueBlockedMessage =
    continueBlockedMessages?.[activeStep.id] ?? continueBlockedMessage;
  const navigationMessage = navigationLocked
    ? navigationLockedMessage
    : !canAdvance
      ? activeContinueBlockedMessage
      : undefined;
  const isReviewStep = activeStep.id === "review";
  const footerMessage = isReviewStep
    ? completeDisabledMessage
    : navigationMessage ?? holdDisabledMessage;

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
    <div className="min-w-0 pb-[calc(8rem+env(safe-area-inset-bottom))]">
      <header className="-mx-3 sticky top-16 z-20 border-b border-slate-200 bg-white/95 px-3 py-3 shadow-sm backdrop-blur-sm dark:border-slate-800 dark:bg-slate-950/95 sm:-mx-4 sm:px-4">
        <div className="mx-auto max-w-3xl">
          <div className="mb-3 flex min-w-0 items-center justify-between gap-3">
            <div className="min-w-0">
              {jobTitle && (
                <p className="truncate text-sm font-semibold text-slate-950 dark:text-slate-100">
                  {jobTitle}
                </p>
              )}
              {jobSubtitle && (
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                  {jobSubtitle}
                </p>
              )}
            </div>
            <span className="shrink-0 text-xs font-medium tabular-nums text-slate-600 dark:text-slate-300">
              {stepCounter}
            </span>
          </div>

          <ol className="grid grid-cols-5 gap-1" aria-label={t("Workflow steps")}>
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
              <li key={step.id} className="relative min-w-0">
                {index > 0 && (
                  <span
                    aria-hidden="true"
                    className={`absolute left-[-50%] right-1/2 top-3.5 h-0.5 ${
                      index <= activeIndex
                        ? "bg-emerald-500"
                        : "bg-slate-200 dark:bg-slate-700"
                    }`}
                  />
                )}
                <button
                  type="button"
                  aria-label={`${t(step.label)}: ${t(getStatusLabel(status))}`}
                  aria-current={isCurrent ? "step" : undefined}
                  disabled={!isAvailable || !prerequisitesMet || navigationLocked}
                  onClick={() => selectStep(index)}
                  className="relative z-10 flex min-h-12 w-full min-w-0 flex-col items-center justify-start rounded-md text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
                >
                  <span
                    className={`grid size-7 shrink-0 place-items-center rounded-full border-2 text-[10px] font-bold transition-colors ${
                      status === "completed"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : isCurrent
                          ? "border-[#1261d8] bg-[#1261d8] text-white ring-4 ring-blue-100 dark:ring-blue-950"
                          : status === "needs-attention"
                            ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                            : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400"
                    }`}
                  >
                    {status === "completed" ? (
                      <Check className="size-4" aria-hidden="true" />
                    ) : status === "needs-attention" ? (
                      <CircleAlert className="size-3.5" aria-hidden="true" />
                    ) : (
                      index + 1
                    )}
                  </span>
                  <span
                    className={`mt-1 max-w-full truncate text-[10px] font-semibold leading-4 ${
                      isCurrent
                        ? "text-blue-700 dark:text-blue-300"
                        : status === "completed"
                          ? "text-emerald-700 dark:text-emerald-300"
                          : "text-slate-500 dark:text-slate-400"
                    }`}
                  >
                    {t(getShortStepLabel(step.id))}
                  </span>
                </button>
              </li>
            );
          })}
          </ol>

          <div
            role="progressbar"
            aria-label={t("Workflow progress")}
            aria-valuemin={1}
            aria-valuemax={stepCount}
            aria-valuenow={activeIndex + 1}
            aria-valuetext={stepCounter}
            className="mt-2 h-1 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
          >
            <div
              className="h-full rounded-full bg-[#1261d8] transition-[width] duration-200 motion-reduce:transition-none"
              style={{ width: `${((activeIndex + 1) / stepCount) * 100}%` }}
            />
          </div>
        </div>
      </header>

      <div className="mt-5 min-w-0">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="sr-only focus-visible:outline-none"
        >
          {t(activeStep.label)}
        </h2>
        {steps.map((step, index) => (
          <div key={step.id} hidden={index !== activeIndex}>
            {stepContents[index]}
          </div>
        ))}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-[0_-6px_20px_rgba(15,23,42,0.08)] dark:border-slate-800 dark:bg-slate-950">
        <div className="mx-auto w-full max-w-3xl space-y-2">
          {footerMessage && (
            <p
              id="employee-wizard-navigation-guidance"
              role="status"
              className="line-clamp-2 break-words text-center text-xs leading-5 text-muted-foreground [overflow-wrap:anywhere]"
            >
              {t(footerMessage)}
            </p>
          )}
          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="min-h-12 min-w-0 whitespace-nowrap px-2 text-sm sm:px-4"
              aria-label={t("Previous")}
              disabled={activeIndex === 0 || navigationLocked}
              onClick={goPrevious}
            >
              <ArrowLeft aria-hidden="true" />
              <span className="truncate">{t("Previous")}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              className="min-h-12 min-w-0 whitespace-nowrap border-slate-300 px-2 text-sm text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 sm:px-3"
              disabled={isHoldDisabled || isHoldPending || !onHold}
              aria-busy={isHoldPending}
              onClick={onHold}
            >
              {isHoldPending ? (
                <LoaderCircle className="animate-spin" aria-hidden="true" />
              ) : (
                <Pause aria-hidden="true" />
              )}
              <span className="truncate">
                {t(isHoldPending ? "Putting job on hold..." : "Pause")}
              </span>
            </Button>
            {isReviewStep ? (
              <Button
                type="button"
                className="min-h-12 min-w-0 whitespace-nowrap px-2 text-sm sm:px-4"
                disabled={
                  completeDisabled ||
                  completePending ||
                  navigationLocked ||
                  !onComplete
                }
                aria-busy={completePending}
                aria-describedby={
                  completeDisabledMessage
                    ? "employee-wizard-navigation-guidance"
                    : undefined
                }
                onClick={onComplete}
              >
                {completePending ? (
                  <LoaderCircle className="animate-spin" aria-hidden="true" />
                ) : (
                  <Check aria-hidden="true" />
                )}
                <span className="truncate">{t("Complete Job")}</span>
              </Button>
            ) : (
              <Button
                type="button"
                className="min-h-12 min-w-0 whitespace-nowrap px-2 text-sm sm:px-4"
                disabled={!canAdvance || navigationLocked}
                aria-describedby={
                  navigationMessage
                    ? "employee-wizard-navigation-guidance"
                    : undefined
                }
                onClick={goNext}
              >
                <span className="truncate">{t(continueLabel)}</span>
                <ArrowRight aria-hidden="true" />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

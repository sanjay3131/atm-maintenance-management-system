import * as React from "react";
import { Eye, EyeOff } from "lucide-react";
import { cn } from "cn";

type PasswordInputProps = Omit<React.ComponentProps<"input">, "type"> & {
  toggleClassName?: string;
  hidePasswordLabel?: string;
  showPasswordLabel?: string;
};

const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, disabled, toggleClassName, hidePasswordLabel = "Hide password", showPasswordLabel = "Show password", ...props }, ref) => {
    const [isVisible, setIsVisible] = React.useState(false);
    const VisibilityIcon = isVisible ? EyeOff : Eye;

    return (
      <div className="relative">
        <input
          {...props}
          ref={ref}
          disabled={disabled}
          type={isVisible ? "text" : "password"}
          className={cn(className, "!pr-12")}
        />
        <button
          type="button"
          aria-label={isVisible ? hidePasswordLabel : showPasswordLabel}
          aria-pressed={isVisible}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setIsVisible((visible) => !visible)}
          className={cn(
            "absolute inset-y-0 right-0 inline-flex w-12 items-center justify-center rounded-r-md text-gray-600 opacity-70 hover:text-gray-800 hover:opacity-100 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring disabled:cursor-not-allowed",
            toggleClassName,
          )}
        >
          <VisibilityIcon aria-hidden="true" className="size-4" />
        </button>
      </div>
    );
  },
);

PasswordInput.displayName = "PasswordInput";

export { PasswordInput };

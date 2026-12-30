import {
  useEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";

export default function OtpInput({
  value,
  onChange,
  disabled = false,
  label = "Six-digit verification code",
  digitLabel = "Verification code digit",
  inputClassName = "",
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  label?: string;
  digitLabel?: string;
  inputClassName?: string;
}) {
  const inputs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    inputs.current[0]?.focus();
  }, []);

  const setDigit = (index: number, digit: string) => {
    const digits = value.padEnd(6, " ").split("").slice(0, 6);
    digits[index] = digit;
    onChange(digits.join("").replaceAll(" ", ""));
  };

  const handleKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Backspace") {
      if (value[index]) {
        setDigit(index, "");
      } else if (index > 0) {
        const next = value.slice(0, index - 1) + value.slice(index);
        onChange(next);
        inputs.current[index - 1]?.focus();
      }
    }
    if (event.key === "ArrowLeft" && index > 0) {
      inputs.current[index - 1]?.focus();
    }
    if (event.key === "ArrowRight" && index < 5) {
      inputs.current[index + 1]?.focus();
    }
  };

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    event.preventDefault();
    const digits = event.clipboardData
      .getData("text")
      .replace(/\D/g, "")
      .slice(0, 6);
    if (digits) {
      onChange(digits.padEnd(6, "").slice(0, 6));
      inputs.current[Math.min(digits.length - 1, 5)]?.focus();
    }
  };

  return (
    <div
      className="grid grid-cols-6 gap-2"
      onPaste={handlePaste}
      role="group"
      aria-label={label}
    >
      {Array.from({ length: 6 }, (_, index) => (
        <input
          key={index}
          ref={(element) => {
            inputs.current[index] = element;
          }}
          id={`otp-${index + 1}`}
          aria-label={`${digitLabel} ${index + 1}`}
          inputMode="numeric"
          pattern="[0-9]*"
          autoComplete={index === 0 ? "one-time-code" : "off"}
          maxLength={1}
          disabled={disabled}
          value={value[index] ?? ""}
          onChange={(event) => {
            const digit = event.target.value.replace(/\D/g, "").slice(-1);
            setDigit(index, digit);
            if (digit && index < 5) inputs.current[index + 1]?.focus();
          }}
          onKeyDown={(event) => handleKeyDown(index, event)}
          className={`h-12 w-full rounded-md border border-input bg-background text-center text-lg font-semibold outline-none focus:border-ring focus:ring-3 focus:ring-ring/50 ${inputClassName}`}
        />
      ))}
    </div>
  );
}

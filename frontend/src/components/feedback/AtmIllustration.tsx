import "./feedback.css";

export type AtmIllustrationVariant = "loading" | "out-of-service";

interface AtmIllustrationProps {
  variant: AtmIllustrationVariant;
  outOfServiceText?: string;
}

const keypadKeys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "↵"];

export default function AtmIllustration({
  variant,
  outOfServiceText = "OUT OF SERVICE",
}: AtmIllustrationProps) {
  const isOutOfService = variant === "out-of-service";

  return (
    <svg
      viewBox="0 0 280 350"
      className="h-auto w-full"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <ellipse cx="140" cy="331" rx="96" ry="12" fill="#0f172a" opacity=".14" />
      <rect
        x="45"
        y="13"
        width="190"
        height="310"
        rx="17"
        fill="#102b49"
      />
      <path
        d="M55 29a9 9 0 0 1 9-9h152a9 9 0 0 1 9 9v20H55V29Z"
        fill="#173c61"
      />
      <rect
        x="58"
        y="25"
        width="164"
        height="282"
        rx="10"
        fill="#d5dbe2"
        stroke="#a9b5c3"
        strokeWidth="2"
      />
      <path
        d="M68 35h144"
        stroke="#f8fafc"
        strokeWidth="2"
        strokeLinecap="round"
        opacity=".75"
      />
      <text
        x="140"
        y="42"
        textAnchor="middle"
        fill="#34465a"
        fontFamily="Arial, sans-serif"
        fontSize="7"
        fontWeight="700"
        letterSpacing="1.1"
      >
        SENTHUR ENGINEERING
      </text>

      <rect
        x="76"
        y="52"
        width="128"
        height="100"
        rx="8"
        fill="#0a1726"
        stroke="#63758a"
        strokeWidth="2"
      />
      <path
        d="M84 61h112"
        stroke="#27384a"
        strokeWidth="1"
        strokeLinecap="round"
      />

      {isOutOfService ? (
        <>
          <path
            d="m140 72 22 38h-44l22-38Z"
            fill="#f3b43f"
            stroke="#ffd774"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <path
            d="M140 84v12"
            stroke="#573908"
            strokeWidth="3"
            strokeLinecap="round"
          />
          <circle cx="140" cy="102" r="1.8" fill="#573908" />
          <text
            x="140"
            y="128"
            textAnchor="middle"
            fill="#e6edf5"
            fontFamily="Arial, sans-serif"
            fontSize={outOfServiceText.length > 18 ? "6.5" : "7.5"}
            fontWeight="700"
            letterSpacing=".4"
          >
            {outOfServiceText}
          </text>
        </>
      ) : (
        [0, 1, 2, 3].map((indicator) => (
          <circle
            key={indicator}
            cx={110 + indicator * 20}
            cy="100"
            r="5"
            fill="#5aa8ff"
            className={`atm-loading-indicator atm-loading-indicator--${indicator + 1}`}
          />
        ))
      )}

      <circle
        cx="207"
        cy="48"
        r="4"
        fill={isOutOfService ? "#ef4444" : "#22c55e"}
        className={`atm-status-led ${isOutOfService ? "atm-status-led--error" : "atm-status-led--ready"}`}
      />

      <rect x="94" y="166" width="92" height="13" rx="3" fill="#314457" />
      <rect
        x="100"
        y="170"
        width="80"
        height="3"
        rx="1.5"
        fill="#758394"
      />
      <rect x="99" y="191" width="82" height="10" rx="3" fill="#27384a" />
      <rect x="106" y="194" width="68" height="2" rx="1" fill="#708095" />

      <rect
        x="91"
        y="211"
        width="98"
        height="76"
        rx="7"
        fill="#bcc5cf"
        stroke="#a9b5c3"
      />
      {keypadKeys.map((key, index) => {
        const row = Math.floor(index / 3);
        const column = index % 3;
        const x = 101 + column * 29;
        const y = 219 + row * 16;

        return (
          <g key={key}>
            <rect
              x={x}
              y={y}
              width="22"
              height="11"
              rx="2.5"
              fill={index > 8 ? "#475569" : "#f1f5f9"}
              stroke={index > 8 ? "#334155" : "#a8b3bf"}
            />
            <text
              x={x + 11}
              y={y + 8}
              textAnchor="middle"
              fill={index > 8 ? "#f8fafc" : "#475569"}
              fontFamily="Arial, sans-serif"
              fontSize="6"
              fontWeight="600"
            >
              {key}
            </text>
          </g>
        );
      })}
      <path
        d="M72 297h136"
        stroke="#b1bbc6"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M65 312h150"
        stroke="#173c61"
        strokeWidth="4"
        strokeLinecap="round"
      />
    </svg>
  );
}

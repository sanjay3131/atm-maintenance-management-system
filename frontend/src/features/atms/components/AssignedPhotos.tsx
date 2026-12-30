import EmployeeAvatar from "@/features/employees/components/EmployeeAvatar";
import type { ATM } from "../types/atm.types";

export default function AssignedPhotos({ atm }: { atm: ATM }) {
  const people = (atm.assignedEmployeeId ?? []).filter(person => person != null);
  if (!people.length) return <span className="text-muted-foreground">Not assigned</span>;
  return (
    <div className="grid w-fit grid-cols-3 gap-1.5">
      {people.map(person => {
        const record = typeof person === "string" ? undefined : person;
        const name = [record?.userId?.firstName, record?.userId?.lastName].filter(Boolean).join(" ") ||
          record?.employeeCode || "Assigned employee";
        return (
          <span key={typeof person === "string" ? person : person._id}
            tabIndex={0} aria-label={name} role="img"
            className="group relative rounded-full focus-visible:ring-2 focus-visible:ring-primary">
            <span className="block transition-transform group-hover:scale-110 group-focus:scale-110">
              <EmployeeAvatar className="size-8" avatarUrl={record?.userId?.avatar?.url} name={name} />
            </span>
            <span className="pointer-events-none absolute left-1/2 top-3 z-20 hidden -translate-x-1/2 whitespace-nowrap rounded bg-foreground px-2 py-1 text-xs text-background group-hover:block group-focus:block">{name}</span>
          </span>
        );
      })}
    </div>
  );
}

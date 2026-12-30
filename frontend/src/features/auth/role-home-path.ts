export function getRoleHomePath(userType: string): string | null {
  if (userType === "admin" || userType === "superAdmin") {
    return "/admin";
  }

  if (userType === "supervisor") {
    return "/supervisor";
  }

  if (userType === "employee") {
    return "/employee";
  }

  if (userType === "customer") {
    return "/customer";
  }

  return null;
}

// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useForm } from "react-hook-form";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PasswordInput } from "../src/components/ui/password-input";

afterEach(cleanup);

describe("PasswordInput", () => {
  it("starts hidden, toggles each field independently, and preserves React Hook Form submission", async () => {
    const onSubmit = vi.fn();

    function PasswordForm() {
      const { register, handleSubmit } = useForm<{
        password: string;
        confirmation: string;
      }>();

      return (
        <form onSubmit={handleSubmit(onSubmit)}>
          <label htmlFor="password">Password</label>
          <PasswordInput id="password" {...register("password")} />
          <label htmlFor="confirmation">Confirm password</label>
          <PasswordInput id="confirmation" {...register("confirmation")} />
          <button type="submit">Submit</button>
        </form>
      );
    }

    render(<PasswordForm />);

    const password = screen.getByLabelText("Password") as HTMLInputElement;
    const confirmation = screen.getByLabelText(
      "Confirm password",
    ) as HTMLInputElement;
    const passwordControls = within(password.parentElement!);
    expect(password.type).toBe("password");
    expect(confirmation.type).toBe("password");

    fireEvent.change(password, { target: { value: "secret123" } });
    fireEvent.change(confirmation, { target: { value: "secret123" } });
    fireEvent.click(
      passwordControls.getByRole("button", { name: "Show password" }),
    );

    expect(password.type).toBe("text");
    expect(confirmation.type).toBe("password");
    expect(onSubmit).not.toHaveBeenCalled();

    fireEvent.click(
      passwordControls.getByRole("button", { name: "Hide password" }),
    );
    expect(password.type).toBe("password");

    fireEvent.click(
      passwordControls.getByRole("button", { name: "Show password" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));
    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith(
        { password: "secret123", confirmation: "secret123" },
        expect.anything(),
      );
    });
  });
});

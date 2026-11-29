import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HealthCheck from "./HealthCheck";

describe("Dashboard health check", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("displays connected status when /api/health returns 200 ok", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ status: "ok", database: "connected" }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );

    render(<HealthCheck />);

    expect(screen.getByRole("status")).toHaveTextContent("Checking...");
    expect(
      screen.getByRole("button", { name: /checking\.\.\./i })
    ).toBeDisabled();

    await waitFor(() => {
      expect(screen.getByText("Online (ok)")).toBeInTheDocument();
    });
    expect(screen.getByText("Connected (connected)")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/health",
      expect.objectContaining({ method: "GET" })
    );
  });

  it("shows a network error alert when backend is unreachable", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(
      new TypeError("Failed to fetch")
    );

    render(<HealthCheck />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(
      screen.getByText(/Unable to reach the FastAPI backend/i)
    ).toBeInTheDocument();
  });

  it("shows a dismissible error alert on 503 and recovers on refresh", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ detail: "SQL Server connection unavailable" }),
          {
            status: 503,
            headers: { "Content-Type": "application/json" },
          }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ status: "ok", database: "connected" }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        )
      );

    render(<HealthCheck />);

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });
    expect(
      screen.getByText("SQL Server connection unavailable")
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /dismiss connectivity error/i })
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /refresh health check/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Online (ok)")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HealthCheck from "./HealthCheck";
import { HEALTH_CHECK_TIMEOUT_MS } from "./api/health";

describe("Dashboard health check", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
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
      expect(screen.getByText("Online")).toBeInTheDocument();
    });
    expect(screen.getByText("Connected")).toBeInTheDocument();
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
    expect(screen.getByRole("status")).toHaveTextContent("No response");
    expect(screen.getByText("Unknown")).toBeInTheDocument();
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
    expect(screen.getByRole("status")).toHaveTextContent("Reachable");
    expect(screen.getByText("Disconnected")).toBeInTheDocument();

    const refresh = screen.getByRole("button", { name: /refresh health check/i });
    fireEvent.click(
      screen.getByRole("button", { name: /dismiss connectivity error/i })
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(refresh).toHaveFocus();

    fireEvent.click(refresh);

    await waitFor(() => {
      expect(screen.getByText("Online")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("times out a stalled request and re-enables refresh", async () => {
    vi.useFakeTimers();
    const mock = vi.spyOn(globalThis, "fetch").mockImplementation((_input, options) => {
      return new Promise((_resolve, reject) => {
        options?.signal?.addEventListener("abort", () => {
          reject(options.signal?.reason);
        }, { once: true });
      });
    });

    render(<HealthCheck />);
    expect(screen.getByRole("button", { name: /checking/i })).toBeDisabled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(HEALTH_CHECK_TIMEOUT_MS);
    });

    expect(mock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(screen.getByRole("alert")).toHaveTextContent(/timed out/i);
    expect(screen.getByRole("button", { name: /refresh health check/i })).toBeEnabled();
  });
});

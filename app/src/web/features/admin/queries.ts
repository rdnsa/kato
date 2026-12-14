import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, unwrap, type Schemas } from "../../api/client";
import type { operations } from "../../../shared/api-contract";

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: () => unwrap(api.GET("/api/v1/admin/me")),
  staleTime: 5 * 60_000,
  retry: false,
});

export const areasQuery = queryOptions({
  queryKey: ["areas"],
  queryFn: () => unwrap(api.GET("/api/v1/admin/areas")),
  staleTime: 60_000,
});

export const staffQuery = queryOptions({
  queryKey: ["staff"],
  queryFn: () => unwrap(api.GET("/api/v1/admin/staff")),
  staleTime: 30_000,
});

export const toiletsQuery = queryOptions({
  queryKey: ["toilets"],
  queryFn: () => unwrap(api.GET("/api/v1/admin/toilets")),
  staleTime: 60_000,
});

export const summaryQuery = queryOptions({
  queryKey: ["summary"],
  queryFn: () => unwrap(api.GET("/api/v1/admin/summary")),
});

export type TicketFilter = NonNullable<operations["tickets"]["parameters"]["query"]>;

export const ticketsQuery = (query: TicketFilter) =>
  queryOptions({
    queryKey: ["tickets", query],
    queryFn: () => unwrap(api.GET("/api/v1/admin/tickets", { params: { query } })),
    placeholderData: (previous) => previous,
  });

export const ticketQuery = (id: string) =>
  queryOptions({
    queryKey: ["ticket", id],
    queryFn: () => unwrap(api.GET("/api/v1/admin/tickets/{id}", { params: { path: { id } } })),
  });

export const recapQuery = (period: Schemas["RecapPeriod"], date: string) =>
  queryOptions({
    queryKey: ["recap", period, date],
    queryFn: () => unwrap(api.GET("/api/v1/admin/recap", { params: { query: { period, date } } })),
  });

/**
 * Keeps the open dashboard views fresh: refetch every 20 seconds while the tab is visible, and
 * right away when it becomes visible again.
 * shortcut: polling, because Workers have no shared memory for push; move to a Durable Object with WebSockets if 20 s feels slow.
 */
export function useTicketEvents() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      for (const key of ["tickets", "ticket", "summary", "recap"]) void queryClient.invalidateQueries({ queryKey: [key] });
    };
    const timer = setInterval(refresh, 20_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [queryClient]);
}

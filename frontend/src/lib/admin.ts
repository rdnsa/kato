import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, unwrap, type Schemas } from "../api/client";
import type { operations } from "../api/schema";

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
 * Live dashboard: the API pushes a `ticket` event on every status change and a
 * `resync` when this client fell behind. Either way the open views refetch;
 * the payload is only a hint, never the source of truth.
 */
export function useTicketEvents() {
  const queryClient = useQueryClient();
  useEffect(() => {
    const source = new EventSource("/api/v1/admin/events");
    const refresh = (event: MessageEvent<string>) => {
      void queryClient.invalidateQueries({ queryKey: ["tickets"] });
      void queryClient.invalidateQueries({ queryKey: ["summary"] });
      void queryClient.invalidateQueries({ queryKey: ["recap"] });
      try {
        const update = JSON.parse(event.data) as Schemas["TicketUpdate"];
        void queryClient.invalidateQueries({ queryKey: ["ticket", update.ticket_id] });
      } catch {
        void queryClient.invalidateQueries({ queryKey: ["ticket"] });
      }
    };
    source.addEventListener("ticket", refresh);
    source.addEventListener("resync", refresh);
    return () => source.close();
  }, [queryClient]);
}

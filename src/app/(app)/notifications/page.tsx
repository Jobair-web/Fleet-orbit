"use client";

import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Bell, CheckCheck } from "lucide-react";
import { postJson } from "@/components/api";
import { EmptyState, ErrorState, LoadingCards, PageHeader, Pagination, useFetch } from "@/components/ui";
import { cn, fmtAgo, fmtDateTime } from "@/lib/utils";
import type { PageDTO } from "@/lib/types";

interface NotificationDTO {
  id: string; title: string; body: string; link: string | null;
  readAt: string | null; createdAt: string;
}

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useFetch<PageDTO<NotificationDTO> & { unread: number }>(
    `/api/notifications?page=${page}&pageSize=20`,
    30000,
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Notifications"
        subtitle="Shipment status changes, new requests, failed deliveries and maintenance alerts."
        actions={
          data && data.unread > 0 ? (
            <button
              className="btn-ghost"
              onClick={async () => {
                await postJson("/api/notifications", { all: true });
                toast.success("All notifications marked read");
                reload();
              }}
            >
              <CheckCheck className="h-4 w-4" /> Mark all read ({data.unread})
            </button>
          ) : undefined
        }
      />
      {loading && !data && <LoadingCards count={2} />}
      {error && !data && <ErrorState message={error} onRetry={reload} />}
      {data && (
        <div className="card">
          {data.items.length === 0 ? (
            <EmptyState title="No notifications yet" hint="Status changes on shipments you own or manage will appear here." />
          ) : (
            <ul className="divide-y divide-graphite-100 dark:divide-graphite-800">
              {data.items.map((n) => {
                const body = (
                  <div className="flex gap-3 p-4">
                    <span className={cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl",
                      n.readAt ? "bg-graphite-100 text-graphite-400 dark:bg-graphite-800" : "bg-signal-100 text-signal-600 dark:bg-signal-500/15",
                    )}>
                      <Bell className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className={cn("font-semibold", !n.readAt && "text-signal-700 dark:text-signal-300")}>{n.title}</p>
                      <p className="text-sm text-graphite-500">{n.body}</p>
                      <p className="mt-0.5 text-xs text-graphite-400">{fmtDateTime(n.createdAt)} · {fmtAgo(n.createdAt)}</p>
                    </div>
                    {!n.readAt && <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full bg-signal-500" aria-label="Unread" />}
                  </div>
                );
                const markRead = () => void postJson("/api/notifications", { id: n.id }).then(reload);
                return (
                  <li key={n.id} className={cn(!n.readAt && "bg-signal-50/60 dark:bg-signal-500/5")}>
                    {n.link ? (
                      <Link href={n.link} onClick={markRead} className="block hover:bg-graphite-50 dark:hover:bg-graphite-800/50">
                        {body}
                      </Link>
                    ) : (
                      <button className="block w-full text-left hover:bg-graphite-50 dark:hover:bg-graphite-800/50" onClick={markRead}>
                        {body}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
          <Pagination page={data.page} totalPages={data.totalPages} total={data.total} onPage={setPage} />
        </div>
      )}
    </div>
  );
}

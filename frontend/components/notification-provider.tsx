"use client";

import React, { createContext, useContext, useEffect, useRef, useState } from "react";
import { api, Item, Stats, BackupSettings } from "@/lib/api";
import { warrantyText } from "@/lib/warranty";
import { usePermissions } from "@/components/permissions";

export type Notification = {
  id: string;
  title: string;
  body?: string;
  created_at: string;
  read?: boolean;
};

type NotificationsContextValue = {
  notifications: Notification[];
  unreadCount: number;
  markRead: (id: string) => void;
  markAllRead: () => void;
  addNotification: (n: Omit<Notification, 'id' | 'created_at'>) => void;
};

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function useNotifications() {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationsProvider");
  return ctx;
}

export function NotificationsProvider({ children }: { children: React.ReactNode }) {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const statsRef = useRef<Stats | null>(null);
  const recentItemIds = useRef<Record<number, boolean>>({});
  const seeded = useRef(false);
  const lastBackupAt = useRef<string | null>(null);
  const { isAdmin } = usePermissions();

  const addNotification = (n: Omit<Notification, 'id' | 'created_at'>) => {
    const now = new Date().toISOString();
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    setNotifications((s) => [{ id, created_at: now, ...n, read: false }, ...s].slice(0, 50));
  };

  const markRead = (id: string) => {
    setNotifications((s) => s.map((n) => (n.id === id ? { ...n, read: true } : n)));
  };

  const markAllRead = () => setNotifications((s) => s.map((n) => ({ ...n, read: true })));

  // Polling: check stats, recent items, backups every 20s
  useEffect(() => {
    let cancelled = false;

    async function check() {
      try {
        const [stats, recent, backupSettings] = await Promise.all([
          api.getStats(),
          api.getRecentItems(),
          isAdmin ? api.getBackupSettings() : null,
        ]);

        if (cancelled) return;

        // Stats diffs
        if (statsRef.current) {
          const prev = statsRef.current;
          if (stats.total_items > prev.total_items) {
            addNotification({ title: `New items added`, body: `${stats.total_items - prev.total_items} new items` });
          } else if (stats.total_items < prev.total_items) {
            addNotification({ title: `Items removed`, body: `Lost ${prev.total_items - stats.total_items} items` });
          }
          if (stats.total_containers > prev.total_containers) {
            addNotification({ title: `Container added`, body: `Total containers: ${stats.total_containers}` });
          } else if (stats.total_containers < prev.total_containers) {
            addNotification({ title: `Container removed`, body: `Total containers: ${stats.total_containers}` });
          }
        }
        statsRef.current = stats;

        // Recent items: notify for new item ids not seen before
        recent.forEach((it: Item) => {
          if (!recentItemIds.current[it.id]) {
            recentItemIds.current[it.id] = true;
            if (!seeded.current) return;
            addNotification({ title: `New item: ${it.name}`, body: it.container_name ? `In ${it.container_name}` : undefined });
          }
        });

        // Backups: check last_backup_at
        if (backupSettings && (backupSettings as BackupSettings).last_backup_at) {
          const b = backupSettings as BackupSettings;
          if (lastBackupAt.current && b.last_backup_at !== lastBackupAt.current) {
            addNotification({ title: `Backup completed`, body: `Backup at ${b.last_backup_at}` });
          }
          lastBackupAt.current = b.last_backup_at;
        }
        seeded.current = true;
      } catch (err) {
        // ignore transient errors
      }
    }

    // Once per visit: warranties that are about to end.
    async function warranties() {
      try {
        const due = (await api.listAlerts()).filter((a) => a.type === "warranty" && a.days_left >= 0);
        if (cancelled || due.length === 0) return;
        const more = due.length > 3 ? ` and ${due.length - 3} more` : "";
        addNotification({
          title: due.length === 1 ? "A warranty ends soon" : `${due.length} warranties end soon`,
          body: due.slice(0, 3).map((a) => `${a.name}: ${warrantyText(a).toLowerCase()}`).join("; ") + more,
        });
      } catch {
        // ignore transient errors
      }
    }

    // initial check
    warranties();
    check();
    const iv = setInterval(check, 20_000);
    return () => { cancelled = true; clearInterval(iv); };
  }, [isAdmin]);

  const value: NotificationsContextValue = {
    notifications,
    unreadCount: notifications.filter((n) => !n.read).length,
    markRead,
    markAllRead,
    addNotification,
  };

  return (
    <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>
  );
}

export default NotificationsProvider;

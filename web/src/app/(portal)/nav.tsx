"use client";

import type { Me } from "@shop/shared";
import {
  ArrowLeftRight, Award, Bot, CalendarOff, ClipboardCheck, Download, Gift, KeyRound, LayoutDashboard, LifeBuoy,
  ListChecks, LogOut, Menu, PlusCircle, Receipt, ScanEye, Store, Trophy, Truck, Upload, Users, X, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

type Item = [href: string, label: string, icon: LucideIcon, adminOnly?: boolean];

const groups: [title: string, items: Item[]][] = [
  ["Today", [
    ["/board", "Board", LayoutDashboard],
    ["/review", "Review", ClipboardCheck],
    ["/tasks", "New task", PlusCircle],
    ["/deliveries", "Deliveries", Truck],
    ["/transfers", "Transfers", ArrowLeftRight],
    ["/spot-checks", "Spot checks", ScanEye],
    ["/tickets", "Tickets", LifeBuoy],
  ]],
  ["Team", [
    ["/users", "People", Users],
    ["/leave", "Leave", CalendarOff],
    ["/rankings", "Rankings", Trophy],
    ["/rewards", "Rewards", Gift],
    ["/challenges", "Challenges", Award],
  ]],
  ["Setup", [
    ["/sites", "Sites", Store],
    ["/task-types", "Task types", ListChecks],
    ["/export", "Export", Download],
    ["/import", "Import", Upload, true],
    ["/automation", "Automation", Bot, true],
    ["/api-keys", "API keys", KeyRound, true],
    ["/billing", "Billing", Receipt, true],
  ]],
];

export function Nav({ me, onLogout }: { me: Me; onLogout: () => void }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  return (
    <header className="glass-board text-white lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-60 lg:shrink-0 lg:flex-col">
      <div className="flex items-center justify-between px-5 py-4">
        <strong className="rounded-md bg-marigold px-2.5 py-1 text-lg font-extrabold text-ink">Shop Tasks</strong>
        <button
          className="rounded-lg p-2 hover:bg-board-soft lg:hidden"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X aria-hidden /> : <Menu aria-hidden />}
        </button>
      </div>
      <div className={`${open ? "flex" : "hidden"} min-h-0 flex-1 flex-col lg:flex`}>
        <nav aria-label="Portal" className="flex-1 space-y-5 overflow-y-auto px-3 pb-4">
          {me.role !== "STAFF" &&
            groups.map(([title, items]) => (
              <div key={title}>
                <p className="px-3 pb-1 text-sm font-semibold text-emerald-300">{title}</p>
                {items
                  .filter(([, , , adminOnly]) => !adminOnly || me.role === "ADMIN")
                  .map(([href, label, Icon]) => {
                    const here = pathname === href || pathname.startsWith(`${href}/`);
                    return (
                      <Link
                        key={href}
                        href={href}
                        aria-current={here ? "page" : undefined}
                        onClick={() => setOpen(false)}
                        className={`flex items-center gap-3 rounded-lg px-3 py-2 font-medium transition-colors ${
                          here ? "bg-marigold font-bold text-ink" : "text-emerald-50 hover:bg-board-soft"
                        }`}
                      >
                        <Icon aria-hidden className="size-4.5" />
                        {label}
                      </Link>
                    );
                  })}
              </div>
            ))}
        </nav>
        <div className="flex items-center justify-between gap-2 border-t border-board-soft px-5 py-3">
          <span className="truncate font-semibold">{me.name}</span>
          <button className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-board-soft" onClick={onLogout}>
            <LogOut aria-hidden className="size-4" />
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}

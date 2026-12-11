"use client";

import { supportLink, type Me } from "@shop/shared";
import {
  ArrowLeftRight, Award, Bot, CalendarOff, ChartColumn, ClipboardCheck, Download, Droplet, Gift, KeyRound, LayoutDashboard, LifeBuoy,
  ListChecks, LogOut, Mail, Menu, PlusCircle, Receipt, ScanEye, Store, Trophy, Truck, Upload, Users, X, type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL;

type Item = [href: string, label: string, icon: LucideIcon, adminOnly?: boolean];

const groups: [title: string, items: Item[]][] = [
  ["Today", [
    ["/board", "Board", LayoutDashboard],
    ["/insights", "Insights", ChartColumn],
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
    <header className="card m-3 !p-0 lg:sticky lg:top-3 lg:flex lg:h-[calc(100dvh-1.5rem)] lg:w-64 lg:shrink-0 lg:flex-col">
      <div className="flex items-center justify-between px-5 py-4">
        <strong className="flex items-center gap-2.5 text-xl font-extrabold">
          <span className="grid size-10 place-items-center rounded-2xl bg-linear-to-br from-cyan-400 to-blue-700 text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.5),0_10px_20px_-8px_rgb(3_105_161/0.8)]">
            <Droplet aria-hidden className="size-5 fill-white/40" />
          </span>
          Shop Tasks
        </strong>
        <button
          className="rounded-xl p-2 hover:bg-white/70 lg:hidden"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <X aria-hidden /> : <Menu aria-hidden />}
        </button>
      </div>
      <div className={`${open ? "flex" : "hidden"} min-h-0 flex-1 flex-col lg:flex`}>
        <nav aria-label="Portal" className="flex-1 space-y-3 overflow-y-auto px-3 pb-4 [scrollbar-width:thin] [mask-image:linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]">
          {me.role !== "STAFF" &&
            groups.map(([title, items]) => (
              <div key={title}>
                <p className="px-3 pb-1 text-sm font-semibold text-muted">{title}</p>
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
                        className={`group flex items-center gap-3 rounded-2xl px-3 py-1 font-medium transition duration-200 ${
                          here
                            ? "bg-linear-to-r from-sky-600 to-blue-700 font-bold text-white shadow-[inset_0_1px_0_rgb(255_255_255/0.4),0_12px_22px_-12px_rgb(3_105_161/0.95)]"
                            : "hover:translate-x-1 hover:bg-white/70"
                        }`}
                      >
                        <span
                          className={`grid size-7 place-items-center rounded-xl transition-transform group-hover:scale-110 ${
                            here ? "bg-white/20" : "bg-white/70 text-action shadow-sm"
                          }`}
                        >
                          <Icon aria-hidden className="size-4" />
                        </span>
                        {label}
                      </Link>
                    );
                  })}
              </div>
            ))}
        </nav>
        {supportEmail && (
          <a
            className="flex items-center gap-2 border-t border-white/80 px-5 py-2 text-sm hover:bg-white/70"
            href={supportLink(supportEmail, { from: "website", screen: pathname, role: me.role })}
          >
            <Mail aria-hidden className="size-4" />
            Report a problem
          </a>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-white/80 px-5 py-3">
          <span className="truncate font-semibold">{me.name}</span>
          <button className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm hover:bg-white/70" onClick={onLogout}>
            <LogOut aria-hidden className="size-4" />
            Log out
          </button>
        </div>
      </div>
    </header>
  );
}

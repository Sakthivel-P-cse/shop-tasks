/** Every page of the website's portal, so managers and admins have all of it in the app. */
export const portalPages = [
  { path: "board", title: "Board", icon: "grid" },
  { path: "insights", title: "Insights", icon: "stats-chart" },
  { path: "review", title: "Review with proof", icon: "checkmark-done" },
  { path: "tasks", title: "Task setup", icon: "create" },
  { path: "deliveries", title: "Live deliveries", icon: "car" },
  { path: "transfers", title: "Stock transfers", icon: "swap-horizontal" },
  { path: "spot-checks", title: "Spot checks", icon: "search" },
  { path: "tickets", title: "All tickets", icon: "help-buoy" },
  { path: "users", title: "People", icon: "person-add" },
  { path: "leave", title: "Leave requests", icon: "calendar-clear" },
  { path: "rankings", title: "Rankings table", icon: "podium" },
  { path: "rewards", title: "Manage rewards", icon: "gift" },
  { path: "challenges", title: "Challenges", icon: "ribbon" },
  { path: "sites", title: "Sites", icon: "storefront" },
  { path: "task-types", title: "Task types", icon: "list-circle" },
  { path: "export", title: "Export", icon: "download" },
  { path: "import", title: "Import", icon: "cloud-upload", adminOnly: true },
  { path: "automation", title: "Automation", icon: "flash", adminOnly: true },
  { path: "api-keys", title: "API keys", icon: "key", adminOnly: true },
  { path: "billing", title: "Billing", icon: "receipt", adminOnly: true },
] as const;

/** Whether a web view message came from our server. Only such a page is ever given the login token. */
export const isFromServer = (sender: string, server: string): boolean => sender === server || sender.startsWith(`${server}/`);

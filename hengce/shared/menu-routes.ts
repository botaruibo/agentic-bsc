export const menus = [
  { key: "目标进展", label: "首页", path: "/", entry: "HomePage" },
  { key: "目标与计划", label: "目标与计划", path: "/plans", entry: "PlansPage" },
  { key: "指标", label: "指标", path: "/metrics", entry: "MetricsPage" },
  { key: "对齐", label: "对齐", path: "/alignments", entry: "AlignmentsPage" },
  { key: "团队", label: "团队", path: "/teams", entry: "TeamsPage" },
  { key: "平台管理", label: "平台管理", path: "/admin", entry: "AdminPage" },
] as const;

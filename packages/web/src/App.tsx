import { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bot,
  CalendarClock,
  FileText,
  Layers,
  LayoutGrid,
  List,
  MessageSquare,
  Moon,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AccountRecord,
  CreateAccountInput,
  CreatePublishTaskInput,
  InteractionRecord,
  McpAuditLog,
  OverviewSummary,
  PublishTaskRecord,
} from '@douyin-matrix/shared';
import { api, subscribeRealtime } from './lib/api';
import { formatShortDateTime } from './lib/utils';
import { AccountCard } from './components/AccountCard';
import { AccountDetailSheet } from './components/AccountDetailSheet';
import { AccountFormDialog } from './components/AccountFormDialog';
import { AccountTrashView } from './components/AccountTrashView';
import { CliLoginDialog } from './components/CliLoginDialog';
import { InboxView } from './components/InboxView';
import { McpConsoleView } from './components/McpConsoleView';
import { OverviewKpis } from './components/OverviewKpis';
import { PublishSheet } from './components/PublishSheet';
import { QrLoginDialog } from './components/QrLoginDialog';
import { TranscriptView } from './components/TranscriptView';
import { WorksScheduleView } from './components/WorksScheduleView';
import { Button } from './components/ui/button';
import { Input } from './components/ui/input';

type NavTab = 'overview' | 'inbox' | 'transcript' | 'works' | 'mcp' | 'trash';
type FilterTab = 'all' | 'connected' | 'pending' | 'starred';

const VALID_NAV_TABS: NavTab[] = ['overview', 'inbox', 'transcript', 'works', 'mcp', 'trash'];

function readTabFromHash(): NavTab {
  const raw = window.location.hash.replace(/^#\/?/, '') as NavTab;
  return VALID_NAV_TABS.includes(raw) ? raw : 'overview';
}

export default function App() {
  const [dark, setDark] = useState<boolean>(() => {
    const saved = localStorage.getItem('dm-theme');
    return saved ? saved === 'dark' : true;
  });
  const [navTab, setNavTab] = useState<NavTab>(readTabFromHash);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');

  const [summary, setSummary] = useState<OverviewSummary | null>(null);
  const [accounts, setAccounts] = useState<AccountRecord[]>([]);
  const [trashAccounts, setTrashAccounts] = useState<AccountRecord[]>([]);
  const [interactions, setInteractions] = useState<InteractionRecord[]>([]);
  const [inboxAccountFilter, setInboxAccountFilter] = useState<string>('');
  const [tasks, setTasks] = useState<PublishTaskRecord[]>([]);
  const [mcpLogs, setMcpLogs] = useState<McpAuditLog[]>([]);
  const [syncingAll, setSyncingAll] = useState(false);
  const [autoSyncMinutes, setAutoSyncMinutes] = useState<number>(5);

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<AccountRecord | null>(null);
  const [inspectingAccount, setInspectingAccount] = useState<AccountRecord | null>(null);
  const [publishTarget, setPublishTarget] = useState<AccountRecord | null>(null);
  const [qrLoginTarget, setQrLoginTarget] = useState<AccountRecord | null>(null);
  const [cliLoginAccount, setCliLoginAccount] = useState<AccountRecord | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [ov, tr, tk, lg, ix] = await Promise.all([
        api.getOverview(),
        api.listTrashAccounts(),
        api.listTasks(),
        api.listMcpLogs(),
        api.listInteractions(),
      ]);
      setSummary(ov.summary);
      setAccounts(ov.accounts);
      setTrashAccounts(tr.accounts);
      setTasks(tk.tasks);
      setMcpLogs(lg.logs);
      setInteractions(ix.interactions);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '加载数据失败');
    }
  }, []);

  useEffect(() => {
    void loadAll();
    api.getAutoSyncSetting().then((r) => setAutoSyncMinutes(r.intervalMinutes)).catch(() => {});
  }, [loadAll]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('dm-theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const nextHash = `#${navTab}`;
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', nextHash);
    }
  }, [navTab]);

  useEffect(() => {
    const onHashChange = () => setNavTab(readTabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    return subscribeRealtime((event) => {
      if (event.type === 'account.updated') {
        void Promise.all([api.getOverview(), api.listTrashAccounts()]).then(([ov, tr]) => {
          setSummary(ov.summary);
          setAccounts(ov.accounts);
          setTrashAccounts(tr.accounts);
          setInspectingAccount((prev) =>
            prev ? ov.accounts.find((a) => a.id === prev.id) ?? null : null
          );
        });
      } else if (event.type === 'task.updated') {
        void api.listTasks().then((res) => setTasks(res.tasks));
      } else if (event.type === 'mcp.log') {
        void api.listMcpLogs().then((res) => setMcpLogs(res.logs));
      } else if (event.type === 'interaction.updated') {
        void api.listInteractions().then((res) => setInteractions(res.interactions));
      }
    });
  }, []);

  const filteredAccounts = useMemo(() => {
    return accounts.filter((acc) => {
      if (filterTab === 'connected' && acc.status !== 'connected') return false;
      if (filterTab === 'pending' && acc.status !== 'pending_login' && acc.status !== 'error')
        return false;
      if (filterTab === 'starred' && !acc.starred) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          acc.name.toLowerCase().includes(q) ||
          acc.douyinId.toLowerCase().includes(q) ||
          acc.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [accounts, filterTab, search]);

  const anyBusy = useMemo(
    () =>
      syncingAll ||
      accounts.some(
        (a) =>
          a.spaceState === 'syncing' ||
          a.spaceState === 'opening' ||
          a.spaceState === 'publishing'
      ),
    [accounts, syncingAll]
  );

  async function handleSaveAccount(data: CreateAccountInput, editingId?: string) {
    if (editingId) {
      await api.updateAccount(editingId, data);
      toast.success(`已更新账号「${data.name}」`);
      await loadAll();
    } else {
      const res = await api.createAccount(data);
      toast.success(`已创建账号独立空间「${data.name}」`);
      await loadAll();
      if (res.account.browserConfig.engine === 'playwright') {
        setQrLoginTarget(res.account);
      }
    }
  }

  async function handleToggleStar(account: AccountRecord) {
    await api.updateAccount(account.id, { starred: !account.starred });
    await loadAll();
  }

  async function handleOpenSpace(account: AccountRecord) {
    toast.info(`正在拉起「${account.name}」独立空间...`);
    try {
      await api.openSpace(account.id);
      toast.success(`「${account.name}」独立空间已打开`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '打开空间失败');
    }
  }

  async function handleOpenDouyinSite(account: AccountRecord) {
    toast.info(`正在独立空间打开「${account.name}」抖音主页...`);
    try {
      await api.openDouyinSite(account.id);
      toast.success(`已打开「${account.name}」抖音主页`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '打开抖音主页失败');
    }
  }

  async function handleSyncInteractions(accountId?: string) {
    try {
      const res = await api.syncInteractions(accountId);
      toast.success(res.message);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '刷新评论失败');
    }
  }

  async function handleMarkInteractionRead(id: string) {
    await api.markInteractionRead(id);
    await loadAll();
  }

  async function handleReplyInteraction(id: string, replyText: string) {
    try {
      const res = await api.replyInteraction(id, replyText);
      toast.success(res.summary);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '回复发送失败');
    }
  }

  async function handleCloseSpace(account: AccountRecord) {
    await api.closeSpace(account.id);
    toast.success(`已关闭「${account.name}」独立空间并保留凭证`);
  }

  async function handleSyncAccount(account: AccountRecord) {
    await api.syncAccount(account.id);
    toast.info(`已触发「${account.name}」后台同步`);
  }

  async function handleSyncAll() {
    setSyncingAll(true);
    try {
      await api.syncAll();
      toast.info('已启动全量账号后台同步');
    } finally {
      setTimeout(() => setSyncingAll(false), 1800);
    }
  }

  async function handleChangeAutoSync(minutes: number) {
    setAutoSyncMinutes(minutes);
    try {
      await api.setAutoSyncSetting(minutes);
      toast.success(minutes === 0 ? '已关闭自动同步' : `已设置每 ${minutes} 分钟自动同步`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '设置失败');
    }
  }

  async function handleDeleteAccount(account: AccountRecord) {
    if (!window.confirm(`确定将账号「${account.name}」移入回收站吗？（可随时恢复）`)) return;
    await api.deleteAccount(account.id);
    toast.success(`已将「${account.name}」移入回收站`);
    await loadAll();
  }

  async function handleRestoreAccount(account: AccountRecord) {
    await api.restoreAccount(account.id);
    toast.success(`已恢复账号「${account.name}」`);
    await loadAll();
  }

  async function handlePermanentDeleteAccount(account: AccountRecord) {
    if (
      !window.confirm(
        `确定永久删除「${account.name}」吗？此操作不可撤销，并会清理该账号的本地登录目录。`
      )
    ) {
      return;
    }
    await api.permanentDeleteAccount(account.id);
    toast.success(`已永久删除「${account.name}」`);
    await loadAll();
  }

  function handleCopySessionPrompt(account: AccountRecord) {
    if (!account.mcpSessionToken) return;
    const prompt = `请使用 douyin-matrix MCP 工具管理抖音账号「${account.name}」，所有工具调用必须传入 sessionToken="${account.mcpSessionToken}"（专属隔离端点：http://127.0.0.1:3788/mcp?sessionToken=${account.mcpSessionToken}）。`;
    navigator.clipboard.writeText(prompt);
    toast.success(`已复制「${account.name}」的 MCP 会话绑定指令`);
  }

  async function handleToggleSessionBind(account: AccountRecord) {
    if (account.mcpSessionToken) {
      await api.unbindMcpSession(account.id);
      toast.success(`已解除「${account.name}」的 MCP 会话绑定`);
    } else {
      await api.bindMcpSession(account.id);
      toast.success(`已为「${account.name}」生成专属 MCP 绑定会话`);
    }
    await loadAll();
  }

  async function handleCreatePublish(input: CreatePublishTaskInput & { executeNow?: boolean }) {
    await api.createTask(input);
    toast.success(input.scheduleTime ? '作品已加入定时排期' : '作品发布任务已提交');
    await loadAll();
  }

  async function handleRunTask(id: string) {
    await api.runTask(id);
    toast.info('已开始执行发布');
  }

  async function handlePublishDraft(id: string) {
    await api.publishDraftNow(id);
    toast.success('草稿已转为正式发布，正在执行...');
    await loadAll();
  }

  async function handleCancelTask(id: string) {
    await api.cancelTask(id);
    toast.success('已取消任务');
    await loadAll();
  }

  async function handleDeleteTask(id: string) {
    if (!window.confirm('确定删除这条作品记录吗？')) return;
    await api.deleteTask(id);
    toast.success('已删除记录');
    await loadAll();
  }

  const totalUnreadComments = useMemo(
    () => accounts.reduce((s, a) => s + (a.unreadComments || 0), 0),
    [accounts]
  );

  const navItems: Array<{ key: NavTab; label: string; icon: typeof Layers; badge?: number }> = [
    { key: 'overview', label: '矩阵工作台', icon: Layers, badge: accounts.length },
    {
      key: 'inbox',
      label: '评论监控',
      icon: MessageSquare,
      badge: totalUnreadComments || interactions.filter((i) => i.kind === 'comment').length,
    },
    { key: 'transcript', label: '爆款逐字稿', icon: FileText },
    { key: 'works', label: '发布与排期', icon: CalendarClock, badge: tasks.length },
    { key: 'mcp', label: 'MCP 托管', icon: Bot, badge: mcpLogs.length },
    { key: 'trash', label: '回收站', icon: Trash2, badge: trashAccounts.length },
  ];

  const filterTabs: Array<{ key: FilterTab; label: string; count: number }> = [
    { key: 'all', label: '全部账号', count: accounts.length },
    { key: 'connected', label: '已连接', count: summary?.connectedCount ?? 0 },
    { key: 'pending', label: '待核验', count: summary?.pendingCount ?? 0 },
    { key: 'starred', label: '已收藏', count: summary?.starredCount ?? 0 },
  ];

  return (
    <div className="dot-grid-canvas flex min-h-screen flex-col lg:flex-row">
      {/* 左侧导航栏（极简 shadcn 风格） */}
      <aside className="sticky top-0 z-30 flex w-full shrink-0 flex-row items-center justify-between border-b border-[var(--border-subtle)] bg-[var(--bg-sidebar)] px-4 py-3 lg:h-screen lg:w-60 lg:flex-col lg:items-stretch lg:border-r lg:border-b-0 lg:p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--text-primary)] text-[var(--bg-canvas)] font-mono text-xs font-bold">
            DM
          </div>
          <div>
            <div className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              抖阵 DouyinMatrix
            </div>
            <div className="text-[10px] font-mono text-[var(--text-muted)]">
              Isolated Spaces · MCP
            </div>
          </div>
        </div>

        <nav className="flex items-center gap-1 lg:mt-8 lg:flex-1 lg:flex-col lg:items-stretch">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = navTab === item.key;
            return (
              <button
                key={item.key}
                onClick={() => setNavTab(item.key)}
                className={`relative flex items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'text-[var(--text-primary)]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="sidebar-nav-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                    className="absolute inset-0 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]"
                  />
                )}
                <span className="relative z-10 flex items-center gap-2">
                  <Icon className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span className="relative z-10 hidden rounded-md bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-muted)] lg:inline">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden space-y-3 border-t border-[var(--border-subtle)] pt-4 lg:block">
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3 text-[11px] space-y-2">
            <div className="flex items-center justify-between text-[var(--text-primary)] font-medium">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                MCP 服务在线
              </span>
              <span className="font-mono text-[10px] text-[var(--text-muted)]">:3788</span>
            </div>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-subtle)]">
              <span className="text-[10px] text-[var(--text-muted)]">自动同步</span>
              <select
                value={autoSyncMinutes}
                onChange={(e) => void handleChangeAutoSync(Number(e.target.value))}
                className="rounded border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[10px] text-[var(--text-primary)] outline-none cursor-pointer"
              >
                <option value={1}>每 1 分钟</option>
                <option value={3}>每 3 分钟</option>
                <option value={5}>每 5 分钟</option>
                <option value={10}>每 10 分钟</option>
                <option value={30}>每 30 分钟</option>
                <option value={0}>关闭</option>
              </select>
            </div>
            <div className="text-[10px] text-[var(--text-muted)]">
              最近同步 {formatShortDateTime(summary?.lastSuccessSyncAt ?? null)}
            </div>
          </div>

          <Button
            size="sm"
            variant="secondary"
            className="w-full justify-between"
            onClick={() => setDark((d) => !d)}
          >
            <span className="inline-flex items-center gap-1.5">
              {dark ? <Moon className="h-3.5 w-3.5" /> : <Sun className="h-3.5 w-3.5" />}
              {dark ? '深色碳黑' : '极简素白'}
            </span>
            <span className="font-mono text-[10px] text-[var(--text-muted)]">切换</span>
          </Button>
        </div>
      </aside>

      {/* 右侧主画布 */}
      <main className="flex-1 min-w-0 px-4 py-6 sm:px-8">
        <div className="mx-auto max-w-7xl space-y-6">
          <AnimatePresence mode="wait">
            {navTab === 'overview' && (
              <motion.div
                key="overview"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
                className="space-y-6"
              >
                {/* 顶部操作标题栏 */}
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
                      矩阵工作台
                    </h1>
                  </div>

                  <div className="flex items-center gap-2">
                    <Button variant="secondary" size="sm" disabled={anyBusy} onClick={handleSyncAll}>
                      <RefreshCw className={`h-3.5 w-3.5 ${anyBusy ? 'animate-spin' : ''}`} />
                      {anyBusy ? '同步中...' : '批量同步'}
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => {
                        setEditingAccount(null);
                        setAccountModalOpen(true);
                      }}
                    >
                      <Plus className="h-4 w-4" />
                      新建账号空间
                    </Button>
                  </div>
                </div>

                {/* 4 格指标条 + 趋势与 MCP 实时脉搏 */}
                {summary && (
                  <OverviewKpis
                    summary={summary}
                    recentLogs={mcpLogs}
                    onOpenMcpConsole={() => setNavTab('mcp')}
                  />
                )}

                {/* 筛选、搜索与视图控制 */}
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-subtle)] pt-5">
                  <div className="flex flex-wrap items-center gap-1">
                    {filterTabs.map((tab) => (
                      <button
                        key={tab.key}
                        onClick={() => setFilterTab(tab.key)}
                        className={`relative rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                          filterTab === tab.key
                            ? 'text-[var(--bg-canvas)]'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                      >
                        {filterTab === tab.key && (
                          <motion.span
                            layoutId="account-filter-pill"
                            transition={{ type: 'spring', stiffness: 450, damping: 32 }}
                            className="absolute inset-0 rounded-lg bg-[var(--text-primary)]"
                          />
                        )}
                        <span className="relative z-10">
                          {tab.label} <span className="opacity-70 font-mono">{tab.count}</span>
                        </span>
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2 w-full sm:w-auto">
                    <div className="relative flex-1 sm:w-64">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                      <Input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="搜索账号名 / 抖音号 / 垂类..."
                        className="h-8 pl-8 text-xs"
                      />
                    </div>
                    <div className="inline-flex rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-0.5">
                      <button
                        onClick={() => setViewMode('grid')}
                        className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                          viewMode === 'grid'
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        title="卡片网格"
                      >
                        <LayoutGrid className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => setViewMode('list')}
                        className={`rounded-md p-1.5 cursor-pointer transition-colors ${
                          viewMode === 'list'
                            ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xs'
                            : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                        }`}
                        title="紧凑列表"
                      >
                        <List className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* 一账号一卡片 */}
                <div
                  className={
                    viewMode === 'grid'
                      ? 'grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3'
                      : 'flex flex-col gap-2.5'
                  }
                >
                  <AnimatePresence>
                    {filteredAccounts.map((acc, idx) => (
                      <AccountCard
                        key={acc.id}
                        account={acc}
                        index={idx}
                        viewMode={viewMode}
                        onInspect={(a) => setInspectingAccount(a)}
                        onToggleStar={handleToggleStar}
                        onDelete={handleDeleteAccount}
                        onOpenSpace={handleOpenSpace}
                        onOpenDouyinSite={handleOpenDouyinSite}
                        onOpenInbox={(a) => {
                          setInboxAccountFilter(a.id);
                          setNavTab('inbox');
                        }}
                        onCloseSpace={handleCloseSpace}
                        onQrLogin={(a) => setQrLoginTarget(a)}
                        onCliLogin={(a) => setCliLoginAccount(a)}
                        onSync={handleSyncAccount}
                        onPublish={(a) => setPublishTarget(a)}
                        onCopySessionPrompt={handleCopySessionPrompt}
                        onToggleSessionBind={handleToggleSessionBind}
                      />
                    ))}
                  </AnimatePresence>
                </div>
              </motion.div>
            )}

            {navTab === 'inbox' && (
              <motion.div
                key="inbox"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
              >
                <InboxView
                  accounts={accounts}
                  interactions={interactions}
                  initialAccountFilter={inboxAccountFilter}
                  onSync={handleSyncInteractions}
                  onMarkRead={handleMarkInteractionRead}
                  onReply={handleReplyInteraction}
                />
              </motion.div>
            )}

            {navTab === 'transcript' && (
              <motion.div
                key="transcript"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
              >
                <TranscriptView accounts={accounts} />
              </motion.div>
            )}

            {navTab === 'works' && (
              <motion.div
                key="works"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
              >
                <WorksScheduleView
                  tasks={tasks}
                  onRunTask={handleRunTask}
                  onPublishDraft={handlePublishDraft}
                  onCancelTask={handleCancelTask}
                  onDeleteTask={handleDeleteTask}
                />
              </motion.div>
            )}

            {navTab === 'mcp' && (
              <motion.div
                key="mcp"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
              >
                <McpConsoleView logs={mcpLogs} />
              </motion.div>
            )}

            {navTab === 'trash' && (
              <motion.div
                key="trash"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.2 }}
              >
                <AccountTrashView
                  accounts={trashAccounts}
                  onRestore={handleRestoreAccount}
                  onPermanentDelete={handlePermanentDeleteAccount}
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </main>

      {/* 右侧账号详情检视抽屉 */}
      <AccountDetailSheet
        account={inspectingAccount}
        open={Boolean(inspectingAccount)}
        onOpenChange={(open) => {
          if (!open) setInspectingAccount(null);
        }}
        onEdit={(a) => {
          setInspectingAccount(null);
          setEditingAccount(a);
          setAccountModalOpen(true);
        }}
        onDelete={handleDeleteAccount}
        onOpenSpace={handleOpenSpace}
        onSync={handleSyncAccount}
        onPublish={(a) => setPublishTarget(a)}
        onCopySessionPrompt={handleCopySessionPrompt}
        onToggleSessionBind={handleToggleSessionBind}
      />

      {/* 新增/编辑账号弹窗 */}
      <AccountFormDialog
        open={accountModalOpen}
        onOpenChange={setAccountModalOpen}
        editingAccount={editingAccount}
        onSubmit={handleSaveAccount}
      />

      {/* 发布作品抽屉 */}
      <PublishSheet
        open={Boolean(publishTarget)}
        onOpenChange={(open) => {
          if (!open) setPublishTarget(null);
        }}
        account={publishTarget}
        onSubmit={handleCreatePublish}
      />

      {/* 无窗静默扫码登录弹窗 */}
      <QrLoginDialog
        account={qrLoginTarget}
        open={Boolean(qrLoginTarget)}
        onOpenChange={(open) => {
          if (!open) setQrLoginTarget(null);
        }}
        onSuccess={() => {
          toast.success('扫码登录成功，已自动同步账号资料与数据！');
          void loadAll();
        }}
      />

      {/* 按账号独立隔离的官方 CLI 扫码授权弹窗 */}
      <CliLoginDialog
        open={Boolean(cliLoginAccount)}
        installed={true}
        accountId={cliLoginAccount?.id}
        accountName={cliLoginAccount?.name}
        onOpenChange={(open) => {
          if (!open) setCliLoginAccount(null);
        }}
        onSuccess={() => {
          toast.success(`「${cliLoginAccount?.name || ''}」独立官方 CLI 授权成功！`);
        }}
      />
    </div>
  );
}

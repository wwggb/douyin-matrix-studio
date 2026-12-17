import { z } from 'zod';

export const BrowserEngineSchema = z.enum([
  'playwright',
  'ego',
  'adspower',
  'bitbrowser',
  'custom_cdp',
]);
export type BrowserEngine = z.infer<typeof BrowserEngineSchema>;

export const AccountStatusSchema = z.enum([
  'connected',
  'pending_login',
  'paused',
  'syncing',
  'error',
]);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const SpaceRuntimeStateSchema = z.enum([
  'closed',
  'opening',
  'open',
  'syncing',
  'publishing',
]);
export type SpaceRuntimeState = z.infer<typeof SpaceRuntimeStateSchema>;

export interface AccountBrowserConfig {
  engine: BrowserEngine;
  profileDir?: string;
  proxyUrl?: string;
  userAgent?: string;
  /** Ego Lite 浏览器已登录 Profile / Space 复用 */
  egoProfileId?: string;
  egoSpaceId?: number;
  /** 第三方指纹浏览器配置 */
  fingerprintProviderApi?: string; // e.g. http://local.adspower.net:50325 or http://127.0.0.1:54345
  fingerprintProfileId?: string;   // AdsPower user_id / BitBrowser id
  cdpEndpoint?: string;            // Direct CDP ws:// or http:// endpoint
}

export interface AccountRecord {
  id: string;
  name: string;
  platform: string;
  category: string;
  avatarText: string;
  avatarUrl?: string | null;
  avatarColor: string;
  douyinId: string;
  phoneMasked: string;
  strategy: string;
  notes: string;
  starred: boolean;
  status: AccountStatus;
  spaceState: SpaceRuntimeState;
  spaceVerifiedAt: string | null;
  spaceMessage: string;
  browserConfig: AccountBrowserConfig;
  followers: number;
  dailyFollowerDelta: number;
  dailyViews: number;
  worksCount: number;
  unreadComments: number;
  unreadMessages: number;
  lastSyncedAt: string | null;
  statsDate: string | null;
  mcpSessionToken: string | null;
  mcpSessionName: string | null;
  activeMcpAction: string | null;
  deletedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DailyMetricPoint {
  date: string;
  views: number;
  followerDelta: number;
  followers: number;
}

export interface OverviewSummary {
  totalAccounts: number;
  loggedInCount: number;
  connectedCount: number;
  pendingCount: number;
  pausedCount: number;
  starredCount: number;
  totalFollowers: number;
  totalWorks: number;
  dailyViews: number | null;
  dailyFollowerDelta: number | null;
  statsDatesAligned: boolean;
  latestStatsDate: string | null;
  lastSuccessSyncAt: string | null;
  trend7d: DailyMetricPoint[];
  trend30d: DailyMetricPoint[];
}

export const PublishTaskTypeSchema = z.enum(['video', 'image']);
export type PublishTaskType = z.infer<typeof PublishTaskTypeSchema>;

export const PublishTaskStatusSchema = z.enum([
  'queued',
  'running',
  'scheduled',
  'succeeded',
  'failed',
  'cancelled',
]);
export type PublishTaskStatus = z.infer<typeof PublishTaskStatusSchema>;

export interface PublishTaskRecord {
  id: string;
  accountId: string;
  accountName: string;
  type: PublishTaskType;
  title: string;
  description: string;
  tags: string[];
  mediaPaths: string[];
  coverPath: string | null;
  visibility: 'public' | 'friends' | 'private';
  scheduleTime: string | null;
  dryRun: boolean;
  headless: boolean;
  status: PublishTaskStatus;
  source: 'web' | 'mcp';
  progressText: string;
  errorMessage: string | null;
  screenshotPath: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface McpAuditLog {
  id: string;
  accountId: string | null;
  accountName: string | null;
  toolName: string;
  argsSummary: string;
  status: 'running' | 'succeeded' | 'failed';
  resultSummary: string;
  durationMs: number | null;
  createdAt: string;
}

export type InteractionKind = 'comment' | 'message';

export interface InteractionRecord {
  id: string;
  accountId: string;
  accountName: string;
  kind: InteractionKind;
  authorName: string;
  authorAvatar: string | null;
  content: string;
  mediaUrl?: string | null;
  workTitle: string | null;
  timeLabel: string;
  isUnread: boolean;
  repliedText: string | null;
  repliedAt: string | null;
  createdAt: string;
}

export interface RealtimeEvent {
  type:
    | 'account.updated'
    | 'account.space'
    | 'account.mcp_activity'
    | 'sync.progress'
    | 'task.updated'
    | 'interaction.updated'
    | 'mcp.log';
  accountId?: string;
  payload: Record<string, unknown>;
  timestamp: string;
}

export const CreateAccountInputSchema = z.object({
  name: z.string().min(1, '请输入账号名称').max(40),
  category: z.string().min(1, '请输入垂类标签').max(30).default('综合内容'),
  douyinId: z.string().max(40).default(''),
  phoneMasked: z.string().max(30).default(''),
  strategy: z.string().max(80).default('按每天固定时段运营'),
  notes: z.string().max(500).default(''),
  browserConfig: z.object({
    engine: BrowserEngineSchema.default('playwright'),
    profileDir: z.string().optional(),
    proxyUrl: z.string().optional(),
    userAgent: z.string().optional(),
    egoProfileId: z.string().optional(),
    egoSpaceId: z.number().optional(),
    fingerprintProviderApi: z.string().optional(),
    fingerprintProfileId: z.string().optional(),
    cdpEndpoint: z.string().optional(),
  }),
});
export type CreateAccountInput = z.infer<typeof CreateAccountInputSchema>;

export const CreatePublishTaskInputSchema = z.object({
  accountId: z.string().min(1),
  type: PublishTaskTypeSchema.default('video'),
  title: z.string().min(1, '请输入作品标题').max(100),
  description: z.string().max(2000).default(''),
  tags: z.array(z.string()).default([]),
  mediaPaths: z.array(z.string()).default([]),
  coverPath: z.string().nullable().optional(),
  visibility: z.enum(['public', 'friends', 'private']).default('public'),
  scheduleTime: z.string().nullable().optional(),
  dryRun: z.boolean().default(true),
  headless: z.boolean().default(true),
  source: z.enum(['web', 'mcp']).default('web'),
});
export type CreatePublishTaskInput = z.infer<typeof CreatePublishTaskInputSchema>;

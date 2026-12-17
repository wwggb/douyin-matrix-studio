import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = path.resolve(__dirname, '../../../..');
export const DATA_DIR = process.env.DOUYIN_MATRIX_DATA_DIR || path.join(REPO_ROOT, 'data');
export const PROFILES_DIR = path.join(DATA_DIR, 'profiles');
export const SCREENSHOTS_DIR = path.join(DATA_DIR, 'screenshots');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const DB_PATH = path.join(DATA_DIR, 'douyin.db');

fs.mkdirSync(PROFILES_DIR, { recursive: true });
fs.mkdirSync(SCREENSHOTS_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

export const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS accounts (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    platform TEXT NOT NULL DEFAULT '抖音',
    category TEXT NOT NULL DEFAULT '综合内容',
    avatar_text TEXT NOT NULL DEFAULT '抖',
    avatar_url TEXT,
    avatar_color TEXT NOT NULL DEFAULT '#7c3aed',
    douyin_id TEXT NOT NULL DEFAULT '',
    phone_masked TEXT NOT NULL DEFAULT '',
    strategy TEXT NOT NULL DEFAULT '按每天固定时段运营',
    notes TEXT NOT NULL DEFAULT '',
    starred INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending_login',
    space_state TEXT NOT NULL DEFAULT 'closed',
    space_verified_at TEXT,
    space_message TEXT NOT NULL DEFAULT '独立空间已就绪，点击打开进行扫码登录或后台同步。',
    browser_config_json TEXT NOT NULL,
    followers INTEGER NOT NULL DEFAULT 0,
    daily_follower_delta INTEGER NOT NULL DEFAULT 0,
    daily_views INTEGER NOT NULL DEFAULT 0,
    works_count INTEGER NOT NULL DEFAULT 0,
    unread_comments INTEGER NOT NULL DEFAULT 0,
    unread_messages INTEGER NOT NULL DEFAULT 0,
    last_synced_at TEXT,
    stats_date TEXT,
    mcp_session_token TEXT,
    mcp_session_name TEXT,
    active_mcp_action TEXT,
    deleted_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS account_daily_metrics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id TEXT NOT NULL,
    stats_date TEXT NOT NULL,
    followers INTEGER NOT NULL DEFAULT 0,
    daily_follower_delta INTEGER NOT NULL DEFAULT 0,
    daily_views INTEGER NOT NULL DEFAULT 0,
    works_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    UNIQUE(account_id, stats_date),
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS publish_tasks (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    account_name TEXT NOT NULL,
    type TEXT NOT NULL DEFAULT 'video',
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    tags_json TEXT NOT NULL DEFAULT '[]',
    media_paths_json TEXT NOT NULL DEFAULT '[]',
    cover_path TEXT,
    visibility TEXT NOT NULL DEFAULT 'public',
    schedule_time TEXT,
    dry_run INTEGER NOT NULL DEFAULT 1,
    headless INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'queued',
    source TEXT NOT NULL DEFAULT 'web',
    progress_text TEXT NOT NULL DEFAULT '等待执行',
    error_message TEXT,
    screenshot_path TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mcp_audit_logs (
    id TEXT PRIMARY KEY,
    account_id TEXT,
    account_name TEXT,
    tool_name TEXT NOT NULL,
    args_summary TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'succeeded',
    result_summary TEXT NOT NULL DEFAULT '',
    duration_ms INTEGER,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS interactions (
    id TEXT PRIMARY KEY,
    account_id TEXT NOT NULL,
    account_name TEXT NOT NULL,
    kind TEXT NOT NULL,
    author_name TEXT NOT NULL,
    author_avatar TEXT,
    content TEXT NOT NULL,
    media_url TEXT,
    work_title TEXT,
    time_label TEXT NOT NULL DEFAULT '',
    is_unread INTEGER NOT NULL DEFAULT 1,
    replied_text TEXT,
    replied_at TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
  );
`);

function formatDateOffset(daysAgo: number): string {
  const d = new Date();
  d.setDate(d.getDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function seedInitialDataIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM accounts').get() as { cnt: number };
  if (row.cnt > 0) return;

  const now = new Date().toISOString();
  const today = formatDateOffset(0);
  const yesterday = formatDateOffset(1);

  const demoAccounts = [
    {
      id: 'acc_tech_lab',
      name: '极简科技研究所',
      category: '数码效率',
      avatar_text: '科',
      avatar_color: '#0ea5e9',
      douyin_id: 'dy_techlab_01',
      phone_masked: '186****2048',
      strategy: '工作日 19:00 定时推送',
      notes: '专注效率工具、桌面好物与 AI 工作流评测，节奏紧凑。',
      starred: 1,
      status: 'connected',
      space_verified_at: '12/15 17:33',
      space_message: '独立空间已关闭，本地 Cookie 与登录凭证安全保留。',
      browser_config_json: JSON.stringify({
        engine: 'playwright',
        profileDir: path.join(PROFILES_DIR, 'acc_tech_lab'),
      }),
      followers: 12840,
      daily_follower_delta: 146,
      daily_views: 48200,
      works_count: 64,
      last_synced_at: now,
      stats_date: yesterday,
      mcp_session_token: 'dy_sess_tech_01a9f2',
      mcp_session_name: '运营会话 · 极简科技研究所',
    },
    {
      id: 'acc_film_walk',
      name: '城市胶片漫游',
      category: '影像摄影',
      avatar_text: '片',
      avatar_color: '#f59e0b',
      douyin_id: 'dy_filmwalk_88',
      phone_masked: '139****8812',
      strategy: '隔日 20:30 图文+短视频',
      notes: '城市扫街、复古胶片调色预设分享，高互动图文为主。',
      starred: 0,
      status: 'connected',
      space_verified_at: '12/15 18:01',
      space_message: 'AdsPower 指纹环境已待机，登录态正常。',
      browser_config_json: JSON.stringify({
        engine: 'adspower',
        fingerprintProviderApi: 'http://local.adspower.net:50325',
        fingerprintProfileId: 'j9k2m0x',
      }),
      followers: 8420,
      daily_follower_delta: 52,
      daily_views: 19600,
      works_count: 89,
      last_synced_at: now,
      stats_date: yesterday,
      mcp_session_token: 'dy_sess_film_88c4b1',
      mcp_session_name: '运营会话 · 城市胶片漫游',
    },
    {
      id: 'acc_coffee_lab',
      name: '手冲咖啡实验室',
      category: '生活方式',
      avatar_text: '咖',
      avatar_color: '#10b981',
      douyin_id: 'dy_coffeelab_99',
      phone_masked: '177****3391',
      strategy: '每日午间 12:30 固定发布',
      notes: '精品咖啡豆测评与手冲参数分享，固定竖屏特写。',
      starred: 0,
      status: 'connected',
      space_verified_at: '12/15 18:54',
      space_message: 'BitBrowser 独立指纹窗口已归档。',
      browser_config_json: JSON.stringify({
        engine: 'bitbrowser',
        fingerprintProviderApi: 'http://127.0.0.1:54345',
        fingerprintProfileId: 'bb_882104a',
      }),
      followers: 5190,
      daily_follower_delta: 38,
      daily_views: 11340,
      works_count: 53,
      last_synced_at: now,
      stats_date: yesterday,
      mcp_session_token: 'dy_sess_coffee_53e1d7',
      mcp_session_name: '运营会话 · 手冲咖啡实验室',
    },
    {
      id: 'acc_indie_log',
      name: '独立开发日记',
      category: '科技创业',
      avatar_text: '码',
      avatar_color: '#f43f5e',
      douyin_id: 'dy_indielog_07',
      phone_masked: '135****6120',
      strategy: '每周三、五、日 21:00 发布',
      notes: '记录 AI 产品从 0 到 1 过程，等待首次扫码初始化。',
      starred: 0,
      status: 'pending_login',
      space_verified_at: null,
      space_message: '待首次扫码鉴权，点击「独立空间」即可拉起浏览器窗口。',
      browser_config_json: JSON.stringify({
        engine: 'custom_cdp',
        cdpEndpoint: 'http://127.0.0.1:9222',
      }),
      followers: 420,
      daily_follower_delta: 0,
      daily_views: 0,
      works_count: 9,
      last_synced_at: null,
      stats_date: null,
      mcp_session_token: null,
      mcp_session_name: null,
    },
  ];

  const insertAcc = db.prepare(`
    INSERT INTO accounts (
      id, name, platform, category, avatar_text, avatar_color, douyin_id, phone_masked,
      strategy, notes, starred, status, space_state, space_verified_at, space_message,
      browser_config_json, followers, daily_follower_delta, daily_views, works_count,
      last_synced_at, stats_date, mcp_session_token, mcp_session_name, created_at, updated_at
    ) VALUES (
      @id, @name, '抖音', @category, @avatar_text, @avatar_color, @douyin_id, @phone_masked,
      @strategy, @notes, @starred, @status, 'closed', @space_verified_at, @space_message,
      @browser_config_json, @followers, @daily_follower_delta, @daily_views, @works_count,
      @last_synced_at, @stats_date, @mcp_session_token, @mcp_session_name, @now, @now
    )
  `);

  const insertMetric = db.prepare(`
    INSERT OR REPLACE INTO account_daily_metrics (
      account_id, stats_date, followers, daily_follower_delta, daily_views, works_count, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  for (const acc of demoAccounts) {
    insertAcc.run({ ...acc, now });
    if (acc.status === 'connected') {
      for (let d = 29; d >= 1; d--) {
        const date = formatDateOffset(d);
        const wave = Math.sin(d * 0.65) * 0.25 + 1;
        const spike = d === 7 ? 2.1 : 1;
        const views = Math.round((acc.daily_views * 0.72 * wave * spike) / 10) * 10;
        const delta = Math.max(2, Math.round(acc.daily_follower_delta * (0.65 + (d % 5) * 0.14)));
        const histFollowers = Math.max(100, acc.followers - d * Math.max(4, Math.round(acc.daily_follower_delta * 0.6)));
        insertMetric.run(acc.id, date, histFollowers, delta, views, Math.max(10, acc.works_count - Math.floor(d / 3)), now);
      }
    }
  }

  db.prepare(`
    INSERT INTO publish_tasks (
      id, account_id, account_name, type, title, description, tags_json, media_paths_json,
      visibility, schedule_time, dry_run, status, source, progress_text, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'task_demo_01',
    'acc_tech_lab',
    '极简科技研究所',
    'video',
    '3 分钟搭好 AI Agent 自动发抖音工作流，实测零串号',
    '用独立浏览器空间配合 MCP，把重复上传交给 AI 自动完成。',
    JSON.stringify(['AI工作流', '效率工具', '独立开发']),
    JSON.stringify(['/Volumes/私用素材盘/素材/demo.mp4']),
    'public',
    `${today}T19:00:00`,
    1,
    'scheduled',
    'mcp',
    '已排期，等待 19:00 触发独立空间发布',
    now,
    now
  );

  db.prepare(`
    INSERT INTO mcp_audit_logs (
      id, account_id, account_name, tool_name, args_summary, status, result_summary, duration_ms, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    'log_demo_01',
    'acc_tech_lab',
    '极简科技研究所',
    'publish_work',
    'title="3 分钟搭好 AI Agent 自动发抖音..." dryRun=true',
    'succeeded',
    '已加入排期队列 (task_demo_01)',
    142,
    now
  );
}

seedInitialDataIfEmpty();

// 兼容已存在旧表，补充 avatar_url 列
try {
  db.exec('ALTER TABLE accounts ADD COLUMN avatar_url TEXT;');
} catch {
  // column already exists
}
try {
  db.exec('ALTER TABLE publish_tasks ADD COLUMN headless INTEGER NOT NULL DEFAULT 0;');
} catch {
  // column already exists
}
try {
  db.exec('ALTER TABLE accounts ADD COLUMN deleted_at TEXT;');
} catch {
  // column already exists
}
try {
  db.exec('ALTER TABLE accounts ADD COLUMN unread_comments INTEGER NOT NULL DEFAULT 0;');
} catch {
  // column already exists
}
try {
  db.exec('ALTER TABLE accounts ADD COLUMN unread_messages INTEGER NOT NULL DEFAULT 0;');
} catch {
  // column already exists
}
try {
  db.exec('ALTER TABLE interactions ADD COLUMN media_url TEXT;');
} catch {
  // column already exists
}

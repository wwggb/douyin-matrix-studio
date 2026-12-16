import fs from 'node:fs';
import path from 'node:path';
import type { Page } from 'playwright-core';
import type { InteractionKind, InteractionRecord, PublishTaskRecord } from '@douyin-matrix/shared';
import { SCREENSHOTS_DIR } from '../db/client.js';

export const DOUYIN_CREATOR_HOME = 'https://creator.douyin.com/creator-micro/home';
export const DOUYIN_CREATOR_UPLOAD = 'https://creator.douyin.com/creator-micro/content/upload';
export const DOUYIN_CREATOR_IMAGE_UPLOAD = 'https://creator.douyin.com/creator-micro/content/upload?default-tab=3';
export const DOUYIN_CREATOR_COMMENTS = 'https://creator.douyin.com/creator-micro/interactive/comment';
export const DOUYIN_CREATOR_CHAT = 'https://creator.douyin.com/creator-micro/data/following/chat';
export const DOUYIN_MAIN_HOME = 'https://www.douyin.com/';

export interface ScrapedInteractionItem {
  kind: InteractionKind;
  authorName: string;
  authorAvatar?: string | null;
  content: string;
  workTitle?: string | null;
  timeLabel?: string;
  isUnread?: boolean;
}

export interface ScrapedMetrics {
  loggedIn: boolean;
  nickname?: string;
  avatarUrl?: string;
  followers?: number;
  dailyFollowerDelta?: number;
  dailyViews?: number;
  worksCount?: number;
  douyinId?: string;
  unreadComments?: number;
  unreadMessages?: number;
  previewInteractions?: ScrapedInteractionItem[];
  message: string;
}

function parseChineseNumber(raw: string): number | undefined {
  const cleaned = raw.replace(/,/g, '').trim();
  const match = cleaned.match(/(-?[0-9]+(?:\.[0-9]+)?)\s*(万|w|W|亿)?/);
  if (!match) return undefined;
  const base = Number(match[1]);
  if (Number.isNaN(base)) return undefined;
  if (match[2] === '亿') return Math.round(base * 100000000);
  if (match[2]) return Math.round(base * 10000);
  return Math.round(base);
}

function extractSelfUserFromJson(
  node: unknown,
  found: Partial<ScrapedMetrics>,
  depth = 0
) {
  if (!node || typeof node !== 'object' || Array.isArray(node) || depth > 5) return;

  const obj = node as Record<string, unknown>;

  if (!found.nickname) {
    const nick = obj.nickname ?? obj.user_name ?? obj.screen_name;
    if (typeof nick === 'string' && nick.trim().length > 0 && nick.trim().length <= 40) {
      found.nickname = nick.trim();
    }
  }

  if (!found.avatarUrl) {
    const directAvatar = obj.avatar_url ?? obj.avatar;
    if (typeof directAvatar === 'string' && directAvatar.startsWith('http')) {
      found.avatarUrl = directAvatar;
    } else {
      for (const k of ['avatar_larger', 'avatar_medium', 'avatar_thumb']) {
        const av = obj[k] as { url_list?: string[] } | undefined;
        if (av?.url_list?.[0]?.startsWith('http')) {
          found.avatarUrl = av.url_list[0];
          break;
        }
      }
    }
  }

  if (!found.douyinId) {
    const uid = obj.unique_id;
    const sid = obj.short_id;
    if (typeof uid === 'string' && uid.trim().length >= 3) {
      found.douyinId = uid.trim();
    } else if ((typeof sid === 'string' || typeof sid === 'number') && String(sid).trim().length >= 4) {
      found.douyinId = String(sid).trim();
    }
  }

  const readNum = (keys: string[]): number | undefined => {
    for (const k of keys) {
      const v = obj[k];
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) return Math.round(v);
      if (typeof v === 'string' && /^[0-9]+$/.test(v.trim())) return Number(v.trim());
    }
    return undefined;
  };

  if (found.followers === undefined) {
    found.followers = readNum([
      'mplatform_followers_count',
      'follower_count',
      'fans_count',
      'total_fans',
    ]);
  }
  if (found.worksCount === undefined) {
    found.worksCount = readNum(['aweme_count', 'works_count', 'total_item_count', 'item_count']);
  }

  for (const val of Object.values(obj)) {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      extractSelfUserFromJson(val, found, depth + 1);
    }
  }
}

export async function inspectCreatorSession(page: Page): Promise<ScrapedMetrics> {
  const intercepted: Partial<ScrapedMetrics> = {};

  const onResponse = async (res: import('playwright-core').Response) => {
    try {
      const url = res.url();
      if (!url.includes('creator.douyin.com')) return;
      const ct = res.headers()['content-type'] || '';
      if (!ct.includes('application/json')) return;
      // 严格排除热门榜单、推荐灵感、课程活动等非本人数据接口
      if (/hot|billboard|recommend|inspiration|course|material|banner|activity|feed/i.test(url)) {
        return;
      }
      if (/\/user\/info|\/media\/user|\/account\/info|\/profile\/self/i.test(url)) {
        const json = await res.json().catch(() => null);
        if (json) {
          extractSelfUserFromJson(json, intercepted);
        }
      }
    } catch {
      // ignore non-json or closed response
    }
  };

  page.on('response', onResponse);
  await page.route('**/*', (route) => {
    const type = route.request().resourceType();
    if (type === 'media' || type === 'font') return route.abort();
    return route.continue();
  });
  try {
    await page.goto(DOUYIN_CREATOR_HOME, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForLoadState('networkidle', { timeout: 2500 }).catch(() => {});
    await page.waitForTimeout(1000);
  } finally {
    page.off('response', onResponse);
    await page.unroute('**/*').catch(() => {});
  }

  const currentUrl = page.url();
  const domData = await page
    .evaluate(() => {
      const text = document.body?.innerText || '';
      const imgs = Array.from(document.querySelectorAll('img'))
        .map((img) => ({
          src: img.currentSrc || img.src || '',
          w: img.naturalWidth || img.width || 0,
          h: img.naturalHeight || img.height || 0,
        }))
        .filter((i) => i.src.includes('douyinpic.com') && i.w >= 32 && i.h >= 32);
      const avatarImg =
        imgs.find((i) => i.src.includes('avatar'))?.src || imgs[0]?.src || '';
      return { text, avatarImg };
    })
    .catch(() => ({ text: '', avatarImg: '' }));

  const bodyText = domData.text;
  const isLoginGate =
    currentUrl.includes('login') ||
    bodyText.includes('扫码登录') ||
    bodyText.includes('手机号登录') ||
    bodyText.includes('我是创作者');

  if (isLoginGate) {
    return {
      loggedIn: false,
      message: '未检测到有效登录态，请点击「打开独立空间」完成抖音创作者中心扫码登录。',
    };
  }

  // 仅从「本人头部信息」与「数据中心 / 数据概览」区块解析指标，绝不误抓下方热门榜单
  const overviewStart = bodyText.search(/数据中心|数据概览|核心数据|作品数据/);
  const overviewSection =
    overviewStart >= 0
      ? bodyText.slice(overviewStart, overviewStart + 900).split(/互动管理|创作灵感|热点榜单|热门视频|创作学院|运营活动/)[0]
      : bodyText.slice(0, 900);

  // 解析右下角「互动管理」未读红点与最新预览
  const interactStart = bodyText.search(/互动管理/);
  const interactSection = interactStart >= 0 ? bodyText.slice(interactStart, interactStart + 800) : '';
  const unreadCommentsMatch = interactSection.match(/作品评论\s*\+?(\d+)/);
  const unreadMessagesMatch = interactSection.match(/私信消息\s*\+?(\d+)/);
  const unreadComments = unreadCommentsMatch ? Number(unreadCommentsMatch[1]) : 0;
  const unreadMessages = unreadMessagesMatch ? Number(unreadMessagesMatch[1]) : 0;

  const previewInteractions: ScrapedInteractionItem[] = [];
  if (interactSection) {
    const commentBlock = interactSection.split(/私信消息/)[0] || '';
    const commentLines = commentBlock
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !/^互动管理$|^作品评论$|^\+?\d+$|^评论管理$/.test(l));
    if (commentLines.length >= 1) {
      const contentLine = commentLines[0];
      const sourceLine = commentLines.find((l) => l.startsWith('来源')) || '';
      const timeLine = commentLines.find((l) => /\d{2}-\d{2}\s+\d{2}:\d{2}/.test(l)) || '';
      previewInteractions.push({
        kind: 'comment',
        authorName: sourceLine.replace(/^来源[:：\s]*/, '').slice(0, 28) || '作品评论',
        content: contentLine,
        timeLabel: timeLine,
        isUnread: unreadComments > 0,
      });
    }

    const dmSplit = interactSection.split(/私信消息/);
    if (dmSplit[1]) {
      const dmLines = dmSplit[1]
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !/^\+?\d+$|^私信管理$/.test(l));
      if (dmLines.length >= 1) {
        const contentLine = dmLines[0];
        const authorLine = dmLines[1] && !/\d{2}-\d{2}/.test(dmLines[1]) ? dmLines[1] : '私信联系人';
        const timeLine = dmLines.find((l) => /\d{2}-\d{2}\s+\d{2}:\d{2}/.test(l)) || '';
        previewInteractions.push({
          kind: 'message',
          authorName: authorLine.slice(0, 28),
          content: contentLine,
          timeLabel: timeLine,
          isUnread: unreadMessages > 0,
        });
      }
    }
  }

  const matchIn = (text: string, labelPattern: string): number | undefined => {
    const afterRe = new RegExp(`(?:${labelPattern})\\s*[\\n:：]?\\s*([0-9.,]+\\s*[万wW亿]?)`);
    const beforeRe = new RegExp(`([0-9.,]+\\s*[万wW亿]?)\\s*\\n?\\s*(?:${labelPattern})`);
    const m1 = text.match(afterRe);
    if (m1) return parseChineseNumber(m1[1]);
    const m2 = text.match(beforeRe);
    if (m2) return parseChineseNumber(m2[1]);
    return undefined;
  };

  const headerSection = bodyText.slice(0, 800);
  const douyinIdMatch = headerSection.match(/抖音号[:：\s]*([A-Za-z0-9_.-]{3,30})/);
  let domNickname: string | undefined;
  if (douyinIdMatch) {
    const lines = headerSection
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const idIdx = lines.findIndex((l) => l.includes('抖音号'));
    if (idIdx > 0) {
      const candidate = lines[idIdx - 1];
      if (candidate && candidate.length <= 32 && !candidate.includes('创作者')) {
        domNickname = candidate;
      }
    }
  }

  return {
    loggedIn: true,
    nickname: intercepted.nickname || domNickname,
    avatarUrl: intercepted.avatarUrl || domData.avatarImg || undefined,
    douyinId: intercepted.douyinId || douyinIdMatch?.[1],
    followers: intercepted.followers ?? matchIn(headerSection, '粉丝数|粉丝指数|粉丝总量|粉丝'),
    worksCount: intercepted.worksCount ?? matchIn(headerSection, '作品数|作品总量|作品'),
    dailyViews: matchIn(overviewSection, '作品播放|视频播放|播放量'),
    dailyFollowerDelta: matchIn(overviewSection, '净增粉丝|新增粉丝|涨粉'),
    unreadComments,
    unreadMessages,
    previewInteractions,
    message: '创作者中心登录态有效，已同步本人最新数据与互动红点。',
  };
}

/** 抓取创作者中心「评论管理」与「私信管理」详细列表 */
export async function scrapeCreatorInteractions(page: Page): Promise<ScrapedInteractionItem[]> {
  const results: ScrapedInteractionItem[] = [];

  await page.route('**/*', (route) => {
    const type = route.request().resourceType();
    if (type === 'media' || type === 'font') return route.abort();
    return route.continue();
  });

  try {
    // 1. 抓取评论管理
    await page.goto(DOUYIN_CREATOR_COMMENTS, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(2200);
    const commentItems = await page
      .evaluate(() => {
        const items: Array<{ authorName: string; content: string; timeLabel: string; workTitle: string }> = [];
        const rows = Array.from(
          document.querySelectorAll('[class*="comment-item"], [class*="commentItem"], [class*="comment-card"], li')
        );
        for (const el of rows) {
          const text = (el as HTMLElement).innerText?.trim() || '';
          if (!text || text.length < 4 || text.length > 400) continue;
          if (!text.includes('回复') && !/\d{2}-\d{2}|\d+分钟前|\d+小时前|刚刚|昨天/.test(text)) continue;
          const lines = text
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !/^(回复|删除|置顶|点赞|举报|\d+)$/.test(l));
          if (lines.length >= 2) {
            const timeLine = lines.find((l) => /\d{2}-\d{2}|分钟前|小时前|刚刚|昨天/.test(l)) || '';
            const nonTime = lines.filter((l) => l !== timeLine);
            items.push({
              authorName: (nonTime[0] || '评论用户').slice(0, 32),
              content: (nonTime[1] || nonTime[0] || '').slice(0, 220),
              timeLabel: timeLine,
              workTitle: (nonTime[2] || '').slice(0, 60),
            });
          }
          if (items.length >= 18) break;
        }
        return items;
      })
      .catch(() => []);

    for (const c of commentItems) {
      results.push({
        kind: 'comment',
        authorName: c.authorName,
        content: c.content,
        workTitle: c.workTitle || null,
        timeLabel: c.timeLabel,
        isUnread: true,
      });
    }

    // 2. 抓取私信管理
    await page.goto(DOUYIN_CREATOR_CHAT, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(2200);
    const dmItems = await page
      .evaluate(() => {
        const items: Array<{ authorName: string; content: string; timeLabel: string }> = [];
        const rows = Array.from(
          document.querySelectorAll('[class*="chat-item"], [class*="session-item"], [class*="conversation"], [role="listitem"], li')
        );
        for (const el of rows) {
          const text = (el as HTMLElement).innerText?.trim() || '';
          if (!text || text.length < 3 || text.length > 300) continue;
          const lines = text
            .split('\n')
            .map((l) => l.trim())
            .filter((l) => l && !/^\d+$/.test(l));
          if (lines.length >= 2) {
            const timeLine = lines.find((l) => /\d{2}-\d{2}|\d{2}:\d{2}|昨天|分钟前/.test(l)) || '';
            const nonTime = lines.filter((l) => l !== timeLine);
            if (nonTime.length >= 2) {
              items.push({
                authorName: nonTime[0].slice(0, 32),
                content: nonTime[1].slice(0, 200),
                timeLabel: timeLine,
              });
            }
          }
          if (items.length >= 18) break;
        }
        return items;
      })
      .catch(() => []);

    for (const m of dmItems) {
      results.push({
        kind: 'message',
        authorName: m.authorName,
        content: m.content,
        timeLabel: m.timeLabel,
        isUnread: true,
      });
    }
  } finally {
    await page.unroute('**/*').catch(() => {});
  }

  return results;
}

/** 在账号独立空间内回复指定评论或私信 */
export async function replyDouyinInteraction(
  page: Page,
  item: InteractionRecord,
  replyText: string
): Promise<string> {
  const targetUrl = item.kind === 'comment' ? DOUYIN_CREATOR_COMMENTS : DOUYIN_CREATOR_CHAT;
  await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await page.waitForTimeout(2200);

  if (page.url().includes('login')) {
    throw new Error('当前账号独立空间未登录，无法自动回复');
  }

  if (item.kind === 'comment') {
    const row = page.getByText(item.content.slice(0, 14), { exact: false }).first();
    if ((await row.count()) > 0) {
      await row.scrollIntoViewIfNeeded().catch(() => {});
    }
    const replyBtn = page.getByText(/^回复$/).first();
    if ((await replyBtn.count()) > 0) {
      await replyBtn.click().catch(() => {});
      await page.waitForTimeout(600);
    }
    const input = page.locator('textarea, input[placeholder*="回复"], [contenteditable="true"]').first();
    if ((await input.count()) === 0) {
      throw new Error('未在评论管理页找到回复输入框');
    }
    await input.click();
    await page.keyboard.type(replyText, { delay: 18 });
    const sendBtn = page.getByRole('button', { name: /^(发送|回复|发布)$/ }).first();
    if ((await sendBtn.count()) > 0) {
      await sendBtn.click();
      await page.waitForTimeout(1500);
    }
    return '已在抖音创作者中心提交评论回复';
  } else {
    const contact = page.getByText(item.authorName.slice(0, 12), { exact: false }).first();
    if ((await contact.count()) > 0) {
      await contact.click().catch(() => {});
      await page.waitForTimeout(1000);
    }
    const editor = page.locator('textarea, [contenteditable="true"]').last();
    if ((await editor.count()) === 0) {
      throw new Error('未在私信管理页找到消息输入框');
    }
    await editor.click();
    await page.keyboard.type(replyText, { delay: 18 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(1500);
    return '已在抖音创作者中心发送私信回复';
  }
}

export async function executeDouyinPublish(
  page: Page,
  task: PublishTaskRecord,
  onProgress: (text: string) => void
): Promise<{ screenshotPath: string; summary: string }> {
  const targetUploadUrl = task.type === 'image' ? DOUYIN_CREATOR_IMAGE_UPLOAD : DOUYIN_CREATOR_UPLOAD;
  onProgress(`正在进入抖音创作者中心（${task.type === 'image' ? '图文' : '视频'}发布页）...`);
  await page.goto(targetUploadUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForTimeout(2500);

  const bodyText = await page.evaluate(() => document.body?.innerText || '').catch(() => '');
  if (page.url().includes('login') || bodyText.includes('扫码登录')) {
    throw new Error('当前账号独立空间未登录，请先打开空间完成扫码鉴权后再发布。');
  }

  // 若为图文模式，尝试点击「发布图文」Tab 兜底
  if (task.type === 'image') {
    const imgTab = page.getByText('发布图文', { exact: false }).first();
    if ((await imgTab.count()) > 0) {
      await imgTab.click().catch(() => {});
      await page.waitForTimeout(1200);
    }
  }

  // 检查本地媒体文件并注入上传控件
  const existingFiles = task.mediaPaths.filter((p) => p && fs.existsSync(p));
  if (existingFiles.length > 0) {
    onProgress(`正在上传 ${existingFiles.length} 个本地媒体文件...`);
    const fileInput =
      task.type === 'image'
        ? page.locator('input[type="file"][accept*="image"], input[type="file"]').first()
        : page.locator('input[type="file"][accept*="video"], input[type="file"]').first();
    if ((await fileInput.count()) > 0) {
      await fileInput.setInputFiles(existingFiles);
      onProgress('文件已注入，正在等待抖音解析与发布表单展开...');
      // 等待标题输入框或内容编辑器出现（最长 45 秒以兼容较大视频）
      await page
        .locator('input[placeholder*="标题"], input[placeholder*="填写作品标题"], [contenteditable="true"]')
        .first()
        .waitFor({ state: 'visible', timeout: 45000 })
        .catch(() => {});
      await page.waitForTimeout(2000);
    }
  } else {
    if (!task.dryRun) {
      throw new Error('真实发布需要至少拖入或提供一个存在的本地视频/图片文件。');
    }
    onProgress('未提供本机存在的媒体文件路径，跳过文件上传步骤，继续 Dry-Run 校验...');
  }

  // 填写标题与正文/标签
  onProgress('正在填充作品标题、正文与话题标签...');
  const titleInput = page
    .locator('input[placeholder*="标题"], input[placeholder*="填写作品标题"]')
    .first();
  if ((await titleInput.count()) > 0) {
    await titleInput.fill(task.title).catch(() => {});
  }

  const tagsText = task.tags.map((t) => (t.startsWith('#') ? t : `#${t}`)).join(' ');
  const fullDesc = [task.description, tagsText].filter(Boolean).join('\n');
  const descEditor = page.locator('.zone-container[contenteditable="true"], [contenteditable="true"], textarea').first();
  if (fullDesc && (await descEditor.count()) > 0) {
    await descEditor.click().catch(() => {});
    await page.keyboard.type(fullDesc, { delay: 18 }).catch(() => {});
    await page.waitForTimeout(800);
  }

  const screenshotName = `${task.id}_${Date.now()}.png`;
  const screenshotPath = path.join(SCREENSHOTS_DIR, screenshotName);
  await page.screenshot({ path: screenshotPath, fullPage: false }).catch(() => {});

  if (task.dryRun) {
    onProgress('表单已填充，正在点击「暂存离开 / 存草稿」...');
    const draftBtn = page
      .getByRole('button', { name: /暂存离开|存草稿|保存草稿/ })
      .first();
    const draftFallback = page.locator('button:has-text("暂存离开"), button:has-text("存草稿"), button:has-text("保存草稿")').first();

    let savedDraft = false;
    if ((await draftBtn.count()) > 0) {
      await draftBtn.scrollIntoViewIfNeeded().catch(() => {});
      await draftBtn.click().catch(() => {});
      savedDraft = true;
    } else if ((await draftFallback.count()) > 0) {
      await draftFallback.scrollIntoViewIfNeeded().catch(() => {});
      await draftFallback.click().catch(() => {});
      savedDraft = true;
    }

    if (savedDraft) {
      // 等待抖音草稿保存请求完成（若弹出二次确认弹窗则自动点确认）
      await page.waitForTimeout(1500);
      const confirmBtn = page.getByRole('button', { name: /^(确定|确认|保存|暂存离开)$/ }).first();
      if ((await confirmBtn.count()) > 0 && (await confirmBtn.isVisible().catch(() => false))) {
        await confirmBtn.click().catch(() => {});
      }
      await page.waitForTimeout(2500);
    }

    await page.screenshot({ path: screenshotPath, fullPage: false }).catch(() => {});
    onProgress(
      savedDraft
        ? '已存入抖音草稿箱并截屏留档，即将关闭独立空间。'
        : '已完成填表并截屏，但未检测到「暂存离开/存草稿」按钮（可能文件尚未解析完成）。'
    );
    return {
      screenshotPath,
      summary: savedDraft
        ? '已自动上传填表并存入抖音草稿箱，空间已关闭。'
        : '已填表截屏，但未找到草稿按钮，请检查截屏。',
    };
  }

  onProgress('正在等待上传就绪并点击「发布」...');
  const publishBtn = page.getByRole('button', { name: /^发布$/ }).first();
  if ((await publishBtn.count()) === 0) {
    throw new Error('未在当前页面找到「发布」按钮，请检查媒体文件是否仍在上传或需要人工确认。');
  }

  await publishBtn.waitFor({ state: 'visible', timeout: 30000 }).catch(() => {});
  await publishBtn.click();
  await page.waitForTimeout(3500);
  await page.screenshot({ path: screenshotPath, fullPage: false }).catch(() => {});

  return {
    screenshotPath,
    summary: '已提交至抖音创作者中心真实发布流程。',
  };
}

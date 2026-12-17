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
  mediaUrl?: string | null;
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

  // 精准定位正文里的「账号总览」数据区（避开左侧导航栏的「数据中心」）
  const overviewStart = bodyText.search(/账号总览|统计周期：/);
  const overviewSection =
    overviewStart >= 0
      ? bodyText.slice(overviewStart, overviewStart + 900).split(/收入变现|互动管理|活动管理/)[0]
      : '';

  // 解析右下角「互动管理」未读评论红点与最新预览（仅监控评论区）
  const interactStart = bodyText.search(/互动管理/);
  const interactSection =
    interactStart >= 0
      ? bodyText.slice(interactStart, interactStart + 700).split(/私信消息|活动管理|快捷导航/)[0]
      : '';
  const unreadCommentsMatch = interactSection.match(/作品评论\s*\+?(\d+)/);
  const unreadComments = unreadCommentsMatch ? Number(unreadCommentsMatch[1]) : 0;

  const previewInteractions: ScrapedInteractionItem[] = [];
  if (interactSection) {
    const commentLines = interactSection
      .split('\n')
      .map((l) => l.trim())
      .filter(
        (l) =>
          l &&
          !/^互动管理$|^作品评论$|^\+?\d+$|^评论管理$|暂无评论|暂无新的评论/.test(l)
      );
    if (commentLines.length >= 1) {
      const contentLine = commentLines[0];
      const sourceLine = commentLines.find((l) => l.startsWith('来源')) || '';
      const timeLine = commentLines.find((l) => /\d{2}-\d{2}\s+\d{2}:\d{2}/.test(l)) || '';
      previewInteractions.push({
        kind: 'comment',
        authorName: sourceLine.replace(/^来源[:：\s]*/, '').slice(0, 32) || '作品评论',
        content: contentLine,
        timeLabel: timeLine,
        isUnread: unreadComments > 0,
      });
    }
  }

  const matchIn = (text: string, labelPattern: string): number | undefined => {
    const afterRe = new RegExp(`(?:${labelPattern})\\s*[\\n:：]?\\s*(-?[0-9.,]+\\s*[万wW亿]?)`);
    const beforeRe = new RegExp(`(-?[0-9.,]+\\s*[万wW亿]?)\\s*\\n?\\s*(?:${labelPattern})`);
    const m1 = text.match(afterRe);
    if (m1) return parseChineseNumber(m1[1]);
    const m2 = text.match(beforeRe);
    if (m2) return parseChineseNumber(m2[1]);
    return undefined;
  };

  // 账号总览里的「播放量」紧跟在「近7日\n播放量\n播放量\n236」后面
  const overviewViewsMatch = overviewSection.match(/播放量\s*\n\s*([0-9.,]+\s*[万wW亿]?)/);
  const overviewViews = overviewViewsMatch
    ? parseChineseNumber(overviewViewsMatch[1])
    : matchIn(overviewSection, '作品播放|视频播放|播放量');
  const overviewDeltaMatch = overviewSection.match(/净增粉丝\s*\n\s*(-?[0-9.,]+)/);
  const overviewDelta = overviewDeltaMatch
    ? parseChineseNumber(overviewDeltaMatch[1])
    : matchIn(overviewSection, '净增粉丝|新增粉丝|涨粉');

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
    followers: intercepted.followers ?? matchIn(headerSection, '粉丝指数|粉丝数|粉丝总量|粉丝'),
    worksCount: intercepted.worksCount ?? matchIn(headerSection, '作品数|作品总量|作品'),
    dailyViews: overviewViews,
    dailyFollowerDelta: overviewDelta !== undefined ? Math.max(0, overviewDelta) : undefined,
    unreadComments,
    unreadMessages: 0,
    previewInteractions,
    message: '创作者中心登录态有效，已同步本人最新数据与评论红点。',
  };
}

/** 抓取创作者中心「互动管理预览 + 评论管理 + 私信管理」详细列表 */
export async function scrapeCreatorInteractions(page: Page): Promise<ScrapedInteractionItem[]> {
  const results: ScrapedInteractionItem[] = [];

  // 0. 先抓首页「互动管理」确保最新未读评论与私信预览一定入库
  const homeInfo = await inspectCreatorSession(page).catch(() => null);
  if (homeInfo?.previewInteractions?.length) {
    results.push(...homeInfo.previewInteractions);
  }

  await page.route('**/*', (route) => {
    const type = route.request().resourceType();
    if (type === 'media' || type === 'font') return route.abort();
    return route.continue();
  });

  // 拦截作品列表（记录视频标题）与评论列表 JSON 接口
  const itemTitles = new Map<string, string>();
  let currentWorkTitle: string | null = null;

  const onCommentRes = async (res: import('playwright-core').Response) => {
    try {
      const u = res.url();
      if (!(res.headers()['content-type'] || '').includes('json')) return;

      if (u.includes('/creator/item/list')) {
        const json = (await res.json().catch(() => null)) as {
          item_info_list?: Array<{ item_id?: string; item_id_plain?: string; title?: string; description?: string }>;
        } | null;
        for (const it of json?.item_info_list || []) {
          const title = (it.title || it.description || '').trim();
          if (it.item_id && title) itemTitles.set(String(it.item_id), title);
          if (it.item_id_plain && title) itemTitles.set(String(it.item_id_plain), title);
          if (!currentWorkTitle && title) currentWorkTitle = title;
        }
        return;
      }

      if (!u.includes('comment')) return;
      const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const list =
        (json?.comment_info_list as Array<Record<string, unknown>>) ||
        ((json?.data as Record<string, unknown>)?.comment_info_list as Array<Record<string, unknown>>) ||
        (json?.comments as Array<Record<string, unknown>>) ||
        [];
      const pushCommentObj = (c: Record<string, unknown>) => {
        const text = String(c.text || c.content || '').trim();
        const user = (c.user_info || c.user || {}) as Record<string, unknown>;
        const author = String(user.screen_name || user.nickname || '抖音用户');
        const avatarLarger = user.avatar_larger as { url_list?: string[] } | undefined;
        const avatarThumb = user.avatar_thumb as { url_list?: string[] } | undefined;
        const authorAvatar =
          avatarThumb?.url_list?.[0] || avatarLarger?.url_list?.[0] || null;

        const sticker = c.sticker as
          | { static_url?: { url_list?: string[] }; animate_url?: { url_list?: string[] } }
          | undefined;
        const imageList = c.image_list as
          | Array<{ medium_url?: { url_list?: string[] }; origin_url?: { url_list?: string[] } }>
          | undefined;
        const mediaUrl =
          sticker?.static_url?.url_list?.[0] ||
          sticker?.animate_url?.url_list?.[0] ||
          imageList?.[0]?.medium_url?.url_list?.[0] ||
          imageList?.[0]?.origin_url?.url_list?.[0] ||
          null;

        const awemeId = c.aweme_id ? String(c.aweme_id) : '';
        const workTitle = (awemeId && itemTitles.get(awemeId)) || currentWorkTitle;

        if (text || mediaUrl) {
          results.push({
            kind: 'comment',
            authorName: author,
            authorAvatar,
            content: text || '[图片评论]',
            mediaUrl,
            workTitle,
            timeLabel: c.create_time
              ? new Date(Number(c.create_time) * 1000).toLocaleString('zh-CN', {
                  month: '2-digit',
                  day: '2-digit',
                  hour: '2-digit',
                  minute: '2-digit',
                })
              : '',
            isUnread: true,
          });
        }
      };

      for (const c of list.slice(0, 20)) {
        pushCommentObj(c);
        const replies = c.reply_comment as Array<Record<string, unknown>> | undefined;
        if (Array.isArray(replies)) {
          for (const r of replies.slice(0, 5)) {
            pushCommentObj(r);
          }
        }
      }
    } catch {
      // ignore
    }
  };

  page.on('response', onCommentRes);
  try {
    // 1. 抓取评论管理页默认第 1 个作品的评论
    await page.goto(DOUYIN_CREATOR_COMMENTS, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page
      .getByText(/^回复$/)
      .first()
      .waitFor({ state: 'visible', timeout: 6000 })
      .catch(() => {});
    await page.waitForTimeout(1000);

    // 2. 自动打开「选择作品」抽屉遍历历史有评论的作品（精准匹配 .creator-unified-work-main）
    const pickBtn = page.getByRole('button', { name: /选择作品/ }).first();
    if ((await pickBtn.count()) > 0 && (await pickBtn.isVisible().catch(() => false))) {
      for (let idx = 1; idx <= 6; idx++) {
        const opened = await pickBtn.click({ timeout: 3000 }).then(() => true).catch(() => false);
        if (!opened) break;

        const workCards = page.locator('.creator-unified-work-main');
        const loaded = await workCards
          .first()
          .waitFor({ state: 'visible', timeout: 7000 })
          .then(() => true)
          .catch(() => false);
        if (!loaded) {
          await page.keyboard.press('Escape').catch(() => {});
          break;
        }

        const total = await workCards.count();
        if (total <= idx) {
          await page.keyboard.press('Escape').catch(() => {});
          break;
        }

        const candidate = workCards.nth(idx);
        const rawText = (await candidate.innerText({ timeout: 2500 }).catch(() => '')).trim();
        const lines = rawText.split('\n').map((l) => l.trim()).filter(Boolean);
        // 卡片最后一行数字即为该作品的评论数，为 0 则跳过
        const lastLine = lines.at(-1) || '';
        if (lastLine === '0') {
          await page.keyboard.press('Escape').catch(() => {});
          continue;
        }

        if (lines[0]) {
          currentWorkTitle = lines[0].slice(0, 60);
        }

        const commentResPromise = page
          .waitForResponse(
            (r) => r.url().includes('comment/list') && (r.headers()['content-type'] || '').includes('json'),
            { timeout: 6000 }
          )
          .catch(() => null);

        await candidate.scrollIntoViewIfNeeded().catch(() => {});
        const clicked = await candidate.click({ timeout: 3000 }).then(() => true).catch(() => false);
        if (!clicked) {
          await page.keyboard.press('Escape').catch(() => {});
          continue;
        }
        await commentResPromise;
        await page.waitForTimeout(600);
      }
    }
  } finally {
    page.off('response', onCommentRes);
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
    // 等待评论列表渲染出「回复」按钮（最多 8 秒）
    const replyBtn = page.getByText(/^回复$/).first();
    await replyBtn.waitFor({ state: 'visible', timeout: 8000 });
    await replyBtn.click();
    await page.waitForTimeout(600);

    // 精准定位点开「回复」后出现的 contenteditable 回复框
    let targetInput = page.locator('[contenteditable="true"][placeholder*="回复"]').last();
    if ((await targetInput.count()) === 0) {
      targetInput = page.locator('[contenteditable="true"]').last();
    }
    if ((await targetInput.count()) === 0) {
      throw new Error('未在评论管理页找到回复输入框');
    }

    await targetInput.scrollIntoViewIfNeeded().catch(() => {});
    await targetInput.click();
    await page.waitForTimeout(200);
    // 使用 insertText 原生输入中文/Emoji，确保触发 React onInput 激活发送按钮
    await page.keyboard.insertText(replyText);
    await page.waitForTimeout(500);

    // 仅匹配真正的「发送」按钮（绝不匹配左侧栏「作品发布」），等待其解除禁用态
    const activeSendBtn = page
      .locator('button:has-text("发送"):not([disabled]):not([class*="disabled"])')
      .last();
    await activeSendBtn.waitFor({ state: 'visible', timeout: 4000 }).catch(() => {});

    if ((await activeSendBtn.count()) === 0) {
      throw new Error('已输入回复内容，但抖音「发送」按钮未激活，请稍后重试');
    }

    // 严格监听抖音评论写入 POST 接口（排除 comment/info、list 等只读接口）
    const responsePromise = page
      .waitForResponse(
        (res) =>
          res.request().method() === 'POST' &&
          res.url().includes('douyin.com') &&
          /(?:comment\/(?:publish|reply|create|write)|reply\/publish)/i.test(res.url()),
        { timeout: 10000 }
      )
      .catch(() => null);

    await activeSendBtn.click();
    const apiRes = await responsePromise;
    if (!apiRes) {
      // 兜底检查页面是否真实渲染出刚发的回复文字
      await page.waitForTimeout(2000);
      const appeared = await page
        .evaluate((txt) => document.body.innerText.includes(txt), replyText)
        .catch(() => false);
      if (!appeared) {
        throw new Error('已点击发送，但未捕获到抖音评论写入接口响应且页面未出现回复内容（可能触发风控或需要前台验证）');
      }
      return '已在评论区确认回复内容出现';
    }
    const json = (await apiRes.json().catch(() => null)) as {
      status_code?: number;
      status_msg?: string;
    } | null;
    console.log('[douyin-reply]', apiRes.status(), apiRes.url().split('?')[0], json?.status_code, json?.status_msg);
    if (!apiRes.ok() || (json && json.status_code !== undefined && json.status_code !== 0)) {
      throw new Error(
        `抖音拒绝了回复请求 (${apiRes.status()}): ${json?.status_msg || '请检查账号状态或滑块验证'}`
      );
    }

    await page.waitForTimeout(800);
    return '抖音接口已确认回复成功';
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

function formatDouyinScheduleTime(raw: string): string {
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    // 若本身就是 "YYYY-MM-DD HH:mm" 直接规整返回
    return raw.replace('T', ' ').slice(0, 16);
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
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
    await page.keyboard.insertText(fullDesc).catch(async () => {
      await page.keyboard.type(fullDesc, { delay: 18 }).catch(() => {});
    });
    await page.waitForTimeout(800);
  }

  // 若设置了定时发布时间，直接在抖音发布页勾选「定时发布」并填入 YYYY-MM-DD HH:mm
  let formattedSchedule: string | null = null;
  if (task.scheduleTime) {
    formattedSchedule = formatDouyinScheduleTime(task.scheduleTime);
    onProgress(`正在抖音发布页设置原生定时发布：${formattedSchedule}...`);

    const scheduleRadio = page
      .locator('label:has-text("定时发布"), span:has-text("定时发布")')
      .first();
    if ((await scheduleRadio.count()) === 0) {
      throw new Error('未在抖音发布页找到「定时发布」选项，请确认素材已上传完成。');
    }
    await scheduleRadio.scrollIntoViewIfNeeded().catch(() => {});
    await scheduleRadio.click();
    await page.waitForTimeout(600);

    // 定位定时发布右侧的日期时间输入框（形如 2026-12-16 20:35）
    const dateInput = page
      .locator(
        'input[placeholder*="日期"], input[placeholder*="时间"], input[value*="-"][value*=":"]'
      )
      .last();
    await dateInput.waitFor({ state: 'visible', timeout: 5000 }).catch(() => {});
    if ((await dateInput.count()) === 0) {
      throw new Error('已勾选「定时发布」，但未找到日期时间输入框。');
    }

    await dateInput.click({ clickCount: 3 });
    await page.keyboard.press('Meta+A').catch(() => {});
    await page.keyboard.press('Control+A').catch(() => {});
    await page.keyboard.press('Backspace').catch(() => {});
    await dateInput.fill(formattedSchedule).catch(async () => {
      await page.keyboard.insertText(formattedSchedule!);
    });
    await page.keyboard.press('Enter').catch(() => {});
    await page.waitForTimeout(500);

    // 点击「发布时间」文字收起可能遮挡按钮的日历弹层
    await page.getByText('发布时间', { exact: false }).first().click().catch(() => {});
    await page.waitForTimeout(400);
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
    summary: formattedSchedule
      ? `已提交至抖音官方定时发布（${formattedSchedule}），电脑关机也会准时发。`
      : '已提交至抖音创作者中心真实发布流程。',
  };
}

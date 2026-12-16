import { useEffect, useState, type FormEvent } from 'react';
import { motion } from 'motion/react';
import type { AccountRecord, BrowserEngine, CreateAccountInput } from '@douyin-matrix/shared';
import { api } from '@/lib/api';
import { BaseModal } from './ui/dialog';
import { Button } from './ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from './ui/field';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';

interface AccountFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingAccount: AccountRecord | null;
  onSubmit: (data: CreateAccountInput, editingId?: string) => Promise<void>;
}

const ENGINES: Array<{ value: BrowserEngine; label: string; desc: string }> = [
  { value: 'playwright', label: 'Playwright 独立空间', desc: '全自动隔离空间，创建后直接扫码登录' },
  { value: 'ego', label: 'Ego 浏览器复用空间', desc: '直接复用本机已登录的 Ego Profile' },
  { value: 'adspower', label: 'AdsPower 指纹浏览器', desc: '通过 Local API 接管环境' },
  { value: 'bitbrowser', label: 'BitBrowser 比特浏览器', desc: '通过本地端口接管窗口' },
  { value: 'custom_cdp', label: '自定义 CDP 端口', desc: '兼容任意远程调试端口' },
];

export function AccountFormDialog({
  open,
  onOpenChange,
  editingAccount,
  onSubmit,
}: AccountFormDialogProps) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('美食图鉴');
  const [douyinId, setDouyinId] = useState('');
  const [phoneMasked, setPhoneMasked] = useState('');
  const [strategy, setStrategy] = useState('按每天固定时段运营');
  const [notes, setNotes] = useState('');
  const [engine, setEngine] = useState<BrowserEngine>('playwright');
  const [profileDir, setProfileDir] = useState('');
  const [proxyUrl, setProxyUrl] = useState('');
  const [egoProfileId, setEgoProfileId] = useState('');
  const [egoProfiles, setEgoProfiles] = useState<Array<{ id: string; name: string; isDefault: boolean }>>([]);
  const [fingerprintProviderApi, setFingerprintProviderApi] = useState('');
  const [fingerprintProfileId, setFingerprintProfileId] = useState('');
  const [cdpEndpoint, setCdpEndpoint] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      api.listEgoProfiles().then((res) => setEgoProfiles(res.profiles)).catch(() => {});
    }
  }, [open]);

  useEffect(() => {
    if (editingAccount) {
      setName(editingAccount.name);
      setCategory(editingAccount.category);
      setDouyinId(editingAccount.douyinId);
      setPhoneMasked(editingAccount.phoneMasked);
      setStrategy(editingAccount.strategy);
      setNotes(editingAccount.notes);
      setEngine(editingAccount.browserConfig.engine);
      setProfileDir(editingAccount.browserConfig.profileDir || '');
      setProxyUrl(editingAccount.browserConfig.proxyUrl || '');
      setEgoProfileId(editingAccount.browserConfig.egoProfileId || '');
      setFingerprintProviderApi(editingAccount.browserConfig.fingerprintProviderApi || '');
      setFingerprintProfileId(editingAccount.browserConfig.fingerprintProfileId || '');
      setCdpEndpoint(editingAccount.browserConfig.cdpEndpoint || '');
    } else {
      setName('');
      setCategory('综合内容');
      setDouyinId('');
      setPhoneMasked('');
      setStrategy('按每天固定时段运营');
      setNotes('');
      setEngine('playwright');
      setProfileDir('');
      setProxyUrl('');
      setEgoProfileId('');
      setFingerprintProviderApi('');
      setFingerprintProfileId('');
      setCdpEndpoint('');
    }
    setError('');
  }, [editingAccount, open]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError('请填写账号名称');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await onSubmit(
        {
          name: name.trim(),
          category: category.trim() || '综合内容',
          douyinId: douyinId.trim(),
          phoneMasked: phoneMasked.trim(),
          strategy: strategy.trim() || '按每天固定时段运营',
          notes: notes.trim(),
          browserConfig: {
            engine,
            profileDir: profileDir.trim() || undefined,
            proxyUrl: proxyUrl.trim() || undefined,
            egoProfileId: egoProfileId.trim() || undefined,
            fingerprintProviderApi: fingerprintProviderApi.trim() || undefined,
            fingerprintProfileId: fingerprintProfileId.trim() || undefined,
            cdpEndpoint: cdpEndpoint.trim() || undefined,
          },
        },
        editingAccount?.id
      );
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <BaseModal
      open={open}
      onOpenChange={onOpenChange}
      title={editingAccount ? `编辑账号 · ${editingAccount.name}` : '新增抖音矩阵账号'}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="acc-name">账号名称 *</FieldLabel>
            <Input
              id="acc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：家常味觉图鉴"
              aria-invalid={Boolean(error && !name.trim())}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor="acc-category">垂类标签</FieldLabel>
            <Input
              id="acc-category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              placeholder="例如：美食图鉴 / 好物测评"
            />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="acc-dyid">抖音号（可选）</FieldLabel>
            <Input
              id="acc-dyid"
              value={douyinId}
              onChange={(e) => setDouyinId(e.target.value)}
              placeholder="首次同步后也会自动抓取"
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="acc-phone">绑定手机号备注（脱敏）</FieldLabel>
            <Input
              id="acc-phone"
              value={phoneMasked}
              onChange={(e) => setPhoneMasked(e.target.value)}
              placeholder="例如：197****9594"
            />
          </Field>
        </div>

        {/* 隔离空间引擎选择 */}
        <Field>
          <FieldLabel>独立空间隔离引擎</FieldLabel>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {ENGINES.map((item) => (
              <button
                type="button"
                key={item.value}
                onClick={() => setEngine(item.value)}
                className={`rounded-xl border p-3 text-left transition-all cursor-pointer ${
                  engine === item.value
                    ? 'border-[var(--text-primary)] bg-[var(--bg-subtle)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:border-[var(--border-hover)]'
                }`}
              >
                <div className="text-xs font-semibold text-[var(--text-primary)]">{item.label}</div>
                <div className="mt-0.5 text-[11px] text-[var(--text-muted)]">{item.desc}</div>
              </button>
            ))}
          </div>
        </Field>

        {/* 动态引擎参数（Playwright 全自动隔离，无需手动填目录或代理） */}
        {engine !== 'playwright' && (
          <motion.div
            key={engine}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] p-3.5 space-y-3"
          >
            {engine === 'ego' && (
              <Field>
                <FieldLabel htmlFor="ego-profile">选择本机已登录的 Ego Profile</FieldLabel>
                <select
                  id="ego-profile"
                  value={egoProfileId}
                  onChange={(e) => setEgoProfileId(e.target.value)}
                  className="flex h-9 w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] outline-none focus-visible:border-[var(--text-primary)]"
                >
                  <option value="">自动使用默认 Ego Profile</option>
                  {egoProfiles.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.id} · {p.name}
                    </option>
                  ))}
                </select>
                <FieldDescription>
                  直接复用 Ego 浏览器中已登录的抖音创作者后台会话，无需重新扫码。
                </FieldDescription>
              </Field>
            )}

            {(engine === 'adspower' || engine === 'bitbrowser') && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="fp-api">本地 API 地址</FieldLabel>
                  <Input
                    id="fp-api"
                    value={fingerprintProviderApi}
                    onChange={(e) => setFingerprintProviderApi(e.target.value)}
                    placeholder={
                      engine === 'adspower'
                        ? 'http://local.adspower.net:50325'
                        : 'http://127.0.0.1:54345'
                    }
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="fp-id">环境 / 窗口 ID *</FieldLabel>
                  <Input
                    id="fp-id"
                    value={fingerprintProfileId}
                    onChange={(e) => setFingerprintProfileId(e.target.value)}
                    placeholder="填写指纹浏览器中的 Profile ID"
                  />
                </Field>
              </div>
            )}

            {engine === 'custom_cdp' && (
              <Field>
                <FieldLabel htmlFor="cdp-url">CDP WebSocket / HTTP 地址 *</FieldLabel>
                <Input
                  id="cdp-url"
                  value={cdpEndpoint}
                  onChange={(e) => setCdpEndpoint(e.target.value)}
                  placeholder="http://127.0.0.1:9222 或 ws://127.0.0.1:9222/devtools/browser/..."
                />
                <FieldDescription>
                  可无缝接管 HubStudio 或任意开启远程调试端口的 Chromium 实例。
                </FieldDescription>
              </Field>
            )}
          </motion.div>
        )}

        <Field>
          <FieldLabel htmlFor="acc-strategy">运营节奏策略</FieldLabel>
          <Input
            id="acc-strategy"
            value={strategy}
            onChange={(e) => setStrategy(e.target.value)}
            placeholder="按每天固定时段运营"
          />
        </Field>

        {/* shadcn/ui Base UI Textarea 标准 Field 组合 */}
        <Field>
          <FieldLabel htmlFor="acc-notes">账号人设与运营备注（供 AI Agent 通过 MCP 读取）</FieldLabel>
          <Textarea
            id="acc-notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="描述账号定位、口播风格、禁忌词、黄金发布时间段，Agent 接管发布时会自动参考..."
            rows={3}
          />
          <FieldDescription>
            支持给 AI Agent 提供人设上下文，提升自动撰写标题与话题标签的准确度。
          </FieldDescription>
        </Field>

        {error && <FieldError>{error}</FieldError>}

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            取消
          </Button>
          <Button type="submit" disabled={submitting}>
            {submitting
              ? '保存中...'
              : editingAccount
                ? '保存修改'
                : engine === 'playwright'
                  ? '创建并扫码登录'
                  : '创建独立空间'}
          </Button>
        </div>
      </form>
    </BaseModal>
  );
}

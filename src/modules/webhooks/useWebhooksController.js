import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@services/api.js';

function generateClientSecret() {
  const bytes = new Uint8Array(18);
  window.crypto.getRandomValues(bytes);
  return `whsec_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export function useWebhooksController({ webhooks, onWebhooksChanged, onNotify }) {
  const [showAdd, setShowAdd] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [secret, setSecret] = useState('');
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState(null);

  const [inboxWebhookId, setInboxWebhookId] = useState(null);
  const [deliveries, setDeliveries] = useState([]);
  const [loadingInbox, setLoadingInbox] = useState(false);

  const sandboxList = webhooks.filter((w) => w.isSandbox);
  const firstSandboxId = sandboxList[0]?.id ?? null;
  const selectedInbox = webhooks.find((w) => w.id === inboxWebhookId && w.isSandbox) ?? null;

  useEffect(() => {
    if (!inboxWebhookId && firstSandboxId) {
      setInboxWebhookId(firstSandboxId);
    }
  }, [inboxWebhookId, firstSandboxId]);

  useEffect(() => {
    if (!selectedInbox) {
      setDeliveries([]);
      return;
    }
    let cancelled = false;
    setLoadingInbox(true);
    api
      .listSandboxDeliveries(selectedInbox.id)
      .then((list) => {
        if (!cancelled) setDeliveries(list);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingInbox(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedInbox?.id, webhooks]);

  const toggleAddForm = useCallback(() => {
    setShowAdd((v) => !v);
    setFormError(null);
    setSecret((prev) => prev || generateClientSecret());
  }, []);

  const closeAddForm = useCallback(() => {
    setShowAdd(false);
  }, []);

  const regenerateSecret = useCallback(() => {
    setSecret(generateClientSecret());
  }, []);

  const handleAddWebhook = useCallback(
    async (e) => {
      e.preventDefault();
      setFormError(null);
      if (!name.trim()) {
        setFormError('请输入 Webhook 名称');
        return;
      }
      if (!url.trim()) {
        setFormError('请输入 Webhook URL');
        return;
      }
      if (secret.length < 6) {
        setFormError('签名密钥长度至少为 6 位');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.createWebhook({ name: name.trim(), url: url.trim(), secret });
        onWebhooksChanged();
        if (res.verification.verified) {
          onNotify(`Webhook“${res.webhook.name}”已添加并通过 GET 签名验证（code == 0）`);
          setShowAdd(false);
          setName('');
          setUrl('');
          setSecret('');
        } else {
          setFormError(
            `已保存但验证未通过：${res.verification.error || '未知错误'}。未验证的 Webhook 不能绑定到警报。`,
          );
        }
      } catch (err) {
        setFormError(err instanceof ApiError ? err.message : '添加 Webhook 失败');
      } finally {
        setSubmitting(false);
      }
    },
    [name, url, secret, onWebhooksChanged, onNotify],
  );

  const handleCreateSandbox = useCallback(async () => {
    setBusyId('sandbox');
    try {
      const count = webhooks.filter((w) => w.isSandbox).length;
      const label = count === 0 ? '内置测试接收端' : `内置测试接收端 ${count + 1}`;
      const res = await api.createSandboxWebhook(label);
      onWebhooksChanged();
      setInboxWebhookId(res.webhook.id);
      onNotify(`已创建并验证“${res.webhook.name}”（已执行 GET 签名验真并返回 code: 0）`);
    } catch (err) {
      onNotify(err instanceof ApiError ? err.message : '创建测试接收端失败', 'error');
    } finally {
      setBusyId(null);
    }
  }, [webhooks, onWebhooksChanged, onNotify]);

  const handleVerify = useCallback(
    async (id) => {
      setBusyId(id);
      try {
        const res = await api.verifyWebhook(id);
        onWebhooksChanged();
        if (res.verification.verified) {
          onNotify(`Webhook“${res.webhook.name}”验证通过`);
        } else {
          onNotify(`验证失败：${res.verification.error}`, 'error');
        }
      } catch (err) {
        onNotify(err instanceof ApiError ? err.message : '验证请求失败', 'error');
      } finally {
        setBusyId(null);
      }
    },
    [onWebhooksChanged, onNotify],
  );

  const handleToggleFailMode = useCallback(
    async (w) => {
      setBusyId(w.id);
      try {
        await api.setSandboxFailMode(w.id, !w.sandboxFailMode);
        onWebhooksChanged();
        onNotify(
          !w.sandboxFailMode
            ? '已切换为模拟 HTTP 500 失败模式（可用于观察 1s / 5s / 30s 重试）'
            : '已恢复正常返回 HTTP 200（code: 0）',
        );
      } catch (err) {
        onNotify(err instanceof ApiError ? err.message : '切换失败', 'error');
      } finally {
        setBusyId(null);
      }
    },
    [onWebhooksChanged, onNotify],
  );

  const handleDelete = useCallback(
    async (w) => {
      setBusyId(w.id);
      try {
        await api.deleteWebhook(w.id);
        setInboxWebhookId((prev) => (prev === w.id ? null : prev));
        onWebhooksChanged();
        onNotify(`已删除 Webhook“${w.name}”`);
      } catch (err) {
        onNotify(err instanceof ApiError ? err.message : '删除失败', 'error');
      } finally {
        setBusyId(null);
      }
    },
    [onWebhooksChanged, onNotify],
  );

  return {
    showAdd,
    toggleAddForm,
    closeAddForm,
    name,
    setName,
    url,
    setUrl,
    secret,
    setSecret,
    regenerateSecret,
    formError,
    submitting,
    busyId,
    setInboxWebhookId,
    selectedInbox,
    deliveries,
    loadingInbox,
    handleAddWebhook,
    handleCreateSandbox,
    handleVerify,
    handleToggleFailMode,
    handleDelete,
  };
}

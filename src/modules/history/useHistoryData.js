import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from '@services/api.js';

export const HISTORY_PAGE_SIZE = 15;

export function useHistoryData({ alerts, initialAlertId = '', refreshSignal, onCleared }) {
  const [alertId, setAlertId] = useState(initialAlertId);
  const [status, setStatus] = useState('all');
  const [page, setPage] = useState(1);
  const [records, setRecords] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    setAlertId(initialAlertId);
    setPage(1);
  }, [initialAlertId]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .listHistory({
        alertId: alertId || undefined,
        status: status === 'all' ? undefined : status,
        page,
        pageSize: HISTORY_PAGE_SIZE,
      })
      .then((res) => {
        if (cancelled) return;
        setRecords(res.records);
        setTotal(res.total);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof ApiError ? err.message : '加载触发历史失败');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [alertId, status, page, refreshSignal]);

  const totalPages = Math.max(1, Math.ceil(total / HISTORY_PAGE_SIZE));
  const selectedAlert = alerts.find((a) => a.id === alertId) ?? null;

  const handleAlertFilterChange = useCallback((nextAlertId) => {
    setAlertId(nextAlertId);
    setPage(1);
  }, []);

  const handleStatusFilterChange = useCallback((nextStatus) => {
    setStatus(nextStatus);
    setPage(1);
  }, []);

  const toggleExpanded = useCallback((id) => {
    setExpandedId((prev) => (prev === id ? null : id));
  }, []);

  const handleClearHistory = useCallback(async () => {
    if (!selectedAlert) return;
    setClearing(true);
    try {
      const res = await api.clearAlertHistory(selectedAlert.id);
      setConfirmClear(false);
      setRecords([]);
      setTotal(0);
      setPage(1);
      onCleared(
        `已清除“${selectedAlert.name}”的 ${res.deletedCount} 条触发记录，警报启用状态保持不变`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '清除历史失败');
    } finally {
      setClearing(false);
    }
  }, [selectedAlert, onCleared]);

  return {
    alertId,
    status,
    page,
    setPage,
    records,
    total,
    totalPages,
    loading,
    error,
    expandedId,
    toggleExpanded,
    confirmClear,
    setConfirmClear,
    clearing,
    selectedAlert,
    handleAlertFilterChange,
    handleStatusFilterChange,
    handleClearHistory,
  };
}

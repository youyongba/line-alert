import { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_MACD_PARAMS,
  DEFAULT_RSI_PARAMS,
  normalizeMacdParams,
  normalizeRsiParams,
} from '@shared/indicatorMath.js';
import { DRAW_TOOLS } from './DrawingToolbar.jsx';

const INDICATORS_STORAGE_KEY = 'xianjing.indicators.v1';

const DEFAULT_INDICATORS = {
  macd: { enabled: true, ...DEFAULT_MACD_PARAMS },
  rsi: { enabled: true, ...DEFAULT_RSI_PARAMS },
};

function loadSavedIndicators() {
  try {
    const raw = window.localStorage.getItem(INDICATORS_STORAGE_KEY);
    if (!raw) return DEFAULT_INDICATORS;
    const parsed = JSON.parse(raw);
    return {
      macd: {
        enabled: parsed?.macd?.enabled !== false,
        ...normalizeMacdParams(parsed?.macd),
      },
      rsi: {
        enabled: parsed?.rsi?.enabled !== false,
        ...normalizeRsiParams(parsed?.rsi),
      },
    };
  } catch {
    return DEFAULT_INDICATORS;
  }
}

function isEditableElement(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Encapsulates ephemeral chart-page interaction state (active drawing tool,
 * magnet toggle, hovered candle, selected drawing, view reset signal,
 * technical indicator settings, and keyboard shortcuts).
 */
export function useChartController({
  symbol,
  drawings,
  routeParams,
  clearRouteParams,
  setSymbol,
  setInterval,
  hasBlockingDialog,
  onRequestDeleteDrawing,
}) {
  const [tool, setTool] = useState(DRAW_TOOLS.SELECT);
  const [magnet, setMagnet] = useState(false);
  const [selectedDrawingId, setSelectedDrawingId] = useState(null);
  const [hoveredKline, setHoveredKline] = useState(null);
  const [resetSignal, setResetSignal] = useState(0);
  const [indicators, setIndicators] = useState(loadSavedIndicators);
  const [settingsIndicator, setSettingsIndicator] = useState(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(INDICATORS_STORAGE_KEY, JSON.stringify(indicators));
    } catch {
    }
  }, [indicators]);

  // Consume one-shot cross-page route parameters (e.g. jump from AlertsPage).
  useEffect(() => {
    if (!routeParams || !routeParams._nonce) return;
    if (routeParams.symbol) {
      setSymbol(routeParams.symbol);
      setHoveredKline(null);
    }
    if (routeParams.interval) {
      setInterval(routeParams.interval);
      setHoveredKline(null);
    }
    if (Object.prototype.hasOwnProperty.call(routeParams, 'drawingId')) {
      setSelectedDrawingId(routeParams.drawingId ?? null);
    }
    if (routeParams.indicator === 'macd' || routeParams.indicator === 'rsi') {
      const indType = routeParams.indicator;
      setIndicators((prev) => ({
        ...prev,
        [indType]: { ...prev[indType], enabled: true },
      }));
    }
    if (routeParams.tool) {
      setTool(routeParams.tool);
    }
    clearRouteParams();
  }, [routeParams, clearRouteParams, setSymbol, setInterval]);

  // Clear selection if the selected drawing was deleted or no longer exists.
  useEffect(() => {
    if (!selectedDrawingId) return;
    if (!drawings.some((d) => d.id === selectedDrawingId)) {
      setSelectedDrawingId(null);
    }
  }, [drawings, selectedDrawingId]);

  const handleSymbolChange = useCallback(
    (nextSymbol) => {
      setSymbol(nextSymbol);
      setSelectedDrawingId(null);
      setTool(DRAW_TOOLS.SELECT);
      setHoveredKline(null);
    },
    [setSymbol],
  );

  const handleIntervalChange = useCallback(
    (nextInterval) => {
      setInterval(nextInterval);
      setTool(DRAW_TOOLS.SELECT);
      setHoveredKline(null);
    },
    [setInterval],
  );

  const toggleMagnet = useCallback(() => {
    setMagnet((v) => !v);
  }, []);

  const resetView = useCallback(() => {
    setResetSignal((n) => n + 1);
  }, []);

  const toggleIndicator = useCallback((type) => {
    if (type !== 'macd' && type !== 'rsi') return;
    setIndicators((prev) => ({
      ...prev,
      [type]: {
        ...prev[type],
        enabled: !prev[type].enabled,
      },
    }));
  }, []);

  const ensureIndicatorEnabled = useCallback((type) => {
    if (type !== 'macd' && type !== 'rsi') return;
    setIndicators((prev) => (prev[type].enabled ? prev : {
      ...prev,
      [type]: { ...prev[type], enabled: true },
    }));
  }, []);

  const updateIndicatorParams = useCallback((type, patch) => {
    if (type === 'macd') {
      setIndicators((prev) => ({
        ...prev,
        macd: { ...prev.macd, ...normalizeMacdParams(patch) },
      }));
    } else if (type === 'rsi') {
      setIndicators((prev) => ({
        ...prev,
        rsi: { ...prev.rsi, ...normalizeRsiParams(patch) },
      }));
    }
  }, []);

  const selectedDrawing =
    drawings.find((d) => d.id === selectedDrawingId && d.symbol === symbol) ?? null;

  useEffect(() => {
    const onKeyDown = (e) => {
      if (hasBlockingDialog || Boolean(settingsIndicator) || isEditableElement(e.target)) return;
      if (e.key === 'Escape' && tool !== DRAW_TOOLS.SELECT) {
        setTool(DRAW_TOOLS.SELECT);
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedDrawing) {
        e.preventDefault();
        onRequestDeleteDrawing(selectedDrawing);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [tool, hasBlockingDialog, settingsIndicator, selectedDrawing, onRequestDeleteDrawing]);

  return {
    tool,
    setTool,
    magnet,
    toggleMagnet,
    selectedDrawingId,
    setSelectedDrawingId,
    selectedDrawing,
    hoveredKline,
    setHoveredKline,
    resetSignal,
    resetView,
    indicators,
    toggleIndicator,
    ensureIndicatorEnabled,
    updateIndicatorParams,
    settingsIndicator,
    setSettingsIndicator,
    handleSymbolChange,
    handleIntervalChange,
  };
}

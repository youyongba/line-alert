import { useEffect, useState } from 'react';
import { AlertTriangle, BellPlus, Trash2 } from 'lucide-react';
import { computeDrawingLevel, isFutureExtrapolated } from '@shared/alertMath.js';
import {
  DRAWING_TYPE_LABELS,
  FUTURE_EXTRAPOLATION_NOTICE,
} from '@shared/constants.js';
import {
  formatPrice,
  fromLocalDateTimeInput,
  toLocalDateTimeInput,
} from '@utils/chartMath.js';

export function DrawingEditor({
  drawing,
  now,
  onUpdateDrawing,
  onDeleteDrawing,
  onCreateAlertForDrawing,
}) {
  const [nameDraft, setNameDraft] = useState(drawing.name);
  const [p1Draft, setP1Draft] = useState(String(drawing.p1));
  const [p2Draft, setP2Draft] = useState(String(drawing.p2));
  const [t1Draft, setT1Draft] = useState(() => toLocalDateTimeInput(drawing.t1));
  const [t2Draft, setT2Draft] = useState(() => toLocalDateTimeInput(drawing.t2));
  const [coordError, setCoordError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNameDraft(drawing.name);
    setP1Draft(String(drawing.p1));
    setP2Draft(String(drawing.p2));
    setT1Draft(toLocalDateTimeInput(drawing.t1));
    setT2Draft(toLocalDateTimeInput(drawing.t2));
    setCoordError(null);
  }, [drawing.id, drawing.name, drawing.p1, drawing.p2, drawing.t1, drawing.t2]);

  async function handleSave() {
    setCoordError(null);
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setCoordError('画线名称不能为空');
      return;
    }
    const p1 = Number(p1Draft);
    const p2 = drawing.type === 'horizontal' ? p1 : Number(p2Draft);
    const t1 = fromLocalDateTimeInput(t1Draft);
    const t2 = fromLocalDateTimeInput(t2Draft);
    if (!Number.isFinite(p1) || p1 <= 0 || !Number.isFinite(p2) || p2 <= 0) {
      setCoordError('锚点价格必须为大于 0 的数字');
      return;
    }
    if (t1 === null || t2 === null) {
      setCoordError('请输入有效的锚点时间');
      return;
    }
    if (drawing.type === 'trendline' && t1 === t2) {
      setCoordError('斜线两个锚点的时间不能相同');
      return;
    }
    setSaving(true);
    try {
      await onUpdateDrawing(drawing.id, { name: trimmed, t1, p1, t2, p2 });
    } catch (err) {
      setCoordError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="p-4 space-y-3 bg-[#151A21]">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[#F0B90B]">
          已选 · {DRAWING_TYPE_LABELS[drawing.type]}
        </span>
        <button
          type="button"
          onClick={() => onDeleteDrawing(drawing)}
          aria-label={`删除画线 ${drawing.name}`}
          className="h-7 px-2 rounded text-xs text-[#F6465D] hover:bg-[#F6465D]/10 flex items-center gap-1 transition-colors"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>删除</span>
        </button>
      </div>

      {/* Live level(t) readout */}
      <div className="flex items-baseline justify-between gap-2 py-1.5 border-y border-white/[0.06]">
        <span className="text-xs text-[#9AA4B2]">
          {drawing.type === 'horizontal' ? '恒定触发水平' : '当前动态水平 level(t)'}
        </span>
        <span className="font-mono text-sm font-semibold text-[#EAECEF] tabular-nums">
          {formatPrice(computeDrawingLevel(drawing, now))}
        </span>
      </div>

      {isFutureExtrapolated(drawing, now) && (
        <div
          role="note"
          className="p-2.5 rounded-md bg-[#F0B90B]/10 border border-[#F0B90B]/30 flex items-start gap-2 text-xs text-[#F0B90B] leading-relaxed"
        >
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>{FUTURE_EXTRAPOLATION_NOTICE}，系统将按当前评估时刻线性插值计算。</span>
        </div>
      )}

      <button
        type="button"
        onClick={() => onCreateAlertForDrawing(drawing)}
        className="w-full h-9 rounded-md bg-[#F0B90B] hover:bg-[#F8D12F] text-[#0B0E11] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
      >
        <BellPlus className="w-3.5 h-3.5" />
        <span>基于此画线创建警报</span>
      </button>

      {/* Editable name & coordinates */}
      <div className="space-y-2 pt-1">
        <div>
          <label htmlFor="drw-name" className="block text-[11px] text-[#9AA4B2] mb-1">
            名称
          </label>
          <input
            id="drw-name"
            type="text"
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            className="w-full h-8 px-2.5 rounded bg-[#0B0E11] border border-white/[0.1] text-xs text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
          />
        </div>

        {drawing.type === 'horizontal' ? (
          <div>
            <label htmlFor="drw-p1" className="block text-[11px] text-[#9AA4B2] mb-1">
              水平价格
            </label>
            <input
              id="drw-p1"
              type="number"
              step="any"
              value={p1Draft}
              onChange={(e) => {
                setP1Draft(e.target.value);
                setP2Draft(e.target.value);
              }}
              className="w-full h-8 px-2.5 rounded bg-[#0B0E11] border border-white/[0.1] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
            />
          </div>
        ) : (
          <div className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="drw-p1" className="block text-[11px] text-[#9AA4B2] mb-1">
                  锚点 1 价格
                </label>
                <input
                  id="drw-p1"
                  type="number"
                  step="any"
                  value={p1Draft}
                  onChange={(e) => setP1Draft(e.target.value)}
                  className="w-full h-8 px-2 rounded bg-[#0B0E11] border border-white/[0.1] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="drw-p2" className="block text-[11px] text-[#9AA4B2] mb-1">
                  锚点 2 价格
                </label>
                <input
                  id="drw-p2"
                  type="number"
                  step="any"
                  value={p2Draft}
                  onChange={(e) => setP2Draft(e.target.value)}
                  className="w-full h-8 px-2 rounded bg-[#0B0E11] border border-white/[0.1] text-xs font-mono tabular-nums text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
                />
              </div>
            </div>
            <div>
              <label htmlFor="drw-t1" className="block text-[11px] text-[#9AA4B2] mb-1">
                锚点 1 时间
              </label>
              <input
                id="drw-t1"
                type="datetime-local"
                value={t1Draft}
                onChange={(e) => setT1Draft(e.target.value)}
                className="w-full h-8 px-2 rounded bg-[#0B0E11] border border-white/[0.1] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="drw-t2" className="block text-[11px] text-[#9AA4B2] mb-1">
                锚点 2 时间
              </label>
              <input
                id="drw-t2"
                type="datetime-local"
                value={t2Draft}
                onChange={(e) => setT2Draft(e.target.value)}
                className="w-full h-8 px-2 rounded bg-[#0B0E11] border border-white/[0.1] text-xs font-mono text-[#EAECEF] focus:border-[#F0B90B] focus:outline-none"
              />
            </div>
          </div>
        )}

        {coordError && (
          <p role="alert" className="text-[11px] text-[#F6465D]">
            {coordError}
          </p>
        )}

        <button
          type="button"
          disabled={saving}
          onClick={handleSave}
          className="w-full h-8 rounded bg-[#181D25] hover:bg-[#1E242E] border border-white/[0.1] text-xs text-[#EAECEF] disabled:opacity-50 transition-colors"
        >
          {saving ? '保存中...' : '更新坐标与名称'}
        </button>
      </div>
    </div>
  );
}

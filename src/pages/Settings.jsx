import db from '@/api/localDb';
import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';

import { ArrowLeft, Loader2, LogOut, Plus, Trash2 } from 'lucide-react';
import CategoryIcon from '../components/CategoryIcon';
import { useAuth } from '@/lib/AuthContext';

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { DEFAULT_CATEGORIES, MAP_STYLE_LABELS, getCategories } from '../lib/tripHelpers';
import { DEFAULT_STATION_CLUSTER_DISTANCE_METERS } from '../lib/stationClustering';
import { setTheme } from '../lib/theme';

const CATEGORY_ICONS = [
  { key: 'plane', label: '飛機' },
  { key: 'train-fast', label: '新幹線' },
  { key: 'train', label: '列車' },
  { key: 'metro', label: '地鐵' },
  { key: 'tram', label: '輕軌' },
  { key: 'bus', label: '巴士' },
  { key: 'ferry', label: '渡輪' },
  { key: 'circle', label: '其他' },
  { key: 'hotel', label: '住宿' },
  { key: 'attraction', label: '觀光' },
];

const CURRENCIES = ['JPY', 'TWD', 'HKD', 'USD', 'EUR', 'GBP', 'CNY', 'KRW', 'SGD', 'AUD', 'CAD', 'THB'];
import { toast } from "sonner";

export default function Settings() {
  const { user, logout } = useAuth();
  const [settings, setSettings] = useState(null);
  const [mapStyle, setMapStyle] = useState('dark');
  const [lineWidth, setLineWidth] = useState(3);
  const [pointSize, setPointSize] = useState(5);
  const [categories, setCategories] = useState([...DEFAULT_CATEGORIES]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [newCatName, setNewCatName] = useState('');
  const [newCatColor, setNewCatColor] = useState('#888888');
  const [baseCurrency, setBaseCurrency] = useState('JPY');
  const [lineEdgeWidth, setLineEdgeWidth] = useState(1);
  const [advanceMode, setAdvanceMode] = useState(false);
  const [theme, setThemeState] = useState('dark');
  const [specialIconSize, setSpecialIconSize] = useState(28);
  const [stationClusterDistance, setStationClusterDistance] = useState(DEFAULT_STATION_CLUSTER_DISTANCE_METERS);

  const isInitialLoad = useRef(true);

  useEffect(() => {
    const load = async () => {
      const data = await db.entities.TripSettings.list('-created_date', 1);
      if (data.length > 0) {
        const s = data[0];
        setSettings(s);
        if (s.map_style) setMapStyle(s.map_style);
        if (s.line_width) setLineWidth(s.line_width);
        if (s.point_size) setPointSize(s.point_size);
        if (s.categories && s.categories.length > 0) setCategories(getCategories(s));
        if (s.base_currency) setBaseCurrency(s.base_currency);
        if (s.line_edge_width !== undefined) setLineEdgeWidth(s.line_edge_width);
        if (s.advance_mode !== undefined) setAdvanceMode(s.advance_mode);
        if (s.theme) setThemeState(s.theme);
        if (s.special_icon_size) setSpecialIconSize(s.special_icon_size);
        const configuredClusterDistance = Number(s.station_cluster_distance_m);
        if (s.station_cluster_distance_m !== null && s.station_cluster_distance_m !== '' &&
          Number.isFinite(configuredClusterDistance) && configuredClusterDistance >= 0) {
          setStationClusterDistance(configuredClusterDistance);
        }
      }
      setLoading(false);
    };
    load();
  }, []);

  // Apply theme immediately when it changes
  useEffect(() => {
    setTheme(theme);
  }, [theme]);

  // Auto-save whenever any setting changes (debounced)
  useEffect(() => {
    if (isInitialLoad.current) {
      isInitialLoad.current = false;
      return;
    }

    const timer = setTimeout(async () => {
      setSaving(true);
      try {
        const data = {
          theme,
          map_style: theme === 'light' ? 'plain' : mapStyle,
          line_width: lineWidth,
          line_edge_width: lineEdgeWidth,
          point_size: pointSize,
          special_icon_size: specialIconSize,
          station_cluster_distance_m: stationClusterDistance,
          categories,
          base_currency: baseCurrency,
          advance_mode: advanceMode,
        };
        if (settings?.id) {
          await db.entities.TripSettings.update(settings.id, data);
        } else {
          const created = await db.entities.TripSettings.create(data);
          setSettings(created);
        }
        toast.success('設定已儲存');
      } finally {
        setSaving(false);
      }
    }, 600);

    return () => clearTimeout(timer);
  }, [theme, mapStyle, lineWidth, lineEdgeWidth, pointSize, specialIconSize, stationClusterDistance, categories, baseCurrency, advanceMode]);

  const updateCategoryColor = (index, color) => {
    setCategories(prev => prev.map((c, i) => i === index ? { ...c, color } : c));
  };

  const updateCategoryIcon = (index, icon) => {
    setCategories(prev => prev.map((c, i) => i === index ? { ...c, icon } : c));
  };

  const addCategory = () => {
    if (!newCatName.trim()) return;
    if (categories.find(c => c.name === newCatName.trim())) {
      toast.error('此類型已存在');
      return;
    }
    setCategories(prev => [...prev, { name: newCatName.trim(), color: newCatColor, icon: 'circle', is_default: false }]);
    setNewCatName('');
    setNewCatColor('#888888');
  };

  const removeCategory = (index) => {
    if (categories[index].is_default) { toast.error('無法刪除預設類型'); return; }
    setCategories(prev => prev.filter((_, i) => i !== index));
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-app-bg flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-app-fg/20 border-t-blue-500 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-app-bg overflow-y-auto">
      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="flex items-center gap-3 mb-6">
          <Link to="/" className="text-app-fg/40 hover:text-app-fg transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-xl font-bold text-app-fg">設定</h1>
          {saving && (
            <span className="flex items-center gap-1 text-xs text-app-fg/35">
              <Loader2 className="w-3 h-3 animate-spin" />
              儲存中...
            </span>
          )}
        </div>

        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-app-fg/70">帳戶</h2>
              <p className="text-xs text-app-fg/30 mt-0.5 truncate">{user?.email}</p>
            </div>
            <Button type="button" variant="ghost" onClick={logout} className="text-app-fg/60 hover:text-app-fg">
              <LogOut className="w-4 h-4 mr-2" />
              登出
            </Button>
          </div>
        </div>

        {/* Theme */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium text-app-fg/70">介面主題</h2>
              <p className="text-xs text-app-fg/30 mt-0.5">深色模式使用深色地圖，亮色模式使用簡約地圖</p>
            </div>
            <div className="flex bg-app-fg/10 rounded-lg p-0.5 gap-0.5">
              <button
                onClick={() => setThemeState('dark')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  theme === 'dark' ? 'bg-slate-700 text-white' : 'text-app-fg/40 hover:text-app-fg/70'
                }`}>深色</button>
              <button
                onClick={() => setThemeState('light')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  theme === 'light' ? 'bg-white text-slate-900' : 'text-app-fg/40 hover:text-app-fg/70'
                }`}>亮色</button>
            </div>
          </div>
        </div>

        {/* Base Currency */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4">
          <h2 className="text-sm font-medium text-app-fg/70 mb-3">基準貨幣（用於統計換算）</h2>
          <Select value={baseCurrency} onValueChange={setBaseCurrency}>
            <SelectTrigger className="bg-app-fg/5 border-app-fg/10 text-app-fg">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {/* Map Style */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4">
          <h2 className="text-sm font-medium text-app-fg/70 mb-3">地圖風格</h2>
          <Select value={mapStyle} onValueChange={setMapStyle}>
            <SelectTrigger className="bg-app-fg/5 border-app-fg/10 text-app-fg">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Object.entries(MAP_STYLE_LABELS).map(([key, label]) => (
                <SelectItem key={key} value={key}>{label}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Map Line & Point */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4 space-y-5">
          <h2 className="text-sm font-medium text-app-fg/70">地圖樣式</h2>
          <div>
            <div className="flex justify-between mb-2">
              <Label className="text-app-fg/50 text-xs">路線寬度</Label>
              <span className="text-xs text-app-fg/70 font-mono">{lineWidth} px</span>
            </div>
            <input
              type="range" min={1} max={10} step={0.5}
              value={lineWidth}
              onChange={e => setLineWidth(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>
          <div>
            <div className="flex justify-between mb-2">
              <Label className="text-app-fg/50 text-xs">路線邊緣寬度（黑色描邊）</Label>
              <span className="text-xs text-app-fg/70 font-mono">{lineEdgeWidth} px</span>
            </div>
            <input
              type="range" min={0} max={5} step={0.5}
              value={lineEdgeWidth}
              onChange={e => setLineEdgeWidth(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>
          <div>
            <div className="flex justify-between mb-2">
              <Label className="text-app-fg/50 text-xs">站點大小</Label>
              <span className="text-xs text-app-fg/70 font-mono">{pointSize} px</span>
            </div>
            <input
              type="range" min={2} max={15} step={0.5}
              value={pointSize}
              onChange={e => setPointSize(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>
          <div>
            <div className="flex justify-between mb-2">
              <Label className="text-app-fg/50 text-xs">住宿/觀光圖示大小</Label>
              <span className="text-xs text-app-fg/70 font-mono">{specialIconSize} px</span>
            </div>
            <input
              type="range" min={16} max={48} step={1}
              value={specialIconSize}
              onChange={e => setSpecialIconSize(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>
          <div>
            <div className="flex items-center justify-between gap-4 mb-2">
              <div>
                <Label className="text-app-fg/50 text-xs">站點聚合距離</Label>
                <p className="text-[11px] text-app-fg/30 mt-0.5">距離以內的路線站點會聚合至平均位置</p>
              </div>
              <div className="flex items-center gap-1.5 flex-shrink-0">
                <Input
                  type="number"
                  min={0}
                  step={10}
                  value={stationClusterDistance}
                  onChange={e => {
                    const value = Number(e.target.value);
                    if (Number.isFinite(value)) setStationClusterDistance(Math.max(0, value));
                  }}
                  className="bg-app-fg/5 border-app-fg/10 text-app-fg text-xs font-mono w-24 h-8 text-right"
                />
                <span className="text-xs text-app-fg/50">m</span>
              </div>
            </div>
          </div>
        </div>

        {/* Transport Categories */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4">
          <h2 className="text-sm font-medium text-app-fg/70 mb-3">交通類型與顏色</h2>

          <div className="space-y-3 mb-4">
            {categories.map((cat, index) => (
              <div key={cat.name} className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <div className="w-2 h-6 rounded-full flex-shrink-0" style={{ backgroundColor: cat.color }} />
                  <span className="text-sm text-app-fg flex-1">{cat.name}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={cat.color}
                      onChange={e => updateCategoryColor(index, e.target.value)}
                      className="w-7 h-7 rounded border border-app-fg/10 cursor-pointer bg-transparent"
                    />
                    <Input
                      value={cat.color}
                      onChange={e => updateCategoryColor(index, e.target.value)}
                      className="bg-app-fg/5 border-app-fg/10 text-app-fg text-xs w-20 h-7"
                    />
                    {!cat.is_default && (
                      <button onClick={() => removeCategory(index)} className="text-red-400/60 hover:text-red-400 transition-colors">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {cat.is_default && <div className="w-[18px]" />}
                  </div>
                </div>
                {/* Icon picker */}
                <div className="flex items-center gap-1 ml-5 flex-wrap">
                  {CATEGORY_ICONS.map(ic => (
                    <button
                      key={ic.key}
                      onClick={() => updateCategoryIcon(index, ic.key)}
                      title={ic.label}
                      className={`w-7 h-7 rounded-lg flex items-center justify-center transition-all ${
                        (cat.icon || 'circle') === ic.key
                          ? 'bg-blue-600/30 border border-blue-500/60'
                          : 'bg-app-fg/5 border border-app-fg/10 hover:bg-app-fg/10 text-app-fg/35'
                      }`}
                      style={{ color: (cat.icon || 'circle') === ic.key ? cat.color : undefined }}
                    >
                      <CategoryIcon icon={ic.key} className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-app-fg/10 pt-3">
            <p className="text-xs text-app-fg/30 mb-2">新增交通類型</p>
            <div className="flex gap-2">
              <Input
                value={newCatName}
                onChange={e => setNewCatName(e.target.value)}
                placeholder="類型名稱"
                className="bg-app-fg/5 border-app-fg/10 text-app-fg text-sm h-8 flex-1"
                onKeyDown={e => e.key === 'Enter' && addCategory()}
              />
              <input
                type="color"
                value={newCatColor}
                onChange={e => setNewCatColor(e.target.value)}
                className="w-8 h-8 rounded border border-app-fg/10 cursor-pointer bg-transparent flex-shrink-0"
              />
              <Button size="sm" onClick={addCategory} disabled={!newCatName.trim()} className="h-8 bg-blue-600/70 hover:bg-blue-600 text-white px-3">
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Advance Mode */}
        <div className="bg-app-panel border border-app-fg/10 rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium text-app-fg/70">進階模式</h2>
              <p className="text-xs text-app-fg/30 mt-0.5">在行程卡片顯示 KML/GeoJSON 上傳狀態</p>
            </div>
            <button
              onClick={() => setAdvanceMode(v => !v)}
              className={`w-11 h-6 rounded-full transition-colors relative flex-shrink-0 ${advanceMode ? 'bg-blue-600' : 'bg-app-fg/20'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${advanceMode ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>

        <p className="text-center text-xs text-app-fg/30">設定會自動儲存。</p>
      </div>
    </div>
  );
}

import db from '@/api/localDb';
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';

import { ArrowLeft, Check, LogOut, Plus, Trash2 } from 'lucide-react';
import CategoryIcon from '../components/CategoryIcon';
import { useAuth } from '@/lib/AuthContext';

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { DEFAULT_CATEGORIES, MAP_STYLE_LABELS, getCategories } from '../lib/tripHelpers';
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
      }
      setLoading(false);
    };
    load();
  }, []);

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

  const handleSave = async () => {
    setSaving(true);
    const data = { theme, map_style: theme === 'light' ? 'plain' : mapStyle, line_width: lineWidth, line_edge_width: lineEdgeWidth, point_size: pointSize, special_icon_size: specialIconSize, categories, base_currency: baseCurrency, advance_mode: advanceMode };
    setTheme(theme);
    if (settings?.id) {
      await db.entities.TripSettings.update(settings.id, data);
    } else {
      const created = await db.entities.TripSettings.create(data);
      setSettings(created);
    }
    setSaving(false);
    toast.success('設定已儲存');
  };

  if (loading) {
    return (
      <div className="fixed inset-0 bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-700 border-t-blue-500 rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-slate-950 overflow-y-auto">
      <div className="max-w-lg mx-auto px-4 py-6">
        <div className="flex items-center gap-3 mb-6">
          <Link to="/" className="text-white/40 hover:text-white transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </Link>
          <h1 className="text-xl font-bold text-white">設定</h1>
        </div>

        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sm font-medium text-white/70">帳戶</h2>
              <p className="text-xs text-white/30 mt-0.5 truncate">{user?.email}</p>
            </div>
            <Button type="button" variant="ghost" onClick={logout} className="text-white/60 hover:text-white">
              <LogOut className="w-4 h-4 mr-2" />
              登出
            </Button>
          </div>
        </div>

        {/* Theme */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium text-white/70">介面主題</h2>
              <p className="text-xs text-white/30 mt-0.5">深色模式使用深色地圖，亮色模式使用簡約地圖</p>
            </div>
            <div className="flex bg-white/10 rounded-lg p-0.5 gap-0.5">
              <button
                onClick={() => setThemeState('dark')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  theme === 'dark' ? 'bg-slate-700 text-white' : 'text-white/40 hover:text-white/70'
                }`}>深色</button>
              <button
                onClick={() => setThemeState('light')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
                  theme === 'light' ? 'bg-white text-slate-900' : 'text-white/40 hover:text-white/70'
                }`}>亮色</button>
            </div>
          </div>
        </div>

        {/* Base Currency */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
          <h2 className="text-sm font-medium text-white/70 mb-3">基準貨幣（用於統計換算）</h2>
          <Select value={baseCurrency} onValueChange={setBaseCurrency}>
            <SelectTrigger className="bg-white/5 border-white/10 text-white">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>

        {/* Map Style */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
          <h2 className="text-sm font-medium text-white/70 mb-3">地圖風格</h2>
          <Select value={mapStyle} onValueChange={setMapStyle}>
            <SelectTrigger className="bg-white/5 border-white/10 text-white">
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
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4 space-y-5">
          <h2 className="text-sm font-medium text-white/70">地圖樣式</h2>
          <div>
            <div className="flex justify-between mb-2">
              <Label className="text-white/50 text-xs">路線寬度</Label>
              <span className="text-xs text-white/70 font-mono">{lineWidth} px</span>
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
              <Label className="text-white/50 text-xs">路線邊緣寬度（黑色描邊）</Label>
              <span className="text-xs text-white/70 font-mono">{lineEdgeWidth} px</span>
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
              <Label className="text-white/50 text-xs">站點大小</Label>
              <span className="text-xs text-white/70 font-mono">{pointSize} px</span>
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
              <Label className="text-white/50 text-xs">住宿/觀光圖示大小</Label>
              <span className="text-xs text-white/70 font-mono">{specialIconSize} px</span>
            </div>
            <input
              type="range" min={16} max={48} step={1}
              value={specialIconSize}
              onChange={e => setSpecialIconSize(parseFloat(e.target.value))}
              className="w-full accent-blue-500"
            />
          </div>
        </div>

        {/* Transport Categories */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
          <h2 className="text-sm font-medium text-white/70 mb-3">交通類型與顏色</h2>

          <div className="space-y-3 mb-4">
            {categories.map((cat, index) => (
              <div key={cat.name} className="space-y-1.5">
                <div className="flex items-center gap-3">
                  <div className="w-2 h-6 rounded-full flex-shrink-0" style={{ backgroundColor: cat.color }} />
                  <span className="text-sm text-white flex-1">{cat.name}</span>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={cat.color}
                      onChange={e => updateCategoryColor(index, e.target.value)}
                      className="w-7 h-7 rounded border border-white/10 cursor-pointer bg-transparent"
                    />
                    <Input
                      value={cat.color}
                      onChange={e => updateCategoryColor(index, e.target.value)}
                      className="bg-white/5 border-white/10 text-white text-xs w-20 h-7"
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
                          : 'bg-white/5 border border-white/10 hover:bg-white/10'
                      }`}
                      style={{ color: (cat.icon || 'circle') === ic.key ? cat.color : 'rgba(255,255,255,0.4)' }}
                    >
                      <CategoryIcon icon={ic.key} className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="border-t border-white/10 pt-3">
            <p className="text-xs text-white/30 mb-2">新增交通類型</p>
            <div className="flex gap-2">
              <Input
                value={newCatName}
                onChange={e => setNewCatName(e.target.value)}
                placeholder="類型名稱"
                className="bg-white/5 border-white/10 text-white text-sm h-8 flex-1"
                onKeyDown={e => e.key === 'Enter' && addCategory()}
              />
              <input
                type="color"
                value={newCatColor}
                onChange={e => setNewCatColor(e.target.value)}
                className="w-8 h-8 rounded border border-white/10 cursor-pointer bg-transparent flex-shrink-0"
              />
              <Button size="sm" onClick={addCategory} disabled={!newCatName.trim()} className="h-8 bg-blue-600/70 hover:bg-blue-600 text-white px-3">
                <Plus className="w-3.5 h-3.5" />
              </Button>
            </div>
          </div>
        </div>

        {/* Advance Mode */}
        <div className="bg-white/5 border border-white/10 rounded-xl p-4 mb-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-medium text-white/70">進階模式</h2>
              <p className="text-xs text-white/30 mt-0.5">在行程卡片顯示 KML/GeoJSON 上傳狀態</p>
            </div>
            <button
              onClick={() => setAdvanceMode(v => !v)}
              className={`w-11 h-6 rounded-full transition-colors relative flex-shrink-0 ${advanceMode ? 'bg-blue-600' : 'bg-white/20'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${advanceMode ? 'translate-x-5' : ''}`} />
            </button>
          </div>
        </div>

        <Button onClick={handleSave} disabled={saving} className="w-full bg-blue-600 hover:bg-blue-500 text-white mb-3">
          {saving ? '儲存中...' : <><Check className="w-4 h-4 mr-1" /> 儲存設定</>}
        </Button>

        <p className="text-center text-xs text-white/30">本地版不需要登入。</p>
      </div>
    </div>
  );
}

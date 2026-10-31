import { t } from '@/lib/i18n.js';
import { useLanguage } from '@/lib/LanguageContext';
import db from '@/api/localDb';
import { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GripVertical,
  LogOut,
  Monitor,
  Moon,
  Plus,
  Sun,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import CategoryIcon from '../components/CategoryIcon';
import FormSection from '../components/design/FormSection';
import LoadingState from '../components/design/LoadingState';
import PageHeader from '../components/design/PageHeader';
import SegmentedControl from '../components/design/SegmentedControl';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select';
import { Slider } from '../components/ui/slider';
import { Switch } from '../components/ui/switch';
import { useAuth } from '@/lib/AuthContext';
import { useTheme } from '@/lib/ThemeContext';
import { DEFAULT_MAP_STYLE_AUTO, DEFAULT_TRANSPORT_TYPES, MAP_STYLES, MAP_STYLE_LABELS, flattenTransportTypes, getTransportTypes } from '../lib/tripHelpers';
import { normalizeRailRefreshProfile } from '../lib/railRefreshProfile';
import { DEFAULT_STATION_CLUSTER_DISTANCE_METERS } from '../lib/stationClustering';
import { CATEGORY_ICON_OPTIONS } from '../lib/transportIcons';
import AppNotifications from '../components/AppNotifications';
import LanguageSelect from '../components/LanguageSelect';
import RailRefreshTimeline from '../components/RailRefreshTimeline';
import { StationField } from '../components/rail/StationField';
import './RailPlanner.css';

const CURRENCIES = ['JPY', 'TWD', 'HKD', 'USD', 'EUR', 'GBP', 'CNY', 'KRW', 'SGD', 'AUD', 'CAD', 'THB'];

function RangeSetting({ id, label, description = '', value, unit, min, max, step, onChange }) {
  useLanguage();
  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <Label htmlFor={id} className="text-[14px] text-app-fg">{t(label)}</Label>
          {description && <p className="mt-0.5 text-[12px] leading-relaxed text-app-secondary">{description}</p>}
        </div>
        <output htmlFor={id} className="flex-none rounded-lg bg-app-fg/[0.06] px-2 py-1 text-[12px] font-semibold tabular-nums text-app-secondary">
          {value} {unit}
        </output>
      </div>
      <Slider
        id={id}
        min={min}
        max={max}
        step={step}
        value={[value]}
        onValueChange={values => onChange(values[0])}
        aria-label={t(label)}
        className="min-h-11"
      />
    </div>
  );
}

function SaveStatus({ status }) {
  useLanguage();
  if (status === 'saving' || status === 'pending') {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-app-secondary" role="status">
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-app-separator border-t-app-accent" aria-hidden="true" />
        {status === 'pending' ? t("等待儲存") : t("儲存中")}
      </span>
    );
  }
  if (status === 'error') {
    return <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-app-danger" role="status"><AlertCircle className="h-4 w-4" />{t("儲存失敗")}</span>;
  }
  return <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-app-secondary" role="status"><CheckCircle2 className="h-4 w-4 text-app-success" />{t("已儲存")}</span>;
}

export default function Settings() {
  const { language } = useLanguage();
  const { user, logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const [settings, setSettings] = useState(null);
  const [defaultMapStyle, setDefaultMapStyle] = useState(DEFAULT_MAP_STYLE_AUTO);
  const [railRefreshProfile, setRailRefreshProfile] = useState(() => normalizeRailRefreshProfile(null));
  const [railDefaultOrigin, setRailDefaultOrigin] = useState(null);
  const [railDefaultDestination, setRailDefaultDestination] = useState(null);
  const [railSearchSource, setRailSearchSource] = useState('transitous');
  const [railDebugMode, setRailDebugMode] = useState(false);
  const [lineWidth, setLineWidth] = useState(3);
  const [pointSize, setPointSize] = useState(5);
  const [transportTypes, setTransportTypes] = useState(() => getTransportTypes({ transport_types: DEFAULT_TRANSPORT_TYPES }));
  const [newMainName, setNewMainName] = useState('');
  const [newSubtypeDrafts, setNewSubtypeDrafts] = useState({});
  const [draggedType, setDraggedType] = useState(null);
  const [baseCurrency, setBaseCurrency] = useState('JPY');
  const [lineEdgeWidth, setLineEdgeWidth] = useState(1);
  const [advanceMode, setAdvanceMode] = useState(false);
  const [theme, setThemeState] = useState(preference || 'system');
  const [specialIconSize, setSpecialIconSize] = useState(28);
  const [stationClusterDistance, setStationClusterDistance] = useState(DEFAULT_STATION_CLUSTER_DISTANCE_METERS);
  const [hydrated, setHydrated] = useState(false);
  const [saveStatus, setSaveStatus] = useState('saved');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const data = await db.entities.TripSettings.list('-created_date', 1);
        if (cancelled) return;
        if (data.length > 0) {
          const saved = data[0];
          setSettings(saved);
          setDefaultMapStyle(Object.hasOwn(MAP_STYLES, saved.default_map_style || '') ? saved.default_map_style : DEFAULT_MAP_STYLE_AUTO);
          setRailRefreshProfile(normalizeRailRefreshProfile(saved.rtt_refresh_profile));
          setRailDefaultOrigin(saved.rail_default_origin || null);
          setRailDefaultDestination(saved.rail_default_destination || null);
          setRailSearchSource(saved.rail_search_source === 'eurail' ? 'eurail' : 'transitous');
          setRailDebugMode(Boolean(saved.rail_debug_mode));
          setLineWidth(saved.line_width || 3);
          setPointSize(saved.point_size || 5);
          setTransportTypes(getTransportTypes(saved));
          setBaseCurrency(saved.base_currency || 'JPY');
          setLineEdgeWidth(saved.line_edge_width ?? 1);
          setAdvanceMode(Boolean(saved.advance_mode));
          const savedTheme = saved.theme || 'system';
          setThemeState(savedTheme);
          setPreference(savedTheme);
          setSpecialIconSize(saved.special_icon_size || 28);
          const clusterDistance = Number(saved.station_cluster_distance_m);
          if (saved.station_cluster_distance_m !== null && saved.station_cluster_distance_m !== '' && Number.isFinite(clusterDistance) && clusterDistance >= 0) {
            setStationClusterDistance(clusterDistance);
          }
        } else {
          setThemeState('system');
          setPreference('system');
        }
      } catch (error) {
        console.error('Failed to load settings:', error);
        setSaveStatus('error');
      } finally {
        if (!cancelled) setHydrated(true);
      }
    };
    load();
    return () => { cancelled = true; };
  }, [setPreference]);

  useEffect(() => {
    setPreference(theme);
  }, [theme, setPreference]);

  useEffect(() => {
    if (!hydrated) return undefined;
    setSaveStatus('pending');
    const timer = window.setTimeout(async () => {
      setSaveStatus('saving');
      try {
        const data = {
          theme,
          language,
          default_map_style: defaultMapStyle,
          rtt_refresh_profile: railRefreshProfile,
          rail_default_origin: railDefaultOrigin,
          rail_default_destination: railDefaultDestination,
          rail_search_source: railSearchSource,
          rail_debug_mode: railDebugMode,
          line_width: lineWidth,
          line_edge_width: lineEdgeWidth,
          point_size: pointSize,
          special_icon_size: specialIconSize,
          station_cluster_distance_m: stationClusterDistance,
          transport_types: getTransportTypes({ transport_types: transportTypes }),
          // Keep the legacy flat field populated for older clients/importers.
          categories: flattenTransportTypes(transportTypes),
          base_currency: baseCurrency,
          advance_mode: advanceMode,
        };
        if (settings?.id) {
          await db.entities.TripSettings.update(settings.id, data);
        } else {
          const created = await db.entities.TripSettings.create(data);
          setSettings(created);
        }
        setSaveStatus('saved');
      } catch (error) {
        console.error('Failed to save settings:', error);
        setSaveStatus('error');
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [hydrated, language, theme, defaultMapStyle, railRefreshProfile, railDefaultOrigin, railDefaultDestination, railSearchSource, railDebugMode, lineWidth, lineEdgeWidth, pointSize, specialIconSize, stationClusterDistance, transportTypes, baseCurrency, advanceMode, settings?.id]);

  const updateMain = (mainId, updates) => {
    setTransportTypes(previous => previous.map(main => main.id === mainId ? { ...main, ...updates } : main));
  };

  const updateSubtype = (mainId, subtypeId, updates) => {
    setTransportTypes(previous => previous.map(main => main.id !== mainId ? main : {
      ...main,
      subtypes: main.subtypes.map(subtype => subtype.id === subtypeId ? { ...subtype, ...updates } : subtype),
    }));
  };

  const renameSubtype = (mainId, subtypeId, name) => {
    setTransportTypes(previous => previous.map(main => main.id !== mainId ? main : {
      ...main,
      subtypes: main.subtypes.map(subtype => {
        if (subtype.id !== subtypeId) return subtype;
        const nextName = name.trimStart();
        const legacyNames = nextName && nextName !== subtype.name
          ? [...new Set([...(subtype.legacy_names || []), subtype.name])]
          : subtype.legacy_names || [];
        return { ...subtype, name: nextName, legacy_names: legacyNames };
      }),
    }));
  };

  const addMain = () => {
    const name = newMainName.trim();
    if (!name) return;
    if (transportTypes.some(main => main.name === name)) {
      toast.error(t("此主類型已存在"));
      return;
    }
    const id = `main-custom-${Date.now()}`;
    setTransportTypes(previous => [...previous, { id, name, icon: 'circle', is_default: false, subtypes: [] }]);
    setNewMainName('');
  };

  const addSubtype = mainId => {
    const draft = newSubtypeDrafts[mainId] || {};
    const name = String(draft.name || '').trim();
    if (!name) return;
    const allNames = transportTypes.flatMap(main => main.subtypes.map(subtype => subtype.name));
    if (allNames.includes(name)) {
      toast.error(t("此子類型已存在"));
      return;
    }
    const id = `sub-custom-${Date.now()}`;
    setTransportTypes(previous => previous.map(main => main.id === mainId ? {
      ...main,
      subtypes: [...main.subtypes, {
        id,
        main_id: mainId,
        name,
        color: draft.color || '#888888',
        icon: main.icon,
        is_default: false,
        legacy_names: [],
      }],
    } : main));
    setNewSubtypeDrafts(previous => ({ ...previous, [mainId]: {} }));
  };

  const removeMain = mainId => {
    if (transportTypes.length <= 1) {
      toast.error(t("至少保留一個主類型"));
      return;
    }
    setTransportTypes(previous => previous.filter(main => main.id !== mainId));
  };

  const removeSubtype = (mainId, subtypeId) => {
    const subtypeCount = transportTypes.reduce((total, main) => total + main.subtypes.length, 0);
    if (subtypeCount <= 1) {
      toast.error(t("至少保留一個子類型"));
      return;
    }
    setTransportTypes(previous => previous.map(main => main.id !== mainId ? main : {
      ...main,
      subtypes: main.subtypes.filter(subtype => subtype.id !== subtypeId),
    }));
  };

  const moveMain = (sourceId, targetId) => {
    setTransportTypes(previous => {
      const sourceIndex = previous.findIndex(main => main.id === sourceId);
      const targetIndex = previous.findIndex(main => main.id === targetId);
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return previous;
      const next = [...previous];
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const shiftMain = (mainId, delta) => {
    setTransportTypes(previous => {
      const index = previous.findIndex(main => main.id === mainId);
      const targetIndex = index + delta;
      if (index < 0 || targetIndex < 0 || targetIndex >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[targetIndex]] = [next[targetIndex], next[index]];
      return next;
    });
  };

  const moveSubtype = (sourceMainId, sourceSubtypeId, targetMainId, targetSubtypeId = null) => {
    setTransportTypes(previous => {
      let moved = null;
      const withoutSource = previous.map(main => {
        if (main.id !== sourceMainId) return main;
        const subtypes = main.subtypes.filter(subtype => {
          if (subtype.id !== sourceSubtypeId) return true;
          moved = { ...subtype, main_id: targetMainId };
          return false;
        });
        return { ...main, subtypes };
      });
      if (!moved) return previous;
      return withoutSource.map(main => {
        if (main.id !== targetMainId) return main;
        const targetIndex = targetSubtypeId ? main.subtypes.findIndex(subtype => subtype.id === targetSubtypeId) : -1;
        const subtypes = [...main.subtypes];
        subtypes.splice(targetIndex < 0 ? subtypes.length : targetIndex, 0, moved);
        return { ...main, subtypes };
      });
    });
  };

  const shiftSubtype = (mainId, subtypeId, delta) => {
    setTransportTypes(previous => previous.map(main => {
      if (main.id !== mainId) return main;
      const index = main.subtypes.findIndex(subtype => subtype.id === subtypeId);
      const targetIndex = index + delta;
      if (index < 0 || targetIndex < 0 || targetIndex >= main.subtypes.length) return main;
      const subtypes = [...main.subtypes];
      [subtypes[index], subtypes[targetIndex]] = [subtypes[targetIndex], subtypes[index]];
      return { ...main, subtypes };
    }));
  };

  const readDragPayload = event => {
    try { return JSON.parse(event.dataTransfer.getData('application/json') || event.dataTransfer.getData('text/plain')); } catch { return null; }
  };

  const beginDrag = (event, payload) => {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/json', JSON.stringify(payload));
    event.dataTransfer.setData('text/plain', JSON.stringify(payload));
    setDraggedType(payload);
  };

  const endDrag = () => setDraggedType(null);

  if (!hydrated) return <LoadingState label={t("正在載入設定…")} />;

  return (
    <main className="app-page app-scrollbar">
      <div className="mx-auto w-full max-w-[1720px] px-4 py-6 pb-12 sm:px-6 md:py-8 lg:px-8 2xl:px-10">
        <PageHeader
          title={t("設定")}
          subtitle={t("偏好會在變更後自動儲存。")}
          action={<SaveStatus status={saveStatus} />}
        />

        <div className="grid grid-cols-1 gap-4 lg:items-start xl:grid-cols-[minmax(420px,0.78fr)_minmax(0,1.22fr)]">
          <div className="min-w-0 space-y-4">
            <FormSection title={t('語言')} description={t('選擇介面語言，變更會立即套用並自動儲存。')}>
              <Label htmlFor="settings-language" className="mb-2 block">{t('網站語言')}</Label>
              <LanguageSelect id="settings-language" />
            </FormSection>
            <AppNotifications />
            <FormSection title={t("外觀")} description={t("跟隨系統會隨裝置的淺色或深色外觀自動切換。")}>
              <SegmentedControl
                label={t("介面主題")}
                value={theme}
                onChange={setThemeState}
                options={[
                  { value: 'system', label: t("跟隨系統"), icon: <Monitor className="h-4 w-4" aria-hidden="true" /> },
                  { value: 'light', label: t("淺色"), icon: <Sun className="h-4 w-4" aria-hidden="true" /> },
                  { value: 'dark', label: t("深色"), icon: <Moon className="h-4 w-4" aria-hidden="true" /> },
                ]}
              />
            </FormSection>

            <FormSection title={t("地圖")} description={t("調整底圖與路線的顯示密度；數值可使用鍵盤方向鍵微調。")}>
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="map-style">{t("預設地圖風格")}</Label>
                  <p className="text-[12px] text-app-secondary">{t("每次開啟網站時使用；地圖上的圖層按鈕只會暫時切換。")}</p>
                  <Select value={defaultMapStyle} onValueChange={setDefaultMapStyle}>
                    <SelectTrigger id="map-style"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value={DEFAULT_MAP_STYLE_AUTO}>{t("跟隨介面主題")}</SelectItem>
                      {Object.entries(MAP_STYLE_LABELS).map(([key, label]) => <SelectItem key={key} value={key}>{t(label)}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <RangeSetting id="line-width" label={t("路線寬度")} value={lineWidth} unit="px" min={1} max={10} step={0.5} onChange={setLineWidth} />
                <RangeSetting id="line-edge-width" label={t("路線外框")} description={t("為路線加上中性外框，提升衛星底圖上的辨識度。")} value={lineEdgeWidth} unit="px" min={0} max={5} step={0.5} onChange={setLineEdgeWidth} />
                <RangeSetting id="point-size" label={t("站點大小")} value={pointSize} unit="px" min={2} max={15} step={0.5} onChange={setPointSize} />
                <RangeSetting id="special-icon-size" label={t("住宿與觀光圖示")} value={specialIconSize} unit="px" min={16} max={48} step={1} onChange={setSpecialIconSize} />
                <div className="space-y-2">
                  <Label htmlFor="cluster-distance">{t("站點聚合距離")}</Label>
                  <p className="text-[12px] text-app-secondary">{t("距離以內的路線站點會聚合至平均位置。")}</p>
                  <div className="flex items-center gap-2">
                    <Input
                      id="cluster-distance"
                      type="number"
                      min={0}
                      step={10}
                      value={stationClusterDistance}
                      onChange={event => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value)) setStationClusterDistance(Math.max(0, value));
                      }}
                      className="max-w-40 text-right tabular-nums"
                    />
                    <span className="text-[13px] text-app-secondary">{t("公尺")}</span>
                  </div>
                </div>
              </div>
            </FormSection>
          </div>

          <div className="min-w-0 space-y-4">
            <FormSection title={t("一般偏好")}>
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="base-currency">{t("統計基準貨幣")}</Label>
                  <p className="text-[12px] text-app-secondary">{t("費用統計會依行程日期換算至此貨幣。")}</p>
                  <Select value={baseCurrency} onValueChange={setBaseCurrency}>
                    <SelectTrigger id="base-currency"><SelectValue /></SelectTrigger>
                    <SelectContent>{CURRENCIES.map(currency => <SelectItem key={currency} value={currency}>{currency}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-app-separator/25 pt-4">
                  <div>
                    <Label htmlFor="advanced-mode" className="text-[14px] text-app-fg">{t("進階模式")}</Label>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-app-secondary">{t("在行程卡片顯示 KML／GeoJSON 路線狀態。")}</p>
                  </div>
                  <Switch id="advanced-mode" checked={advanceMode} onCheckedChange={setAdvanceMode} aria-label={t("切換進階模式")} />
                </div>
              </div>
            </FormSection>

            <FormSection title={t("交通搜尋預設車站")} description={t("開啟交通搜尋時自動填入的出發站及到達站，可留空。")}>
              <div className="rail-planner-page rail-settings-stations">
                <StationField label="預設出發站" inputId="settings-rail-origin" selected={railDefaultOrigin} onSelect={setRailDefaultOrigin} />
                <StationField label="預設到達站" inputId="settings-rail-destination" selected={railDefaultDestination} onSelect={setRailDefaultDestination} />
              </div>
            </FormSection>

            <FormSection title={t("交通搜尋")} description={t("交通搜尋使用的時刻表來源及除錯選項。")}>
              <div className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="rail-search-source">{t("時刻表來源")}</Label>
                  <p className="text-[12px] text-app-secondary">{t("Transitous（MOTIS）涵蓋列車、地鐵、電車及巴士；Eurail 只有列車，並提供倫敦轉乘、鄰近車站及通行證篩選選項。")}</p>
                  <Select value={railSearchSource} onValueChange={setRailSearchSource}>
                    <SelectTrigger id="rail-search-source"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="transitous">Transitous</SelectItem>
                      <SelectItem value="eurail">Eurail</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="flex items-center justify-between gap-4 border-t border-app-separator/25 pt-4">
                  <div>
                    <Label htmlFor="rail-debug-mode" className="text-[14px] text-app-fg">{t("除錯模式")}</Label>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-app-secondary">{t("在交通搜尋顯示時刻表請求。")}</p>
                  </div>
                  <Switch id="rail-debug-mode" checked={railDebugMode} onCheckedChange={setRailDebugMode} aria-label={t("切換交通搜尋除錯模式")} />
                </div>
              </div>
            </FormSection>

            <FormSection title={t("列車即時資訊更新頻率")} description={t("設定行程在出發前及行駛期間查詢即時列車資料的間隔（英國國內列車使用 RTT，其他歐洲列車使用 Transitous）。查詢由出發前 4 小時開始，確認到達後停止；推送通知亦採用此頻率。")}>
              <RailRefreshTimeline value={railRefreshProfile} onChange={setRailRefreshProfile} />
            </FormSection>

            <FormSection title={t("行程類型")} description={t("主類型設定共用圖示；子類型設定各自顏色。拖曳主類型或子類型可改變所有篩選器的順序。")}>
              <div className="space-y-3">
                {transportTypes.map((main, mainIndex) => (
                  <div
                    key={main.id}
                    draggable
                    onDragStart={event => beginDrag(event, { kind: 'main', mainId: main.id })}
                    onDragEnd={endDrag}
                    onDragOver={event => event.preventDefault()}
                    onDrop={event => {
                      event.preventDefault();
                      event.stopPropagation();
                      const payload = readDragPayload(event);
                      if (!payload) return;
                      if (payload.kind === 'main') moveMain(payload.mainId, main.id);
                      if (payload.kind === 'subtype') moveSubtype(payload.mainId, payload.subtypeId, main.id);
                      endDrag();
                    }}
                    className={`rounded-xl border bg-app-surface p-3 transition-colors ${draggedType?.mainId === main.id && draggedType?.kind === 'main' ? 'border-app-accent/60 bg-app-accent/[0.07]' : 'border-app-separator/30'}`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <GripVertical className="h-5 w-5 flex-none cursor-grab text-app-tertiary active:cursor-grabbing" aria-hidden="true" />
                      <CategoryIcon icon={main.icon} className="h-5 w-5 flex-none text-app-secondary" aria-hidden="true" />
                      <Input
                        value={main.name}
                        onChange={event => updateMain(main.id, { name: event.target.value })}
                        aria-label={t("主類型 {0}", { 0: main.name })}
                        className="h-9 min-w-0 flex-1 text-[14px] font-semibold"
                      />
                      <Select value={main.icon || 'circle'} onValueChange={icon => updateMain(main.id, { icon })}>
                        <SelectTrigger aria-label={t("主類型{0}圖示", { 0: main.name })} className="hidden h-9 w-36 flex-none text-[12px] sm:flex"><SelectValue /></SelectTrigger>
                        <SelectContent>{CATEGORY_ICON_OPTIONS.map(icon => <SelectItem key={icon.key} value={icon.key} textValue={t(icon.label)}><span className="inline-flex items-center gap-2"><CategoryIcon icon={icon.key} className="h-4 w-4" />{t(icon.label)}</span></SelectItem>)}</SelectContent>
                      </Select>
                      <Button type="button" variant="ghost" size="icon" onClick={() => shiftMain(main.id, -1)} disabled={mainIndex === 0} aria-label={t("主類型{0}上移", { 0: main.name })} title={t("上移")}><ChevronUp aria-hidden="true" /></Button>
                      <Button type="button" variant="ghost" size="icon" onClick={() => shiftMain(main.id, 1)} disabled={mainIndex === transportTypes.length - 1} aria-label={t("主類型{0}下移", { 0: main.name })} title={t("下移")}><ChevronDown aria-hidden="true" /></Button>
                      <Button type="button" variant="ghost" size="icon" onClick={() => removeMain(main.id)} aria-label={t("刪除主類型{0}", { 0: main.name })} title={t("刪除主類型{0}", { 0: main.name })} className="text-app-danger"><Trash2 aria-hidden="true" /></Button>
                    </div>

                    <div className="mt-3 space-y-2 border-l-2 border-app-separator/25 pl-4">
                      {main.subtypes.map((subtype, subtypeIndex) => (
                        <div
                          key={subtype.id}
                          draggable
                          onDragStart={event => { event.stopPropagation(); beginDrag(event, { kind: 'subtype', mainId: main.id, subtypeId: subtype.id }); }}
                          onDragEnd={endDrag}
                          onDragOver={event => event.preventDefault()}
                          onDrop={event => {
                            event.preventDefault();
                            event.stopPropagation();
                            const payload = readDragPayload(event);
                            if (payload?.kind === 'subtype') moveSubtype(payload.mainId, payload.subtypeId, main.id, subtype.id);
                            endDrag();
                          }}
                          className={`flex min-w-0 items-center gap-2 rounded-lg border p-2 ${draggedType?.subtypeId === subtype.id ? 'border-app-accent/60 bg-app-accent/[0.07]' : 'border-app-separator/20 bg-app-fg/[0.025]'}`}
                        >
                          <GripVertical className="h-4 w-4 flex-none cursor-grab text-app-tertiary active:cursor-grabbing" aria-hidden="true" />
                          <span className="h-6 w-1 flex-none rounded-full" style={{ backgroundColor: subtype.color }} aria-hidden="true" />
                          <Input
                            value={subtype.name}
                            onChange={event => renameSubtype(main.id, subtype.id, event.target.value)}
                            aria-label={t("子類型 {0}", { 0: subtype.name })}
                            className="h-9 min-w-0 flex-1 text-[13px]"
                          />
                          <label className="relative flex h-9 w-9 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-app-separator/35" title={t("選擇子類型顏色")}>
                            <span className="h-5 w-5 rounded-md" style={{ backgroundColor: subtype.color }} aria-hidden="true" />
                            <input type="color" value={subtype.color} onChange={event => updateSubtype(main.id, subtype.id, { color: event.target.value })} className="absolute inset-0 cursor-pointer opacity-0" aria-label={t("{0}顏色", { 0: subtype.name })} />
                          </label>
                          <Button type="button" variant="ghost" size="icon" onClick={() => shiftSubtype(main.id, subtype.id, -1)} disabled={subtypeIndex === 0} aria-label={t("子類型{0}上移", { 0: subtype.name })} title={t("上移")}><ChevronUp aria-hidden="true" /></Button>
                          <Button type="button" variant="ghost" size="icon" onClick={() => shiftSubtype(main.id, subtype.id, 1)} disabled={subtypeIndex === main.subtypes.length - 1} aria-label={t("子類型{0}下移", { 0: subtype.name })} title={t("下移")}><ChevronDown aria-hidden="true" /></Button>
                          <Button type="button" variant="ghost" size="icon" onClick={() => removeSubtype(main.id, subtype.id)} aria-label={t("刪除子類型{0}", { 0: subtype.name })} title={t("刪除子類型{0}", { 0: subtype.name })} className="text-app-danger"><Trash2 aria-hidden="true" /></Button>
                        </div>
                      ))}

                      <div className="flex min-w-0 items-center gap-2 pt-1">
                        <Input
                          value={newSubtypeDrafts[main.id]?.name || ''}
                          onChange={event => setNewSubtypeDrafts(previous => ({ ...previous, [main.id]: { ...(previous[main.id] || {}), name: event.target.value } }))}
                          onKeyDown={event => event.key === 'Enter' && addSubtype(main.id)}
                          placeholder={t("新增「{0}」子類型", { 0: main.name })}
                          aria-label={t("新增{0}子類型", { 0: main.name })}
                          className="h-9 min-w-0 flex-1 text-[13px]"
                        />
                        <label className="relative flex h-9 w-9 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-lg border border-app-separator/35" title={t("新增子類型顏色")}>
                          <span className="h-5 w-5 rounded-md" style={{ backgroundColor: newSubtypeDrafts[main.id]?.color || '#888888' }} aria-hidden="true" />
                          <input type="color" value={newSubtypeDrafts[main.id]?.color || '#888888'} onChange={event => setNewSubtypeDrafts(previous => ({ ...previous, [main.id]: { ...(previous[main.id] || {}), color: event.target.value } }))} className="absolute inset-0 cursor-pointer opacity-0" aria-label={t("新增{0}子類型顏色", { 0: main.name })} />
                        </label>
                        <Button type="button" size="icon" onClick={() => addSubtype(main.id)} disabled={!newSubtypeDrafts[main.id]?.name?.trim()} aria-label={t("新增{0}子類型", { 0: main.name })} title={t("新增{0}子類型", { 0: main.name })}><Plus aria-hidden="true" /></Button>
                      </div>
                    </div>
                  </div>
                ))}

                <div className="border-t border-app-separator/25 pt-4">
                  <Label htmlFor="new-main-category">{t("新增主類型")}</Label>
                  <div className="mt-2 flex gap-2">
                    <Input id="new-main-category" value={newMainName} onChange={event => setNewMainName(event.target.value)} placeholder={t("例如：高速鐵路")} className="min-w-0 flex-1" onKeyDown={event => event.key === 'Enter' && addMain()} />
                    <Button type="button" size="icon" onClick={addMain} disabled={!newMainName.trim()} aria-label={t("新增主類型")} title={t("新增主類型")}><Plus aria-hidden="true" /></Button>
                  </div>
                </div>
              </div>
            </FormSection>

            <FormSection title={t("帳戶")}>
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-medium text-app-fg">{user?.email || t("本機帳戶")}</p>
                  <p className="mt-0.5 text-[12px] text-app-secondary">{t("目前登入的 Trip Record 帳戶")}</p>
                </div>
                <Button type="button" variant="outline" onClick={logout}><LogOut aria-hidden="true" />{t("登出")}</Button>
              </div>
            </FormSection>
          </div>
        </div>
      </div>
    </main>
  );
}

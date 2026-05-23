import db from '@/api/localDb';
import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { AlertCircle, CheckCircle2, Link2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function JoinTrip() {
  const navigate = useNavigate();
  const urlParams = new URLSearchParams(window.location.search);
  const token = urlParams.get('token');

  const [state, setState] = useState('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [payload, setPayload] = useState(null);

  useEffect(() => {
    const loadShare = async () => {
      if (!token) {
        setState('error');
        setErrorMsg('分享連結缺少 token。請確認網址是否完整。');
        return;
      }

      setState('loading');
      setErrorMsg('');
      try {
        const data = await db.shares.fetchPublicShare(token);
        if (!data) throw new Error('找不到分享連結或連結已停用');
        setPayload(data);
        setState('ready');
      } catch (error) {
        setState('error');
        setErrorMsg(error.message || '讀取分享連結失敗');
      }
    };

    loadShare();
  }, [token]);

  const join = async () => {
    setState('joining');
    setErrorMsg('');
    try {
      await db.shares.joinShare(token);
      setState('joined');
      window.setTimeout(() => navigate('/'), 700);
    } catch (error) {
      setState('ready');
      setErrorMsg(error.message || '加入分享行程失敗');
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-md p-6 text-center">
        {state === 'loading' && (
          <>
            <div className="w-8 h-8 border-4 border-white/20 border-t-blue-500 rounded-full animate-spin mx-auto mb-4" />
            <h2 className="text-white font-bold text-lg mb-2">讀取分享行程</h2>
            <p className="text-white/50 text-sm">正在檢查分享連結...</p>
          </>
        )}

        {state === 'error' && (
          <>
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto mb-4" />
            <h2 className="text-white font-bold text-lg mb-2">無法加入分享行程</h2>
            <p className="text-white/50 text-sm mb-6">{errorMsg}</p>
            <Button onClick={() => navigate('/')} variant="ghost" className="text-white/60">返回主頁</Button>
          </>
        )}

        {(state === 'ready' || state === 'joining') && payload && (
          <>
            <Link2 className="w-10 h-10 text-cyan-400 mx-auto mb-4" />
            <h2 className="text-white font-bold text-lg mb-2">{payload.share.group_name}</h2>
            <p className="text-white/50 text-sm mb-2">
              {payload.share.owner_name ? `${payload.share.owner_name} 分享了此行程` : '有人分享了此行程'}
            </p>
            <p className="text-white/40 text-xs mb-6">
              共 {payload.trips.length} 個行程項目。加入後會以唯讀方式同步最新內容。
            </p>
            {errorMsg && <p className="text-red-400 text-sm mb-3">{errorMsg}</p>}
            <div className="flex gap-3">
              <Button onClick={() => navigate('/')} variant="ghost" className="flex-1 text-white/60">取消</Button>
              <Button onClick={join} disabled={state === 'joining'} className="flex-1 bg-blue-600 hover:bg-blue-500 text-white">
                {state === 'joining' ? '加入中...' : '加入行程'}
              </Button>
            </div>
          </>
        )}

        {state === 'joined' && (
          <>
            <CheckCircle2 className="w-10 h-10 text-green-400 mx-auto mb-4" />
            <h2 className="text-white font-bold text-lg mb-2">已加入分享行程</h2>
            <p className="text-white/50 text-sm">正在返回主頁...</p>
          </>
        )}
      </div>
    </div>
  );
}

import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';

import { AlertCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function JoinTrip() {
  const navigate = useNavigate();
  const urlParams = new URLSearchParams(window.location.search);
  const token = urlParams.get('token');

  const [state, setState] = useState('error');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setState('error');
    setErrorMsg(token
      ? '本地版已停用公開分享連結。請改用 CSV 匯出 / 匯入移動資料。'
      : '本地版未提供公開分享連結。請改用 CSV 匯出 / 匯入移動資料。'
    );
  }, [token]);

  return (
    <div className="fixed inset-0 bg-slate-950 flex items-center justify-center p-4">
      <div className="bg-slate-900 border border-white/10 rounded-2xl w-full max-w-md p-6 text-center">
        {state === 'error' && (
          <>
            <AlertCircle className="w-10 h-10 text-red-400 mx-auto mb-4" />
            <h2 className="text-white font-bold text-lg mb-2">分享功能已停用</h2>
            <p className="text-white/50 text-sm mb-6">{errorMsg}</p>
            <Button onClick={() => navigate('/')} variant="ghost" className="text-white/60">返回主頁</Button>
          </>
        )}
      </div>
    </div>
  );
}

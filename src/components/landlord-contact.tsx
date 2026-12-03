'use client';
import { useEffect, useState } from 'react';
import { Lock, Phone, ShieldCheck } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { accessApi } from '@/lib/access-client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';

export function LandlordContact({
  id,
  collection = 'apartments',
  editable = false,
  draftValue,
  onDraftChange,
}: {
  id?: string;
  collection?: 'apartments' | 'short_term_apartments';
  editable?: boolean;
  draftValue?: string;
  onDraftChange?: (next: string) => void;
}) {
  const { user, userData } = useAuth();
  const { toast } = useToast();
  const [value, setValue] = useState('');
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValue('');
    setDraft('');
    setError('');
    setLoading(true);
    if (!id || !user || userData?.role !== 'director') {
      setLoading(false);
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const result = await accessApi('phone-read', { id, collection });
        if (cancelled) return;
        setValue(result.phone);
        setDraft(result.phone);
      } catch {
        if (cancelled) return;
        setValue('');
        setDraft('');
        setError('Không thể đọc số chủ nhà thật.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [id, collection, user?.uid, userData?.role]);

  if (userData?.role !== 'director') return null;

  // Chế độ nhập trực tiếp khi tạo căn hộ mới
  if (!id) {
    if (onDraftChange) {
      return (
        <section className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 overflow-x-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`actual-landlord-phone-${collection}`}
              className="flex items-center gap-1.5 text-xs font-bold text-amber-950"
            >
              <Lock className="h-3.5 w-3.5 text-amber-700" />
              Số chủ nhà thật
            </label>
            <Badge variant="outline" className="border-amber-300 bg-white text-[10px] font-semibold text-amber-800">
              <ShieldCheck className="mr-1 h-3 w-3" /> Chỉ Giám đốc
            </Badge>
          </div>
          <div className="relative">
            <Phone className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-amber-700/70" />
            <Input
              id={`actual-landlord-phone-${collection}`}
              type="tel"
              aria-label="Số chủ nhà thật"
              placeholder="Nhập SĐT chủ nhà thật (lưu ngay khi tạo căn)..."
              value={draftValue ?? ''}
              onChange={(e) => onDraftChange(e.target.value)}
              className="h-9 bg-white pl-9 text-sm border-amber-200 focus-visible:ring-amber-400"
              maxLength={20}
            />
          </div>
          <p className="text-[11px] leading-relaxed text-amber-900/80">
            Lưu trực tiếp vào kho bảo mật <strong>landlordContacts</strong> ngay khi bấm tạo căn hộ. Admin, CTV và khách thuê sẽ không thấy số này.
          </p>
        </section>
      );
    }
    return <p className="text-xs text-muted-foreground">Số chủ nhà thật: lưu căn hộ trước để nhập.</p>;
  }

  const save = async () => {
    setSaving(true);
    try {
      await accessApi('phone-write', { id, collection, phone: draft });
      setValue(draft);
      toast({ title: 'Đã lưu số chủ nhà thật' });
    } catch (e) {
      toast({ variant: 'destructive', title: e instanceof Error ? e.message : 'Không thể lưu' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-2.5 rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
          <Lock className="h-3.5 w-3.5 text-amber-700" />
          Số chủ nhà thật
        </p>
        <Badge variant="outline" className="border-amber-300 bg-white text-[10px] font-semibold text-amber-800">
          <ShieldCheck className="mr-1 h-3 w-3" /> Chỉ Giám đốc
        </Badge>
      </div>
      <p role="status" className="text-sm font-semibold text-gray-900">
        {loading ? 'Đang tải…' : error || value || 'Chưa cập nhật'}
      </p>
      {editable && !loading && !error && (
        <div className="flex flex-wrap gap-2">
          <Input
            type="tel"
            aria-label="Số chủ nhà thật"
            placeholder="Nhập SĐT chủ nhà thật..."
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="h-9 bg-white text-sm flex-1 min-w-[160px] border-amber-200"
            maxLength={20}
          />
          <Button type="button" size="sm" disabled={saving} onClick={save} className="bg-amber-700 hover:bg-amber-800 text-white">
            {saving ? 'Đang lưu…' : 'Lưu số thật'}
          </Button>
        </div>
      )}
    </section>
  );
}

'use client';
import { useEffect, useState } from 'react';
import { Lock, Pencil, Phone, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '@/context/auth-context';
import { accessApi } from '@/lib/access-client';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { MultiPhoneInput } from '@/components/multi-phone-input';
import { parsePhoneList, validatePhoneListString } from '@/lib/phone-list';
import { useToast } from '@/hooks/use-toast';

export function LandlordContact({
  id,
  collection = 'apartments',
  editable = false,
  compactView = false,
  draftValue,
  onDraftChange,
}: {
  id?: string;
  collection?: 'apartments' | 'short_term_apartments';
  editable?: boolean;
  compactView?: boolean;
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
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    setValue('');
    setDraft('');
    setError('');
    setIsEditing(false);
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
          <MultiPhoneInput
            id={`actual-landlord-phone-${collection}`}
            tone="amber"
            value={draftValue ?? ''}
            onChange={onDraftChange}
            placeholder="Nhập SĐT chủ nhà thật (lưu ngay khi tạo căn)..."
            addButtonLabel="Thêm số chủ nhà"
            ariaLabelPrefix="Số chủ nhà thật"
          />
          <p className="text-[11px] leading-relaxed text-amber-900/80">
            Lưu trực tiếp vào kho bảo mật <strong>landlordContacts</strong> ngay khi bấm tạo căn hộ. Có thể nhập nhiều số liên lạc; Admin, CTV và khách thuê sẽ không thấy mục này.
          </p>
        </section>
      );
    }
    return <p className="text-xs text-muted-foreground">Số chủ nhà thật: lưu căn hộ trước để nhập.</p>;
  }

  const savedPhones = parsePhoneList(value);

  const save = async () => {
    const checked = validatePhoneListString(draft, { allowEmpty: true });
    if (!checked.valid) {
      toast({ variant: 'destructive', title: checked.error || 'Số chủ nhà thật không hợp lệ.' });
      return;
    }
    setSaving(true);
    try {
      await accessApi('phone-write', { id, collection, phone: checked.normalized });
      setValue(checked.normalized);
      setDraft(checked.normalized);
      setIsEditing(false);
      toast({ title: 'Đã lưu số chủ nhà thật' });
    } catch (e) {
      toast({ variant: 'destructive', title: e instanceof Error ? e.message : 'Không thể lưu' });
    } finally {
      setSaving(false);
    }
  };

  const showEditor = editable && !loading && !error && (!compactView || isEditing);

  return (
    <section className="space-y-2.5 rounded-xl border border-amber-200/90 bg-amber-50/50 p-3.5 overflow-x-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="flex items-center gap-1.5 text-xs font-bold text-amber-950">
            <Lock className="h-3.5 w-3.5 text-amber-700" />
            Số chủ nhà thật
          </p>
          <Badge variant="outline" className="border-amber-300 bg-white text-[10px] font-semibold text-amber-800">
            <ShieldCheck className="mr-1 h-3 w-3" /> Chỉ Giám đốc
          </Badge>
        </div>
        {compactView && editable && !loading && !error && (
          <button
            type="button"
            onClick={() => {
              if (isEditing) setDraft(value);
              setIsEditing((prev) => !prev);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-amber-300/80 bg-white px-2.5 py-1 text-[11px] font-semibold text-amber-900 transition-colors hover:bg-amber-100/70"
          >
            {isEditing ? (
              <>
                <X className="h-3 w-3" /> Đóng
              </>
            ) : (
              <>
                <Pencil className="h-3 w-3" /> {savedPhones.length > 0 ? 'Sửa' : 'Thêm số'}
              </>
            )}
          </button>
        )}
      </div>
      <div role="status" className="text-sm font-semibold text-gray-900">
        {loading ? (
          'Đang tải…'
        ) : error ? (
          error
        ) : savedPhones.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {savedPhones.map((phone, idx) => (
              <a
                key={`${phone}-${idx}`}
                href={`tel:${phone.replace(/[^0-9+]/g, '')}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-200 bg-white px-2.5 py-1 text-xs font-semibold text-amber-950 transition-colors hover:border-amber-400 hover:bg-amber-50"
              >
                <Phone className="h-3 w-3 text-amber-700" />
                {phone}
              </a>
            ))}
          </div>
        ) : (
          <span className="text-xs font-medium text-amber-900/60">Chưa cập nhật</span>
        )}
      </div>
      {showEditor && (
        <div className="space-y-2 border-t border-amber-200/70 pt-2.5">
          <MultiPhoneInput
            tone="amber"
            value={draft}
            onChange={setDraft}
            placeholder="Nhập SĐT chủ nhà thật..."
            addButtonLabel="Thêm số chủ nhà"
            ariaLabelPrefix="Số chủ nhà thật"
            disabled={saving}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={save}
              className="bg-amber-700 hover:bg-amber-800 text-white"
            >
              {saving ? 'Đang lưu…' : 'Lưu số thật'}
            </Button>
            {compactView && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => {
                  setDraft(value);
                  setIsEditing(false);
                }}
                className="border-amber-300 bg-white text-amber-900 hover:bg-amber-50"
              >
                Hủy
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

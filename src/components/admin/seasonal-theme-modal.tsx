"use client";

import { useEffect, useState } from "react";
import { Check, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/context/auth-context";
import { useToast } from "@/hooks/use-toast";
import {
  DEFAULT_SEASONAL_THEME_CONFIG,
  getAllSeasonalTemplates,
  type SeasonalEffectType,
  type SeasonalOrnamentType,
  type SeasonalThemeConfig,
  type SeasonalThemeTemplate,
} from "@/lib/seasonal-theme";
import { cn } from "@/lib/utils";

const EFFECT_LABELS: Record<SeasonalEffectType, string> = {
  snow: "Tuyết rơi (Noel)",
  petals: "Cánh hoa rơi (Tết / Xuân)",
  sparkles: "Ánh sao lấp lánh",
  confetti: "Pháo giấy lễ hội",
  none: "Không hiệu ứng rơi",
};

const ORNAMENT_LABELS: Record<SeasonalOrnamentType, string> = {
  holly: "Ngôi sao & lá thông (Noel)",
  blossom: "Hoa mai / đào (Tết)",
  stars: "Sao vàng sang trọng",
  none: "Không họa tiết",
};

interface SeasonalThemeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SeasonalThemeModal({
  open,
  onOpenChange,
}: SeasonalThemeModalProps) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<SeasonalThemeConfig>(
    DEFAULT_SEASONAL_THEME_CONFIG,
  );
  const [showAddForm, setShowAddForm] = useState(false);

  // New custom template fields
  const [newName, setNewName] = useState("");
  const [newEffect, setNewEffect] = useState<SeasonalEffectType>("sparkles");
  const [newOrnament, setNewOrnament] = useState<SeasonalOrnamentType>("stars");
  const [newAccent, setNewAccent] = useState("#b45309");
  const [newSecondary, setNewSecondary] = useState("#1f2937");
  const [newBadge, setNewBadge] = useState("");
  const [newText, setNewText] = useState("");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    fetch("/api/site-theme")
      .then((res) => res.json())
      .then((data) => {
        if (!cancelled && data?.config) {
          setConfig(data.config as SeasonalThemeConfig);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const templates = getAllSeasonalTemplates(config);

  const persistConfig = async (next: SeasonalThemeConfig, successTitle: string) => {
    if (!user) return;
    setSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await fetch("/api/site-theme", {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          enabled: next.enabled,
          activeTemplateId: next.activeTemplateId,
          customTemplates: next.customTemplates,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Không thể lưu giao diện.");
      setConfig(data.config as SeasonalThemeConfig);
      toast({ title: successTitle });
    } catch (err) {
      toast({
        variant: "destructive",
        title: "Lưu cấu hình thất bại",
        description: err instanceof Error ? err.message : "Vui lòng thử lại.",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleAddTemplate = () => {
    const cleanName = newName.trim();
    if (!cleanName) return;
    const slug =
      cleanName
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 28) || "custom";
    const id = `${slug}-${Date.now().toString(36).slice(-4)}`;

    const created: SeasonalThemeTemplate = {
      id,
      name: cleanName,
      effect: newEffect,
      accentColor: newAccent,
      secondaryColor: newSecondary,
      bannerEnabled: Boolean(newBadge.trim() || newText.trim()),
      bannerBadge: newBadge.trim(),
      bannerText: newText.trim(),
      cornerOrnament: newOrnament,
    };

    const next: SeasonalThemeConfig = {
      ...config,
      enabled: true,
      activeTemplateId: id,
      customTemplates: [...config.customTemplates, created],
    };

    setNewName("");
    setNewBadge("");
    setNewText("");
    setShowAddForm(false);
    void persistConfig(next, `Đã thêm & bật template "${cleanName}"`);
  };

  const handleDeleteCustom = (id: string) => {
    const remaining = config.customTemplates.filter((t) => t.id !== id);
    const next: SeasonalThemeConfig = {
      ...config,
      activeTemplateId:
        config.activeTemplateId === id ? "noel" : config.activeTemplateId,
      customTemplates: remaining,
    };
    void persistConfig(next, "Đã xóa template tùy chỉnh");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl rounded-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Sparkles className="h-5 w-5 text-[#cda533]" />
            Giao diện mùa lễ (Trang chủ)
          </DialogTitle>
          <DialogDescription>
            Bật/tắt trang trí lễ hội hoặc tự thêm template mới trực tiếp trên Firestore — áp dụng ngay lập tức không cần deploy lại web, giữ nguyên hoàn toàn concept mặc định khi tắt.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin text-[#cda533]" />
            Đang tải cấu hình...
          </div>
        ) : (
          <div className="space-y-4">
            {/* Master switch */}
            <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Bật trang trí trang chủ
                </p>
                <p className="text-xs text-slate-500">
                  Tắt để quay về giao diện Hanoi Residences mặc định 100%.
                </p>
              </div>
              <Switch
                checked={config.enabled}
                disabled={saving}
                onCheckedChange={(checked) => {
                  const next = { ...config, enabled: checked };
                  setConfig(next);
                  void persistConfig(
                    next,
                    checked
                      ? "Đã bật giao diện mùa lễ trên trang chủ"
                      : "Đã tắt trang trí — về giao diện mặc định",
                  );
                }}
              />
            </div>

            {/* Template selector */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Danh sách template ({templates.length})
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-lg text-xs"
                  onClick={() => setShowAddForm((v) => !v)}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Thêm template mới
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {templates.map((tpl) => {
                  const isSelected = config.activeTemplateId === tpl.id;
                  return (
                    <div
                      key={tpl.id}
                      onClick={() => {
                        if (saving) return;
                        const next = {
                          ...config,
                          enabled: true,
                          activeTemplateId: tpl.id,
                        };
                        setConfig(next);
                        void persistConfig(
                          next,
                          `Đã chuyển sang template "${tpl.name}"`,
                        );
                      }}
                      className={cn(
                        "group relative cursor-pointer rounded-xl border p-3 transition-all",
                        isSelected && config.enabled
                          ? "border-[#cda533] bg-[#cda533]/[0.06] ring-1 ring-[#cda533]/50"
                          : "border-slate-200 bg-white hover:border-slate-300",
                      )}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10"
                              style={{ backgroundColor: tpl.accentColor }}
                            />
                            <span
                              className="h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10"
                              style={{ backgroundColor: tpl.secondaryColor }}
                            />
                            <span className="truncate text-sm font-semibold text-slate-900">
                              {tpl.name}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-slate-500">
                            {EFFECT_LABELS[tpl.effect]}
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {isSelected && config.enabled && (
                            <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[#cda533] text-white">
                              <Check className="h-3 w-3" />
                            </span>
                          )}
                          {!tpl.builtIn && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteCustom(tpl.id);
                              }}
                              title="Xóa template"
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Add custom template form (zero deploy!) */}
            {showAddForm && (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <p className="text-xs font-semibold text-slate-800">
                  Tạo template mới (lưu trực tiếp lên Firestore)
                </p>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <Input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Tên template (VD: Trung Thu, 8/3...)"
                    className="h-9 bg-white text-xs"
                  />
                  <Select
                    value={newEffect}
                    onValueChange={(v) => setNewEffect(v as SeasonalEffectType)}
                  >
                    <SelectTrigger className="h-9 bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(EFFECT_LABELS).map(([k, label]) => (
                        <SelectItem key={k} value={k}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={newOrnament}
                    onValueChange={(v) =>
                      setNewOrnament(v as SeasonalOrnamentType)
                    }
                  >
                    <SelectTrigger className="h-9 bg-white text-xs">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {Object.entries(ORNAMENT_LABELS).map(([k, label]) => (
                        <SelectItem key={k} value={k}>
                          {label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <div className="flex items-center gap-2">
                    <label className="flex flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600">
                      <span>Màu 1</span>
                      <input
                        type="color"
                        value={newAccent}
                        onChange={(e) => setNewAccent(e.target.value)}
                        className="h-6 w-8 cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                    <label className="flex flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600">
                      <span>Màu 2</span>
                      <input
                        type="color"
                        value={newSecondary}
                        onChange={(e) => setNewSecondary(e.target.value)}
                        className="h-6 w-8 cursor-pointer border-0 bg-transparent"
                      />
                    </label>
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <Input
                    value={newBadge}
                    onChange={(e) => setNewBadge(e.target.value)}
                    placeholder="Nhãn nhỏ (VD: Happy 8/3)"
                    className="h-9 bg-white text-xs"
                  />
                  <Input
                    value={newText}
                    onChange={(e) => setNewText(e.target.value)}
                    placeholder="Dòng chữ chúc mừng trên banner (để trống nếu không hiện)"
                    className="h-9 bg-white text-xs sm:col-span-2"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setShowAddForm(false)}
                  >
                    Hủy
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 bg-slate-900 text-xs text-white hover:bg-slate-800"
                    disabled={saving || !newName.trim()}
                    onClick={handleAddTemplate}
                  >
                    {saving && <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />}
                    Lưu &amp; Áp dụng ngay
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
          >
            Đóng
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

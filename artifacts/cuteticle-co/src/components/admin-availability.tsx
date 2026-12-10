import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Clock, Plus, Trash2 } from "lucide-react";
import {
  getGetStudioSettingsQueryKey,
  getListBlockedTimesQueryKey,
  useCreateBlockedTime,
  useDeleteBlockedTime,
  useGetStudioSettings,
  useListBlockedTimes,
  useUpdateStudioSettings,
  type BusinessHourEntry,
  type DailyBreakEntry,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import { Panel, Skeletons, Toggle } from "@/components/admin-kit";
import { DAYS } from "@/lib/site";

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors";

export function AdminAvailabilitySection() {
  const { data: settings, isLoading } = useGetStudioSettings();
  const { data: blocked, isLoading: blockedLoading } = useListBlockedTimes();
  const updateSettings = useUpdateStudioSettings();
  const createBlock = useCreateBlockedTime();
  const deleteBlock = useDeleteBlockedTime();
  const qc = useQueryClient();
  const { toast } = useToast();

  const initRef = useRef(false);
  const [hours, setHours] = useState<BusinessHourEntry[]>([]);
  const [breaks, setBreaks] = useState<DailyBreakEntry[]>([]);
  const [rules, setRules] = useState({
    bufferMinutes: "15",
    slotIntervalMinutes: "30",
    minBookingNoticeHours: "24",
    maxAdvanceBookingDays: "60",
  });
  const [blockForm, setBlockForm] = useState({
    date: "",
    fullDay: true,
    startTime: "12:00",
    endTime: "13:00",
    reason: "",
  });

  useEffect(() => {
    if (!settings || initRef.current) return;
    initRef.current = true;
    setHours(
      DAYS.map(
        (d) =>
          settings.businessHours.find((h) => h.day === d) ?? {
            day: d,
            openTime: null,
            closeTime: null,
            isClosed: false,
            note: null,
          },
      ),
    );
    setBreaks(settings.dailyBreaks ?? []);
    setRules({
      bufferMinutes: String(settings.bufferMinutes ?? 15),
      slotIntervalMinutes: String(settings.slotIntervalMinutes ?? 30),
      minBookingNoticeHours: String(settings.minBookingNoticeHours ?? 24),
      maxAdvanceBookingDays: String(settings.maxAdvanceBookingDays ?? 60),
    });
  }, [settings]);

  const saveSchedule = (e: FormEvent) => {
    e.preventDefault();
    updateSettings.mutate(
      {
        data: {
          businessHours: hours.filter((h) => h.isClosed || h.openTime),
          dailyBreaks: breaks,
          bufferMinutes: Math.max(0, Number(rules.bufferMinutes) || 0),
          slotIntervalMinutes: Math.max(
            10,
            Number(rules.slotIntervalMinutes) || 30,
          ),
          minBookingNoticeHours: Math.max(
            0,
            Number(rules.minBookingNoticeHours) || 0,
          ),
          maxAdvanceBookingDays: Math.max(
            1,
            Number(rules.maxAdvanceBookingDays) || 60,
          ),
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetStudioSettingsQueryKey() });
          toast({ title: "Availability saved" });
        },
        onError: () =>
          toast({ title: "Could not save availability", variant: "destructive" }),
      },
    );
  };

  const addBlock = (e: FormEvent) => {
    e.preventDefault();
    if (!blockForm.date) return;
    createBlock.mutate(
      {
        data: {
          date: blockForm.date,
          startTime: blockForm.fullDay ? null : blockForm.startTime,
          endTime: blockForm.fullDay ? null : blockForm.endTime,
          reason: blockForm.reason.trim() || null,
        },
      },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getListBlockedTimesQueryKey() });
          setBlockForm({
            date: "",
            fullDay: true,
            startTime: "12:00",
            endTime: "13:00",
            reason: "",
          });
          toast({ title: "Date / holiday blocked" });
        },
      },
    );
  };

  if (isLoading) return <Skeletons n={4} />;

  return (
    <div className="space-y-6">
      <form onSubmit={saveSchedule} className="space-y-6">
        <Panel
          eyebrow="Weekly Schedule"
          title="Business hours & bookable days"
        >
          <p className="mb-4 text-xs text-espresso/60">
            Toggle a day Closed to disable online booking on that day. Leave a
            day blank to hide it from the website.
          </p>
          <div className="space-y-2">
            {hours.map((h, i) => {
              const setH = (patch: Partial<BusinessHourEntry>) =>
                setHours(
                  hours.map((x, j) => (j === i ? { ...x, ...patch } : x)),
                );
              return (
                <div
                  key={h.day}
                  className="grid grid-cols-[6rem_1fr] items-center gap-3 rounded-xl border border-border p-3 md:grid-cols-[7rem_auto_1fr_1fr_1.3fr]"
                >
                  <span className="font-serif text-espresso">{h.day}</span>
                  <Toggle
                    checked={h.isClosed}
                    onChange={(v) => setH({ isClosed: v })}
                    label="Closed"
                  />
                  <input
                    type="time"
                    disabled={h.isClosed}
                    className="field !py-2"
                    value={h.openTime ?? ""}
                    onChange={(e) => setH({ openTime: e.target.value || null })}
                  />
                  <input
                    type="time"
                    disabled={h.isClosed}
                    className="field !py-2"
                    value={h.closeTime ?? ""}
                    onChange={(e) => setH({ closeTime: e.target.value || null })}
                  />
                  <input
                    placeholder="Note (optional)"
                    className="field col-span-2 !py-2 md:col-span-1"
                    value={h.note ?? ""}
                    onChange={(e) => setH({ note: e.target.value || null })}
                  />
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel
          eyebrow="Breaks"
          title="Lunch & daily breaks"
          action={
            <button
              type="button"
              className="btn-ghost !py-2 text-xs"
              onClick={() =>
                setBreaks([
                  ...breaks,
                  {
                    day: "All",
                    startTime: "12:00",
                    endTime: "13:00",
                    label: "Lunch break",
                  },
                ])
              }
            >
              <Plus size={13} /> Add break
            </button>
          }
        >
          {breaks.length === 0 ? (
            <p className="text-sm text-espresso/60">
              No daily breaks configured yet.
            </p>
          ) : (
            <div className="space-y-3">
              {breaks.map((br, idx) => (
                <div
                  key={idx}
                  className="grid items-center gap-2 sm:grid-cols-[1fr_8rem_8rem_1fr_auto]"
                >
                  <select
                    className="field !py-2 text-sm"
                    value={br.day}
                    onChange={(e) => {
                      const next = [...breaks];
                      next[idx] = { ...br, day: e.target.value };
                      setBreaks(next);
                    }}
                  >
                    <option value="All">Every working day</option>
                    {DAYS.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                  <input
                    type="time"
                    className="field !py-2 text-sm"
                    value={br.startTime}
                    onChange={(e) => {
                      const next = [...breaks];
                      next[idx] = { ...br, startTime: e.target.value };
                      setBreaks(next);
                    }}
                  />
                  <input
                    type="time"
                    className="field !py-2 text-sm"
                    value={br.endTime}
                    onChange={(e) => {
                      const next = [...breaks];
                      next[idx] = { ...br, endTime: e.target.value };
                      setBreaks(next);
                    }}
                  />
                  <input
                    className="field !py-2 text-sm"
                    placeholder="Label"
                    value={br.label ?? ""}
                    onChange={(e) => {
                      const next = [...breaks];
                      next[idx] = { ...br, label: e.target.value || null };
                      setBreaks(next);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setBreaks(breaks.filter((_, j) => j !== idx))}
                    className={iconBtn}
                    aria-label="Remove break"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>

        <Panel eyebrow="Timing Rules" title="Buffers & booking windows">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="field-label">Appointment buffer (min)</label>
              <input
                type="number"
                min="0"
                className="field"
                value={rules.bufferMinutes}
                onChange={(e) =>
                  setRules({ ...rules, bufferMinutes: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Slot interval (min)</label>
              <input
                type="number"
                min="10"
                className="field"
                value={rules.slotIntervalMinutes}
                onChange={(e) =>
                  setRules({ ...rules, slotIntervalMinutes: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Minimum notice (hours)</label>
              <input
                type="number"
                min="0"
                className="field"
                value={rules.minBookingNoticeHours}
                onChange={(e) =>
                  setRules({ ...rules, minBookingNoticeHours: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Max advance booking (days)</label>
              <input
                type="number"
                min="1"
                className="field"
                value={rules.maxAdvanceBookingDays}
                onChange={(e) =>
                  setRules({ ...rules, maxAdvanceBookingDays: e.target.value })
                }
              />
            </div>
          </div>
        </Panel>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={updateSettings.isPending}
            className="btn-primary"
          >
            <Clock size={14} />{" "}
            {updateSettings.isPending ? "Saving..." : "Save availability"}
          </button>
        </div>
      </form>

      <Panel eyebrow="Time Off" title="Blocked dates & holidays">
        <form
          onSubmit={addBlock}
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div>
            <label className="field-label">Date</label>
            <input
              required
              type="date"
              className="field"
              value={blockForm.date}
              onChange={(e) =>
                setBlockForm({ ...blockForm, date: e.target.value })
              }
            />
          </div>
          <div className="flex items-end pb-3">
            <Toggle
              checked={blockForm.fullDay}
              onChange={(v) => setBlockForm({ ...blockForm, fullDay: v })}
              label="Full day / Holiday"
            />
          </div>
          {!blockForm.fullDay && (
            <>
              <div>
                <label className="field-label">Start time</label>
                <input
                  type="time"
                  className="field"
                  value={blockForm.startTime}
                  onChange={(e) =>
                    setBlockForm({ ...blockForm, startTime: e.target.value })
                  }
                />
              </div>
              <div>
                <label className="field-label">End time</label>
                <input
                  type="time"
                  className="field"
                  value={blockForm.endTime}
                  onChange={(e) =>
                    setBlockForm({ ...blockForm, endTime: e.target.value })
                  }
                />
              </div>
            </>
          )}
          <div className="sm:col-span-2">
            <label className="field-label">Reason / Holiday name</label>
            <input
              className="field"
              placeholder="e.g. Public holiday, vacation, studio maintenance"
              value={blockForm.reason}
              onChange={(e) =>
                setBlockForm({ ...blockForm, reason: e.target.value })
              }
            />
          </div>
          <div className="flex items-end">
            <button
              type="submit"
              className="btn-primary w-full justify-center"
              disabled={createBlock.isPending}
            >
              <Plus size={14} /> Block date
            </button>
          </div>
        </form>

        <div className="mt-6">
          {blockedLoading ? (
            <Skeletons n={2} />
          ) : !blocked?.length ? (
            <p className="text-sm text-espresso/60">
              No blocked dates or holidays scheduled.
            </p>
          ) : (
            <div className="divide-y divide-border rounded-2xl border border-border">
              {blocked.map((b) => (
                <div
                  key={b.id}
                  className="flex items-center justify-between gap-3 p-4 text-sm"
                >
                  <div>
                    <p className="font-medium text-espresso">
                      {b.date}{" "}
                      <span className="font-normal text-taupe">
                        {b.startTime && b.endTime
                          ? `· ${b.startTime}–${b.endTime}`
                          : "· Full day"}
                      </span>
                    </p>
                    {b.reason && (
                      <p className="text-xs text-espresso/60">{b.reason}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={() =>
                      deleteBlock.mutate(
                        { id: b.id },
                        {
                          onSuccess: () =>
                            qc.invalidateQueries({
                              queryKey: getListBlockedTimesQueryKey(),
                            }),
                        },
                      )
                    }
                    aria-label="Remove blocked date"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </Panel>
    </div>
  );
}

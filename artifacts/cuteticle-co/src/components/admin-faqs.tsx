import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import {
  getListFaqsQueryKey,
  useCreateFaq,
  useDeleteFaq,
  useListFaqs,
  useReorderFaqs,
  useUpdateFaq,
  type StudioFaq,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import {
  ConfirmDelete,
  Empty,
  Panel,
  Skeletons,
  Toggle,
} from "@/components/admin-kit";

const FAQ_CATEGORIES = [
  "Booking",
  "Policies",
  "Payments",
  "Preparation",
  "General",
];

const iconBtn =
  "flex h-9 w-9 items-center justify-center rounded-full border border-border text-espresso/70 hover:border-gold hover:text-espresso transition-colors disabled:opacity-35";

export function AdminFaqsSection() {
  const { data: faqs, isLoading } = useListFaqs({ includeUnpublished: true });
  const create = useCreateFaq();
  const update = useUpdateFaq();
  const del = useDeleteFaq();
  const reorder = useReorderFaqs();
  const qc = useQueryClient();
  const { toast } = useToast();

  const [edit, setEdit] = useState<StudioFaq | "new" | null>(null);
  const [f, setF] = useState({
    question: "",
    answer: "",
    category: "General",
    isPublished: false,
    sortOrder: "0",
  });
  const [formError, setFormError] = useState<string | null>(null);

  const inv = () => {
    qc.invalidateQueries({ queryKey: getListFaqsQueryKey() });
    qc.invalidateQueries({
      queryKey: getListFaqsQueryKey({ includeUnpublished: true }),
    });
  };

  const open = (item: StudioFaq | "new") => {
    setFormError(null);
    setEdit(item);
    setF(
      item === "new"
        ? {
            question: "",
            answer: "",
            category: "General",
            isPublished: false,
            sortOrder: String((faqs?.length ?? 0) + 1),
          }
        : {
            question: item.question,
            answer: item.answer ?? "",
            category: item.category || "General",
            isPublished: item.isPublished,
            sortOrder: String(item.sortOrder),
          },
    );
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (f.isPublished && !f.answer.trim()) {
      setFormError(
        "Please write an answer before publishing this FAQ to the website.",
      );
      return;
    }

    const payload = {
      question: f.question.trim(),
      answer: f.answer.trim() || null,
      category: f.category,
      isPublished: f.isPublished,
      sortOrder: Number(f.sortOrder) || 0,
    };

    const done = {
      onSuccess: () => {
        inv();
        setEdit(null);
        toast({ title: "FAQ saved" });
      },
      onError: () =>
        toast({ title: "Could not save FAQ", variant: "destructive" }),
    };

    if (edit === "new") create.mutate({ data: payload }, done);
    else if (edit) update.mutate({ id: edit.id, data: payload }, done);
  };

  const moveFaq = (list: StudioFaq[], idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= list.length) return;
    const copy = [...list];
    const [moved] = copy.splice(idx, 1);
    copy.splice(target, 0, moved);
    reorder.mutate(
      { data: { items: copy.map((item, i) => ({ id: item.id, sortOrder: i + 1 })) } },
      { onSuccess: inv },
    );
  };

  const sorted = [...(faqs ?? [])].sort(
    (a, b) => a.sortOrder - b.sortOrder || a.id - b.id,
  );

  return (
    <Panel
      eyebrow="Frequently Asked Questions"
      title="Studio FAQs"
      action={
        <button
          type="button"
          className="btn-primary !py-2.5"
          onClick={() => open("new")}
          data-testid="button-add-faq"
        >
          <Plus size={14} /> Add FAQ
        </button>
      }
    >
      <p className="mb-6 text-sm text-espresso/65">
        Unanswered FAQs stay unpublished automatically so clients only see
        verified studio policies and instructions once you enter your answers.
      </p>

      {isLoading ? (
        <Skeletons />
      ) : !sorted.length ? (
        <Empty
          title="No FAQs yet"
          text="Add common studio questions and publish them once your answers are confirmed."
        />
      ) : (
        <div className="divide-y divide-border rounded-2xl border border-border">
          {sorted.map((item, idx) => {
            const hasAnswer = Boolean(item.answer && item.answer.trim());
            return (
              <div
                key={item.id}
                className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"
                data-testid={`row-admin-faq-${item.id}`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[0.65rem] uppercase tracking-[0.16em] text-taupe">
                      {item.category}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[0.65rem] uppercase tracking-wider ${
                        item.isPublished
                          ? "bg-gold/20 text-[#7a5d22]"
                          : "bg-linen text-espresso/60"
                      }`}
                    >
                      {item.isPublished
                        ? "Published"
                        : hasAnswer
                          ? "Draft"
                          : "Awaiting answer"}
                    </span>
                  </div>
                  <p className="mt-1 font-serif text-lg text-espresso">
                    {item.question}
                  </p>
                  {hasAnswer && (
                    <p className="mt-0.5 line-clamp-1 text-xs text-espresso/60">
                      {item.answer}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <Toggle
                    checked={item.isPublished}
                    onChange={(v) => {
                      if (v && !hasAnswer) {
                        toast({
                          title: "Write an answer first before publishing",
                          variant: "destructive",
                        });
                        return;
                      }
                      update.mutate(
                        { id: item.id, data: { isPublished: v } },
                        { onSuccess: inv },
                      );
                    }}
                    label="Published"
                  />
                  <button
                    type="button"
                    className={iconBtn}
                    disabled={idx === 0 || reorder.isPending}
                    onClick={() => moveFaq(sorted, idx, -1)}
                    aria-label="Move up"
                  >
                    <ArrowUp size={13} />
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    disabled={idx === sorted.length - 1 || reorder.isPending}
                    onClick={() => moveFaq(sorted, idx, 1)}
                    aria-label="Move down"
                  >
                    <ArrowDown size={13} />
                  </button>
                  <button
                    type="button"
                    className={iconBtn}
                    onClick={() => open(item)}
                    aria-label="Edit FAQ"
                  >
                    <Pencil size={14} />
                  </button>
                  <ConfirmDelete
                    label={item.question}
                    onConfirm={() =>
                      del.mutate({ id: item.id }, { onSuccess: inv })
                    }
                  >
                    <button
                      type="button"
                      className={iconBtn}
                      aria-label="Delete FAQ"
                    >
                      <Trash2 size={14} />
                    </button>
                  </ConfirmDelete>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={edit !== null} onOpenChange={(o) => !o && setEdit(null)}>
        <DialogContent className="rounded-2xl border-gold/30 bg-ivory sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="font-serif text-2xl font-normal">
              {edit === "new" ? "New FAQ" : "Edit FAQ"}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div>
              <label className="field-label">Category</label>
              <select
                className="field"
                value={f.category}
                onChange={(e) => setF({ ...f, category: e.target.value })}
              >
                {FAQ_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label">Question *</label>
              <input
                required
                className="field"
                value={f.question}
                onChange={(e) => setF({ ...f, question: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Answer</label>
              <textarea
                rows={4}
                className="field resize-none"
                placeholder="Write your verified studio answer here before publishing..."
                value={f.answer}
                onChange={(e) => setF({ ...f, answer: e.target.value })}
              />
            </div>
            <div className="flex items-center justify-between">
              <Toggle
                checked={f.isPublished}
                onChange={(v) => setF({ ...f, isPublished: v })}
                label="Publish on FAQ page"
              />
            </div>
            {formError && (
              <p className="rounded-xl bg-destructive/10 px-4 py-2.5 text-sm text-destructive">
                {formError}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="submit"
                className="btn-primary"
                disabled={create.isPending || update.isPending}
              >
                Save FAQ
              </button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </Panel>
  );
}

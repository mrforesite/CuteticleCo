import { useRef, useState, type ReactNode } from "react";
import { useRequestUploadUrl } from "@workspace/api-client-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function useObjectUpload() {
  const request = useRequestUploadUrl();
  const fnRef = useRef(request.mutateAsync);
  fnRef.current = request.mutateAsync;
  const [uploading, setUploading] = useState(false);
  const upload = async (file: File): Promise<string> => {
    setUploading(true);
    try {
      const { uploadURL, objectPath } = await fnRef.current({
        data: { name: file.name, size: file.size, contentType: file.type || "application/octet-stream" },
      });
      const res = await fetch(uploadURL, { method: "PUT", body: file, headers: { "Content-Type": file.type } });
      if (!res.ok) throw new Error("Upload failed");
      return objectPath;
    } finally {
      setUploading(false);
    }
  };
  return { upload, uploading };
}

export function Panel({ title, eyebrow, action, children }: { title: string; eyebrow?: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-[1.5rem] border border-border bg-white p-6 md:p-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          {eyebrow && <p className="eyebrow">{eyebrow}</p>}
          <h2 className="mt-1 text-2xl text-espresso md:text-3xl">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function ConfirmDelete({ onConfirm, label, children }: { onConfirm: () => void; label: string; children: ReactNode }) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{children}</AlertDialogTrigger>
      <AlertDialogContent className="rounded-2xl border-gold/30 bg-ivory">
        <AlertDialogHeader>
          <AlertDialogTitle className="font-serif text-2xl font-normal">Delete {label}?</AlertDialogTitle>
          <AlertDialogDescription>This cannot be undone.</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="rounded-full">Keep it</AlertDialogCancel>
          <AlertDialogAction className="rounded-full bg-destructive text-ivory hover:bg-destructive/90" onClick={onConfirm} data-testid="button-confirm-delete">
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-gold/40 bg-ivory/60 px-6 py-12 text-center">
      <p className="font-serif text-xl text-espresso">{title}</p>
      <p className="mx-auto mt-2 max-w-sm text-sm text-espresso/60">{text}</p>
    </div>
  );
}

export function Skeletons({ n = 3 }: { n?: number }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: n }).map((_, i) => <div key={i} className="h-20 animate-pulse rounded-xl bg-linen" />)}
    </div>
  );
}

const STATUS_STYLE: Record<string, string> = {
  pending: "bg-blush/60 text-espresso",
  confirmed: "bg-gold/20 text-[#7a5d22]",
  rescheduled: "bg-sky-100 text-sky-900",
  completed: "bg-[#e4ece2] text-[#3f5a3a]",
  cancelled: "bg-linen text-espresso/50 line-through",
  no_show: "bg-destructive/15 text-destructive",
  new: "bg-blush/60 text-espresso",
  unread: "bg-blush/60 text-espresso",
  read: "bg-linen text-espresso/70",
  replied: "bg-gold/20 text-[#7a5d22]",
  archived: "bg-linen text-espresso/45",
};

export function StatusPill({ status }: { status: string }) {
  return (
    <span className={`inline-flex rounded-full px-2.5 py-1 text-[0.68rem] uppercase tracking-[0.14em] ${STATUS_STYLE[status] ?? "bg-linen text-espresso/70"}`}>
      {status.replace("_", " ")}
    </span>
  );
}

export function Toggle({ checked, onChange, label, testId }: { checked: boolean; onChange: (v: boolean) => void; label: string; testId?: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="inline-flex items-center gap-2 text-xs text-espresso/70"
      data-testid={testId}
    >
      <span className={`relative h-5 w-9 rounded-full transition-colors ${checked ? "bg-gold" : "bg-border"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${checked ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </span>
      {label}
    </button>
  );
}

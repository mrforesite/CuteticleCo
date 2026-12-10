import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  HelpCircle,
  ImageOff,
  Images,
  Instagram,
  Megaphone,
  Star,
  Upload,
} from "lucide-react";
import {
  getGetStudioSettingsQueryKey,
  useGetStudioSettings,
  useUpdateStudioSettings,
} from "@workspace/api-client-react";
import { useToast } from "@/hooks/use-toast";
import {
  Panel,
  Skeletons,
  Toggle,
  useObjectUpload,
} from "@/components/admin-kit";
import { AdminFaqsSection } from "@/components/admin-faqs";
import {
  GallerySection,
  InstagramSection,
  ReviewsSection,
} from "@/pages/admin-sections";
import { resolveImage } from "@/lib/site";

export function AdminWebsiteContentSection() {
  const [subTab, setSubTab] = useState<
    "pages" | "gallery" | "testimonials" | "faqs" | "instagram"
  >("pages");

  return (
    <div className="space-y-6">
      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {(
          [
            ["pages", "Homepage, About & Banner", Megaphone],
            ["gallery", "Gallery", Images],
            ["testimonials", "Testimonials", Star],
            ["faqs", "FAQs", HelpCircle],
            ["instagram", "Instagram Feed", Instagram],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            className="chip shrink-0 inline-flex items-center gap-1.5"
            data-active={subTab === id}
            onClick={() => setSubTab(id)}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>

      {subTab === "pages" && <HomepageAndAboutContent />}
      {subTab === "gallery" && <GallerySection />}
      {subTab === "testimonials" && <ReviewsSection />}
      {subTab === "faqs" && <AdminFaqsSection />}
      {subTab === "instagram" && <InstagramSection />}
    </div>
  );
}

function HomepageAndAboutContent() {
  const { data: s, isLoading } = useGetStudioSettings();
  const update = useUpdateStudioSettings();
  const { upload, uploading } = useObjectUpload();
  const qc = useQueryClient();
  const { toast } = useToast();
  const init = useRef(false);
  const heroFileRef = useRef<HTMLInputElement>(null);
  const founderFileRef = useRef<HTMLInputElement>(null);

  const [f, setF] = useState({
    heroHeadline: "",
    heroSubheadline: "",
    tagline: "",
    aboutSummary: "",
    founderBio: "",
    announcementEnabled: false,
    announcementText: "",
    announcementLink: "",
  });

  useEffect(() => {
    if (!s || init.current) return;
    init.current = true;
    setF({
      heroHeadline: s.heroHeadline ?? "",
      heroSubheadline: s.heroSubheadline ?? "",
      tagline: s.tagline ?? "",
      aboutSummary: s.aboutSummary ?? "",
      founderBio: s.founderBio ?? "",
      announcementEnabled: s.announcementEnabled ?? false,
      announcementText: s.announcementText ?? "",
      announcementLink: s.announcementLink ?? "",
    });
  }, [s]);

  const save = (
    data: Parameters<typeof update.mutate>[0]["data"],
    msg = "Content saved",
  ) =>
    update.mutate(
      { data },
      {
        onSuccess: () => {
          qc.invalidateQueries({ queryKey: getGetStudioSettingsQueryKey() });
          toast({ title: msg });
        },
        onError: () =>
          toast({ title: "Could not save content", variant: "destructive" }),
      },
    );

  const onUploadHero = async (file?: File) => {
    if (!file) return;
    try {
      const path = await upload(file);
      save({ heroImageUrl: `/api/storage${path}` }, "Hero image updated");
    } catch {
      toast({ title: "Upload failed", variant: "destructive" });
    }
  };

  const onUploadFounder = async (file?: File) => {
    if (!file) return;
    try {
      const path = await upload(file);
      save({ founderPhotoPath: path }, "Founder portrait updated");
    } catch {
      toast({ title: "Upload failed", variant: "destructive" });
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = (v: string) => (v.trim() ? v.trim() : null);
    save({
      heroHeadline: n(f.heroHeadline),
      heroSubheadline: n(f.heroSubheadline),
      tagline: n(f.tagline),
      aboutSummary: n(f.aboutSummary),
      founderBio: n(f.founderBio),
      announcementEnabled: f.announcementEnabled,
      announcementText: n(f.announcementText),
      announcementLink: n(f.announcementLink),
    });
  };

  if (isLoading || !s) return <Skeletons n={3} />;

  const heroImg = s.heroImageUrl ? resolveImage(s.heroImageUrl) : null;
  const founderImg = s.founderPhotoPath ? resolveImage(s.founderPhotoPath) : null;

  return (
    <form onSubmit={submit} className="space-y-6">
      <Panel
        eyebrow="Promotions & Notices"
        title="Announcement banner"
      >
        <div className="space-y-4">
          <Toggle
            checked={f.announcementEnabled}
            onChange={(v) => setF({ ...f, announcementEnabled: v })}
            label="Show announcement banner at the top of the public website"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="field-label">Announcement text</label>
              <input
                className="field"
                placeholder="e.g. Holiday appointments are now open — book early."
                value={f.announcementText}
                onChange={(e) =>
                  setF({ ...f, announcementText: e.target.value })
                }
              />
            </div>
            <div>
              <label className="field-label">Optional link (e.g. /book)</label>
              <input
                className="field"
                placeholder="/book or /services"
                value={f.announcementLink}
                onChange={(e) =>
                  setF({ ...f, announcementLink: e.target.value })
                }
              />
            </div>
          </div>
        </div>
      </Panel>

      <Panel eyebrow="Homepage" title="Hero headline, description & image">
        <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex h-32 w-full items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gold/40 bg-ivory sm:w-56">
            {heroImg ? (
              <img
                src={heroImg}
                alt="Custom hero"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="text-xs text-taupe">Default studio hero</span>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-sm text-espresso/65">
              Upload a custom hero photograph for your homepage, or keep the
              curated default.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                ref={heroFileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  onUploadHero(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => heroFileRef.current?.click()}
                className="btn-primary !py-2 text-xs"
              >
                <Upload size={13} />{" "}
                {uploading ? "Uploading..." : "Upload hero image"}
              </button>
              {heroImg && (
                <button
                  type="button"
                  onClick={() =>
                    save({ heroImageUrl: null }, "Reset to default hero image")
                  }
                  className="btn-ghost !py-2 text-xs"
                >
                  <ImageOff size={13} /> Use default
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-4">
          <div>
            <label className="field-label">
              Custom hero headline (leave blank for default)
            </label>
            <input
              className="field"
              value={f.heroHeadline}
              onChange={(e) => setF({ ...f, heroHeadline: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">
              Custom hero subheadline (leave blank for default)
            </label>
            <textarea
              rows={2}
              className="field resize-none"
              value={f.heroSubheadline}
              onChange={(e) => setF({ ...f, heroSubheadline: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">Studio tagline</label>
            <input
              className="field"
              value={f.tagline}
              onChange={(e) => setF({ ...f, tagline: e.target.value })}
            />
          </div>
        </div>
      </Panel>

      <Panel eyebrow="About Page" title="Founder portrait & biography">
        <div className="mb-6 flex flex-col gap-5 sm:flex-row sm:items-center">
          <div className="flex h-36 w-28 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-dashed border-gold/40 bg-ivory">
            {founderImg ? (
              <img
                src={founderImg}
                alt="Founder portrait"
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="font-serif text-2xl italic text-gold">DS</span>
            )}
          </div>
          <div className="space-y-2">
            <p className="text-sm text-espresso/65">
              Upload Diana Singh's professional photograph for the Meet the
              Founder section on the About page.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                ref={founderFileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  onUploadFounder(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => founderFileRef.current?.click()}
                className="btn-primary !py-2 text-xs"
              >
                <Upload size={13} />{" "}
                {uploading ? "Uploading..." : "Upload portrait"}
              </button>
              {founderImg && (
                <button
                  type="button"
                  onClick={() =>
                    save({ founderPhotoPath: null }, "Portrait removed")
                  }
                  className="btn-ghost !py-2 text-xs"
                >
                  <ImageOff size={13} /> Remove
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label className="field-label">Meet the Founder biography</label>
            <textarea
              rows={4}
              className="field resize-none"
              value={f.founderBio}
              onChange={(e) => setF({ ...f, founderBio: e.target.value })}
            />
          </div>
          <div>
            <label className="field-label">About summary</label>
            <textarea
              rows={3}
              className="field resize-none"
              value={f.aboutSummary}
              onChange={(e) => setF({ ...f, aboutSummary: e.target.value })}
            />
          </div>
        </div>
      </Panel>

      <div className="flex justify-end">
        <button
          type="submit"
          disabled={update.isPending}
          className="btn-primary"
        >
          {update.isPending ? "Saving..." : "Save website content"}
        </button>
      </div>
    </form>
  );
}

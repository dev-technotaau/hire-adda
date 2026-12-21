import api from '@/lib/api';
import { API } from '@/constants/api';
import { blobFromResponse } from '@/lib/open-document';
import type { ApiResponse } from '@/types/api';
import type {
  ResumeBuilderData,
  ResumeDesignRecord,
  ResumePdfList,
  ResumeDesignSettings,
  ResumeGenerateResult,
  ResumePreviewResult,
  ResumeShot,
} from '@/types/resume-builder';

/** The resume builder's calls (backend controllers/resume-builder.controller.ts). */
export const resumeBuilderService = {
  /** Everything the builder needs to open: catalogue, plan, versions, readiness */
  async getBuilder(): Promise<ApiResponse<ResumeBuilderData>> {
    const res = await api.get(API.CANDIDATES.RESUME_BUILDER);
    return res.data;
  },

  /**
   * The candidate's resume in a design (the live preview): HTML, or a
   * picture of a Premium design for a candidate without Premium.
   * `designId`: the version being designed (a version kept from Premium is
   * marked). `record` false: only showing the saved design, not trying a
   * template (the insights page counts templates tried).
   */
  async preview(
    design: ResumeDesignSettings,
    opts: {
      signal?: AbortSignal;
      designId?: string;
      record?: boolean;
      /** One page drawn as a picture: the server finds the step that fits */
      fitSearch?: boolean;
    } = {},
  ): Promise<ApiResponse<ResumePreviewResult>> {
    const res = await api.post(
      API.CANDIDATES.RESUME_PREVIEW,
      {
        design,
        designId: opts.designId,
        record: opts.record ?? true,
        ...(opts.fitSearch ? { fitSearch: true } : {}),
      },
      { signal: opts.signal },
    );
    return res.data;
  },

  /**
   * The candidate's resume in every template (the gallery). Without Premium,
   * each Premium template comes as a picture of its sample (`sample`).
   */
  async gallery(
    design: ResumeDesignSettings,
    signal?: AbortSignal,
  ): Promise<
    ApiResponse<
      Record<string, { html?: string; image?: ResumeShot; locked: boolean; sample?: boolean }>
    >
  > {
    const res = await api.post(API.CANDIDATES.RESUME_GALLERY, { design }, { signal });
    return res.data;
  },

  async listDesigns(): Promise<ApiResponse<ResumeDesignRecord[]>> {
    const res = await api.get(API.CANDIDATES.RESUME_DESIGNS);
    return res.data;
  },

  /** Each version's PDF (with whether it is up to date), and what the profile resume is */
  async listPdfs(): Promise<ApiResponse<ResumePdfList>> {
    const res = await api.get(API.CANDIDATES.RESUME_PDFS);
    return res.data;
  },

  /**
   * A PDF on the list, through the API (the file is kept private): a
   * version's own, or (no version) the latest generated one.
   */
  async getPdfFile(designId: string | null): Promise<Blob> {
    const res = await api.get(
      designId ? API.CANDIDATES.RESUME_DESIGN_PDF(designId) : API.CANDIDATES.MY_RESUME_FILE,
      {
        params: designId ? undefined : { which: 'generated' },
        responseType: 'blob',
        validateStatus: () => true,
        // A file, not an answer: more than the client's usual 30 seconds
        timeout: 5 * 60 * 1000,
      },
    );
    return blobFromResponse(res, 'The PDF couldn’t be opened');
  },

  /**
   * A version's PDF as a same-origin address (through the website's proxy),
   * for a plain link: shown in place, or saved with `download`.
   */
  pdfFileUrl(designId: string, download = false): string {
    return `/api/proxy${API.CANDIDATES.RESUME_DESIGN_PDF(designId)}${download ? '?download=1' : ''}`;
  },

  /** A version's PDF taken off (off the profile too, when it was the profile resume) */
  async removePdf(designId: string): Promise<ApiResponse<{ removed: boolean }>> {
    const res = await api.delete(API.CANDIDATES.RESUME_DESIGN_PDF(designId));
    return res.data;
  },

  async createDesign(input: {
    name?: string;
    settings?: ResumeDesignSettings;
    copyOf?: string;
  }): Promise<ApiResponse<ResumeDesignRecord>> {
    const res = await api.post(API.CANDIDATES.RESUME_DESIGNS, input);
    return res.data;
  },

  async updateDesign(
    id: string,
    input: { name?: string; settings?: ResumeDesignSettings; isDefault?: boolean },
  ): Promise<ApiResponse<ResumeDesignRecord>> {
    const res = await api.put(API.CANDIDATES.RESUME_DESIGN(id), input);
    return res.data;
  },

  async deleteDesign(id: string): Promise<ApiResponse<{ defaultId: string }>> {
    const res = await api.delete(API.CANDIDATES.RESUME_DESIGN(id));
    return res.data;
  },

  /** The resume as plain text, for forms that ask for it as text */
  async plainText(id: string): Promise<string> {
    const res = await api.get(API.CANDIDATES.RESUME_DESIGN_TEXT(id), { responseType: 'text' });
    return typeof res.data === 'string' ? res.data : String(res.data ?? '');
  },

  /** Makes the PDF from a version (the default when none is named; saving `design` to it first) */
  async generate(
    designId?: string,
    design?: ResumeDesignSettings,
  ): Promise<ApiResponse<ResumeGenerateResult>> {
    const res = await api.post(
      API.CANDIDATES.RESUME_GENERATE,
      { designId, design },
      // Rendering the PDF can take a while on a busy server
      { timeout: 90_000 },
    );
    return res.data;
  },
};
